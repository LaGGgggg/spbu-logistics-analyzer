package httpapi_test

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"encoding/xml"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/interfaces/httpapi"
	"github.com/gin-gonic/gin"
)

// Only the repository-facing service is replaced. Requests go through the real
// router, mode filtering, metric calculation and export encoders.
type networkQueries struct {
	*queries
	graph logistics.LogisticsGraph
}

func (q *networkQueries) GetGraph(ctx context.Context, id string) (logistics.LogisticsGraph, error) {
	if id != q.graph.ID {
		return q.queries.GetGraph(ctx, id)
	}
	return q.graph, nil
}

func networkFixture(t *testing.T) logistics.LogisticsGraph {
	t.Helper()
	const rail, sea, river = logistics.TransportRail, logistics.TransportSea, logistics.TransportRiver
	node := func(id string, lon float64, modes ...logistics.TransportMode) logistics.LogisticsNode {
		return logistics.LogisticsNode{ID: id, Name: id, RegionID: "test", Weight: 1, Coordinates: logistics.Coordinates{Longitude: lon, Latitude: 60}, Modes: modes}
	}
	a := node("a", 30, rail, sea)
	b := node("b", 31, rail, river)
	port := node("p", 30.5, sea, river)
	port.Name = "Порт & причал"
	port.ExternalIDs = []logistics.ExternalID{{Namespace: logistics.ExternalUNLOCODE, Value: "RUABC"}}
	isolated := node("i", 32, rail)
	edge := func(id string, from, to logistics.LogisticsNode, mode logistics.TransportMode, km float64) logistics.LogisticsEdge {
		return logistics.LogisticsEdge{ID: id, FromNodeID: from.ID, ToNodeID: to.ID, Mode: mode, DistanceKM: km, Directed: mode != rail, Geometry: []logistics.Coordinates{from.Coordinates, to.Coordinates}}
	}
	g := logistics.LogisticsGraph{ID: "demo", RegionID: "test", Nodes: []logistics.LogisticsNode{a, port, b, isolated},
		Edges:    []logistics.LogisticsEdge{edge("ship", a, port, sea, 30.5), edge("barge", port, b, river, 31), edge("train", a, b, rail, 90)},
		Coverage: logistics.Coverage{Candidates: 5, Accepted: 4, Rejected: 1, UnroutedNodeModes: []string{"i:rail"}}}
	if err := g.Validate(); err != nil {
		t.Fatal(err)
	}
	return g
}

func networkRouter(g logistics.LogisticsGraph) http.Handler {
	gin.SetMode(gin.TestMode)
	return httpapi.NewRouter(&networkQueries{queries: &queries{}, graph: g}, testAuth{}, httpapi.AuthOptions{})
}

func readNetwork(t *testing.T, router http.Handler, suffix string, status int) *httptest.ResponseRecorder {
	t.Helper()
	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/graphs/demo"+suffix, nil))
	if w.Code != status {
		t.Fatalf("GET %s: got %d, want %d: %.300s", suffix, w.Code, status, w.Body.String())
	}
	return w
}

func TestNetworkLayers(t *testing.T) {
	r := networkRouter(networkFixture(t))
	for _, tc := range []struct {
		mode         string
		nodes, edges []string
	}{
		{"rail", []string{"a", "b", "i"}, []string{"train"}},
		{"river", []string{"p", "b"}, []string{"barge"}},
		{"sea", []string{"a", "p"}, []string{"ship"}},
		{"", []string{"a", "p", "b", "i"}, []string{"ship", "barge", "train"}},
	} {
		t.Run("mode="+tc.mode, func(t *testing.T) {
			w := readNetwork(t, r, "?mode="+tc.mode, 200)
			var g logistics.LogisticsGraph
			if err := json.Unmarshal(w.Body.Bytes(), &g); err != nil {
				t.Fatal(err)
			}
			if err := g.Validate(); err != nil {
				t.Fatal(err)
			}
			var nodes, edges []string
			for _, n := range g.Nodes {
				nodes = append(nodes, n.ID)
			}
			for _, e := range g.Edges {
				edges = append(edges, e.ID)
			}
			if !slices.Equal(nodes, tc.nodes) || !slices.Equal(edges, tc.edges) {
				t.Fatalf("nodes=%v edges=%v", nodes, edges)
			}
			if g.Metrics == nil || len(g.Metrics.PageRank) != len(tc.nodes) {
				t.Fatalf("metrics=%+v", g.Metrics)
			}
		})
	}
}

