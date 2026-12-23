export interface AdminRoleItem {
  id: string;
  code: string;
  name: string;
  group: '系统角色' | '企业核心角色';
  memberCount: number;
  scope: string;
}

export interface AdminSubAdmin {
  id: string;
  username: string;
  name: string;
  org: string;
  isSystem: boolean;
  modules?: string;
  orgScope?: string;
}

export interface AdminDictItem {
  id: string;
  code: string;
  name: string;
  type: '简单键值' | '树形字典';
  category: string;
  status: '有效' | '停用';
  creator: string;
  createdAt: string;
  updatedAt: string;
  entries: { code: string; label: string; sort: number }[];
}

export interface AdminOAuthClient {
  id: string;
  clientId: string;
  clientSecret: string;
  grantTypes: string;
  redirectUri: string;
  accessTokenValidity: number;
  refreshTokenValidity: number;
  remark: string;
}

export interface AdminLoginLog {
  id: string;
  name: string;
  username: string;
  source: 'PC门户' | '移动端' | '管理后台';
  time: string;
  browser: string;
  ip: string;
}

export interface AdminAuditLog {
  id: string;
  operator: string;
  username: string;
  module: string;
  action: string;
  target: string;
  time: string;
  ip: string;
  detail: string;
}

export const INITIAL_ADMIN_ROLES: AdminRoleItem[] = [
  { id: 'r1', code: 'SYS_ADMIN', name: '总经理', group: '企业核心角色', memberCount: 2, scope: '全公司' },
  { id: 'r2', code: 'ROLE_SALES_DIR', name: '销售总监', group: '企业核心角色', memberCount: 2, scope: '全销售体系' },
  { id: 'r3', code: 'ROLE_SALES_MGR', name: '销售经理', group: '企业核心角色', memberCount: 4, scope: '本部门及下级' },
  { id: 'r4', code: 'ROLE_SALES_LEAD', name: '销售组长', group: '企业核心角色', memberCount: 5, scope: '本小组' },
  { id: 'r5', code: 'ROLE_SALES_STAFF', name: '销售职员', group: '企业核心角色', memberCount: 16, scope: '仅本人及协同' },
  { id: 'r6', code: 'ROLE_PRESALES_MGR', name: '售前经理', group: '企业核心角色', memberCount: 2, scope: '技术售前部' },
  { id: 'r7', code: 'ROLE_PRESALES_LEAD', name: '售前组长', group: '企业核心角色', memberCount: 2, scope: '技术售前部' },
  { id: 'r8', code: 'ROLE_PRESALES_STAFF', name: '售前职员', group: '企业核心角色', memberCount: 7, scope: '仅本人支撑项目' },
  { id: 'r9', code: 'ROLE_COMMERCE_MGR', name: '商务经理', group: '企业核心角色', memberCount: 2, scope: '全公司合同' },
  { id: 'r10', code: 'ROLE_COMMERCE_STAFF', name: '商务职员', group: '企业核心角色', memberCount: 4, scope: '负责大区合同' },
  { id: 'r11', code: 'ROLE_PURCHASE', name: '采购职员', group: '企业核心角色', memberCount: 3, scope: '全公司采购' },
  { id: 'r12', code: 'ROLE_DELIVERY_MGR', name: '售后经理', group: '企业核心角色', memberCount: 2, scope: '交付与售后中心' },
  { id: 'r13', code: 'ROLE_DELIVERY_LEAD', name: '售后组长', group: '企业核心角色', memberCount: 2, scope: '本交付组' },
  { id: 'r14', code: 'ROLE_DELIVERY_STAFF', name: '售后职员', group: '企业核心角色', memberCount: 10, scope: '仅本人负责工单' },
  { id: 'r15', code: 'ROLE_FINANCE_MGR', name: '财务经理', group: '企业核心角色', memberCount: 1, scope: '全公司财务' },
  { id: 'r16', code: 'ROLE_FINANCE_LEAD', name: '财务组长', group: '企业核心角色', memberCount: 2, scope: '财务部' },
  { id: 'r17', code: 'ROLE_FINANCE_STAFF', name: '财务职员', group: '企业核心角色', memberCount: 3, scope: '应收/应付核销' },
  { id: 'r18', code: 'ROLE_CASHIER', name: '出纳职员', group: '企业核心角色', memberCount: 1, scope: '银行流水与支票' },
  { id: 'r19', code: 'ROLE_RENEW', name: '续费专员', group: '企业核心角色', memberCount: 3, scope: '存量客户续费' },
  { id: 'r20', code: 'ROLE_DEV', name: '技术开发', group: '系统角色', memberCount: 4, scope: '研发与开放接口' },
];

