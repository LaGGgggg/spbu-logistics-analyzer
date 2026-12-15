package graph_build_service

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"slices"
	"sort"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

var ErrNoFreightFacilities = errors.New("no freight facilities matched the filters")

type Service struct {
	Source Source
	Policy logistics.FreightPolicy
}

func (p Service) Build(ctx context.Context, region logistics.Region) (logistics.LogisticsGraph, error) {

	if err := region.Validate(); err != nil {
		return logistics.LogisticsGraph{}, err
	}

	if p.Source == nil {
		return logistics.LogisticsGraph{}, fmt.Errorf("no dataset source configured")
	}

	policy := p.Policy

	if region.Optimization != nil {
		policy.Optimization = *region.Optimization
	}

	if err := policy.Validate(); err != nil {
		return logistics.LogisticsGraph{}, err
	}

	dataset, err := p.Source.Load(ctx, region)

	if err != nil {
		return logistics.LogisticsGraph{}, err
	}

	g := logistics.LogisticsGraph{
		Bounds: &region.Bounds, ID: rand.Text(), RegionID: region.ID, Regions: region.Regions,
		Nodes: []logistics.LogisticsNode{}, Edges: []logistics.LogisticsEdge{},
	}
	g.Coverage = logistics.Coverage{Sources: dataset.Sources, Warnings: dataset.Warnings, UnmatchedReferenceIDs: []string{}, UnroutedNodeModes: []string{}}
	byID := map[string]int{}

	for _, f := range dataset.Features {
		if err := ctx.Err(); err != nil {
			return g, err
		}

		if !containsFacility(region, f.Coordinates) {
			continue
		}

		g.Coverage.Candidates++
		node, ok := policy.Classify(f, dataset.References)

		if !ok {
			g.Coverage.Rejected++
			continue
		}

		if err := f.ExternalID.Validate(); err != nil {
			return g, err
		}

		node.RegionID = region.ID
		mergeNode(&g, byID, node)
	}

	observedNodes := append([]logistics.LogisticsNode(nil), g.Nodes...)

	for _, ref := range dataset.References {
		if !ref.Cargo {
			continue
		}

		if ref.Coordinates != nil && !containsFacility(region, *ref.Coordinates) {
			continue
		}

		g.Coverage.ReferenceTotal++
		matched := false

		for _, node := range observedNodes {
			for _, a := range node.ExternalIDs {
				for _, b := range ref.ExternalIDs {
					if logistics.SameExternalID(a, b) {
						matched = true
					}
				}
			}
		}

		if matched {
			g.Coverage.ReferenceMatched++
			continue
		}

		if len(ref.ExternalIDs) == 0 {
			return g, fmt.Errorf("reference without identity")
		}

		id := string(ref.ExternalIDs[0].Namespace) + ":" + ref.ExternalIDs[0].Value
		g.Coverage.UnmatchedReferenceIDs = append(g.Coverage.UnmatchedReferenceIDs, id)

		if ref.Coordinates == nil {
			continue
		}

		if ref.PhysicalID != "" {
			id = "physical:" + ref.PhysicalID
		}

		node := logistics.LogisticsNode{ID: id, RegionID: region.ID, Name: ref.Name, Coordinates: *ref.Coordinates, Modes: ref.Modes, ExternalIDs: ref.ExternalIDs, Sources: []string{ref.Source}, Kind: "freight_facility", Weight: 1}

		if node.Name == "" {
			node.Name = id
		}

		mergeNode(&g, byID, node)
	}

	sort.Slice(g.Nodes, func(i, j int) bool {
		return g.Nodes[i].ID < g.Nodes[j].ID
	})

	g.Coverage.Accepted = len(g.Nodes)

	if len(g.Nodes) == 0 {
		return g, fmt.Errorf("region %s: %w", region.ID, ErrNoFreightFacilities)
	}

	tracks := dataset.Tracks
	if policy.Optimization <= logistics.NetworkOptimization && len(dataset.PassengerTracks) != 0 {
		tracks = slices.Concat(tracks, dataset.PassengerTracks)
	}
	if err := connect(ctx, &g, tracks, policy); err != nil {
		return g, err
	}

	if len(g.Regions) > 0 {
		for i := range g.Nodes {
			node := &g.Nodes[i]
			node.RegionIDs = []string{}
			for _, region := range g.Regions {
				if region.Contains(node.Coordinates) {
					node.RegionIDs = append(node.RegionIDs, region.ID)
				}
			}
		}
	}

	if len(g.Regions) >= 2 {
		pruneTransit(&g)
	}
	condense(&g, policy.MaximumNodes)

	CalculateMetrics(&g)

	if err := g.Validate(); err != nil {
		return g, err
	}

	return g, nil
}
