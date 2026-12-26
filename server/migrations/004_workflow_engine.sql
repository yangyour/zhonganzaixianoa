CREATE TABLE IF NOT EXISTS wf_templates (
    code text PRIMARY KEY, name text NOT NULL, category text NOT NULL,
    description text NOT NULL, sla_hours int NOT NULL CHECK (sla_hours > 0),
    nodes_json jsonb NOT NULL CHECK (jsonb_typeof(nodes_json) = 'array'),
    is_hot boolean NOT NULL DEFAULT false, sort_order int NOT NULL,
    feature_key text NOT NULL
);

CREATE TABLE IF NOT EXISTS wf_instances (
    id text PRIMARY KEY, instance_no text NOT NULL UNIQUE,
    template_code text NOT NULL REFERENCES wf_templates(code), template_name text NOT NULL,
    title text NOT NULL, initiator_id text NOT NULL, initiator_name text NOT NULL, dept_name text NOT NULL,
    status text NOT NULL CHECK (status IN ('RUNNING','APPROVED','REJECTED','WITHDRAWN','CANCELLED')),
    current_node_index int NOT NULL, nodes_json jsonb NOT NULL,
    form_data jsonb NOT NULL DEFAULT '{}', amount numeric(18,2) NOT NULL DEFAULT 0,
    related_biz_type text NOT NULL DEFAULT '', related_biz_id text NOT NULL DEFAULT '',
    sla_deadline timestamptz NOT NULL, version int NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (current_node_index >= 0 AND current_node_index < jsonb_array_length(nodes_json))
);
CREATE INDEX IF NOT EXISTS wf_instances_owner ON wf_instances(initiator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS wf_instances_template ON wf_instances(template_code, created_at DESC);

CREATE TABLE IF NOT EXISTS wf_tasks (
    id text PRIMARY KEY, instance_id text NOT NULL REFERENCES wf_instances(id),
    node_index int NOT NULL, node_name text NOT NULL, assignee_id text NOT NULL, assignee_name text NOT NULL,
    task_type text NOT NULL CHECK (task_type IN ('APPROVE','CC')),
    state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','DONE','CANCELLED')),
    result text NOT NULL DEFAULT '待处理', comment text NOT NULL DEFAULT '',
    is_read boolean NOT NULL DEFAULT false, delegated_from text NOT NULL DEFAULT '',
    idempotency_key text NOT NULL DEFAULT '', version int NOT NULL DEFAULT 1,
    acted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((state IN ('PENDING','CANCELLED') AND result = '待处理') OR
           (state = 'DONE' AND ((task_type = 'CC' AND result = '已阅' AND is_read) OR
            (task_type = 'APPROVE' AND result IN ('同意','驳回','转办')))))
);
CREATE INDEX IF NOT EXISTS wf_tasks_inbox ON wf_tasks(assignee_id, state, task_type, created_at DESC);
CREATE INDEX IF NOT EXISTS wf_tasks_node ON wf_tasks(instance_id, node_index, state);

CREATE TABLE IF NOT EXISTS wf_approval_logs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    instance_id text NOT NULL REFERENCES wf_instances(id), task_id text REFERENCES wf_tasks(id),
    node_index int NOT NULL, actor_id text NOT NULL, actor_name text NOT NULL,
    action text NOT NULL, comment text NOT NULL DEFAULT '', target_id text NOT NULL DEFAULT '',
    target_name text NOT NULL DEFAULT '', idempotency_key text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS wf_logs_timeline ON wf_approval_logs(instance_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS wf_logs_replay ON wf_approval_logs(task_id, idempotency_key)
    WHERE idempotency_key <> '';
CREATE UNIQUE INDEX IF NOT EXISTS wf_logs_start ON wf_approval_logs(instance_id) WHERE action = 'start';
CREATE OR REPLACE FUNCTION wf_keep_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Workflow approval history is append-only';
END;
$$;
CREATE OR REPLACE TRIGGER wf_history_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON wf_approval_logs
    FOR EACH STATEMENT EXECUTE FUNCTION wf_keep_history();

CREATE TABLE IF NOT EXISTS wf_delegations (
    id text PRIMARY KEY, delegator_id text NOT NULL, delegator_name text NOT NULL,
    delegatee_id text NOT NULL, delegatee_name text NOT NULL, delegation_type text NOT NULL,
    scope_templates jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(scope_templates) = 'array'),
    start_date date NOT NULL, end_date date NOT NULL, active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (start_date <= end_date AND delegator_id <> delegatee_id)
);
CREATE INDEX IF NOT EXISTS wf_delegations_owner ON wf_delegations(delegator_id, delegatee_id) WHERE active;

CREATE TABLE IF NOT EXISTS wf_writeback_events (
    instance_id text PRIMARY KEY REFERENCES wf_instances(id), payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz
);

-- 业务规格中的 33 条正式模板。时限按前端平均天数换算为整小时。
WITH catalog(code,name,category,description,sla_hours,is_hot,sort_order,feature_key,first_label) AS (
    VALUES
        ('wf_info_release','信息发布','协同办公','发布公司公告、制度规范、知识库文档及案例集审批',12,true,1,'synergy.portal','行政与总经办审批'),
        ('wf_expense','费用报销','协同办公','差旅、招待、项目实施及日常办公费用明细报销审批',43,true,2,'synergy.expense','部门负责人审批'),
        ('wf_followup','业务跟进','协同办公','重点客户与商机跟进记录归档及协同抄送',10,false,3,'synergy.dailyReport','客户跟进复核'),
        ('wf_work_report','工作报告','协同办公','员工日报/阶段工作总结提报与主管批阅',12,false,4,'synergy.dailyReport','主管批阅'),
        ('wf_training','业务培训流程','协同办公','内外部技术/产品培训计划立项与讲师课时确认',29,false,5,'synergy.expense','培训计划审批'),
        ('wf_task','工单任务流程','协同办公','跨部门售前支持、实施协同等任务工单分派与闭环',24,false,6,'synergy.expense','工单分派审核'),
        ('wf_weekly','周报流程','协同办公','部门及个人周工作进展与下周重点计划汇总审批',12,false,7,'synergy.dailyReport','周报批阅'),
        ('wf_asset','交付资产登记','客户档案','客户现场设备资产台账入库登记与 SN 码变更审核',24,false,8,'basics.asset','资产登记复核'),
        ('wf_client_apply','客户归属与调拨申请','客户档案','客户归属权认领、跨销售接口人调拨及等级变更审批',36,true,9,'basics.customerOp','运营主管审批'),
        ('wf_price_approval','项目价格审批','销售管理','项目特价折扣、成本利润测算及原厂授权价评审',29,true,10,'sales.priceApproval','总经理特价终审'),
        ('wf_sales_contract','销售合同','商务管理','销售合同签约、商务/法务会签、产品清单与账期电子用印',58,true,11,'commerce.salesContract','商务审批'),
        ('wf_purchase_contract','采购合同','商务管理','原厂/总代设备采购订单审批与付款节点确认',38,true,12,'commerce.purchase','商务审核'),
        ('wf_sales_loan','销售借测申请','商务管理','客户 POC 测试设备借用申请、备货出库与到期归还跟踪',36,false,13,'commerce.loan','借测风险评估'),
        ('wf_purchase_loan','采购借测流程','商务管理','向原厂或总代申请样机/测试设备借调流程',48,false,14,'commerce.loan','借测备货审核'),
        ('wf_stock_in','入库单业务流程','商务管理','采购到货验收入库、序列号核对及库位登记',19,false,15,'commerce.purchase','仓管验收'),
        ('wf_stock_out','出库业务流','商务管理','销售发货与项目领料出库放行审批',19,false,16,'commerce.purchase','仓管与商务放行'),
        ('wf_sales_return','销售退还','商务管理','客户退换货申请、质检复核与冲红结算审批',60,false,17,'commerce.purchase','退货质检复核'),
        ('wf_sales_purchase_return','销售采购退还','商务管理','销采联动退货与上游供应商退换货同步处理',72,false,18,'commerce.purchase','销采退货复核'),
        ('wf_receipt_flow','收付款流水登记','商务管理','银行对公回款/付款流水登记与合同认领',12,false,19,'commerce.finance','财务登记复核'),
        ('wf_receipt_check','收款核销审批','商务管理','销售合同应收账款回款匹配与核销入账确认',19,false,20,'commerce.finance','财务复核'),
        ('wf_pay_check','付款核销流程','商务管理','采购应付账款及预付款发票核销冲账',24,false,21,'commerce.finance','付款核销复核'),
        ('wf_pay_apply','对公付款申请','商务管理','供应商货款、服务分包及大额对公支付审批',34,true,22,'commerce.finance','财务复核与领导批签'),
        ('wf_cheque','支票流程管理','商务管理','银行支票领用、签发登记与作废/核销管理',24,false,23,'commerce.finance','支票签发审核'),
        ('wf_renew','维保续费立项','经营管理','老客户维保/软件订阅续费立项与商机转化审批',36,false,24,'operation.renewal','续费报价审批'),
        ('wf_renew_change','续费变更申请','经营管理','续费服务期限、金额或覆盖设备范围变更审批',29,false,25,'operation.renewal','续费变更审核'),
        ('wf_project_merge','项目合并申请','经营管理','同客户关联子项目合并统一核算与管理审批',36,false,26,'operation.renewal','合并核算复核'),
        ('wf_client_op','存量客户经营立项','经营管理','重点存量客户二次挖掘与季度经营计划立项',24,false,27,'operation.brandMatrix','经营计划审批'),
        ('wf_delivery','PMP 项目交付流程','交付服务','合同交付立项、实施派单、验收签收与归档闭环',84,true,28,'consign.pmpDelivery','交付复核确认'),
        ('wf_test','POC 项目测试流程','交付服务','POC 测试方案评审、工程师派单与测试报告确认',48,false,29,'consign.pmpDelivery','测试方案评审'),
        ('wf_400','400 售后工单处理','交付服务','客户 400 售后故障报修、SLA 响应升级与解决确认',14,true,30,'consign.ticket400','SLA 升级复核'),
        ('wf_inspection','客户健康巡检流程','交付服务','定期现场/远程健康巡检排期与巡检报告提交',29,false,31,'consign.ticket400','巡检安排审核'),
        ('wf_review','客户评价','交付服务','交付与售后完成后五维度满意度回访评分归档',12,false,32,'consign.pmpDelivery','回访复核'),
        ('wf_kpi','KPI 绩效考核确认','目标分析','月度/季度 KPI 指标设定、行为实绩核验与上级评分审批',48,false,33,'kpi.builder','分管领导审核')
), routes AS (
    SELECT *, CASE WHEN code = 'wf_sales_contract' THEN
    '[
      {"label":"开始","role":"系统触发","type":"START"},
      {"label":"填写申请单","role":"销售负责人","type":"SUBMIT"},
      {"label":"商务审批","role":"商务专员/会签","type":"APPROVE","assignees":[{"id":"user:admin","name":"向望俊"},{"id":"user:wusq","name":"吴思琪"}]},
      {"label":"商务主管审批","role":"商务总监","type":"APPROVE","assignees":[{"id":"user:chenzy","name":"陈志远"}]},
      {"label":"传阅相关参与人","role":"售前/交付","type":"CC","assignees":[{"id":"user:lijh","name":"李嘉豪"},{"id":"user:wanghy","name":"王海洋"}]},
      {"label":"支票与用印管理","role":"财务/法务","type":"APPROVE","assignees":[{"id":"user:wusq","name":"吴思琪"}]},
      {"label":"结束","role":"归档生效","type":"END"}
    ]'::jsonb ELSE
    jsonb_build_array(
      '{"label":"开始","role":"系统","type":"START"}'::jsonb,
      '{"label":"提交申请","role":"发起人","type":"SUBMIT"}'::jsonb,
      jsonb_build_object('label',first_label,'role','当前审批','type','APPROVE',
                         'assignees','[{"id":"user:admin","name":"向望俊"}]'::jsonb),
      '{"label":"分管领导复核","role":"管理层","type":"APPROVE","assignees":[{"id":"user:chenzy","name":"陈志远"}]}'::jsonb,
      '{"label":"归档结束","role":"系统","type":"END"}'::jsonb
    ) END AS nodes_json FROM catalog
)
INSERT INTO wf_templates(code,name,category,description,sla_hours,is_hot,sort_order,feature_key,nodes_json)
SELECT code,name,category,description,sla_hours,is_hot,sort_order,feature_key,nodes_json FROM routes
ON CONFLICT DO NOTHING;

