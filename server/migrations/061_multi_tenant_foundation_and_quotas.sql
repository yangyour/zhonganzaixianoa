CREATE TABLE IF NOT EXISTS sys_tenants (
    id VARCHAR(64) PRIMARY KEY,
    code VARCHAR(64) NOT NULL UNIQUE,
    name VARCHAR(128) NOT NULL,
    edition_id VARCHAR(24) NOT NULL DEFAULT 'enterprise' CHECK (edition_id IN ('basic','elite','pro','enterprise')),
    status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','expired')),
    max_seats INT NOT NULL DEFAULT 200 CHECK (max_seats > 0),
    daily_ai_token_limit BIGINT NOT NULL DEFAULT 2000000 CHECK (daily_ai_token_limit >= 0),
    storage_quota_mb INT NOT NULL DEFAULT 51200 CHECK (storage_quota_mb > 0),
    expire_date DATE,
    contact_name VARCHAR(64) NOT NULL DEFAULT '',
    contact_phone VARCHAR(48) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO sys_tenants (id, code, name, edition_id, status, max_seats, daily_ai_token_limit)
VALUES ('default', 'default', '默认主企业租户', 'enterprise', 'active', 500, 5000000)
ON CONFLICT (id) DO NOTHING;

-- 安全的事务级租户上下文读取函数（未显式设置时平滑回退 'default'，确保后台定时任务与旧单测不中断）
CREATE OR REPLACE FUNCTION current_oa_tenant_id() RETURNS VARCHAR AS $$
BEGIN
    RETURN COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'default');
END;
$$ LANGUAGE plpgsql STABLE;

-- 老代码未提供 tenant_id 时沿用默认值，在非默认事务中按已认证主体填充。
CREATE OR REPLACE FUNCTION oa_fill_tenant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.tenant_id = 'default' THEN NEW.tenant_id := current_oa_tenant_id(); END IF;
    RETURN NEW;
END $$;

-- 仅处理当前 schema 的实体表。sys_org_depts 在现网是 sys_depts 的视图。
DO $$
DECLARE
    tbl text;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'sys_users','sys_org_depts','sys_depts','sys_roles','sys_notifications','sys_audit_logs',
        'sys_auth_sessions','sys_login_logs','sys_sub_admins','sys_user_saved_views','sys_notification_deliveries',
        'crm_customers','crm_customer_contacts','crm_customer_assets','chn_partners','bas_suppliers','bas_products',
        'crm_customer_claim_requests','crm_customer_follows','crm_customer_transfer_logs','crm_qixin_cache',
        'chn_follow_logs','chn_handover_logs','sal_leads','sal_lead_comments','sal_projects','sal_project_products',
        'sal_project_weekly_snapshots','sal_project_attachments','sal_project_biddings','sal_project_analyses',
        'sal_project_closing_summaries','sal_project_tracks','sal_project_follow_logs','sal_project_checkpoints',
        'sal_price_approvals','sal_price_approval_items','sal_price_purchase_payments','sal_quote_versions','sal_price_vouchers',
        'com_sales_contracts','com_sales_contract_items','com_contract_payment_milestones','com_purchase_orders',
        'com_purchase_order_items','com_contract_returns','com_inbound_orders','com_outbound_orders','com_fulfillment_requests',
        'fin_cash_flows','fin_invoices','fin_payment_verifications','fin_receipt_verifications','fin_bid_deposits',
        'fin_commission_statements','fin_booking_requests','fin_bank_receipt_pool','del_pmp_orders','del_pmp_risk_logs',
        'del_pmp_stakeholders','del_customer_reviews','srv_tickets_400','srv_inspections','srv_ticket_wecom_replies',
        'srv_wecom_group_bindings','srv_msp_synced_tickets','op_renewal_projects','op_renewal_items','op_renewal_merge_records',
        'op_customer_operations','op_brand_action_requests','hr_employee_archives','hr_employee_certificates','hr_original_files',
        'hr_attendance_monthly','hr_candidates','hr_annual_growth_records','hr_leave_requests','hr_salary_honor_logs',
        'hr_payroll_slips','hr_lifecycle_milestones','hr_idp_plans','hr_contribution_records','hr_competency_assessments',
        'ai_knowledge_chunks','ai_knowledge_entries','ai_call_ledgers','ai_llm_configs','ai_agent_profiles',
        'wf_tasks','wf_instances','wf_delegations','wf_delegation_requests','wf_approval_logs','wf_event_outbox',
        'wf_writeback_events','syn_daily_reports','syn_work_plans','syn_info_articles','syn_article_reads',
        'syn_expense_items','syn_expense_accounts','syn_business_trainings','kpi_evaluations','tgt_sales_targets',
        'tgt_ka_client_targets','int_erp_sync_outbox','pub_portal_tokens'
    ] LOOP
        IF EXISTS (SELECT FROM pg_class WHERE relnamespace=current_schema()::regnamespace
                   AND relname=tbl AND relkind IN ('r','p')) THEN
            EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(64) NOT NULL DEFAULT ''default''', tbl);
            EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (tenant_id)', 'idx_'||tbl||'_tenant',tbl);
            EXECUTE format('CREATE OR REPLACE TRIGGER oa_fill_tenant BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION oa_fill_tenant()',tbl);
            EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
            EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
            EXECUTE format('DROP POLICY IF EXISTS oa_tenant ON %I',tbl);
            EXECUTE format('CREATE POLICY oa_tenant ON %I USING (tenant_id=current_oa_tenant_id()) WITH CHECK (tenant_id=current_oa_tenant_id())',tbl);
        END IF;
    END LOOP;
END $$;

-- 企业间允许重名登录账号，主键仍为全局唯一。
DO $$
BEGIN
    IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema=current_schema()
              AND table_name='sys_users' AND column_name='username') THEN
        CREATE UNIQUE INDEX IF NOT EXISTS sys_users_tenant_username ON sys_users(tenant_id, username);
        ALTER TABLE sys_users DROP CONSTRAINT IF EXISTS sys_users_username_key;
    END IF;
END $$;

-- 内置智能体 ID 是前端协议的一部分，每个租户独立保存提示词和知识关系。
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_constraint WHERE conrelid=to_regclass('ai_agent_profiles')
              AND conname='ai_agent_profiles_pkey' AND cardinality(conkey)=1) THEN
        ALTER TABLE ai_knowledge_entries DROP CONSTRAINT IF EXISTS ai_knowledge_entries_agent_id_fkey;
        ALTER TABLE ai_agent_profiles DROP CONSTRAINT ai_agent_profiles_pkey, ADD PRIMARY KEY(tenant_id,id);
        ALTER TABLE ai_knowledge_entries ADD CONSTRAINT ai_knowledge_entries_agent_id_fkey
            FOREIGN KEY(tenant_id,agent_id) REFERENCES ai_agent_profiles(tenant_id,id);
    END IF;
END $$;
