ALTER TABLE graphs ADD COLUMN IF NOT EXISTS build_version integer NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX IF NOT EXISTS graphs_region_build_version_key ON graphs(region_id, build_version);
ALTER TABLE graphs DROP CONSTRAINT IF EXISTS graphs_region_id_key;
