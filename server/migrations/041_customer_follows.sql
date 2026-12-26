CREATE TABLE IF NOT EXISTS crm_customer_follows (
    user_id text NOT NULL REFERENCES sys_users(id) ON DELETE CASCADE,
    customer_id text NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, customer_id)
);

ALTER TABLE crm_customer_transfer_logs
    ADD COLUMN IF NOT EXISTS synced_project_count integer CHECK (synced_project_count >= 0);
