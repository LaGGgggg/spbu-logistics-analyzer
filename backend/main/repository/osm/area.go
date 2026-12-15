package osmdata

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"sort"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/service/logistics_service"
)

const overpassSource = "@overpass"
const partsSource = "@parts"

func (s Source) MapRegion(id string) (logistics.Region, bool) {
	region, ok := s.Catalog.outlines[id]
	return region, ok
}

func (s Source) ResolveArea(ctx context.Context, b logistics.Bounds) (logistics_service.AreaSource, error) {

	return s.ResolveRegions(ctx, b, nil)
}

func (s Source) ResolveRegions(ctx context.Context, b logistics.Bounds, regions []logistics.RegionExtent) (logistics_service.AreaSource, error) {
	if err := ctx.Err(); err != nil {
		return logistics_service.AreaSource{}, err
	}

	if err := b.Validate(); err != nil {
		return logistics_service.AreaSource{}, fmt.Errorf("%w: %v", logistics_service.ErrInvalidInput, err)
	}

	keys := []string{}

	for id, f := range s.Catalog.Regions {
		if f.Interregional && len(regions) < 2 {
			continue
		}
		if f.RailOnly && (len(regions) > 1 || f.Bounds == nil || *f.Bounds != b) {
			continue
		}
		if f.Bounds != nil && f.Bounds.West <= b.West && f.Bounds.East >= b.East && f.Bounds.South <= b.South && f.Bounds.North >= b.North {
			keys = append(keys, id)
		}
	}

	sort.Slice(keys, func(i, j int) bool {
		a, c := s.Catalog.Regions[keys[i]].Bounds, s.Catalog.Regions[keys[j]].Bounds
		aa, ca := (a.East-a.West)*(a.North-a.South), (c.East-c.West)*(c.North-c.South)

		if aa == ca {
			return keys[i] < keys[j]
		}

		return aa < ca
	})
	id := overpassSource

	if len(keys) > 0 {
		id = keys[0]
	} else if len(regions) > 1 {
		parts := make([]logistics_service.AreaSource, 0, len(regions))
		for _, r := range regions {
			part, err := s.ResolveArea(ctx, r.Bounds)
			if err != nil {
				return logistics_service.AreaSource{}, err
			}
			parts = append(parts, part)
		}
		version, _ := json.Marshal(parts)
		return logistics_service.AreaSource{ID: partsSource, Version: fmt.Sprintf("%x", sha256.Sum256(version))}, nil
	} else if s.Catalog.OverpassURL == "" {
		return logistics_service.AreaSource{}, logistics_service.ErrAreaUnavailable
	}

	version, _ := json.Marshal(struct {
		Files     Files
		Policy    logistics.FreightPolicy
		URL       string
		Algorithm string
	}{s.Catalog.Regions[id], s.Catalog.Policy, s.Catalog.OverpassURL, "area-v1"})

	return logistics_service.AreaSource{ID: id, Version: fmt.Sprintf("%x", sha256.Sum256(version))}, nil
}
