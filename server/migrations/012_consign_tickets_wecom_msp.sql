CREATE TABLE IF NOT EXISTS srv_tickets_400 (
    id text PRIMARY KEY,
    ticket_no text NOT NULL UNIQUE,
    customer_id text NOT NULL REFERENCES crm_customers(id),
    customer_name text NOT NULL,
    channel_name text NOT NULL DEFAULT '',
    vendor_brand text NOT NULL DEFAULT '',
    sn_code text NOT NULL DEFAULT '',
    warranty_status text NOT NULL DEFAULT '未知',
    service_end date,
    source text NOT NULL CHECK (source IN ('400热线','企微群截图','SN反查','人工建单')),
    wecom_chat_id text NOT NULL DEFAULT '',
    wecom_msg_id text NOT NULL DEFAULT '',
    screenshot_key text NOT NULL DEFAULT '',
    ocr_extracted_json jsonb NOT NULL DEFAULT '{}',
    severity text NOT NULL DEFAULT '常规',
    title text NOT NULL,
    description text NOT NULL DEFAULT '',
    assignee_id text NOT NULL DEFAULT '',
    assignee_name text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT '待受理' CHECK (status IN ('待受理','处理中','待客户确认','已关闭')),
    work_hours numeric(8,2) NOT NULL DEFAULT 0 CHECK (work_hours >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    closed_at timestamptz,
    CHECK ((status = '已关闭') = (closed_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ix_srv_400_customer ON srv_tickets_400(customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS srv_ticket_wecom_replies (
    id text PRIMARY KEY,
    ticket_id text NOT NULL REFERENCES srv_tickets_400(id),
    chat_id text NOT NULL,
    sender_id text NOT NULL,
    sender text NOT NULL,
    content text NOT NULL,
    push_status text NOT NULL DEFAULT '待投递' CHECK (push_status IN ('待投递','已入队','投递失败','已回推','回推失败')),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_srv_replies_ticket ON srv_ticket_wecom_replies(ticket_id, created_at);

CREATE TABLE IF NOT EXISTS srv_wecom_group_bindings (
    id text PRIMARY KEY,
    chat_id text NOT NULL UNIQUE,
    group_name text NOT NULL,
    customer_id text NOT NULL REFERENCES crm_customers(id),
    customer_name text NOT NULL,
    channel_name text NOT NULL DEFAULT '',
    default_assignee_id text NOT NULL DEFAULT '',
    active boolean NOT NULL DEFAULT true
);

-- 先占用消息号，再在同一事务内写工单。提交时才检查外键。
CREATE TABLE IF NOT EXISTS srv_webhook_idempotency (
    source text NOT NULL,
    msg_id text NOT NULL,
    ticket_id text NOT NULL REFERENCES srv_tickets_400(id) DEFERRABLE INITIALLY DEFERRED,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(source, msg_id)
);

CREATE TABLE IF NOT EXISTS srv_inspections (
    id text PRIMARY KEY,
    customer_id text NOT NULL REFERENCES crm_customers(id),
    customer_name text NOT NULL,
    title text NOT NULL,
    scheduled_date date NOT NULL,
    engineer_name text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT '待巡检' CHECK (status IN ('待巡检','巡检中','已完成')),
    report text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_srv_inspections_customer ON srv_inspections(customer_id, scheduled_date);

CREATE TABLE IF NOT EXISTS srv_msp_synced_tickets (
    id text PRIMARY KEY,
    external_ticket_id text NOT NULL UNIQUE,
    customer_id text NOT NULL REFERENCES crm_customers(id),
    customer_name text NOT NULL,
    title text NOT NULL DEFAULT '',
    event_type text NOT NULL,
    severity text NOT NULL,
    status text NOT NULL,
    engineer_name text NOT NULL DEFAULT '',
    work_hours numeric(8,2) NOT NULL DEFAULT 0 CHECK (work_hours >= 0),
    direction text NOT NULL CHECK (direction IN ('inbound','outbound')),
    synced_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_srv_msp_customer ON srv_msp_synced_tickets(customer_id, synced_at DESC);

INSERT INTO srv_wecom_group_bindings(id,chat_id,group_name,customer_id,customer_name,channel_name,active)
SELECT 'binding:sl','demo:sl-service','思乐数据服务群',id,name,'直客',false
FROM crm_customers WHERE id='crm:002082' ON CONFLICT DO NOTHING;

INSERT INTO srv_tickets_400(id,ticket_no,customer_id,customer_name,source,title)
SELECT 'ticket:sl-001','400-SL-001',id,name,'400热线','防火墙策略核查'
FROM crm_customers WHERE id='crm:002082' ON CONFLICT DO NOTHING;

INSERT INTO srv_inspections(id,customer_id,customer_name,title,scheduled_date)
SELECT 'inspection:sl-001',id,name,'季度网络安全巡检',CURRENT_DATE + 7
FROM crm_customers WHERE id='crm:002082' ON CONFLICT DO NOTHING;
