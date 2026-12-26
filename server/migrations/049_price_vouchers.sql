-- 批文使用已有付款行的 object_key。历史批复编号不代表已上传文件。
ALTER TABLE sal_price_purchase_payments
    ADD COLUMN IF NOT EXISTS voucher_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS voucher_type text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS voucher_size bigint NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS voucher_uploaded_by text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS voucher_uploaded_at timestamptz;
