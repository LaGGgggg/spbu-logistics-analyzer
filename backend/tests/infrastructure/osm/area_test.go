package osmdata_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/repository/osm"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/service/logistics_service"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/tests/testutil"
)

func TestAreaSelectsSmallestCoveringSource(t *testing.T) {

	large := logistics.Bounds{West: 20, South: 50, East: 40, North: 70}
	small := logistics.Bounds{West: 29, South: 59, East: 31, North: 61}
	s := osmdata.Source{Catalog: osmdata.Catalog{Policy: logistics.DefaultFreightPolicy(), Regions: map[string]osmdata.Files{"large": {Bounds: &large}, "small": {Bounds: &small}}}}
	r, err := s.ResolveArea(context.Background(), small)

	if err != nil || r.ID != "small" {
		t.Fatalf("source=%+v %v", r, err)
	}

	outside := logistics.Bounds{West: 1, South: 1, East: 2, North: 2}

	if _, err := s.ResolveArea(context.Background(), outside); !errors.Is(err, logistics_service.ErrAreaUnavailable) {
		t.Fatalf("outside coverage: %v", err)
	}

	s.Catalog.OverpassURL = "http://example.invalid"
	r, err = s.ResolveArea(context.Background(), outside)

	if err != nil || r.ID == "" || r.ID == "small" || r.ID == "large" {
		t.Fatalf("fallback=%+v %v", r, err)
	}
}

func TestOverpassLoadsArbitraryAreaAndCachesXML(t *testing.T) {

	fixture, err := os.ReadFile(testutil.FixturePath(t, "freight.osm"))

	if err != nil {
		t.Fatal(err)
	}

	fixture = []byte(strings.Replace(string(fixture), "<node id=", `<note>OpenStreetMap contributors</note><meta osm_base="2026-12-14T19:57:39Z"/><node id=`, 1))
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)

		if r.Method != "POST" {
			t.Error("expected POST")
		}

		if err := r.ParseForm(); err != nil {
			t.Error(err)
		}

		query := r.Form.Get("data")

		if !strings.Contains(query, "(59,29,61,31)") || !strings.Contains(query, "(._;>>;)") {
			t.Errorf("query=%s", query)
		}
		if strings.Contains(query, `way["waterway"~"^(river|canal|fairway)$"]`) ||
			strings.Contains(query, `way["waterway"~"^(river|canal)$"](`) {
			t.Error("the query downloads rivers and canals without checking that they are navigable")
		}
		for _, selector := range []string{
			`way["waterway"="fairway"]`, `way["seamark:type"="recommended_track"]`,
			`way["waterway"~"^(river|canal)$"]["CEMT"~`,
			`way["waterway"~"^(river|canal)$"]["ship"~`,
			`way["waterway"~"^(river|canal)$"]["boat"="yes"]`,
			`way["waterway"~"^(river|canal)$"]["motorboat"="yes"]`,
		} {
			if !strings.Contains(query, selector) {
				t.Errorf("missing navigable-waterway selector %s", selector)
			}
		}

		w.Header().Set("Content-Type", "application/xml")
		_, _ = w.Write(fixture)
	}))

	defer server.Close()

	s := osmdata.Source{Catalog: osmdata.Catalog{OverpassURL: server.URL, CacheDirectory: t.TempDir(), MaximumObjects: 1000}}
	bounds := logistics.Bounds{West: 29, South: 59, East: 31, North: 61}
	selected, err := s.ResolveArea(context.Background(), bounds)

	if err != nil {
		t.Fatal(err)
	}

	for _, id := range []string{"area-test", "regions-test"} {
		region := logistics.Region{ID: id, SourceID: selected.ID, SourceVersion: selected.Version, Name: "User input", Bounds: bounds}

		for range 2 {
			dataset, err := s.Load(context.Background(), region)

			if err != nil {
				t.Fatal(err)
			}

			if len(dataset.Tracks) != 1 || len(dataset.PassengerTracks) != 1 || len(dataset.Features) != 4 {
				t.Fatalf("dataset=%+v", dataset)
			}
		}
	}

	// Different selections asking for the same extract share the raw response.
	if calls.Load() != 1 {
		t.Fatalf("requests=%d", calls.Load())
	}
}

