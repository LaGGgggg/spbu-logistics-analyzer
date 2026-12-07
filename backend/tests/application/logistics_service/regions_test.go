package logistics_service_test

import (
	"context"
	"errors"
	"testing"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/service/logistics_service"
)

type regionRepository struct {
	areaRepository
	presets []logistics.Region
}

func (r *regionRepository) Regions(context.Context) ([]logistics.Region, error) {
	return r.presets, nil
}

func TestRegionsBuildUsesCombinedBoundsAndSelection(t *testing.T) {
	ctx := context.Background()
	repo := &regionRepository{presets: []logistics.Region{
		{ID: "west", Name: "West", Bounds: logistics.Bounds{West: 1, South: 1, East: 2, North: 2}},
		{ID: "east", Name: "East", Bounds: logistics.Bounds{West: 3, South: 3, East: 4, North: 4}},
		{ID: "inside", Name: "Inside", Bounds: logistics.Bounds{West: 2, South: 2, East: 3, North: 3}},
	}}
	service := logistics_service.NewService(repo, &areaResolver{version: "v1"})
	result, err := service.RequestRegionsBuild(ctx, []string{"west", "east"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if result.JobID == "" || result.Region.Bounds != (logistics.Bounds{West: 1, South: 1, East: 4, North: 4}) {
		t.Fatalf("unexpected build: %+v", result.Region)
	}
	if len(repo.last.Regions) != 2 || repo.last.Regions[0].ID != "east" || repo.last.Regions[1].ID != "west" {
		t.Fatalf("unexpected stored regions: %+v", repo.last.Regions)
	}
	reversed, err := service.RequestRegionsBuild(ctx, []string{"east", "west"}, nil)
	if err != nil || reversed.Region.ID != result.Region.ID {
		t.Fatalf("selection order changed build identity: %+v, %v", reversed, err)
	}
	more, err := service.RequestRegionsBuild(ctx, []string{"east", "inside", "west"}, nil)
	if err != nil || more.Region.ID == result.Region.ID || len(more.Region.Regions) != 3 || more.Region.Bounds != result.Region.Bounds {
		t.Fatalf("third region was not accounted for: %+v, %v", more, err)
	}

	for _, ids := range [][]string{nil, {"west"}, {"west", "west"}, {"west", " east"}} {
		if _, err := service.RequestRegionsBuild(ctx, ids, nil); !errors.Is(err, logistics_service.ErrInvalidRegionSelection) {
			t.Errorf("%v: expected invalid selection, got %v", ids, err)
		}
	}
	if _, err := service.RequestRegionsBuild(ctx, []string{"west", "unknown"}, nil); !errors.Is(err, logistics_service.ErrNotFound) {
		t.Fatalf("unknown preset: %v", err)
	}
	if repo.last.ID != more.Region.ID {
		t.Fatal("invalid selection reached the build repository")
	}
}
