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
2. **无缝对接 Go 后端**：
   - 复制 `.env.example` 为 `.env`
   - 将 `VITE_API_MODE=remote` 并设置 `VITE_API_BASE_URL=http://localhost:8080/api/v1`
   - 所有接口路由与 `{ code, message, data, meta }` 统一响应结构定义于 `src/services/http.ts` 与 `src/types/oa.ts`。

## 全量功能域覆盖

- **流程中心**：我的待办（含 SLA 超期告警与可视化流程图审批抽屉）、我的待阅（批量已阅）、我的已办/已阅、我的流程、流程委托、流程实例/任务查询、33 条业务流程发起目录
- **协同办公**：企业门户（无重叠 KPI 仪表盘、个人/团队排名、案例知识库、6 大资讯栏目）、工作日报总览（31 天闭环矩阵日历）、销售/售前/售后/商务 4 类个人看板、费用报销/工单任务/信息发布等 10 项协同台账
- **基础档案**：客户运营分层管理、17 列客户档案（启信工商查验 + 联系人子表）、联系人/供应商/品牌结构/产品库/资产台账
- **销售管理**：线索池/我的线索、项目驾驶舱（必签/可控/参与 + 策略计划）、价格审批总览、七步法漏斗与产品分布预警、自动汇总设备清单的新建项目表单
- **商务与财务**：销/采合同与 9 阶段借测总览、出入库与退还、收付款流水/核销/付款申请/开票/支票
- **交付、经营、目标、分析与 KPI**：交付与 400 服务总览、月度服务矩阵、续费/客户/产品经营、Q1-Q4 季度权重联动、部门×品牌经营分析透视矩阵、实时核算 KPI 绩效表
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

- 功能盘点与 Go 后端契约：[docs/OA_FUNCTIONAL_SPEC.md](docs/OA_FUNCTIONAL_SPEC.md)
- 视觉规范、分步开发与逐页验收清单：[docs/DEVELOPMENT_AND_ACCEPTANCE_PLAN.md](docs/DEVELOPMENT_AND_ACCEPTANCE_PLAN.md)
