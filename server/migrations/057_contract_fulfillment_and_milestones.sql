ALTER TABLE com_sales_contracts
 ADD COLUMN IF NOT EXISTS fulfillment_mode varchar(24) NOT NULL DEFAULT 'warehouse'
   CHECK (fulfillment_mode IN ('warehouse','direct_ship','software_license','pure_service')),
 ADD COLUMN IF NOT EXISTS contract_template_mode varchar(24) NOT NULL DEFAULT 'standard'
   CHECK (contract_template_mode IN ('standard','party_a_custom')),
 ADD COLUMN IF NOT EXISTS clause_preset varchar(24) NOT NULL DEFAULT 'hardware',
 ADD COLUMN IF NOT EXISTS draft_file_key varchar(255),
 ADD COLUMN IF NOT EXISTS countersigned_pdf_key varchar(255),
 ADD COLUMN IF NOT EXISTS legal_checklist_json jsonb,
 ADD COLUMN IF NOT EXISTS collection_owner_id varchar(64);
CREATE INDEX IF NOT EXISTS com_collection_owner_idx ON com_sales_contracts(collection_owner_id)
 WHERE collection_owner_id IS NOT NULL;

ALTER TABLE com_sales_contract_items
 ADD COLUMN IF NOT EXISTS brand text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS product_id text,
 ADD COLUMN IF NOT EXISTS model text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS spec text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS cost_price numeric(18,2) NOT NULL DEFAULT 0 CHECK (cost_price>=0),
 ADD COLUMN IF NOT EXISTS tax_rate numeric(8,4) NOT NULL DEFAULT 0 CHECK (tax_rate BETWEEN 0 AND 100),
 ADD COLUMN IF NOT EXISTS is_strategic boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS warranty_months integer NOT NULL DEFAULT 0 CHECK (warranty_months>=0),
 ADD COLUMN IF NOT EXISTS purchased_qty integer NOT NULL DEFAULT 0 CHECK (purchased_qty BETWEEN 0 AND quantity),
 ADD COLUMN IF NOT EXISTS delivered_qty integer NOT NULL DEFAULT 0 CHECK (delivered_qty BETWEEN 0 AND quantity);

ALTER TABLE IF EXISTS crm_customers
 ADD COLUMN IF NOT EXISTS tax_no varchar(64) NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS bank_name text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS bank_account varchar(64) NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS billing_phone varchar(64) NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS billing_address text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS invoice_email text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS health_score integer NOT NULL DEFAULT 85;

CREATE TABLE IF NOT EXISTS com_contract_payment_milestones (
 id text PRIMARY KEY, contract_id text NOT NULL REFERENCES com_sales_contracts(id),
 seq_no integer NOT NULL CHECK (seq_no>0), stage_name text NOT NULL,
 ratio_pct numeric(8,4) NOT NULL CHECK (ratio_pct>0 AND ratio_pct<=100),
 planned_amount numeric(18,2) NOT NULL CHECK (planned_amount>0),
 trigger_event text NOT NULL CHECK (trigger_event IN ('on_sign','on_full_outbound','on_pmp_initial','on_pmp_final','on_warranty_end')),
 grace_days integer NOT NULL CHECK (grace_days>=0),
 triggered_at timestamptz, due_date date,
 verified_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK (verified_amount BETWEEN 0 AND planned_amount),
 status text NOT NULL DEFAULT 'pending_trigger' CHECK (status IN ('pending_trigger','triggered_due','overdue','settled')),
 updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(contract_id,seq_no)
);

CREATE TABLE IF NOT EXISTS fin_bank_receipt_pool (
 id text PRIMARY KEY, bank_flow_no text NOT NULL UNIQUE, payer_name text NOT NULL,
 bank_account_name text NOT NULL, total_amount numeric(18,2) NOT NULL CHECK (total_amount>0),
 allocated_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK (allocated_amount BETWEEN 0 AND total_amount),
 trade_date date NOT NULL, summary text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','partial','allocated')),
 imported_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE fin_receipt_verifications ADD COLUMN IF NOT EXISTS bank_pool_id text REFERENCES fin_bank_receipt_pool(id);
CREATE INDEX IF NOT EXISTS fin_pool_verifications_idx ON fin_receipt_verifications(bank_pool_id) WHERE bank_pool_id IS NOT NULL;

-- 拆单保存真实的来源行。撤回、驳回后可按有效订单重新核算数量。
ALTER TABLE com_purchase_orders ADD COLUMN IF NOT EXISTS supplier_id text;
ALTER TABLE com_purchase_order_items ADD COLUMN IF NOT EXISTS sales_item_id text REFERENCES com_sales_contract_items(id);
CREATE INDEX IF NOT EXISTS com_po_sales_item_idx ON com_purchase_order_items(sales_item_id);

-- 007 的两张主表仍是资产与供应商唯一数据源。简单视图允许直接写入。
ALTER TABLE IF EXISTS crm_customer_assets
 ADD COLUMN IF NOT EXISTS license_key text,
 ADD COLUMN IF NOT EXISTS dongle_no text,
 ADD COLUMN IF NOT EXISTS seat_count integer CHECK (seat_count>0);
DO $$
BEGIN
 IF to_regclass('bas_suppliers') IS NOT NULL AND to_regclass('ast_suppliers') IS NULL THEN
   CREATE VIEW ast_suppliers AS SELECT id,name,status FROM bas_suppliers;
 END IF;
 IF to_regclass('crm_customer_assets') IS NOT NULL AND to_regclass('ast_customer_assets') IS NULL THEN
   CREATE VIEW ast_customer_assets AS SELECT * FROM crm_customer_assets;
 END IF;
END $$;

-- 请求摘要避免再次存储授权码。水单按整笔重放，不能只重放其中某个合同。
CREATE TABLE IF NOT EXISTS com_fulfillment_requests (
 resource_id text NOT NULL, operator_id text NOT NULL, kind text NOT NULL, request_key text NOT NULL,
 request_hash text NOT NULL, result_json jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(resource_id,operator_id,kind,request_key)
);
