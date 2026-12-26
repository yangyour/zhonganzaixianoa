/**
 * 品牌与私有化单机部署配置（不含多租户 SaaS）
 * 角色视角覆盖：系统管理员 / 部门主管(老大) / 一线销售A(王海洋) / 同级销售B(方明-禁下载) / 协同售前(李嘉豪-按业务关联度) / 商务财务
 */
import type { DataScopeMode, PermissionCode, RolePersonaId } from '@/types/oa';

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
  managerName?: string;
  permissions: PermissionCode[];
  summary: string;
}

export const BRAND_CONFIG = {
  shortName: '智企协同',
  englishName: 'WORKSPACE',
  platformName: '企业协同与经营管理平台（私有化单机版）',
  fullTitle: '智企协同',
  version: '3.2.0',
  deploymentMode: '单机私有化独立部署',
  copyright: '© 2026 智企协同',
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
      permissions: [
        'admin:access',
        'data:export',
        'data:download',
        'data:batchDelete',
        'field:unmaskPhone',
        'field:unmaskAmount',
        'workflow:batchApprove',
        'screen:view',
        'channel:manage',
        'kpi:manage',
        'edition:manage',
      ],
      summary: '全模块、套餐开关、四层权限治理、批量审批与明文全权',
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
      permissions: [
        'data:export',
        'data:download',
        'field:unmaskPhone',
        'field:unmaskAmount',
        'workflow:batchApprove',
        'screen:view',
        'channel:manage',
        'kpi:manage',
      ],
      summary: '上级穿透视野：可看本人及下属（王海洋、方明、刘思远）全部数据与日报批复',
    },
    {
      id: 'sales',
      username: 'wanghy',
      name: '王海洋',
      department: '销售一部（政企与制造）',
      role: '客户经理（可下载）',
      avatarText: '王',
      phone: '13711229908',
      email: 'wanghy@enterprise-oa.cn',
      isAdmin: false,
      dataScope: 'SELF_ONLY',
      managerName: '陈志远',
      permissions: ['data:export', 'data:download', 'screen:view'],
      summary: '同级隔离视角：仅看本人数据（看不到主管与方明），拥有导出/下载权限',
    },
    {
      id: 'sales_peer',
      username: 'fangm',
      name: '方明',
      department: '销售一部（政企与制造）',
      role: '客户经理（禁下载）',
      avatarText: '方',
      phone: '13799004412',
      email: 'fangm@enterprise-oa.cn',
      isAdmin: false,
      dataScope: 'SELF_ONLY',
      managerName: '陈志远',
      permissions: ['data:export', 'data:download', 'screen:view'],
      summary: '同级差异化授权演示：与王海洋同级互不可见，且个人级 Override 禁止下载/导出',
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
      managerName: '向望俊',
      permissions: ['data:download', 'screen:view'],
      summary: '业务关联度隔离：仅可见自己担任售前或协同参与的客户/项目，无关数据 0 可见',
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
      permissions: ['data:export', 'data:download', 'field:unmaskAmount', 'workflow:batchApprove', 'screen:view'],
      summary: '合同回款/毛利金额全明文、财务核销与报表导出',
    },
  ] as DemoPersona[],
} as const;
