CREATE TABLE IF NOT EXISTS sys_notifications (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    category text NOT NULL DEFAULT 'system',
    title text NOT NULL,
    content text NOT NULL DEFAULT '',
    biz_type text NOT NULL DEFAULT '',
    biz_id text NOT NULL DEFAULT '',
    link_path text NOT NULL DEFAULT '',
    is_read boolean NOT NULL DEFAULT false,
    dedupe_key text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS sys_notifications_dedupe
    ON sys_notifications(user_id, dedupe_key) WHERE dedupe_key <> '';
CREATE INDEX IF NOT EXISTS sys_notifications_inbox
    ON sys_notifications(user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS sys_notifications_unread
    ON sys_notifications(user_id, created_at DESC, id DESC) WHERE NOT is_read;

CREATE TABLE IF NOT EXISTS sys_notification_deliveries (
    id text PRIMARY KEY,
    channel text NOT NULL,
    event_type text NOT NULL,
    target text NOT NULL DEFAULT '',
    status text NOT NULL,
    detail text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sys_notification_deliveries_recent
    ON sys_notification_deliveries(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS sys_notification_mail_pending
    ON sys_notification_deliveries(created_at, id) WHERE channel='email' AND status='pending';
