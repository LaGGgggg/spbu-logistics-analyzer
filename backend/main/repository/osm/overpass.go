package osmdata

import (
	"context"
	"crypto/sha256"
	"encoding/xml"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/service/logistics_service"
)

func bufferedBounds(b logistics.Bounds, snapKM float64) logistics.Bounds {
	if snapKM <= 0 {
		return b
	}

	latitude := snapKM / 111.19508
	south := math.Max(-90, b.South-latitude)
	north := math.Min(90, b.North+latitude)
	scale := math.Cos(math.Max(math.Abs(south), math.Abs(north)) * math.Pi / 180)
	longitude := 180.0

	if scale > 1e-9 {
		longitude = latitude / scale
	}

	return logistics.Bounds{West: math.Max(-180, b.West-longitude), South: south, East: math.Min(180, b.East+longitude), North: north}
}

func areaQuery(b logistics.Bounds) string {

	bbox := fmt.Sprintf("(%g,%g,%g,%g)", b.South, b.West, b.North, b.East)
	const riverOrCanal = `way["waterway"~"^(river|canal)$"]`
	selectors := []string{
		`nwr["railway"~"^(station|halt|yard|container_terminal)$"]`,
		`nwr["industrial"~"^(port|intermodal_freight_terminal)$"]`,
		`nwr["amenity"="ferry_terminal"]`, `nwr["cargo"]`, `nwr["port"]`, `nwr["harbour"="yes"]`, `nwr["landuse"="port"]`,
		`way["railway"="rail"]`, `way["waterway"="fairway"]`,
		`way["seamark:type"="recommended_track"]`,
		riverOrCanal + fmt.Sprintf(`["CEMT"~"^(%s)$",i]`, strings.Join(inlandWaterwayClasses, "|")),
		riverOrCanal + fmt.Sprintf(`["ship"~"^(%s)$"]`, strings.Join(permittedShipAccess, "|")),
		riverOrCanal + `["boat"="yes"]`,
		riverOrCanal + `["motorboat"="yes"]`,
	}
	q := "[out:xml][timeout:12];("

	for _, selector := range selectors {
		q += selector + bbox + ";"
	}

	return q + ");(._;>>;);out body qt;"
}

func (s Source) downloadArea(ctx context.Context, region logistics.Region) (string, error) {

	if err := region.Bounds.Validate(); err != nil {
		return "", err
	}

	generated := strings.HasPrefix(region.ID, "area-") || strings.HasPrefix(region.ID, "regions-")
	if !generated || strings.ContainsAny(region.ID, `/\`) {
		return "", fmt.Errorf("invalid generated area identity")
	}

	if s.Catalog.CacheDirectory == "" || s.Catalog.OverpassURL == "" {
		return "", fmt.Errorf("overpass source is not configured")
	}

	query := areaQuery(bufferedBounds(region.Bounds, max(s.Catalog.Policy.MaximumSnapKM, s.Catalog.Policy.MaximumWaterSnapKM)))
	checksum := sha256.Sum256([]byte(s.Catalog.OverpassURL + "\n" + query))
	path := filepath.Join(s.Catalog.CacheDirectory, fmt.Sprintf("area-%x.osm", checksum[:16]))
	lock, _ := downloads.LoadOrStore(path, make(chan struct{}, 1))
	semaphore := lock.(chan struct{})

	select {
	case semaphore <- struct{}{}:
	case <-ctx.Done():
		return "", ctx.Err()
	}

	defer func() {
		<-semaphore
	}()

	if _, err := os.Stat(path); err == nil {
		return path, nil
	} else if !os.IsNotExist(err) {
		return "", err
	}

	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	form := url.Values{"data": {query}}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.Catalog.OverpassURL, strings.NewReader(form.Encode()))

	if err != nil {
		return "", err
	}

	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("User-Agent", "SPBU-Logistics-Analyzer/1.0")
	resp, err := http.DefaultClient.Do(req)

	if err != nil {
		return "", fmt.Errorf("%w: %w", logistics_service.ErrOverpassUnavailable, err)
	}

	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("%w: HTTP %d", logistics_service.ErrOverpassUnavailable, resp.StatusCode)
	}

	if err := os.MkdirAll(s.Catalog.CacheDirectory, 0755); err != nil {
		return "", err
	}

	f, err := os.CreateTemp(s.Catalog.CacheDirectory, ".area-*")

	if err != nil {
		return "", err
	}

	defer os.Remove(f.Name())

	n, copyErr := io.Copy(f, io.LimitReader(resp.Body, maximumDownloadBytes+1))
	closeErr := f.Close()

	if copyErr != nil {
		return "", copyErr
	}

	if closeErr != nil {
		return "", closeErr
	}

	if n > maximumDownloadBytes {
		return "", fmt.Errorf("overpass response exceeds download limit")
	}

	if err := validateOverpass(ctx, f.Name()); err != nil {
		return "", err
	}

	if err := os.Rename(f.Name(), path); err != nil {
		return "", err
	}

	return path, nil
}

func validateOverpass(ctx context.Context, path string) error {

	f, err := os.Open(path)

	if err != nil {
		return err
	}

	defer f.Close()

	d := xml.NewDecoder(f)
	root := false

	for {
		if err := ctx.Err(); err != nil {
			return err
		}

		token, err := d.Token()

		if err == io.EOF {
			break
		}

		if err != nil {
			return err
		}

		if e, ok := token.(xml.StartElement); ok {
			if !root {
				if e.Name.Local != "osm" {
					return fmt.Errorf("overpass response is not OSM XML")
				}

				root = true
			}

			if e.Name.Local == "remark" || e.Name.Local == "error" {
				return fmt.Errorf("%w: incomplete response or runtime error", logistics_service.ErrOverpassUnavailable)
			}
		}
	}

	if !root {
		return fmt.Errorf("empty Overpass response")
	}

	return nil
}
