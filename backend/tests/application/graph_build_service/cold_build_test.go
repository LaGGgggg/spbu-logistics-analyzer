package graph_build_service_test

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/repository/config"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/repository/osm"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/service/graph_build_service"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/tests/testutil"
)

func offlineSource(t testing.TB) osmdata.Source {
	t.Helper()
	catalog, err := osmdata.LoadCatalog(filepath.Join(testutil.FixtureDir(t), "../../main/configs/sources.json"))
	if err != nil {
		t.Fatal(err)
	}
	catalog.OverpassURL = ""
	for id, files := range catalog.Regions {
		if files.URL != "" {
			t.Fatalf("%s depends on downloading an extract", id)
		}
		if _, err := os.Stat(files.OSM); err != nil {
			t.Fatal(err)
		}
	}
	// The literal source bypasses both memory and disk indexes.
	return osmdata.Source{Catalog: catalog}
}

func coldKhmao(t testing.TB) (graph_build_service.Service, logistics.Region) {
	t.Helper()
	source := offlineSource(t)
	// The map submits these bounds without an explicit preset ID.
	bounds := logistics.Bounds{West: 59.223, South: 58.589, East: 85.974, North: 65.717}
	resolved, err := source.ResolveArea(context.Background(), bounds)
	if err != nil || resolved.ID != "khmao" {
		t.Fatalf("source=%v err=%v", resolved, err)
	}
	r := logistics.Region{ID: "area-khmao", Name: "ХМАО", Bounds: bounds, SourceID: resolved.ID, SourceVersion: resolved.Version}
	return graph_build_service.Service{Policy: source.Catalog.Policy, Source: source}, r
}

// Follow real directed edges with geometry. A visible but isolated stop is insufficient.
func requireConnections(t *testing.T, g logistics.LogisticsGraph, mode logistics.TransportMode, from string, targets ...string) {
	t.Helper()
	names := map[string]string{}
	var queue []string
	for _, n := range g.Nodes {
		names[n.ID] = n.Name
		if n.Name == from {
			queue = append(queue, n.ID)
		}
	}
	if len(queue) == 0 {
		t.Fatalf("missing %s", from)
	}
	next := map[string][]string{}
	for _, e := range g.Edges {
		if e.Mode == mode && len(e.Geometry) >= 2 {
			next[e.FromNodeID] = append(next[e.FromNodeID], e.ToNodeID)
		}
	}
	seen, reached := map[string]bool{}, map[string]bool{}
	for len(queue) > 0 {
		id := queue[0]
		queue = queue[1:]
		if seen[id] {
			continue
		}
		seen[id], reached[names[id]] = true, true
		queue = append(queue, next[id]...)
	}
	for _, name := range targets {
		if !reached[name] {
			t.Errorf("no %s path from %s to %s", mode, from, name)
		}
	}
}

func TestDefaultBalticLineWithoutCacheOrNetwork(t *testing.T) {
	source := offlineSource(t)
	bounds := logistics.Bounds{West: 29.418, South: 59.604, East: 30.756, North: 60.266}
	resolved, err := source.ResolveArea(t.Context(), bounds)
	if err != nil || resolved.ID != "spb-leningrad" {
		t.Fatalf("source=%v err=%v", resolved, err)
	}
	r := logistics.Region{ID: "area-spb", Name: "Санкт-Петербург", Bounds: bounds, SourceID: resolved.ID, SourceVersion: resolved.Version}
	builder := graph_build_service.Service{Policy: source.Catalog.Policy, Source: source}
	g, err := builder.Build(t.Context(), r)
	if err != nil {
		t.Fatal(err)
	}
	const baltic = "Санкт-Петербург-Балтийский"
	requireConnections(t, g, logistics.TransportRail, baltic, "Дачное", "Ульянка", "Лигово", "Стрельна", "Новый Петергоф", "Старый Петергоф")
	for _, n := range g.Nodes {
		if n.Name == "Балтийская" {
			t.Error("metro station in rail network")
		}
	}
	strict := logistics.MaximumOptimization
	r.Optimization = &strict
	g, err = builder.Build(t.Context(), r)
	if err != nil {
		t.Fatal(err)
	}
	for _, n := range g.Nodes {
		if n.Name == baltic || n.Name == "Дачное" {
			t.Errorf("passenger stop %s in freight-only graph", n.Name)
		}
	}
}

