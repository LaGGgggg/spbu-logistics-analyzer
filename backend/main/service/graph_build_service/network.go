package graph_build_service

import (
	"context"
	"fmt"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

// Point 0 is reserved for "not attached". Keep both directions for nearest
// facility partitioning, but never traverse a blocked direction in a route.
type arc struct {
	to             int
	distance       float64
	source         string
	blocked        bool
	reverseBlocked bool
}

type network struct {
	ids    map[string]int
	points []logistics.TrackPoint
	arcs   [][]arc
}

// Resolve OSM IDs once, then allocate all adjacency lists in a single block.
// Track order and point order determine the tie-breaking order as before.
func buildNetwork(ctx context.Context, tracks []logistics.Track, mode logistics.TransportMode) (network, error) {
	count := 0
	for _, t := range tracks {
		if t.Mode == mode {
			count += len(t.Points)
		}
	}
	n := network{ids: make(map[string]int, count), points: make([]logistics.TrackPoint, 1, count+1)}
	degree := make([]int, count+1)
	refs := make([]int, 0, count)
	total := 0
	for _, t := range tracks {
		if t.Mode != mode {
			continue
		}
		if err := ctx.Err(); err != nil {
			return n, err
		}
		if len(t.Points) < 2 {
			return n, fmt.Errorf("track %s has fewer than two points", t.ID)
		}
		for j, p := range t.Points {
			if p.ID == "" {
				return n, fmt.Errorf("track point without identity")
			}
			v := n.ids[p.ID]
			if v == 0 {
				if err := p.Coordinates.Validate(); err != nil {
					return n, err
				}
				v = len(n.points)
				n.points = append(n.points, p)
				n.ids[p.ID] = v
			} else if p.Coordinates != n.points[v].Coordinates {
				return n, fmt.Errorf("conflicting track point %s", p.ID)
			}
			if j > 0 {
				degree[refs[len(refs)-1]]++
				degree[v]++
				total += 2
			}
			refs = append(refs, v)
		}
	}
	storage := make([]arc, total)
	n.arcs = make([][]arc, len(n.points))
	for i := range n.points {
		n.arcs[i] = storage[:0:degree[i]]
		storage = storage[degree[i]:]
	}
	for _, t := range tracks {
		if t.Mode != mode {
			continue
		}
		if err := ctx.Err(); err != nil {
			return n, err
		}
		for j := 1; j < len(t.Points); j++ {
			a, b := refs[j-1], refs[j]
			d := distance(n.points[a].Coordinates, n.points[b].Coordinates)
			n.arcs[a] = append(n.arcs[a], arc{to: b, distance: d, source: t.ID, reverseBlocked: t.OneWay})
			n.arcs[b] = append(n.arcs[b], arc{to: a, distance: d, source: t.ID, blocked: t.OneWay})
		}
		refs = refs[len(t.Points):]
	}
	return n, nil
}
