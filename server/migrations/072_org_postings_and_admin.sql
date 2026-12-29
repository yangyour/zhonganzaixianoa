-- 主岗沿用原账号，原有部门按代理商（直客）体系保留。
ALTER TABLE sys_depts ADD COLUMN IF NOT EXISTS org_mode text NOT NULL DEFAULT 'reseller'
    CHECK (org_mode IN ('reseller','distributor'));

CREATE TABLE IF NOT EXISTS sys_org_secondary_postings (
    tenant_id text NOT NULL DEFAULT current_oa_tenant_id(),
    user_id text PRIMARY KEY REFERENCES sys_users(id) ON DELETE CASCADE,
    dept_id text NOT NULL REFERENCES sys_depts(id),
    title text NOT NULL DEFAULT '',
    role_ids jsonb NOT NULL CHECK (jsonb_typeof(role_ids)='array'),
    manager_id text NOT NULL DEFAULT '',
    data_scope text NOT NULL CHECK (data_scope IN ('SELF_ONLY','BUSINESS_RELATED','DEPT_AND_SUB','ALL'))
);
CREATE INDEX IF NOT EXISTS sys_org_secondary_dept ON sys_org_secondary_postings(tenant_id,dept_id);
ALTER TABLE sys_org_secondary_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE sys_org_secondary_postings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS oa_tenant ON sys_org_secondary_postings;
CREATE POLICY oa_tenant ON sys_org_secondary_postings USING (tenant_id=current_oa_tenant_id()) WITH CHECK (tenant_id=current_oa_tenant_id());

CREATE TABLE IF NOT EXISTS sys_org_sharing_policies (
    tenant_id text PRIMARY KEY DEFAULT current_oa_tenant_id(),
    payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object')
);
ALTER TABLE sys_org_sharing_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE sys_org_sharing_policies FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS oa_tenant ON sys_org_sharing_policies;
CREATE POLICY oa_tenant ON sys_org_sharing_policies USING (tenant_id=current_oa_tenant_id()) WITH CHECK (tenant_id=current_oa_tenant_id());

-- 原有审批模板保留，新增模板采用当前组织中的售前经理、财务职员和商务经理角色。
INSERT INTO wf_templates (code,name,category,description,sla_hours,nodes_json,is_hot,sort_order,feature_key) VALUES
('wf_project_loan','项目设备借测审批','商务管理','设备借测申请、售前确认与押金核销',24,'[
 {"type":"START","id":"n-start","label":"开始"},
 {"type":"SUBMIT","id":"n-submit","label":"提交借测申请"},
 {"type":"APPROVE","id":"n-lead","label":"部门主管审批","assigneeType":"DEPT_LEAD","signMode":"OR","slaHours":8},
 {"type":"APPROVE","id":"n-presales","label":"售前方案确认","assigneeType":"ROLE","roleIds":["SYS251229094645828"],"signMode":"OR","slaHours":12},
 {"type":"APPROVE","id":"n-finance","label":"财务押金核销确认","assigneeType":"ROLE","roleIds":["role:finance"],"signMode":"OR","slaHours":12},
 {"type":"END","id":"n-end","label":"准予出库备货"}
]',true,32,'commerce.loan'),
('wf_channel_change','项目渠道变更审批','销售管理','项目渠道变更与归属核验',20,'[
 {"type":"START","id":"n-start","label":"开始"},
 {"type":"SUBMIT","id":"n-submit","label":"发起渠道变更"},
 {"type":"APPROVE","id":"n-lead","label":"区域主管审核","assigneeType":"DEPT_LEAD","signMode":"OR","slaHours":8},
 {"type":"APPROVE","id":"n-biz","label":"渠道管理部复核","assigneeType":"ROLE","roleIds":["SYS251229094802332"],"signMode":"AND","slaHours":12},
 {"type":"END","id":"n-end","label":"更新项目渠道"}
]',false,33,'basics.channel')
ON CONFLICT DO NOTHING;

