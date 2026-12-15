package graph_build_service

import (
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

// Only selected facilities become routing anchors. Keep the underlying track
// network intact so a route can cross a gap between non-adjacent regions.
func containsFacility(region logistics.Region, point logistics.Coordinates) bool {
	return region.Bounds.Contains(point) && (len(region.Regions) < 2 || inRegions(region.Regions, point))
}

func inRegions(regions []logistics.RegionExtent, point logistics.Coordinates) bool {
	for _, r := range regions {
		if r.Contains(point) {
			return true
		}
	}
	return false
}
