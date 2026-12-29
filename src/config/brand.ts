/**
 * 品牌与私有化单机部署配置（不含多租户 SaaS）
 * 角色视角覆盖：系统管理员 / 销售总监 / 客户经理（可导出/禁导出同级对照）/ 售前架构师 / 交付总监 / 售后工程师 / 商务财务主管 / 客户经营经理 / 人事经理
 */
import { ACTIVE_PRODUCT_PROFILE, IS_DMP } from '@/config/productLine';
import type { DataScopeMode, PermissionCode, RolePersonaId } from '@/types/oa';

export type PersonaDimensionGroup =
  | '管理与统筹'
  | '销售同级对照'
  | '售前与交付售后'
  | '商务、经营与人事';

export interface DemoPersona {
  id: RolePersonaId;
  username: string;
  name: string;
  department: string;
  role: string;
  avatarText: string;
  phone: string;
  email: string;
  isAdmin: boolean;
  dataScope: DataScopeMode;
  dimensionGroup: PersonaDimensionGroup;
  scopeTag: string;
  managerName?: string;
  permissions: PermissionCode[];
  summary: string;
}

export const PERSONA_DIMENSION_ORDER: PersonaDimensionGroup[] = [
  '管理与统筹',
  '销售同级对照',
  '售前与交付售后',
  '商务、经营与人事',
];

