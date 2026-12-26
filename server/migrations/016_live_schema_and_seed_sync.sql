-- 016_live_schema_and_seed_sync.sql
-- 前向幂等同步：将 002~005 补丁同步到已运行过历史迁移的存量数据库，并补齐 HR 全周期档案/薪酬/测评与 AI 知识库演示种子。

-- 1. 商业套餐与开关：默认关闭渠道 (basics.channel) 与借测 (commerce.loan)
UPDATE sys_edition_config
SET enabled_features = jsonb_set(
        jsonb_set(enabled_features, '{basics.channel}', 'false'::jsonb, true),
        '{commerce.loan}', 'false'::jsonb, true
    ),
    updated_at = now()
WHERE id = 1;

-- 2. 组织、字典与子管理员增量字段同步（对应 003_org_dict_audit.sql 补丁）
ALTER TABLE sys_dictionaries
    ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE sys_sub_admins
    ADD COLUMN IF NOT EXISTS is_system boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'sys_users'::regclass AND conname = 'sys_users_org_status') THEN
        ALTER TABLE sys_users DROP CONSTRAINT sys_users_org_status;
    END IF;
    ALTER TABLE sys_users ADD CONSTRAINT sys_users_org_status CHECK (status IN ('active', 'disabled', 'resigned'));
EXCEPTION WHEN others THEN
    NULL;
END $$;

DELETE FROM sys_dictionary_items
WHERE dictionary_code = 'reason' AND name LIKE '测试%';

-- 3. 流程引擎文案清理、user: 前缀统一与管理员自发起流程种子（对应 004_workflow_engine.sql 补丁）
UPDATE wf_templates
SET description = '销售发货与项目领料出库放行审批'
WHERE code = 'wf_stock_out' AND description LIKE '%借测%';

-- 将已关闭借测模块的演示待办转为标准 POC 项目测试流程，保留不可变审批轨迹且消除「借测」残留
UPDATE wf_instances
SET template_code = 'wf_test',
    template_name = 'POC 项目测试流程',
    title = replace(title, '销售借测申请', 'POC 测试审批'),
    nodes_json = replace(nodes_json::text, '借测风险评估', '测试方案评审')::jsonb
WHERE template_code = 'wf_sales_loan';

UPDATE wf_tasks
SET node_name = '测试方案评审'
WHERE node_name LIKE '%借测%';

-- 统一组织与角色分组品牌名为「龙讯智算」
UPDATE sys_roles
SET group_name = replace(group_name, '龙讯智数', '龙讯智算')
WHERE group_name LIKE '%龙讯智数%';

-- 统一历史 wf_instances / wf_tasks 用户 ID 前缀（admin -> user:admin）
UPDATE wf_instances
SET initiator_id = 'user:' || initiator_id
WHERE initiator_id IN ('admin', 'chenzy', 'wanghy', 'fangm', 'lijh', 'sunxm', 'wusq', 'zhangm', 'zhaojg', 'hezw', 'linwq', 'zhouyt', 'liusy');

UPDATE wf_tasks
SET assignee_id = 'user:' || assignee_id
WHERE assignee_id IN ('admin', 'chenzy', 'wanghy', 'fangm', 'lijh', 'sunxm', 'wusq', 'zhangm', 'zhaojg', 'hezw', 'linwq', 'zhouyt', 'liusy');

-- 补齐管理员本人发起的流程实例，避免「我的流程」为空
INSERT INTO wf_instances (
    id, instance_no, template_code, template_name, title,
    initiator_id, initiator_name, dept_name, status, current_node_index,
    nodes_json, form_data, amount, sla_deadline, created_at
)
SELECT
    'wfi-admin-mine-01', 'XXFB-202612-0099', 'wf_info_release', '信息发布',
    '关于开展 2026 年 Q4 重点客户回款冲刺与项目终验专项督导的通知',
    'user:admin', '向望俊', '总经办 / 战略运营中心', 'RUNNING', 2,
    '[
      {"label":"开始","role":"系统","type":"START"},
      {"label":"提交申请","role":"发起人","type":"SUBMIT"},
      {"label":"综合部复核","role":"当前审批","type":"APPROVE","assignees":[{"id":"user:chenzy","name":"陈志远"}]},
      {"label":"归档结束","role":"系统","type":"END"}
    ]'::jsonb,
    '{"summary":"Q4 重点项目回款与终验督导专项发布"}'::jsonb,
    0, now() + interval '24 hours', now() - interval '6 hours'
