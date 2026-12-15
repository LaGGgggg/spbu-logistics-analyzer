package logistics_service

import "errors"

var (
	ErrInvalidRegionSelection = errors.New("select at least two distinct region IDs")
	ErrInvalidInput           = errors.New("invalid input")
	ErrOverpassUnavailable    = errors.New("overpass request failed")
	ErrAreaUnavailable        = errors.New("no data source covers this area")
	ErrNotFound               = errors.New("not found")
	ErrJobNotCancellable      = errors.New("job cannot be cancelled")
	ErrJobCancelled           = errors.New("job cancelled")
)
