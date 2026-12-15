package osmdata

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

type Files struct {
	Interregional bool              `json:"interregional,omitempty"`
	Inland        string            `json:"inland,omitempty"`
	RailOnly      bool              `json:"-"`
	Bounds        *logistics.Bounds `json:"bounds,omitempty"`
	OSM           string            `json:"osm"`
	URL           string            `json:"url,omitempty"`
	SHA256        string            `json:"sha256,omitempty"`
	References    string            `json:"references,omitempty"`
	Fairways      string            `json:"fairways,omitempty"`
	Routes        string            `json:"routes,omitempty"`
}

type Catalog struct {
	MapRegions     string `json:"map_regions,omitempty"`
	outlines       map[string]logistics.Region
	InlandRegions  string                  `json:"inland_regions,omitempty"`
	RailRegions    string                  `json:"rail_regions,omitempty"`
	OverpassURL    string                  `json:"overpass_url,omitempty"`
	CacheDirectory string                  `json:"cache_directory,omitempty"`
	Regions        map[string]Files        `json:"regions"`
	Policy         logistics.FreightPolicy `json:"policy"`
	MaximumObjects int                     `json:"maximum_objects"`
}

type Source struct {
	Catalog  Catalog
	prepared map[string]*preparedExtract
}

func LoadCatalog(path string) (Catalog, error) {

	c := Catalog{Policy: logistics.DefaultFreightPolicy(), MaximumObjects: 5000000, CacheDirectory: "../var/areas"}
	f, err := os.Open(path)

	if err != nil {
		return c, err
	}

	defer f.Close()

	dec := json.NewDecoder(f)
	dec.DisallowUnknownFields()

	if err := dec.Decode(&c); err != nil {
		return c, err
	}

	if err := c.Policy.Validate(); err != nil {
		return c, err
	}

	if c.MaximumObjects < 1 {
		return c, fmt.Errorf("maximum_objects must be positive")
	}

	if c.MapRegions != "" {
		file := c.MapRegions
		if !filepath.IsAbs(file) {
			file = filepath.Join(filepath.Dir(path), file)
		}
		var regions []logistics.Region
		if err := readJSON(file, &regions); err != nil {
			return c, fmt.Errorf("map regions: %w", err)
		}
		c.outlines = make(map[string]logistics.Region, len(regions))
		for _, r := range regions {
			if err := r.Validate(); err != nil {
				return c, fmt.Errorf("map region %s: %w", r.ID, err)
			}
			if _, exists := c.outlines[r.ID]; exists || !strings.HasPrefix(r.ID, "map-") {
				return c, fmt.Errorf("invalid map ID %q", r.ID)
			}
			c.outlines[r.ID] = r
		}
	}
	if c.RailRegions != "" {
		if err := c.addRailRegions(filepath.Dir(path)); err != nil {
			return c, err
		}
	}

	if c.InlandRegions != "" {
		index := c.InlandRegions
		if !filepath.IsAbs(index) {
			index = filepath.Join(filepath.Dir(path), index)
		}
		var inland map[string]string
		if err := readJSON(index, &inland); err != nil {
			return c, fmt.Errorf("inland regions: %w", err)
		}
		for id, file := range inland {
			files, ok := c.Regions[id]
			if !ok || file == "" || filepath.Base(file) != file {
				return c, fmt.Errorf("invalid inland source for %s", id)
			}
			files.Inland = filepath.Join(filepath.Dir(c.InlandRegions), file)
			c.Regions[id] = files
		}
	}

	if len(c.Regions) == 0 && c.OverpassURL == "" {
		return c, fmt.Errorf("source catalog has no regions")
	}

	if c.OverpassURL != "" {
		endpoint, err := url.Parse(c.OverpassURL)

		if err != nil || (endpoint.Scheme != "http" && endpoint.Scheme != "https") || endpoint.Host == "" {
			return c, fmt.Errorf("overpass_url must be an HTTP(S) endpoint")
		}

		if c.CacheDirectory == "" {
			return c, fmt.Errorf("cache_directory is required for overpass")
		}
	}

	if !filepath.IsAbs(c.CacheDirectory) {
		c.CacheDirectory = filepath.Join(filepath.Dir(path), c.CacheDirectory)
	}

	for id, files := range c.Regions {
		if id == overpassSource || id == partsSource {
			return c, fmt.Errorf("reserved source ID %s", id)
		}

		if files.Bounds != nil {
			if err := files.Bounds.Validate(); err != nil {
				return c, fmt.Errorf("source %s bounds: %w", id, err)
			}
		}

		if files.OSM == "" {
			return c, fmt.Errorf("region %s has no OSM file", id)
		}

		for _, file := range []*string{&files.OSM, &files.Inland, &files.References, &files.Routes, &files.Fairways} {
			if *file != "" && !filepath.IsAbs(*file) {
				*file = filepath.Join(filepath.Dir(path), *file)
			}
		}

		c.Regions[id] = files
	}

	return c, nil
}