-- 只给本次新插入的实例建任务和轨迹，重跑不会恢复已处理的待办。
WITH sample(doc_no,code,title,owner_id,owner_name,dept,amount,kind,age_hours) AS (
    VALUES
        ('XSHT-202612-0194','wf_sales_contract','深圳华强智造集团数据中心核心网络扩容销售合同','user:chenzy','陈志远','销售一部',1865000,'todo',100),
        ('JGSP-202612-0182','wf_price_approval','比亚迪精密制造终端安全加密项目价格审批','user:wanghy','王海洋','大客户销售部',928000,'todo',3),
        ('FYBX-202612-0412','wf_expense','向望俊审批-华南区Q4重点客户拜访及项目差旅费用报销','user:lijh','李嘉豪','技术售前部',14680,'todo',5),
        ('XSJC-202612-0044','wf_sales_loan','深信服超融合 HCI 一体机 POC 销售借测申请','user:fangm','方明','销售一部',380000,'todo',7),
        ('FKSQ-202612-0089','wf_pay_apply','神州数码华为核心设备首批货款付款申请','user:zhangm','张敏','商务采购部',642000,'todo',9),
        ('XMJF-202612-0136','wf_delivery','迈瑞医疗零信任 SDP 安全接入项目交付验收审批','user:zhaojg','赵建国','交付工程部',540000,'todo',11),
        ('CGHT-202612-0068','wf_purchase_contract','深信服全网行为管理及态势感知采购合同','user:zhangm','张敏','商务采购部',486000,'todo',13),
        ('GD400-202612-0108','wf_400','广发证券分支机构防火墙 HA 切换异常 400 问题升级处理','user:hezw','何志伟','售后服务中心',0,'todo',15),
        ('XFLC-202612-0051','wf_renew','中集集团 2027 年度核心网络安全维保续费流程','user:wusq','吴思琪','客户经营部',312000,'todo',17),
        ('KHSQ-202612-0033','wf_client_apply','顺丰科技客户接口人变更及明星客户升级申请','user:chenzy','陈志远','销售一部',0,'todo',19),
        ('SKHX-202612-0077','wf_receipt_check','腾讯音乐娱乐集团二期尾款收款核销审批','user:sunxm','孙晓梅','财务部',420000,'todo',21),
        ('JXKH-2026Q4-019','wf_kpi','销售一部 2026 年 Q4 绩效考核指标拟定审批','user:chenzy','陈志远','销售一部',0,'todo',23),
        ('CKYW-202612-0095','wf_stock_out','文亭态势感知一体机项目发货出库业务流','user:linwq','林婉晴','商务部',298000,'todo',25),
        ('XXFB-202612-0028','wf_info_release','关于发布《2027年度战略产品销售激励与回款考核办法》的信息发布审批','user:zhouyt','周雅婷','综合管理部',0,'todo',27),
        ('XSHT-202612-0188','wf_sales_contract','传阅：欣旺达电子园区无线 Wi-Fi 7 覆盖销售合同已归档','user:wanghy','王海洋','大客户销售部',1120000,'unread',29),
        ('KHXJ-202612-0061','wf_inspection','传阅：平安科技数据中心 Q4 现场健康巡检报告','user:hezw','何志伟','售后服务中心',0,'unread',31),
        ('XXFB-202612-0024','wf_info_release','传阅：2026年Q4战略产品（华为/深信服/IPG）签约榜通报','user:zhouyt','周雅婷','综合管理部',0,'unread',33),
        ('KHPJ-202612-0042','wf_review','传阅：大族激光项目交付满意度 5.0 满分客户评价通知','user:zhaojg','赵建国','交付工程部',0,'unread',35),
        ('SKLS-202612-0211','wf_receipt_flow','传阅：立讯精密工业二期项目首付款 78.6 万元已到账','user:sunxm','孙晓梅','财务部',786000,'read',37),
        ('JGSP-202612-0175','wf_price_approval','南方电网数字研究院零信任安全网关项目价格审批','user:chenzy','陈志远','销售一部',1450000,'finished',39)
), inserted AS (
    INSERT INTO wf_instances(id,instance_no,template_code,template_name,title,initiator_id,initiator_name,
        dept_name,status,current_node_index,nodes_json,form_data,amount,sla_deadline,created_at)
    SELECT 'demo-'||doc_no,doc_no,t.code,t.name,title,owner_id,owner_name,dept,
        CASE WHEN kind='todo' THEN 'RUNNING' ELSE 'APPROVED' END,
        CASE WHEN kind='todo' THEN 2 ELSE jsonb_array_length(t.nodes_json)-1 END,
        t.nodes_json,jsonb_build_object('docNo',doc_no,'subject',title),amount,
        now() + make_interval(hours=>t.sla_hours-age_hours),now()-make_interval(hours=>age_hours)
    FROM sample JOIN wf_templates t USING(code)
    ON CONFLICT DO NOTHING RETURNING *
), started AS (
    INSERT INTO wf_approval_logs(instance_id,node_index,actor_id,actor_name,action,created_at)
    SELECT id,1,initiator_id,initiator_name,'start',created_at FROM inserted
), tasks AS (
    INSERT INTO wf_tasks(id,instance_id,node_index,node_name,assignee_id,assignee_name,
        task_type,state,result,is_read,acted_at,created_at)
    SELECT i.id||'-'||n.idx||'-'||regexp_replace(a.person->>'id','^user:',''),i.id,n.idx-1,n.node->>'label',
        a.person->>'id',a.person->>'name',n.node->>'type',
        CASE WHEN i.status='RUNNING' OR n.node->>'type'='CC' THEN 'PENDING' ELSE 'DONE' END,
        CASE WHEN i.status='RUNNING' OR n.node->>'type'='CC' THEN '待处理' ELSE '同意' END,
        false,CASE WHEN i.status='APPROVED' AND n.node->>'type'='APPROVE' THEN i.created_at + n.idx * interval '1 hour' END,
        i.created_at + (n.idx-3) * interval '1 hour'
    FROM inserted i CROSS JOIN LATERAL jsonb_array_elements(i.nodes_json) WITH ORDINALITY n(node,idx)
    CROSS JOIN LATERAL jsonb_array_elements(n.node->'assignees') a(person)
    WHERE n.idx-1 <= i.current_node_index
    UNION ALL
    SELECT i.id||'-cc',i.id,i.current_node_index,'归档传阅','user:admin','向望俊','CC',
        CASE WHEN s.kind='read' THEN 'DONE' ELSE 'PENDING' END,
        CASE WHEN s.kind='read' THEN '已阅' ELSE '待处理' END,s.kind='read',
        CASE WHEN s.kind='read' THEN i.created_at + interval '8 hours' END,i.created_at + interval '7 hours'
    FROM inserted i JOIN sample s ON i.instance_no=s.doc_no WHERE s.kind IN ('read','unread')
    RETURNING *
)
INSERT INTO wf_approval_logs(instance_id,task_id,node_index,actor_id,actor_name,action,created_at)
SELECT instance_id,id,node_index,assignee_id,assignee_name,
       CASE WHEN task_type='CC' THEN 'read' ELSE 'approve' END,acted_at
FROM tasks WHERE state='DONE' ORDER BY acted_at;