WITH seeds(code,name,category,entries) AS (VALUES
 ('chn_coop_stage','渠道合作阶段','渠道档案',ARRAY['合作运营','合作孵化','合作项目','合作探索','成交过渠道','原厂渠道','未激活渠道','公海渠道']),
 ('chn_coop_level','渠道合作等级','渠道档案',ARRAY['原厂-钻石','原厂-铂金','众安-铂金','众安-金牌','金牌总代','核心银牌','认证伙伴']),
 ('chn_ops_tier','渠道运营分层','渠道档案',ARRAY['基本盘渠道','高价值渠道','待转化渠道','普通运营','普通渠道','公海渠道']),
 ('com_reject_reason','合同审批驳回细项','销售合同',ARRAY['税率修改','渠道更改','价格调整','项目类型','服务类型','业务归属','基础信息','付款方式','服务时间']),
 ('sal_biz_mode','商机业务类型','项目列表',ARRAY['自产','支撑','过单']),
 ('op_renewal_lost_type','续费输单原因','续费列表',ARRAY['价格偏高','切换竞品','客户停用设备','预算取消','原厂直签','渠道流失'])
), created AS (
 INSERT INTO sys_dictionaries(id,code,name,category)
 SELECT 'dict:'||code,code,name,category FROM seeds ON CONFLICT DO NOTHING RETURNING code
)
INSERT INTO sys_dictionary_items(id,dictionary_code,code,name,sort_order)
SELECT 'dict:'||s.code||':'||v.ord,s.code,v.label,v.label,v.ord
FROM created c JOIN seeds s ON s.code=c.code CROSS JOIN LATERAL unnest(s.entries) WITH ORDINALITY AS v(label,ord);

INSERT INTO sys_business_rule_sets(rule_key,rule_name,payload) VALUES ('sales_renewal_ops','销售与续费','{
  "weightedPoolWeights": {
    "mustWin": 90,
    "controllable": 60,
    "participate": 30,
    "lead": 10
  },
  "projectBizModes": [
    "自产",
    "支撑",
    "过单"
  ],
  "projectSourceModes": [
    "选型",
    "替换",
    "协同"
  ],
  "projectStaleWarnDays": 14,
  "enableUrgeNotify": true,
  "renewalExpiryWindows": [
    30,
    60,
    90,
    120
  ],
  "renewalAutoMailEnabled": true,
  "renewalAutoMailLeadDays": 90,
  "renewalStaleWarnDays": 14,
  "renewalStagePcts": {
    "coverage": 20,
    "quote": 50,
    "signed": 100
  },
  "renewalLostReasons": [
    "价格偏高",
    "切换竞品",
    "客户停用设备",
    "预算取消",
    "原厂直签",
    "渠道流失"
  ],
  "loanDefaultDays": 30,
  "loanOverdueWarnDays": 7,
  "loanDefaultDepositPct": 30,
  "loanRequirePresalesApproval": true,
  "testWorkorderStages": [
    {
      "code": "not_started",
      "label": "未开始",
      "slaDays": 2
    },
    {
      "code": "requirement",
      "label": "需求/方案确认",
      "slaDays": 3
    },
    {
      "code": "testing",
      "label": "技术测试",
      "slaDays": 10
    },
    {
      "code": "report",
      "label": "测试报告",
      "slaDays": 3
    },
    {
      "code": "review",
      "label": "测试复核",
      "slaDays": 2
    },
    {
      "code": "mail",
      "label": "邮件推送",
      "slaDays": 1
    },
    {
      "code": "done",
      "label": "完成",
      "slaDays": 0
    }
  ]
}') ON CONFLICT DO NOTHING;
INSERT INTO sys_business_rule_sets(rule_key,rule_name,payload) VALUES ('custom_fields','自定义字段','{
  "entities": {
    "customer": [
      {
        "id": "cf-cust-1",
        "key": "security_level",
        "label": "等保级别",
        "type": "select",
        "required": false,
        "showInTable": true,
        "enabled": true,
        "options": [
          "等保二级",
          "等保三级",
          "关基单位",
          "常规企业"
        ],
        "sortOrder": 1
      },
      {
        "id": "cf-cust-2",
        "key": "budget_cycle",
        "label": "年度预算窗口",
        "type": "select",
        "required": false,
        "showInTable": false,
        "enabled": true,
        "options": [
          "Q1 立项",
          "Q2 立项",
          "Q3 预算编制",
          "Q4 突击采购"
        ],
        "sortOrder": 2
      }
    ],
    "channel": [
      {
        "id": "cf-chn-1",
        "key": "core_region_coverage",
        "label": "重点覆盖地市",
        "type": "text",
        "required": false,
        "showInTable": true,
        "enabled": true,
        "placeholder": "如 深圳、东莞、惠州",
        "sortOrder": 1
      },
      {
        "id": "cf-chn-2",
        "key": "vendor_auth_code",
        "label": "原厂授权编号",
        "type": "text",
        "required": false,
        "showInTable": false,
        "enabled": true,
        "placeholder": "输入原厂伙伴识别码",
        "sortOrder": 2
      }
    ],
    "project": [
      {
        "id": "cf-proj-1",
        "key": "bid_platform",
        "label": "招采平台来源",
        "type": "select",
        "required": false,
        "showInTable": false,
        "enabled": true,
        "options": [
          "政采云",
          "深圳公共资源交易中心",
          "企业自采平台",
          "单一来源"
        ],
        "sortOrder": 1
      },
      {
        "id": "cf-proj-2",
        "key": "competitor_brand",
        "label": "主要竞争品牌",
        "type": "text",
        "required": false,
        "showInTable": true,
        "enabled": true,
        "placeholder": "如 奇安信 / 天融信 / 华三",
        "sortOrder": 2
      },
      {
        "id": "cf-proj-3",
        "key": "need_poc_loan",
        "label": "是否需要借测样机",
        "type": "switch",
        "required": false,
        "showInTable": false,
        "enabled": true,
        "sortOrder": 3
      }
    ],
    "contract": [
      {
        "id": "cf-con-1",
        "key": "customer_po_no",
        "label": "客户 PO 编号",
        "type": "text",
        "required": false,
        "showInTable": true,
        "enabled": true,
        "placeholder": "填写客户内部采购订单号",
        "sortOrder": 1
      },
      {
        "id": "cf-con-2",
        "key": "special_clause_note",
        "label": "特殊履约备注",
        "type": "textarea",
        "required": false,
        "showInTable": false,
        "enabled": true,
        "placeholder": "记录验收或质保补充约定",
        "sortOrder": 2
      }
    ],
    "loan": [
      {
        "id": "cf-loan-1",
        "key": "shipping_tracking_no",
        "label": "物流快递单号",
        "type": "text",
        "required": false,
        "showInTable": true,
        "enabled": true,
        "placeholder": "顺丰 / 德邦单号",
        "sortOrder": 1
      }
    ],
    "renewal": [
      {
        "id": "cf-ren-1",
        "key": "renew_decision_month",
        "label": "预计续费立项月份",
        "type": "date",
        "required": false,
        "showInTable": false,
        "enabled": true,
        "sortOrder": 1
      }
    ],
    "delivery": [
      {
        "id": "cf-del-1",
        "key": "onsite_contact_phone",
        "label": "机房现场联系人",
        "type": "text",
        "required": false,
        "showInTable": false,
        "enabled": true,
        "placeholder": "姓名及联系电话",
        "sortOrder": 1
      }
    ],
    "ticket": [
      {
        "id": "cf-tkt-1",
        "key": "affected_device_count",
        "label": "影响终端/设备数",
        "type": "number",
        "required": false,
        "showInTable": true,
        "enabled": true,
        "unit": "台",
        "sortOrder": 1
      }
    ]
  }
}') ON CONFLICT DO NOTHING;

