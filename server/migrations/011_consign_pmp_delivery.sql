CREATE TABLE IF NOT EXISTS del_pmp_orders (
    id text PRIMARY KEY,
    order_no text NOT NULL UNIQUE,
    order_type text NOT NULL CHECK (order_type IN ('DELIVERY','POC_TEST')),
    project_id text NOT NULL DEFAULT '',
    contract_id text NOT NULL DEFAULT '',
    customer_id text NOT NULL,
    customer_name text NOT NULL,
    contract_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK (contract_amount >= 0),
    is_iron_triangle boolean NOT NULL DEFAULT false,
    grade_level text NOT NULL CHECK (grade_level IN ('SS','S','A','标准')),
    pmp_stage text NOT NULL DEFAULT '启动' CHECK (pmp_stage IN ('启动','执行','收尾','复核','推送','评价','完成')),
    service_provider_type text NOT NULL CHECK (service_provider_type IN ('原厂服务','我司服务','第三方服务')),
    tech_lead_id text NOT NULL DEFAULT '',
    tech_lead_name text NOT NULL DEFAULT '',
    owner_id text NOT NULL,
    dept_id text NOT NULL,
    collaborators jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(collaborators) = 'array'),
    checklist_json jsonb NOT NULL CHECK (jsonb_typeof(checklist_json) = 'object'),
    kcp_gates_json jsonb NOT NULL DEFAULT '{"kcp1":false,"kcp2":false,"kcp3":false,"kcp4":false}'
        CHECK (jsonb_typeof(kcp_gates_json) = 'object'),
    handover_summary_json jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(handover_summary_json) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_del_orders_type_date ON del_pmp_orders (order_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_del_orders_owner ON del_pmp_orders (owner_id);
CREATE INDEX IF NOT EXISTS idx_del_orders_tech ON del_pmp_orders (tech_lead_id);

-- 一次群发对应一个 batch_id，每位收件人保留一条投递记录。入队不代表送达。
CREATE TABLE IF NOT EXISTS del_pmp_stakeholders (
    id text PRIMARY KEY,
    order_id text NOT NULL REFERENCES del_pmp_orders(id),
    batch_id text NOT NULL,
    name text NOT NULL,
    email text NOT NULL,
    sent_by text NOT NULL,
    status text NOT NULL CHECK (status IN ('pending','queued','failed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (batch_id, email)
);
CREATE INDEX IF NOT EXISTS idx_del_stakeholders_order ON del_pmp_stakeholders (order_id);

CREATE TABLE IF NOT EXISTS del_pmp_risk_logs (
    id text PRIMARY KEY,
    order_id text NOT NULL REFERENCES del_pmp_orders(id),
    risk_level text NOT NULL CHECK (risk_level IN ('高风险','阻塞风险','中风险')),
    description text NOT NULL CHECK (btrim(description) <> ''),
    mitigation_plan text NOT NULL DEFAULT '',
    resolved boolean NOT NULL DEFAULT false,
    reported_by text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_del_risks_order ON del_pmp_risk_logs (order_id, resolved);

CREATE TABLE IF NOT EXISTS del_customer_reviews (
    id text PRIMARY KEY,
    order_id text NOT NULL UNIQUE REFERENCES del_pmp_orders(id),
    timeliness smallint NOT NULL CHECK (timeliness BETWEEN 1 AND 5),
    recommendation smallint NOT NULL CHECK (recommendation BETWEEN 1 AND 5),
    problem_solving smallint NOT NULL CHECK (problem_solving BETWEEN 1 AND 5),
    expertise smallint NOT NULL CHECK (expertise BETWEEN 1 AND 5),
    attitude smallint NOT NULL CHECK (attitude BETWEEN 1 AND 5),
    avg_score numeric(4,2) NOT NULL CHECK (avg_score = (timeliness + recommendation + problem_solving + expertise + attitude) / 5.0),
    comment text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO del_pmp_orders
    (id, order_no, order_type, project_id, contract_id, customer_id, customer_name, contract_amount,
     is_iron_triangle, grade_level, pmp_stage, service_provider_type, tech_lead_id, tech_lead_name,
     owner_id, dept_id, collaborators, checklist_json, kcp_gates_json, handover_summary_json)
VALUES
    ('del:202612-0136','XMJF-202612-0136','DELIVERY','project:sile-sdp','HT-202612-0086',
     'crm:002082','深圳市思乐数据技术有限公司',1280000,true,'S','执行','我司服务','u10','赵建国',
     'user:wanghy','dept:sales-1','["user:lijh"]',
     '{"kickoffMeeting":true,"stakeholderNotified":true,"topoUploaded":true,"hldReviewed":true,
       "hardwareArrived":true,"envReady":true,"rackMounted":false,"configBaseline":false,
       "cutoverVerified":false,"clientTrained":false,"outcomeSelfCheck":false,"completionReport":false,
       "supportHandover":false,"acceptanceSigned":false}',
     '{"kcp1":true,"kcp2":false,"kcp3":false,"kcp4":false}',
     '{"clientGoal":"研发终端按身份接入内网","solutionBoundary":"双机部署零信任网关，分批割接研发终端","salesOwner":"王海洋","deliveryOwner":"赵建国"}'),
    ('poc:202612-0042','XMCS-202612-0042','POC_TEST','project:crmicro-poc','',
     'crm:002083','华润微电子有限公司',0,false,'标准','启动','原厂服务','user:lijh','李嘉豪',
     'user:fangm','dept:sales-1','[]',
     '{"kickoffMeeting":true,"stakeholderNotified":false,"topoUploaded":false,"hardwareArrived":false,
       "envReady":false,"configBaseline":false,"cutoverVerified":false,"outcomeSelfCheck":false,
       "completionReport":false,"acceptanceSigned":false}',
     '{"kcp1":false,"kcp2":false,"kcp3":false,"kcp4":false}',
     '{"clientGoal":"验证产线异常流量识别率","solutionBoundary":"仅镜像采集测试网段，不串联生产链路","preSalesOwner":"李嘉豪"}')
ON CONFLICT DO NOTHING;