func TestNetworkMetrics(t *testing.T) {
	r := networkRouter(networkFixture(t))
	water := map[string]int{"a": 1, "p": 2, "b": 1}
	for _, tc := range []struct {
		query   string
		degrees map[string]int
	}{
		{"?mode=rail", map[string]int{"a": 1, "b": 1, "i": 0}},
		{"?mode=river,sea", water},
		{"?mode=sea&mode=river", water},
		{"?mode=sea,river&mode=sea", water},
		{"?mode=sea", map[string]int{"a": 1, "p": 1}},
		{"", map[string]int{"a": 2, "p": 2, "b": 2, "i": 0}},
	} {
		t.Run("metrics"+tc.query, func(t *testing.T) {
			w := readNetwork(t, r, "/metrics"+tc.query, 200)
			var m logistics.GraphMetrics
			if err := json.Unmarshal(w.Body.Bytes(), &m); err != nil {
				t.Fatal(err)
			}
			degrees := map[string]int{}
			for _, n := range m.PowerLoad {
				degrees[n.NodeID] = n.Degree
			}
			if !maps.Equal(degrees, tc.degrees) || len(m.PowerLoad) != len(tc.degrees) {
				t.Fatalf("degrees=%v, want %v", degrees, tc.degrees)
			}
			for name, values := range map[string]map[string]float64{"pagerank": m.PageRank, "closeness": m.Closeness, "betweenness": m.Betweenness} {
				if len(values) != len(degrees) {
					t.Fatalf("%s=%v", name, values)
				}
				for id := range degrees {
					if _, ok := values[id]; !ok {
						t.Errorf("%s missing %s", name, id)
					}
				}
			}
			if maps.Equal(tc.degrees, water) && m.Betweenness["p"] != 0.5 {
				t.Fatalf("only a → b goes through p: %v", m.Betweenness)
			}
		})
	}
	t.Run("unknown mode mixed with valid mode", func(t *testing.T) { readNetwork(t, r, "/metrics?mode=rail,air", 400) })
}

func TestNetworkCoverage(t *testing.T) {
	w := readNetwork(t, networkRouter(networkFixture(t)), "/coverage", 200)
	var c logistics.Coverage
	if err := json.Unmarshal(w.Body.Bytes(), &c); err != nil {
		t.Fatal(err)
	}
	if c.Candidates != 5 || c.Accepted != 4 || c.Rejected != 1 || !slices.Equal(c.UnroutedNodeModes, []string{"i:rail"}) {
		t.Fatalf("coverage=%+v", c)
	}
}

func TestNetworkDownloads(t *testing.T) {
	r := networkRouter(networkFixture(t))
	for _, format := range []string{"nodes.csv", "edges.csv", "adjacency.csv", "incidence.csv", "geojson", "graphml"} {
		t.Run(format, func(t *testing.T) {
			w := readNetwork(t, r, "/export/"+format, 200)
			if got := w.Header().Get("Content-Disposition"); got != "attachment; filename=graph-"+format {
				t.Fatalf("attachment=%q", got)
			}
			mime := map[string]string{"geojson": "application/geo+json", "graphml": "application/graphml+xml"}[format]
			if mime == "" {
				mime = "text/csv; charset=utf-8"
			}
			if got := w.Header().Get("Content-Type"); got != mime {
				t.Fatalf("type=%s", got)
			}
			switch format {
			case "graphml":
				checkGraphML(t, w.Body.Bytes())
			case "geojson":
				checkGeoJSON(t, w.Body.Bytes())
			default:
				rows, err := csv.NewReader(w.Body).ReadAll()
				if err != nil {
					t.Fatal(err)
				}
				switch format {
				case "nodes.csv":
					if len(rows) != 5 || len(rows[0]) < 7 || rows[2][1] != "Порт & причал" || rows[2][5] != "sea;river" || rows[2][6] != `[{"namespace":"unlocode","value":"RUABC"}]` || rows[4][0] != "i" {
						t.Fatalf("nodes=%v", rows)
					}
				case "edges.csv":
					if len(rows) != 4 || len(rows[0]) < 6 || !slices.Equal(rows[1][:6], []string{"ship", "a", "p", "sea", "30.5", "true"}) || rows[3][5] != "false" {
						t.Fatalf("edges=%v", rows)
					}
				case "adjacency.csv":
					checkMatrix(t, rows, [][]string{
						{"node_id", "a", "p", "b", "i"},
						{"a", "", "30.5", "90", ""},
						{"p", "", "", "31", ""},
						{"b", "90", "", "", ""},
						{"i", "", "", "", ""},
					})
				case "incidence.csv":
					checkMatrix(t, rows, [][]string{
						{"node_id", "ship", "barge", "train"},
						{"a", "-1", "0", "1"},
						{"p", "1", "-1", "0"},
						{"b", "0", "1", "1"},
						{"i", "0", "0", "0"},
					})
				}
			}
		})
	}
}