export const BRAND_CONFIG = {
  productLine: ACTIVE_PRODUCT_PROFILE.id,
  productCode: ACTIVE_PRODUCT_PROFILE.code,
  shortName: ACTIVE_PRODUCT_PROFILE.shortName,
  englishName: ACTIVE_PRODUCT_PROFILE.englishName,
  platformName: ACTIVE_PRODUCT_PROFILE.platformName,
  platformSubtitle: ACTIVE_PRODUCT_PROFILE.platformSubtitle,
  fullTitle: ACTIVE_PRODUCT_PROFILE.fullTitle,
  showcaseTags: ACTIVE_PRODUCT_PROFILE.showcaseTags,
  version: '3.2.0',
  deploymentMode: '单机私有化独立部署',
  copyright: ACTIVE_PRODUCT_PROFILE.copyright,
  defaultWatermarkEnabled: true,
  ssoProviders: [
    { id: 'wecom', label: '企业微信', authMethod: '企业微信 SSO' as const },
    { id: 'dingtalk', label: '钉钉认证', authMethod: '钉钉统一认证' as const },
    { id: 'ldap', label: 'AD / LDAP 域控', authMethod: 'LDAP 域控' as const },
  ],
  demoPersonas: [
    {
      id: 'admin',
      username: 'admin',
      name: '向望俊',
      department: '总经办 / 战略运营中心',
      role: '系统管理员',
      avatarText: '向',
      phone: '13800138000',
      email: 'xiangwj@enterprise-oa.cn',
      isAdmin: true,
      dataScope: 'ALL',
      dimensionGroup: '管理与统筹',
      scopeTag: '全局 + 后台',
      permissions: (
        [
          'admin:access',
          'data:export',
          'data:download',
          'data:batchDelete',
          'field:unmaskPhone',
          'field:unmaskAmount',
          'workflow:batchApprove',
          'screen:view',
          ...(IS_DMP ? (['channel:manage'] as const) : []),
          'kpi:manage',
          'edition:manage',
        ] as PermissionCode[]
      ),
      summary: '全部业务模块、管理后台与数据明文权限',
    },
    {
      id: 'director',
      username: 'chenzy',
      name: '陈志远',
      department: '销售一部（政企与制造）',
      role: '销售总监（主管）',
      avatarText: '陈',
      phone: '13922886610',
      email: 'chenzy@enterprise-oa.cn',
      isAdmin: false,
      dataScope: 'DEPT_AND_SUB',
      dimensionGroup: '管理与统筹',
      scopeTag: '部门穿透',
      permissions: (
        [
          'data:export',
          'data:download',
          'field:unmaskPhone',
          'field:unmaskAmount',
          'workflow:batchApprove',
          'screen:view',
          ...(IS_DMP ? (['channel:manage'] as const) : []),
          'kpi:manage',
        ] as PermissionCode[]
      ),
      summary: '查看本人及下属团队客户、商机与审批批复',
    },
    {
      id: 'sales',
      username: 'wanghy',
      name: '王海洋',
      department: '销售一部（政企与制造）',
      role: '客户经理（可导出）',
      avatarText: '王',
      phone: '13711229908',
      email: 'wanghy@enterprise-oa.cn',
      isAdmin: false,
      dataScope: 'SELF_ONLY',
      dimensionGroup: '销售同级对照',
      scopeTag: '仅本人 · 可导出',
      managerName: '陈志远',
      permissions: ['data:export', 'data:download', 'screen:view'],
      summary: '仅看本人客户与商机，允许导出与下载',
    },
    {
      id: 'sales_peer',
      username: 'fangm',
      name: '方明',
      department: '销售一部（政企与制造）',
      role: '客户经理（禁导出）',
      avatarText: '方',
      phone: '13799004412',
      email: 'fangm@enterprise-oa.cn',
      isAdmin: false,
      dataScope: 'SELF_ONLY',
      dimensionGroup: '销售同级对照',
      scopeTag: '同级隔离 · 禁导出',
      managerName: '陈志远',
      permissions: ['data:export', 'data:download', 'screen:view'],
      summary: '与王海洋同级互不可见，且禁止导出与下载',
    },
    {
      id: 'presales',
      username: 'lijh',
      name: '李嘉豪',
      department: '技术售前与解决方案部',
      role: '售前架构师',
      avatarText: '李',
      phone: '13760218834',
      email: 'lijh@enterprise-oa.cn',
      isAdmin: false,
      dataScope: 'BUSINESS_RELATED',
      dimensionGroup: '售前与交付售后',
      scopeTag: '项目协同',
      managerName: '向望俊',
      permissions: ['data:download', 'screen:view'],
      summary: '仅见本人参与售前支持的客户、商机与方案',
    },
    {
      id: 'delivery',
      username: 'zhaojianguo',
      name: '赵建国',
      department: '交付工程与售后服务中心',
      role: '交付总监（主管）',
      avatarText: '赵',
      phone: '13923419901',
      email: 'zhaojianguo@enterprise-oa.cn',
      isAdmin: false,
      dataScope: 'DEPT_AND_SUB',
      dimensionGroup: '售前与交付售后',
      scopeTag: '交付部门',
      managerName: '向望俊',
      permissions: ['data:export', 'data:download', 'field:unmaskPhone', 'workflow:batchApprove', 'screen:view'],
      summary: '统筹交付团队实施进度、验收与售后工单',
    },
    {
      id: 'aftersales',
      username: 'hezhiwei',
      name: '何志伟',
      department: '交付工程与售后服务中心',
      role: '售后工程师',
      avatarText: '何',
      phone: '13714528890',
      email: 'hezhiwei@enterprise-oa.cn',
      isAdmin: false,
      dataScope: 'BUSINESS_RELATED',
      dimensionGroup: '售前与交付售后',
      scopeTag: '工单协同',
      managerName: '赵建国',
      permissions: ['data:download'],
      summary: '仅见本人负责的 400 与 MSP 工单及关联资产',
    },
    {
      id: 'finance',
      username: 'sunxm',
      name: '孙晓梅',
      department: '商务与财务中心',
      role: '商务财务主管',
      avatarText: '孙',
      phone: '13688005521',
      email: 'sunxm@enterprise-oa.cn',
      isAdmin: false,
      dataScope: 'ALL',
      dimensionGroup: '商务、经营与人事',
      scopeTag: '财务明文',
      permissions: ['data:export', 'data:download', 'field:unmaskAmount', 'workflow:batchApprove', 'screen:view'],
      summary: '合同回款、金额与薪酬全明文及财务核销',
    },
    {
      id: 'operation',
      username: 'wusiqi',
      name: '吴思琪',
      department: '总经办 / 战略运营中心',
      role: '客户经营经理',
      avatarText: '吴',
      phone: '13825209911',
      email: 'wusiqi@enterprise-oa.cn',
      isAdmin: false,
      dataScope: 'BUSINESS_RELATED',
      dimensionGroup: '商务、经营与人事',
      scopeTag: '存量续费',
      managerName: '向望俊',
      permissions: ['data:export', 'data:download', 'field:unmaskPhone', 'screen:view'],
      summary: '负责存量客户维保续费与原厂经营台账',
    },
    {
      id: 'hr',
      username: 'zhouyating',
      name: '周雅婷',
      department: '人事与综合管理部',
      role: '人事经理',
      avatarText: '周',
      phone: '13826109920',
      email: 'zhouyating@enterprise-oa.cn',
      isAdmin: false,
      dataScope: 'ALL',
      dimensionGroup: '商务、经营与人事',
      scopeTag: '人事薪酬',
      managerName: '向望俊',
      permissions: ['data:export', 'data:download', 'field:unmaskPhone', 'field:unmaskAmount', 'workflow:batchApprove'],
      summary: '员工档案、招聘、假勤、绩效与薪酬管理',
    },
  ] as DemoPersona[],
} as const;
