-- 049 把批文文件挂在采购付款行。独立保存有效期，不复制文件或对象键。
CREATE TABLE IF NOT EXISTS sal_price_vouchers (
    payment_id bigint PRIMARY KEY REFERENCES sal_price_purchase_payments(id) ON DELETE CASCADE
);
ALTER TABLE sal_price_vouchers ADD COLUMN IF NOT EXISTS valid_until date;

ALTER TABLE syn_expense_accounts
    ADD COLUMN IF NOT EXISTS project_id varchar(64) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS customer_id varchar(64) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS source_report_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE INDEX IF NOT EXISTS syn_expense_project_status ON syn_expense_accounts(project_id,status);

CREATE TABLE IF NOT EXISTS sal_quote_versions (
    id text PRIMARY KEY,
    project_id text NOT NULL REFERENCES sal_projects(id),
    version_no integer NOT NULL CHECK (version_no > 0),
    version_label text NOT NULL,
    total_sales_amount numeric(18,2) NOT NULL CHECK (total_sales_amount >= 0),
    total_cost_amount numeric(18,2) NOT NULL CHECK (total_cost_amount >= 0),
    gross_margin_pct numeric(10,2) NOT NULL,
    items_json jsonb NOT NULL CHECK (jsonb_typeof(items_json) = 'array'),
    created_by text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (project_id,version_no)
);

CREATE TABLE IF NOT EXISTS sal_project_biddings (
    project_id text PRIMARY KEY REFERENCES sal_projects(id),
    tender_no text NOT NULL DEFAULT '',
    agency_name text NOT NULL DEFAULT '',
    signup_deadline timestamptz,
    bid_open_at timestamptz,
    auth_letters_json jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(auth_letters_json) = 'array'),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fin_bid_deposits (
    id text PRIMARY KEY,
    project_id text NOT NULL REFERENCES sal_projects(id),
    deposit_type text NOT NULL,
    payee_agency text NOT NULL,
    amount numeric(18,2) NOT NULL CHECK (amount > 0),
    paid_date date NOT NULL,
    expected_refund_date date NOT NULL CHECK (expected_refund_date >= paid_date),
    refunded_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK (refunded_amount BETWEEN 0 AND amount),
    status text NOT NULL DEFAULT '已缴纳',
    remark text NOT NULL DEFAULT '',
    created_by text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fin_bid_project_date ON fin_bid_deposits(project_id,created_at DESC);

CREATE TABLE IF NOT EXISTS sal_project_weekly_snapshots (
    snapshot_week varchar(8) NOT NULL,
    project_id text NOT NULL,
    stage text NOT NULL,
    win_status text NOT NULL,
    expected_amount numeric(18,2) NOT NULL,
    expected_sign_date date,
    owner_id text NOT NULL,
    captured_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (snapshot_week,project_id)
);
