CREATE TABLE IF NOT EXISTS crm_customer_assets (
    id text PRIMARY KEY,
    customer_id text NOT NULL,
    customer_name text NOT NULL,
    contract_no text NOT NULL DEFAULT '',
    vendor_brand text NOT NULL,
    product_model text NOT NULL,
    sn_code text NOT NULL DEFAULT '',
    gateway_id text NOT NULL DEFAULT '',
    quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
    service_start date NOT NULL,
    service_end date NOT NULL CHECK (service_end >= service_start),
    owner_id text NOT NULL,
    dept_id text NOT NULL,
    remark text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (sn_code <> '' OR gateway_id <> '')
);
-- 云订阅可以只有网关 ID，空 SN 不参与出库冲突判断。
CREATE UNIQUE INDEX IF NOT EXISTS ux_assets_sn ON crm_customer_assets (sn_code) WHERE sn_code <> '';
CREATE UNIQUE INDEX IF NOT EXISTS ux_assets_gateway ON crm_customer_assets (gateway_id) WHERE gateway_id <> '';
CREATE INDEX IF NOT EXISTS ix_assets_customer_end ON crm_customer_assets (customer_id, service_end);
CREATE INDEX IF NOT EXISTS ix_assets_start ON crm_customer_assets (service_start);
CREATE INDEX IF NOT EXISTS ix_assets_end ON crm_customer_assets (service_end);

CREATE TABLE IF NOT EXISTS chn_partners (
    id text PRIMARY KEY,
    code text NOT NULL UNIQUE,
    name text NOT NULL,
    level text NOT NULL CHECK (level IN ('金牌总代','核心银牌','认证伙伴')),
    region text NOT NULL,
    credit_limit numeric(18,2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
    contact_name text NOT NULL DEFAULT '',
    contact_phone text NOT NULL DEFAULT '',
    owner_id text NOT NULL,
    dept_id text NOT NULL,
    collaborators jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(collaborators) = 'array'),
    last_visit_at timestamptz,
    annual_output numeric(18,2) NOT NULL DEFAULT 0 CHECK (annual_output >= 0),
    brands_json jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(brands_json) = 'array'),
    status text NOT NULL DEFAULT '合作中',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS chn_follow_logs (
    id text PRIMARY KEY,
    partner_id text NOT NULL REFERENCES chn_partners(id),
    operator_id text NOT NULL,
    content text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_chn_follow_partner ON chn_follow_logs (partner_id, created_at);
CREATE TABLE IF NOT EXISTS chn_handover_logs (
    id text PRIMARY KEY,
    partner_id text NOT NULL REFERENCES chn_partners(id),
    from_owner_id text NOT NULL,
    to_owner_id text NOT NULL,
    operator_id text NOT NULL,
    reason text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_chn_handover_partner ON chn_handover_logs (partner_id, created_at);

CREATE TABLE IF NOT EXISTS bas_suppliers (
    id text PRIMARY KEY,
    code text NOT NULL UNIQUE,
    name text NOT NULL,
    tier text NOT NULL DEFAULT '',
    brand_lines jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(brand_lines) = 'array'),
    bank text NOT NULL DEFAULT '',
    account text NOT NULL DEFAULT '',
    payment_term text NOT NULL DEFAULT '',
    contact_name text NOT NULL DEFAULT '',
    contact_phone text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT '启用',
    owner_id text NOT NULL,
    dept_id text NOT NULL,
    collaborators jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(collaborators) = 'array'),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS bas_products (
    id text PRIMARY KEY,
    code text NOT NULL UNIQUE,
    name text NOT NULL,
    vendor_brand text NOT NULL,
    model text NOT NULL,
    category text NOT NULL,
    spec text NOT NULL DEFAULT '',
    unit text NOT NULL DEFAULT '台',
    list_price numeric(18,2) NOT NULL CHECK (list_price >= 0),
    is_strategic boolean NOT NULL DEFAULT false,
    warranty_months integer NOT NULL DEFAULT 12 CHECK (warranty_months >= 0),
    status text NOT NULL DEFAULT '在售',
    owner_id text NOT NULL,
    dept_id text NOT NULL,
    collaborators jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(collaborators) = 'array'),
    created_at timestamptz NOT NULL DEFAULT now()
);

WITH base AS (SELECT (now() AT TIME ZONE 'Asia/Shanghai')::date AS today)
INSERT INTO crm_customer_assets
    (id,customer_id,customer_name,contract_no,vendor_brand,product_model,sn_code,gateway_id,quantity,service_start,service_end,owner_id,dept_id)
