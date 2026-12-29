ALTER TABLE IF EXISTS chn_partners
    DROP CONSTRAINT IF EXISTS chn_partners_level_check,
    ADD COLUMN IF NOT EXISTS coop_stage text NOT NULL DEFAULT '合作运营',
    ADD COLUMN IF NOT EXISTS tier_group text NOT NULL DEFAULT '普通渠道',
    ADD COLUMN IF NOT EXISTS specialist text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS profile jsonb NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS targets jsonb NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS relations jsonb NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS briefings jsonb NOT NULL DEFAULT '[]';

ALTER TABLE IF EXISTS sal_projects
    ADD COLUMN IF NOT EXISTS channel_id text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS channel_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS channel_level text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS demand_scenario text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS biz_mode text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS source_mode text NOT NULL DEFAULT '选型',
    ADD COLUMN IF NOT EXISTS product_line text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS urge_count int NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_urged_at timestamptz,
    ADD COLUMN IF NOT EXISTS channel_change jsonb;

CREATE TABLE IF NOT EXISTS del_stage_templates (
    tenant_id text NOT NULL, service_type text NOT NULL, stages jsonb NOT NULL,
    updated_by text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id,service_type)
);

ALTER TABLE IF EXISTS op_renewal_projects
    ADD COLUMN IF NOT EXISTS marketing jsonb NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS chn_lifecycle_rules (
    tenant_id text PRIMARY KEY, rules jsonb NOT NULL,
    updated_by text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE IF EXISTS chn_partners
    ADD COLUMN IF NOT EXISTS contacts jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS followers jsonb NOT NULL DEFAULT '{}';
