-- 经营跟进、KA 季度目标与自定义 KPI 的前端录入字段。旧数据保留原有推导方式。
ALTER TABLE IF EXISTS op_customer_operations
    ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS progress smallint CHECK (progress BETWEEN 0 AND 100);

ALTER TABLE IF EXISTS tgt_ka_client_targets
    ADD COLUMN IF NOT EXISTS quarter_target_wan numeric(16,6) CHECK (quarter_target_wan >= 0);

ALTER TABLE IF EXISTS kpi_metric_definitions
    ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS default_weight integer CHECK (default_weight BETWEEN 1 AND 100),
    ADD COLUMN IF NOT EXISTS default_baseline numeric CHECK (default_baseline >= 0),
    ADD COLUMN IF NOT EXISTS default_target numeric CHECK (default_target > 0),
    ADD COLUMN IF NOT EXISTS default_capped boolean,
    ADD COLUMN IF NOT EXISTS behavior_source_label text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS behavior_source_table text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';

ALTER TABLE IF EXISTS kpi_template_items
    ADD COLUMN IF NOT EXISTS baseline numeric CHECK (baseline >= 0);
ALTER TABLE IF EXISTS kpi_templates
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
