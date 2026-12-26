# 智企协同 OA — 企业智能综合管理平台（前端精修重构版）

> 基于原有线上 OA 系统全量盘点重构，采用 **React 18 + TypeScript + Vite + Tailwind CSS + ECharts** 构建最新精修版前端，并按 **Go 后端（Gin / Fiber + GORM）** 标准分层设计接口契约。

## 快速启动

```bash
pnpm install
pnpm dev
```

访问地址：`http://127.0.0.1:5178`  
默认演示账号：`xiangwangjun` / 密码：`123`（亦可访问 `/login` 体验精修版登录页）

## 品牌占位与 Go 后端切换

1. **一行替换品牌名与版权**：修改 `src/config/brand.ts` 即可全局替换系统名称、英文标识、租户列表、防泄密水印与页脚版权。
2. **远程阿里云开发与存量组件复用对接**：
   - 开发、联调与部署统一在**远程阿里云机器**（连接凭据存放于本地未跟踪文件 `远程.txt`，严禁入库）执行；
   - **100% 复用远程阿里云宿主机既有工具链与中间件**：工具链 `/opt/mssp-dev/tools/{go/bin,bin}`（Go `1.26.12` / Node `v22.22.0`）、PostgreSQL+`pgvector`（`mop-lan-postgres` `127.0.0.1:12060` → 独立库 `zhonganoa`）、Redis 7（`mop-lan-redis` `127.0.0.1:12070` → 独立 DB + `zhonganoa:` 前缀）、MinIO（`mop-lan-minio` `127.0.0.1:19000` → 独立桶 `zhonganoa-files`）、RabbitMQ 4（`mop-lan-rabbitmq` `127.0.0.1:5673` → 独立 vhost `/zhonganoa`）、本地向量服务（`127.0.0.1:11434` `qwen3-embedding:0.6b`）及 **Web 部署网关容器 `zhonganoa-web-10008`**（`0.0.0.0:10008`，挂载 `/opt/zhonganoa-test-web/{dist,default.conf}` → 反代 `/api/v1/` 至本机 Go 服务 `18050`）；**`10005` 端口（`zhonganoa-web-10005` / `/opt/zhonganoa-web/dist`）仅作为演示版本保留，常规迭代严禁覆盖部署**；
   - 所有接口路由与 `{ code, message, data, meta }` 统一响应结构定义于 `src/services/http.ts` 与 `src/types/oa.ts`。

## 全量功能域覆盖

