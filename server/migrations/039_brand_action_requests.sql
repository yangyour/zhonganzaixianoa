-- Keep the source IDs and result IDs, never the customer names or notes.
CREATE TABLE IF NOT EXISTS op_brand_action_requests (
    actor_id text NOT NULL,
    request_key text NOT NULL,
    action_type text NOT NULL,
    sources jsonb NOT NULL,
    created_ids jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(actor_id,request_key)
);
