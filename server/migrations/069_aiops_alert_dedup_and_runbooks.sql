-- 兼容尚未应用 061 多租户迁移的存量库。已存在的租户列及数据保持不变。
ALTER TABLE IF EXISTS crm_customer_assets ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(64) NOT NULL DEFAULT 'default';
ALTER TABLE IF EXISTS sys_users ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(64) NOT NULL DEFAULT 'default';
ALTER TABLE IF EXISTS ai_knowledge_chunks ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(64) NOT NULL DEFAULT 'default';

ALTER TABLE srv_tickets_400
    ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(64) NOT NULL DEFAULT 'default',
    ADD COLUMN IF NOT EXISTS alert_fingerprint VARCHAR(64) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS merged_alert_count INT NOT NULL DEFAULT 1 CHECK (merged_alert_count >= 1),
    ADD COLUMN IF NOT EXISTS last_alert_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS auto_recovered BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS ai_runbook_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_tickets_400_alert_fp
    ON srv_tickets_400 (tenant_id, alert_fingerprint, status, last_alert_at DESC)
    WHERE alert_fingerprint <> '';

-- 兼容 045 中已有来源，只在首次升级时扩充来源约束。
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'srv_tickets_400'::regclass AND conname = 'srv_tickets_400_source_check'
          AND strpos(pg_get_constraintdef(oid), '监控告警') > 0
    ) THEN
        ALTER TABLE srv_tickets_400 DROP CONSTRAINT IF EXISTS srv_tickets_400_source_check;
        ALTER TABLE srv_tickets_400 ADD CONSTRAINT srv_tickets_400_source_check
            CHECK (source IN ('400热线','企微群截图','SN反查','人工建单','MSP平台联动','监控告警'));
    END IF;
END $$;
