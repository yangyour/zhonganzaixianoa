CREATE TABLE IF NOT EXISTS crm_customers (
    id text PRIMARY KEY,
    code text NOT NULL UNIQUE,
    name text NOT NULL,
    normalized_name text NOT NULL UNIQUE CHECK (normalized_name <> ''),
    credit_code text UNIQUE CHECK (credit_code IS NULL OR credit_code <> ''),
    industry text NOT NULL DEFAULT '',
    tier text NOT NULL DEFAULT '常规客户' CHECK (tier IN ('明星客户','金牛客户','潜力客户','常规客户')),
    owner_id text NOT NULL DEFAULT '',
    owner_name text NOT NULL DEFAULT '',
    dept_id text NOT NULL DEFAULT '',
    dept_name text NOT NULL DEFAULT '',
    pre_sales_owner_id text NOT NULL DEFAULT '',
    delivery_owner_id text NOT NULL DEFAULT '',
    collaborators jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(collaborators) = 'array'),
    is_iron_triangle boolean NOT NULL DEFAULT false,
    annual_target numeric(18,2) NOT NULL DEFAULT 0 CHECK (annual_target >= 0),
    output_y1 numeric(18,2) NOT NULL DEFAULT 0,
    output_y2 numeric(18,2) NOT NULL DEFAULT 0,
    output_y3 numeric(18,2) NOT NULL DEFAULT 0,
    follow_status text NOT NULL DEFAULT '待跟进',
    last_follow_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_customer_owner ON crm_customers (owner_id, tier);
CREATE INDEX IF NOT EXISTS idx_crm_customer_dept ON crm_customers (dept_id, last_follow_at);
CREATE INDEX IF NOT EXISTS idx_crm_customer_presales ON crm_customers (pre_sales_owner_id);
CREATE INDEX IF NOT EXISTS idx_crm_customer_delivery ON crm_customers (delivery_owner_id);