- **流程中心**：我的待办（含 SLA 超期告警与可视化流程图审批抽屉）、我的待阅（批量已阅）、我的已办/已阅、我的流程、流程委托、流程实例/任务查询、33 条业务流程发起目录
- **协同办公**：企业门户（无重叠 KPI 仪表盘、个人/团队均值排名、案例知识库、6 大资讯栏目）、AI 数字助理（个人助理 + 5 大部门智能体）、工作日报总览（部门×成员×31天 5 态批复热力矩阵）、销售/售前/售后/商务 4 类个人看板、费用报销/培训等协同台账
- **客户与渠道主数据**：客户四级分层运营（支持按部门/销售个人同频对焦）、全司客户总库（归属查询防撞单 + 跨名下认领/划转申请 + 离职交接）、客户 360° 全景抽屉（9 页签 + 联系人决策树 + 新签/续费双轨）、按「客户公司→合同设备清单」一级聚合的客户资产维保台账、渠道伙伴体系、供应商与产品库
- **销售管理与可配置方法论**：线索池认领转化、必签/可控/参与三栏横向手风琴项目驾驶舱（12 维穿透筛选 + 14/30 天停滞升级预警）、`C631S` 可配置销售方法论（七步法三要素门禁 + 项目诊断一键同步日报 + 产品同步报价单 + `C-3F1W-S` 三环赢单分析转盘 + 赢丢单复盘）、KA 铁三角准入与 ATI/ATB 门禁、价格审批毛利红线损益决策舱
- **商务与财务**：销售合同 7 节点进度看板 + 9 页签履约工作台 + 固定标准制式合同电子签章预览、上游采购合同与出入库 SN 联动、收付款流水/核销/开票（借测模块 `commerce.loan` 默认关闭可按需启用）
- **交付、经营、目标、分析与 KPI**：PMP 7 步项目交付与 POC 测试极简工作台（SS/S/A/标准定级 + KCP1~4 门禁）、400 工单（企微群故障截图 OCR 智能建单 + SN 反查）与外部 MSP 技服工单双向穿透、30/60/90 天维保续费三栏看板、2×10 可翻页 20 家上游原厂销量矩阵、销售与 KA 目标倒推沙盘、三级折叠经营分析透视表、16+ 原子 KPI 组装配置器与系统行为自动取数核验、全屏实时经营指挥大屏（`/screen/command`）
- **人事人才与全系统「业财人服」AI 战力闭环（前端已全量落地）**：深度融合 OA 业财与人才数据，覆盖 7 大精修视图（**员工全周期档案**、**招聘与画像选才**、**假勤管理**、**薪酬与调薪**、**绩效考核**、**能力与贡献评估**、**盘点与人才画像**），内置简历/证书一键解析、STAR 结构化面试追问、OA 突出贡献自动发现、证据链绩效偏差校准、转正四项自动核验、九宫格 30-60-90 天导师 IDP 与高绩标杆反推画像；并向上反哺全业务流形成**五大差异化商业卖点**：① 销售立项**铁三角智能组队**、② 经营矩阵**上游原厂代理保级与持证雷达**、③ PMP 交付与测试**资质负荷均衡智能派工**、④ 离职归档**客户与商机零流失智能接棒**、⑤ 业财人穿透**组织人效 ROI 驾驶舱**
- **基础配置**：外部服务对接（高德地图 / 启信工商 / 全文检索）、工商信息、信息发布目录、邮件记录、企业行业、项目七步法标准、付款周期与客户/项目变更留痕
- **系统管理后台 (`/admin`)**：已彻底剥离原第三方低代码平台（应用中心、四合一表单/模型/流程设计器、动态用户拓展表、低代码数据源总线），收敛为纯粹的企业级原生管理后台：**组织与角色**（部门与成员 / 20 项业务角色与数据范围）、**数据字典**（全宽枚举键值维护）、**通知与接口**（文件存储 / 在线预览 / 邮件 / 消息通知 / 开放接口客户端）、**系统与审计**（常规设置 / 分管管理员 / 登录与操作审计日志 / 运行信息）

## 原低代码平台全量原始数据结构存档（供 Go 后端建模）

- 归档总索引：[docs/legacy-raw-data/README.md](docs/legacy-raw-data/README.md)
- 11 个应用与视图目录：[docs/legacy-raw-data/01_apps_catalog.json](docs/legacy-raw-data/01_apps_catalog.json)
- 62 张主表（1,966 字段 + 50 张子表 + 列表视图 + 关联流程节点）：[docs/legacy-raw-data/02_models_schemas_all_62.json](docs/legacy-raw-data/02_models_schemas_all_62.json) 及 `docs/legacy-raw-data/models/<appCode>/<schemaCode>.json`
- 103 组系统数据字典全集：[docs/legacy-raw-data/03_data_dictionaries_all_103.json](docs/legacy-raw-data/03_data_dictionaries_all_103.json)
- 15 个部门、人员与 20 个组织角色：[docs/legacy-raw-data/04_organization_depts_users_roles.json](docs/legacy-raw-data/04_organization_depts_users_roles.json)
- 6 组原平台后端业务回调接口定义（15 个方法）：[docs/legacy-raw-data/05_integration_services_15_endpoints.json](docs/legacy-raw-data/05_integration_services_15_endpoints.json)

## 设计与开发文档

- **分模块单点开发实施说明书（`M01 ~ M16` 现况基线 · AI/研发提示词 · 硬性约束全集）**：[docs/MODULAR_DEV_PROMPTS_AND_CONSTRAINTS.md](docs/MODULAR_DEV_PROMPTS_AND_CONSTRAINTS.md)
- 功能盘点与 Go 后端契约：[docs/OA_FUNCTIONAL_SPEC.md](docs/OA_FUNCTIONAL_SPEC.md)
- 视觉规范、前端精修里程碑与逐页验收清单：[docs/DEVELOPMENT_AND_ACCEPTANCE_PLAN.md](docs/DEVELOPMENT_AND_ACCEPTANCE_PLAN.md)
- 录屏需求全量溯源拆解文档：[docs/录屏需求全量拆解与分步开发实施文档.md](docs/录屏需求全量拆解与分步开发实施文档.md)
- 全系统「业财人服」AI 深度赋能与差异化商业卖点白皮书：[docs/AI_HR_CROSS_SYSTEM_VALUE_PROPOSITION.md](docs/AI_HR_CROSS_SYSTEM_VALUE_PROPOSITION.md)