export const INITIAL_ADMINS: AdminSubAdmin[] = [
  { id: 'adm-1', username: 'xiangwangjun', name: '向望俊', org: '总经办 / 战略运营中心', isSystem: true },
  { id: 'adm-2', username: 'zhouminghui', name: '周明辉', org: '商务与供应链部', isSystem: true },
  { id: 'adm-3', username: 'lijiahao', name: '李嘉豪', org: '技术售前与解决方案部', isSystem: true },
  { id: 'adm-4', username: 'sunxiaomei', name: '孙晓梅', org: '财务与综合管理部', isSystem: true },
  { id: 'adm-5', username: 'linwanqing', name: '林婉晴', org: '商务与供应链部', isSystem: false, modules: '商务管理、基础档案', orgScope: '商务与供应链部' },
  { id: 'adm-6', username: 'chenzhiyuan', name: '陈志远', org: '销售一部（政企与制造）', isSystem: false, modules: '销售管理、目标管理、经营分析', orgScope: '销售一部、大客户销售部' },
  { id: 'adm-7', username: 'zhaojianguo', name: '赵建国', org: '交付工程与售后服务中心', isSystem: false, modules: '交付管理', orgScope: '交付工程与售后服务中心' },
  { id: 'adm-8', username: 'wusiqi', name: '吴思琪', org: '总经办 / 战略运营中心', isSystem: false, modules: '经营管理、基础档案', orgScope: '全公司客户域' },
  { id: 'adm-9', username: 'zhouyating', name: '周雅婷', org: '财务与综合管理部', isSystem: false, modules: '协同办公、KPI管理', orgScope: '全公司行政域' },
];

export const INITIAL_DICT_ITEMS: AdminDictItem[] = [
  {
    id: 'dict-1',
    code: 'targetType',
    name: '目标类型',
    type: '简单键值',
    category: '原厂目标',
    status: '有效',
    creator: '向望俊',
    createdAt: '2025-01-10',
    updatedAt: '2026-11-18',
    entries: [
      { code: 'targetType_1', label: '年', sort: 1 },
      { code: 'targetType_2', label: '季', sort: 2 },
      { code: 'targetType_3', label: '月', sort: 3 },
      { code: 'targetType_5', label: '周', sort: 4 },
    ],
  },
  {
    id: 'dict-2',
    code: 'region',
    name: '目标区域',
    type: '简单键值',
    category: '原厂目标',
    status: '有效',
    creator: '向望俊',
    createdAt: '2025-01-12',
    updatedAt: '2026-11-20',
    entries: [
      { code: 'region_1', label: '深圳', sort: 1 },
      { code: 'region_2', label: '珠海', sort: 2 },
      { code: 'region_3', label: '惠州', sort: 3 },
      { code: 'region_5', label: '河源', sort: 4 },
    ],
  },
  {
    id: 'dict-3',
    code: 'operationState',
    name: '客户经营状态',
    type: '简单键值',
    category: '客户经营列表',
    status: '有效',
    creator: '吴思琪',
    createdAt: '2025-02-14',
    updatedAt: '2026-10-22',
    entries: [
      { code: 'operationState_1', label: '未进行', sort: 1 },
      { code: 'operationState_2', label: '运行中', sort: 2 },
      { code: 'operationState_3', label: '成交', sort: 3 },
      { code: 'operationState_5', label: '失效', sort: 4 },
      { code: 'operationState_6', label: '失败', sort: 5 },
    ],
  },
  {
    id: 'dict-4',
    code: 'serviceType',
    name: '服务交付类型',
    type: '简单键值',
    category: '交付列表',
    status: '有效',
    creator: '赵建国',
    createdAt: '2025-03-01',
    updatedAt: '2026-09-12',
    entries: [
      { code: 'SELF', label: '我司服务', sort: 1 },
      { code: 'OEM', label: '原厂服务', sort: 2 },
      { code: 'THIRD', label: '第三方服务', sort: 3 },
      { code: 'NONE', label: '无服务', sort: 4 },
    ],
  },
  {
    id: 'dict-5',
    code: 'problemPriority',
    name: '400工单故障紧急度',
    type: '简单键值',
    category: '问题工单',
    status: '有效',
    creator: '何志伟',
    createdAt: '2025-04-06',
    updatedAt: '2026-12-01',
    entries: [
      { code: 'P1', label: 'P1-紧急中断（15min响应）', sort: 1 },
      { code: 'P2', label: 'P2-高优告警（1h响应）', sort: 2 },
      { code: 'P3', label: 'P3-常规咨询（4h响应）', sort: 3 },
    ],
  },
  {
    id: 'dict-6',
    code: 'inspectionHealth',
    name: '巡检健康度等级',
    type: '简单键值',
    category: '巡检工单',
    status: '有效',
    creator: '何志伟',
    createdAt: '2025-05-11',
    updatedAt: '2026-11-04',
    entries: [
      { code: 'A', label: '优秀（95-100分）', sort: 1 },
      { code: 'B', label: '良好（85-94分）', sort: 2 },
      { code: 'C', label: '需关注（<85分）', sort: 3 },
    ],
  },
  {
    id: 'dict-7',
    code: 'winRateTier',
    name: '赢单概率分级',
    type: '简单键值',
    category: '续费列表',
    status: '有效',
    creator: '吴思琪',
    createdAt: '2025-06-20',
    updatedAt: '2026-12-08',
    entries: [
      { code: 'MUST', label: '必签（90%）', sort: 1 },
      { code: 'CTRL', label: '可控（60%）', sort: 2 },
      { code: 'JOIN', label: '参与（30%）', sort: 3 },
    ],
  },
];

