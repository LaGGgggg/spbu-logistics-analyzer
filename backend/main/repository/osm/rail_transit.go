package osmdata

import (
	"context"
	"path/filepath"
	"sort"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

// Regional rail extracts include a small border buffer. The shared extract
// supplies connections when a line leaves that buffer before returning.
func (s Source) extendRailNetwork(ctx context.Context, regional logistics.Dataset, bounds logistics.Bounds) logistics.Dataset {
	var sources []string
	for id, files := range s.Catalog.Regions {
		if files.Interregional && files.Bounds != nil &&
			files.Bounds.Contains(logistics.Coordinates{Longitude: bounds.West, Latitude: bounds.South}) &&
			files.Bounds.Contains(logistics.Coordinates{Longitude: bounds.East, Latitude: bounds.North}) {
			sources = append(sources, id)
		}
	}
	sort.Strings(sources)
	for _, id := range sources {
		files := s.Catalog.Regions[id]
		overview, err := s.loadExtract(ctx, files.OSM)
		if err != nil {
			continue
		}
		rail := func(tracks []logistics.Track) []logistics.Track {
			var result []logistics.Track
			for _, track := range tracks {
				if track.Mode == logistics.TransportRail {
					result = append(result, track)
				}
			}
			return result
		}
		transit := logistics.Dataset{
			Tracks: rail(overview.Tracks), PassengerTracks: overview.PassengerTracks,
			Sources: []string{filepath.Base(files.OSM)},
		}
		return combineParts([]logistics.Dataset{regional, transit})
	}
	return regional
}
