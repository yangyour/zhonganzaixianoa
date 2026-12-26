-- Preserve the original sales and purchase ledgers. Purchase invoices reference both their order and its parent contract.
ALTER TABLE com_sales_contracts
    ADD COLUMN IF NOT EXISTS seal_template text NOT NULL DEFAULT 'sales',
    ADD COLUMN IF NOT EXISTS perforation_seal boolean NOT NULL DEFAULT true;
ALTER TABLE com_purchase_orders
    ADD COLUMN IF NOT EXISTS invoiced_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK (invoiced_amount BETWEEN 0 AND total_amount),
    ADD COLUMN IF NOT EXISTS erp_synced boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS remark text NOT NULL DEFAULT '';
ALTER TABLE fin_invoices
    ADD COLUMN IF NOT EXISTS purchase_order_id text REFERENCES com_purchase_orders(id),
    ADD COLUMN IF NOT EXISTS tax_rate numeric(6,3) NOT NULL DEFAULT 13 CHECK (tax_rate BETWEEN 0 AND 100);
ALTER TABLE com_contract_returns
    ADD COLUMN IF NOT EXISTS purchase_order_id text REFERENCES com_purchase_orders(id),
    ADD COLUMN IF NOT EXISTS operator_id text NOT NULL DEFAULT '';
ALTER TABLE com_outbound_orders
    ADD COLUMN IF NOT EXISTS logistics_no text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS recipient text NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS com_return_contract_idx ON com_contract_returns(contract_id, purchase_order_id);