func checkGeoJSON(t *testing.T, body []byte) {
	t.Helper()
	var collection struct {
		Type     string
		Features []struct {
			ID       string
			Geometry struct {
				Type        string
				Coordinates json.RawMessage
			}
			Properties json.RawMessage
		}
	}
	if err := json.Unmarshal(body, &collection); err != nil {
		t.Fatal(err)
	}
	if collection.Type != "FeatureCollection" || len(collection.Features) != 7 {
		t.Fatalf("features=%d", len(collection.Features))
	}
	var found bool
	for _, f := range collection.Features {
		if f.ID != "ship" {
			continue
		}
		found = true
		var coords [][2]float64
		if err := json.Unmarshal(f.Geometry.Coordinates, &coords); err != nil {
			t.Fatal(err)
		}
		var e logistics.LogisticsEdge
		if err := json.Unmarshal(f.Properties, &e); err != nil {
			t.Fatal(err)
		}
		if f.Geometry.Type != "LineString" || !slices.Equal(coords, [][2]float64{{30, 60}, {30.5, 60}}) || e.Mode != "sea" || e.DistanceKM != 30.5 || !e.Directed || e.FromNodeID != "a" || e.ToNodeID != "p" {
			t.Fatalf("bad sea geometry or properties: %s", body)
		}
	}
	if !found {
		t.Fatal("sea route missing")
	}
}

func checkMatrix(t *testing.T, got, want [][]string) {
	t.Helper()
	if !slices.EqualFunc(got, want, slices.Equal[[]string]) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func checkGraphML(t *testing.T, body []byte) {
	t.Helper()
	type field struct {
		Key   string `xml:"key,attr"`
		Value string `xml:",chardata"`
	}
	var doc struct {
		Keys []struct {
			ID   string `xml:"id,attr"`
			Type string `xml:"attr.type,attr"`
		} `xml:"key"`
		Nodes []struct {
			Data []field `xml:"data"`
		} `xml:"graph>node"`
		Edges []struct {
			ID       string  `xml:"id,attr"`
			Directed bool    `xml:"directed,attr"`
			Data     []field `xml:"data"`
		} `xml:"graph>edge"`
	}
	if err := xml.Unmarshal(body, &doc); err != nil {
		t.Fatal(err)
	}
	if len(doc.Nodes) != 4 || len(doc.Edges) != 3 || doc.Edges[0].ID != "ship" || !doc.Edges[0].Directed || doc.Edges[2].Directed {
		t.Fatalf("wrong graph: %s", body)
	}
	declared := map[string]bool{}
	for _, k := range doc.Keys {
		declared[k.ID] = true
		if k.ID == "weight" && k.Type != "int" {
			t.Fatalf("unexpected weight type %q", k.Type)
		}
	}
	values := func(data []field) map[string]string {
		result := map[string]string{}
		for _, f := range data {
			if !declared[f.Key] {
				t.Fatalf("undeclared GraphML key %q", f.Key)
			}
			result[f.Key] = f.Value
		}
		return result
	}
	for _, n := range doc.Nodes {
		v := values(n.Data)
		if v["weight"] != "1" {
			t.Fatalf("node=%v", v)
		}
	}
	for _, e := range doc.Edges {
		v := values(e.Data)
		if e.ID == "ship" && (v["mode"] != "sea" || v["distance_km"] != "30.5") {
			t.Fatalf("edge=%v", v)
		}
	}
}

func TestOversizedMatrices(t *testing.T) {
	g := networkFixture(t)
	g.Nodes = make([]logistics.LogisticsNode, 5001)
	g.Edges = make([]logistics.LogisticsEdge, 5000)
	r := networkRouter(g)
	for _, format := range []string{"adjacency.csv", "incidence.csv"} {
		t.Run(format, func(t *testing.T) { readNetwork(t, r, "/export/"+format, 422) })
	}
}
