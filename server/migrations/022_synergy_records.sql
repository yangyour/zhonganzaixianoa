-- 保留日报录入方式，原 work_mode 继续供考勤和 KPI 按统一口径统计。
ALTER TABLE syn_daily_reports
    ADD COLUMN IF NOT EXISTS reported_mode text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS read_at timestamptz;

-- 旧稿件仅有展示名，不按姓名猜测作者身份。
ALTER TABLE syn_info_articles ADD COLUMN IF NOT EXISTS author_id text;
