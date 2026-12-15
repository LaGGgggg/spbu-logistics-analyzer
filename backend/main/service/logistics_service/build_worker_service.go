package logistics_service

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/domain/logistics"
	"github.com/LaGGgggg/spbu-logistics-analyzer/backend/main/service/graph_build_service"
)

type WorkerService struct {
	Repository   Repository
	Builder      graph_build_service.Builder
	Workers      int
	JobsReady    <-chan struct{}
	PollInterval time.Duration
	BuildTimeout time.Duration
	JobNotifier  JobNotifier

	activeMu sync.Mutex
	active   map[string]context.CancelFunc
}

// CancelBuild interrupts an active build in this process. The durable state
// transition is made first by Service.CancelJob; a missing entry is valid for a
// queued job and for a job that has just finished.
func (m *WorkerService) CancelBuild(jobID string) {

	m.activeMu.Lock()
	cancel := m.active[jobID]
	m.activeMu.Unlock()

	if cancel != nil {
		cancel()
	}
}

func (m *WorkerService) registerBuild(jobID string, cancel context.CancelFunc) {

	m.activeMu.Lock()

	if m.active == nil {
		m.active = make(map[string]context.CancelFunc)
	}

	m.active[jobID] = cancel
	m.activeMu.Unlock()
}

func (m *WorkerService) unregisterBuild(jobID string) {

	m.activeMu.Lock()
	delete(m.active, jobID)
	m.activeMu.Unlock()
}

func (m *WorkerService) Run(ctx context.Context) error {

	if m.Workers < 1 || m.PollInterval <= 0 || m.BuildTimeout <= 0 || m.Repository == nil || m.Builder == nil {
		return fmt.Errorf("invalid build worker service configuration")
	}

	ctx, cancel := context.WithCancel(ctx)

	defer cancel()

	failures := make(chan error, m.Workers)
	var wg sync.WaitGroup

	for range m.Workers {
		wg.Go(func() {
			ticker := time.NewTicker(m.PollInterval)

			defer ticker.Stop()

			for {
				if ctx.Err() != nil {
					return
				}

				job, region, err := m.Repository.Claim(ctx)

				if err == nil {
					m.notifyJobChanged(job.ID)
					if err := m.execute(ctx, job, region); err != nil {
						failures <- err
						cancel()

						return
					}

					continue
				}

				if !errors.Is(err, ErrNotFound) && ctx.Err() == nil {
					slog.Error("claim build job", "error", err)
				}

				select {
				case <-ctx.Done():
					return
				case <-m.JobsReady:
				case <-ticker.C:
				}
			}
		})
	}

	wg.Wait()

	select {
	case err := <-failures:
		return err
	default:
		return nil
	}
}

func (m *WorkerService) execute(ctx context.Context, job Job, region logistics.Region) error {

	buildCtx, cancel := context.WithTimeout(ctx, m.BuildTimeout)

	m.registerBuild(job.ID, cancel)

	defer m.unregisterBuild(job.ID)
	defer cancel()

	// A cancellation may have been committed after Claim and before this worker
	// registered its context. Re-read the durable state to close that race.
	current, err := m.Repository.GetJob(buildCtx, job.ID)

	if err != nil {
		if errors.Is(err, context.Canceled) && ctx.Err() == nil {
			return nil
		}

		return fmt.Errorf("check build job %s: %w", job.ID, err)
	}

	if current.Status != Processing {
		return nil
	}

	result, err := safeBuild(buildCtx, m.Builder, region)

	if err == nil {
		err = buildCtx.Err()
	}

	if err == nil {
		if result.RegionID != region.ID {
			err = fmt.Errorf("builder returned a different region")
		} else {
			err = result.Validate()
		}
	}

	saveCtx, saveCancel := context.WithTimeout(context.Background(), 5*time.Second)

	defer saveCancel()

	if ctx.Err() != nil {
		err = m.Repository.Requeue(saveCtx, job.ID)
	} else if errors.Is(buildCtx.Err(), context.Canceled) {
		// Cancellation from the API has already transitioned the job to
		// cancelled. In particular, it must not be overwritten with failed.
		return nil
	} else if err != nil {
		slog.Error("build failed", "job_id", job.ID, "error", err)
		message := "Не удалось построить граф. Проверьте исходные данные и повторите попытку."
		switch {
		case errors.Is(err, context.DeadlineExceeded) || errors.Is(buildCtx.Err(), context.DeadlineExceeded):
			message = "Построение превысило время ожидания. Попробуйте выбрать меньшую область."
		case errors.Is(err, ErrOverpassUnavailable):
			message = "Не удалось получить данные от Overpass. Выберите готовый регион, уменьшите область или повторите попытку позже."
		case errors.Is(err, graph_build_service.ErrNoFreightFacilities):
			message = "В выбранной области нет узлов, подходящих под фильтры. Выберите другую область или снизьте степень оптимизации."
		}
		err = m.Repository.Fail(saveCtx, job.ID, message)
	} else {
		err = m.Repository.Complete(saveCtx, job, result)
	}

	if errors.Is(err, ErrJobCancelled) {
		return nil
	}

	if err != nil {
		return fmt.Errorf("persist build outcome for %s: %w", job.ID, err)
	}

	m.notifyJobChanged(job.ID)
	return nil
}

func (m *WorkerService) notifyJobChanged(id string) {
	if m.JobNotifier != nil {
		m.JobNotifier.NotifyJobChanged(id)
	}
}

func safeBuild(ctx context.Context, builder graph_build_service.Builder, region logistics.Region) (result logistics.LogisticsGraph, err error) {

	defer func() {
		if recovered := recover(); recovered != nil {
			err = fmt.Errorf("builder panic: %v", recovered)
		}
	}()

	return builder.Build(ctx, region)
}
