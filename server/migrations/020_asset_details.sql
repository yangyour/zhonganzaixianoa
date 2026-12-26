ALTER TABLE crm_customer_assets
    ADD COLUMN IF NOT EXISTS product_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS contract_name text NOT NULL DEFAULT '';
