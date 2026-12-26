-- Preserve the device details used when an opportunity was created.
CREATE TABLE IF NOT EXISTS op_renewal_items (
    renewal_id text NOT NULL REFERENCES op_renewal_projects(id) ON DELETE CASCADE,
    asset_id text NOT NULL,
    product_model text NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    service_start date NOT NULL,
    service_end date NOT NULL,
    sn_code text NOT NULL DEFAULT '',
    gateway_id text NOT NULL DEFAULT '',
    PRIMARY KEY (renewal_id, asset_id)
);

INSERT INTO op_renewal_items(renewal_id,asset_id,product_model,quantity,service_start,service_end,sn_code,gateway_id)
SELECT r.id,a.id,a.product_model,a.quantity,a.service_start,a.service_end,a.sn_code,a.gateway_id
FROM op_renewal_projects r JOIN crm_customer_assets a ON a.id=r.asset_id AND a.customer_id=r.customer_id
ON CONFLICT DO NOTHING;
