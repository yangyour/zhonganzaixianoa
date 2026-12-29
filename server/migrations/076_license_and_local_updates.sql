-- One installation has a stable database identity, independent of its network address.
CREATE TABLE IF NOT EXISTS sys_license_state(
 id smallint PRIMARY KEY CHECK(id=1), installation_id uuid NOT NULL DEFAULT gen_random_uuid(),
 token text NOT NULL DEFAULT '', activated_by text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now(),
 observed_at bigint NOT NULL DEFAULT 0, observed_mac text NOT NULL DEFAULT ''
);
INSERT INTO sys_license_state(id) VALUES (1) ON CONFLICT DO NOTHING;

-- A trusted host updater supplies available releases and consumes queued jobs.
CREATE TABLE IF NOT EXISTS sys_local_releases(
 product_line text NOT NULL, edition text NOT NULL, version text NOT NULL, channel text NOT NULL DEFAULT 'stable',
 size_mb numeric NOT NULL CHECK(size_mb>0), notes jsonb NOT NULL DEFAULT '[]',
 published_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(product_line,edition,version)
);
CREATE TABLE IF NOT EXISTS sys_local_update_jobs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_key text NOT NULL UNIQUE,
 from_version text NOT NULL, target_version text NOT NULL, from_edition text NOT NULL, target_edition text NOT NULL,
 license_id text NOT NULL, triggered_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 state text NOT NULL DEFAULT 'QUEUED' CHECK(state IN ('QUEUED','DOWNLOADING','BACKING_UP','MIGRATING','SWITCHING','VERIFYING','COMPLETED','ROLLED_BACK','FAILED')),
 progress_pct integer NOT NULL DEFAULT 0 CHECK(progress_pct BETWEEN 0 AND 100),
 note text NOT NULL DEFAULT '等待更新', backup_file text NOT NULL DEFAULT '', completed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS sys_one_active_update ON sys_local_update_jobs((true))
 WHERE state NOT IN ('COMPLETED','FAILED','ROLLED_BACK');
