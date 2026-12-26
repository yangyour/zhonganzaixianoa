CREATE TABLE IF NOT EXISTS sys_edition_config (
    id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    edition_id varchar(16) NOT NULL CHECK (edition_id IN ('basic','elite','pro','enterprise')),
    enabled_features jsonb NOT NULL CHECK (jsonb_typeof(enabled_features) = 'object'),
    updated_by varchar(100) NOT NULL DEFAULT 'system',
    updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO sys_edition_config (edition_id, enabled_features) VALUES ('enterprise', '{
    "synergy.portal": true, "synergy.dailyReport": true, "synergy.roleDashboards": true, "synergy.expense": true,
    "basics.customer": true, "basics.customerOp": true, "basics.channel": false, "basics.asset": true,
    "sales.leads": true, "sales.projects": true, "sales.ironTriangle": true, "sales.priceApproval": true,
    "commerce.salesContract": true, "commerce.purchase": true, "commerce.finance": true, "commerce.loan": false,
    "consign.pmpDelivery": true, "consign.ticket400": true,
    "operation.renewal": true, "operation.brandMatrix": true,
    "target.management": true, "analysis.bi": true, "kpi.builder": true,
    "hr.core": true, "hr.talent": true,
    "integration.erpFinance": true, "integration.msp": true, "integration.wecomTicket": true
}') ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS sys_role_permissions (
    role_id varchar(90) PRIMARY KEY,
    role_name varchar(100) NOT NULL,
    data_scope varchar(32) NOT NULL CHECK (data_scope IN ('ALL','DEPT_AND_SUB','BUSINESS_RELATED','SELF_ONLY')),
    denied_menu_keys jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(denied_menu_keys) = 'array'),
    default_actions jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(default_actions) = 'array'),
    updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO sys_role_permissions (role_id, role_name, data_scope, default_actions) VALUES
    ('role:admin', '系统管理员', 'ALL', '["admin:access","data:export","data:download","data:batchDelete","field:unmaskPhone","field:unmaskAmount","workflow:batchApprove","screen:view","channel:manage","kpi:manage","edition:manage"]'),
    ('role:director', '销售主管', 'DEPT_AND_SUB', '["data:export","data:download","field:unmaskPhone","field:unmaskAmount","workflow:batchApprove","screen:view","channel:manage","kpi:manage"]'),
    ('role:sales', '客户经理', 'SELF_ONLY', '["data:export","data:download","screen:view"]'),
    ('role:presales', '售前工程师', 'BUSINESS_RELATED', '["data:download","screen:view"]'),
    ('role:delivery', '交付工程师', 'BUSINESS_RELATED', '["data:download","screen:view"]'),
    ('role:business-finance', '商务财务', 'BUSINESS_RELATED', '[]'),
    ('role:finance', '财务主管', 'ALL', '["data:export","data:download","field:unmaskAmount","workflow:batchApprove","screen:view"]')
ON CONFLICT (role_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS sys_user_action_overrides (
    id bigserial PRIMARY KEY,
    user_id varchar(90) NOT NULL,
    user_name varchar(100) NOT NULL,
    resource_code varchar(100) NOT NULL,
    action_code varchar(100) NOT NULL,
    effect varchar(5) NOT NULL CHECK (effect IN ('ALLOW','DENY')),
    updated_by varchar(100) NOT NULL DEFAULT 'system',
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, resource_code, action_code)
);

INSERT INTO sys_user_action_overrides (user_id, user_name, resource_code, action_code, effect) VALUES
    ('user:fangm', '方明', 'data', 'download', 'DENY'),
    ('user:fangm', '方明', 'data', 'export', 'DENY')
ON CONFLICT (user_id, resource_code, action_code) DO NOTHING;

-- casbin_rule 及其唯一索引由 gorm-adapter/v3 在模块初始化时创建。