func (s Source) Load(ctx context.Context, region logistics.Region) (logistics.Dataset, error) {

	if region.SourceVersion != "" {
		selected, err := s.ResolveRegions(ctx, region.Bounds, region.Regions)

		if err != nil {
			return logistics.Dataset{}, err
		}

		if selected.ID != region.SourceID || selected.Version != region.SourceVersion {
			return logistics.Dataset{}, fmt.Errorf("area source configuration changed; submit a new build")
		}
	}

	sourceID := region.SourceID

	if sourceID == "" {
		sourceID = region.ID
	}

	if sourceID == partsSource {
		return s.loadParts(ctx, region)
	}
	files, ok := s.Catalog.Regions[sourceID]

	if sourceID == overpassSource {
		path, err := s.downloadArea(ctx, region)

		if err != nil {
			return logistics.Dataset{}, err
		}

		files = Files{OSM: path}
		ok = true
	}

	if !ok {
		return logistics.Dataset{}, fmt.Errorf("no source configured for region %s", region.ID)
	}

	if err := ensureExtract(ctx, files); err != nil {
		return logistics.Dataset{}, err
	}

	var dataset logistics.Dataset
	var err error
	if files.Interregional {
		dataset, err = readOSM(ctx, files.OSM, s.Catalog.MaximumObjects, true)
	} else {
		dataset, err = s.loadExtract(ctx, files.OSM)
	}

	if err != nil {
		return dataset, fmt.Errorf("OSM: %w", err)
	}

	dataset.Sources = []string{filepath.Base(files.OSM), "OpenStreetMap contributors (ODbL)"}

	if files.References != "" {
		if err := readJSON(files.References, &dataset.References); err != nil {
			return dataset, err
		}

		filtered := dataset.References[:0]

		for _, ref := range dataset.References {
			invalidESR := false

			for _, id := range ref.ExternalIDs {
				if id.Namespace == logistics.ExternalESR && logistics.ESRKey(id.Value) == "" {
					invalidESR = true
				}
			}

			if invalidESR {
				dataset.Warnings = append(dataset.Warnings, "Ignored nonphysical ESR registry record: "+ref.Name)
				continue
			}

			filtered = append(filtered, ref)

			if ref.Source == "" || len(ref.ExternalIDs) == 0 || len(ref.Modes) == 0 {
				return dataset, fmt.Errorf("reference requires source, external_ids and modes")
			}

			for _, id := range ref.ExternalIDs {
				if err := id.Validate(); err != nil {
					return dataset, err
				}
			}

			for _, mode := range ref.Modes {
				if !mode.Valid() {
					return dataset, fmt.Errorf("invalid reference mode %s", mode)
				}
			}

			if ref.Coordinates != nil {
				if err := ref.Coordinates.Validate(); err != nil {
					return dataset, err
				}
			}
		}

		dataset.References = filtered
		dataset.Sources = append(dataset.Sources, filepath.Base(files.References))
	} else if files.Interregional {
		dataset.Sources = append(dataset.Sources, "HOT OpenStreetMap, Railways & Waterways of Russian Federation", "ОСМ–ЕСР, Тарифное руководство № 4, книга 2")
		dataset.Warnings = append(dataset.Warnings, "Обзорная сеть России. Геометрия упрощена, данные о направлениях, ограничениях и водных путях неполные.")
	} else {
		dataset.Warnings = append(dataset.Warnings, "No reference registry: untagged freight facilities cannot be confirmed")
	}

	for _, path := range []string{files.Routes, files.Fairways} {
		if path == "" {
			continue
		}
		var tracks []logistics.Track

		if err := readJSON(path, &tracks); err != nil {
			return dataset, err
		}

		for i, track := range tracks {
			tracks[i].PreferredFairway = path == files.Fairways
			if !track.Mode.Valid() || strings.TrimSpace(track.ID) == "" {
				return dataset, fmt.Errorf("invalid route dataset track")
			}
		}

		dataset.Tracks = append(dataset.Tracks, tracks...)
		dataset.Sources = append(dataset.Sources, filepath.Base(path))
	}
	if files.RailOnly {
		dataset.Sources = append(dataset.Sources, "HOT OpenStreetMap, Railways of Russian Federation", "Тарифное руководство № 4, книга 2")
		dataset.Warnings = append(dataset.Warnings, "Железнодорожная выгрузка не содержит ограничений доступа и направления движения.")
	}
	if files.Inland != "" {
		if err := s.addInland(ctx, files.Inland, &dataset, files.Fairways == "" && files.Routes == ""); err != nil {
			return dataset, err
		}
	} else if files.RailOnly {
		dataset.Warnings = append(dataset.Warnings, "Для этого региона есть только железнодорожные данные.")
	} else if files.Routes == "" && files.Fairways == "" {
		dataset.Warnings = append(dataset.Warnings, "Для водных маршрутов используются доступные линии OpenStreetMap.")
	}

	if files.RailOnly {
		dataset = s.extendRailNetwork(ctx, dataset, region.Bounds)
	}

	return dataset, ctx.Err()
}

func readJSON(path string, target any) error {

	f, err := os.Open(path)

	if err != nil {
		return err
	}

	defer f.Close()

	d := json.NewDecoder(f)
	d.DisallowUnknownFields()

	return d.Decode(target)
}

// Rail extracts contain stations inside the map polygon and tracks in a
// surrounding buffer. They cannot serve arbitrary subrectangles of its bounds.
func (c *Catalog) addRailRegions(configDir string) error {
	manifest := c.RailRegions
	if !filepath.IsAbs(manifest) {
		manifest = filepath.Join(configDir, manifest)
	}
	var regions map[string]logistics.Bounds
	if err := readJSON(manifest, &regions); err != nil {
		return fmt.Errorf("rail regions: %w", err)
	}
	if c.Regions == nil {
		c.Regions = make(map[string]Files)
	}
	for id, b := range regions {
		if _, exists := c.Regions[id]; exists || !strings.HasPrefix(id, "map-") || filepath.Base(id) != id {
			return fmt.Errorf("invalid or duplicate rail region %q", id)
		}
		base := filepath.Join(filepath.Dir(c.RailRegions), id)
		c.Regions[id] = Files{Bounds: &b, OSM: base + ".osm.pbf", References: base + ".json", RailOnly: true}
	}
	return nil
}
