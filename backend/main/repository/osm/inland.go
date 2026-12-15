package osmdata

import (
	"context"
	"fmt"
	"maps"
	"slices"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

// Named landings and river axes come from a separate, curated input.
// Prefer the primary OSM feature and its richer tags on duplicate IDs.
func (s Source) addInland(ctx context.Context, path string, dataset *logistics.Dataset, noRoutes bool) error {
	extra, err := readOSM(ctx, path, s.Catalog.MaximumObjects, true)
	if err != nil {
		return fmt.Errorf("inland OSM: %w", err)
	}
	ports := make(map[logistics.ExternalID]bool, len(extra.Features))
	for _, f := range extra.Features {
		ports[f.ExternalID] = true
	}
	// An untyped river terminal must not become a sea port on inland-only networks.
	inlandOnly := noRoutes && !slices.ContainsFunc(dataset.Tracks, func(t logistics.Track) bool { return t.Mode == logistics.TransportSea })
	dataset.Features = slices.Clone(dataset.Features)
	for i, f := range dataset.Features {
		if ports[f.ExternalID] || inlandOnly && (f.Tags["amenity"] == "ferry_terminal" || f.Tags["industrial"] == "port" || f.Tags["port"] == "cargo") {
			delete(ports, f.ExternalID)
			if f.Tags["port:type"] == "" {
				f.Tags = maps.Clone(f.Tags)
				f.Tags["port:type"] = "inland_port"
				dataset.Features[i] = f
			}
		}
	}
	for _, f := range extra.Features {
		if ports[f.ExternalID] {
			dataset.Features = append(dataset.Features, f)
		}
	}
	dataset.Tracks = append(dataset.Tracks, extra.Tracks...)
	dataset.Sources = append(dataset.Sources, "HOT OpenStreetMap, Waterways & Sea Ports of Russian Federation")
	dataset.Warnings = append(dataset.Warnings, "Речные пути показаны по осевым линиям рек. Глубины, сезонность и фактическое расписание движения не учитываются.")
	return nil
}
