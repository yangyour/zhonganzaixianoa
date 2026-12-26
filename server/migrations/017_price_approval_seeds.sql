-- 017_price_approval_seeds.sql
-- 前向幂等种子迁移：为 sal_price_approvals / sal_price_approval_items / sal_price_purchase_payments
-- 补充 5 条真实企业级价格审批单（覆盖高毛利绿标与低于 18% 红线特价单，严格关联 sal_projects / crm_customers / sys_users / wf_instances）。

DO $price_seeds$
DECLARE
    v_has_wf_template boolean := false;
BEGIN
    IF to_regclass('sal_price_approvals') IS NULL
       OR to_regclass('sal_price_approval_items') IS NULL
       OR to_regclass('sal_price_purchase_payments') IS NULL
       OR to_regclass('sal_projects') IS NULL THEN
        RETURN;
    END IF;

    IF to_regclass('wf_templates') IS NOT NULL AND to_regclass('wf_instances') IS NOT NULL THEN
        SELECT EXISTS (SELECT 1 FROM wf_templates WHERE code = 'wf_price_approval') INTO v_has_wf_template;
    END IF;

    -- 1. 如存在价格审批流程模板，则先幂等补齐对应的审批流实例、发起日志与审批任务
    IF v_has_wf_template THEN
        WITH seed_wf(
            wf_id, approval_id, approval_no, project_id, crm_customer_id,
            wf_status, current_node_index, nodes_json, sales_total, created_at
        ) AS (
            VALUES
            (
                'wfi-pa-seed-01', 'pa-seed-01', 'JGSP-202612-0201', 'sal-p-7', 'crm:002086',
                'APPROVED', 4,
                '[
                  {"label":"开始","role":"系统","type":"START"},
                  {"label":"提交申请","role":"发起人","type":"SUBMIT","assignees":[{"id":"user:wanghy","name":"王海洋"}]},
                  {"label":"总经理特价终审","role":"当前审批","type":"APPROVE","assignees":[{"id":"user:admin","name":"向望俊"}]},
                  {"label":"分管领导复核","role":"管理层","type":"APPROVE","assignees":[{"id":"user:chenzy","name":"陈志远"}]},
                  {"label":"归档结束","role":"系统","type":"END"}
                ]'::jsonb,
                928000.00::numeric(18,2), TIMESTAMPTZ '2026-12-20 14:30:00+08'
            ),
            (
                'wfi-pa-seed-02', 'pa-seed-02', 'JGSP-202612-0202', 'sal-p-3', 'crm:002084',
                'RUNNING', 4,
                '[
                  {"label":"开始","role":"系统","type":"START"},
                  {"label":"提交申请","role":"发起人","type":"SUBMIT","assignees":[{"id":"user:wanghy","name":"王海洋"}]},
                  {"label":"总经理特价终审","role":"当前审批","type":"APPROVE","assignees":[{"id":"user:admin","name":"向望俊"}]},
                  {"label":"分管领导复核","role":"管理层","type":"APPROVE","assignees":[{"id":"user:chenzy","name":"陈志远"}]},
                  {"label":"低毛利高管会签","role":"总经理/商务总监","type":"APPROVE","assignees":[{"id":"user:admin","name":"向望俊"},{"id":"user:chenzy","name":"陈志远"}]},
                  {"label":"归档结束","role":"系统","type":"END"}
                ]'::jsonb,
                832000.00::numeric(18,2), TIMESTAMPTZ '2026-12-19 16:15:00+08'
            ),
            (
                'wfi-pa-seed-03', 'pa-seed-03', 'JGSP-202612-0203', 'sal-p-6', 'crm:002089',
                'APPROVED', 4,
                '[
                  {"label":"开始","role":"系统","type":"START"},
                  {"label":"提交申请","role":"发起人","type":"SUBMIT","assignees":[{"id":"user:wanghy","name":"王海洋"}]},
                  {"label":"总经理特价终审","role":"当前审批","type":"APPROVE","assignees":[{"id":"user:admin","name":"向望俊"}]},
                  {"label":"分管领导复核","role":"管理层","type":"APPROVE","assignees":[{"id":"user:chenzy","name":"陈志远"}]},
                  {"label":"归档结束","role":"系统","type":"END"}
                ]'::jsonb,
                690000.00::numeric(18,2), TIMESTAMPTZ '2026-12-17 11:20:00+08'
            ),
            (
                'wfi-pa-seed-04', 'pa-seed-04', 'JGSP-202612-0204', 'sal-p-9', '',
                'RUNNING', 4,
                '[
                  {"label":"开始","role":"系统","type":"START"},
                  {"label":"提交申请","role":"发起人","type":"SUBMIT","assignees":[{"id":"user:wanghy","name":"王海洋"}]},
                  {"label":"总经理特价终审","role":"当前审批","type":"APPROVE","assignees":[{"id":"user:admin","name":"向望俊"}]},
                  {"label":"分管领导复核","role":"管理层","type":"APPROVE","assignees":[{"id":"user:chenzy","name":"陈志远"}]},
                  {"label":"低毛利高管会签","role":"总经理/商务总监","type":"APPROVE","assignees":[{"id":"user:admin","name":"向望俊"},{"id":"user:chenzy","name":"陈志远"}]},
                  {"label":"归档结束","role":"系统","type":"END"}
                ]'::jsonb,
                530000.00::numeric(18,2), TIMESTAMPTZ '2026-12-15 15:40:00+08'
            ),
            (
                'wfi-pa-seed-05', 'pa-seed-05', 'JGSP-202612-0205', 'sal-p-4', 'crm:002082',
                'APPROVED', 4,
                '[
                  {"label":"开始","role":"系统","type":"START"},
                  {"label":"提交申请","role":"发起人","type":"SUBMIT","assignees":[{"id":"user:fangm","name":"方明"}]},
                  {"label":"总经理特价终审","role":"当前审批","type":"APPROVE","assignees":[{"id":"user:admin","name":"向望俊"}]},
                  {"label":"分管领导复核","role":"管理层","type":"APPROVE","assignees":[{"id":"user:chenzy","name":"陈志远"}]},
                  {"label":"归档结束","role":"系统","type":"END"}
                ]'::jsonb,
                460000.00::numeric(18,2), TIMESTAMPTZ '2026-12-12 10:05:00+08'
            )
        )
        INSERT INTO wf_instances (
            id, instance_no, template_code, template_name, title,
            initiator_id, initiator_name, dept_name, status, current_node_index,
            nodes_json, form_data, amount, related_biz_type, related_biz_id,
            sla_deadline, version, created_at, updated_at
        )
        SELECT
            s.wf_id, s.approval_no, 'wf_price_approval', '项目价格审批',
            sp.customer_name || sp.name || '价格审批',
            sp.owner_id, sp.owner_name, sp.dept_name, s.wf_status, s.current_node_index,
            s.nodes_json,
            jsonb_build_object('approvalId', s.approval_id, 'projectId', sp.id),
            s.sales_total, 'priceApproval', s.approval_id,
            s.created_at + interval '29 hours', 1, s.created_at, s.created_at
        FROM seed_wf s
        JOIN sal_projects sp ON sp.id = s.project_id
        WHERE NOT EXISTS (SELECT 1 FROM wf_instances w WHERE w.id = s.wf_id OR w.instance_no = s.approval_no)
        ON CONFLICT DO NOTHING;

        IF to_regclass('wf_approval_logs') IS NOT NULL THEN
            INSERT INTO wf_approval_logs (instance_id, node_index, actor_id, actor_name, action, created_at)
            SELECT w.id, 1, w.initiator_id, w.initiator_name, 'start', w.created_at
            FROM wf_instances w
            WHERE w.id IN ('wfi-pa-seed-01','wfi-pa-seed-02','wfi-pa-seed-03','wfi-pa-seed-04','wfi-pa-seed-05')
              AND NOT EXISTS (
                  SELECT 1 FROM wf_approval_logs l
                  WHERE l.instance_id = w.id AND l.action = 'start'
              );
        END IF;

        IF to_regclass('wf_tasks') IS NOT NULL THEN
            -- 已终审通过的价格审批单：写入已完成历史审批任务
            INSERT INTO wf_tasks (
                id, instance_id, node_index, node_name, assignee_id, assignee_name,
                task_type, state, result, comment, is_read, acted_at, created_at
            )
            SELECT
                t.task_id, t.wf_id, t.node_index, t.node_name, t.assignee_id, t.assignee_name,
                'APPROVE', t.state, t.result, t.comment, false, t.acted_at, t.created_at
            FROM (VALUES
                ('wfi-pa-seed-01-n2-admin',  'wfi-pa-seed-01', 2, '总经理特价终审', 'user:admin',  '向望俊', 'DONE',    '同意',   '毛利率 25.0%，高于红线，同意执行',     TIMESTAMPTZ '2026-12-20 16:00:00+08', TIMESTAMPTZ '2026-12-20 14:35:00+08'),
                ('wfi-pa-seed-01-n3-chenzy', 'wfi-pa-seed-01', 3, '分管领导复核',   'user:chenzy', '陈志远', 'DONE',    '同意',   '复核通过，可进入签约用印',           TIMESTAMPTZ '2026-12-20 17:10:00+08', TIMESTAMPTZ '2026-12-20 16:05:00+08'),
                ('wfi-pa-seed-02-n2-admin',  'wfi-pa-seed-02', 2, '总经理特价终审', 'user:admin',  '向望俊', 'DONE',    '同意',   '战略标杆港口项目，转高管会签确认特价', TIMESTAMPTZ '2026-12-19 17:30:00+08', TIMESTAMPTZ '2026-12-19 16:20:00+08'),
                ('wfi-pa-seed-02-n3-chenzy', 'wfi-pa-seed-02', 3, '分管领导复核',   'user:chenzy', '陈志远', 'DONE',    '同意',   '已核对深信服原厂特价函 SF-SP-202612-8812', TIMESTAMPTZ '2026-12-19 18:10:00+08', TIMESTAMPTZ '2026-12-19 17:35:00+08'),
                ('wfi-pa-seed-02-n4-admin',  'wfi-pa-seed-02', 4, '低毛利高管会签', 'user:admin',  '向望俊', 'PENDING', '待处理', '',                                   NULL::timestamptz,                    TIMESTAMPTZ '2026-12-19 18:15:00+08'),
                ('wfi-pa-seed-02-n4-chenzy', 'wfi-pa-seed-02', 4, '低毛利高管会签', 'user:chenzy', '陈志远', 'PENDING', '待处理', '',                                   NULL::timestamptz,                    TIMESTAMPTZ '2026-12-19 18:15:00+08'),
                ('wfi-pa-seed-03-n2-admin',  'wfi-pa-seed-03', 2, '总经理特价终审', 'user:admin',  '向望俊', 'DONE',    '同意',   '零信任二期毛利健康（28.0%），批准',   TIMESTAMPTZ '2026-12-17 13:15:00+08', TIMESTAMPTZ '2026-12-17 11:25:00+08'),
                ('wfi-pa-seed-03-n3-chenzy', 'wfi-pa-seed-03', 3, '分管领导复核',   'user:chenzy', '陈志远', 'DONE',    '同意',   '同意签约执行',                       TIMESTAMPTZ '2026-12-17 14:40:00+08', TIMESTAMPTZ '2026-12-17 13:20:00+08'),
                ('wfi-pa-seed-04-n2-admin',  'wfi-pa-seed-04', 2, '总经理特价终审', 'user:admin',  '向望俊', 'DONE',    '同意',   '医院核心网替换项目，提交高管会签',     TIMESTAMPTZ '2026-12-15 16:45:00+08', TIMESTAMPTZ '2026-12-15 15:45:00+08'),
                ('wfi-pa-seed-04-n3-chenzy', 'wfi-pa-seed-04', 3, '分管领导复核',   'user:chenzy', '陈志远', 'DONE',    '同意',   '已核实华为特价批复 HW-SP-202612-5509', TIMESTAMPTZ '2026-12-15 17:30:00+08', TIMESTAMPTZ '2026-12-15 16:50:00+08'),
                ('wfi-pa-seed-04-n4-admin',  'wfi-pa-seed-04', 4, '低毛利高管会签', 'user:admin',  '向望俊', 'PENDING', '待处理', '',                                   NULL::timestamptz,                    TIMESTAMPTZ '2026-12-15 17:35:00+08'),
                ('wfi-pa-seed-04-n4-chenzy', 'wfi-pa-seed-04', 4, '低毛利高管会签', 'user:chenzy', '陈志远', 'PENDING', '待处理', '',                                   NULL::timestamptz,                    TIMESTAMPTZ '2026-12-15 17:35:00+08'),
                ('wfi-pa-seed-05-n2-admin',  'wfi-pa-seed-05', 2, '总经理特价终审', 'user:admin',  '向望俊', 'DONE',    '同意',   '毛利率 27.0%，方案利润达标，批准',     TIMESTAMPTZ '2026-12-12 11:30:00+08', TIMESTAMPTZ '2026-12-12 10:10:00+08'),
                ('wfi-pa-seed-05-n3-chenzy', 'wfi-pa-seed-05', 3, '分管领导复核',   'user:chenzy', '陈志远', 'DONE',    '同意',   '复核通过',                           TIMESTAMPTZ '2026-12-12 14:00:00+08', TIMESTAMPTZ '2026-12-12 11:35:00+08')
            ) AS t(task_id, wf_id, node_index, node_name, assignee_id, assignee_name, state, result, comment, acted_at, created_at)
            WHERE EXISTS (SELECT 1 FROM wf_instances w WHERE w.id = t.wf_id)
            ON CONFLICT (id) DO NOTHING;
        END IF;
    END IF;

    -- 2. 幂等插入 5 条主价格审批单（3 条高毛利绿标已通过 + 2 条低于 18% 红线特价单审批中）
    WITH seed_approvals(
        id, approval_no, project_id, crm_customer_id,
        sales_total, purchase_cost, expense_estimate, net_margin,
        margin_rate, redline_rate, below_redline, strategic_amount,
        is_special, workflow_id, status, created_at
    ) AS (
        VALUES
        ('pa-seed-01', 'JGSP-202612-0201', 'sal-p-7', 'crm:002086',
         928000.00::numeric(18,2), 674000.00::numeric(18,2), 22000.00::numeric(18,2), 232000.00::numeric(18,2),
         0.2500::numeric(8,4), 0.1800::numeric(8,4), false, 928000.00::numeric(18,2),
         false, 'wfi-pa-seed-01', 'approved', TIMESTAMPTZ '2026-12-20 14:30:00+08'),
        ('pa-seed-02', 'JGSP-202612-0202', 'sal-p-3', 'crm:002084',
         832000.00::numeric(18,2), 672000.00::numeric(18,2), 32000.00::numeric(18,2), 128000.00::numeric(18,2),
         0.1538::numeric(8,4), 0.1800::numeric(8,4), true,  832000.00::numeric(18,2),
         true,  'wfi-pa-seed-02', 'pending',  TIMESTAMPTZ '2026-12-19 16:15:00+08'),
        ('pa-seed-03', 'JGSP-202612-0203', 'sal-p-6', 'crm:002089',
         690000.00::numeric(18,2), 474000.00::numeric(18,2), 22800.00::numeric(18,2), 193200.00::numeric(18,2),
         0.2800::numeric(8,4), 0.1800::numeric(8,4), false, 588000.00::numeric(18,2),
         false, 'wfi-pa-seed-03', 'approved', TIMESTAMPTZ '2026-12-17 11:20:00+08'),
        ('pa-seed-04', 'JGSP-202612-0204', 'sal-p-9', '',
         530000.00::numeric(18,2), 442000.00::numeric(18,2), 13800.00::numeric(18,2), 74200.00::numeric(18,2),
         0.1400::numeric(8,4), 0.1800::numeric(8,4), true,  530000.00::numeric(18,2),
         true,  'wfi-pa-seed-04', 'pending',  TIMESTAMPTZ '2026-12-15 15:40:00+08'),
        ('pa-seed-05', 'JGSP-202612-0205', 'sal-p-4', 'crm:002082',
         460000.00::numeric(18,2), 320000.00::numeric(18,2), 15800.00::numeric(18,2), 124200.00::numeric(18,2),
         0.2700::numeric(8,4), 0.1800::numeric(8,4), false, 320000.00::numeric(18,2),
         false, 'wfi-pa-seed-05', 'approved', TIMESTAMPTZ '2026-12-12 10:05:00+08')
    )
    INSERT INTO sal_price_approvals (
        id, approval_no, project_id, project_name, customer_name, owner_id,
        sales_total, purchase_cost, expense_estimate, net_margin,
        margin_rate, redline_rate, below_redline, strategic_amount,
        is_special, workflow_id, status, created_at
    )
    SELECT
        s.id, s.approval_no, sp.id, sp.name,
        COALESCE(c.name, sp.customer_name),
        COALESCE(u.id, sp.owner_id),
        s.sales_total, s.purchase_cost, s.expense_estimate, s.net_margin,
        s.margin_rate, s.redline_rate, s.below_redline, s.strategic_amount,
        s.is_special,
        CASE WHEN v_has_wf_template AND EXISTS (SELECT 1 FROM wf_instances w WHERE w.id = s.workflow_id)
             THEN s.workflow_id ELSE NULL END,
        s.status, s.created_at
    FROM seed_approvals s
    JOIN sal_projects sp ON sp.id = s.project_id
    LEFT JOIN crm_customers c ON s.crm_customer_id <> '' AND c.id = s.crm_customer_id
    LEFT JOIN sys_users u ON u.id = sp.owner_id
    WHERE NOT EXISTS (
        SELECT 1 FROM sal_price_approvals existing
        WHERE existing.id = s.id
           OR existing.approval_no = s.approval_no
           OR existing.workflow_id = s.workflow_id
    )
    ON CONFLICT DO NOTHING;

    -- 3. 幂等插入报价设备与服务明细行（每个 approval_id 仅在无明细时写入，重跑零重复）
    WITH seed_items(
        approval_id, product_line, vendor_brand, product_model, quantity,
        list_price, sales_unit_price, sales_discount,
        purchase_unit_price, purchase_discount, tax_rate,
        is_strategic, is_gift, service_years
    ) AS (
        VALUES
        -- pa-seed-01: IP-guard 终端加密扩容 (销售 928,000 / 采购 674,000 / 费用 22,000 / 净毛利 232,000 / 25.00%)
        ('pa-seed-01', '终端与数据安全', 'IP-guard', 'IPG-ENC-ENT',       1600,    725.00,    580.00, 0.8000,    410.00, 0.5655, 0.1300, true,  false, 3),
        ('pa-seed-01', '安全服务与托管', 'IP-guard', 'IPG-SVC-IMP',          1,  60000.00,      0.00, 0.0000,  18000.00, 0.3000, 0.0600, false, true,  1),
        -- pa-seed-02: 深信服双活超融合低毛利特价 (销售 832,000 / 采购 672,000 / 费用 32,000 / 净毛利 128,000 / 15.38%)
        ('pa-seed-02', '云与超融合',     '深信服',   'aServer-R-2305',       6, 180000.00, 128000.00, 0.7111, 104000.00, 0.5778, 0.1300, true,  false, 3),
        ('pa-seed-02', '网络安全',       '深信服',   'aCloud-DR-LIC',        2,  40000.00,  32000.00, 0.8000,  24000.00, 0.6000, 0.1300, true,  false, 3),
        -- pa-seed-03: 深信服零信任接入高毛利 (销售 690,000 / 采购 474,000 / 费用 22,800 / 净毛利 193,200 / 28.00%)
        ('pa-seed-03', '网络安全',       '深信服',   'aTrust-1000-HA',       3, 245000.00, 196000.00, 0.8000, 137200.00, 0.5600, 0.1300, true,  false, 3),
        ('pa-seed-03', '安全服务与托管', '深信服',   'SDP-ONSITE-3Y',        1, 120000.00, 102000.00, 0.8500,  62400.00, 0.5200, 0.0600, false, false, 3),
        -- pa-seed-04: 华为院区核心交换低毛利特价 (销售 530,000 / 采购 442,000 / 费用 13,800 / 净毛利 74,200 / 14.00%)
        ('pa-seed-04', '数通基础架构',   '华为',     'CloudEngine S12700E-8', 2, 360000.00, 265000.00, 0.7361, 215000.00, 0.5972, 0.1300, true,  false, 3),
        ('pa-seed-04', '数通基础架构',   '华为',     'QSFP28-100G-SR4',      10,   4500.00,      0.00, 0.0000,   1200.00, 0.2667, 0.1300, false, true,  1),
        -- pa-seed-05: 长亭雷池 + 天融信边界防护高毛利 (销售 460,000 / 采购 320,000 / 费用 15,800 / 净毛利 124,200 / 27.00%)
        ('pa-seed-05', '网络安全',       '长亭',     'SafeLine-WAF-8000',     2, 195000.00, 160000.00, 0.8205, 112000.00, 0.5744, 0.1300, true,  false, 3),
        ('pa-seed-05', '网络安全',       '天融信',   'NGFW4000-UF',           2,  80000.00,  70000.00, 0.8750,  48000.00, 0.6000, 0.1300, false, false, 3)
    )
    INSERT INTO sal_price_approval_items (
        approval_id, product_line, vendor_brand, product_model, quantity,
        list_price, sales_unit_price, sales_discount,
        purchase_unit_price, purchase_discount, tax_rate,
        is_strategic, is_gift, service_years
    )
    SELECT
        s.approval_id, s.product_line, s.vendor_brand, s.product_model, s.quantity,
        s.list_price, s.sales_unit_price, s.sales_discount,
        s.purchase_unit_price, s.purchase_discount, s.tax_rate,
        s.is_strategic, s.is_gift, s.service_years
    FROM seed_items s
    WHERE EXISTS (SELECT 1 FROM sal_price_approvals a WHERE a.id = s.approval_id)
      AND NOT EXISTS (SELECT 1 FROM sal_price_approval_items i WHERE i.approval_id = s.approval_id);

    -- 4. 幂等插入上游采购付款节点与特价批复函号
    WITH seed_payments(
        approval_id, supplier_name, brand_line, payment_cycle, due_date,
        purchase_amount, purchase_discount_rate, is_special_purchase, vendor_approval_no, object_key
    ) AS (
        VALUES
        ('pa-seed-01', '溢信科技华南总代',       'IP-guard', '货到30天电汇',  DATE '2027-01-20', 674000.00::numeric(18,2), 0.5655::numeric(8,4), false, '',                   ''),
        ('pa-seed-02', '神州数码（深圳）有限公司', '深信服',   '货到60天电汇',  DATE '2027-02-28', 672000.00::numeric(18,2), 0.5793::numeric(8,4), true,  'SF-SP-202612-8812',  ''),
        ('pa-seed-03', '深圳市深信服渠道中心',     '深信服',   '3-6-1 节点结算', DATE '2027-01-15', 474000.00::numeric(18,2), 0.5544::numeric(8,4), false, '',                   ''),
        ('pa-seed-04', '伟仕佳杰（深圳）华为总代', '华为',     '货到45天电汇',  DATE '2027-02-15', 442000.00::numeric(18,2), 0.5778::numeric(8,4), true,  'HW-SP-202612-5509',  ''),
        ('pa-seed-05', '长亭科技华南核心渠道',     '长亭',     '验收后15天电汇', DATE '2027-01-25', 320000.00::numeric(18,2), 0.5818::numeric(8,4), false, '',                   '')
    )
    INSERT INTO sal_price_purchase_payments (
        approval_id, supplier_name, brand_line, payment_cycle, due_date,
        purchase_amount, purchase_discount_rate, is_special_purchase, vendor_approval_no, object_key
    )
    SELECT
        s.approval_id, s.supplier_name, s.brand_line, s.payment_cycle, s.due_date,
        s.purchase_amount, s.purchase_discount_rate, s.is_special_purchase, s.vendor_approval_no, s.object_key
    FROM seed_payments s
    WHERE EXISTS (SELECT 1 FROM sal_price_approvals a WHERE a.id = s.approval_id)
      AND NOT EXISTS (SELECT 1 FROM sal_price_purchase_payments p WHERE p.approval_id = s.approval_id);
END $price_seeds$;
