CREATE TABLE IF NOT EXISTS sys_external_configs (
    id text PRIMARY KEY,
    code text NOT NULL UNIQUE CHECK (btrim(code) <> ''),
    name text NOT NULL CHECK (btrim(name) <> ''),
    provider text NOT NULL,
    service_type text NOT NULL CHECK (service_type IN ('地图定位','工商查验','全文检索','电子签章','财税同步')),
    auth_type text NOT NULL CHECK (auth_type IN ('API Key','OAuth2','HMAC-SHA256','内网令牌')),
    endpoint text NOT NULL,
    api_key_enc text NOT NULL DEFAULT '',
    api_secret_enc text NOT NULL DEFAULT '',
    enabled boolean NOT NULL DEFAULT false,
    latency_ms bigint NOT NULL DEFAULT 0,
    last_tested_at timestamptz,
    remark text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
