-- 001 runs before the organization migration on a fresh database.
CREATE TABLE IF NOT EXISTS sys_users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    dept_id TEXT NOT NULL DEFAULT '',
    dept_name TEXT NOT NULL DEFAULT '',
    manager_id TEXT NOT NULL DEFAULT '',
    role_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    role_name TEXT NOT NULL DEFAULT '',
    is_admin BOOLEAN NOT NULL DEFAULT FALSE,
    is_dept_lead BOOLEAN NOT NULL DEFAULT FALSE,
    data_scope TEXT NOT NULL DEFAULT 'SELF_ONLY',
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sys_auth_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES sys_users(id),
    username TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role_name TEXT NOT NULL,
    auth_method TEXT NOT NULL,
    ip TEXT NOT NULL,
    device TEXT NOT NULL,
    revoked BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_online ON sys_auth_sessions (expires_at) WHERE NOT revoked;

CREATE TABLE IF NOT EXISTS sys_login_logs (
    id BIGSERIAL PRIMARY KEY,
    username TEXT NOT NULL,
    ip TEXT NOT NULL,
    user_agent TEXT NOT NULL,
    status TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_login_logs_created ON sys_login_logs (created_at DESC, id DESC);

-- Preserve existing passwords and organization changes on repeat executions.
-- The general finance role grants ALL. Keep the restricted business accountant separate.
INSERT INTO sys_users
    (id, username, password_hash, name, dept_id, dept_name, manager_id, role_ids,
     role_name, is_admin, is_dept_lead, data_scope, phone, email, status)
VALUES
    ('user:admin', 'admin', '$2a$10$GNgvapsxZx/fUAl0aKNVNust3I0ZIc6OEK7Y4sKWVamjdqumATRuu',
     '向望俊', 'dept:office', '总经办 / 战略运营中心', '', '["role:admin"]',
     '系统管理员', TRUE, FALSE, 'ALL', '13800138000', 'xiangwj@enterprise-oa.cn', 'active'),
    ('user:xiangwangjun', 'xiangwangjun', '$2a$10$GV.//B2cMfmbVM2jckbagucvZ1Y.adzrAOXqLKKOkjdy68nQR2VzO',
     '向望俊', 'dept:office', '总经办 / 战略运营中心', '', '["role:admin"]',
     '系统管理员', TRUE, FALSE, 'ALL', '', '', 'active'),
    ('user:chenzy', 'chenzy', '$2a$10$2YpRtXh3T8m0zLc36hDx5e20.ZJsBLrwDZneyJjb27U/8G5nwDDRy',
     '陈志远', 'dept:sales-1', '销售一部（政企与制造）', '', '["role:director"]',
     '销售总监', FALSE, TRUE, 'DEPT_AND_SUB', '13922886610', 'chenzy@enterprise-oa.cn', 'active'),
    ('user:wanghy', 'wanghy', '$2a$10$yC4s/zfdQCLWTQxz0Iaspe85PeFjXS96Cgxy0Ah68pMcLhZo8hzXG',
     '王海洋', 'dept:sales-1', '销售一部（政企与制造）', 'user:chenzy', '["role:sales"]',
     '客户经理', FALSE, FALSE, 'SELF_ONLY', '13711229908', 'wanghy@enterprise-oa.cn', 'active'),
    ('user:fangm', 'fangm', '$2a$10$VaC1wbXZOYR8.rzizNBhW.xYeYTivvwhVu6vM4ZkLwZGtO/0TzLv.',
     '方明', 'dept:sales-1', '销售一部（政企与制造）', 'user:chenzy', '["role:sales"]',
     '客户经理', FALSE, FALSE, 'SELF_ONLY', '13799004412', 'fangm@enterprise-oa.cn', 'active'),
    ('user:lijh', 'lijh', '$2a$10$CX6DC2FCX/6I5Vqs8NIt6ODs0u26/z/4Cq95k1xnEruPbHxaq/Iay',
     '李嘉豪', 'dept:presales', '技术售前与解决方案部', 'user:admin', '["role:presales"]',
     '售前架构师', FALSE, FALSE, 'BUSINESS_RELATED', '13760218834', 'lijh@enterprise-oa.cn', 'active'),
    ('user:wusq', 'wusq', '$2a$10$rRfk74wLSg92Q4ZZdaZe3uZjjNgUUoghpBWuNtljFK9EQPVyrcL22',
     '吴思琪', 'dept:finance', '商务与财务中心', '', '["role:business-finance"]',
     '商务财务', FALSE, FALSE, 'BUSINESS_RELATED', '', '', 'active'),
    ('user:sunxm', 'sunxm', '$2a$10$rRfk74wLSg92Q4ZZdaZe3uZjjNgUUoghpBWuNtljFK9EQPVyrcL22',
     '孙晓梅', 'dept:finance', '商务与财务中心', '', '["role:finance"]',
     '商务财务主管', FALSE, TRUE, 'ALL', '13688005521', 'sunxm@enterprise-oa.cn', 'active')
ON CONFLICT DO NOTHING;
