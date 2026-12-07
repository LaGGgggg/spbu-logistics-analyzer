package logistics_service

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"slices"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

func (s *Service) RequestRegionsBuild(ctx context.Context, ids []string) (BuildResult, error) {
	region, err := s.combinedRegion(ctx, ids)
	if err != nil {
		return BuildResult{}, err
	}
	result, err := s.repository.RequestAreaBuild(ctx, region)
	if err == nil {
		result.Region = &region
	}
	return result, err
}

func (s *Service) combinedRegion(ctx context.Context, ids []string) (logistics.Region, error) {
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
			return logistics.Region{}, ErrNotFound
		}
		b := preset.Bounds
		regions = append(regions, logistics.RegionExtent{ID: id, Name: preset.Name, Bounds: b})
		if i == 0 {
			bounds = b
			continue
		}
		bounds = logistics.Bounds{
			West: min(bounds.West, b.West), South: min(bounds.South, b.South),
			East: max(bounds.East, b.East), North: max(bounds.North, b.North),
		}
	}

	region, err := s.areaRegion(ctx, bounds)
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
