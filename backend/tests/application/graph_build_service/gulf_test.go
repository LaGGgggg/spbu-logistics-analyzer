package graph_build_service_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/repository/osm"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/service/graph_build_service"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/tests/testutil"
)

func TestGulfRoutes(t *testing.T) {
	catalog, err := osmdata.LoadCatalog(filepath.Join(testutil.FixtureDir(t), "../../main/configs/sources.json"))
	if err != nil {
		t.Fatal(err)
	}
	// Use the shipped fairways and a tiny local extract. A disconnected
	// alternative line close to both ports must not replace the shipping lanes.
	const ports = `<osm version="0.6">
        <node id="1" lon="30.17364" lat="59.88333"><tag k="port" v="cargo"/></node>
        <node id="2" lon="28.43134" lat="59.69357"><tag k="port" v="cargo"/></node>
        <node id="3" lon="28.73528" lat="60.70743"><tag k="port" v="cargo"/></node>
        <way id="4"><nd ref="1"/><nd ref="2"/><tag k="waterway" v="fairway"/></way>
    </osm>`
	dir := t.TempDir()
	local := osmdata.Files{OSM: filepath.Join(dir, "ports.osm")}
	if err := os.WriteFile(local.OSM, []byte(ports), 0600); err != nil {
		t.Fatal(err)
	}
	const id = "spb-leningrad"
	files := catalog.Regions[id]
	local.Routes, local.Fairways = files.Routes, files.Fairways
	catalog.Regions = map[string]osmdata.Files{id: local}
	catalog.CacheDirectory = dir
	builder := graph_build_service.Service{Source: osmdata.NewSource(catalog), Policy: catalog.Policy}
	region := logistics.Region{ID: id, Name: "Gulf", Bounds: *files.Bounds}
	g, err := builder.Build(context.Background(), region)
	if err != nil {
		t.Fatal(err)
	}
	if len(g.Edges) != 6 {
		t.Fatalf("expected directed connections among three ports, got %d", len(g.Edges))
	}
	for _, edge := range g.Edges {
		if edge.Mode != logistics.TransportSea || len(edge.Geometry) < 30 || strings.Contains(edge.Source, "osm_way:4") {
			t.Fatalf("unexpected path %s via %s", edge.ID, edge.Source)
		}
		switch {
		case edge.FromNodeID == "osm_node:3" || edge.ToNodeID == "osm_node:3":
			if !strings.Contains(edge.Source, "marnet:") {
				t.Error("missing Vyborg connection")
			}
		case edge.FromNodeID == "osm_node:1":
			if !strings.Contains(edge.Source, "590538779+590579671") {
				t.Error("wrong westbound lane")
			}
		default:
			if !strings.Contains(edge.Source, "590579670+590538778") {
				t.Error("wrong eastbound lane")
			}
		}
	}
}
