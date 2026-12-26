-- Employee IDs are sys_users IDs throughout HR, sales, CRM and authentication.
CREATE TABLE IF NOT EXISTS hr_employee_archives (
    id text PRIMARY KEY REFERENCES sys_users(id),
    name text NOT NULL CHECK (btrim(name) <> ''),
    dept_id text NOT NULL, track text NOT NULL, title text NOT NULL DEFAULT '',
    hire_date date NOT NULL DEFAULT current_date, offboard_date date,
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','resigned')),
    successor_id text REFERENCES sys_users(id)
);
CREATE TABLE IF NOT EXISTS hr_employee_certificates (
    id text PRIMARY KEY, employee_id text NOT NULL REFERENCES hr_employee_archives,
    vendor_brand text NOT NULL, name text NOT NULL, expire_date date NOT NULL,
    file_key text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS hr_cert_brand_expiry ON hr_employee_certificates(vendor_brand,expire_date);
CREATE INDEX IF NOT EXISTS hr_cert_expiry ON hr_employee_certificates(expire_date);
CREATE TABLE IF NOT EXISTS hr_annual_growth_records (
    id text PRIMARY KEY, employee_id text NOT NULL REFERENCES hr_employee_archives,
    year int NOT NULL DEFAULT extract(year FROM current_date),
    grade text NOT NULL CHECK (grade IN ('S','A','B+','B','C','D')),
    score numeric(5,2) NOT NULL CHECK (score BETWEEN 0 AND 100),
    summary text NOT NULL DEFAULT '', UNIQUE(employee_id,year)
);
CREATE TABLE IF NOT EXISTS hr_lifecycle_milestones (
    id text PRIMARY KEY, employee_id text NOT NULL REFERENCES hr_employee_archives,
    event text NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS hr_candidates (
    id text PRIMARY KEY, name text NOT NULL CHECK (btrim(name) <> ''),
    dept_id text NOT NULL, track text NOT NULL, title text NOT NULL DEFAULT '',
    resume_key text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'applied'
        CHECK (status IN ('applied','interview','offer','rejected','onboarded')),
    employee_id text UNIQUE REFERENCES hr_employee_archives,
    CHECK ((status='onboarded') = (employee_id IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS hr_attendance_monthly (
    id text PRIMARY KEY, employee_id text NOT NULL REFERENCES hr_employee_archives,
    month date NOT NULL DEFAULT date_trunc('month',current_date) CHECK (extract(day FROM month)=1),
    days numeric(4,1) NOT NULL DEFAULT 0 CHECK (days BETWEEN 0 AND 31),
    UNIQUE(employee_id,month)
);
CREATE TABLE IF NOT EXISTS hr_leave_requests (
    id text PRIMARY KEY, employee_id text NOT NULL REFERENCES hr_employee_archives,
    start_date date NOT NULL, end_date date NOT NULL CHECK (end_date >= start_date),
    reason text NOT NULL, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected'))
);
CREATE TABLE IF NOT EXISTS hr_payroll_slips (
    id text PRIMARY KEY, employee_id text NOT NULL REFERENCES hr_employee_archives,
    month date NOT NULL DEFAULT date_trunc('month',current_date) CHECK (extract(day FROM month)=1),
    base_salary numeric(14,2) NOT NULL CHECK (base_salary >= 0),
    net_pay numeric(14,2) CHECK (net_pay >= 0), published boolean NOT NULL DEFAULT false,
    CHECK (NOT published OR net_pay IS NOT NULL), UNIQUE(employee_id,month)
);
CREATE TABLE IF NOT EXISTS hr_salary_honor_logs (
    id text PRIMARY KEY, employee_id text NOT NULL REFERENCES hr_employee_archives,
    previous_salary numeric(14,2) NOT NULL, new_salary numeric(14,2) NOT NULL CHECK(new_salary >= 0),
    reason text NOT NULL, confirmed_by text NOT NULL REFERENCES sys_users,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS hr_competency_assessments (
    id text PRIMARY KEY, employee_id text NOT NULL REFERENCES hr_employee_archives,
    year int NOT NULL DEFAULT extract(year FROM current_date),
    dimensions jsonb NOT NULL CHECK (jsonb_array_length(dimensions)=5),
    composite_score numeric(5,2) NOT NULL CHECK(composite_score BETWEEN 0 AND 100),
    UNIQUE(employee_id,year)
);
CREATE TABLE IF NOT EXISTS hr_contribution_records (
    id text PRIMARY KEY, employee_id text NOT NULL REFERENCES hr_employee_archives,
    description text NOT NULL, points int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS hr_idp_plans (
    id text PRIMARY KEY, employee_id text NOT NULL REFERENCES hr_employee_archives,
    mentor_id text NOT NULL REFERENCES sys_users, day30 text NOT NULL, day60 text NOT NULL, day90 text NOT NULL
);
CREATE TABLE IF NOT EXISTS hr_role_portrait_molds (
    id text PRIMARY KEY, track text NOT NULL UNIQUE, traits text NOT NULL,
    benchmark_scores jsonb NOT NULL CHECK (jsonb_array_length(benchmark_scores)=5)
);
INSERT INTO hr_role_portrait_molds VALUES
 ('sales','销售序列','客户开发、商务谈判、回款管理','[90,85,82,88,85]'),
 ('presales','售前方案','需求分析、方案设计、技术验证','[85,92,90,85,83]'),
 ('delivery','交付售后','项目实施、排障、验收','[88,92,85,86,84]'),
 ('development','技术开发','系统设计、编码、质量保障','[92,90,86,84,85]')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS ai_agent_profiles (
    id text PRIMARY KEY, name text NOT NULL, prompt text NOT NULL DEFAULT '', api_key_enc text NOT NULL DEFAULT '',
    enabled boolean NOT NULL DEFAULT true, dept_id text NOT NULL DEFAULT ''
);
INSERT INTO ai_agent_profiles(id,name) VALUES
 ('agent-personal','我的个人助理'),('agent-hr-admin','行政人事智能体'),
 ('agent-sales','销售部数字助理'),('agent-presales','技术售前助理'),
 ('agent-commerce','商务与财务助理'),('agent-delivery','交付技服助理')
ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS ai_knowledge_entries (
    id text PRIMARY KEY, agent_id text NOT NULL REFERENCES ai_agent_profiles,
    title text NOT NULL, content text NOT NULL, owner_id text NOT NULL REFERENCES sys_users,
    visibility text NOT NULL DEFAULT 'private' CHECK(visibility IN ('private','department','public')),
    dept_id text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
);
-- The extension is provisioned by the host. No extension privileges are needed.
DO $vector$
BEGIN
    IF to_regtype('vector') IS NOT NULL THEN
        ALTER TABLE ai_knowledge_entries ADD COLUMN IF NOT EXISTS embedding vector(1024);
    END IF;
END $vector$;
CREATE INDEX IF NOT EXISTS ai_knowledge_access ON ai_knowledge_entries(agent_id,visibility,owner_id);
CREATE TABLE IF NOT EXISTS ai_call_ledgers (
    id bigserial PRIMARY KEY, user_id text NOT NULL, agent_id text NOT NULL,
    mode text NOT NULL, hit_count int NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS int_erp_sync_outbox (
    id text PRIMARY KEY, biz_type text NOT NULL, biz_id text NOT NULL,
    payload_json jsonb NOT NULL, status text NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending','failed','sent')),
    retry_count int NOT NULL DEFAULT 0, next_retry_at timestamptz NOT NULL DEFAULT now(),
    last_error text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(biz_type,biz_id)
);
CREATE INDEX IF NOT EXISTS erp_due ON int_erp_sync_outbox(next_retry_at) WHERE status <> 'sent';

-- Capture approved orders in the originating M10 transaction, even while delivery is paused.
CREATE OR REPLACE FUNCTION hrai_enqueue_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE kind text; number text;
BEGIN
    IF TG_TABLE_NAME='com_sales_contracts' THEN
        IF NEW.status NOT IN ('已审批','已生效','履约中','已完成') OR NEW.erp_synced THEN RETURN NEW; END IF;
        kind := 'sales'; number := NEW.contract_no;
    ELSE
        IF NEW.status NOT IN ('已审批','已生效','待入库','待出库','已出库','已完成') THEN RETURN NEW; END IF;
        kind := 'purchase'; number := NEW.order_no;
    END IF;
    INSERT INTO int_erp_sync_outbox(id,biz_type,biz_id,payload_json)
    VALUES (gen_random_uuid()::text,kind,NEW.id,jsonb_build_object('bizType',kind,'bizId',NEW.id,
            'number',number,'title',NEW.title,'totalAmount',NEW.total_amount))
    ON CONFLICT (biz_type,biz_id) DO NOTHING;
    RETURN NEW;
END $$;
DO $triggers$
BEGIN
    IF to_regclass('com_sales_contracts') IS NOT NULL THEN
        CREATE OR REPLACE TRIGGER hrai_sales_order AFTER INSERT OR UPDATE OF status ON com_sales_contracts
        FOR EACH ROW EXECUTE FUNCTION hrai_enqueue_order();
    END IF;
    IF to_regclass('com_purchase_orders') IS NOT NULL THEN
        CREATE OR REPLACE TRIGGER hrai_purchase_order AFTER INSERT OR UPDATE OF status ON com_purchase_orders
        FOR EACH ROW EXECUTE FUNCTION hrai_enqueue_order();
    END IF;
END $triggers$;
