-- 销售沙盘按万元录入，保留到分。KA 和合同沿用 CRM 的元。
CREATE TABLE IF NOT EXISTS tgt_sales_targets (
    id text PRIMARY KEY,
    year integer NOT NULL CHECK (year BETWEEN 1900 AND 9999),
    owner_id text NOT NULL REFERENCES sys_users(id),
    product_target_wan numeric(16,6) NOT NULL CHECK (product_target_wan >= 0),
    renew_target_wan numeric(16,6) NOT NULL CHECK (renew_target_wan >= 0),
    strategic_target_wan numeric(16,6) NOT NULL CHECK (strategic_target_wan >= 0),
    UNIQUE (year, owner_id)
);
CREATE TABLE IF NOT EXISTS tgt_sales_product_lines (
    target_id text NOT NULL REFERENCES tgt_sales_targets(id) ON DELETE CASCADE,
    brand text NOT NULL CHECK (btrim(brand) <> ''),
    target_wan numeric(16,6) NOT NULL CHECK (target_wan >= 0),
    is_strategic boolean NOT NULL DEFAULT false,
    PRIMARY KEY (target_id,brand)
);
CREATE INDEX IF NOT EXISTS tgt_product_brand ON tgt_sales_product_lines(brand,target_id);
CREATE TABLE IF NOT EXISTS tgt_ka_client_targets (
    year integer NOT NULL CHECK (year BETWEEN 1900 AND 9999),
    customer_id text NOT NULL REFERENCES crm_customers(id),
    annual_target numeric(18,2) NOT NULL CHECK (annual_target >= 0),
    PRIMARY KEY (year, customer_id)
);
CREATE TABLE IF NOT EXISTS tgt_quarter_ratios (
    year integer PRIMARY KEY CHECK (year BETWEEN 1900 AND 9999),
    q1 integer NOT NULL CHECK (q1 BETWEEN 0 AND 100),
    q2 integer NOT NULL CHECK (q2 BETWEEN 0 AND 100),
    q3 integer NOT NULL CHECK (q3 BETWEEN 0 AND 100),
    q4 integer NOT NULL CHECK (q4 BETWEEN 0 AND 100),
    CHECK (q1+q2+q3+q4=100)
);

-- 签章日期优先，历史履约单没有签章时间时用建单日期。实时视图避免签章后等待刷新。
DO $analytics$
BEGIN
    IF to_regclass('com_sales_contracts') IS NOT NULL THEN
        CREATE INDEX IF NOT EXISTS tgt_signed_period ON com_sales_contracts
            ((coalesce(sealed_at,created_at)),owner_id,brand) INCLUDE (customer_id,total_amount)
            WHERE sealed OR status IN ('已签约','已生效','履约中','已完成');
        CREATE INDEX IF NOT EXISTS tgt_signed_ka_year ON com_sales_contracts
            ((extract(year FROM coalesce(sealed_at,created_at) AT TIME ZONE 'Asia/Shanghai')::int),customer_id)
            INCLUDE (total_amount) WHERE sealed OR status IN ('已签约','已生效','履约中','已完成');
        CREATE OR REPLACE VIEW v_ka_customer_annual_output AS
            SELECT extract(year FROM coalesce(sealed_at,created_at) AT TIME ZONE 'Asia/Shanghai')::int AS year,
                   customer_id, sum(total_amount) AS output_amount
            FROM com_sales_contracts WHERE sealed OR status IN ('已签约','已生效','履约中','已完成')
            GROUP BY 1,2;
    ELSE
        CREATE OR REPLACE VIEW v_ka_customer_annual_output AS
            SELECT 0::int AS year,''::text AS customer_id,0::numeric AS output_amount WHERE false;
    END IF;
    IF to_regclass('sal_projects') IS NOT NULL THEN
        CREATE INDEX IF NOT EXISTS tgt_open_pipeline ON sal_projects(expected_sign_date,owner_id)
            INCLUDE (win_status,expected_amount) WHERE stage_active AND stage NOT IN ('4-1','lost');
    END IF;
END $analytics$;

