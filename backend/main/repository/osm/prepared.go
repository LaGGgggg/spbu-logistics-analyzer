package osmdata

import (
	"context"
	"crypto/sha256"
	"encoding/gob"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"time"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

// Regional aliases share an immutable dataset. Overpass responses are not
// retained here: the number of arbitrary rectangles is unbounded.
type preparedExtract struct {
	lock chan struct{}
	key  string
	data logistics.Dataset
}

func NewSource(c Catalog) Source {
	s := Source{Catalog: c, prepared: make(map[string]*preparedExtract)}
	for _, f := range c.Regions {
		if !f.RailOnly && !f.Interregional {
			s.prepared[f.OSM] = &preparedExtract{lock: make(chan struct{}, 1)}
		}
	}
	return s
}

// Prepare downloads missing extracts only when explicitly requested.
func (s Source) Prepare(ctx context.Context, download bool) error {
	seen := map[string]bool{}
	var failures []error
	for id, f := range s.Catalog.Regions {
		// Small per-region extracts are decoded on demand and not retained.
		if f.RailOnly || f.Interregional || seen[f.OSM] {
			continue
		}
		seen[f.OSM] = true
		if _, err := os.Stat(f.OSM); !download && os.IsNotExist(err) {
			continue
		}
		if _, err := s.Load(ctx, logistics.Region{ID: id}); err != nil {
			failures = append(failures, fmt.Errorf("prepare %s: %w", id, err))
		}
	}
	return errors.Join(failures...)
}

func (s Source) loadExtract(ctx context.Context, file string) (logistics.Dataset, error) {
	p := s.prepared[file]
	if p == nil {
		return readOSM(ctx, file, s.Catalog.MaximumObjects, false)
	}
	select {
	case p.lock <- struct{}{}:
		defer func() { <-p.lock }()
	case <-ctx.Done():
		return logistics.Dataset{}, ctx.Err()
	}
	info, err := os.Stat(file)
	if err != nil {
		return logistics.Dataset{}, err
	}
	abs, err := filepath.Abs(file)
	if err != nil {
		return logistics.Dataset{}, err
	}
	key := fmt.Sprintf("%x", sha256.Sum256([]byte(fmt.Sprintf("transport-v3:%d:%d:%d:%s", s.Catalog.MaximumObjects, info.Size(), info.ModTime().UnixNano(), abs))))
	if p.key != key {
		start := time.Now()
		var path string
		var data logistics.Dataset
		restored := false
		if dir := s.Catalog.CacheDirectory; dir != "" {
			path = filepath.Join(dir, key+".gob")
			if f, e := os.Open(path); e == nil {
				restored = gob.NewDecoder(f).Decode(&data) == nil
				f.Close()
			}
		}
		if !restored {
			data, err = readOSM(ctx, file, s.Catalog.MaximumObjects, false)
			if err != nil {
				return logistics.Dataset{}, err
			}
			if path != "" {
				if err := saveExtract(ctx, path, &data); err != nil {
					slog.Warn("cannot persist OSM dataset", "error", err)
				}
			}
		}
		p.data, p.key = data, key
		slog.Info("regional OSM dataset ready", "file", file, "restored", restored, "duration", time.Since(start), "tracks", len(data.Tracks))
	}
	// Source.Load appends per-region routes and warnings. Never write into
	// spare capacity of the shared slices, even during concurrent builds.
	d := p.data
	d.Tracks = slices.Clip(d.Tracks)
	d.Warnings = slices.Clip(d.Warnings)
	return d, ctx.Err()
}

func saveExtract(ctx context.Context, path string, data *logistics.Dataset) error {
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(path), ".osm-index-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = gob.NewEncoder(f).Encode(data)
	if err := errors.Join(err, f.Close(), ctx.Err()); err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}
