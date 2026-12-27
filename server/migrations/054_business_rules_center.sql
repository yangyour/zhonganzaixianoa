CREATE TABLE IF NOT EXISTS sys_business_rule_sets (
    rule_key text PRIMARY KEY, rule_name text NOT NULL DEFAULT '',
    payload jsonb NOT NULL DEFAULT '{}', version int NOT NULL DEFAULT 1,
    updated_by text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO sys_business_rule_sets(rule_key,rule_name,payload) VALUES
('pricing','报价规则','{
    "defaultMarginRedlinePct":18,"specialDiscountThresholdPct":80,
    "defaultTaxRate":13,"taxRateOptions":[13,9,6,0],"requireVoucherForSpecial":true,
    "businessTypeOptions":["自产","过单"],
    "serviceTypeOptions":["我司服务","原厂服务","总代服务","第三方服务","无服务"],
    "paymentTermPresets":["30%预付/60%到货/10%验收","货到30天全款","100%预付"]
}'),
('commerce','商务财务','{
    "overdueWarningDays":7,"purchaseOverdueWarningDays":7,"defaultInvoiceType":"数电专票 13%",
    "invoiceTypeOptions":[{"label":"数电专票 13%","taxRate":13},{"label":"数电专票 6%","taxRate":6},{"label":"数电普票 13%","taxRate":13},{"label":"数电普票 6%","taxRate":6},{"label":"免税发票 0%","taxRate":0}],
    "warehouseOptions":["深圳总部主仓","华东分仓","项目直发仓"],"warrantyYearOptions":[1,2,3,5]
}'),
('crm','客户与渠道','{
    "customerSilenceDays":30,"leadRecycleDays":30,"channelInactiveWarnDays":14,
    "channelRebateRates":[
        {"level":"金牌总代","rebatePct":6,"defaultTargetWan":1200,"creditDays":60},
        {"level":"核心银牌","rebatePct":5,"defaultTargetWan":600,"creditDays":30},
        {"level":"认证伙伴","rebatePct":4,"defaultTargetWan":100,"creditDays":15}
    ]
}') ON CONFLICT DO NOTHING;

-- 009 使用产品线和品牌联合主键。保留唯一性和原有比例约束，另加稳定的接口 ID。
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='sys_margin_redlines'::regclass
               AND attname='redline_rate' AND NOT attisdropped) THEN
        ALTER TABLE sys_margin_redlines RENAME COLUMN redline_rate TO min_margin_rate;
    END IF;
END $$;
ALTER TABLE sys_margin_redlines
    ADD COLUMN IF NOT EXISTS id text NOT NULL DEFAULT gen_random_uuid()::text,
    ADD COLUMN IF NOT EXISTS enabled boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS remark text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX IF NOT EXISTS sys_margin_redlines_id ON sys_margin_redlines(id);

