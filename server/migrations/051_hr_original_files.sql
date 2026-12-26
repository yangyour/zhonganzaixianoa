-- 文件名仅供下载显示。对象路径由服务端根据随机文件编号构造，不接受客户端指定。
CREATE TABLE IF NOT EXISTS hr_original_files (
    id text PRIMARY KEY,
    candidate_id text REFERENCES hr_candidates(id),
    employee_id text REFERENCES hr_employee_archives(id),
    certificate_id text REFERENCES hr_employee_certificates(id),
    vendor text NOT NULL DEFAULT '',
    name text NOT NULL,
    size_bytes bigint NOT NULL CHECK (size_bytes > 0),
    digest text NOT NULL,
    uploaded_by text NOT NULL REFERENCES sys_users(id),
    uploaded_at timestamptz NOT NULL DEFAULT now(),
    CHECK (candidate_id IS NOT NULL OR employee_id IS NOT NULL),
    CHECK (certificate_id IS NULL OR employee_id IS NOT NULL),
    CHECK (vendor = '' OR candidate_id IS NOT NULL),
    CHECK (vendor = '' OR employee_id IS NULL OR certificate_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS hr_original_candidate ON hr_original_files(candidate_id,uploaded_at DESC);
CREATE INDEX IF NOT EXISTS hr_original_employee ON hr_original_files(employee_id,uploaded_at DESC);
