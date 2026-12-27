CREATE TABLE IF NOT EXISTS sal_project_rfp_reviews (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'default',
    project_id TEXT NOT NULL REFERENCES sal_projects(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL DEFAULT '',
    file_key TEXT NOT NULL DEFAULT '',
    analysis_mode VARCHAR(24) NOT NULL DEFAULT 'hybrid_rule_llm',
    tendency_brand VARCHAR(64) NOT NULL DEFAULT '',
    tendency_confidence INT NOT NULL DEFAULT 0 CHECK (tendency_confidence BETWEEN 0 AND 100),
    tendency_reason TEXT NOT NULL DEFAULT '',
    disqualify_risks_json JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(disqualify_risks_json) = 'array'),
    cert_matches_json JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(cert_matches_json) = 'array'),
    deviation_rows_json JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(deviation_rows_json) = 'array'),
    confirmed_by TEXT NOT NULL DEFAULT '',
    confirmed_at TIMESTAMPTZ,
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rfp_reviews_project ON sal_project_rfp_reviews (tenant_id, project_id, created_at DESC);
