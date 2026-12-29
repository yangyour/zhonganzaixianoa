/**
 * 编译期双产品线定义（彻底拆包，界面无交叉切换入口）：
 * - DMP（智企 DMP · 渠道分销管理平台）：有渠道总代版，完整保留渠道档案/360°/借测/服务营销/总代大屏/双组织兼岗
 * - ECP（智企 ECP · 企业协同管理平台）：无渠道小体量直客版，彻底剥离渠道/借测/总代/双组织能力
 */

export type ProductLineId = 'dmp' | 'ecp';

export interface ProductBrandProfile {
  id: ProductLineId;
  code: 'DMP' | 'ECP';
  shortName: string;
  englishName: string;
  platformName: string;
  platformSubtitle: string;
  fullTitle: string;
  copyright: string;
  themeColor: string;
  showcaseTags: readonly string[];
  supportsChannels: boolean;
  supportsLoan: boolean;
  supportsDualOrg: boolean;
  licenseEditionLabel: string;
}

const RAW_PRODUCT_LINE = String(import.meta.env.VITE_PRODUCT_LINE || 'dmp')
  .trim()
  .toLowerCase();

export const PRODUCT_LINE: ProductLineId = RAW_PRODUCT_LINE === 'ecp' ? 'ecp' : 'dmp';
export const IS_DMP = PRODUCT_LINE === 'dmp';
export const IS_ECP = PRODUCT_LINE === 'ecp';

export const PRODUCT_BRAND_PROFILES: Record<ProductLineId, ProductBrandProfile> = {
  dmp: {
    id: 'dmp',
    code: 'DMP',
    shortName: '智企 DMP',
    englishName: 'DMP · CHANNEL',
    platformName: '渠道分销管理平台（私有化单机版）',
    platformSubtitle: '渠道分销管理平台',
    fullTitle: '智企 DMP',
    copyright: '© 2026 智企 DMP',
    themeColor: '#1E40AF',
    showcaseTags: ['渠道分销', '项目借测', '合同财务', '服务营销'],
    supportsChannels: true,
    supportsLoan: true,
    supportsDualOrg: true,
    licenseEditionLabel: 'DMP 总代旗舰版',
  },
  ecp: {
    id: 'ecp',
    code: 'ECP',
    shortName: '智企 ECP',
    englishName: 'ECP · WORKSPACE',
    platformName: '企业协同管理平台（私有化单机版）',
    platformSubtitle: '企业协同管理平台',
    fullTitle: '智企 ECP',
    copyright: '© 2026 智企 ECP',
    themeColor: '#0E7490',
    showcaseTags: ['协同办公', '客户商机', '合同财务', '项目交付'],
    supportsChannels: false,
    supportsLoan: false,
    supportsDualOrg: false,
    licenseEditionLabel: 'ECP 旗舰版',
  },
};

export const ACTIVE_PRODUCT_PROFILE: ProductBrandProfile =
  PRODUCT_BRAND_PROFILES[PRODUCT_LINE];

/**
 * ECP 无渠道直客版编译期强制锁闭的模块键集合（即使远端套餐返回 true 亦强制关闭）
 */
export const PRODUCT_LINE_LOCKED_OFF_FEATURES = (
  IS_ECP ? ['basics.channel', 'commerce.loan'] : []
) as readonly string[];

export function isFeatureAllowedByProductLine(key: string): boolean {
  if (!IS_ECP) return true;
  return key !== 'basics.channel' && key !== 'commerce.loan';
}

/**
 * 支持独立根路径部署（/）与子路径并行验证部署（如 /ecp/）的路由前缀规范化
 */
export const ROUTER_BASENAME = (() => {
  const raw = String(import.meta.env.BASE_URL || '/').trim();
  if (!raw || raw === '/' || raw === './') return '';
  return `/${raw.replace(/^\/+|\/+$/g, '')}`;
})();

export function stripRouterBase(pathname: string): string {
  const clean = pathname || '/';
  if (!ROUTER_BASENAME) return clean;
  if (clean === ROUTER_BASENAME) return '/';
  if (clean.startsWith(`${ROUTER_BASENAME}/`)) {
    return clean.slice(ROUTER_BASENAME.length) || '/';
  }
  return clean;
}

export function withRouterBase(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return ROUTER_BASENAME ? `${ROUTER_BASENAME}${normalized}` : normalized;
}
