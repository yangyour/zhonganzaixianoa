CREATE TABLE IF NOT EXISTS syn_info_catalogs (
    category text PRIMARY KEY, position smallint NOT NULL UNIQUE, portal boolean NOT NULL
);
INSERT INTO syn_info_catalogs VALUES
 ('公司公告',1,true),('公司制度',2,true),('行政服务',3,true),
 ('公司文化与员工文采',4,true),('业务流程',5,true),('行业信息资讯',6,true),
 ('公司案例集',7,false),('知识库',8,false)
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS syn_info_articles (
    id text PRIMARY KEY, category text NOT NULL REFERENCES syn_info_catalogs,
    title text NOT NULL, author text NOT NULL, target_audience text NOT NULL DEFAULT '全体员工',
    version text NOT NULL DEFAULT 'V1.0', date date NOT NULL DEFAULT CURRENT_DATE,
    pinned boolean NOT NULL DEFAULT false, views int NOT NULL DEFAULT 0,
    summary text NOT NULL DEFAULT '', content text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS syn_article_reads (
    article_id text NOT NULL REFERENCES syn_info_articles ON DELETE CASCADE,
    user_id text NOT NULL, read_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(article_id,user_id)
);
CREATE TABLE IF NOT EXISTS syn_daily_reports (
    id text PRIMARY KEY, report_date date NOT NULL, report_month char(7) NOT NULL,
    owner_id text NOT NULL, owner_name text NOT NULL, dept_id text NOT NULL, dept_name text NOT NULL,
    work_type text NOT NULL, work_mode text NOT NULL CHECK (work_mode IN ('现场上门','远程电话','公司坐班')),
    customer_short text NOT NULL DEFAULT '', plan_content text NOT NULL, result_content text NOT NULL DEFAULT '',
    status text NOT NULL CHECK (status IN ('已闭环','跟进中')),
    review_status text NOT NULL DEFAULT '未批复' CHECK (review_status IN ('未批复','已批复')),
    review_comment text NOT NULL DEFAULT '', reviewer_id text, reviewer_name text, reviewed_at timestamptz,
    read_by_owner boolean NOT NULL DEFAULT false, source_project_id text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (report_month = to_char(report_date,'YYYY-MM')),
    CHECK (reviewer_id <> owner_id),
    CHECK ((review_status='已批复' AND reviewer_id IS NOT NULL AND reviewed_at IS NOT NULL)
        OR (review_status='未批复' AND reviewer_id IS NULL AND reviewed_at IS NULL AND NOT read_by_owner)),
    UNIQUE (owner_id, report_date, source_project_id)
);
CREATE INDEX IF NOT EXISTS syn_reports_month_owner_day ON syn_daily_reports(report_month,owner_id,report_date);
CREATE INDEX IF NOT EXISTS syn_reports_owner_mode_status ON syn_daily_reports(owner_id,work_mode,status);

CREATE TABLE IF NOT EXISTS syn_work_plans (
    id text PRIMARY KEY, owner_id text NOT NULL, owner_name text NOT NULL, dept_id text NOT NULL, dept_name text NOT NULL,
    title text NOT NULL, content text NOT NULL DEFAULT '', progress int NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
    date date NOT NULL DEFAULT CURRENT_DATE, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS syn_expense_accounts (
    id text PRIMARY KEY, owner_id text NOT NULL, owner_name text NOT NULL, dept_id text NOT NULL, dept_name text NOT NULL,
    date date NOT NULL, customer text NOT NULL, category text NOT NULL, amount numeric(14,2) NOT NULL CHECK (amount>0),
    status text NOT NULL DEFAULT '审批中', remark text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS syn_expense_items (
    account_id text NOT NULL REFERENCES syn_expense_accounts ON DELETE CASCADE, line_no integer NOT NULL,
    category text NOT NULL, amount numeric(14,2) NOT NULL CHECK (amount>0), remark text NOT NULL DEFAULT '',
    PRIMARY KEY(account_id,line_no)
);
CREATE TABLE IF NOT EXISTS syn_business_trainings (
    id text PRIMARY KEY, owner_id text NOT NULL, owner_name text NOT NULL, dept_id text NOT NULL, dept_name text NOT NULL,
    date date NOT NULL, type text NOT NULL, topic text NOT NULL, lecturer text NOT NULL,
    assistant text NOT NULL DEFAULT '', attendees text NOT NULL DEFAULT '待统计', created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO syn_info_articles (id,category,title,author,target_audience,version,date,pinned,views,summary,content) VALUES
    ('art-01','公司公告','关于 2026 年冲刺收官暨年度优秀项目/战略产品表彰方案的通知','综合管理部','全体员工','V1.0','2026-12-21',true,286,'公司年度销售签约与战略产品目标均已提前超额达成，现启动年终回款加速专项激励。','各位同仁：

截至 2026 年 12 月 20 日，公司整体销售签约与华为、深信服、IPG 三大战略产品线均已提前超额达成年度目标，创历史新高！

年底最后两周请各销售团队、商务部及交付工程部紧密协同：
1. 已签署验收报告的项目请于 12 月 26 日前完成开票与回款催收；
2. 凡在 12 月 31 日前完成全额回款的战略产品合同，额外计提 0.5% 专项冲刺奖金；
3. 年度优秀案例与最佳实践评选同步开放申报。'),
    ('art-02','公司制度','《销售合同账期审批与应收账款风控管理办法（2026修订版）》','商务与法务部','销售/商务/财务','V3.2','2026-12-15',false,194,'明确 3-6-1 标准付款比例、超 90 天账期分级审批权限及超期回款预警机制。','一、标准回款比例要求：新客户合同预付款原则上不低于 30%，老客户及上市公司经信用评估可放宽至到货验收后 30 日内付 90%。
二、分级审批：账期超过 90 天或毛利率低于 18% 的项目，须经过「项目价格审批」流转至商务总监及总经理双签。
三、超期预警：系统自动按超期天数触发商务看板红黄牌预警与销售催办任务。'),
    ('art-03','公司案例集','【标杆案例】迈瑞医疗全球研发网零信任安全架构落地全复盘','李嘉豪（技术售前部）','全员共享','V2.0','2026-12-18',false,162,'覆盖 12000+ 研发终端，结合深信服 SDP + IPG 文档加密实现研发源码不落地。','项目背景：客户在深圳、南京、武汉、西雅图拥有多地研发中心，传统 VPN 暴露面大且外包访问管控难。
核心方案：采用「零信任 SDP 网关 + IPG 细粒度文档透明加密 + 华为双活核心承载网」，实现身份动态授信、最小权限访问与全链路行为审计。
业务价值：上线后横向移动风险下降 95%，单项目合同额超 245 万元，客户满意度获评 5.0 满分。'),
    ('art-04','知识库','华为 CloudEngine 16800 系列数据中心交换机选型与光模块避坑指南','周宇航（技术售前部）','售前/交付/销售','V1.4','2026-12-14',false,215,'整理 100G/400G 线卡槽位配比、双活 M-LAG 最佳实践与常见原厂特价报备物料编码。','1. 槽位规划：CE16804 需优先预留 2 个主控槽位 + 独立交换网板，业务板卡推荐配置 36*100G 高密光口板；
2. 兼容性注意：长距 10km 单模光模块务必核对 DOM 监控与原厂认证编码；
3. 报价模板：在「项目列表 -> 产品设备清单」中可直接从标准产品库一键引入最新物料清单。'),
    ('art-05','行政服务','2027 年元旦放假安排及节日期间 400 & MSP 售后值班排班表','行政人事部','全体员工','V1.0','2026-12-19',false,312,'元旦假期 1 月 1 日至 3 日调休共 3 天，400 与 MSP 托管应急专线 7×24 小时双岗值守。','节日期间各重点客户（华强智造、迈瑞医疗、思乐数据、广发证券等）均已配置专属应急工程师值守，客户在企微群发送故障截图将自动触发 400 应急工单。'),
    ('art-06','业务流程','新员工必读：KA 铁三角协同与七步法打单全生命周期 SOP 图谱','运营管理中心','全体员工','V4.2','2026-12-10',false,428,'一图读懂线索 -> KA 客户运营 -> 七步法打单 -> 毛利审批 -> 制式合同 -> PMP 交付 -> 续费经营。','本指南详细梳理了公司八大核心业务域的流转衔接点与 KA 铁三角角色职责，帮助销售、售前、商务与交付工程师高效协同。'),
    ('art-07','公司文化与员工文采','凝心聚力，登顶梧桐山——2026 冬季徒步团建精彩瞬间回顾','企业文化小组','全体员工','V1.0','2026-12-06',false,267,'来自研发、销售、商务、交付共 86 名小伙伴齐聚鹏城第一峰，用脚步丈量团队凝聚力。','冬日暖阳，满山红叶。本次团建设置了团队寻宝、山顶打卡与烧烤晚宴环节，展现了大家积极昂扬的精神风貌！'),
    ('art-08','行业信息资讯','2026 中国企业级网络安全与算力网络基础设施支出趋势研报','市场研究部','销售/管理层','V1.0','2026-12-17',false,149,'AI 算力中心无损以太网与数据防泄密（DLP）成为制造业与金融行业支出增速最快赛道。','据行业调研显示，2026-2027 年国内大中型制造企业在数据中心 100G/400G 升级与终端文档加密上的平均 IT 预算同比增幅达 28.4%，与我司核心战略产品线高度契合。'),
    ('art-09','公司案例集','【标杆案例】华强智造双活数据中心 100G 核心网无损升级复盘','赵建国（交付工程部）','全员共享','V1.2','2026-12-16',false,178,'采用华为 CE16800 M-LAG 双活架构实现 0 中断割接，园区产线业务吞吐提升 3.2 倍。','项目背景：华强智造多条产线 MES 与视觉质检系统并网扩容，原有万兆核心出现周期性微突发丢包。
核心方案：规划双核心 M-LAG + 100G 无损以太网骨干，配合业务分批次灰度割接与全链路光衰基线校验。
交付成果：连续 4 小时夜间窗口零业务中断切换，客户终验评分 4.95 分并已启动二期扩容评估。'),
    ('art-10','知识库','深信服 SDP 零信任网关与企业微信 SSO 对接部署排障手册','李嘉豪（技术售前部）','售前/交付/售后','V2.1','2026-12-12',false,204,'汇总企微 OAuth2 回调白名单、多分支路由分流与证书链校验 6 类高频现场排障清单。','1. 身份对接：在企业微信管理后台准确配置可信域名与回调 URI，避免移动端登录循环跳转；
2. 策略分流：内网研发代码仓与财务系统启用应用级最小权限隧道，外部 SaaS 流量保持本地直出；
3. 现场核验：割接前使用内置诊断工具逐项确认 TLS1.3 证书链与高可用心跳切换耗时小于 3 秒。'),
    ('art-11','公司案例集','【标杆案例】思乐数据 7×24 MSP 安全托管与企微极速闭环实践','何志伟（售后服务中心）','全员共享','V1.0','2026-12-11',false,156,'打通深信服边界告警与企微专属群工单联动，高危事件平均响应时长压缩至 18 分钟。','项目背景：客户全国多地彩票核心业务节点需 7×24 小时不间断运行，传统电话报修定位链路长。
核心方案：部署 MSP 托管探针并绑定专属企微告警群，异常策略命中自动建单并分派至驻场与二线专家。
业务价值：全年累计闭环 126 起安全事件，SLA 达标率 99.4%，带动次年维保及安全加固连续复购。')
ON CONFLICT DO NOTHING;

-- 2026-12 代表性工作计划、业务培训与费用报销种子数据（按登录名与 sys_users 同步归属）
INSERT INTO syn_work_plans (id,owner_id,owner_name,dept_id,dept_name,title,content,progress,date) VALUES
    ('JH-202612-01','u-admin','向望俊','org-exec','总经办 / 战略运营中心','2026年12月重点大客户年终回款攻坚计划','统筹协调商务、财务与销售团队完成核心应收尾款催收与核销闭环。',82,'2026-12-01'),
    ('JH-202612-02','u-director','陈志远','org-sales1','销售一部（政企与制造）','华为+深信服双战略产品线年底特价锁单计划','紧盯迈瑞医疗、比亚迪精密与华强智造三笔重点项目用印落地。',94,'2026-12-02'),
    ('JH-202612-03','u-sales','王海洋','org-sales1','销售一部（政企与制造）','迈瑞医疗零信任二期与比亚迪加密扩容冲刺签约','完成价格毛利评审、原厂特价函归档与 3-6-1 账期条款定稿。',88,'2026-12-03'),
    ('JH-202612-04','u-sales_peer','方明','org-sales1','销售一部（政企与制造）','元征科技与思乐数据边界安全定标及续保跟进','锁定决策链教练反馈，推进招标澄清与年底前合同走签。',75,'2026-12-04'),
    ('JH-202612-05','u-presales','李嘉豪','org-presales','技术售前与解决方案部','Q4 重点大项目 POC 压测与零信任标杆方案沉淀','完成招商局港口双活压测验收并输出可复用零信任配置模板。',100,'2026-12-05'),
    ('JH-202612-06','u10','赵建国','org-delivery','交付工程与售后服务中心','Q4 存量客户全量健康巡检与 PMP 终验收官计划','按期完成思乐数据、迈瑞医疗等重点客户割接验收与五维回访。',76,'2026-12-06')
ON CONFLICT DO NOTHING;

INSERT INTO syn_business_trainings (id,owner_id,owner_name,dept_id,dept_name,date,type,topic,lecturer,assistant,attendees) VALUES
    ('PX-202612-01','u-presales','李嘉豪','org-presales','技术售前与解决方案部','2026-12-04','产品技术','深信服 SDP 零信任 2.0 架构与竞品差异化打法','李嘉豪','周宇航','28人'),
    ('PX-202612-02','u-director','陈志远','org-sales1','销售一部（政企与制造）','2026-12-10','销售方法论','C631S 赢单分析与大客户教练发展实战复盘','陈志远','王海洋','34人'),
    ('PX-202612-03','u-sales','王海洋','org-sales1','销售一部（政企与制造）','2026-12-15','行业方案','华为 CE16800 算力网络交换机报价避坑与特价报备','周宇航','李嘉豪','22人'),
    ('PX-202612-04','u-sales_peer','方明','org-sales1','销售一部（政企与制造）','2026-12-18','商务风控','销售合同 3-6-1 账期管控与毛利红线测算实操','孙晓梅','吴思琪','31人')
ON CONFLICT DO NOTHING;

INSERT INTO syn_expense_accounts (id,owner_id,owner_name,dept_id,dept_name,date,customer,category,amount,status,remark) VALUES
    ('BX-202612-01','u-sales','王海洋','org-sales1','销售一部（政企与制造）','2026-12-08','迈瑞医疗','项目差旅费',4860.00,'已打款','南京与武汉研发中心零信任方案评审差旅及交通住宿'),
    ('BX-202612-02','u-sales','王海洋','org-sales1','销售一部（政企与制造）','2026-12-16','比亚迪精密','客户招待费',3240.00,'已审批','年底终端加密扩容项目商务谈判客户接待'),
    ('BX-202612-03','u-sales_peer','方明','org-sales1','销售一部（政企与制造）','2026-12-12','思乐数据','POC测试费',5680.00,'已审批','海南核心网安全加固测试样机物流与现场保障'),
    ('BX-202612-04','u-presales','李嘉豪','org-presales','技术售前与解决方案部','2026-12-19','招商局港口','交通住宿费',2920.00,'审批中','蛇口港区双活容灾压力测试现场支持')
ON CONFLICT DO NOTHING;

INSERT INTO syn_expense_items (account_id,line_no,category,amount,remark) VALUES
    ('BX-202612-01',1,'项目差旅费',4860.00,'往返机票及酒店住宿'),
    ('BX-202612-02',1,'客户招待费',3240.00,'项目商务接待餐费'),
    ('BX-202612-03',1,'POC测试费',5680.00,'样机运费与现场配件'),
    ('BX-202612-04',1,'交通住宿费',2920.00,'现场压测市内交通与加班餐补')
ON CONFLICT DO NOTHING;

-- 同一人同一天可以有多项工作。演示数据沿用前端员工编号，剔除自批记录的批复。
INSERT INTO syn_daily_reports
 (id,report_date,report_month,owner_id,owner_name,dept_id,dept_name,work_type,work_mode,customer_short,
  plan_content,result_content,status,review_status,review_comment,reviewer_id,reviewer_name,reviewed_at,read_by_owner,created_at)
VALUES
    ('dr-1','2026-12-23','2026-12','u-sales','王海洋','org-sales1','销售一部（政企与制造）','商务谈判','现场上门','迈瑞医疗','确认零信任二期最终付款节点与 3 年驻场 SLA 附件','已达成 3-6-1 账期一致，待内部价格毛利审批通过后立即用印','跟进中','未批复','',NULL,NULL,NULL,false,'2026-12-23 17:30+08'),
    ('dr-1b','2026-12-23','2026-12','u-sales','王海洋','org-sales1','销售一部（政企与制造）','客户经营','现场上门','比亚迪精密','跟进 IPG 终端加密特价函及采购部年底签约窗口','采购经理确认 12 月 30 日前完成合同走签','已闭环','未批复','',NULL,NULL,NULL,false,'2026-12-23 17:30+08'),
    ('dr-2','2026-12-23','2026-12','u-sales_peer','方明','org-sales1','销售一部（政企与制造）','客户拜访','现场上门','元征科技','梳理决策链关键人并确认深信服 AF 维保预算归口','教练许俊炜反馈采购立项已提交，下周三前定标','已闭环','未批复','',NULL,NULL,NULL,false,'2026-12-23 17:30+08'),
    ('dr-2b','2026-12-22','2026-12','u-sales_peer','方明','org-sales1','销售一部（政企与制造）','方案交流','远程电话','同泰基金','协同售前李嘉豪做投研终端防泄密架构初讲','客户信息部高度认可，预约下周高层深度交流','已闭环','已批复','建议直接申请转为 KA 铁三角运营，调配售后案例背书。','u-director','陈志远','2026-12-22 19:30+08',true,'2026-12-22 17:30+08'),
    ('dr-3','2026-12-22','2026-12','u-admin','向望俊','org-exec','总经办 / 战略运营中心','商务谈判','现场上门','华强智造','敲定核心网络扩容合同最终付款节点与发货节奏','已达成 3-6-1 账期一致，合同已进入商务审批节点','已闭环','未批复','',NULL,NULL,NULL,false,'2026-12-22 17:30+08'),
    ('dr-4','2026-12-22','2026-12','u-director','陈志远','org-sales1','销售一部（政企与制造）','客户拜访','现场上门','顺丰科技','汇报全光网改造二期测试数据并约见信息部副总','客户认可低时延指标，待下周补充对比竞品 TCO 报告','跟进中','未批复','',NULL,NULL,NULL,false,'2026-12-22 17:30+08'),
    ('dr-5','2026-12-21','2026-12','u-presales','李嘉豪','org-presales','技术售前与解决方案部','方案交流','远程电话','招商局港口','评审超融合云底座双活容灾架构设计稿','架构方案一次通过，预约下周二蛇口现场压力测试','已闭环','已批复','压力测试报告务必形成技术认可签认件。','u-admin','向望俊','2026-12-21 19:30+08',true,'2026-12-21 17:30+08'),
    ('dr-5b','2026-12-23','2026-12','u-presales','李嘉豪','org-presales','技术售前与解决方案部','方案交流','现场上门','思乐数据','完成海南福彩核心网安全加固最终拓扑与清单核对','输出终版配置清单及方案 PPT，客户 CTO 当场确认','已闭环','未批复','',NULL,NULL,NULL,false,'2026-12-23 17:30+08'),
    ('dr-6','2026-12-22','2026-12','u4','刘思远','org-sales2','销售二部（金融与大客户）','客户拜访','现场上门','大族激光','跟进海外研发中心 DLP 二期双章签署与发货地址确认','客户已完成双章回寄，同步下发商务制式合同归档','已闭环','已批复','漂亮！及时盯紧首付款回款。','u-director','陈志远','2026-12-22 19:30+08',true,'2026-12-22 17:30+08'),
    ('dr-7','2026-12-19','2026-12','u10','赵建国','org-delivery','交付工程与售后服务中心','项目交付','现场上门','迈瑞医疗','完成零信任网关最终切换割接与验收单签字','割接零中断完成，客户已签收终验单并给出 5 星评价','已闭环','已批复','交付标杆，可沉淀入公司案例集。','u-admin','向望俊','2026-12-19 19:30+08',true,'2026-12-19 17:30+08'),
    ('dr-8','2026-12-23','2026-12','u11','何志伟','org-delivery','交付工程与售后服务中心','项目交付','现场上门','思乐数据','响应 MSP 平台高危告警并现场复核 AF 防火墙策略','2.5 小时完成阻断封禁，MSP 工单已闭环并同步客户 360 档案','已闭环','已批复','响应迅速！','u10','赵建国','2026-12-23 19:30+08',true,'2026-12-23 17:30+08'),
    ('dr-9','2026-12-18','2026-12','u-sales','王海洋','org-sales1','销售一部（政企与制造）','商务谈判','远程电话','比亚迪精密','跟进 IPG 终端加密特价授权与招标文件澄清','原厂特价函已下发，待内部价格审批流签批','已闭环','已批复','毛利率保持在 20% 以上即可放行。','u-director','陈志远','2026-12-18 19:30+08',true,'2026-12-18 17:30+08'),
    ('dr-10','2026-12-16','2026-12','u-director','陈志远','org-sales1','销售一部（政企与制造）','客户拜访','现场上门','邦彦技术','回顾年度合作情况并推动 26 年维保续签启动','客户 IT 总监同意 1 月初启动续保流程','已闭环','已批复','注意发展其安全部内线教练。','u-admin','向望俊','2026-12-16 19:30+08',true,'2026-12-16 17:30+08'),
    ('dr-11','2026-12-15','2026-12','u8','林婉晴','org-commerce','商务与供应链部','内部协同','远程电话','华强智造','核对 12 月末 6 笔核心应收尾款及 ERP 采购同步状态','已完成 4 笔回款核销，剩余 2 笔已发起自动催款推送','已闭环','已批复','继续紧盯超期账款。','u7','周明辉','2026-12-15 19:30+08',true,'2026-12-15 17:30+08')
ON CONFLICT DO NOTHING;

WITH team(uid,uname,did,dname,leader,lname,kind,customer,plan,result,advice) AS (
 VALUES
    ('u-sales','王海洋','org-sales1','销售一部（政企与制造）','u-director','陈志远','客户拜访','华强智造','核实扩容预算和采购排期','确认两处机房设备清单','补充到货时间。'),
    ('u-sales_peer','方明','org-sales1','销售一部（政企与制造）','u-director','陈志远','客户经营','元征科技','核对维保到期设备','完成序列号比对','本周提交续保报价。'),
    ('u-director','陈志远','org-sales1','销售一部（政企与制造）','u-admin','向望俊','商务谈判','顺丰科技','商定二期付款节点','已确认预付款比例','跟进合同用印。'),
    ('u-presales','李嘉豪','org-presales','技术售前与解决方案部','u-admin','向望俊','方案交流','迈瑞医疗','评审零信任接入方案','完成终端兼容验证','归档测试报告。'),
    ('u11','何志伟','org-delivery','交付工程与售后服务中心','u10','赵建国','项目交付','思乐数据','巡检核心交换机','已更新巡检表','留存客户签字件。'),
    ('u8','林婉晴','org-commerce','商务与供应链部','u7','周明辉','内部协同','比亚迪精密','核对订单与发票','核销已到账款项','跟进余款。')
), entries AS (
 SELECT *,date '2026-12-01'+(d-1) AS dt, (d+n)%4<>0 AND d<24 AS approved
 FROM (SELECT *,row_number() OVER (ORDER BY uid)::int AS n FROM team) t
 CROSS JOIN unnest(ARRAY[1,2,3,4,7,8,9,10,11,14,17,24,25]) AS days(d)
 WHERE (d+n)%7<>0
)
INSERT INTO syn_daily_reports
 (id,report_date,report_month,owner_id,owner_name,dept_id,dept_name,work_type,work_mode,customer_short,
  plan_content,result_content,status,review_status,review_comment,reviewer_id,reviewer_name,reviewed_at,read_by_owner,created_at)
SELECT 'dec26-'||uid||'-'||d,dt,'2026-12',uid,uname,did,dname,kind,
 CASE WHEN kind='内部协同' THEN '公司坐班' WHEN (d+n)%3=0 THEN '远程电话' ELSE '现场上门' END,
 customer,plan,result,CASE WHEN d%2=0 THEN '跟进中' ELSE '已闭环' END,
 CASE WHEN approved THEN '已批复' ELSE '未批复' END,CASE WHEN approved THEN advice ELSE '' END,
 CASE WHEN approved THEN leader END,CASE WHEN approved THEN lname END,
 CASE WHEN approved THEN (dt+time '19:00') AT TIME ZONE 'Asia/Shanghai' END, approved AND d<14,
 (dt+time '17:30') AT TIME ZONE 'Asia/Shanghai'
FROM entries ON CONFLICT DO NOTHING;

-- 鉴权种子和前端演示使用不同编号，按唯一登录名关联，绝不创建或修改登录账号。
DO $seed$
DECLARE person record;
BEGIN
 IF to_regclass('sys_users') IS NOT NULL THEN
  FOR person IN
   SELECT sample.uid, u.id, u.dept_id FROM (VALUES
    ('u-admin','admin'),
    ('u-director','chenzy'),
    ('u-sales','wanghy'),
    ('u-sales_peer','fangm'),
    ('u4','liusiyuan'),
    ('u-presales','lijh'),
    ('u6','zhouyuhang'),
    ('u7','zhouminghui'),
    ('u8','linwanqing'),
    ('u9','zhangmin'),
    ('u10','zhaojianguo'),
    ('u11','hezhiwei'),
    ('u12','wusiqi'),
    ('u-finance','sunxm')
   ) sample(uid,login) JOIN sys_users u ON u.username=sample.login
  LOOP
   UPDATE syn_daily_reports SET owner_id=person.id,dept_id=person.dept_id
   WHERE report_month='2026-12' AND owner_id=person.uid AND (id LIKE 'dec26-%' OR id ~ '^dr-[0-9]+b?$');
   UPDATE syn_daily_reports SET reviewer_id=person.id
   WHERE report_month='2026-12' AND reviewer_id=person.uid AND (id LIKE 'dec26-%' OR id ~ '^dr-[0-9]+b?$');
   UPDATE syn_work_plans SET owner_id=person.id,dept_id=person.dept_id
   WHERE owner_id=person.uid AND id LIKE 'JH-202612-%';
   UPDATE syn_business_trainings SET owner_id=person.id,dept_id=person.dept_id
   WHERE owner_id=person.uid AND id LIKE 'PX-202612-%';
   UPDATE syn_expense_accounts SET owner_id=person.id,dept_id=person.dept_id
   WHERE owner_id=person.uid AND id LIKE 'BX-202612-%';
  END LOOP;
 END IF;
END $seed$;