func TestKhmaoWithoutCacheOrNetwork(t *testing.T) {
	builder, r := coldKhmao(t)
	g, err := builder.Build(context.Background(), r)
	if err != nil {
		t.Fatal(err)
	}
	if len(g.Nodes) < 2 || g.Coverage.ReferenceMatched != 26 || len(g.Edges) == 0 {
		t.Fatalf("unexpected freight coverage: %d nodes, %d matches, %d edges", len(g.Nodes), g.Coverage.ReferenceMatched, len(g.Edges))
	}
	requireConnections(t, g, logistics.TransportRiver, "Ханты-Мансийск", "Речной вокзал пгт.Приобье", "Цингалы", "Берёзово")
	for _, e := range g.Edges {
		if e.Mode == logistics.TransportSea {
			t.Error("unexpected sea edge in Khmao")
			break
		}
	}
	names := map[string]string{}
	for _, n := range g.Nodes {
		names[n.ID] = n.Name
	}
	for _, edge := range g.Edges {
		if edge.Mode == logistics.TransportRail && names[edge.FromNodeID] == "Сургут" && names[edge.ToNodeID] == "Чёрный Мыс" && len(edge.Geometry) > 2 {
			return
		}
	}
	t.Error("missing rail geometry from Surgut to Chyorny Mys")
}

func BenchmarkColdKhmao(b *testing.B) {
	builder, r := coldKhmao(b)
	b.ReportAllocs()
	for b.Loop() {
		if _, err := builder.Build(context.Background(), r); err != nil {
			b.Fatal(err)
		}
	}
}

func TestBundledRegionsWithDefaultFilters(t *testing.T) {
	t.Setenv("REGIONS_FILE", filepath.Join(testutil.FixtureDir(t), "../../main/configs/regions.json"))
	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	source := offlineSource(t)
	builder := graph_build_service.Service{Policy: source.Catalog.Policy, Source: source}
	for _, region := range cfg.Regions {
		t.Run(region.ID, func(t *testing.T) {
			resolved, err := source.ResolveArea(t.Context(), region.Bounds)
			if err != nil {
				t.Fatal(err)
			}
			region.SourceID, region.SourceVersion = resolved.ID, resolved.Version
			g, err := builder.Build(t.Context(), region)
			if err != nil {
				t.Fatal(err)
			}
			if len(g.Edges) == 0 || g.Coverage.ReferenceMatched != g.Coverage.ReferenceTotal {
				t.Fatalf("edges=%d unmatched=%v", len(g.Edges), g.Coverage.UnmatchedReferenceIDs)
			}
		})
	}
}

func TestMapRailRegionsWithoutNetwork(t *testing.T) {
	catalog := offlineSource(t).Catalog
	catalog.CacheDirectory = ""
	source := osmdata.NewSource(catalog)
	builder := graph_build_service.Service{Policy: source.Catalog.Policy, Source: source}
	count := 0
	for id, files := range source.Catalog.Regions {
		if !files.RailOnly {
			continue
		}
		count++
		t.Run(id, func(t *testing.T) {
			bounds := *files.Bounds
			resolved, err := source.ResolveArea(t.Context(), bounds)
			if err != nil || resolved.ID != id {
				t.Fatalf("source=%v err=%v", resolved, err)
			}
			r := logistics.Region{ID: "area-" + id, Name: id, Bounds: bounds, SourceID: id, SourceVersion: resolved.Version}
			strict := logistics.MaximumOptimization
			r.Optimization = &strict
			g, err := builder.Build(t.Context(), r)
			if err != nil {
				t.Fatal(err)
			}
			if len(g.Edges) == 0 || len(g.Nodes) != g.Coverage.ReferenceTotal || len(g.Coverage.UnmatchedReferenceIDs) > 0 {
				t.Fatalf("unexpected rail coverage: %d nodes, %d references, %d edges", len(g.Nodes), g.Coverage.ReferenceTotal, len(g.Edges))
			}
			// This extract is clipped to a polygon, not the entire enclosing rectangle.
			bounds.East -= 0.001
			if sub, _ := source.ResolveArea(t.Context(), bounds); sub.ID == id {
				t.Fatal("map-only source used for an arbitrary rectangle")
			}
		})
	}
	if count == 0 {
		t.Fatal("missing regional rail inputs")
	}
}

