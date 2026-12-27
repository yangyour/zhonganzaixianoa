CREATE TABLE IF NOT EXISTS com_contract_redline_reviews (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'default',
    contract_id TEXT NOT NULL REFERENCES com_sales_contracts(id) ON DELETE CASCADE,
    draft_file_name TEXT NOT NULL DEFAULT '',
    draft_file_key TEXT NOT NULL DEFAULT '',
    overall_risk_level VARCHAR(16) NOT NULL CHECK (overall_risk_level IN ('high','medium','low')),
    high_risk_count INT NOT NULL DEFAULT 0,
    medium_risk_count INT NOT NULL DEFAULT 0,
    findings_json JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(findings_json) = 'array'),
    auto_checklist JSONB NOT NULL DEFAULT '{}'::jsonb,
    human_ack_note TEXT NOT NULL DEFAULT '',
    acknowledged_by TEXT NOT NULL DEFAULT '',
    acknowledged_at TIMESTAMPTZ,
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_contract_redlines_cid ON com_contract_redline_reviews (tenant_id, contract_id, created_at DESC);

INSERT INTO sys_business_rule_sets (rule_key, rule_name, payload)
SELECT k, '非标合同法务红线', $rules$
{
  "requireReviewBeforeCustomSeal": false,
  "maxLiabilityCapPct": 20,
  "defaultSilentAcceptDays": 15,
  "rules": [
    {"code":"BACK_TO_BACK_PAY","name":"背靠背付款陷阱","severity":"high","keywords":["收到业主","收到最终业主","收到第三方","收到最终用户","最终用户付款后","背靠背","上级拨款后"],"suggestion":"建议修改为明确固定账期（如到货/终验合格后 15 个工作日内付款），删除以第三方付款为前提的条件。"},
    {"code":"NO_SILENT_ACCEPT","name":"缺乏默示验收兜底","severity":"high","keywords":["验收","终验"],"mustAlsoContain":["视为验收","视为通过验收","视为终验","视为通过终验"],"suggestion":"建议补充：『甲方应在收到乙方验收申请后 15 个工作日内组织验收，逾期未验收且未提出书面实质性异议的，视为验收合格。』"},
    {"code":"UNLIMITED_PENALTY","name":"违约金或赔偿无上限","severity":"high","keywords":["违约金","赔偿无上限","全部损失","一切连带责任","双倍赔偿","千分之五"],"mustAlsoContain":["不超过合同总额","不超过合同金额","上限为合同","累计不超过","以合同总额为限"],"suggestion":"建议增加责任封顶条款：『任何一方因本合同承担的累计违约金及赔偿总额不超过本合同已收款项（或合同总额的 10%~20%）。』"},
    {"code":"SECURITY_SLA_UNBOUNDED","name":"网络安全零事故绝对担保","severity":"medium","keywords":["确保绝对安全","无限网络安全","数据泄露由乙方承担全部责任","杜绝一切黑客","任何安全事件均由乙方"],"suggestion":"建议界定安全责任边界为『在所供软硬件产品功能规格与约定托管服务范围内尽到行业专业勤勉义务，不含第三方零日漏洞或甲方弱口令违规操作』。"},
    {"code":"IP_OWNERSHIP_TRAP","name":"原厂商业软件知识产权转移","severity":"high","keywords":["全部知识产权归甲方","知识产权归甲方","知识产权转移给甲方","知识产权转让给甲方","源代码移交甲方"],"suggestion":"建议明确：『第三方原厂标准软硬件及乙方既有工具的知识产权仍归原权利人所有，甲方获得约定范围内的使用许可。』"},
    {"code":"ONSITE_SCOPE_CREEP","name":"无边界免费驻场要求","severity":"medium","keywords":["随时派员驻场","无限期免费驻场","免费驻场","免费提供长期驻场"],"suggestion":"建议明确现场支持人天上限或响应级别，超出约定人天按标准人天单价另行签署增补协议。"},
    {"code":"JURISDICTION_CHECK","name":"异地诉讼/仲裁管辖","severity":"low","keywords":["甲方所在地人民法院","仲裁委员会"],"suggestion":"关注异地维权成本，大额合同优先协商原告所在地或深圳仲裁机构管辖。"},
    {"code":"INVOICE_BEFORE_ACCEPT","name":"先开全额专票且无付款期限","severity":"medium","keywords":["先开具全额增值税专用发票","先开全额专票","先开具全额发票"],"suggestion":"建议按付款里程碑分期等额开票，并明确甲方收票后不超过 15 个工作日完成支付。"}
  ]
}
$rules$::jsonb FROM (VALUES ('legal_redlines'),('legal_redlines_seed')) AS seeds(k)
ON CONFLICT (rule_key) DO NOTHING;
