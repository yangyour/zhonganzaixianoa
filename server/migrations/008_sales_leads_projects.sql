CREATE TABLE IF NOT EXISTS sal_projects (
    id text PRIMARY KEY,
    project_no text NOT NULL UNIQUE,
    name text NOT NULL,
    customer_id text NOT NULL DEFAULT '',
    customer_name text NOT NULL,
    owner_id text NOT NULL,
    owner_name text NOT NULL,
    dept_id text NOT NULL,
    dept_name text NOT NULL,
    pre_sales_owner_id text NOT NULL DEFAULT '',
    delivery_owner_id text NOT NULL DEFAULT '',
    collaborators jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(collaborators) = 'array'),
    win_status text NOT NULL DEFAULT '参与' CHECK (win_status IN ('必签','可控','参与')),
    stage text NOT NULL DEFAULT '1-1' CHECK (stage IN ('1-1','2-1','2-2','3-1','3-2','3-3','4-1','lost')),
    win_rate smallint NOT NULL DEFAULT 20 CHECK (win_rate BETWEEN 0 AND 100),
    stage_entered_at timestamptz NOT NULL DEFAULT now(),
    expected_amount numeric(18,2) NOT NULL CHECK (expected_amount >= 0),
    expected_sign_date date,
    risk_type text NOT NULL CHECK (btrim(risk_type) <> ''),
    strategy_plan text NOT NULL DEFAULT '',
    next_plan text NOT NULL DEFAULT '',
    is_key_project boolean NOT NULL DEFAULT false,
    is_iron_triangle boolean NOT NULL DEFAULT false,
    stage_active boolean NOT NULL DEFAULT true,
    price_approved boolean NOT NULL DEFAULT false,
    vendor_brands_json jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(vendor_brands_json) = 'array'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sal_projects_board_idx ON sal_projects(win_status,stage,owner_id,expected_sign_date);
CREATE INDEX IF NOT EXISTS sal_projects_owner_idx ON sal_projects(owner_id,expected_sign_date);
CREATE INDEX IF NOT EXISTS sal_projects_brand_idx ON sal_projects USING gin(vendor_brands_json jsonb_path_ops);

