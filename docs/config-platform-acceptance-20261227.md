# 配置化升级联调与发布验收 · 2026-12-27

## 发布范围

本次变更只发布至阿里云测试环境 `10008`。部署前确认仓库为 `E:/work/wxw12/zhonganoa`，origin 为 `github.com/yangyour/zhonganzaixianoa.git`。通过 `git archive` 从已合入且推送的 main 历史生成冻结快照。后端使用 `c9f0a73`，前端经 `96fb9ef` 补齐线索状态，最终使用 `85ffff8`。并行主线的 057–060 及其他工作区改动不在本次后端发布范围。未对 10005、演示目录或同机兄弟服务执行管理或变更操作。

## 问题与修复

| 范围 | 修复及证据 |
| --- | --- |
| 首次登录 | `src/App.tsx` 将 HR 数据提供器限定在登录后路由。修复前地址已跳转但登录页停留超过 100 秒。修复后双身份均直接进入门户、打开通知并退出。 |
| 流程 | `src/components/workflow/StartWorkflowDrawer.tsx` 按命中的节点发送 `formData.selectedApprovers`，金额条件不再依赖固定类别。 `src/services/api/workflowConfig.api.ts`、`workflow.api.ts`、`src/pages/admin/WorkflowConfigStudioPage.tsx` 对齐开始、提交、审批和结束，保留 0 小时继承系统默认值。 |
| 合同 | `src/components/commerce/StandardContractPreviewModal.tsx`、`src/services/api/commerce.api.ts`、`businessRules.api.ts` 传模板 ID、编码及更新时间，远程无可用模板时停止签章，不再补入其他模板的默认条款。 `server/internal/modules/commerce/{pdf,models,service,handler,commerce_test}.go` 与迁移 054 保存签章时的模板快照。真实 MinIO 回归验证第二份同类型模板专属标题、冲突与过期拒绝、历史快照及 PDF 下载。验的是模板和数据一致性，未做 HTML 与 PDF 逐像素比对。 |
| 监控及界面 | `src/pages/admin/IntegrationMonitorPage.tsx` 单独显示已跳过和已停止事件，排除错误重发。流程页简化审批预览文案。三个管理页、六个规则标签与通知抽屉的禁用配色、标题及术语扫描未命中。 |
| 线索 | `src/services/api/salesProject.api.ts`、`src/pages/crm/SalesLeadsPage.tsx`、`src/components/common/StatusBadge.tsx` 接通 `recycleOverdue`，登记跟进或退回后清除。双身份查询公海和个人线索均返回成功，非空行均有布尔值。 |
| 并发工作区 | `src/services/api/commerceUpgrade.api.ts` 两处 TS2322 对应的资产映射使用空串兜底。并发会话已改动此文件，保留其他行及其交付权。该未跟踪文件只参加全工作区构建校验，未夹带到发布快照。 |

## 测试与实机结果

- 按仓库约定，本地核对 Git、文件范围和差异。编译、单测、类型检查和生产构建在阿里云执行，使用 Go 1.26.12、Node 22.22.0 和既有项目依赖。首轮缺组织样本和拖拽依赖，补齐后重跑。未安装第二套 SDK。
- 发布版 `go test ./cmd/server ./internal/...`、`go test ./...`、`TestSalesToFulfillment`、`COMMERCE_TEST_PG=1 COMMERCE_TEST_MINIO=1 go test -count=1 ./internal/modules/commerce` 通过。实际创建完整 Gin 路由，静态 calendar、vendors 与动态规则各自返回正确类型。另外对主线 85ffff8 的 Go 全量包和 TestSalesToFulfillment 回归通过，未发布其中的并发后端功能。
- `npm run typecheck`、`npm run build` 均通过。正式构建读取 `.env.production`，模式 remote，API 基址 `/api/v1`。Vite 存在大于 700 kB 的分包提示。完整工作区另行构建通过。
- `10008` API 主验收每轮 56 个 HTTP 200 且业务码 0，另有 6 个预期 403。双身份 login 和 me 的顶层及 user 水印开关均为一致的布尔值。员工通讯录、运行菜单、字典、设置、通知、pricing、commerce、delivery、serviceticket、crm、hr、kpi、calendar 和 vendors 通过。模板读写、编号读写、毛利新增和知识重建拒绝越权。
- 管理员克隆、更新自定义表单及节点、预览命中与跳过两条路径、员工目录回读、删除和复查通过。自选、角色、岗位、部门负责人解析人数为 2、2、1、1，负责人身份匹配。审批日志不可删除，在同机独立 PostgreSQL schema 和专用 Redis 前缀上以真实 Gin API 完成发起、抄送、OR 审批和同节点剩余任务取消，最终 APPROVED，隔离清理测试 PASS。未在在服库写入不可删的测试审批历史。
- 毛利红线新增 17.25%、更新 18.75%、员工读取、删除复查通过。单号预览、合同模板、原厂、2026 日历、参数绑定、投递监控、ERP 队列、AI 配置、知识重建、400 工单列表和详情、交付单审批状态均通过。知识重建处理、失败、剩余均为 0。1 张真实工单的响应与解决时限非空，五个 SLA 字段齐全。
- 浏览器复核双身份登录与通知，管理员流程配置、业务规则六个标签和队列监控。最终从 10008 直接加载资源，三页可见 h1 数量均为 0，未记录脚本或 HTTP 错误。初查浏览器脚本在退出时仍有未结束的首页请求，旧会话失效后出现 401。复测等首页加载完成再退出，无异常，已确认临时联调会话为 0。
- 在服查询临时模板、实例和毛利红线均为 0。保留正常系统审计与登录日志。业务方签收另计。

## 在服与回退

`zhonganoa-api.service` 处于 active/running，监听 127.0.0.1 和 172.17.0.1 的 18050。启动后最近 50 条日志无严重错误及 5xx。数据库迁移表有 052–056 全部五条记录。直连和反代健康检查中四项依赖均正常。主页和全部 92 个文件的 HTTP 内容与构建 SHA-256 一致，dist 目录 inode 保持 2387890。

| 对象 | SHA-256 |
| --- | --- |
| 首版全栈冻结包 | `1bde43e86893468a107387dd090a6444d6784d018d2294aff67f0cec7a67f68c` |
| 在服 Go 二进制 | `520ad6b1e7edb1a26ba4a46e4cd6e0c6bc79f2325317ce5ec7de4c052dd4fc99` |
| 最终前端冻结包 | `96d92d265986c8b47aa9c453237c677de9be5a1f15b0bbf188de1e68afda89cf` |
| 最终 index.html | `af5ac8743903adc2c74b318ce45355771f2c233203f1bebc97caff61de8b6e5f` |
| 最终 dist.sha256 清单 | `99be2b32e31a0b0f630bd2602e33872f021c867cfe1d1e36b914c81190542e44` |

- 后端备份为 `/opt/zhonganoa-server/backup_20261227_105651_before_c9f0a73`，含 bin、src 和 migrations。回退时恢复备份中的二进制、代码和脚本，重启该 API 服务并复查健康。已执行的数据库迁移不会随文件回退而自动撤销。
- 首次前端备份为 `/opt/zhonganoa-test-web/dist_backup_20261227_105700`，后续两次分别为 `/opt/zhonganoa-test-web/dist_backup_20261227_110107` 和 `/opt/zhonganoa-test-web/dist_backup_20261227_110724`。回退前先备份现有 dist，按目标版本将备份内容原地同步至挂载目录并复核入口和资源。
- 实机证据与哈希清单位于 `/opt/zhonganoa-server/config-integ-052056/`，包含 release、finalweb、live-final.log 和 iso.log。
