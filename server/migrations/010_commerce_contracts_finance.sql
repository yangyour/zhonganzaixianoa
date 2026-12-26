CREATE TABLE IF NOT EXISTS com_sales_contracts (
    id text PRIMARY KEY,
    contract_no text NOT NULL UNIQUE,
    title text NOT NULL,
    project_id text NOT NULL,
    customer_id text NOT NULL,
    customer_name text NOT NULL,
    owner_id text NOT NULL,
    owner_name text NOT NULL,
    dept_id text NOT NULL,
    collaborators jsonb NOT NULL DEFAULT '[]',
    brand text NOT NULL DEFAULT '',
    contract_mode text NOT NULL CHECK (contract_mode IN ('自产','过单')),
    total_amount NUMERIC(18,2) NOT NULL CHECK (total_amount > 0),
    received_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (received_amount BETWEEN 0 AND total_amount),
    invoiced_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (invoiced_amount BETWEEN 0 AND total_amount),
    payment_term_days integer NOT NULL DEFAULT 0 CHECK (payment_term_days >= 0),
    due_date date,
    fulfillment_node text NOT NULL DEFAULT '待审批' CHECK (fulfillment_node IN ('待审批','待采购','待入库','待出库','待交付','待核销','已完成')),
    progress_pct integer NOT NULL DEFAULT 10 CHECK (progress_pct BETWEEN 0 AND 100),
    sealed boolean NOT NULL DEFAULT false,
    sealed_at timestamptz,
    sealed_by text,
    signer_name text,
    sealed_pdf_key text,
    delivered_at timestamptz,
    erp_synced boolean NOT NULL DEFAULT false,
    finance_synced boolean NOT NULL DEFAULT false,
    status text NOT NULL DEFAULT '待审批',
    last_reminder jsonb,
    attachments jsonb NOT NULL DEFAULT '[]',
    address_records jsonb NOT NULL DEFAULT '[]',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS com_sales_owner_idx ON com_sales_contracts(owner_id, due_date);

CREATE TABLE IF NOT EXISTS com_sales_contract_items (
    id text PRIMARY KEY,
    contract_id text NOT NULL REFERENCES com_sales_contracts,
    product_name text NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(18,2) NOT NULL CHECK (unit_price >= 0)
);
CREATE INDEX IF NOT EXISTS com_sales_item_idx ON com_sales_contract_items(contract_id);

CREATE TABLE IF NOT EXISTS com_purchase_orders (
    id text PRIMARY KEY,
    order_no text NOT NULL UNIQUE,
    contract_id text NOT NULL REFERENCES com_sales_contracts,
    title text NOT NULL,
    supplier_name text NOT NULL,
    brand text NOT NULL,
    total_amount NUMERIC(18,2) NOT NULL CHECK (total_amount > 0),
    paid_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (paid_amount BETWEEN 0 AND total_amount),
    status text NOT NULL DEFAULT '待入库',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(contract_id,id)
);
CREATE TABLE IF NOT EXISTS com_purchase_order_items (
    id text PRIMARY KEY,
    purchase_order_id text NOT NULL REFERENCES com_purchase_orders,
    product_name text NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(18,2) NOT NULL CHECK (unit_price >= 0)
);
CREATE INDEX IF NOT EXISTS com_po_item_idx ON com_purchase_order_items(purchase_order_id);

CREATE TABLE IF NOT EXISTS com_inbound_orders (
    id text PRIMARY KEY,
    contract_id text NOT NULL,
    purchase_order_id text NOT NULL,
    warehouse text NOT NULL,
    product_name text NOT NULL,
    sn_codes_json jsonb NOT NULL CHECK (jsonb_typeof(sn_codes_json)='array' AND jsonb_array_length(sn_codes_json)>0),
    warranty_months integer NOT NULL CHECK (warranty_months >= 0),
    operator_name text NOT NULL,
    remark text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY(contract_id,purchase_order_id) REFERENCES com_purchase_orders(contract_id,id)
);
CREATE INDEX IF NOT EXISTS com_inbound_idx ON com_inbound_orders(contract_id,purchase_order_id);

CREATE TABLE IF NOT EXISTS com_outbound_orders (
    id text PRIMARY KEY,
    contract_id text NOT NULL,
    purchase_order_id text NOT NULL,
    product_name text NOT NULL,
    sn_codes_json jsonb NOT NULL CHECK (jsonb_typeof(sn_codes_json)='array' AND jsonb_array_length(sn_codes_json)>0),
    warranty_months integer NOT NULL CHECK (warranty_months > 0),
    operator_name text NOT NULL,
    remark text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY(contract_id,purchase_order_id) REFERENCES com_purchase_orders(contract_id,id)
);
CREATE INDEX IF NOT EXISTS com_outbound_idx ON com_outbound_orders(contract_id,purchase_order_id);

CREATE TABLE IF NOT EXISTS com_contract_returns (
    id text PRIMARY KEY,
    contract_id text NOT NULL REFERENCES com_sales_contracts,
    kind text NOT NULL CHECK (kind IN ('销售退还','采购退款')),
    amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
    remark text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS fin_cash_flows (
    id text PRIMARY KEY,
    flow_no text NOT NULL UNIQUE,
    contract_id text NOT NULL REFERENCES com_sales_contracts,
    direction text NOT NULL CHECK (direction IN ('收款','付款')),
    account_name text NOT NULL,
    counterparty text NOT NULL,
    amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
    verified_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (verified_amount BETWEEN 0 AND amount),
    trade_date date NOT NULL,
    summary text NOT NULL DEFAULT '',
    operator_name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fin_flow_idx ON fin_cash_flows(contract_id,trade_date);

CREATE TABLE IF NOT EXISTS fin_receipt_verifications (
    id text PRIMARY KEY,
    contract_id text NOT NULL REFERENCES com_sales_contracts,
    flow_id text REFERENCES fin_cash_flows,
    amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
    operator_id text NOT NULL,
    remark text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fin_receipt_idx ON fin_receipt_verifications(contract_id);
CREATE TABLE IF NOT EXISTS fin_payment_verifications (
    id text PRIMARY KEY,
    purchase_order_id text NOT NULL REFERENCES com_purchase_orders,
    flow_id text REFERENCES fin_cash_flows,
    amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
    operator_id text NOT NULL,
    remark text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fin_payment_idx ON fin_payment_verifications(purchase_order_id);
CREATE TABLE IF NOT EXISTS fin_invoices (
    id text PRIMARY KEY,
    contract_id text NOT NULL REFERENCES com_sales_contracts,
    invoice_no text NOT NULL UNIQUE,
    invoice_type text NOT NULL,
    amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
    operator_id text NOT NULL,
    remark text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fin_invoice_idx ON fin_invoices(contract_id);

-- 账期按北京时间计算。重跑迁移保留既有合同日期、履约进度与财务余额。
INSERT INTO com_sales_contracts
(id,contract_no,title,project_id,customer_id,customer_name,owner_id,owner_name,dept_id,collaborators,
 brand,contract_mode,total_amount,received_amount,invoiced_amount,payment_term_days,due_date,
 fulfillment_node,progress_pct,delivered_at,status,created_at)
SELECT 'sc10-'||n,'ZA-XS-2026-10'||n,title,'pr10-'||n,'crm:'||customer_code,customer,
       CASE WHEN customer_code IN ('002082','002085','002086') THEN 'user:wanghy' ELSE 'user:fangm' END,
       CASE WHEN customer_code IN ('002082','002085','002086') THEN '王海洋' ELSE '方明' END,'dept:sales-1','["user:wusq","user:lijh"]'::jsonb,
       brand,mode,total,received,invoiced,term,(now() AT TIME ZONE 'Asia/Shanghai')::date + days,
       node,pct,CASE WHEN n>=6 THEN now()-interval '20 days' END,
       CASE WHEN n=1 THEN '待审批' WHEN n=7 THEN '已完成' ELSE '履约中' END,
       now()-make_interval(days=>coalesce(term-days,0))
FROM (VALUES
 (1,'云边界防火墙扩容','002082','深圳市思乐数据技术有限公司','华为','自产',186000,0,0,0,NULL,'待审批',10),
 (2,'园区零信任接入网关采购','002087','深圳市大疆创新科技有限公司','深信服','过单',96000,0,0,30,24,'待采购',30),
 (3,'生产网入侵防御系统升级','002086','比亚迪股份有限公司','天融信','自产',135800,0,0,45,32,'待入库',50),
 (4,'数据中心堡垒机采购','002089','深圳迈瑞生物医疗电子股份有限公司','安恒','过单',72800,0,0,30,7,'待出库',70),
 (5,'业务外网应用防火墙建设','002085','深圳市腾讯计算机系统有限公司','长亭','自产',218000,0,0,60,4,'待交付',90),
 (6,'营业网点安全审计平台','002090','中国平安保险（集团）股份有限公司','深信服','自产',328000,128000,328000,45,-8,'待核销',95),
 (7,'生产园区安全网关更新','002088','深圳市汇川技术股份有限公司','华三','过单',168000,168000,168000,60,-3,'已完成',100)
) AS s(n,title,customer_code,customer,brand,mode,total,received,invoiced,term,days,node,pct)
ON CONFLICT DO NOTHING;

INSERT INTO com_sales_contract_items(id,contract_id,product_name,quantity,unit_price)
SELECT 'line-'||id,id,title,1,total_amount FROM com_sales_contracts WHERE id ~ '^sc10-[1-7]$'
ON CONFLICT DO NOTHING;

INSERT INTO com_purchase_orders(id,order_no,contract_id,title,supplier_name,brand,total_amount,status,created_at)
SELECT 'po10-'||right(id,1),'ZA-CG-2026-10'||right(id,1),id,title,
       CASE WHEN contract_mode='自产' THEN '华南网安技术有限公司' ELSE '鹏城信息系统集成有限公司' END,
       brand,total_amount*0.72,CASE WHEN id='sc10-3' THEN '待入库' WHEN id='sc10-4' THEN '待出库' ELSE '已出库' END,
       created_at+interval '1 day'
FROM com_sales_contracts WHERE id ~ '^sc10-[3-7]$'
ON CONFLICT DO NOTHING;
INSERT INTO com_purchase_order_items(id,purchase_order_id,product_name,quantity,unit_price)
SELECT 'line-'||id,id,title,1,total_amount FROM com_purchase_orders WHERE id ~ '^po10-[3-7]$'
ON CONFLICT DO NOTHING;
INSERT INTO com_inbound_orders(id,contract_id,purchase_order_id,warehouse,product_name,sn_codes_json,warranty_months,operator_name,created_at)
SELECT 'in-'||id,contract_id,id,'深圳中心仓',title,jsonb_build_array('ZA26-SN-1090'||right(id,1)),36,'吴思琪',created_at+interval '2 days'
FROM com_purchase_orders WHERE id ~ '^po10-[4-7]$'
ON CONFLICT DO NOTHING;
INSERT INTO com_outbound_orders(id,contract_id,purchase_order_id,product_name,sn_codes_json,warranty_months,operator_name,created_at)
SELECT 'out-'||purchase_order_id,contract_id,purchase_order_id,product_name,sn_codes_json,warranty_months,operator_name,created_at+interval '1 day'
FROM com_inbound_orders WHERE id ~ '^in-po10-[5-7]$'
ON CONFLICT DO NOTHING;
INSERT INTO fin_cash_flows(id,flow_no,contract_id,direction,account_name,counterparty,amount,verified_amount,trade_date,operator_name)
SELECT 'flow-'||id,'CMB-2026100'||right(id,1),id,'收款','招商银行基本户',customer_name,received_amount,received_amount,due_date-5,'吴思琪'
FROM com_sales_contracts WHERE id IN ('sc10-6','sc10-7')
ON CONFLICT DO NOTHING;
INSERT INTO fin_receipt_verifications(id,contract_id,flow_id,amount,operator_id)
SELECT 'rv-'||contract_id,contract_id,id,amount,'user:wusq' FROM fin_cash_flows WHERE id IN ('flow-sc10-6','flow-sc10-7')
ON CONFLICT DO NOTHING;
INSERT INTO fin_invoices(id,contract_id,invoice_no,invoice_type,amount,operator_id)
SELECT 'inv-'||id,id,'2644030000000000100'||right(id,1),'增值税专用发票',invoiced_amount,'user:wusq'
FROM com_sales_contracts WHERE id IN ('sc10-6','sc10-7')
ON CONFLICT DO NOTHING;
