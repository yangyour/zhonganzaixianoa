-- 004 的正数约束会阻止模板继承系统默认时限。
ALTER TABLE wf_templates
    DROP CONSTRAINT IF EXISTS wf_templates_sla_hours_check,
    ADD COLUMN IF NOT EXISTS enabled boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS hidden boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS is_builtin boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS version int NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS form_schema jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(form_schema) = 'array'),
    ADD COLUMN IF NOT EXISTS allow_self_select_cc boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS timeout_action text NOT NULL DEFAULT 'remind' CHECK (timeout_action IN ('none','remind','auto_escalate')),
    ADD COLUMN IF NOT EXISTS updated_by text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 运行中仍由外键保护。已结束实例保留原编码、名称和节点快照，允许删除自定义模板。
ALTER TABLE wf_instances
    ADD COLUMN IF NOT EXISTS running_template_code text GENERATED ALWAYS AS
        (CASE WHEN status = 'RUNNING' THEN template_code END) STORED REFERENCES wf_templates(code),
    DROP CONSTRAINT IF EXISTS wf_instances_template_code_fkey;
