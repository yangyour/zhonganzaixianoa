-- 兼容尚未应用 061 多租户迁移的存量库。已存在的租户列及数据保持不变。
ALTER TABLE IF EXISTS crm_customer_contacts ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(64) NOT NULL DEFAULT 'default';
ALTER TABLE IF EXISTS del_pmp_orders ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(64) NOT NULL DEFAULT 'default';

CREATE TABLE IF NOT EXISTS pub_client_space_grants (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'default',
    token_hash CHAR(64) NOT NULL UNIQUE,
    customer_id TEXT NOT NULL,
    contact_id TEXT NOT NULL DEFAULT '',
    contact_phone_tail VARCHAR(4) NOT NULL,
    access_pin_hash VARCHAR(128) NOT NULL, -- 6位访问PIN码哈希
    expires_at TIMESTAMPTZ NOT NULL,
    revoked BOOLEAN NOT NULL DEFAULT FALSE,
    last_accessed_at TIMESTAMPTZ,
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_client_space_cust ON pub_client_space_grants (tenant_id, customer_id, revoked);

CREATE TABLE IF NOT EXISTS pub_client_inquiries (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'default',
    customer_id TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    inquiry_type VARCHAR(32) NOT NULL CHECK (inquiry_type IN ('renewal','expansion','new_service')),
    asset_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    contact_name VARCHAR(64) NOT NULL,
    requirement_note TEXT NOT NULL,
    generated_lead_id TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