func TestInterregionalColdBuild(t *testing.T) {
	source := offlineSource(t)
	// The envelope of all map selections must have a transit source even
	// with networking disabled. Individual rectangles still resolve normally.
	var all []logistics.RegionExtent
	for i := 1; i <= 86; i++ {
		r, ok := source.MapRegion(fmt.Sprintf("map-%d", i))
		if !ok {
			t.Fatalf("missing outline %d", i)
		}
		all = append(all, logistics.RegionExtent{ID: r.ID, Name: r.Name, Bounds: r.Bounds, Geometry: r.Geometry})
	}
	whole := logistics.Bounds{West: 19, South: 41, East: 180, North: 83}
	if resolved, err := source.ResolveRegions(t.Context(), whole, all); err != nil || resolved.ID != "interregional" {
		t.Fatalf("source=%v err=%v", resolved, err)
	}
	if _, err := source.ResolveArea(t.Context(), whole); err == nil {
		t.Fatal("overview used for arbitrary rectangle")
	}

	t.Setenv("REGIONS_FILE", filepath.Join(testutil.FixtureDir(t), "../../main/configs/regions.json"))
	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	bounds := logistics.Bounds{West: 27.31, South: 51, East: 114, North: 82}
	r := logistics.Region{ID: "regions-test", Name: "Псковская область и Красноярский край", Bounds: bounds}
	for _, preset := range cfg.Regions {
		if preset.ID == "pskov" || preset.ID == "krasnoyarsk-krai" {
			r.Regions = append(r.Regions, logistics.RegionExtent{ID: preset.ID, Name: preset.Name, Bounds: preset.Bounds, Geometry: preset.Geometry})
		}
	}
	resolved, err := source.ResolveRegions(t.Context(), bounds, r.Regions)
	if err != nil || resolved.ID != "interregional" {
		t.Fatalf("source=%v err=%v", resolved, err)
	}
	r.SourceID, r.SourceVersion = resolved.ID, resolved.Version
	builder := graph_build_service.Service{Policy: source.Catalog.Policy, Source: source}
	g, err := builder.Build(t.Context(), r)
	if err != nil {
		t.Fatal(err)
	}
	if len(g.Nodes) != g.Coverage.Accepted || len(g.Nodes) <= 3000 {
		t.Fatalf("large routes must retain every accepted station: %d of %d", len(g.Nodes), g.Coverage.Accepted)
	}
	if g.Metrics == nil || len(g.Metrics.PowerLoad) != len(g.Nodes) || len(g.Metrics.Betweenness) != 0 || len(g.Metrics.Closeness) != 0 {
		t.Fatal("large graphs should keep degree and omit exact all-pairs centrality")
	}

	links := map[string][]string{}
	for _, e := range g.Edges {
		if e.Mode == logistics.TransportRail {
			links[e.FromNodeID] = append(links[e.FromNodeID], e.ToNodeID)
		}
	}
	for _, from := range r.Regions {
		queue := []string{}
		reached := map[string]bool{}
		for _, n := range g.Nodes {
			if slices.Contains(n.RegionIDs, from.ID) {
				queue = append(queue, n.ID)
			}
		}
		for len(queue) > 0 {
			id := queue[0]
			queue = queue[1:]
			if reached[id] {
				continue
			}
			reached[id] = true
			queue = append(queue, links[id]...)
		}
		if !slices.ContainsFunc(g.Nodes, func(n logistics.LogisticsNode) bool {
			return reached[n.ID] && len(n.RegionIDs) > 0 && !slices.Contains(n.RegionIDs, from.ID)
		}) {
			t.Errorf("no railway transit from %s", from.ID)
		}
	}
}

