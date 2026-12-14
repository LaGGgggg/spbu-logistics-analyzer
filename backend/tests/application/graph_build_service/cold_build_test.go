package graph_build_service_test

import (
	"context"
	"os"
	"path/filepath"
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

func TestKhmaoWithoutCacheOrNetwork(t *testing.T) {
	builder, r := coldKhmao(t)
	g, err := builder.Build(context.Background(), r)
	if err != nil {
		t.Fatal(err)
	}
	if len(g.Nodes) < 2 || g.Coverage.ReferenceMatched != 26 || len(g.Edges) == 0 {
		t.Fatalf("unexpected freight coverage: %d nodes, %d matches, %d edges", len(g.Nodes), g.Coverage.ReferenceMatched, len(g.Edges))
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
	source := offlineSource(t)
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