SELECT a.*, 'dept:sales-1' FROM base CROSS JOIN LATERAL (VALUES
    ('ast-001','crm:002082','深圳市思乐数据技术有限公司','XS-2026-016','华为','CloudEngine S5735-L48T4X-A1','HW-S5735-26016','',4,today-200,today+895,'user:wanghy'),
    ('ast-002','crm:002082','深圳市思乐数据技术有限公司','XS-2026-016','深信服','AF-2000-FH2130B','SF-AF-26016','GW-SL-01',1,today-275,today+90,'user:wanghy'),
    ('ast-003','crm:002082','深圳市思乐数据技术有限公司','XS-2025-087','IP-guard','V4 终端防泄密','IPG-V4-25087','',100,today-381,today-16,'user:wanghy'),
    ('ast-004','crm:002085','深圳市腾讯计算机系统有限公司','XS-2026-052','天融信','NGFW4000-UF','TOP-NG-26052','GW-HQ-01',2,today-323,today+42,'user:fangm'),
    ('ast-005','crm:002085','深圳市腾讯计算机系统有限公司','XS-2026-053','阿里云','云防火墙企业版','','CFW-HQ-001',1,today-25,today+340,'user:fangm'),
    ('ast-006','crm:002091','中兴通讯股份有限公司','XS-2025-128','腾讯云','Web 应用防火墙','','WAF-BY-003',1,today-395,today-30,'user:wanghy'),
    ('ast-007','crm:002091','中兴通讯股份有限公司','XS-2026-182','长亭','雷池 SafeLine','CT-SL-26182','GW-BY-02',2,today-40,today+325,'user:wanghy'),
    ('ast-008','crm:002091','中兴通讯股份有限公司','XS-2026-182','华三','S5560X-30C-EI','H3C-5560-26182','',6,today-40,today+1055,'user:wanghy')
) AS a ON CONFLICT DO NOTHING;

INSERT INTO chn_partners
    (id,code,name,level,region,credit_limit,contact_name,contact_phone,owner_id,dept_id,last_visit_at,annual_output,brands_json,status)
VALUES
    ('chn-001','QD-001','深圳南岭数通有限公司','金牌总代','华南大区',3000000,'林经理','13800001001','user:wanghy','dept:sales-1',now()-interval '3 days',12560000,'["华为","华三"]','合作中'),
    ('chn-002','QD-002','杭州云堤信息技术有限公司','核心银牌','华东大区',1500000,'许经理','13800001002','user:fangm','dept:sales-1',now()-interval '18 days',5320000,'["深信服","阿里云","长亭"]','预警跟进'),
    ('chn-003','QD-003','北京北辰信安科技有限公司','认证伙伴','华北大区',500000,'张经理','13800001003','user:wanghy','dept:sales-1',now()-interval '35 days',860000,'["天融信","IP-guard"]','预警跟进'),
    ('chn-004','QD-004','成都蜀云互联有限公司','认证伙伴','西南大区',400000,'江经理','13800001004','user:fangm','dept:sales-1',now()-interval '9 days',680000,'["腾讯云"]','合作中')
ON CONFLICT DO NOTHING;

INSERT INTO bas_suppliers (id,code,name,tier,brand_lines,payment_term,owner_id,dept_id) VALUES
    ('sup-001','GYS-001','深圳市南湾网络设备有限公司','核心总代','["华为","华三"]','月结 30 天','user:wusq','dept:finance'),
    ('sup-002','GYS-002','广州安联数字科技有限公司','区域分销','["深信服","天融信","IP-guard","长亭"]','月结 60 天','user:wusq','dept:finance'),
    ('sup-003','GYS-003','杭州云舟信息服务有限公司','云服务商','["阿里云","腾讯云"]','款到开通','user:wusq','dept:finance')
ON CONFLICT DO NOTHING;

INSERT INTO bas_products (id,code,name,vendor_brand,model,category,unit,list_price,is_strategic,warranty_months,owner_id,dept_id) VALUES
    ('prd-001','HW-5735','园区接入交换机','华为','CloudEngine S5735-L48T4X-A1','数通','台',6800,true,36,'user:wusq','dept:finance'),
    ('prd-002','SF-2000','下一代防火墙','深信服','AF-2000-FH2130B','边界安全','台',52800,true,12,'user:wusq','dept:finance'),
    ('prd-003','IPG-V4','终端防泄密授权','IP-guard','V4','终端安全','点',385.50,true,12,'user:wusq','dept:finance'),
    ('prd-004','TOP-UF','下一代防火墙','天融信','NGFW4000-UF','边界安全','台',48000,false,36,'user:wusq','dept:finance'),
    ('prd-005','ALI-CFW','云防火墙','阿里云','企业版','云安全','年',36000,false,12,'user:wusq','dept:finance'),
    ('prd-006','TX-WAF','Web 应用防火墙','腾讯云','企业版','云安全','年',28600,false,12,'user:wusq','dept:finance'),
    ('prd-007','CT-SL','雷池','长亭','SafeLine','应用安全','台',62000,true,12,'user:wusq','dept:finance')
ON CONFLICT DO NOTHING;
