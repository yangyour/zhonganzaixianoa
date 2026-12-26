CREATE TABLE IF NOT EXISTS sys_depts (
    id text PRIMARY KEY CHECK (id <> '' AND id <> '0' AND position('/' in id) = 0),
    parent_id text REFERENCES sys_depts(id),
    ancestors_path text NOT NULL UNIQUE,
    name text NOT NULL, code text NOT NULL UNIQUE,
    leader_id text NOT NULL DEFAULT '', leader_name text NOT NULL DEFAULT '',
    sort_order int NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sys_depts_parent_idx ON sys_depts(parent_id);

-- 权限模块的下级部门查询复用同一棵组织树。
DO $view$
BEGIN
    IF to_regclass('sys_org_depts') IS NULL THEN
        CREATE VIEW sys_org_depts AS SELECT id, parent_id, ancestors_path, name FROM sys_depts;
    END IF;
END $view$;

-- 001 已建表时仅扩展组织字段，保留现有登录凭据与会话关联。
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
ALTER TABLE sys_users
    ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS employee_no text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='sys_users'::regclass AND conname='sys_users_org_status') THEN
        ALTER TABLE sys_users ADD CONSTRAINT sys_users_org_status CHECK (status IN ('active','disabled','resigned'));
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS sys_users_dept_idx ON sys_users(dept_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS sys_users_employee_no_idx ON sys_users(employee_no) WHERE employee_no <> '';

CREATE TABLE IF NOT EXISTS sys_roles (
    id text PRIMARY KEY, code text NOT NULL UNIQUE, name text NOT NULL,
    group_name text NOT NULL DEFAULT '', data_scope text NOT NULL DEFAULT 'SELF_ONLY'
        CHECK (data_scope IN ('ALL','DEPT_AND_SUB','BUSINESS_RELATED','SELF_ONLY')),
    remark text NOT NULL DEFAULT '', sort_order int NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sys_dictionaries (
    id text PRIMARY KEY, category text NOT NULL DEFAULT '', code text NOT NULL UNIQUE,
    name text NOT NULL, dict_type text NOT NULL DEFAULT '简单键值', description text NOT NULL DEFAULT '',
    sort_order int NOT NULL DEFAULT 0, status text NOT NULL DEFAULT '有效',
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE sys_dictionaries
    ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE IF NOT EXISTS sys_dictionary_items (
    id text PRIMARY KEY, dictionary_code text NOT NULL REFERENCES sys_dictionaries(code),
    code text NOT NULL, name text NOT NULL, sort_order int NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT '有效', UNIQUE(dictionary_code, code)
);
CREATE TABLE IF NOT EXISTS sys_settings (
    id int PRIMARY KEY CHECK (id = 1), company_name text NOT NULL,
    watermark_enabled boolean NOT NULL DEFAULT false, org_sync_mode text NOT NULL DEFAULT 'manual',
    general jsonb NOT NULL DEFAULT '{}'
);
INSERT INTO sys_settings(id,company_name) VALUES(1,'龙讯智算') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS sys_oauth_clients (
    id text PRIMARY KEY, client_id text NOT NULL UNIQUE, client_secret_enc text NOT NULL,
    redirect_uri text NOT NULL, scopes jsonb NOT NULL DEFAULT '[]', status text NOT NULL DEFAULT 'active'
);
CREATE TABLE IF NOT EXISTS sys_sub_admins (
    id text PRIMARY KEY, user_id text NOT NULL UNIQUE REFERENCES sys_users(id),
    is_system boolean NOT NULL DEFAULT false,
    modules jsonb NOT NULL DEFAULT '[]', org_scope text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE sys_sub_admins
    ADD COLUMN IF NOT EXISTS is_system boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE IF NOT EXISTS sys_audit_logs (
    id text PRIMARY KEY, seq_no bigserial NOT NULL UNIQUE, user_id text NOT NULL,
    user_name text NOT NULL, module text NOT NULL, action text NOT NULL, target_id text NOT NULL,
    detail jsonb NOT NULL, ip text NOT NULL, prev_hash text NOT NULL, curr_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION sys_audit_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'sys_audit_logs is append-only' USING ERRCODE = '42501';
END $$;
CREATE OR REPLACE TRIGGER sys_audit_append_only
BEFORE UPDATE OR DELETE OR TRUNCATE ON sys_audit_logs
FOR EACH STATEMENT EXECUTE FUNCTION sys_audit_reject_change();
