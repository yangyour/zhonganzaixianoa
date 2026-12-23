/**
 * 品牌与私有化单机部署配置（不含多租户 SaaS）
 */
import type { PermissionCode, RolePersonaId } from '@/types/oa';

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
  permissions: PermissionCode[];
  summary: string;
}

export const BRAND_CONFIG = {
  shortName: '智企协同',
  englishName: 'WORKSPACE',
  platformName: '企业协同与经营管理平台（私有化单机版）',
  fullTitle: '智企协同',
  version: '3.0.0',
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
      permissions: [
        'admin:access',
        'data:export',
        'data:batchDelete',
        'field:unmaskPhone',
        'field:unmaskAmount',
        'workflow:batchApprove',
        'screen:view',
        'channel:manage',
      ],
      summary: '全部菜单、管理后台、经营大屏、批量审批与敏感明文权限',
    },
    {
      id: 'director',
      username: 'chenzy',
      name: '陈志远',
      department: '大客户销售部',
      role: '销售总监',
      avatarText: '陈',
      phone: '13922886610',
      email: 'chenzy@enterprise-oa.cn',
      isAdmin: false,
      permissions: [
        'data:export',
        'field:unmaskPhone',
        'field:unmaskAmount',
        'workflow:batchApprove',
        'screen:view',
        'channel:manage',
      ],
      summary: '业务全模块、批量审批、经营大屏与渠道管理（禁止进入管理后台）',
    },
    {
      id: 'sales',
      username: 'wanghy',
      name: '王海洋',
      department: '销售一部',
      role: '高级客户经理',
      avatarText: '王',
      phone: '13711229908',
      email: 'wanghy@enterprise-oa.cn',
      isAdmin: false,
      permissions: ['screen:view'],
      summary: '一线销售视角：禁入管理后台、禁批量删除、手机号/底价脱敏',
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
      permissions: ['data:export', 'field:unmaskAmount', 'workflow:batchApprove', 'screen:view'],
      summary: '合同回款/金额全明文与报表导出（禁止进入管理后台）',
    },
  ] as DemoPersona[],
} as const;
