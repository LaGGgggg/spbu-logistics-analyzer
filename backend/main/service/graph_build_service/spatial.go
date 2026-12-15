package graph_build_service

import (
	"math"
	"slices"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

// Index the small set of facilities, then stream network points past them.
// Only compare points within the latitude/longitude window of the snap radius.
type attachment struct {
	node         int
	coordinate   logistics.Coordinates
	maxLongitude float64
	best         float64
	point        string
}

type snapIndex struct {
	rows        map[int][]int
	attachments []attachment
}

func newSnapIndex(nodes []logistics.LogisticsNode, mode logistics.TransportMode, maxKM float64) snapIndex {
	index := snapIndex{rows: make(map[int][]int)}
	latitude := maxKM / 6371.0088 * 180 / math.Pi
	for i, node := range nodes {
		if !slices.Contains(node.Modes, mode) {
			continue
		}
		c := node.Coordinates
		maxLon := 180.0
		if pole := math.Abs(c.Latitude) + latitude; pole < 90 {
			maxLon = latitude / math.Cos(pole*math.Pi/180)
		}
		for row := latitudeRow(c.Latitude - latitude); row <= latitudeRow(c.Latitude+latitude); row++ {
			index.rows[row] = append(index.rows[row], len(index.attachments))
		}
		index.attachments = append(index.attachments, attachment{node: i, coordinate: c, maxLongitude: maxLon, best: maxKM})
	}
	return index
}

func latitudeRow(lat float64) int {
	return int(math.Floor(lat * 100))
}

func (s snapIndex) consider(id string, coordinate logistics.Coordinates) {
	for _, i := range s.rows[latitudeRow(coordinate.Latitude)] {
		a := &s.attachments[i]
		delta := math.Abs(coordinate.Longitude - a.coordinate.Longitude)
		if min(delta, 360-delta) > a.maxLongitude {
			continue
		}
		d := distance(coordinate, a.coordinate)
		if d < a.best || d == a.best && (a.point == "" || id < a.point) {
			a.point, a.best = id, d
		}
	}
}

func xyz(c logistics.Coordinates) [3]float64 {

	lat, lon := c.Latitude*math.Pi/180, c.Longitude*math.Pi/180

	return [3]float64{math.Cos(lat) * math.Cos(lon), math.Cos(lat) * math.Sin(lon), math.Sin(lat)}
}
