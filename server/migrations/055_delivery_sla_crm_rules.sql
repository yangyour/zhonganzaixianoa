CREATE TABLE IF NOT EXISTS sys_business_rule_sets (
    rule_key text PRIMARY KEY,
    rule_name text NOT NULL DEFAULT '',
    payload jsonb NOT NULL DEFAULT '{}',
    version int NOT NULL DEFAULT 1,
    updated_by text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO sys_business_rule_sets(rule_key, rule_name, payload)
VALUES ('delivery', '交付与测试', $rules$
{
  "kcpRequiredGrades": [
    "SS",
    "S",
    "A"
  ],
  "gradeThresholdsWan": {
    "ss": 200,
    "s": 100,
    "a": 50
  },
  "requireReviewApprovalBeforePush": false,
  "riskNoticeTitles": [
    "交付总监",
    "交付经理",
    "售后总监",
    "售后经理"
  ],
  "deliveryChecklist": [
    {"key": "kickoffMeeting", "stage": "启动", "label": "召开内外部项目启动会并明确范围边界（KCP1）", "required": true},
    {"key": "stakeholderNotified", "stage": "启动", "label": "群发干系人启动会纪要、排期并建保障群", "required": true},
    {"key": "topoUploaded", "stage": "启动", "label": "核对现网拓扑图与实施方案并归档", "required": true},
    {"key": "hldReviewed", "stage": "执行", "label": "完成详细建设方案评审与闭环（KCP2）", "required": true},
    {"key": "hardwareArrived", "stage": "执行", "label": "硬件/授权到货开箱与 SN 验货签收", "required": true},
    {"key": "envReady", "stage": "执行", "label": "客户机房供电、网络与安全策略就绪", "required": true},
    {"key": "rackMounted", "stage": "执行", "label": "核心设备上架加电与管理口连通测试", "required": true},
    {"key": "configBaseline", "stage": "执行", "label": "实施配置与安全基线核查通过", "required": true},
    {"key": "cutoverVerified", "stage": "执行", "label": "核心业务上线与切换验证通过", "required": true},
    {"key": "clientTrained", "stage": "执行", "label": "完成客户管理员操作培训与应急手册移交", "required": true},
    {"key": "outcomeSelfCheck", "stage": "收尾", "label": "完成上线成效自检并确认达成目标（KCP3）", "required": true},
    {"key": "completionReport", "stage": "收尾", "label": "提交竣工报告、拓扑文档与 SN 资产清册", "required": true},
    {"key": "supportHandover", "stage": "收尾", "label": "移交 400 客服与企微维保保障通道", "required": true},
    {"key": "acceptanceSigned", "stage": "收尾", "label": "价值认可 1 个月内客户终验签字（KCP4）", "required": true}
  ],
  "testChecklist": [
    {"key": "kickoffMeeting", "stage": "启动", "label": "召开测试启动会并确认验证目标", "required": true},
    {"key": "stakeholderNotified", "stage": "启动", "label": "确认客户测试环境、接口人与样机发运", "required": true},
    {"key": "topoUploaded", "stage": "启动", "label": "输出测试接入拓扑与回退预案", "required": true},
    {"key": "hardwareArrived", "stage": "执行", "label": "测试样机/云授权就绪并完成初始化部署", "required": true},
    {"key": "envReady", "stage": "执行", "label": "完成测试环境与策略接入配置", "required": true},
    {"key": "configBaseline", "stage": "执行", "label": "逐项执行核心功能与性能压测用例", "required": true},
    {"key": "cutoverVerified", "stage": "执行", "label": "召开测试中期复盘并补齐验证短板", "required": true},
    {"key": "outcomeSelfCheck", "stage": "收尾", "label": "整理功能与性能实测对比报告", "required": true},
    {"key": "completionReport", "stage": "收尾", "label": "提交正式测试报告并汇报评审", "required": true},
    {"key": "acceptanceSigned", "stage": "收尾", "label": "获取客户认可签字并安排样机退库", "required": true}
  ]
}
$rules$::jsonb)
ON CONFLICT (rule_key) DO NOTHING;

INSERT INTO sys_business_rule_sets(rule_key, rule_name, payload)
VALUES ('serviceticket', '400 与 MSP 工单', $rules$
{
  "slaByPriority": [
    {"priority": "紧急", "responseMinutes": 15, "resolveHours": 4},
    {"priority": "高优", "responseMinutes": 30, "resolveHours": 8},
    {"priority": "常规", "responseMinutes": 120, "resolveHours": 24}
  ],
  "categories": ["网络与策略故障", "安全设备告警", "硬件与链路异常", "账号权限与VPN", "版本升级与配置"],
  "mspCategories": ["威胁处置", "漏洞修复", "驻场/远程巡检", "安全策略变更", "重保值守"],
  "quickReplies": [
    "已收到，正在远程接入排查日志，请稍候。",
    "策略规则已调整放行，请业务侧复测确认。",
    "请补充提供设备当前告警截图与发生时间点。"
  ],
  "defaultAssigneeId": "",
  "defaultAssigneeName": "",
  "warrantyNoticeDays": 90
}
$rules$::jsonb)
ON CONFLICT (rule_key) DO NOTHING;

ALTER TABLE srv_tickets_400
    ADD COLUMN IF NOT EXISTS response_deadline_at timestamptz,
    ADD COLUMN IF NOT EXISTS resolve_deadline_at timestamptz,
    ADD COLUMN IF NOT EXISTS first_responded_at timestamptz;

UPDATE srv_tickets_400
SET response_deadline_at = coalesce(response_deadline_at, created_at +
        CASE WHEN severity='紧急' THEN interval '15 minutes'
             WHEN severity IN ('高优','高危') THEN interval '30 minutes' ELSE interval '120 minutes' END),
    resolve_deadline_at = coalesce(resolve_deadline_at, created_at +
        CASE WHEN severity='紧急' THEN interval '4 hours'
             WHEN severity IN ('高优','高危') THEN interval '8 hours' ELSE interval '24 hours' END)
WHERE response_deadline_at IS NULL OR resolve_deadline_at IS NULL;

-- 历史工单只采用可核实的回复时间，不推测受理时间。
UPDATE srv_tickets_400 t SET first_responded_at = r.first_reply
FROM (SELECT ticket_id, min(created_at) AS first_reply FROM srv_ticket_wecom_replies
      WHERE push_status='已回推' GROUP BY ticket_id) r
WHERE t.id=r.ticket_id AND t.first_responded_at IS NULL;
