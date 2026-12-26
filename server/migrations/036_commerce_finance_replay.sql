-- The sales contract row lock serializes retries, including concurrent partial payments.
CREATE TABLE IF NOT EXISTS fin_booking_requests (
    contract_id text NOT NULL REFERENCES com_sales_contracts(id),
    operator_id text NOT NULL,
    kind text NOT NULL,
    request_key text NOT NULL,
    request_json jsonb NOT NULL,
    response_json jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (contract_id, operator_id, kind, request_key)
);
