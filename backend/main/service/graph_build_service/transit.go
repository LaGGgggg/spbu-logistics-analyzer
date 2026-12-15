package graph_build_service

import (
	"cmp"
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
	keep := selectRailTransit(g, membership)

	// Waterways follow channels and coastlines, so retain their own policy.
	shortest := make(map[crossing]float64)
	for _, edge := range g.Edges {
		if edge.Mode == logistics.TransportRail {
			continue
		}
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
		if edge.Mode == logistics.TransportRail {
			return !keep[edge.ID]
		}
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

func railReachable(links map[string][]string, from, to string) bool {
	seen := map[string]bool{from: true}
	pending := []string{from}
	for len(pending) > 0 {
		id := pending[len(pending)-1]
		pending = pending[:len(pending)-1]
		for _, next := range links[id] {
			if next == to {
				return true
			}
			if !seen[next] {
				seen[next] = true
				pending = append(pending, next)
			}
		}
	}
	return false
}

// selectRailTransit keeps the shortest links needed to join local rail networks.
func selectRailTransit(g *logistics.LogisticsGraph, membership map[string][]string) map[string]bool {
	// A short border crossing may lead to a completely different branch.
	// Process rail links by length, checking actual directed reachability.
	rail := make(map[string][]string)
	var transit, fallback []logistics.LogisticsEdge
	keep := make(map[string]bool)
	for _, e := range g.Edges {
		if e.Mode != logistics.TransportRail {
			continue
		}
		if !longExcursion(e, g.Regions) {
			rail[e.FromNodeID] = append(rail[e.FromNodeID], e.ToNodeID)
			keep[e.ID] = true
			continue
		}
		direct := distance(e.Geometry[0], e.Geometry[len(e.Geometry)-1])
		if e.DistanceKM <= 2*direct+borderAllowanceKM {
			transit = append(transit, e)
		} else if e.DistanceKM <= 2.5*direct+borderAllowanceKM {
			fallback = append(fallback, e)
		}
	}
	byDistance := func(a, b logistics.LogisticsEdge) int {
		return cmp.Compare(a.DistanceKM, b.DistanceKM)
	}
	slices.SortStableFunc(transit, byDistance)
	for _, e := range transit {
		if railReachable(rail, e.FromNodeID, e.ToNodeID) {
			continue
		}
		keep[e.ID] = true
		rail[e.FromNodeID] = append(rail[e.FromNodeID], e.ToNodeID)
	}

	// Some regions are connected only by a winding line. Allow one longer
	// crossing if there is no regional link, even via other selected regions.
	if len(fallback) == 0 {
		return keep
	}
	regions := map[string][]string{}
	link := func(e logistics.LogisticsEdge) {
		for _, from := range membership[e.FromNodeID] {
			for _, to := range membership[e.ToNodeID] {
				if from != to && !slices.Contains(regions[from], to) {
					regions[from] = append(regions[from], to)
				}
			}
		}
	}
	for _, e := range g.Edges {
		if keep[e.ID] {
			link(e)
		}
	}
	slices.SortStableFunc(fallback, byDistance)
	for _, e := range fallback {
		for _, from := range membership[e.FromNodeID] {
			for _, to := range membership[e.ToNodeID] {
				if from != to && !railReachable(regions, from, to) {
					keep[e.ID] = true
					link(e)
				}
			}
		}
	}
	return keep
}
