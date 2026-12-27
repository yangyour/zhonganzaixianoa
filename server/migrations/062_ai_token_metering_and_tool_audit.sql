CREATE TABLE IF NOT EXISTS ai_token_usage_daily (
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'default',
    usage_date DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Shanghai')::DATE,
    user_id VARCHAR(64) NOT NULL,
    prompt_tokens BIGINT NOT NULL DEFAULT 0,
    completion_tokens BIGINT NOT NULL DEFAULT 0,
    total_tokens BIGINT NOT NULL DEFAULT 0,
    call_count INT NOT NULL DEFAULT 0,
    blocked_count INT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, usage_date, user_id)
);

CREATE TABLE IF NOT EXISTS ai_tool_audit_logs (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'default',
    user_id VARCHAR(64) NOT NULL,
    channel VARCHAR(24) NOT NULL CHECK (channel IN ('chat_stream','chat_sync','mcp','rfp_parse','contract_redline')),
    tool_name VARCHAR(64) NOT NULL,
    args_redacted_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    row_count INT NOT NULL DEFAULT 0,
    duration_ms INT NOT NULL DEFAULT 0,
    is_error BOOLEAN NOT NULL DEFAULT FALSE,
    action_adopted BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_tool_audit_tenant_date ON ai_tool_audit_logs (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_tool_audit_user_date ON ai_tool_audit_logs(tenant_id,user_id,created_at DESC);
DO $$
DECLARE tbl text;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['ai_token_usage_daily','ai_tool_audit_logs'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
        EXECUTE format('DROP POLICY IF EXISTS oa_tenant ON %I',tbl);
        EXECUTE format('CREATE POLICY oa_tenant ON %I USING (tenant_id=current_oa_tenant_id()) WITH CHECK (tenant_id=current_oa_tenant_id())',tbl);
    END LOOP;
END $$;