WHERE NOT EXISTS (SELECT 1 FROM wf_instances WHERE id = 'wfi-admin-mine-01');

INSERT INTO wf_tasks (
    id, instance_id, node_index, node_name, assignee_id, assignee_name,
    task_type, state, result, is_read, created_at
)
SELECT
    'wfi-admin-mine-01-3-chenzy', 'wfi-admin-mine-01', 2, '综合部复核',
    'user:chenzy', '陈志远', 'APPROVE', 'PENDING', '待处理', false, now() - interval '6 hours'
WHERE EXISTS (SELECT 1 FROM wf_instances WHERE id = 'wfi-admin-mine-01')
  AND NOT EXISTS (SELECT 1 FROM wf_tasks WHERE id = 'wfi-admin-mine-01-3-chenzy');

-- 4. 协同办公门户公告、工作计划、业务培训与费用报销种子同步（对应 005_synergy_portal_reports.sql 补丁）
UPDATE syn_info_articles
SET summary = '公司年度销售签约与战略产品目标均已提前超额达成，现启动年终回款加速专项激励。',
    content = '各位同仁：

截至 2026 年 12 月 20 日，公司整体销售签约与华为、深信服、IPG 三大战略产品线均已提前超额达成年度目标，创历史新高！

年底最后两周请各销售团队、商务部及交付工程部紧密协同：
1. 已签署验收报告的项目请于 12 月 26 日前完成开票与回款催收；
2. 必赢池与可控池项目加快价格审批与用印进度；
3. 交付团队做好重点客户年度健康巡检与满意度回访。'
WHERE id = 'art-01' AND summary LIKE '%111.74%';

INSERT INTO syn_info_articles (id, category, title, author, target_audience, version, date, pinned, views, summary, content) VALUES
    ('art-09','公司案例集','【标杆案例】华强智造双活数据中心 100G 核心网无损升级复盘','赵建国（交付工程部）','全员共享','V1.2','2026-12-16',false,178,'采用华为 CE16800 M-LAG 双活架构实现 0 中断割接，园区产线业务吞吐提升 3.2 倍。','项目背景：华强智造多条产线 MES 与视觉质检系统并网扩容，原有万兆核心出现周期性微突发丢包。核心方案：规划双核心 M-LAG + 100G 无损以太网骨干，连续 4 小时夜间窗口零业务中断切换，客户终验评分 4.95 分。'),
    ('art-10','知识库','深信服 SDP 零信任网关与企业微信 SSO 对接部署排障手册','李嘉豪（技术售前部）','售前/交付/售后','V2.1','2026-12-12',false,204,'汇总企微 OAuth2 回调白名单、多分支路由分流与证书链校验 6 类高频现场排障清单。','1. 在企业微信管理后台配置可信域名与回调 URI；2. 内网研发代码仓与财务系统启用最小权限隧道；3. 割接前逐项确认 TLS1.3 证书链与高可用切换耗时小于 3 秒。'),
    ('art-11','公司案例集','【标杆案例】思乐数据 7×24 MSP 安全托管与企微极速闭环实践','何志伟（售后服务中心）','全员共享','V1.0','2026-12-11',false,156,'打通深信服边界告警与企微专属群工单联动，高危事件平均响应时长压缩至 18 分钟。','全年累计闭环 126 起安全事件，SLA 达标率 99.4%，带动次年维保及安全加固连续复购。')
ON CONFLICT DO NOTHING;

