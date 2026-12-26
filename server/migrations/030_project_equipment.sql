-- Project equipment is sales-facing. Procurement costs stay in the pricing tables.
ALTER TABLE sal_project_products
    ADD COLUMN IF NOT EXISTS line_no integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS product_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS invoice_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS spec text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS list_price numeric(18,2) NOT NULL DEFAULT 0 CHECK (list_price >= 0),
    ADD COLUMN IF NOT EXISTS tax_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_rate BETWEEN 0 AND 100),
    ADD COLUMN IF NOT EXISTS service_years integer NOT NULL DEFAULT 0 CHECK (service_years >= 0);

-- Only an explicit equipment replacement invalidates earlier quotations.
ALTER TABLE sal_projects ADD COLUMN IF NOT EXISTS equipment_changed_at timestamptz;
