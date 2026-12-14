package logistics_test

import (
	"testing"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

func TestRegionMembershipUsesMultipolygon(t *testing.T) {
	region := logistics.RegionExtent{
		Bounds: logistics.Bounds{West: 0, South: 0, East: 9, North: 9},
		Geometry: &logistics.RegionGeometry{
			Type: "MultiPolygon",
			Coordinates: [][][]logistics.RegionPosition{
				{
					{{0, 0}, {6, 0}, {6, 2}, {4, 2}, {4, 6}, {0, 6}, {0, 0}},
					{{1, 1}, {2, 1}, {2, 2}, {1, 2}, {1, 1}},
				},
				{{{7, 7}, {8, 7}, {8, 8}, {7, 8}, {7, 7}}},
			},
		},
	}
	if err := region.Geometry.Validate(region.Bounds); err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name   string
		x, y   float64
		inside bool
	}{
		{"interior", 3, 3, true},
		{"in bounding box but outside contour", 5, 5, false},
		{"hole", 1.5, 1.5, false},
		{"boundary", 4, 3, true},
		{"hole boundary", 1, 1.5, true},
		{"island", 7.5, 7.5, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := region.Contains(logistics.Coordinates{Longitude: tc.x, Latitude: tc.y}); got != tc.inside {
				t.Fatalf("region membership = %v, want %v", got, tc.inside)
			}
		})
	}
}
