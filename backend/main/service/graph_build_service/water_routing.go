package graph_build_service

import (
	"container/heap"
	"context"
	"fmt"
	"slices"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

func connectWater(ctx context.Context, g *logistics.LogisticsGraph, n network, mode logistics.TransportMode, snaps map[int][]string) error {
	anchors := make(map[string][]int)
	for i := range g.Nodes {
		for _, point := range snaps[i] {
			anchors[point] = append(anchors[point], i)
		}
	}
	connected := make([]bool, len(g.Nodes))
	for i := range g.Nodes {
		if err := ctx.Err(); err != nil {
			return err
		}
		if len(snaps[i]) == 0 {
			continue
		}

		distances := make(map[string]float64)
		previous := make(map[string]string)
		sources := make(map[string]string)
		emitted := make(map[int]bool)
		pending := &queue{}
		for _, point := range snaps[i] {
			distances[point] = 0
			*pending = append(*pending, entry{point, 0})
		}
		heap.Init(pending)

		for pending.Len() > 0 {
			if err := ctx.Err(); err != nil {
				return err
			}
			current := heap.Pop(pending).(entry)
			if distances[current.id] != current.distance {
				continue
			}
			if destinations := anchors[current.id]; len(destinations) > 0 && previous[current.id] != "" {
				path := []logistics.Coordinates{}
				var routeSources []string
				for at := current.id; at != ""; at = previous[at] {
					path = append(path, n.points[at])
					if source := sources[at]; source != "" {
						routeSources = append(routeSources, source)
					}
				}
				slices.Reverse(path)
				slices.Sort(routeSources)
				routeSources = slices.Compact(routeSources)

				for _, j := range destinations {
					if emitted[j] {
						continue
					}
					emitted[j] = true
					connected[i], connected[j] = true, true
					from, to := g.Nodes[i].ID, g.Nodes[j].ID
					g.Edges = append(g.Edges, logistics.LogisticsEdge{
						ID: fmt.Sprintf("%s:%s:%s", mode, from, to), FromNodeID: from, ToNodeID: to,
						Mode: mode, DistanceKM: current.distance, Geometry: path, Directed: true, Source: fmt.Sprint(routeSources),
					})
				}
				continue
			}

			for _, arc := range n.arcs[current.id] {
				distance := current.distance + arc.distance
				if known, ok := distances[arc.to]; !ok || distance < known {
					distances[arc.to] = distance
					previous[arc.to], sources[arc.to] = current.id, arc.source
					heap.Push(pending, entry{arc.to, distance})
				}
			}
		}
	}

	for i, node := range g.Nodes {
		if slices.Contains(node.Modes, mode) && !connected[i] {
			g.Coverage.UnroutedNodeModes = append(g.Coverage.UnroutedNodeModes, node.ID+":"+string(mode))
		}
	}
	return nil
}
