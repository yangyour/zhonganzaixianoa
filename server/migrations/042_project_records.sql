-- 项目诊断与协作记录保留在项目内，产品线沿用设备清单和金额计算。
ALTER TABLE sal_projects
    ADD COLUMN IF NOT EXISTS project_type text NOT NULL DEFAULT '自产',
    ADD COLUMN IF NOT EXISTS follow_mode text NOT NULL DEFAULT '主导项目',
    ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS admission_type text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS background text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS driver text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS risk_detail text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS collaboration jsonb NOT NULL DEFAULT '{}';
ALTER TABLE sal_project_products
    ADD COLUMN IF NOT EXISTS owner_group text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS sales_scene text NOT NULL DEFAULT '';
ALTER TABLE sal_project_follow_logs ADD COLUMN IF NOT EXISTS request_id text;
CREATE UNIQUE INDEX IF NOT EXISTS sal_follow_request
    ON sal_project_follow_logs(project_id, actor_id, request_id) WHERE request_id IS NOT NULL;
