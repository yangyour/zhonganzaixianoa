# 原低代码平台（CloudPivot）全量原始元数据与数据结构存档

> **采集原则**：100% 纯只读提取（0 写入、0 修改、0 发布），作为新系统 **React + TypeScript + Go (GORM / PostgreSQL)** 原生重构的数据字典与表结构唯一基准。新系统已彻底剥离低代码表单/模型/流程设计器壳层，将全部业务结构固化为原生高性能代码。

## 一、导出文件清单

| 文件 / 目录 | 内容说明 | 数量统计 |
| :--- | :--- | :--- |
| `01_apps_catalog.json` | 全部应用目录、分组、定制看板/报表与业务模型映射 | **11** 个应用 |
| `02_models_schemas_all_62.json` | 全量业务数据模型总表（字段编码、名称、类型、属性、子表列、列表视图查询/展示列、关联流程节点） | **62** 张主表、**1966** 个主表字段、**50** 张明细子表 |
| `models/<appCode>/<schemaCode>.json` | 按应用拆分的单表独立 JSON Schema（便于直接生成 Go struct 与 SQL DDL） | **62** 个独立 JSON 文件 |
| `03_data_dictionaries_all_103.json` | 系统全部数据字典（编码、分类、结构类型及全部枚举键值项） | **103** 组数据字典 |
| `04_organization_depts_users_roles.json` | 组织架构部门树、在职/离职人员清单、全部业务角色（含 `SYS...` 角色 ID 与管辖范围） | **15** 个部门节点、**20** 个业务角色 |
| `05_integration_services_15_endpoints.json` | 原平台 `SCP后台接口调用` 业务回调钩子与自定义接口方法定义（后续由 Go Service 层原生内聚实现） | **6** 组服务、**15** 个回调方法 |

## 二、全量 62 张业务模型索引

