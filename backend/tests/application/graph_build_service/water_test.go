package graph_build_service_test

import (
	"context"
	"math"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/repository/osm"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/service/graph_build_service"
)

func TestWaterRoutesFromOSM(t *testing.T) {
	path := filepath.Join(t.TempDir(), "water.osm")
	const water = `<osm version="0.6">
	  <node id="1" lat="60.0001" lon="30.002"><tag k="port" v="cargo"/></node>
	  <node id="2" lat="60.0001" lon="30.017"><tag k="port" v="cargo"/></node>
	  <node id="3" lat="60.021" lon="30.002"><tag k="port" v="cargo"/><tag k="port:type" v="inland_port"/></node>
	  <node id="4" lat="60.021" lon="30.017"><tag k="port" v="cargo"/><tag k="port:type" v="inland_port"/></node>
	  <node id="5" lat="60.04" lon="30.017"><tag k="port" v="cargo"/></node>
	  <node id="11" lat="60" lon="29.98"/><node id="12" lat="60" lon="30.04"/>
	  <node id="13" lat="60.02" lon="29.98"/><node id="14" lat="60.02" lon="30.04"/>
	  <node id="15" lat="60.04" lon="29.98"/><node id="16" lat="60.04" lon="30.04"/>
	  <way id="101"><nd ref="11"/><nd ref="12"/><tag k="seamark:type" v="recommended_track"/></way>
	  <way id="102"><nd ref="13"/><nd ref="14"/><tag k="waterway" v="fairway"/><tag k="CEMT" v="Vb"/><tag k="oneway:ship" v="-1"/></way>
	  <way id="103"><nd ref="15"/><nd ref="16"/><tag k="waterway" v="fairway"/><tag k="ship" v="no"/></way>
	</osm>`
	if err := os.WriteFile(path, []byte(water), 0600); err != nil {
		t.Fatal(err)
	}
	policy := logistics.DefaultFreightPolicy()
	policy.MaximumSnapKM = 0.05
	policy.MaximumWaterSnapKM = 0.3
	source := osmdata.Source{Catalog: osmdata.Catalog{MaximumObjects: 100, Policy: policy, Regions: map[string]osmdata.Files{"water": {OSM: path}}}}
	pipeline := graph_build_service.Service{Source: source, Policy: policy}
	region := logistics.Region{ID: "water", Name: "Test", Bounds: logistics.Bounds{West: 30, South: 59.999, East: 30.02, North: 60.05}}
	g, err := pipeline.Build(context.Background(), region)
	if err != nil {
		t.Fatal(err)
	}
	if len(g.Edges) != 3 {
		t.Fatalf("expected two sea directions and one river direction: %+v", g.Edges)
	}
	for _, edge := range g.Edges {
		if len(edge.Geometry) != 2 || edge.DistanceKM < 0.82 || edge.DistanceKM > 0.85 {
			t.Fatalf("expected distance between segment projections: %+v", edge)
		}
		for _, point := range edge.Geometry {
			if math.Abs(point.Longitude-30.002) > 0.0001 && math.Abs(point.Longitude-30.017) > 0.0001 {
				t.Fatalf("geometry used a far segment endpoint: %+v", edge.Geometry)
			}
		}
		switch edge.Mode {
		case logistics.TransportSea:
			if edge.Source != "[osm_way:101]" {
				t.Fatalf("invalid sea provenance: %+v", edge)
			}
		case logistics.TransportRiver:
			if edge.FromNodeID != "osm_node:4" || edge.ToNodeID != "osm_node:3" || edge.Source != "[osm_way:102]" {
				t.Fatalf("reverse ship direction or provenance lost: %+v", edge)
			}
		default:
			t.Fatalf("unexpected edge: %+v", edge)
		}
	}
	if !slices.Contains(g.Coverage.UnroutedNodeModes, "osm_node:5:sea") {
		t.Fatal("port next to a prohibited fairway must remain unrouted")
	}
}

func TestWaterRoutesUseDisconnectedSourcesWithoutInventingJunctions(t *testing.T) {
	features := []logistics.Feature{}
	for _, port := range []struct {
		id       string
		lat, lon float64
	}{{"1", 60, 30.015}, {"2", 60.006, 30.02}, {"3", 59.994, 30.02}} {
		features = append(features, logistics.Feature{
			ExternalID:  logistics.ExternalID{Namespace: logistics.ExternalOSMNode, Value: port.id},
			Coordinates: logistics.Coordinates{Longitude: port.lon, Latitude: port.lat},
			Tags:        map[string]string{"port": "cargo"},
		})
	}
	track := func(id string, lat float64) logistics.Track {
		return logistics.Track{ID: id, Mode: logistics.TransportSea, Points: []logistics.TrackPoint{
			{ID: id + ":a", Coordinates: logistics.Coordinates{Longitude: 30, Latitude: lat}},
			{ID: id + ":b", Coordinates: logistics.Coordinates{Longitude: 30.04, Latitude: lat}},
		}}
	}
	pipeline := graph_build_service.Service{
		Policy: logistics.DefaultFreightPolicy(),
		Source: fixtureSource{logistics.Dataset{Features: features, Tracks: []logistics.Track{track("osm", 59.994), track("supplement", 60.006)}}},
	}
	g, err := pipeline.Build(context.Background(), logistics.Region{ID: "r", Name: "r", Bounds: logistics.Bounds{West: 29, East: 31, South: 59, North: 61}})
	if err != nil {
		t.Fatal(err)
	}
	if len(g.Edges) != 4 {
		t.Fatalf("both networks should connect to the middle port: %+v", g.Edges)
	}
	for _, edge := range g.Edges {
		if edge.FromNodeID != "osm_node:1" && edge.ToNodeID != "osm_node:1" {
			t.Fatalf("invented a junction between disconnected waterways: %+v", edge)
		}
	}
}
