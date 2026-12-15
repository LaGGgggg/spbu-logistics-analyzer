package logistics

type Region struct {
	SourceVersion string          `json:"source_version,omitempty"`
	SourceID      string          `json:"source_id,omitempty"`
	ID            string          `json:"id"`
	Name          string          `json:"name"`
	Bounds        Bounds          `json:"bounds"`
	Geometry      *RegionGeometry `json:"geometry,omitempty"`
	Regions       []RegionExtent  `json:"regions,omitempty"`

	// Optimization overrides the catalog freight policy for this region;
	// nil keeps the configured default.
	Optimization *int `json:"optimization,omitempty"`
}

type RegionExtent struct {
	ID       string          `json:"id"`
	Name     string          `json:"name"`
	Bounds   Bounds          `json:"bounds"`
	Geometry *RegionGeometry `json:"geometry,omitempty"`
}

func (r RegionExtent) Contains(c Coordinates) bool {
	return r.Bounds.Contains(c) && (r.Geometry == nil || r.Geometry.Contains(c))
}

func (r Region) Validate() error {

	if err := validateText("region ID", r.ID); err != nil {
		return err
	}

	if err := validateText("region name", r.Name); err != nil {
		return err
	}

	if err := r.Bounds.Validate(); err != nil {
		return err
	}
	if r.Geometry != nil {
		return r.Geometry.Validate(r.Bounds)
	}
	return nil
}
