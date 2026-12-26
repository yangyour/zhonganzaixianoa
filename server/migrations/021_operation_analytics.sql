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

-- 售前岗位模板引用的赢单金额是独立指标，不能以技术认可率替代。
DO $kpi$
BEGIN
    IF to_regclass('kpi_metric_definitions') IS NOT NULL THEN
        INSERT INTO kpi_metric_definitions (code, name, unit, builtin, category)
        VALUES ('KPI_PRESALES_WIN_AMT', '售前赢单金额', '万', true, '售前价值类')
        ON CONFLICT DO NOTHING;

        UPDATE kpi_metric_definitions SET category = CASE
            WHEN code IN ('KPI_CONTRACT_SIGNED','KPI_STRATEGIC_SIGNED','KPI_RECEIPT_VERIFIED','KPI_NET_MARGIN') THEN '业绩结果类'
            WHEN code IN ('KPI_PRESALES_WIN','KPI_PROPOSAL_ARCHIVED','KPI_TRAINING_SESSIONS','KPI_PRESALES_WIN_AMT') THEN '售前价值类'
            WHEN code IN ('KPI_PMP_ONTIME','KPI_TICKET_CLOSED','KPI_CLIENT_CSAT') THEN '交付技服类'
            WHEN code IN ('KPI_RENEWAL_RATE','KPI_KA_ATTAINMENT') THEN '存量经营类'
            ELSE '过程行为类'
        END WHERE builtin AND category = '';
    END IF;
END $kpi$;

-- 只装配本次新增的模板，不覆盖已编辑的指标组合。
DO $templates$
BEGIN
    IF to_regclass('kpi_templates') IS NOT NULL THEN
        WITH created AS (
            INSERT INTO kpi_templates (id, name, target_role, cycle, created_by)
            VALUES
                ('ktpl-sales', '一线销售月度/季度综合考核模板', '销售客户经理', '季度', 'system'),
                ('ktpl-presales', '技术售前架构师价值贡献考核模板', '售前工程师 / 架构师', '季度', 'system'),
                ('ktpl-delivery', 'PMP 项目交付与 MSP 技服考核模板', '交付 / 售后工程师', '月度', 'system')
            ON CONFLICT DO NOTHING RETURNING id
        )
        INSERT INTO kpi_template_items (template_id, metric_code, weight, baseline, target, capped)
        SELECT c.id, i.code, i.weight, i.baseline, i.target, i.capped
        FROM created c JOIN (VALUES
            ('ktpl-sales', 'KPI_CONTRACT_SIGNED', 35, 180, 350, false),
            ('ktpl-sales', 'KPI_STRATEGIC_SIGNED', 20, 100, 200, false),
            ('ktpl-sales', 'KPI_RECEIPT_VERIFIED', 20, 70, 90, true),
            ('ktpl-sales', 'KPI_ONSITE_VISITS', 10, 4, 8, true),
            ('ktpl-sales', 'KPI_PROJECT_FOLLOWS', 10, 10, 20, true),
            ('ktpl-sales', 'KPI_REPORT_ONTIME', 5, 85, 100, true),
            ('ktpl-presales', 'KPI_PRESALES_WIN', 35, 60, 85, true),
            ('ktpl-presales', 'KPI_PRESALES_WIN_AMT', 25, 300, 600, false),
            ('ktpl-presales', 'KPI_PROPOSAL_ARCHIVED', 25, 3, 6, false),
            ('ktpl-presales', 'KPI_TRAINING_SESSIONS', 15, 2, 4, true),
            ('ktpl-delivery', 'KPI_PMP_ONTIME', 35, 80, 95, true),
            ('ktpl-delivery', 'KPI_TICKET_CLOSED', 35, 4, 8, false),
            ('ktpl-delivery', 'KPI_CLIENT_CSAT', 30, 4.3, 4.8, true)
        ) i(template_id, code, weight, baseline, target, capped) ON c.id = i.template_id;
    END IF;
END $templates$;
