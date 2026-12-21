package graph_build_service_test

import (
	"errors"
	"strconv"
	"testing"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/service/graph_build_service"
)

// The same extract is built under every policy. A fifth freight station is
// beyond the east boundary and must never leak into the graph.
func TestTerritoryFilters(t *testing.T) {
	dataset := logistics.Dataset{}
	for i, tags := range []map[string]string{
		{"railway": "station", "name": "Грузовая", "freight": "yes"},
		{"railway": "station", "name": "Пассажирская"},
		{"railway": "yard"},
		{"railway": "station", "name": "Закрытая", "disused": "yes"},
		{"railway": "station", "name": "За границей", "freight": "yes"},
	} {
		dataset.Features = append(dataset.Features, logistics.Feature{
			ExternalID:  logistics.ExternalID{Namespace: logistics.ExternalOSMNode, Value: strconv.Itoa(i + 1)},
			Coordinates: logistics.Coordinates{Latitude: 60, Longitude: 30 + float64(i)/10}, Tags: tags,
		})
	}
	builder := graph_build_service.Service{Source: fixtureSource{dataset}, Policy: logistics.DefaultFreightPolicy()}
	for _, tc := range []struct{ level, want int }{
		{0, 4}, {1, 3}, {50, 3}, {51, 2}, {75, 2}, {76, 1}, {100, 1},
	} {
		t.Run(strconv.Itoa(tc.level), func(t *testing.T) {
			region := logistics.Region{ID: "r", Name: "Участок", Optimization: &tc.level,
				Bounds: logistics.Bounds{West: 30, East: 30.3, South: 59, North: 61}}
			g, err := builder.Build(t.Context(), region)
			if err != nil {
				t.Fatal(err)
			}
			c := g.Coverage
			if len(g.Nodes) != tc.want || c.Candidates != 4 || c.Accepted != tc.want || c.Rejected != 4-tc.want {
				t.Fatalf("want %d of 4 candidates, got %+v", tc.want, c)
			}
			for i, n := range g.Nodes {
				if n.ID != "osm_node:"+strconv.Itoa(i+1) {
					t.Fatalf("unexpected selection: %+v", g.Nodes)
				}
			}
			if len(g.Edges) != 0 || len(g.Metrics.PowerLoad) != tc.want {
				t.Fatal("unconnected facilities must stay isolated and ranked")
			}
		})
	}
	t.Run("no freight within bounds", func(t *testing.T) {
		region := logistics.Region{ID: "r", Name: "Участок", Bounds: logistics.Bounds{West: 30.05, East: 30.15, South: 59, North: 61}}
		g, err := builder.Build(t.Context(), region)
		if !errors.Is(err, graph_build_service.ErrNoFreightFacilities) || g.Coverage.Rejected != 1 {
			t.Fatalf("coverage=%+v err=%v", g.Coverage, err)
		}
	})
}