| # | 应用编码 | 模型表编码 (`schemaCode`) | 业务名称 | 主字段数 | 嵌套子表 (`subSchema`) | 绑定流程编码 |
| :---: | :--- | :--- | :--- | :---: | :--- | :--- |
| 1 | `synergy` | `lx_work_report` | 工作报告 | 52 | - | `work_report` |
| 2 | `synergy` | `lx_weekly_report` | 工作周报 | 42 | `lx_weekly_info`(11) | `weekly_report` |
| 3 | `synergy` | `lx_expense_account` | 费用报销 | 20 | `expenseAccountInfo`(11), `expense_account_info`(0) | `expense_account` |
| 4 | `synergy` | `lx_business_cultivate` | 业务培训 | 23 | `lx_cultivate_grade`(10) | `business_cultivate` |
| 5 | `synergy` | `lx_market_activities` | 市场活动 | 18 | `lx_market_activities_info`(7) | - |
| 6 | `synergy` | `lx_business_followUp` | 业务跟进 | 48 | - | `business_followUp` |
| 7 | `synergy` | `lx_project_task` | 工单任务 | 31 | - | `project_task` |
| 8 | `synergy` | `lx_scan_card` | 扫名片 | 23 | - | - |
| 9 | `synergy` | `lx_info_release` | 企业-信息发布 | 20 | - | `info_release` |
| 10 | `synergy` | `lx_work_plan` | 工作计划 | 29 | `lx_work_plan_info`(7) | - |
| 11 | `basics` | `lx_client_info` | 客户档案 | 77 | `lx_client_contacts_info`(8), `lx_client_business_scene`(5) | - |
| 12 | `basics` | `lx_contacts_info` | 联系人 | 28 | - | - |
| 13 | `basics` | `lx_supplier_info` | 供应商 | 15 | - | - |
| 14 | `basics` | `lx_product_type` | 品牌结构 | 10 | - | - |
| 15 | `basics` | `lx_product_info` | 产品库-档案 | 22 | - | - |
| 16 | `basics` | `lx_client_property` | 客户资产台账 | 13 | `lx_property_file`(3), `lx_client_property_info`(27) | `client_property` |
| 17 | `basics` | `lx_client_apply` | 客户申请 | 11 | `lx_client_apply_info`(5) | `client_apply` |
| 18 | `sales` | `lx_project_clue` | 项目线索 | 31 | `lx_projectClue_product_info`(21) | - |
| 19 | `sales` | `lx_project_list` | 项目列表 | 73 | `lx_project_product_info`(27), `lx_project_step_info`(7), `lx_project_analysis`(5) | - |
| 20 | `sales` | `lx_price_approval` | 价格审批 | 50 | `lx_approval_product_info`(29), `lx_purchase_pay_info`(11) | `price_approval` |
| 21 | `sales` | `lx_project_need_scene` | 需求场景 | 13 | - | - |
| 22 | `sales` | `lx_project_file` | 需求文档 | 16 | - | - |
| 23 | `commerce` | `lx_za_sales_contract` | 销售合同 | 103 | `lx_contract_product_info`(28), `lx_cpurchase_pay_info`(11) | `sales_contract` |
| 24 | `commerce` | `lx__purchase_orders` | 采购合同 | 71 | `lx_orders_product_info`(31) | `purchase_orders` |
| 25 | `commerce` | `lx_project_loan` | 销售借测 | 55 | `lx_loan_product_info`(0) | `project_loan` |
| 26 | `commerce` | `lx_loan_orders` | 采购借测 | 36 | `lx_loanOrders_product_info`(0) | `loan_orders` |
| 27 | `commerce` | `lx_sales_return` | 销售退还 | 36 | `lx_return_product_info`(29) | `salesReturn` |
| 28 | `commerce` | `lx_purchase_refund` | 采购退还 | 35 | `lx_puReturn_product_in`(30) | `purchaseRefund` |
| 29 | `commerce` | `lx_inventory_info` | 入库单 | 42 | `lx_invent_product_info`(33) | `inventory_info` |
| 30 | `commerce` | `lx_stock_out` | 出库单 | 27 | `lx_out_product_info`(33) | `stock_out` |
| 31 | `commerce` | `lx_address_updated` | 合同地址变更 | 14 | - | - |
| 32 | `commerce` | `lx_receipt_list` | 收付款流水单 | 28 | - | `receipt_apply` |
| 33 | `commerce` | `lx_receipt_check_list` | 收款-核销单 | 40 | - | `receipt_check_list` |
| 34 | `commerce` | `lx_pay_orders` | 付款-核销单 | 49 | - | `pay_orders` |
| 35 | `commerce` | `lx_pay_apply` | 付款申请 | 33 | - | `pay_apply` |
| 36 | `commerce` | `lx_invoice_list` | 开票管理 | 20 | - | - |
| 37 | `commerce` | `lx_cheque_list` | 支票管理 | 18 | - | `cheque_list` |
| 38 | `consign` | `lx_project_test` | 项目测试列表 | 67 | `lx_test_product_info`(21), `lx_project_test_contacts`(9) | `project_test` |
| 39 | `consign` | `lx_project_deliver_list` | 项目交付列表 | 81 | `lx_deliver_product_info`(23), `lx_project_deliver_contacts`(9) | `projectDeliver` |
| 40 | `consign` | `lx_problem_manage` | 400问题工单 | 48 | `lx_problem_product_info`(17), `lx_problem_deliver_contacts`(9) | `problem_manage` |
| 41 | `consign` | `lx_project_inspection` | 巡检工单 | 34 | `lx_inspection_product_info`(15), `lx_inspection_contacts`(9) | `project_inspection` |
| 42 | `consign` | `lx_customer_reviews` | 客户评价 | 26 | - | `customer_reviews` |
| 43 | `operation` | `lx_renew_project_list` | 续费项目列表 | 64 | `lx_renew_product_info`(28), `lx_orig_renew_product_info`(21) | `renew_project_list` |
| 44 | `operation` | `lx_client_operation_list` | 客户经营列表 | 39 | `lx_client_operation_info`(16) | `client_operation_list` |
| 45 | `operation` | `lx_renew_update_apply` | 续费项目变更申请 | 12 | - | `renew_update_apply` |
| 46 | `operation` | `lx_renew_merge_apply` | 续费项目合并申请 | 18 | `lx_orig_apply_product_info`(21), `lx_now_apply_product_info`(26) | `renew_merge_apply` |
| 47 | `target` | `lx_sales_target` | 销售业绩目标 | 25 | `lx_product_target`(8) | - |
| 48 | `target` | `lx_client_target` | 客户业绩目标 | 37 | `q1_target`(10), `q2_target`(10), `q3_target`(10), `q4_target`(10) | - |
| 49 | `target` | `lx_target_ratio` | 业绩分析比例 | 14 | - | - |
| 50 | `kpi` | `lx_performance_protocol` | 绩效拟定 | 27 | `lx_check_content`(17) | `performance_protocol` |
| 51 | `kpi` | `lx_performance_model` | 绩效模板 | 12 | `lx_model_info`(14) | - |
| 52 | `system` | `lx_business_info` | 工商信息 | 32 | - | - |
| 53 | `system` | `lx_info_release_catalog` | 信息发布目录 | 9 | - | - |
| 54 | `system` | `lx_email_send_record` | 邮件发送记录 | 22 | - | - |
| 55 | `system` | `lx_client_info_trace` | 客户档案留痕 | 18 | - | - |
| 56 | `system` | `lx_configured` | 外部应用对接配制信息 | 19 | - | - |
| 57 | `system` | `lx_industry` | 企业行业 | 11 | - | - |
| 58 | `system` | `lx_project_step` | 项目七步法-五要素 | 17 | `lx_project_step_list`(5), `lx_project_analysis_list`(5), `lx_project_isValid_list`(2) | - |
| 59 | `system` | `lx_project_list_track` | 项目列表留痕 | 24 | - | - |
| 60 | `system` | `lx_peiod` | 付款周期 | 9 | - | - |
| 61 | `test` | `test_test01` | 测试人员默认值 | 8 | - | `wo_test_test01` |
| 62 | `test` | `test_ceshi23` | 请假单-测试流程 | 21 | `Sheet1774432673234`(7) | `test_start` |