export const INITIAL_OAUTH_CLIENTS: AdminOAuthClient[] = [
  {
    id: 'oc-1',
    clientId: 'oa-web-portal',
    clientSecret: 'oa_demo_secret_9f8a7b6c5d4e3f2a1b0c9d8e',
    grantTypes: 'authorization_code, refresh_token',
    redirectUri: 'http://127.0.0.1:5178/auth/callback',
    accessTokenValidity: 7200,
    refreshTokenValidity: 604800,
    remark: 'Web 工作台与管理后台标准登录客户端',
  },
  {
    id: 'oc-2',
    clientId: 'erp-finance-sync',
    clientSecret: 'oa_demo_secret_2c4d6e8f0a1b3c5d7e9f1a2b',
    grantTypes: 'client_credentials',
    redirectUri: 'https://erp.internal.local/callback',
    accessTokenValidity: 3600,
    refreshTokenValidity: 86400,
    remark: '财务凭证与银行对公流水自动同步服务',
  },
];

export const INITIAL_LOGIN_LOGS: AdminLoginLog[] = [
  { id: 'll-1', name: '向望俊', username: 'xiangwangjun', source: 'PC门户', time: '2026-12-22 17:12:04', browser: 'Chrome 131 / Windows 11', ip: '113.87.162.45' },
  { id: 'll-2', name: '林婉晴', username: 'linwanqing', source: 'PC门户', time: '2026-12-22 14:08:31', browser: 'Edge 131 / Windows 11', ip: '113.87.162.48' },
  { id: 'll-3', name: '向望俊', username: 'xiangwangjun', source: '管理后台', time: '2026-12-22 09:50:12', browser: 'Chrome 131 / Windows 11', ip: '113.87.162.45' },
  { id: 'll-4', name: '陈志远', username: 'chenzhiyuan', source: '移动端', time: '2026-12-22 08:42:19', browser: 'DingTalk iOS 7.6', ip: '183.14.29.110' },
  { id: 'll-5', name: '孙晓梅', username: 'sunxiaomei', source: 'PC门户', time: '2026-12-21 16:25:44', browser: 'Chrome 131 / Windows 10', ip: '113.87.162.52' },
];

export const INITIAL_AUDIT_LOGS: AdminAuditLog[] = [
  {
    id: 'al-1',
    operator: '向望俊',
    username: 'xiangwangjun',
    module: '经营分析',
    action: '更新季度业绩比例',
    target: 'Q1:15% / Q2:15% / Q3:30% / Q4:40%',
    time: '2026-12-22 16:40:12',
    ip: '113.87.162.45',
    detail: '更新 2026 年度四季度目标分配比例，已同步刷新销售与战略品牌达成率。',
  },
  {
    id: 'al-2',
    operator: '林婉晴',
    username: 'linwanqing',
    module: '商务管理',
    action: '审批通过销售合同',
    target: 'XSHT-202612-0188 · 华强智造安全底座采购',
    time: '2026-12-22 15:18:05',
    ip: '113.87.162.48',
    detail: '商务审核通过，合同含税金额 ¥1,865,000，已自动生成交付立项待办。',
  },
  {
    id: 'al-3',
    operator: '陈志远',
    username: 'chenzhiyuan',
    module: '销售管理',
    action: '线索转为正式项目',
    target: 'PRJ-2026-0312 · 零信任接入一期',
    time: '2026-12-22 11:04:29',
    ip: '183.14.29.110',
    detail: '由销售线索 CLUE-202612-019 转化立项，初始阶段设为「需求挖掘」。',
  },
  {
    id: 'al-4',
    operator: '孙晓梅',
    username: 'sunxiaomei',
    module: '商务管理',
    action: '确认收款核销单',
    target: 'SKHX-202612-0091 · ¥420,000',
    time: '2026-12-21 17:32:10',
    ip: '113.87.162.52',
    detail: '银行流水核销完成，关联合同 XSHT-202610-0142 未收款余额已清零。',
  },
];
