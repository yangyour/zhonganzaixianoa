-- 借测审批绑定主单。明细、阶段与台账按单加锁更新，金额采用分位精度。
CREATE TABLE IF NOT EXISTS com_project_loans (
    id text PRIMARY KEY,
    tenant_id text NOT NULL DEFAULT current_oa_tenant_id(),
    owner_id text NOT NULL,
    collaborators jsonb NOT NULL DEFAULT '[]',
    approval_status text NOT NULL CHECK (approval_status IN ('草稿','审批中','已通过','已驳回')),
    workflow_id text NOT NULL DEFAULT '',
    deposit_required numeric(18,2) NOT NULL CHECK (deposit_required >= 0),
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS loan_by_owner ON com_project_loans(tenant_id, owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS del_test_workorders (
    id text PRIMARY KEY,
    tenant_id text NOT NULL DEFAULT current_oa_tenant_id(),
    owner_id text NOT NULL,
    collaborators jsonb NOT NULL DEFAULT '[]',
    loan_id text,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, loan_id) REFERENCES com_project_loans(tenant_id, id)
);
CREATE INDEX IF NOT EXISTS test_orders_by_loan ON del_test_workorders(tenant_id, loan_id, created_at DESC);

ALTER TABLE com_sales_contracts
    ADD COLUMN IF NOT EXISTS channel_id text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS channel_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS channel_category text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS overall_discount_pct numeric NOT NULL DEFAULT 100 CHECK (overall_discount_pct BETWEEN 0 AND 100),
    ADD COLUMN IF NOT EXISTS price_approval_no text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS is_abnormal boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS abnormal_type text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS abnormal_note text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS training_fee numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS funding_interest numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS service_start_date date,
    ADD COLUMN IF NOT EXISTS service_end_date date,
    ADD COLUMN IF NOT EXISTS commerce_handler_id text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS commerce_handler_name text NOT NULL DEFAULT '';
ALTER TABLE com_sales_contract_items
    ADD COLUMN IF NOT EXISTS product_line text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS service_mode text NOT NULL DEFAULT '';
ALTER TABLE com_contract_returns
    ADD COLUMN IF NOT EXISTS product_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS sn_codes jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS operator_name text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS com_contract_rejections (
    id text PRIMARY KEY,
    tenant_id text NOT NULL DEFAULT current_oa_tenant_id(),
    contract_id text NOT NULL REFERENCES com_sales_contracts(id),
    major_category text NOT NULL,
    detail_reason text NOT NULL,
    comment text NOT NULL,
    reviewer_id text NOT NULL,
    reviewer_name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rejection_by_contract ON com_contract_rejections(tenant_id, contract_id, created_at DESC);
DO $$
DECLARE tbl text;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['com_project_loans','del_test_workorders','com_contract_rejections'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
        EXECUTE format('DROP POLICY IF EXISTS oa_tenant ON %I',tbl);
        EXECUTE format('CREATE POLICY oa_tenant ON %I USING (tenant_id=current_oa_tenant_id()) WITH CHECK (tenant_id=current_oa_tenant_id())',tbl);
    END LOOP;
END $$;
