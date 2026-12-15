package migrations

import _ "embed"

//go:embed 001_jobs.sql
var InitialSchema string

//go:embed 002_cancel_jobs.sql
var CancelJobs string

//go:embed 003_users.sql
var Users string

//go:embed 004_graph_build_version.sql
var GraphBuildVersion string