CREATE TABLE IF NOT EXISTS sys_numbering_rules (
    biz_type text PRIMARY KEY, biz_name text NOT NULL, prefix text NOT NULL,
    date_format text NOT NULL DEFAULT 'YYYYMMDD', separator text NOT NULL DEFAULT '-',
    seq_digits int NOT NULL DEFAULT 8, updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO sys_numbering_rules(biz_type,biz_name,prefix,date_format,separator) VALUES
('sales_contract','销售合同','ZA-XS','YYYYMMDD','-'),('purchase_contract','采购合同','ZA-CG','YYYYMMDD','-'),
('renewal_contract','续费合同','ZA-XF','YYYYMMDD','-'),('price_approval','价格审批','JGSP','YYYYMM','-'),
('delivery_order','交付单','JF','YYYYMMDD','-'),('test_order','测试单','CS','YYYYMMDD','-'),
('ticket_400','400 工单','GD400','YYYYMMDD','-'),('workflow','审批流程','WF','YYYYMMDD','-'),('employee_no','员工工号','ZA','NONE','')
ON CONFLICT DO NOTHING;

-- 按实际编号前缀（含日期和分隔符）分配流水号，事务回滚不占号。
CREATE TABLE IF NOT EXISTS sys_numbering_counters (
    stem text PRIMARY KEY, last_value bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS sys_contract_templates (
    id text PRIMARY KEY, code text NOT NULL UNIQUE, name text NOT NULL,
    template_type text NOT NULL DEFAULT 'sales', is_default boolean NOT NULL DEFAULT false,
    enabled boolean NOT NULL DEFAULT true, company_name text NOT NULL,
    tax_no text NOT NULL DEFAULT '', bank_name text NOT NULL DEFAULT '', bank_account text NOT NULL DEFAULT '',
    seal_text text NOT NULL DEFAULT '', seal_code text NOT NULL DEFAULT '',
    payment_milestones jsonb NOT NULL DEFAULT '[]', clauses jsonb NOT NULL DEFAULT '[]',
    updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO sys_contract_templates
(id,code,name,template_type,is_default,company_name,tax_no,bank_name,bank_account,seal_text,seal_code,payment_milestones,clauses)
VALUES
('sales','sales','产品销售制式合同','sales',true,'深圳市众安信息技术有限公司','91440300MA5D88291X',
 '招商银行深圳高新园支行','7559 3218 0910 801','合同专用章','4403052026008912',
 '[{"name":"首付款","ratio":30,"trigger":"合同生效后五个工作日内"},
   {"name":"到货款","ratio":60,"trigger":"设备签收后十个工作日内"},
   {"name":"尾款","ratio":10,"trigger":"终验合格并收到全额发票后"}]',
 '[{"title":"交付与验收","content":"乙方按约定工期供货、上架调试并移交验收文档，甲方核对设备清单并签收。"},
   {"title":"质保服务","content":"质保期内乙方提供全天候热线响应、故障备件置换及定期巡检。"},
   {"title":"保密与生效","content":"双方对价格、网络拓扑及业务信息保密。合同自双方盖章或电子用印之日起生效。"}]'),
('service','service','技术维保服务合同','service',true,'深圳市众安信息技术有限公司','91440300MA5D88291X',
 '招商银行深圳高新园支行','7559 3218 0910 801','合同专用章','4403052026008913',
 '[{"name":"启动款","ratio":50,"trigger":"合同生效并确认服务清单后"},
   {"name":"中期巡检款","ratio":30,"trigger":"完成半年度巡检并提交报告后"},
   {"name":"验收款","ratio":20,"trigger":"服务期满并签署验收报告后"}]',
 '[{"title":"服务范围","content":"乙方按设备清单提供故障诊断、远程支持、现场维护及定期巡检。"},
   {"title":"服务验收","content":"乙方按期提交工单记录和巡检报告，服务期满后由甲方核验并签署验收报告。"},
   {"title":"保密与生效","content":"乙方对服务中接触的系统和客户数据保密。合同自双方盖章或电子用印之日起生效。"}]')
ON CONFLICT DO NOTHING;

CREATE UNIQUE INDEX IF NOT EXISTS sys_contract_templates_default ON sys_contract_templates(template_type) WHERE is_default;

-- 签章后保留当时的印章编号，避免模板变更影响历史合同。
ALTER TABLE IF EXISTS com_sales_contracts ADD COLUMN IF NOT EXISTS seal_code text NOT NULL DEFAULT '';
ALTER TABLE IF EXISTS com_sales_contracts ADD COLUMN IF NOT EXISTS sealed_template_snapshot jsonb;

-- 只在首次扩列时设置战略品牌，重跑不覆盖管理员的选择。
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='sys_upstream_vendors'::regclass
                   AND attname='is_strategic' AND NOT attisdropped) THEN
        ALTER TABLE sys_upstream_vendors ADD COLUMN IF NOT EXISTS is_strategic boolean NOT NULL DEFAULT false;
        UPDATE sys_upstream_vendors SET is_strategic=true
        WHERE vendor_code IN ('sangfor','huawei','chaitin','anheng','ipguard');
    END IF;
END $$;
ALTER TABLE sys_upstream_vendors ADD COLUMN IF NOT EXISTS enabled boolean NOT NULL DEFAULT true;
