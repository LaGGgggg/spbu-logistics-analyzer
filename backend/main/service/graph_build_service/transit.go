package graph_build_service

import (
	"slices"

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

// Allow short departures at borders and small outline inaccuracies.
const borderAllowanceKM = 25

type crossing struct {
	from, to string
	mode     logistics.TransportMode
}

// Neighbouring rail partitions can meet thousands of kilometres outside
// the selection. Keep local links, and compare longer transit alternatives
// separately for each direction and mode before clustering or scoring nodes.
func pruneTransit(g *logistics.LogisticsGraph) {
	const alternativeFactor = 1.15
	membership := make(map[string][]string, len(g.Nodes))
	for _, node := range g.Nodes {
		membership[node.ID] = node.RegionIDs
	}
	// A very long loop may be the only direct edge between two regions,
	// even when a shorter route goes through a third selected region.
	// Waterways follow channels and coastlines, so this bound is rail-only.
	g.Edges = slices.DeleteFunc(g.Edges, func(edge logistics.LogisticsEdge) bool {
		if edge.Mode != logistics.TransportRail || edge.DistanceKM <= borderAllowanceKM {
			return false
		}
		direct := distance(edge.Geometry[0], edge.Geometry[len(edge.Geometry)-1])
		return edge.DistanceKM > 2*direct+borderAllowanceKM && longExcursion(edge, g.Regions)
	})

	shortest := make(map[crossing]float64)
	for _, edge := range g.Edges {
		for _, from := range membership[edge.FromNodeID] {
			for _, to := range membership[edge.ToNodeID] {
				if from == to {
					continue
				}
				key := crossing{from, to, edge.Mode}
				if best, ok := shortest[key]; !ok || edge.DistanceKM < best {
					shortest[key] = edge.DistanceKM
				}
			}
		}
	}
	g.Edges = slices.DeleteFunc(g.Edges, func(edge logistics.LogisticsEdge) bool {
		for _, from := range membership[edge.FromNodeID] {
			for _, to := range membership[edge.ToNodeID] {
				if from != to && edge.DistanceKM <= alternativeFactor*shortest[crossing{from, to, edge.Mode}] {
					return false
				}
			}
		}
		return longExcursion(edge, g.Regions)
	})
}

func longExcursion(edge logistics.LogisticsEdge, regions []logistics.RegionExtent) bool {
	if edge.DistanceKM <= borderAllowanceKM {
		return false
	}
	outside := 0.0
	prevInside := inRegions(regions, edge.Geometry[0])
	for i := 1; i < len(edge.Geometry); i++ {
		point := edge.Geometry[i]
		inside := inRegions(regions, point)
		if !inside || !prevInside {
			outside += distance(edge.Geometry[i-1], point)
			if outside > borderAllowanceKM {
				return true
			}
		}
		prevInside = inside
	}
	return false
}