CREATE TABLE IF NOT EXISTS sal_leads (
    id text PRIMARY KEY,
    lead_no text NOT NULL UNIQUE,
    title text NOT NULL,
    customer_id text NOT NULL DEFAULT '',
    customer_name text NOT NULL,
    source text NOT NULL,
    vendor_brand text NOT NULL DEFAULT '',
    estimated_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK (estimated_amount >= 0),
    status text NOT NULL DEFAULT '公海待认领' CHECK (status IN ('公海待认领','跟进中','已转立项','已关闭')),
    owner_id text,
    owner_name text NOT NULL DEFAULT '',
    dept_id text NOT NULL DEFAULT '',
    converted_project_id text UNIQUE REFERENCES sal_projects(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sal_leads_pool_idx ON sal_leads(status,owner_id,updated_at DESC);

CREATE TABLE IF NOT EXISTS sal_lead_comments (
    id text PRIMARY KEY,
    lead_id text NOT NULL REFERENCES sal_leads(id),
    author_id text NOT NULL,
    author_name text NOT NULL,
    content text NOT NULL CHECK (btrim(content) <> ''),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sal_comments_lead_idx ON sal_lead_comments(lead_id,created_at);

CREATE TABLE IF NOT EXISTS sal_project_products (
    id text PRIMARY KEY,
    project_id text NOT NULL REFERENCES sal_projects(id),
    vendor_brand text NOT NULL,
    product_model text NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    unit_price numeric(18,2) NOT NULL CHECK (unit_price >= 0),
    subtotal numeric(18,2) NOT NULL,
    is_strategic boolean NOT NULL DEFAULT false,
    is_gift boolean NOT NULL DEFAULT false,
    CHECK (subtotal = CASE WHEN is_gift THEN 0 ELSE quantity * unit_price END)
);
CREATE INDEX IF NOT EXISTS sal_products_project_idx ON sal_project_products(project_id,vendor_brand);

CREATE TABLE IF NOT EXISTS sal_project_tracks (
    id text PRIMARY KEY,
    project_id text NOT NULL REFERENCES sal_projects(id),
    actor_id text NOT NULL,
    actor_name text NOT NULL,
    action text NOT NULL,
    detail jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sal_tracks_project_idx ON sal_project_tracks(project_id,created_at DESC);

-- 示例项目覆盖七个阶段、丢单、两位同部门销售及跨部门售前。
WITH seed(n, customer, project, owner, pool, stage, rate, days, sign_offset, risk, brand, model, qty, price, strategy, plan) AS (
    VALUES
    (1,'华强智造','工业园区无线覆盖','wanghy','参与','1-1',20,3,45,'竞争','华为','AirEngine 5762',80,2650,'先覆盖装配车间','周四完成现场勘测'),
    (2,'同泰基金','投研文档防泄密','fangm','参与','2-1',30,14,28,'技术风险','IP-guard','IPG-DLP',500,680,'验证离线审批流程','安排投研组试用'),
    (3,'招商局港口','双活数据中心扩容','wanghy','可控','2-2',50,30,20,'资金','深信服','aServer-R-2305',6,128000,'分两批交付','核对首批采购预算'),
    (4,'思乐数据','核心区边界防护','fangm','可控','3-1',60,16,10,'流程风险','天融信','NGFW4000',4,78000,'补齐合规证明','确认招标文件'),
    (5,'元征科技','研发网防火墙更新','fangm','必签','3-2',70,8,7,'时间','深信服','AF-2000',2,88000,'锁定设备交期','核对到货日期'),
    (6,'迈瑞医疗','零信任接入二期','wanghy','必签','3-3',90,4,0,'无风险','深信服','aTrust-1000',3,196000,'确认三年驻场条款','提交签约文件'),
    (7,'比亚迪精密','终端加密扩容','wanghy','必签','4-1',100,5,-2,'无风险','IP-guard','IPG-ENC',1600,580,'按产线分批上线','召开交付会'),
    (8,'远航物流','分支网络改造','fangm','参与','lost',0,41,-20,'竞争','华三','MSR3600',12,7200,'预算未获批','明年回访'),
    (9,'鹏城医院','院区核心交换升级','wanghy','可控','3-1',60,35,7,'流程','华为','CloudEngine S12700E',2,265000,'冗余链路先行','复核容灾清单')
), inserted AS (
    INSERT INTO sal_projects(id,project_no,name,customer_id,customer_name,owner_id,owner_name,dept_id,dept_name,
        pre_sales_owner_id,win_status,stage,win_rate,stage_entered_at,expected_amount,expected_sign_date,
        risk_type,strategy_plan,next_plan,is_key_project,is_iron_triangle,stage_active,price_approved,vendor_brands_json,created_at,updated_at)
    SELECT 'sal-p-'||n,'PRJ-2026-00'||n,project,'sal-c-'||n,customer,'user:'||owner,
        CASE WHEN owner='wanghy' THEN '王海洋' ELSE '方明' END,'dept:sales-1','销售一部（政企与制造）',
        CASE WHEN n IN (2,3,6,9) THEN 'user:lijh' ELSE '' END,pool,stage,rate,now()-days*interval '1 day',
        qty*price,current_date+sign_offset,risk,strategy,plan,n IN (3,6,7,9),n IN (3,6),stage<>'lost',
        n IN (6,7),jsonb_build_array(brand),now()-(days+10)*interval '1 day',now()-(days/3)*interval '1 day'
    FROM seed ON CONFLICT DO NOTHING RETURNING id
)
INSERT INTO sal_project_products(id,project_id,vendor_brand,product_model,quantity,unit_price,subtotal,is_strategic)
SELECT 'sal-item-'||n,id,brand,model,qty,price,price*qty,n IN (2,3,6,7)
FROM seed JOIN inserted ON id='sal-p-'||n ON CONFLICT DO NOTHING;

INSERT INTO sal_project_tracks(id,project_id,actor_id,actor_name,action,detail,created_at)
SELECT 'init-'||id,id,owner_id,owner_name,'立项',jsonb_build_object('stage',stage,'expectedAmount',expected_amount),created_at
FROM sal_projects WHERE id ~ '^sal-p-[1-9]$' ON CONFLICT DO NOTHING;

INSERT INTO sal_leads(id,lead_no,title,customer_id,customer_name,source,vendor_brand,estimated_amount,status,owner_id,owner_name,dept_id,converted_project_id)
VALUES
('sal-l-1','LD-26001','总部灾备中心建设','sal-c-10','新海证券','原厂报备','深信服',850000,'公海待认领',NULL,'','',NULL),
('sal-l-2','LD-26002','车间终端准入','sal-c-11','南星精工','行业展会','华为',175000,'公海待认领','','','',NULL),
('sal-l-3','LD-26003','代码防泄密试点','sal-c-12','鹏达软件','客户转介绍','IP-guard',129800,'公海待认领',NULL,'','',NULL),
('sal-l-4','LD-26004','分院无线网改造','sal-c-9','鹏城医院','存量挖掘','华三',368000,'跟进中','user:wanghy','王海洋','dept:sales-1',NULL),
('sal-l-5','LD-26005','边界防火墙维保','sal-c-5','元征科技','续保回访','深信服',58000,'跟进中','user:fangm','方明','dept:sales-1',NULL),
('sal-l-6','LD-26006','园区无线建设','sal-c-1','华强智造','客户拜访','华为',212000,'已转立项','user:wanghy','王海洋','dept:sales-1','sal-p-1'),
('sal-l-7','LD-26007','分支链路扩容','sal-c-8','远航物流','渠道推荐','华三',96000,'已关闭','user:fangm','方明','dept:sales-1',NULL)
ON CONFLICT DO NOTHING;

INSERT INTO sal_lead_comments(id,lead_id,author_id,author_name,content) VALUES
('sal-note-1','sal-l-4','user:wanghy','王海洋','已收到分院平面图，周五与信息科确认弱电点位。'),
('sal-note-2','sal-l-5','user:fangm','方明','客户希望续保三年，等待原厂服务报价。'),
('sal-note-3','sal-l-6','user:wanghy','王海洋','生产主管已确认覆盖区域，按八十台接入点立项。')
ON CONFLICT DO NOTHING;

-- 仅给出厂角色补齐本模块的动作码，已自定义的角色和个人授权保持原样。
DO $sales$
BEGIN
    IF to_regclass(current_schema() || '.sys_role_permissions') IS NOT NULL THEN
        UPDATE sys_role_permissions
        SET default_actions = default_actions || CASE
            WHEN role_id IN ('role:sales','role:director') THEN
                '["sales.leads:view","sales.leads:create","sales.leads:claim","sales.leads:comment","sales.leads:convert",
                  "sales.projects:view","sales.projects:create","sales.projects:update"]'::jsonb
            ELSE '["sales.projects:view"]'::jsonb END
        WHERE denied_menu_keys = '[]'::jsonb AND (
            (role_id = 'role:sales' AND data_scope = 'SELF_ONLY'
             AND default_actions = '["data:export","data:download","screen:view"]'::jsonb)
            OR (role_id = 'role:director' AND data_scope = 'DEPT_AND_SUB'
             AND default_actions = '["data:export","data:download","field:unmaskPhone","field:unmaskAmount","workflow:batchApprove","screen:view","channel:manage","kpi:manage"]'::jsonb)
            OR (role_id IN ('role:presales','role:delivery') AND data_scope = 'BUSINESS_RELATED'
             AND default_actions = '["data:download","screen:view"]'::jsonb)
        );
    END IF;
END
$sales$;
