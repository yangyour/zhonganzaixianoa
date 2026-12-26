ALTER TABLE sal_price_approvals
    ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS business_type text NOT NULL DEFAULT '自产',
    ADD COLUMN IF NOT EXISTS service_type text NOT NULL DEFAULT '我司服务',
    ADD COLUMN IF NOT EXISTS apply_reason text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS sales_payment_cycle text NOT NULL DEFAULT '';

ALTER TABLE sal_project_closing_summaries
    ADD COLUMN IF NOT EXISTS actual_sign_amount_wan numeric(18,2),
    ADD COLUMN IF NOT EXISTS actual_sign_date date,
    ADD COLUMN IF NOT EXISTS status_desc text NOT NULL DEFAULT '';