func TestOverpassRuntimeErrorIsNotCached(t *testing.T) {

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`<osm version="0.6"><remark>runtime error: timeout</remark></osm>`))
	}))

	defer server.Close()

	cache := t.TempDir()
	s := osmdata.Source{Catalog: osmdata.Catalog{OverpassURL: server.URL, CacheDirectory: cache}}
	bounds := logistics.Bounds{West: 1, South: 1, East: 2, North: 2}
	selected, err := s.ResolveArea(context.Background(), bounds)

	if err != nil {
		t.Fatal(err)
	}

	_, err = s.Load(context.Background(), logistics.Region{ID: "area-test", SourceID: selected.ID, SourceVersion: selected.Version, Bounds: bounds})

	if !errors.Is(err, logistics_service.ErrOverpassUnavailable) {
		t.Fatalf("unexpected Overpass error: %v", err)
	}

	entries, err := os.ReadDir(cache)

	if err != nil || len(entries) != 0 {
		t.Fatalf("invalid extract cached: %v %v", entries, err)
	}
}

func TestChangedAreaSourceIsNotUsedSilently(t *testing.T) {

	bounds := logistics.Bounds{West: 29, South: 59, East: 31, North: 61}
	s := osmdata.Source{Catalog: osmdata.Catalog{OverpassURL: "https://example.invalid/interpreter", Policy: logistics.DefaultFreightPolicy()}}
	version, err := s.ResolveArea(context.Background(), bounds)

	if err != nil {
		t.Fatal(err)
	}

	region := logistics.Region{ID: "area-test", SourceID: version.ID, SourceVersion: version.Version, Bounds: bounds}
	s.Catalog.Policy.MaximumSnapKM = 2

	if _, err := s.Load(context.Background(), region); err == nil || !strings.Contains(err.Error(), "configuration changed") {
		t.Fatalf("changed source accepted: %v", err)
	}
}

func TestSelectionSplitsRemoteAreasAndKeepsLocalInputs(t *testing.T) {
	var calls atomic.Int32
	both := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.FormValue("data")
		if !strings.Contains(q, "(10,10,11,11)") && !strings.Contains(q, "(50,100,51,101)") {
			t.Errorf("unexpected query: %s", q)
		}
		if calls.Add(1) == 2 {
			close(both)
		}
		select {
		case <-both:
		case <-r.Context().Done():
			return
		}
		_, _ = w.Write([]byte(`<osm version="0.6"><node id="123456" lat="10" lon="10"><tag k="railway" v="station"/></node></osm>`))
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	local := logistics.Bounds{West: 29, South: 59, East: 31, North: 61}
	parts := []logistics.RegionExtent{
		{ID: "local", Bounds: local},
		{ID: "west", Bounds: logistics.Bounds{West: 10, South: 10, East: 11, North: 11}},
		{ID: "east", Bounds: logistics.Bounds{West: 100, South: 50, East: 101, North: 51}},
	}
	s := osmdata.Source{Catalog: osmdata.Catalog{OverpassURL: server.URL, CacheDirectory: t.TempDir(), MaximumObjects: 1000,
		Regions: map[string]osmdata.Files{"local": {Bounds: &local, OSM: testutil.FixturePath(t, "freight.osm")}},
	}}
	bounds := logistics.Bounds{West: 10, South: 10, East: 101, North: 61}
	source, err := s.ResolveRegions(ctx, bounds, parts)
	if err != nil {
		t.Fatal(err)
	}
	data, err := s.Load(ctx, logistics.Region{ID: "regions-test", SourceID: source.ID, SourceVersion: source.Version, Bounds: bounds, Regions: parts})
	if err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 2 || len(data.Features) != 5 || len(data.Tracks) != 1 {
		t.Fatalf("requests=%d features=%d tracks=%d", calls.Load(), len(data.Features), len(data.Tracks))
	}
}
