ALTER TABLE crm_customers
    ADD COLUMN IF NOT EXISTS short_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS industry2 text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS address text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS scale text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS is_listed text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS work_plan_summary text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS relationship_level text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS lifecycle_status text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS iron_triangle_admission_note text NOT NULL DEFAULT '';

ALTER TABLE crm_customer_contacts
    ADD COLUMN IF NOT EXISTS gender text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS dept text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT '';

ALTER TABLE crm_customer_claim_requests
    ADD COLUMN IF NOT EXISTS reason_type text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS relation_desc text NOT NULL DEFAULT '';
