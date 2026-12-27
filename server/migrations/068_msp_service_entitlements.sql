-- 兼容尚未应用 061 多租户迁移的存量库。已存在的租户列及数据保持不变。
ALTER TABLE IF EXISTS crm_customers ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(64) NOT NULL DEFAULT 'default';
ALTER TABLE IF EXISTS sys_notifications ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(64) NOT NULL DEFAULT 'default';
ALTER TABLE IF EXISTS sal_leads ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(64) NOT NULL DEFAULT 'default';

CREATE TABLE IF NOT EXISTS srv_customer_entitlements (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'default',
    customer_id TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    contract_id TEXT NOT NULL DEFAULT '',
    contract_no TEXT NOT NULL DEFAULT '',
    package_name TEXT NOT NULL, -- 如 '2026年度核心网7x24安全托管与巡检包'
    item_type VARCHAR(32) NOT NULL CHECK (item_type IN ('inspection_visits','onsite_mandays','support_hours','endpoint_seats')),
    unit_label VARCHAR(16) NOT NULL, -- '次' | '人天' | '小时' | '终端'
    total_quota NUMERIC(10,2) NOT NULL CHECK (total_quota > 0),
    used_quota NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (used_quota >= 0),
    service_start DATE NOT NULL,
    service_end DATE NOT NULL CHECK (service_end >= service_start),
    upsell_lead_id TEXT NOT NULL DEFAULT '',
    owner_id TEXT NOT NULL,
    dept_id TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'active', -- 'active'|'low_balance'|'exhausted'|'expired'
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_srv_entitlements_cust ON srv_customer_entitlements (tenant_id, customer_id, status);

CREATE TABLE IF NOT EXISTS srv_entitlement_usages (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'default',
    entitlement_id VARCHAR(64) NOT NULL REFERENCES srv_customer_entitlements(id) ON DELETE CASCADE,
    source_type VARCHAR(24) NOT NULL CHECK (source_type IN ('inspection','ticket_400','msp_ticket','manual_adjust')),
    source_biz_id TEXT NOT NULL,
    deduct_qty NUMERIC(10,2) NOT NULL CHECK (deduct_qty > 0),
    operator_id TEXT NOT NULL,
    operator_name TEXT NOT NULL,
    remark TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (entitlement_id, source_type, source_biz_id)
);
