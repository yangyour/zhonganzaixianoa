-- 采购付款及进项发票回执独立于销售合同收款。
ALTER TABLE com_purchase_orders
    ADD COLUMN IF NOT EXISTS finance_synced boolean NOT NULL DEFAULT false;