CREATE TABLE IF NOT EXISTS crm_customer_contacts (
    id text PRIMARY KEY,
    customer_id text NOT NULL REFERENCES crm_customers(id),
    parent_id text,
    name text NOT NULL,
    title text NOT NULL DEFAULT '',
    phone text NOT NULL DEFAULT '',
    decision_role text NOT NULL DEFAULT '',
    stance text NOT NULL DEFAULT '',
    is_primary boolean NOT NULL DEFAULT false,
    UNIQUE (customer_id, id),
    FOREIGN KEY (customer_id, parent_id) REFERENCES crm_customer_contacts(customer_id, id),
    CHECK (parent_id <> id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_primary_contact ON crm_customer_contacts (customer_id) WHERE is_primary;

CREATE TABLE IF NOT EXISTS crm_customer_claim_requests (
    id text PRIMARY KEY,
    request_type text NOT NULL CHECK (request_type IN ('claim','transfer')),
    customer_id text NOT NULL REFERENCES crm_customers(id),
    applicant_id text NOT NULL,
    current_owner_id text NOT NULL,
    reason text NOT NULL,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','superseded')),
    reviewer_id text,
    review_comment text,
    created_at timestamptz NOT NULL DEFAULT now(),
    reviewed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_pending_claim ON crm_customer_claim_requests (customer_id, applicant_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS crm_customer_transfer_logs (
    id bigserial PRIMARY KEY,
    customer_id text NOT NULL REFERENCES crm_customers(id),
    from_owner_id text NOT NULL,
    to_owner_id text NOT NULL,
    operator_id text NOT NULL,
    reason text NOT NULL,
    request_id text UNIQUE REFERENCES crm_customer_claim_requests(id),
    batch_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (operator_id, batch_id, customer_id)
);
CREATE INDEX IF NOT EXISTS idx_crm_transfer_history ON crm_customer_transfer_logs (customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS crm_qixin_cache (
    keyword text PRIMARY KEY,
    payload jsonb NOT NULL,
    expires_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 企业名称用于查重演示，归属、经营金额（元）、联系人和测试号码均为样例。
-- y1 为本年度，y2、y3 依次为前两年。未知信用代码留空，不编造工商登记号。
INSERT INTO crm_customers
    (id, code, name, normalized_name, industry, tier, owner_id, owner_name, dept_id, dept_name,
     annual_target, output_y1, output_y2, output_y3, follow_status, last_follow_at,
     pre_sales_owner_id, delivery_owner_id, is_iron_triangle)
SELECT 'crm:' || n, 'KH-2026-' || n, company, translate(company, '（）', ''), industry, tier,
       CASE WHEN wang THEN 'user:wanghy' ELSE 'user:fangm' END,
       CASE WHEN wang THEN '王海洋' ELSE '方明' END, 'dept:sales-1', '销售一部（政企与制造）',
       target, y1, y2, y3, state, now() - days * interval '1 day',
       CASE WHEN ka THEN 'user:lijh' ELSE '' END,
       CASE WHEN ka THEN 'user:chenzy' ELSE '' END, ka
FROM (VALUES
    ('002082','深圳市思乐数据技术有限公司','信息技术','明星客户',true,3000000,2680000,2100000,1850000,'高活跃',1,true),
    ('002083','华润微电子有限公司','半导体','金牛客户',false,2500000,2620000,2350000,2160000,'正常',8,false),
    ('002084','招商局科技集团有限公司','科技服务','潜力客户',false,1200000,650000,320000,180000,'正常',12,false),
    ('002085','深圳市腾讯计算机系统有限公司','互联网','明星客户',false,4500000,3700000,2980000,2210000,'高活跃',2,true),
    ('002086','比亚迪股份有限公司','汽车制造','金牛客户',true,3500000,3250000,3060000,2850000,'正常',5,false),
    ('002087','深圳市大疆创新科技有限公司','智能制造','潜力客户',true,900000,420000,220000,0,'正常',18,false),
    ('002088','深圳市汇川技术股份有限公司','工业自动化','常规客户',false,600000,180000,120000,90000,'低活跃',49,false),
    ('002089','深圳迈瑞生物医疗电子股份有限公司','医疗器械','常规客户',true,0,0,0,0,'待跟进',NULL,false),
    ('002090','中国平安保险（集团）股份有限公司','金融','金牛客户',false,2100000,1980000,1680000,1460000,'正常',6,false),
    ('002091','中兴通讯股份有限公司','通信设备','潜力客户',true,1500000,820000,450000,160000,'正常',26,false)
) AS seed(n,company,industry,tier,wang,target,y1,y2,y3,state,days,ka)
ON CONFLICT DO NOTHING;

INSERT INTO crm_customer_contacts (id, customer_id, parent_id, name, title, phone, decision_role, stance, is_primary)
SELECT c.id || ':director', c.id, NULL, '林总', '信息总监', '1300000' || right(c.id,4), '最终决策', '中立者', false
FROM crm_customers c WHERE c.id BETWEEN 'crm:002082' AND 'crm:002091' AND c.code = 'KH-2026-' || right(c.id,6)
ON CONFLICT DO NOTHING;
INSERT INTO crm_customer_contacts (id, customer_id, parent_id, name, title, phone, decision_role, stance, is_primary)
SELECT customer_id || ':tech', customer_id, id, '周工', '技术经理', '1310000' || right(customer_id,4), '选型决策', '支持者', true
FROM crm_customer_contacts WHERE id = customer_id || ':director' AND customer_id BETWEEN 'crm:002082' AND 'crm:002091'
ON CONFLICT DO NOTHING;

INSERT INTO crm_qixin_cache (keyword, payload, expires_at)
SELECT k, jsonb_build_object('name', c.name, 'industry', c.industry), now() + interval '7 days'
FROM crm_customers c CROSS JOIN LATERAL unnest(ARRAY[c.name, CASE c.id
    WHEN 'crm:002082' THEN '思乐数据' WHEN 'crm:002083' THEN '华润微电子' WHEN 'crm:002084' THEN '招商局科技' END]) AS keys(k)
WHERE c.id BETWEEN 'crm:002082' AND 'crm:002091' AND k IS NOT NULL
ON CONFLICT DO NOTHING;
