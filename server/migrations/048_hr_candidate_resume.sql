-- 招聘履历与面试评语分开保存。原有 resume_key 保留给附件。
ALTER TABLE hr_candidates
    ADD COLUMN IF NOT EXISTS resume_summary text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS major text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '';
