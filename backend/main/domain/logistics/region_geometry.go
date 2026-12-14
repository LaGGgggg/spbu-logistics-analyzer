package logistics

import (
	"fmt"
	"math"
	"slices"
)

type RegionGeometry struct {
	Type        string               `json:"type"`
	Coordinates [][][]RegionPosition `json:"coordinates"`
}

// RegionPosition is a GeoJSON [longitude, latitude] coordinate.
type RegionPosition []float64

func (g RegionGeometry) Validate(bounds Bounds) error {
	if g.Type != "MultiPolygon" || len(g.Coordinates) == 0 {
		return fmt.Errorf("region geometry must be a non-empty GeoJSON MultiPolygon")
	}
	for _, polygon := range g.Coordinates {
		if len(polygon) == 0 {
			return fmt.Errorf("region polygon is missing its outer ring")
		}
		for _, ring := range polygon {
			if len(ring) < 4 || !slices.Equal(ring[0], ring[len(ring)-1]) {
				return fmt.Errorf("region polygon rings must be closed and contain at least four positions")
			}
			for _, position := range ring {
				if len(position) != 2 || !bounds.Contains(Coordinates{Longitude: position[0], Latitude: position[1]}) {
					return fmt.Errorf("region polygon position %v must be inside the preset bounds", position)
				}
			}
		}
	}
	return nil
}

func (g RegionGeometry) Contains(c Coordinates) bool {
	for _, polygon := range g.Coordinates {
		inside, boundary := ringPosition(polygon[0], c)
		if boundary {
			return true
		}
		if !inside {
			continue
		}
		inHole := false
		for _, ring := range polygon[1:] {
			inside, boundary := ringPosition(ring, c)
			if boundary {
				return true
			}
			if inside {
				inHole = true
				break
			}
		}
		if !inHole {
			return true
		}
	}
	return false
}

func ringPosition(ring []RegionPosition, c Coordinates) (inside, boundary bool) {
	const epsilon = 1e-9
	x, y := c.Longitude, c.Latitude
	for i := 1; i < len(ring); i++ {
		a, b := ring[i-1], ring[i]
		dx, dy := b[0]-a[0], b[1]-a[1]
		if x >= min(a[0], b[0])-epsilon && x <= max(a[0], b[0])+epsilon &&
			y >= min(a[1], b[1])-epsilon && y <= max(a[1], b[1])+epsilon &&
			math.Abs((x-a[0])*dy-(y-a[1])*dx) <= epsilon*(math.Abs(dx)+math.Abs(dy)) {
			return true, true
		}
		if (a[1] > y) != (b[1] > y) && x < a[0]+(y-a[1])*dx/dy {
			inside = !inside
		}
	}
	return inside, false
}
