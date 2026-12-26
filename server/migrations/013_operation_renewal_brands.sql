CREATE TABLE IF NOT EXISTS sys_upstream_vendors (
    vendor_code text PRIMARY KEY,
    display_name text NOT NULL UNIQUE,
    aliases_json jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(aliases_json) = 'array'),
    tier_target_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tier_target_amount >= 0),
    required_certs_count integer NOT NULL DEFAULT 0 CHECK (required_certs_count >= 0),
    sort_order integer NOT NULL
);

-- 未配置保级门槛时保持零值。重跑只同步品牌字典，保留业务已配置的门槛。
INSERT INTO sys_upstream_vendors(vendor_code, display_name, aliases_json, sort_order) VALUES
    ('sangfor', '深信服', '["sangfor","深信服科技"]', 1),
    ('huawei', '华为', '["huawei","华为技术"]', 2),
    ('tencentcloud', '腾讯云', '["tencentcloud","腾讯","Tencent Cloud"]', 3),
    ('aliyun', '阿里云', '["aliyun","阿里","Alibaba Cloud"]', 4),
    ('topsec', '天融信', '["topsec"]', 5),
    ('anheng', '安恒', '["anheng","DBAppSecurity","安恒信息"]', 6),
    ('chaitin', '长亭', '["chaitin","雷池","长亭科技"]', 7),
    ('qingteng', '青藤云', '["qingteng","青藤"]', 8),
    ('ipguard', 'IP-guard', '["ipguard","IPG","溢信","IP Guard"]', 9),
    ('h3c', '华三', '["h3c","新华三"]', 10),
    ('cisco', '思科', '["cisco"]', 11),
    ('hillstone', '山石网科', '["hillstone","山石"]', 12),
    ('kstar', '科士达', '["kstar"]', 13),
    ('secsmart', '闪捷', '["secsmart"]', 14),
    ('ankki', '昂楷', '["ankki"]', 15),
    ('jit', '吉大正元', '["jit"]', 16),
    ('paraview', '派拉', '["paraview"]', 17),
    ('dji', '大疆', '["dji"]', 18),
    ('hanteyun', '瀚特云', '["hanteyun"]', 19),
    ('wenting', '文亭', '["wenting"]', 20)
ON CONFLICT (vendor_code) DO UPDATE SET
    display_name = EXCLUDED.display_name, aliases_json = EXCLUDED.aliases_json, sort_order = EXCLUDED.sort_order;

CREATE TABLE IF NOT EXISTS op_renewal_projects (
    id text PRIMARY KEY,
    renewal_no text NOT NULL UNIQUE,
    asset_id text NOT NULL,
    target_year integer NOT NULL,
    customer_id text NOT NULL,
    customer_name text NOT NULL,
    orig_contract_no text NOT NULL DEFAULT '',
    vendor_brand text NOT NULL,
    sn_code text NOT NULL DEFAULT '',
    service_end date NOT NULL,
    win_status text NOT NULL DEFAULT '参与' CHECK (win_status IN ('必签','可控','参与')),
    stage text NOT NULL DEFAULT '待跟进' CHECK (btrim(stage) <> ''),
    progress smallint NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
    renewal_checks jsonb NOT NULL DEFAULT '[false,false]' CHECK (jsonb_typeof(renewal_checks) = 'array' AND jsonb_array_length(renewal_checks) = 2),
    extra text NOT NULL DEFAULT '',
    estimated_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (estimated_amount >= 0),
    owner_id text NOT NULL,
    owner_name text NOT NULL DEFAULT '',
    dept_id text NOT NULL,
    collaborators jsonb NOT NULL DEFAULT '[]',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (asset_id, target_year)
);
CREATE INDEX IF NOT EXISTS op_renewals_end_idx ON op_renewal_projects(service_end, win_status);
CREATE INDEX IF NOT EXISTS op_renewals_owner_idx ON op_renewal_projects(owner_id, service_end);

CREATE TABLE IF NOT EXISTS op_customer_operations (
    id text PRIMARY KEY,
    operation_no text NOT NULL UNIQUE,
    title text NOT NULL CHECK (btrim(title) <> ''),
    customer_id text NOT NULL REFERENCES crm_customers(id),
    customer_name text NOT NULL,
    vendor_brand text NOT NULL DEFAULT '',
    stage text NOT NULL DEFAULT '机会分析' CHECK (stage IN ('机会分析','机会验证','机会跟进','机会成交','机会关闭')),
    estimated_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (estimated_amount >= 0),
    owner_id text NOT NULL,
    owner_name text NOT NULL,
    dept_id text NOT NULL,
    collaborators jsonb NOT NULL DEFAULT '[]',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS op_customer_owner_idx ON op_customer_operations(owner_id, stage);