INSERT INTO syn_work_plans (id, owner_id, owner_name, dept_id, dept_name, title, content, progress, date) VALUES
    ('JH-202612-01','user:admin','向望俊','org-exec','总经办 / 战略运营中心','2026年12月重点大客户年终回款攻坚计划','统筹协调商务、财务与销售团队完成核心应收尾款催收与核销闭环。',82,'2026-12-01'),
    ('JH-202612-02','user:chenzy','陈志远','org-sales1','销售一部（政企与制造）','华为+深信服双战略产品线年底特价锁单计划','紧盯迈瑞医疗、比亚迪精密与华强智造三笔重点项目用印落地。',94,'2026-12-02'),
    ('JH-202612-03','user:wanghy','王海洋','org-sales1','销售一部（政企与制造）','迈瑞医疗零信任二期与比亚迪加密扩容冲刺签约','完成价格毛利评审、原厂特价函归档与 3-6-1 账期条款定稿。',88,'2026-12-03'),
    ('JH-202612-04','user:fangm','方明','org-sales1','销售一部（政企与制造）','元征科技与思乐数据边界安全定标及续保跟进','锁定决策链教练反馈，推进招标澄清与年底前合同走签。',75,'2026-12-04'),
    ('JH-202612-05','user:lijh','李嘉豪','org-presales','技术售前与解决方案部','Q4 重点大项目 POC 压测与零信任标杆方案沉淀','完成招商局港口双活压测验收并输出可复用零信任配置模板。',100,'2026-12-05'),
    ('JH-202612-06','user:sunxm','孙晓梅','org-commerce','商务与财务中心','Q4 应收核销与重点项目开票清收专项计划','按期完成 Q4 销售合同开票对账与上游采购付款排期。',79,'2026-12-06')
ON CONFLICT DO NOTHING;

INSERT INTO syn_business_trainings (id, owner_id, owner_name, dept_id, dept_name, date, type, topic, lecturer, assistant, attendees) VALUES
    ('PX-202612-01','user:lijh','李嘉豪','org-presales','技术售前与解决方案部','2026-12-04','产品技术','深信服 SDP 零信任 2.0 架构与竞品差异化打法','李嘉豪','周宇航','28人'),
    ('PX-202612-02','user:chenzy','陈志远','org-sales1','销售一部（政企与制造）','2026-12-10','销售方法论','C631S 赢单分析与大客户教练发展实战复盘','陈志远','王海洋','34人'),
    ('PX-202612-03','user:wanghy','王海洋','org-sales1','销售一部（政企与制造）','2026-12-15','行业方案','华为 CE16800 算力网络交换机报价避坑与特价报备','周宇航','李嘉豪','22人'),
    ('PX-202612-04','user:fangm','方明','org-sales1','销售一部（政企与制造）','2026-12-18','商务风控','销售合同 3-6-1 账期管控与毛利红线测算实操','孙晓梅','吴思琪','31人')
ON CONFLICT DO NOTHING;

INSERT INTO syn_expense_accounts (id, owner_id, owner_name, dept_id, dept_name, date, customer, category, amount, status, remark) VALUES
    ('BX-202612-01','user:wanghy','王海洋','org-sales1','销售一部（政企与制造）','2026-12-08','迈瑞医疗','项目差旅费',4860.00,'已打款','南京与武汉研发中心零信任方案评审差旅及交通住宿'),
    ('BX-202612-02','user:wanghy','王海洋','org-sales1','销售一部（政企与制造）','2026-12-16','比亚迪精密','客户招待费',3240.00,'已审批','年底终端加密扩容项目商务谈判客户接待'),
    ('BX-202612-03','user:fangm','方明','org-sales1','销售一部（政企与制造）','2026-12-12','思乐数据','POC测试费',5680.00,'已审批','海南核心网安全加固测试样机物流与现场保障'),
    ('BX-202612-04','user:lijh','李嘉豪','org-presales','技术售前与解决方案部','2026-12-19','招商局港口','交通住宿费',2920.00,'审批中','蛇口港区双活容灾压力测试现场支持')
ON CONFLICT DO NOTHING;

