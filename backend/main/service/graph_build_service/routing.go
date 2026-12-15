package graph_build_service

import (
	"container/heap"
	"context"
	"fmt"
	"math"
	"slices"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

type entry struct {
	id       int
	distance float64
}

type queue struct {
	items  []entry
	points []logistics.TrackPoint
}

func (q queue) Len() int {
	return len(q.items)
}

func (q queue) Less(i, j int) bool {

	if q.items[i].distance == q.items[j].distance {
		return q.points[q.items[i].id].ID < q.points[q.items[j].id].ID
	}

	return q.items[i].distance < q.items[j].distance
}

func (q queue) Swap(i, j int) {
	q.items[i], q.items[j] = q.items[j], q.items[i]
}

func (q *queue) Push(x any) {
	q.items = append(q.items, x.(entry))
}

func (q *queue) Pop() any {

	old := q.items
	x := old[len(old)-1]
	q.items = old[:len(old)-1]

	return x
}

func distance(a, b logistics.Coordinates) float64 {

	const r = math.Pi / 180
	dlat := (b.Latitude - a.Latitude) * r
	dlon := (b.Longitude - a.Longitude) * r
	h := math.Sin(dlat/2)*math.Sin(dlat/2) + math.Cos(a.Latitude*r)*math.Cos(b.Latitude*r)*math.Sin(dlon/2)*math.Sin(dlon/2)

	return 6371.0088 * 2 * math.Asin(math.Sqrt(math.Min(1, h)))
}

func connect(ctx context.Context, g *logistics.LogisticsGraph, tracks []logistics.Track, policy logistics.FreightPolicy) error {

	waterSnap := policy.MaximumWaterSnapKM
	if waterSnap == 0 {
		waterSnap = policy.MaximumSnapKM
	}
	for _, mode := range []logistics.TransportMode{logistics.TransportRail, logistics.TransportRiver, logistics.TransportSea} {
		if err := ctx.Err(); err != nil {
			return err
		}

		modeTracks := tracks
		var waterSnaps map[int][]string
		water := mode == logistics.TransportRiver || mode == logistics.TransportSea
		if water {
			var err error
			modeTracks, waterSnaps, err = attachWaterPorts(ctx, g.Nodes, tracks, mode, waterSnap)
			if err != nil {
				return err
			}
		}
		n, err := buildNetwork(ctx, modeTracks, mode)
		if err != nil {
			return err
		}
		if water {
			if err := connectWater(ctx, g, n, mode, waterSnaps); err != nil {
				return err
			}
			continue
		}

		anchors := map[int][]int{}
		snaps := make([]int, len(g.Nodes))
		index := newSnapIndex(g.Nodes, mode, policy.MaximumSnapKM)
		for _, p := range n.points[1:] {
			index.consider(p.ID, p.Coordinates)
		}
		for _, a := range index.attachments {
			i, best := a.node, n.ids[a.point]
			node := g.Nodes[i]
			if best == 0 {
				g.Coverage.UnroutedNodeModes = append(g.Coverage.UnroutedNodeModes, node.ID+":"+string(mode))
				continue
			}

			anchors[best] = append(anchors[best], i)
			snaps[i] = best
		}

		for point, attached := range anchors {
			if len(attached) > 1 {
				g.Coverage.Warnings = append(g.Coverage.Warnings, "Several facilities share network attachment "+n.points[point].ID+"; no artificial edge added")
			}
		}

		if len(anchors) < 2 {
			continue
		}
		labels, err := n.partition(ctx, anchors, false)
		if err != nil {
			return err
		}

		// On one-way lines the nearest station that can reach a point
		// may differ from the nearest station reachable from it.
		reverse := labels
		directed := slices.ContainsFunc(modeTracks, func(t logistics.Track) bool { return t.Mode == mode && t.OneWay })
		if directed {
			reverse, err = n.partition(ctx, anchors, true)
			if err != nil {
				return err
			}
		}
		pairs := map[[2]int]bool{}

		for from, arcs := range n.arcs {
			i := labels[from]
			if i < 0 {
				continue
			}

			for _, a := range arcs {
				if a.blocked {
					continue
				}
				j := reverse[a.to]
				if j < 0 || i == j {
					continue
				}

				pairs[[2]int{i, j}] = true
			}
		}

		bridge := directed && len(g.Regions) >= 2
		if bridge {
			if err := n.bridgeDirected(ctx, labels, reverse, pairs); err != nil {
				return err
			}
		}
		ordered := make([][2]int, 0, len(pairs))

		for pair := range pairs {
			ordered = append(ordered, pair)
		}

		slices.SortFunc(ordered, func(a, b [2]int) int {
			if a[0] != b[0] {
				return a[0] - b[0]
			}

			return a[1] - b[1]
		})

		search := railSearch{
			prev:     make([]int, len(n.points)),
			source:   make([]string, len(n.points)),
			distance: make([]float64, len(n.points)),
			seen:     make([]int, len(n.points)),
			pending:  queue{points: n.points},
		}
		for _, pair := range ordered {
			if err := ctx.Err(); err != nil {
				return err
			}

			d, path, routeSources, ok := search.route(ctx, n, pair[0], pair[1], labels, reverse, snaps, bridge)
			if !ok {
				continue
			}
			source := fmt.Sprint(routeSources)
			for _, f := range anchors[snaps[pair[0]]] {
				for _, t := range anchors[snaps[pair[1]]] {
					from, to := g.Nodes[f].ID, g.Nodes[t].ID
					g.Edges = append(g.Edges, logistics.LogisticsEdge{
						ID: fmt.Sprintf("%s:%s:%s", mode, from, to), FromNodeID: from, ToNodeID: to,
						Mode: mode, DistanceKM: d, Geometry: path, Directed: true, Source: source,
					})
				}
			}
		}
	}

	return ctx.Err()
}

func (n network) partition(ctx context.Context, anchors map[int][]int, reverse bool) ([]int, error) {
	labels := make([]int, len(n.points))
	for i := range labels {
		labels[i] = -1
	}
	dist := make([]float64, len(n.points))
	visited := make([]bool, len(n.points))
	q := &queue{points: n.points}
	for point, attached := range anchors {
		labels[point] = attached[0]
		q.items = append(q.items, entry{point, 0})
	}
	heap.Init(q)
	for q.Len() > 0 {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		cur := heap.Pop(q).(entry)
		if visited[cur.id] {
			continue
		}
		visited[cur.id] = true
		for _, a := range n.arcs[cur.id] {
			if visited[a.to] || (!reverse && a.blocked) || (reverse && a.reverseBlocked) {
				continue
			}
			d := cur.distance + a.distance
			if labels[a.to] < 0 || d < dist[a.to] || d == dist[a.to] && labels[cur.id] < labels[a.to] {
				dist[a.to], labels[a.to] = d, labels[cur.id]
				heap.Push(q, entry{a.to, d})
			}
		}
	}
	return labels, nil
}

// The same buffers serve all neighbouring pairs. A search only reads
// distances marked with its generation, so clearing the whole network
// between two short local routes is unnecessary.
type railSearch struct {
	prev, seen []int
	distance   []float64
	source     []string
	generation int
	pending    queue
}

func (s *railSearch) route(ctx context.Context, n network, from, to int, labels, reverse, snaps []int, bridge bool) (float64, []logistics.Coordinates, []string, bool) {
	start, target := snaps[from], snaps[to]
	s.generation++
	s.seen[start], s.distance[start] = s.generation, 0
	q := &s.pending
	q.items = append(q.items[:0], entry{start, 0})
	for q.Len() > 0 && ctx.Err() == nil {
		cur := heap.Pop(q).(entry)
		if cur.distance != s.distance[cur.id] {
			continue
		}
		if cur.id == target {
			var path []logistics.Coordinates
			var sources []string
			for at := target; ; at = s.prev[at] {
				path = append(path, n.points[at].Coordinates)
				if at == start {
					break
				}
				sources = append(sources, s.source[at])
			}
			slices.Reverse(path)
			slices.Sort(sources)
			return cur.distance, path, slices.Compact(sources), true
		}
		for _, a := range n.arcs[cur.id] {
			through := bridge && labels[a.to] != reverse[a.to] && reverse[a.to] >= 0
			if a.blocked || (!through && labels[a.to] != from && reverse[a.to] != to) {
				continue
			}
			d := cur.distance + a.distance
			if s.seen[a.to] != s.generation || d < s.distance[a.to] {
				s.seen[a.to], s.distance[a.to] = s.generation, d
				s.prev[a.to], s.source[a.to] = cur.id, a.source
				heap.Push(q, entry{a.to, d})
			}
		}
	}
	return 0, nil, nil, false
}

// A one-way junction may be closest to station A on the way in but B on
// the way out. Neither station necessarily lies on the through track.
// Walk these ambiguous stretches until both labels agree again.
func (n network) bridgeDirected(ctx context.Context, forward, reverse []int, pairs map[[2]int]bool) error {
	starts := map[int][]int{}
	for v, arcs := range n.arcs {
		if forward[v] < 0 || forward[v] != reverse[v] {
			continue
		}
		for _, a := range arcs {
			if !a.blocked && reverse[a.to] >= 0 && forward[a.to] != reverse[a.to] {
				starts[forward[v]] = append(starts[forward[v]], a.to)
			}
		}
	}
	seen := make([]int, len(n.points))
	for from, work := range starts {
		for len(work) > 0 {
			if err := ctx.Err(); err != nil {
				return err
			}
			v := work[len(work)-1]
			work = work[:len(work)-1]
			if seen[v] == from+1 {
				continue
			}
			seen[v] = from + 1
			if forward[v] == reverse[v] {
				if forward[v] != from {
					pairs[[2]int{from, forward[v]}] = true
				}
				continue
			}
			for _, a := range n.arcs[v] {
				if !a.blocked && reverse[a.to] >= 0 && seen[a.to] != from+1 {
					work = append(work, a.to)
				}
			}
		}
	}
	return nil
}
