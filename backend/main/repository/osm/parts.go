package osmdata

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/service/logistics_service"
)

// Custom catalogs may lack a common extract. Load only the selected areas,
// using local data wherever possible and sharing a deadline for remote calls.
func (s Source) loadParts(ctx context.Context, region logistics.Region) (logistics.Dataset, error) {
	if len(region.Regions) < 2 {
		return logistics.Dataset{}, fmt.Errorf("missing regional extents")
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	ctx, fail := context.WithCancelCause(ctx)
	defer fail(nil)
	parts := make([]logistics.Dataset, len(region.Regions))
	var workers sync.WaitGroup
	slots := make(chan struct{}, 2)
	for i, r := range region.Regions {
		if ctx.Err() != nil {
			break
		}
		slots <- struct{}{}
		workers.Go(func() {
			defer func() { <-slots }()
			source, err := s.ResolveArea(ctx, r.Bounds)
			if err == nil {
				child := logistics.Region{ID: region.ID, Name: r.Name, Bounds: r.Bounds, SourceID: source.ID, SourceVersion: source.Version}
				parts[i], err = s.Load(ctx, child)
			}
			if err != nil {
				fail(err)
			}
		})
	}
	workers.Wait()
	if err := context.Cause(ctx); err != nil {
		if err == context.DeadlineExceeded {
			return logistics.Dataset{}, fmt.Errorf("%w: %w", logistics_service.ErrOverpassUnavailable, err)
		}
		return logistics.Dataset{}, err
	}
	data := combineParts(parts)
	data.Warnings = append(data.Warnings, "Нет общей выгрузки. Транзит за пределами выбранных областей может отсутствовать.")
	return data, nil
}

func combineParts(parts []logistics.Dataset) logistics.Dataset {
	var data logistics.Dataset
	features := map[logistics.ExternalID]bool{}
	tracks := map[string]bool{}
	// Negative IDs are file-local. Match them only at identical vertices,
	// never by their sequence number in two independent extracts.
	ids := map[logistics.Coordinates]string{}
	for _, part := range parts {
		for _, lines := range [][]logistics.Track{part.Tracks, part.PassengerTracks} {
			for _, line := range lines {
				for _, p := range line.Points {
					if strings.HasPrefix(p.ID, "osm:") && !strings.HasPrefix(p.ID, "osm:-") {
						ids[p.Coordinates] = p.ID
					}
				}
			}
		}
	}
	appendTracks := func(out *[]logistics.Track, lines []logistics.Track) {
		for _, line := range lines {
			if tracks[line.ID] {
				continue
			}
			tracks[line.ID] = true
			cloned := false
			for i, p := range line.Points {
				if !strings.HasPrefix(p.ID, "osm:-") {
					continue
				}
				if !cloned {
					line.Points = slices.Clone(line.Points)
					cloned = true
				}
				id := ids[p.Coordinates]
				if id == "" {
					id = fmt.Sprintf("local:%d", len(ids))
					ids[p.Coordinates] = id
				}
				line.Points[i].ID = id
			}
			*out = append(*out, line)
		}
	}
	for _, part := range parts {
		for _, f := range part.Features {
			if !features[f.ExternalID] {
				features[f.ExternalID] = true
				data.Features = append(data.Features, f)
			}
		}
		appendTracks(&data.PassengerTracks, part.PassengerTracks)
		appendTracks(&data.Tracks, part.Tracks)
		data.Sources = append(data.Sources, part.Sources...)
		data.Warnings = append(data.Warnings, part.Warnings...)
		data.References = append(data.References, part.References...)
	}
	slices.Sort(data.Sources)
	data.Sources = slices.Compact(data.Sources)
	return data
}
