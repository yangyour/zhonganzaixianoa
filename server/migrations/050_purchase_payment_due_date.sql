-- 仅记录采购方约定的付款日。历史单据保持空值，不套用销售合同回款日。
ALTER TABLE com_purchase_orders ADD COLUMN IF NOT EXISTS due_date date;