INSERT INTO syn_expense_items (account_id, line_no, category, amount, remark) VALUES
    ('BX-202612-01',1,'项目差旅费',4860.00,'往返机票及酒店住宿'),
    ('BX-202612-02',1,'客户招待费',3240.00,'项目商务接待餐费'),
    ('BX-202612-03',1,'POC测试费',5680.00,'样机运费与现场配件'),
    ('BX-202612-04',1,'交通住宿费',2920.00,'现场压测市内交通与加班餐补')
ON CONFLICT DO NOTHING;

-- 5. 轻量人事 7 大模块与 AI 知识库真实演示种子（严格基于已存在 sys_users 幂等写入）
DO $hrseed$
DECLARE
    u record;
    v_track text;
    v_salary numeric(14,2);
    v_grade text;
    v_score numeric(5,2);
    v_comp numeric(5,2);
    v_dims jsonb;
    v_idx int := 0;
BEGIN
    IF to_regclass('hr_employee_archives') IS NULL OR to_regclass('sys_users') IS NULL THEN
        RETURN;
    END IF;

    FOR u IN
        SELECT id, username, name, COALESCE(NULLIF(dept_id, ''), 'dept:sales-1') AS dept_id,
               COALESCE(NULLIF(title, ''), '核心骨干') AS title
        FROM sys_users
        WHERE status = 'active'
        ORDER BY id
    LOOP
        v_idx := v_idx + 1;
        v_track := CASE
            WHEN u.username IN ('lijh') THEN '售前方案'
            WHEN u.username IN ('sunxm', 'wusq') THEN '商务运营'
            WHEN u.username IN ('zhaojg', 'hezw') THEN '交付售后'
            ELSE '销售序列'
        END;
        v_salary := CASE u.username
            WHEN 'admin' THEN 42000.00
            WHEN 'chenzy' THEN 32000.00
            WHEN 'wanghy' THEN 21500.00
            WHEN 'fangm' THEN 18600.00
            WHEN 'lijh' THEN 25800.00
            WHEN 'sunxm' THEN 19500.00
            ELSE 17500.00 + (v_idx * 800)
        END;
        v_grade := CASE
            WHEN u.username IN ('admin', 'chenzy', 'lijh') THEN 'S'
            WHEN u.username IN ('wanghy', 'sunxm') THEN 'A'
            ELSE 'B+'
        END;
        v_score := CASE v_grade WHEN 'S' THEN 94.5 WHEN 'A' THEN 88.0 ELSE 81.5 END;
        v_comp := CASE v_grade WHEN 'S' THEN 92.0 WHEN 'A' THEN 86.5 ELSE 79.0 END;
        v_dims := CASE v_grade
            WHEN 'S' THEN '[94,92,90,93,91]'::jsonb
            WHEN 'A' THEN '[88,86,85,87,86]'::jsonb
            ELSE '[80,78,79,81,77]'::jsonb
        END;

        INSERT INTO hr_employee_archives (id, name, dept_id, track, title, hire_date, status)
        VALUES (u.id, u.name, u.dept_id, v_track, u.title, DATE '2024-03-01' + (v_idx * 15), 'active')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO hr_attendance_monthly (id, employee_id, month, days)
        VALUES ('att-202612-' || u.id, u.id, DATE '2026-12-01', 21.5)
        ON CONFLICT (employee_id, month) DO NOTHING;

        INSERT INTO hr_payroll_slips (id, employee_id, month, base_salary, net_pay, published)
        VALUES ('pay-202612-' || u.id, u.id, DATE '2026-12-01', v_salary, round(v_salary * 0.92, 2), true)
        ON CONFLICT (employee_id, month) DO NOTHING;

        INSERT INTO hr_annual_growth_records (id, employee_id, year, grade, score, summary)
        VALUES ('grow-2026-' || u.id, u.id, 2026, v_grade, v_score, '2026 年度核心业务目标达成良好，铁三角协同交付表现稳健。')
        ON CONFLICT (employee_id, year) DO NOTHING;

        INSERT INTO hr_competency_assessments (id, employee_id, year, dimensions, composite_score)
        VALUES ('comp-2026-' || u.id, u.id, 2026, v_dims, v_comp)
        ON CONFLICT (employee_id, year) DO NOTHING;
    END LOOP;

    -- 原厂技术资质证书种子
    IF EXISTS (SELECT 1 FROM hr_employee_archives WHERE id = 'user:lijh') THEN
        INSERT INTO hr_employee_certificates (id, employee_id, vendor_brand, name, expire_date) VALUES
            ('cert-lijh-hw', 'user:lijh', '华为', 'HCIE-Security 华为安全专家', DATE '2027-08-31'),
            ('cert-lijh-sf', 'user:lijh', '深信服', 'SCSA-SDP 零信任架构师', DATE '2027-04-15')
        ON CONFLICT DO NOTHING;
    END IF;
    IF EXISTS (SELECT 1 FROM hr_employee_archives WHERE id = 'user:wanghy') THEN
        INSERT INTO hr_employee_certificates (id, employee_id, vendor_brand, name, expire_date) VALUES
            ('cert-wanghy-ipg', 'user:wanghy', 'IP-guard', 'IP-guard 高级商务方案顾问', DATE '2027-06-30')
        ON CONFLICT DO NOTHING;
    END IF;
    IF EXISTS (SELECT 1 FROM hr_employee_archives WHERE id = 'user:chenzy') THEN
        INSERT INTO hr_employee_certificates (id, employee_id, vendor_brand, name, expire_date) VALUES
            ('cert-chenzy-ct', 'user:chenzy', '长亭', '长亭科技政企大客户方案专家', DATE '2027-09-30')
        ON CONFLICT DO NOTHING;
    END IF;

    -- 招聘候选人种子
    INSERT INTO hr_candidates (id, name, dept_id, track, title, status) VALUES
        ('cand-01', '林致远', 'dept:sales-1', '销售序列', '政企大客户经理', 'interview'),
        ('cand-02', '许嘉宁', 'dept:presales', '售前方案', '高级安全售前架构师', 'offer'),
        ('cand-03', '周明哲', 'dept:delivery', '交付售后', '网络安全高级交付工程师', 'applied')
    ON CONFLICT DO NOTHING;

    -- AI 知识库种子（严格挂接真实 sys_users 与 ai_agent_profiles）
    IF EXISTS (SELECT 1 FROM sys_users WHERE id = 'user:admin') THEN
        INSERT INTO ai_knowledge_entries (id, agent_id, title, content, owner_id, visibility, dept_id) VALUES
            ('kb-sales-c631s', 'agent-sales', 'C631S 销售七步法与红线审批口径', '销售项目推进须逐阶段补齐关键决策人与竞争分析；涉及毛利率低于 18% 的特价项目，签约前必须提交价格毛利审批单并由管理层终审。', 'user:admin', 'public', ''),
            ('kb-presales-poc', 'agent-presales', '重点客户 POC 测试与方案验收规范', 'POC 测试需提前明确测试拓扑与核心验收项，形成书面测试报告后交由销售推进商务定标。', 'user:admin', 'public', ''),
            ('kb-commerce-361', 'agent-commerce', '标准销售合同 3-6-1 账期与用印规则', '标准合同默认采用 30% 预付款、60% 到货验收款、10% 质保尾款的 3-6-1 账期条款，加盖电子合同章与骑缝章后自动归档。', 'user:admin', 'public', ''),
            ('kb-delivery-pmp', 'agent-delivery', 'PMP 七步交付与 KCP1-4 验收标准', '项目交付围绕启动、备货、实施、联调、试运行、验收与转维七步推进，SS/S 级重点项目须完整落实 KCP1 至 KCP4 关键检查点。', 'user:admin', 'public', ''),
            ('kb-hr-policy', 'agent-hr-admin', '年度绩效校准与原厂认证补贴制度', '员工考取华为 HCIE、深信服 SCSA 等核心原厂高级认证可享考试报销与专项津贴，年度绩效按 S/A/B+/B/C 分级校准。', 'user:admin', 'public', '')
        ON CONFLICT DO NOTHING;
    END IF;
END $hrseed$;
