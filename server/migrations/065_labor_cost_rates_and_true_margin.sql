CREATE TABLE IF NOT EXISTS sys_labor_cost_rates (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'default',
    role_track VARCHAR(64) NOT NULL, -- '售前序列' | '交付序列' | '售后序列' | '销售序列'
    grade_level VARCHAR(32) NOT NULL DEFAULT '标准', -- '专家/高级' | '中级/骨干' | '标准'
    daily_cost_yuan NUMERIC(18,2) NOT NULL CHECK (daily_cost_yuan >= 0),
    hourly_cost_yuan NUMERIC(18,2) GENERATED ALWAYS AS (ROUND(daily_cost_yuan / 8.0, 2)) STORED,
    remark TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, role_track, grade_level)
);

INSERT INTO sys_labor_cost_rates (id, tenant_id, role_track, grade_level, daily_cost_yuan, remark) VALUES
    ('lcr-pre-sr', 'default', '售前序列', '专家/高级', 1800.00, '高级售前解决方案架构师内部全包日成本'),
    ('lcr-pre-std', 'default', '售前序列', '标准', 1200.00, '常规售前支持内部全包日成本'),
    ('lcr-del-sr', 'default', '交付序列', '专家/高级', 1500.00, 'PMP高级项目经理/重保专家日成本'),
    ('lcr-del-std', 'default', '交付序列', '标准', 1000.00, '实施交付工程师标准日成本'),
    ('lcr-srv-std', 'default', '售后序列', '标准', 800.00, '400与MSP运维售后工程师标准日成本')
ON CONFLICT (tenant_id, role_track, grade_level) DO NOTHING;

ALTER TABLE del_pmp_orders
    ADD COLUMN IF NOT EXISTS actual_man_days NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (actual_man_days >= 0),
    ADD COLUMN IF NOT EXISTS budget_man_days NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (budget_man_days >= 0);

-- 自动派发、人工建单和其他写入方使用同一预算。后续校准为零时不再重置。
CREATE OR REPLACE FUNCTION del_initial_man_days() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.budget_man_days=0 THEN
   NEW.budget_man_days := CASE NEW.grade_level WHEN 'SS' THEN 30 WHEN 'S' THEN 15 WHEN 'A' THEN 8 ELSE 3 END;
 END IF;
 RETURN NEW;
END $$;
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='del_pmp_orders'::regclass AND tgname='del_default_man_days') THEN
  CREATE TRIGGER del_default_man_days BEFORE INSERT ON del_pmp_orders
  FOR EACH ROW EXECUTE FUNCTION del_initial_man_days();
 END IF;
END $$;
