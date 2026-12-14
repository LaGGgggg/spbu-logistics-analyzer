package config

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
)

type Config struct {
	DatabaseURL   string
	HTTPAddr      string
	Workers       int
	BuildTimeout  time.Duration
	SourcesFile   string
	Regions       []logistics.Region
	SecureCookies bool
	CookieDomain  string
}

func Load() (Config, error) {

	result := Config{
		DatabaseURL:   value("DATABASE_URL", "postgres://logistics:logistics@localhost:5432/logistics?sslmode=disable"),
		HTTPAddr:      value("HTTP_ADDR", ":8080"),
		SourcesFile:   value("SOURCES_FILE", "configs/sources.json"),
		CookieDomain:  value("COOKIE_DOMAIN", ""),
		SecureCookies: value("SECURE_COOKIES", "") == "true",
	}

	var err error

	result.Workers, err = strconv.Atoi(value("BUILD_WORKERS", "2"))

	if err != nil || result.Workers < 1 || result.Workers > 8 {
		return result, fmt.Errorf("BUILD_WORKERS must be between 1 and 8")
	}

	result.BuildTimeout, err = time.ParseDuration(value("BUILD_TIMEOUT", "30m"))

	if err != nil || result.BuildTimeout <= 0 {
		return result, fmt.Errorf("BUILD_TIMEOUT must be a positive duration")
	}

	regionsPath := value("REGIONS_FILE", "configs/regions.json")
	result.Regions, err = loadRegions(regionsPath)
	return result, err
}

func loadRegions(path string) ([]logistics.Region, error) {
	content, err := os.ReadFile(path)

	if err != nil {
		return nil, fmt.Errorf("read regions: %w", err)
	}

	var entries []struct {
		logistics.Region
		GeometryFile string `json:"geometry_file"`
	}
	if err = json.Unmarshal(content, &entries); err != nil {
		return nil, fmt.Errorf("parse regions: %w", err)
	}

	seen := make(map[string]bool)
	regions := make([]logistics.Region, 0, len(entries))

	for _, entry := range entries {
		region := entry.Region
		if entry.GeometryFile != "" {
			if region.Geometry != nil {
				return nil, fmt.Errorf("region %s: specify geometry or geometry_file", region.ID)
			}
			file := entry.GeometryFile
			if !filepath.IsAbs(file) {
				file = filepath.Join(filepath.Dir(path), file)
			}
			data, err := os.ReadFile(file)
			if err != nil {
				return nil, fmt.Errorf("read region %s geometry: %w", region.ID, err)
			}
			var geometry logistics.RegionGeometry
			if err := json.Unmarshal(data, &geometry); err != nil {
				return nil, fmt.Errorf("parse region %s geometry: %w", region.ID, err)
			}
			region.Geometry = &geometry
		}
		if err := region.Validate(); err != nil {
			return nil, fmt.Errorf("region %s: %w", region.ID, err)
		}

		if seen[region.ID] {
			return nil, fmt.Errorf("duplicate region %s", region.ID)
		}

		seen[region.ID] = true
		regions = append(regions, region)
	}

	return regions, nil
}

func value(key, fallback string) string {

	if v := os.Getenv(key); v != "" {
		return v
	}

	return fallback
}
