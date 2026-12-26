-- 幂等键与首次请求的结果一起保存，撤销或后续编辑不会使旧请求再次生效。
CREATE TABLE IF NOT EXISTS wf_delegation_requests (
    actor_id text NOT NULL,
    request_key text NOT NULL,
    request jsonb NOT NULL,
    response jsonb NOT NULL,
    PRIMARY KEY(actor_id,request_key)
);

-- 仅收录迁移后的审批、催办和传阅。不自动补发存量记录中可能含旧记账指令的消息。
CREATE TABLE IF NOT EXISTS wf_event_outbox (
    message_id text PRIMARY KEY,
    instance_id text NOT NULL REFERENCES wf_instances(id),
    task_id text REFERENCES wf_tasks(id),
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    attempts integer NOT NULL DEFAULT 0,
    attempted_at timestamptz,
    published_at timestamptz,
    discarded_at timestamptz
);
CREATE INDEX IF NOT EXISTS wf_events_pending ON wf_event_outbox(instance_id,created_at)
    WHERE published_at IS NULL AND discarded_at IS NULL;

-- 与源记录同事务，批量审批中任何一步失败都不会留下可投递的事件。
CREATE OR REPLACE FUNCTION wf_queue_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_TABLE_NAME='wf_writeback_events' THEN
        INSERT INTO wf_event_outbox(message_id,instance_id,payload)
        VALUES(NEW.instance_id,NEW.instance_id,NEW.payload);
    ELSIF TG_TABLE_NAME='wf_approval_logs' THEN
        INSERT INTO wf_event_outbox(message_id,instance_id,task_id,payload)
        SELECT 'urge-'||NEW.id,NEW.instance_id,NEW.task_id,jsonb_build_object(
            'event','workflow.urge','instanceId',NEW.instance_id,'taskId',NEW.task_id,
            'actorId',NEW.actor_id,'assigneeId',t.assignee_id,'logId',NEW.id)
        FROM wf_tasks t WHERE t.id=NEW.task_id;
    ELSIF NOT EXISTS (SELECT 1 FROM wf_instances WHERE id=NEW.instance_id AND related_biz_type='deliveryRisk') THEN
        -- Delivery risk CCs are private inbox entries, never outbound messages.
        INSERT INTO wf_event_outbox(message_id,instance_id,task_id,payload)
        VALUES('cc-'||NEW.id,NEW.instance_id,NEW.id,jsonb_build_object(
            'event','workflow.cc','instanceId',NEW.instance_id,'taskId',NEW.id,'assigneeId',NEW.assignee_id));
    END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER wf_queue_approval AFTER INSERT ON wf_writeback_events
    FOR EACH ROW EXECUTE FUNCTION wf_queue_event();
CREATE OR REPLACE TRIGGER wf_queue_reminder AFTER INSERT ON wf_approval_logs
    FOR EACH ROW WHEN (NEW.action='urge') EXECUTE FUNCTION wf_queue_event();
CREATE OR REPLACE TRIGGER wf_queue_cc AFTER INSERT ON wf_tasks
    FOR EACH ROW WHEN (NEW.task_type='CC' AND NEW.state='PENDING') EXECUTE FUNCTION wf_queue_event();
