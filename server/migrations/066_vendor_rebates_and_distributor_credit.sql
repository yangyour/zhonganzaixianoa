CREATE TABLE IF NOT EXISTS op_vendor_rebate_policies (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'default',
    vendor_code VARCHAR(64) NOT NULL,
    period_label VARCHAR(32) NOT NULL DEFAULT '2026-Annual', -- 如 '2026-Annual' | '2026-Q4'
    tiers_json JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(tiers_json) = 'array'), -- [{"thresholdYuan":5000000,"rebatePct":5},{"thresholdYuan":8000000,"rebatePct":8}]
    strategic_bonus_pct NUMERIC(6,2) NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, vendor_code, period_label)
);

CREATE TABLE IF NOT EXISTS fin_vendor_rebate_vouchers (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'default',
    vendor_code VARCHAR(64) NOT NULL,
    vendor_name VARCHAR(64) NOT NULL,
    voucher_no VARCHAR(64) NOT NULL,
    period_label VARCHAR(32) NOT NULL,
    granted_amount NUMERIC(18,2) NOT NULL CHECK (granted_amount > 0),
    used_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (used_amount >= 0 AND used_amount <= granted_amount),
    expire_date DATE,
    status VARCHAR(24) NOT NULL DEFAULT 'available', -- 'available'|'exhausted'|'expired'
    remark TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, voucher_no)
);

CREATE TABLE IF NOT EXISTS fin_rebate_deductions (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'default',
    voucher_id VARCHAR(64) NOT NULL REFERENCES fin_vendor_rebate_vouchers(id),
    purchase_order_id TEXT NOT NULL REFERENCES com_purchase_orders(id),
    deduct_amount NUMERIC(18,2) NOT NULL CHECK (deduct_amount > 0),
    operator_id TEXT NOT NULL,
    idempotency_key VARCHAR(128) NOT NULL,
    UNIQUE (tenant_id, idempotency_key),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE bas_suppliers
    ADD COLUMN IF NOT EXISTS credit_limit NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
    ADD COLUMN IF NOT EXISTS interest_free_days INT NOT NULL DEFAULT 30 CHECK (interest_free_days >= 0);

INSERT INTO op_vendor_rebate_policies(id, vendor_code, period_label, tiers_json) VALUES
 ('rebate-huawei-2026','huawei','2026-Annual','[{"thresholdYuan":3000000,"rebatePct":3},{"thresholdYuan":6000000,"rebatePct":5}]'),
 ('rebate-sangfor-2026','sangfor','2026-Annual','[{"thresholdYuan":5000000,"rebatePct":5},{"thresholdYuan":8000000,"rebatePct":8}]'),
 ('rebate-ipguard-2026','ipguard','2026-Annual','[{"thresholdYuan":1000000,"rebatePct":3},{"thresholdYuan":2000000,"rebatePct":5}]')
ON CONFLICT (tenant_id,vendor_code,period_label) DO NOTHING;
