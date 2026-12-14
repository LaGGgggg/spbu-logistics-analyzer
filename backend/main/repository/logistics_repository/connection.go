package logistics_repository

import (
	"context"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/service/logistics_service"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct {
	pool      *pgxpool.Pool
	jobsReady chan struct{}
}

var _ logistics_service.Repository = (*Repository)(nil)

func New(pool *pgxpool.Pool) *Repository {
	return &Repository{pool: pool, jobsReady: make(chan struct{}, 8)}
}

// JobsReady hints that a worker should try claiming a committed job.
// The queue in PostgreSQL remains authoritative.
func (p *Repository) JobsReady() <-chan struct{} {
	return p.jobsReady
}

func Open(ctx context.Context, databaseURL string) (*Repository, error) {

	pool, err := pgxpool.New(ctx, databaseURL)

	if err != nil {
		return nil, err
	}

	if err := pool.Ping(ctx); err != nil {
		pool.Close()

		return nil, err
	}

	return New(pool), nil
}

// Close releases the connection pool created by Open.
func (p *Repository) Close() {
	p.pool.Close()
}
