package osmdata_test

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/repository/osm"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/tests/testutil"
)

func TestPreparedExtractSharedByAliases(t *testing.T) {
	dir := t.TempDir()
	data, err := os.ReadFile(testutil.FixturePath(t, "freight.osm"))
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(dir, "test.osm")
	if err := os.WriteFile(file, data, 0600); err != nil {
		t.Fatal(err)
	}
	routes := filepath.Join(dir, "extra.json")
	if err := os.WriteFile(routes, []byte(`[{"id":"local","mode":"sea","points":[{"id":"a","coordinates":{"longitude":30,"latitude":60}},{"id":"b","coordinates":{"longitude":31,"latitude":60}}]}]`), 0600); err != nil {
		t.Fatal(err)
	}
	catalog := osmdata.Catalog{MaximumObjects: 100, CacheDirectory: dir, Regions: map[string]osmdata.Files{
		"a": {OSM: file}, "b": {OSM: file, Fairways: routes},
	}}
	s := osmdata.NewSource(catalog)
	ctx := context.Background()
	var wg sync.WaitGroup
	for range 8 {
		for _, id := range []string{"a", "b"} {
			wg.Go(func() {
				d, err := s.Load(ctx, logistics.Region{ID: id})
				if err != nil {
					t.Error(err)
					return
				}
				if id == "a" && len(d.Tracks) != 1 || id == "b" && (len(d.Tracks) != 2 || !d.Tracks[1].PreferredFairway) {
					t.Errorf("wrong routes for alias %s: %v", id, d.Tracks)
				}
			})
		}
	}
	wg.Wait()
	paths, err := filepath.Glob(filepath.Join(dir, "*.gob"))
	if err != nil || len(paths) != 1 {
		t.Fatalf("expected a single index: %v %v", paths, err)
	}
	r := logistics.Region{ID: "a"}
	original, err := s.Load(ctx, r)
	if err != nil {
		t.Fatal(err)
	}
	restored, err := osmdata.NewSource(catalog).Load(ctx, r)
	if err != nil || !reflect.DeepEqual(original, restored) {
		t.Fatalf("restart changed dataset: %v", err)
	}
	if err := os.WriteFile(paths[0], []byte("truncated"), 0600); err != nil {
		t.Fatal(err)
	}
	rebuilt, err := osmdata.NewSource(catalog).Load(ctx, r)
	if err != nil || !reflect.DeepEqual(original, rebuilt) {
		t.Fatalf("corrupt cache was not rebuilt: %v", err)
	}
	updated := strings.ReplaceAll(string(data), "Terminal A", "Updated Terminal")
	if err := os.WriteFile(file, []byte(updated), 0600); err != nil {
		t.Fatal(err)
	}
	fresh, err := s.Load(ctx, r)
	if err != nil || fresh.Features[0].Tags["name"] != "Updated Terminal" {
		t.Fatalf("stale dataset: %v", err)
	}
}
