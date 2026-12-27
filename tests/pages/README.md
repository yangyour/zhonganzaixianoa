# OA 页面与接口联合回归

测试通过 Chromium 操作真实页面。每次运行只给一个测试组使用一个临时租户。测试数据来自仓库迁移和组织资料。不同组不共享订单、账号会话、权限修改或考勤记录。

## 先决条件

- 在 OA 开发机使用项目现有工具链和已授权的应用环境。数据库限 zhonganoa 与 zhonganoa_app，Redis 限 DB 6。需要 server/migrations 和 docs/legacy-raw-data 中的组织及字典文件。
- 使用同一提交的前端和后端。远程构建前端时设置 VITE_API_MODE=remote 及 VITE_API_BASE_URL=/api/v1。将 OA_PAGE_DIST 指向绝对路径、末级名为 dist 的冻结构建目录。
- 浏览器端需要 Python、pytest、Playwright 和 Chrome。通过受保护的环境变量提供 OA_E2E_PASSWORD，为每轮生成独立的随机口令，仅将相同值注入测试进程和浏览器测试。测试入口只在新建的临时结构中为在用种子用户设置该口令。不要将口令、令牌或完整响应输出到报告。

## 启动和清理

在测试机的 server 目录编译和运行。每个进程使用不同的私有目录。

```bash
export PATH=/opt/mssp-dev/tools/go/bin:/opt/mssp-dev/tools/bin:$PATH
export GOMAXPROCS=2
export OA_PAGE_DIR="$(mktemp -d)"
go test -tags integration -c -o "$OA_PAGE_DIR/page-api" ./cmd/server
"$OA_PAGE_DIR/page-api" -test.run '^TestIsolatedPages$' -test.timeout 95m
```

通过已授权的 SSH 本地转发，把浏览器本机的独占回环端口连接到远端 OA_PAGE_DIR/api.sock。无需对外开放测试端口。浏览器端只接受 127.0.0.1 和健康接口返回的随机隔离标识。不要把写入套件指向共享测试或生产入口。

```powershell
$env:OA_E2E_URL = 'http://127.0.0.1:18130'
py -m pytest -p no:cacheprovider -q --tb=short tests/pages/test_group0.py
```

test_navigation.py 遍历企业版菜单和后台入口，禁用页单独核对。test_analytics_flow.py 校验跨页权重和四种报表的断线恢复。另用新租户执行 test_renewal_owner.py。其他分组分别在新租户运行 test_group1_operations.py 与 test_group1.py、test_group2_kpi.py 与 test_group2.py、test_group3.py、test_group4_ledgers.py 与 test_group4.py、test_group5_screen.py 与 test_group5.py。需要保留截图时将 OA_EVIDENCE_DIR 设为受保护的本地目录，截图不入库。

每次重跑使用新租户。按 Ctrl+C 或只向对应测试进程发送 SIGTERM，等待 PASS，确认套接字消失。测试退出时先释放专属 Redis 前缀内的键，再移除本进程生成的随机数据库结构。逐套启动和关闭，避免与全量数据库集成测试同时抢占连接。中断时仅核对本次随机标识，不清空共享库。

## 业务规则和最小复现

| 模块 | 始终成立的规则 | 关键用例 |
|---|---|---|
| M01 | 未确认的登录、下线、权限或会话变更不能生效 | 空账号、错误口令、断线下线、重试和角色切换 |
| M02 | 切换周期和看板后只显示最后一次有效结果，阅读回执来自服务端 | 看板快速切换、公告已读、掉线重连 |
| M03 | 员工、主管所见范围不同，取消不建单，重复批复不重复计数 | 空矩阵、员工提交、主管批复、员工已阅 |
| M04 | 失去响应后重试不重复建单，已办任务不能由旧标签再次批准 | 中断首次响应、同号重试、撤回、委托及过期页面 |
| M05 | 同名或信用代码冲突不能覆盖客户，工商查询失败不得合成结果 | 两个标签同时填写同一客户、越权打开档案 |
| M06 | SN 唯一，产品、合同和备注保存后回读一致 | 重复入库、网关查询、供应商和产品重新打开 |
| M07–M09 | 同一线索只能归属一名销售，暂停后禁止推进，报价金额及赠品成本准确 | 旧标签转化、暂停恢复、分析保存中断、两处报价入口 |
| M10 | 未审批不得出库核销，金额不可超额，签章失败不能显示已签 | 金额多于两位小数、重复提交、存储不可用、独立财务台账 |
| M11–M12 | 未满足交付检查点不得跳步，工单闭环不可重复，未配置服务不能冒充送达 | PMP、POC、取消重开、旧巡检页、OCR 未配置、MSP 待派发 |
| M13 | 扫描按资产和年度去重，批量转化丢失回执后不能再造线索 | 重复扫描、丢弃首个成功响应、按原键重试、备注保存中断 |
| M14 | 真实编号优先于姓名，零值不补默认，权重为整数且总和 100%，报表不重复折算 | 同名 KA、季度填零、0.5/0.5/0.5/98.5、空考核、过期筛选响应 |
| M15 | 普通员工只能读本人已发工资，取消调薪不提交，时间顺序合法 | 切换账号、隐藏工资、结束早于开始、重复确认、外勤回读 |
| M16 | 外部配置默认停用，密钥不回显，切换会话不串数据 | 改地址、断网保存、审计筛选与导出、切换智能体、发起后取消 |

测试租户不连接实际 MinIO、RabbitMQ 或第三方服务。页面验证这些依赖不可用时的处理。正常文件存取和独立消息队列由 Go 隔离集成测试覆盖。此入口不代表外部平台实发验收。
