ALTER TABLE sal_projects
    ADD COLUMN IF NOT EXISTS slip_count INT NOT NULL DEFAULT 0 CHECK (slip_count >= 0),
    ADD COLUMN IF NOT EXISTS last_sign_date_prev DATE;

CREATE TABLE IF NOT EXISTS sal_project_coach_dismissals (
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'default',
    project_id TEXT NOT NULL REFERENCES sal_projects(id) ON DELETE CASCADE,
    signal_code VARCHAR(32) NOT NULL,
    manager_note TEXT NOT NULL DEFAULT '',
    reviewed_by TEXT NOT NULL,
    reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, project_id, signal_code)
);