-- 非默认租户只能从初始值开始配置，不能继承主企业后续修改的字段。
INSERT INTO sys_business_rule_sets(rule_key,rule_name,payload)
SELECT rule_key||'_seed',rule_name,payload FROM sys_business_rule_sets
WHERE rule_key IN ('sales_renewal_ops','custom_fields')
ON CONFLICT DO NOTHING;

-- 按记录创建时的组织隔离，保留既有租户策略与业务权限。
DO $$
DECLARE
    target text;
    flag text;
BEGIN
    FOR target,flag IN VALUES
        ('crm_customers','shareCustomers'),('bas_products','shareProducts'),
        ('bas_suppliers','shareSuppliers'),('ai_knowledge_entries','shareKnowledgeBase')
    LOOP
        IF NOT EXISTS (SELECT FROM pg_class WHERE relnamespace=current_schema()::regnamespace AND relname=target AND relkind='r') THEN CONTINUE; END IF;
        EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS owner_org_mode text NOT NULL DEFAULT ''reseller'' CHECK (owner_org_mode IN (''reseller'',''distributor''))',target);
        EXECUTE format($sql$ALTER TABLE %I ALTER COLUMN owner_org_mode SET DEFAULT coalesce(nullif(current_setting('app.current_org_mode',true),''),'reseller')$sql$,target);
        EXECUTE format('DROP POLICY IF EXISTS oa_org_sharing ON %I',target);
        EXECUTE format($sql$CREATE POLICY oa_org_sharing ON %I AS RESTRICTIVE
            USING (nullif(current_setting('app.current_org_mode',true),'') IS NULL
               OR owner_org_mode=current_setting('app.current_org_mode',true)
               OR coalesce((SELECT (payload->>%L)::boolean FROM sys_org_sharing_policies WHERE tenant_id=current_oa_tenant_id()),true))$sql$,target,flag);
    END LOOP;
END $$;

-- 后续节点由其他人处理，按发起时的组织查找审批人。
ALTER TABLE IF EXISTS wf_instances ADD COLUMN IF NOT EXISTS org_mode text NOT NULL DEFAULT '';
ALTER TABLE IF EXISTS wf_instances ALTER COLUMN org_mode SET DEFAULT coalesce(current_setting('app.current_org_mode',true),'');