CREATE TABLE IF NOT EXISTS kpi_metric_definitions (
    code text PRIMARY KEY,
    name text NOT NULL CHECK (btrim(name) <> ''),
    unit text NOT NULL,
    builtin boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS kpi_templates (
    id text PRIMARY KEY, name text NOT NULL CHECK (btrim(name) <> ''),
    target_role text NOT NULL, cycle text NOT NULL,
    created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS kpi_template_items (
    template_id text NOT NULL REFERENCES kpi_templates(id),
    metric_code text NOT NULL REFERENCES kpi_metric_definitions(code),
    weight integer NOT NULL CHECK (weight BETWEEN 1 AND 100),
    target numeric NOT NULL CHECK (target > 0),
    capped boolean NOT NULL DEFAULT true,
    PRIMARY KEY (template_id,metric_code)
);
CREATE TABLE IF NOT EXISTS kpi_evaluations (
    id text PRIMARY KEY, template_id text NOT NULL, metric_code text NOT NULL,
    user_id text NOT NULL REFERENCES sys_users(id),
    period_start date NOT NULL, period_end date NOT NULL CHECK (period_end >= period_start),
    system_actual_value numeric NOT NULL, evidence_records jsonb NOT NULL,
    calibrated_score numeric CHECK (calibrated_score BETWEEN 0 AND 150),
    calibration_reason text,
    CHECK ((calibrated_score IS NULL AND calibration_reason IS NULL) OR
           (calibrated_score IS NOT NULL AND coalesce(btrim(calibration_reason),'') <> '')),
    FOREIGN KEY (template_id,metric_code) REFERENCES kpi_template_items(template_id,metric_code),
    UNIQUE (user_id,period_start,period_end,template_id,metric_code)
);
CREATE INDEX IF NOT EXISTS kpi_period_users ON kpi_evaluations(period_start,period_end,user_id);

-- 只允许调整校准结果。即使误用整行更新也不能改掉被考核人、周期或原始证据。
CREATE OR REPLACE FUNCTION kpi_protect_evaluation() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
    IF (NEW.id,NEW.user_id,NEW.template_id,NEW.metric_code,NEW.period_start,NEW.period_end,
        NEW.system_actual_value,NEW.evidence_records) IS DISTINCT FROM
       (OLD.id,OLD.user_id,OLD.template_id,OLD.metric_code,OLD.period_start,OLD.period_end,
        OLD.system_actual_value,OLD.evidence_records) THEN
        RAISE EXCEPTION '禁止修改原始考核记录' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END $guard$;
CREATE OR REPLACE TRIGGER kpi_protect_evaluation BEFORE UPDATE ON kpi_evaluations
    FOR EACH ROW EXECUTE FUNCTION kpi_protect_evaluation();

INSERT INTO kpi_metric_definitions(code,name,unit,builtin) VALUES
 ('KPI_CONTRACT_SIGNED','合同签约额','元',true),
 ('KPI_STRATEGIC_SIGNED','战略签约额','元',true),
 ('KPI_RECEIPT_VERIFIED','回款核销额','万',true),
 ('KPI_NET_MARGIN','净毛利额','元',true),
 ('KPI_ONSITE_VISITS','现场上门拜访','次',true),
 ('KPI_PROJECT_FOLLOWS','商机有效跟进','次',true),
 ('KPI_NEW_PROJECTS','新增立项','个',true),
 ('KPI_REPORT_ONTIME','日报按时率','%',true),
 ('KPI_PRESALES_WIN','售前技术认可率','%',true),
 ('KPI_PROPOSAL_ARCHIVED','方案归档','份',true),
 ('KPI_TRAINING_SESSIONS','培训场次','场',true),
 ('KPI_PMP_ONTIME','PMP 按期交付率','%',true),
 ('KPI_TICKET_CLOSED','400 与 MSP 闭环工单','单',true),
 ('KPI_CLIENT_CSAT','客户五维均分','分',true),
 ('KPI_RENEWAL_RATE','到期续签率','%',true),
 ('KPI_KA_ATTAINMENT','KA 产值达成率','%',true)
ON CONFLICT DO NOTHING;

INSERT INTO tgt_quarter_ratios VALUES (2026,20,25,25,30) ON CONFLICT DO NOTHING;
WITH seeded AS (
INSERT INTO tgt_sales_targets
SELECT 'target:2026:'||id,2026,id,600,200,200 FROM sys_users
WHERE id IN ('user:wanghy','user:fangm') ON CONFLICT DO NOTHING RETURNING id
)
INSERT INTO tgt_sales_product_lines
SELECT id,brand,amount,strategic FROM seeded
CROSS JOIN (VALUES ('华为',100,true),('深信服',100,true),('其他',800,false)) b(brand,amount,strategic)
ON CONFLICT DO NOTHING;
INSERT INTO tgt_ka_client_targets
SELECT 2026,id,annual_target FROM crm_customers WHERE annual_target>0 AND id LIKE 'crm:00208%'
ON CONFLICT DO NOTHING;