func TestSamaraOrenburgFullTransit(t *testing.T) {
	for _, ids := range [][]string{{"map-84", "map-33"}, {"map-84", "map-33", "map-51"}} {
		t.Run(fmt.Sprint(ids), func(t *testing.T) { checkVolgaRoutes(t, ids) })
	}
}

func buildMapRegions(t *testing.T, ids []string) (logistics.Region, logistics.LogisticsGraph) {
	t.Helper()
	source := offlineSource(t)
	region := logistics.Region{ID: "regions-test", Name: "Выбор на карте"}
	for _, id := range ids {
		r, ok := source.MapRegion(id)
		if !ok {
			t.Fatalf("missing map outline %s", id)
		}
		if len(region.Regions) == 0 {
			region.Bounds = r.Bounds
		}
		a, b := region.Bounds, r.Bounds
		region.Bounds = logistics.Bounds{
			West: min(a.West, b.West), East: max(a.East, b.East),
			South: min(a.South, b.South), North: max(a.North, b.North),
		}
		region.Regions = append(region.Regions, logistics.RegionExtent{ID: id, Name: r.Name, Bounds: r.Bounds, Geometry: r.Geometry})
	}
	resolved, err := source.ResolveRegions(t.Context(), region.Bounds, region.Regions)
	if err != nil {
		t.Fatal(err)
	}
	region.SourceID, region.SourceVersion = resolved.ID, resolved.Version
	builder := graph_build_service.Service{Policy: source.Catalog.Policy, Source: source}
	g, err := builder.Build(t.Context(), region)
	if err != nil {
		t.Fatal(err)
	}
	return region, g
}

func TestInterregionalRailContinuity(t *testing.T) {
	for _, tc := range []struct {
		ids      []string
		from, to string
	}{
		{[]string{"map-83", "map-44"}, "Пермь II", "Нижний Бестях"},
		{[]string{"map-52", "map-53"}, "Екатеринбург-Пассажирский", "Сургут"},
		{[]string{"map-2", "map-47"}, "Псков-Пассажирский", "Красноярск"},
		{[]string{"map-84", "map-57"}, "Самара", "Казань-Пассажирская"},
		{[]string{"map-84", "map-52"}, "Самара", "Екатеринбург-Пассажирский"},
		{[]string{"map-83", "map-47", "map-44"}, "Пермь II", "Нижний Бестях"},
	} {
		t.Run(tc.from+"-"+tc.to, func(t *testing.T) {
			_, g := buildMapRegions(t, tc.ids)
			requireConnections(t, g, logistics.TransportRail, tc.from, tc.to)
			requireConnections(t, g, logistics.TransportRail, tc.to, tc.from)
		})
	}
}

func checkVolgaRoutes(t *testing.T, ids []string) {
	region, g := buildMapRegions(t, ids)
	if !slices.ContainsFunc(g.Nodes, func(node logistics.LogisticsNode) bool {
		return len(node.RegionIDs) == 0 && region.Bounds.Contains(node.Coordinates)
	}) {
		t.Fatal("missing stations between the selected region outlines")
	}
	// The graph retains the geometry of routes even past the edge of
	// the enclosing rectangle.
	if !slices.ContainsFunc(g.Edges, func(edge logistics.LogisticsEdge) bool {
		return edge.Mode == logistics.TransportRail && slices.ContainsFunc(edge.Geometry, func(point logistics.Coordinates) bool {
			return !region.Bounds.Contains(point)
		})
	}) {
		t.Error("transit outside the selected bounds was discarded")
	}
	requireConnections(t, g, logistics.TransportRail, "Самара", "Кинель", "Бузулук", "Оренбург", "Орск")
	requireConnections(t, g, logistics.TransportRail, "Оренбург", "Самара")
}
