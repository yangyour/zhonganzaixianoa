-- 保留 015 的组织账号、工资条、员工年度唯一键。新字段仅容纳轻人事表单原有内容。
ALTER TABLE hr_employee_archives
    ADD COLUMN IF NOT EXISTS education text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS school text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS major text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS work_years numeric(5,1) NOT NULL DEFAULT 0 CHECK (work_years >= 0),
    ADD COLUMN IF NOT EXISTS previous_company text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS resume_summary text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS regular_date date,
    ADD COLUMN IF NOT EXISTS leave_reason text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS evaluator_note text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS development_action text NOT NULL DEFAULT '';
ALTER TABLE hr_employee_certificates
    ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT '原厂认证',
    ADD COLUMN IF NOT EXISTS level text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS cert_no text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS issue_date date,
    ALTER COLUMN expire_date DROP NOT NULL;
ALTER TABLE hr_lifecycle_milestones ADD COLUMN IF NOT EXISTS detail text NOT NULL DEFAULT '';
ALTER TABLE hr_candidates
    ADD COLUMN IF NOT EXISTS interview_stage text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS education text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS school text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS work_years numeric(5,1) NOT NULL DEFAULT 0 CHECK (work_years >= 0),
    ADD COLUMN IF NOT EXISTS last_company text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS expected_salary_k text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS vendor_certs jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS cert_summary text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS interviewer text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS cand_scores jsonb,
    ADD COLUMN IF NOT EXISTS interview_note text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE hr_leave_requests
    ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT '事假',
    ADD COLUMN IF NOT EXISTS days numeric(5,1) CHECK (days > 0),
    ADD COLUMN IF NOT EXISTS approver text NOT NULL DEFAULT '';
ALTER TABLE hr_salary_honor_logs
    ADD COLUMN IF NOT EXISTS change_type text NOT NULL DEFAULT '年度调薪',
    ADD COLUMN IF NOT EXISTS honor_title text NOT NULL DEFAULT '';
ALTER TABLE hr_payroll_slips
    ADD COLUMN IF NOT EXISTS perf_bonus numeric(14,2) NOT NULL DEFAULT 0 CHECK (perf_bonus >= 0),
    ADD COLUMN IF NOT EXISTS contribution_bonus numeric(14,2) NOT NULL DEFAULT 0 CHECK (contribution_bonus >= 0),
    ADD COLUMN IF NOT EXISTS social_deduction numeric(14,2) NOT NULL DEFAULT 0 CHECK (social_deduction >= 0);
ALTER TABLE hr_annual_growth_records ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE hr_contribution_records
    ADD COLUMN IF NOT EXISTS dimension text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS metric_text text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS verified_by text NOT NULL DEFAULT '';
ALTER TABLE hr_idp_plans
    ADD COLUMN IF NOT EXISTS mentor_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS mentor_title text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS focus_dimensions jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS target_cert text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS target_vendor text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE hr_role_portrait_molds
    ADD COLUMN IF NOT EXISTS mold_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS dimension_labels jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS education_req text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS exp_req text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS core_vendors jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS required_certs jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS contribution_standards jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS hiring_traits jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS recruitment_snapshot jsonb,
    ADD COLUMN IF NOT EXISTS synced_at timestamptz;
