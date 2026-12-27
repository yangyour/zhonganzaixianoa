CREATE TABLE IF NOT EXISTS sys_business_rule_sets (
    rule_key text PRIMARY KEY,
    rule_name text NOT NULL DEFAULT '',
    payload jsonb NOT NULL DEFAULT '{}',
    version int NOT NULL DEFAULT 1,
    updated_by text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sys_work_calendar_days (
    work_date date PRIMARY KEY,
    year int NOT NULL,
    day_type text NOT NULL CHECK (day_type IN ('HOLIDAY','WORKDAY')),
    label text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 国办发明电〔2025〕7号。仅初始化一次，重跑时保留管理员整年保存后删除的日期。
WITH initial AS (
INSERT INTO sys_business_rule_sets(rule_key, rule_name, payload)
VALUES ('calendar', '工作日历', $rules$
{
  "dailyReportDeadline": "20:00",
  "dailyReportBackfillDays": 7,
  "autoRemindMissingReport": true
}
$rules$::jsonb)
ON CONFLICT (rule_key) DO NOTHING RETURNING 1
), ranges(first_day, last_day, kind, label) AS (
    VALUES
    (date '2026-01-01', date '2026-01-03', 'HOLIDAY', '元旦'),
    (date '2026-02-15', date '2026-02-23', 'HOLIDAY', '春节'),
    (date '2026-04-04', date '2026-04-06', 'HOLIDAY', '清明节'),
    (date '2026-05-01', date '2026-05-05', 'HOLIDAY', '劳动节'),
    (date '2026-06-19', date '2026-06-21', 'HOLIDAY', '端午节'),
    (date '2026-09-25', date '2026-09-27', 'HOLIDAY', '中秋节'),
    (date '2026-10-01', date '2026-10-07', 'HOLIDAY', '国庆节'),
    (date '2026-01-04', date '2026-01-04', 'WORKDAY', '元旦调休'),
    (date '2026-02-14', date '2026-02-14', 'WORKDAY', '春节调休'),
    (date '2026-02-28', date '2026-02-28', 'WORKDAY', '春节调休'),
    (date '2026-05-09', date '2026-05-09', 'WORKDAY', '劳动节调休'),
    (date '2026-09-20', date '2026-09-20', 'WORKDAY', '国庆节调休'),
    (date '2026-10-10', date '2026-10-10', 'WORKDAY', '国庆节调休')
)
INSERT INTO sys_work_calendar_days(work_date, year, day_type, label)
SELECT first_day+i, 2026, kind, label
FROM initial CROSS JOIN ranges CROSS JOIN LATERAL generate_series(0, last_day-first_day) i
ON CONFLICT (work_date) DO NOTHING;

INSERT INTO sys_business_rule_sets(rule_key, rule_name, payload)
VALUES ('hr', '人事与人才', $rules$
{
  "probationMonthsDefault": 3,
  "certExpiryWarnDays": 120,
  "certExpiryCriticalDays": 30,
  "annualLeaveTiers": [
    {"minYears": 0, "days": 5},
    {"minYears": 10, "days": 10},
    {"minYears": 20, "days": 15}
  ],
  "perfGradeThresholds": [
    {"grade": "S", "minScore": 95, "targetRatioPct": 10},
    {"grade": "A", "minScore": 85, "targetRatioPct": 20},
    {"grade": "B+", "minScore": 75, "targetRatioPct": 40},
    {"grade": "B", "minScore": 60, "targetRatioPct": 20},
    {"grade": "C", "minScore": 0, "targetRatioPct": 10}
  ],
  "nineBoxCutoffs": {
    "compHigh": 89,
    "compMid": 78,
    "perfHighGrades": [
      "S",
      "A"
    ],
    "perfMidGrades": [
      "B+"
    ]
  },
  "competencyWeights": [
    20,
    20,
    20,
    20,
    20
  ]
}
$rules$::jsonb)
ON CONFLICT (rule_key) DO NOTHING;

INSERT INTO sys_business_rule_sets(rule_key, rule_name, payload)
VALUES ('kpi', '绩效计分', $rules$
{
  "maxUncappedRatePct": 130,
  "coverageAlertMultiplier": 1.5,
  "enforceBaselineFloor": false,
  "gradeBands": [
    {"grade": "S", "minScore": 100, "color": "#0F8A5F"},
    {"grade": "A", "minScore": 90, "color": "#2356D8"},
    {"grade": "B+", "minScore": 80, "color": "#4338CA"},
    {"grade": "B", "minScore": 70, "color": "#D97706"},
    {"grade": "C", "minScore": 0, "color": "#DC2626"}
  ]
}
$rules$::jsonb)
ON CONFLICT (rule_key) DO NOTHING;

-- 旧版本仅在首次访问 AI 时建表，空库迁移也需要完整默认配置。
CREATE TABLE IF NOT EXISTS ai_llm_configs (
    id text PRIMARY KEY,
    mode text NOT NULL DEFAULT 'local_rag',
    provider_name text NOT NULL DEFAULT '企业内置知识库与实时数据引擎',
    endpoint_url text NOT NULL DEFAULT '',
    model_name text NOT NULL DEFAULT 'deepseek-chat',
    api_key_enc text NOT NULL DEFAULT '',
    include_company_articles boolean NOT NULL DEFAULT true,
    include_live_business_data boolean NOT NULL DEFAULT true,
    updated_at text NOT NULL DEFAULT ''
);
ALTER TABLE ai_llm_configs ADD COLUMN IF NOT EXISTS allow_private_network boolean NOT NULL DEFAULT false;
