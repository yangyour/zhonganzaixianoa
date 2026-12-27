CREATE TABLE IF NOT EXISTS pub_portal_tokens (
    token_hash char(64) PRIMARY KEY,
    scene text NOT NULL CHECK (scene IN ('outbound_sign','pmp_accept','csat_review','asset_repair')),
    biz_id text NOT NULL, customer_id text NOT NULL, contact_phone_tail varchar(4) NOT NULL DEFAULT '',
    expires_at timestamptz NOT NULL, used_at timestamptz,
    signer_name text NOT NULL DEFAULT '', signature_pdf_key text NOT NULL DEFAULT '',
    created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pub_portal_biz ON pub_portal_tokens(scene,biz_id);
ALTER TABLE del_pmp_orders ADD COLUMN IF NOT EXISTS poc_loan_items jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE com_outbound_orders ADD COLUMN IF NOT EXISTS signed_at timestamptz;

CREATE TABLE IF NOT EXISTS op_renewal_merge_records (
    id text PRIMARY KEY, customer_id text NOT NULL, target_align_date date NOT NULL,
    source_renewal_ids jsonb NOT NULL, prorated_lines_json jsonb NOT NULL,
    merged_total_amount numeric(18,2) NOT NULL CHECK (merged_total_amount > 0),
    generated_contract_id text NOT NULL UNIQUE REFERENCES com_sales_contracts(id),
    created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE op_renewal_projects
    ADD COLUMN IF NOT EXISTS lost_reason varchar(64) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS merged_into_id varchar(64) NOT NULL DEFAULT '';

-- 旧的单笔确认和编辑也不能重新打开已合并或弃续的子单。
DO $guard$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace=current_schema()::regnamespace AND proname='op_guard_archived_renewal') THEN
        CREATE FUNCTION op_guard_archived_renewal() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.merged_into_id <> '' OR OLD.lost_reason <> '' THEN
                RETURN NULL;
            END IF;
            RETURN NEW;
        END $$;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='op_renewal_projects'::regclass AND tgname='op_guard_archived') THEN
        CREATE TRIGGER op_guard_archived BEFORE UPDATE OF stage,progress,estimated_amount,renewal_checks,service_end,lost_reason,merged_into_id
            ON op_renewal_projects FOR EACH ROW EXECUTE FUNCTION op_guard_archived_renewal();
    END IF;
END $guard$;

ALTER TABLE crm_customer_transfer_logs
    ADD COLUMN IF NOT EXISTS synced_contract_count integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS synced_renewal_count integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS synced_task_count integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS synced_channel_count integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS synced_wecom_count integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS fin_commission_statements (
    id text PRIMARY KEY, period_month varchar(7) NOT NULL, employee_id text NOT NULL,
    employee_name text NOT NULL, role_track text NOT NULL,
    collected_amount numeric(18,2) NOT NULL, realized_net_profit numeric(18,2) NOT NULL,
    commission_rate numeric(8,6) NOT NULL, commission_amount numeric(18,2) NOT NULL,
    status text NOT NULL DEFAULT 'draft', evidence_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    locked_by text, locked_at timestamptz,
    CONSTRAINT fin_commission_month_employee UNIQUE(period_month,employee_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS fin_commission_month_employee ON fin_commission_statements(period_month,employee_id);

CREATE TABLE IF NOT EXISTS ai_knowledge_chunks (
    id text PRIMARY KEY, source_type text NOT NULL, source_biz_id text NOT NULL,
    title text NOT NULL, industry text NOT NULL, vendor_brand text NOT NULL,
    sanitized_summary text NOT NULL, bom_template_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    visibility_scope text NOT NULL DEFAULT 'source', created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(source_type,source_biz_id)
);
CREATE INDEX IF NOT EXISTS idx_ai_chunks_brand_industry ON ai_knowledge_chunks(vendor_brand,industry);
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname='vector') AND to_regtype('vector') IS NOT NULL THEN
        ALTER TABLE ai_knowledge_chunks ADD COLUMN IF NOT EXISTS embedding vector(1024);
    ELSE
        ALTER TABLE ai_knowledge_chunks ADD COLUMN IF NOT EXISTS embedding_json jsonb;
    END IF;
END $$;

INSERT INTO wf_templates(code,name,category,description,sla_hours,sort_order,feature_key,nodes_json)
VALUES ('wf_probation_convert','试用期转正','人事','试用期转正申请',48,90,'hr.core',
 '[{"type":"START","label":"开始"},{"type":"SUBMIT","label":"提交申请"},
   {"type":"APPROVE","label":"人事审批","assigneeType":"ROLE","roleIds":["role:hr","role:hrd"],"signMode":"OR"},
   {"type":"END","label":"结束"}]'::jsonb)
ON CONFLICT (code) DO NOTHING;
