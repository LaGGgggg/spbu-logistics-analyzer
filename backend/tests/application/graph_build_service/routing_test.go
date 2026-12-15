package graph_build_service_test

import (
	"context"
	"slices"
	"testing"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/service/graph_build_service"
)

func TestRailEdgesConnectOnlyAdjacentFacilities(t *testing.T) {

	reference := func(id string, lon, lat float64) logistics.Reference {
		c := logistics.Coordinates{Longitude: lon, Latitude: lat}
		return logistics.Reference{ExternalIDs: []logistics.ExternalID{{Namespace: logistics.ExternalOSMNode, Value: id}}, Modes: []logistics.TransportMode{logistics.TransportRail}, Cargo: true, Source: "test", Coordinates: &c}
	}

	point := func(id string, lon, lat float64) logistics.TrackPoint {
		return logistics.TrackPoint{ID: id, Coordinates: logistics.Coordinates{Longitude: lon, Latitude: lat}}
	}

	mainline := logistics.Track{ID: "osm_way:main", Mode: logistics.TransportRail, Points: []logistics.TrackPoint{
		point("m1", 30.000, 60.000),
		point("m2", 30.010, 60.000),
		point("m3", 30.020, 60.000),
		point("m4", 30.030, 60.000),
		point("m5", 30.040, 60.000),
	}}
	siding := logistics.Track{ID: "osm_way:siding", Mode: logistics.TransportRail, Points: []logistics.TrackPoint{
		point("m3", 30.020, 60.000),
		point("s1", 30.020, 60.003),
	}}

	dataset := logistics.Dataset{
		Tracks: []logistics.Track{mainline, siding},
		References: []logistics.Reference{
			reference("west", 30.000, 60.000),
			reference("middle", 30.020, 60.003),
			reference("east", 30.040, 60.000),
		},
	}

	p := graph_build_service.Service{Policy: logistics.DefaultFreightPolicy(), Source: fixtureSource{dataset}}
	g, err := p.Build(context.Background(), logistics.Region{ID: "r", Name: "r", Bounds: logistics.Bounds{West: 29, East: 31, South: 59, North: 61}})

	if err != nil {
		t.Fatal(err)
	}

	pairs := map[string]bool{}

	for _, edge := range g.Edges {
		pairs[edge.FromNodeID+"->"+edge.ToNodeID] = true
	}

	for _, want := range []string{"osm_node:west->osm_node:middle", "osm_node:middle->osm_node:west", "osm_node:middle->osm_node:east", "osm_node:east->osm_node:middle"} {
		if !pairs[want] {
			t.Errorf("missing direct edge %s; edges=%v", want, pairs)
		}
	}

	if pairs["osm_node:west->osm_node:east"] || pairs["osm_node:east->osm_node:west"] {
		t.Errorf("terminals with an intermediate facility must not link directly; edges=%v", pairs)
	}

	if len(g.Edges) != 4 {
		t.Fatalf("edges=%+v", g.Edges)
	}
}

// A and C both feed a junction that serves B and D. The two shorter
// branches C and D must not hide the through route A -> B, or imply B -> A.
func TestDirectedJunctionOutsideSelection(t *testing.T) {
	point := func(id string, x, y float64) logistics.TrackPoint {
		return logistics.TrackPoint{ID: id, Coordinates: logistics.Coordinates{Longitude: x, Latitude: y}}
	}
	a, b := point("A", 30, 60), point("B", 30.1, 60)
	c, d := point("C", 30.045, 60), point("D", 30.055, 60)
	j := point("J", 30.05, 59.99)
	data := logistics.Dataset{}
	for _, p := range []logistics.TrackPoint{a, b, c, d} {
		data.References = append(data.References, logistics.Reference{
			ExternalIDs: []logistics.ExternalID{{Namespace: logistics.ExternalOSMNode, Value: p.ID}},
			Modes:       []logistics.TransportMode{logistics.TransportRail}, Cargo: true, Source: "test", Coordinates: &p.Coordinates, Name: p.ID,
		})
	}
	for _, line := range [][]logistics.TrackPoint{{a, j}, {c, j}, {j, d}, {j, b}} {
		data.Tracks = append(data.Tracks, logistics.Track{ID: line[0].ID + line[1].ID, Mode: logistics.TransportRail, OneWay: true, Points: line})
	}
	builder := graph_build_service.Service{Policy: logistics.DefaultFreightPolicy(), Source: fixtureSource{data}}
	bounds := logistics.Bounds{West: 29, East: 31, South: 60, North: 61}
	for _, regions := range [][]logistics.RegionExtent{nil, {
		{ID: "west", Name: "West", Bounds: logistics.Bounds{West: 29, East: 30.05, South: 60, North: 61}},
		{ID: "east", Name: "East", Bounds: logistics.Bounds{West: 30.05, East: 31, South: 60, North: 61}},
	}} {
		g, err := builder.Build(t.Context(), logistics.Region{ID: "area", Name: "Area", Bounds: bounds, Regions: regions})
		if err != nil {
			t.Fatal(err)
		}
		requireConnections(t, g, logistics.TransportRail, "A", "B", "D")
		requireConnections(t, g, logistics.TransportRail, "C", "B", "D")
		if len(g.Edges) != 4 {
			t.Fatalf("expected four directed paths, got %d", len(g.Edges))
		}
		for _, edge := range g.Edges {
			if !slices.Contains(edge.Geometry, j.Coordinates) {
				t.Error("path geometry was clipped to the selection")
			}
		}
	}
}
