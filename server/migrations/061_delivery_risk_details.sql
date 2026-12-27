-- 旧风险没有填写工期或责任人时保留未知状态。
ALTER TABLE del_pmp_risk_logs
    ADD COLUMN IF NOT EXISTS impact_days integer CHECK (impact_days > 0),
    ADD COLUMN IF NOT EXISTS owner_name text NOT NULL DEFAULT '';
