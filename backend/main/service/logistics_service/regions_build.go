package logistics_service

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"slices"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

func (s *Service) RequestRegionsBuild(ctx context.Context, ids []string, optimization *int) (BuildResult, error) {
	region, err := s.combinedRegion(ctx, ids, optimization)
	if err != nil {
		return BuildResult{}, err
	}
	return s.requestGeneratedBuild(ctx, region)
}

func (s *Service) combinedRegion(ctx context.Context, ids []string, optimization *int) (logistics.Region, error) {
	sorted := slices.Clone(ids)
	slices.Sort(sorted)
	if len(sorted) < 2 {
		return logistics.Region{}, ErrInvalidRegionSelection
	}
	for i, id := range sorted {
		if !validID(id) || (i > 0 && id == sorted[i-1]) {
			return logistics.Region{}, ErrInvalidRegionSelection
		}
	}

	presets, err := s.Regions(ctx)
	if err != nil {
		return logistics.Region{}, err
	}
	byID := make(map[string]logistics.Region, len(presets))
	for _, preset := range presets {
		byID[preset.ID] = preset
	}

	regions := make([]logistics.RegionExtent, 0, len(sorted))
	var bounds logistics.Bounds
	for i, id := range sorted {
		preset, ok := byID[id]
		if !ok {
			if catalog, hasMap := s.areas.(interface {
				MapRegion(string) (logistics.Region, bool)
			}); hasMap {
				preset, ok = catalog.MapRegion(id)
			}
		}
		if !ok {
			return logistics.Region{}, ErrNotFound
		}
		b := preset.Bounds
		regions = append(regions, logistics.RegionExtent{ID: id, Name: preset.Name, Bounds: b, Geometry: preset.Geometry})
		if i == 0 {
			bounds = b
			continue
		}
		bounds = logistics.Bounds{
			West: min(bounds.West, b.West), South: min(bounds.South, b.South),
			East: max(bounds.East, b.East), North: max(bounds.North, b.North),
		}
	}

	region, err := s.areaRegion(ctx, bounds, optimization, regions)
	if err != nil {
		return logistics.Region{}, err
	}
	key, err := json.Marshal(struct {
		Area    string
		Regions []logistics.RegionExtent
	}{region.ID, regions})
	if err != nil {
		return logistics.Region{}, err
	}
	region.ID = fmt.Sprintf("regions-%x", sha256.Sum256(key))
	region.Name = "Межрегиональная область"
	region.Regions = regions
	return region, nil
}
