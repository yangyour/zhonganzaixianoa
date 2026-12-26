-- 内部复核结果独立于 PMP 阶段、交付清单和客户验收。
ALTER TABLE del_pmp_orders
    ADD COLUMN IF NOT EXISTS approval_workflow_id text REFERENCES wf_instances(id),
    ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'NOT_SUBMITTED'
        CHECK (approval_status IN ('NOT_SUBMITTED','RUNNING','APPROVED','REJECTED','WITHDRAWN','CANCELLED')),
    ADD COLUMN IF NOT EXISTS approval_updated_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS del_pmp_approval_workflow
    ON del_pmp_orders (approval_workflow_id) WHERE approval_workflow_id IS NOT NULL;
