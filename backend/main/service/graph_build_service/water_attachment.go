package graph_build_service

import (
	"context"
	"fmt"
	"math"
	"slices"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

type waterSegment struct {
	track, end int
	start      [3]float64
	tangent    [3]float64
	length     float64
}

type waterAttachment struct {
	node  int
	along float64
}

type waterComponents map[string]string

func (parent waterComponents) root(id string) string {
	if parent[id] == "" {
		parent[id] = id
	}
	for id != parent[id] {
		parent[id] = parent[parent[id]]
		id = parent[id]
	}
	return id
}

type nearbySegment struct {
	index int
	along float64
	score float64
}

func dot(a, b [3]float64) float64 {
	return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]
}

// attachWaterPorts inserts the nearest point on a recorded waterway. The
// resulting links still use only the topology and direction of the source.
func attachWaterPorts(ctx context.Context, nodes []logistics.LogisticsNode, tracks []logistics.Track, mode logistics.TransportMode, maxKM float64) ([]logistics.Track, map[int][]string, error) {
	var segments []waterSegment
	components := waterComponents{}
	for trackIndex, track := range tracks {
		if err := ctx.Err(); err != nil {
			return nil, nil, err
		}
		if track.Mode != mode {
			continue
		}
		for end := 1; end < len(track.Points); end++ {
			from := components.root(track.Points[end-1].ID)
			to := components.root(track.Points[end].ID)
			components[to] = from

			a := xyz(track.Points[end-1].Coordinates)
			b := xyz(track.Points[end].Coordinates)
			cosine := dot(a, b)
			tangent := [3]float64{b[0] - cosine*a[0], b[1] - cosine*a[1], b[2] - cosine*a[2]}
			sine := math.Sqrt(dot(tangent, tangent))
			if sine < 1e-15 {
				continue
			}
			for axis := range tangent {
				tangent[axis] /= sine
			}
			segments = append(segments, waterSegment{trackIndex, end, a, tangent, math.Atan2(sine, cosine)})
		}
	}

	roots := make([]string, len(segments))
	for i, segment := range segments {
		roots[i] = components.root(tracks[segment.track].Points[segment.end].ID)
	}
	anchors := make(map[int][]string)
	splits := make(map[int][]waterAttachment)
	threshold := math.Cos(maxKM / 6371.0088)
	for i, node := range nodes {
		if !slices.Contains(node.Modes, mode) {
			continue
		}
		position := xyz(node.Coordinates)
		best := make(map[string]nearbySegment)
		preferred := false
		for j, segment := range segments {
			if j%256 == 0 {
				if err := ctx.Err(); err != nil {
					return nil, nil, err
				}
			}
			// A point within reach must also be within the segment length
			// plus the snap radius of its start (chord <= angular distance).
			radius := segment.length + maxKM/6371.0088
			if math.Abs(position[2]-segment.start[2]) > radius || math.Abs(position[0]-segment.start[0]) > radius || math.Abs(position[1]-segment.start[1]) > radius {
				continue
			}
			a, b := dot(position, segment.start), dot(position, segment.tangent)
			along := math.Atan2(b, a)
			score := math.Hypot(a, b)
			if along <= 0 || along >= segment.length {
				endScore := a*math.Cos(segment.length) + b*math.Sin(segment.length)
				along, score = 0, a
				if endScore > a {
					along, score = segment.length, endScore
				}
			}
			if score >= threshold {
				// Within a configured corridor, avoid switching between parallel
				// datasets at a terminal. Elsewhere keep all local networks.
				fairway := tracks[segment.track].PreferredFairway
				if preferred && !fairway {
					continue
				}
				if fairway && !preferred {
					clear(best)
					preferred = true
				}
				root := roots[j]
				if previous, found := best[root]; !found || score > previous.score {
					best[root] = nearbySegment{j, along, score}
				}
			}
		}
		// A port can be close to both local fairways and an independent
		// offshore network. Keep one attachment per component.
		for _, match := range best {
			segment := segments[match.index]
			switch match.along {
			case 0:
				anchors[i] = append(anchors[i], tracks[segment.track].Points[segment.end-1].ID)
			case segment.length:
				anchors[i] = append(anchors[i], tracks[segment.track].Points[segment.end].ID)
			default:
				splits[match.index] = append(splits[match.index], waterAttachment{i, match.along})
			}
		}
	}

	// Collect insertions before copying tracks so segments are always indexed
	// against the unmodified source geometry.
	type segmentPosition struct{ track, end int }
	insertions := make(map[segmentPosition][]logistics.TrackPoint, len(splits))
	touched := make(map[int]bool)
	for index, attachments := range splits {
		segment := segments[index]
		key := segmentPosition{segment.track, segment.end}
		touched[segment.track] = true
		slices.SortFunc(attachments, func(a, b waterAttachment) int {
			if a.along < b.along {
				return -1
			}
			if a.along > b.along {
				return 1
			}
			return 0
		})
		previous := -1.0
		var id string
		for _, a := range attachments {
			if a.along != previous {
				id = fmt.Sprintf("water-snap:%d:%d:%d", segment.track, segment.end, len(insertions[key]))
				sine, cosine := math.Sincos(a.along)
				x := segment.start[0]*cosine + segment.tangent[0]*sine
				y := segment.start[1]*cosine + segment.tangent[1]*sine
				z := segment.start[2]*cosine + segment.tangent[2]*sine
				point := logistics.Coordinates{Longitude: math.Atan2(y, x) * 180 / math.Pi, Latitude: math.Atan2(z, math.Hypot(x, y)) * 180 / math.Pi}
				insertions[key] = append(insertions[key], logistics.TrackPoint{ID: id, Coordinates: point})
				previous = a.along
			}
			anchors[a.node] = append(anchors[a.node], id)
		}
	}
	result := slices.Clone(tracks)
	for i := range touched {
		points := make([]logistics.TrackPoint, 0, len(tracks[i].Points))
		for end, point := range tracks[i].Points {
			points = append(points, insertions[segmentPosition{i, end}]...)
			points = append(points, point)
		}
		result[i].Points = points
	}
	return result, anchors, ctx.Err()
}
