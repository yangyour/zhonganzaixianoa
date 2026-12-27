ALTER TABLE syn_daily_reports
    ADD COLUMN IF NOT EXISTS customer_id varchar(64) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS expense_claimed_id varchar(64) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS customer_follow_json jsonb;

CREATE INDEX IF NOT EXISTS ix_daily_customer_visits
    ON syn_daily_reports(customer_id,report_date) WHERE customer_follow_json IS NOT NULL;

ALTER TABLE syn_work_plans
    ADD COLUMN IF NOT EXISTS collaborator_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS source_plan_id varchar(64) NOT NULL DEFAULT '';

ALTER TABLE crm_customers
    ADD COLUMN IF NOT EXISTS tax_no varchar(64) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS bank_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS bank_account varchar(64) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS billing_phone varchar(64) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS billing_address text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS invoice_email text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS health_score int NOT NULL DEFAULT 85,
    ADD COLUMN IF NOT EXISTS is_public_sea boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS last_visit_at timestamptz,
    ADD COLUMN IF NOT EXISTS visit_count int NOT NULL DEFAULT 0;

ALTER TABLE crm_customer_transfer_logs
    ADD COLUMN IF NOT EXISTS synced_contract_count int NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS synced_renewal_count int NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS synced_task_count int NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS synced_channel_count int NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS synced_wecom_count int NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS sys_user_saved_views (
    id varchar(64) PRIMARY KEY,
    user_id text NOT NULL REFERENCES sys_users(id) ON DELETE CASCADE,
    page_code varchar(128) NOT NULL,
    view_name varchar(128) NOT NULL,
    filters_json jsonb NOT NULL CHECK (jsonb_typeof(filters_json)='object'),
    is_default boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(user_id,page_code,view_name)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_saved_views_default
    ON sys_user_saved_views(user_id,page_code) WHERE is_default;

CREATE TABLE IF NOT EXISTS crm_public_sea_policies (
    tier text PRIMARY KEY,
    enabled boolean NOT NULL DEFAULT false,
    max_unfollowed_days int NOT NULL DEFAULT 90 CHECK (max_unfollowed_days>0),
    warn_before_days int NOT NULL DEFAULT 7 CHECK (warn_before_days>=0 AND warn_before_days<max_unfollowed_days),
    cooldown_days int NOT NULL DEFAULT 30 CHECK (cooldown_days>=0)
);
INSERT INTO crm_public_sea_policies(tier,enabled)
VALUES ('明星客户',false),('金牛客户',false),('潜力客户',true),('常规客户',true)
ON CONFLICT (tier) DO NOTHING;
