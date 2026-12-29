import { BRAND_CONFIG } from '@/config/brand';
import { IS_ECP } from '@/config/productLine';
import {
  INITIAL_ADMINS,
  INITIAL_AUDIT_LOGS,
  INITIAL_LOGIN_LOGS,
  INITIAL_OAUTH_CLIENTS,
} from '@/mock/adminData';
import { API_MODE, downloadBlob, request } from '@/services/http';
import { exportSafeCsv } from '@/utils/exportCsv';
import { getNowDateTimeStr, getTodayStr } from '@/utils/date';

/* ============================================================================
 * 类型定义 · 原生系统管理后台（字典 / 设置 / 管理员 / 开放接口 / 审计 / 运行时）
 * ========================================================================== */

export type DictDomainKey = 'all' | 'customer' | 'sales' | 'delivery' | 'finance' | 'synergy';

export interface DictDomainMeta {
  key: DictDomainKey;
  label: string;
  categories: string[];
}

export const DICT_DOMAINS: DictDomainMeta[] = [
  { key: 'all', label: '全部', categories: [] },
  {
    key: 'customer',
    label: '客户渠道',
    categories: ['客户档案', '渠道档案', '联系人', '客户经营列表', '渠道申请'],
  },
  {
    key: 'sales',
    label: '销售项目',
    categories: ['项目列表', '项目线索', '销售合同', '原厂目标', '销售借测', '销售退换', '产品档案', '测试列表'],
  },
  {
    key: 'delivery',
    label: '交付续费',
    categories: ['交付列表', '问题工单', '工单任务', '巡检工单', '续费列表'],
  },
  {
    key: 'finance',
    label: '商务财务',
    categories: ['付款申请', '付款核销单', '收款核销单', '费用报销', '开票管理', '支票管理', '收付款流水单', '入库单'],
  },
  {
    key: 'synergy',
    label: '协同办公',
    categories: ['工作报告', '业务跟进', '业务培训'],
  },
];

export function getDictDomain(category: string): DictDomainKey {
  for (const domain of DICT_DOMAINS) {
    if (domain.key !== 'all' && domain.categories.includes(category)) {
      return domain.key;
    }
  }
  return 'synergy';
}

export interface DictEntryItem {
  id: string;
  code: string;
  label: string;
  sort: number;
  enabled: boolean;
}

export interface SystemDictionary {
  id: string;
  code: string;
  name: string;
  type: '简单键值' | '树形字典';
  category: string;
  status: '有效' | '停用';
  ruleProtected: boolean;
  creator: string;
  createdAt: string;
  updatedAt: string;
  entries: DictEntryItem[];
}

export interface CreateDictionaryPayload {
  code: string;
  name: string;
  category: string;
  type?: '简单键值' | '树形字典';
  entries?: { code: string; label: string; sort?: number; enabled?: boolean }[];
}

export interface UpsertDictItemPayload {
  code: string;
  label: string;
  sort?: number;
  enabled?: boolean;
}

export interface SystemSettingsState {
  orgSync: {
    mode: string;
    corpName: string;
    corpId: string;
    appSecretMasked: string;
    callbackUrl: string;
    syncEnabled: boolean;
    lastSyncAt: string;
  };
  security: {
    watermarkEnabled: boolean;
    sessionTimeoutMinutes: number;
    passwordMinLength: number;
    loginLockThreshold: number;
  };
  storage: {
    protocol: 'MinIO / S3' | '阿里云 OSS' | 'SFTP';
    endpoint: string;
    bucket: string;
    accessKeyMasked: string;
    secretKeyMasked: string;
    useSSL: boolean;
    maxFileSizeMb: number;
  };
  preview: {
    enabled: boolean;
    serviceUrl: string;
    watermarkOnPreview: boolean;
  };
  mail: {
    smtpHost: string;
    smtpPort: number;
    useSsl: boolean;
    sender: string;
    authSecretMasked: string;
  };
  notify: {
    dingtalk: boolean;
    wecom: boolean;
    email: boolean;
    sms: boolean;
    smsUrge: boolean;
  };
}

export interface UpdateSystemSettingsPayload {
  orgSync?: Partial<SystemSettingsState['orgSync']> & { appSecretPlain?: string };
  security?: Partial<SystemSettingsState['security']>;
  storage?: Partial<SystemSettingsState['storage']> & {
    accessKeyPlain?: string;
    secretKeyPlain?: string;
  };
  preview?: Partial<SystemSettingsState['preview']>;
  mail?: Partial<SystemSettingsState['mail']> & { authSecretPlain?: string };
  notify?: Partial<SystemSettingsState['notify']>;
}

export const ADMIN_MODULE_OPTIONS = [
  '销售管理',
  '商务管理',
  '交付管理',
  '续费经营',
  '基础档案',
  '目标管理',
  '经营分析',
  '协同办公',
  'KPI管理',
  '人事薪酬',
] as const;

export interface AdminAccountItem {
  id: string;
  username: string;
  name: string;
  org: string;
  isSystem: boolean;
  modules: string[];
  orgScope: string;
  grantedAt: string;
}

export interface CreateAdminPayload {
  username: string;
  name: string;
  org: string;
  isSystem: boolean;
  modules: string[];
  orgScope: string;
}

export interface OAuthClientItem {
  id: string;
  clientId: string;
  name: string;
  clientSecretMasked: string;
  grantTypes: string[];
  redirectUri: string;
  scopes: string[];
  accessTokenValidity: number;
  refreshTokenValidity: number;
  status: '启用' | '停用';
  lastUsedAt: string;
  updatedAt: string;
  remark: string;
}

export interface CreateOAuthClientPayload {
  clientId: string;
  name: string;
  grantTypes: string[];
  redirectUri: string;
  scopes: string[];
  accessTokenValidity: number;
  remark?: string;
}

export interface OAuthClientSecretResult {
  client: OAuthClientItem;
  oneTimeSecret: string;
}

export interface LoginLogRecord {
  id: string;
  name: string;
  username: string;
  source: 'PC门户' | '移动端' | '管理后台';
  status: '成功' | '失败';
  time: string;
  browser: string;
  ip: string;
  location: string;
}

export interface AuditLogRecord {
  id: string;
  seqNo: number;
  operator: string;
  username: string;
  module: string;
  moduleCode?: string;
  action: string;
  target: string;
  time: string;
  ip: string;
  detail: string;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  prevHash: string;
  currHash: string;
  hashVerified: boolean;
}

export interface AuditChainSummary {
  total: number;
  verifiedCount: number;
  brokenCount: number;
  allValid: boolean;
  headHash: string;
  checkedAt: string;
}

export interface AuditLogsQuery {
  page?: number;
  pageSize?: number;
  startDate?: string;
  endDate?: string;
  module?: string;
  operator?: string;
  keyword?: string;
}

export interface LoginLogsQuery {
  startDate?: string;
  endDate?: string;
  source?: string;
  keyword?: string;
}

export interface HealthCheckResponse {
  status: string;
  service: string;
  postgres: boolean;
  redis: boolean;
  minio: boolean;
  rabbitmq: boolean;
  embedding?: boolean;
  time: string;
}

export interface RuntimeComponentStatus {
  key: 'postgres' | 'redis' | 'minio' | 'rabbitmq' | 'embedding';
  name: string;
  container?: string;
  endpoint?: string;
  isolation?: string;
  engine?: string;
  status: 'online' | 'degraded' | 'offline';
  latencyMs?: number;
}

export interface SystemRuntimeSnapshot {
  version?: string;
  environment?: string;
  serviceName: string;
  apiListen: string;
  webGateway: string;
  hostOs?: string;
  hostSpec?: string;
  uptime: string;
  licensedSeats?: number;
  activeDepts: number;
  dictionaryCount: number;
  checkedAt: string;
  components: RuntimeComponentStatus[];
}

export type ExternalServiceType = '地图定位' | '工商查验' | '全文检索' | '电子签章' | '财税同步' | 'ERP 订单' | '企业微信' | '截图识别' | 'MSP 派单';

export interface ExternalIntegrationItem {
  id: string;
  code: string;
  name: string;
  provider: string;
  serviceType: ExternalServiceType;
  authType: 'API Key' | 'OAuth2' | 'HMAC-SHA256' | '内网令牌';
  endpoint: string;
  apiKeyMasked: string;
  apiSecretMasked: string;
  enabled: boolean;
  latencyMs: number;
  lastTestedAt: string;
  remark: string;
}

export interface SaveExternalIntegrationPayload {
  id?: string;
  code: string;
  name: string;
  provider: string;
  serviceType: ExternalServiceType;
  authType: ExternalIntegrationItem['authType'];
  endpoint: string;
  apiKeyPlain?: string;
  apiSecretPlain?: string;
  enabled: boolean;
  remark?: string;
}

/* ============================================================================
 * 密码学辅助：标准 SHA-256 同步摘要（兼容非 HTTPS 内网环境）与密钥掩码工具
 * ========================================================================== */

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (v: number, n: number) => (v >>> n) | (v << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

export function maskSecret(raw: string, prefixLen = 6, suffixLen = 4): string {
  const clean = raw.trim();
  if (!clean) return '••••••••••••••••';
  if (clean.length <= prefixLen + suffixLen) {
    return `${clean.slice(0, 2)}••••••••${clean.slice(-2)}`;
  }
  return `${clean.slice(0, prefixLen)}••••••${clean.slice(-suffixLen)}`;
}

function generateRandomSecret(prefix = 'za_sec_'): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  let token = '';
  const buf = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < buf.length; i += 1) {
      buf[i] = Math.floor(Math.random() * 256);
    }
  }
  for (let i = 0; i < buf.length; i += 1) {
    token += alphabet[buf[i] % alphabet.length];
  }
  return `${prefix}${token}`;
}

function computeAuditBlockHash(
  entry: Pick<
    AuditLogRecord,
    'seqNo' | 'time' | 'username' | 'module' | 'action' | 'target' | 'beforeData' | 'afterData' | 'prevHash'
  >
): string {
  const payload = [
    entry.seqNo,
    entry.time,
    entry.username,
    entry.module,
    entry.action,
    entry.target,
    JSON.stringify(entry.beforeData ?? null),
    JSON.stringify(entry.afterData ?? null),
    entry.prevHash,
  ].join('|');
  return sha256Hex(payload);
}

/* ============================================================================
 * 全量 103 组标准业务数据字典种子（对齐 docs/legacy-raw-data/03_data_dictionaries_all_103.json）
 * ========================================================================== */

type CompactDictRow = [
  code: string,
  name: string,
  category: string,
  ruleProtected: 0 | 1,
  entries: [string, string][]
];

const RAW_DICT_103_SEED: CompactDictRow[] = [
  ['targetType', '目标类型', '原厂目标', 0, [['targetType_1', '年'], ['targetType_2', '季'], ['targetType_3', '月'], ['targetType_5', '周']]],
  ['region', '目标区域', '原厂目标', 0, [['region_1', '深圳'], ['region_2', '珠海'], ['region_3', '惠州'], ['region_5', '河源']]],
  ['reason', '经营输单原因', '客户经营列表', 0, [['reason_1', '需求不匹配'], ['reason_2', '价格因素'], ['reason_3', '客户无预算'], ['reason_4', '竞争对手中标'], ['reason_5', '项目暂缓或取消']]],
  ['operationState', '客户经营状态', '客户经营列表', 0, [['operationState_1', '未进行'], ['operationState_2', '运行中'], ['operationState_3', '成交'], ['operationState_5', '失效'], ['operationState_6', '失败']]],
  ['operationSource', '机会来源', '客户经营列表', 0, [['operationSource_1', '渠道经营'], ['operationSource_2', '客户经营'], ['operationSource_3', '产品经营'], ['operationSource_5', '案例复制']]],
  ['operationStage', '经营阶段', '客户经营列表', 1, [['operationStage_1', '机会分析及输出'], ['operationStage_2', '机会验证'], ['operationStage_3', '机会跟进'], ['operationStage_5', '机会成交'], ['operationStage_6', '丢单/取消']]],
  ['renewProjectStage', '续费项目状态', '续费列表', 0, [['renewProjectStage_1', '跟单中'], ['renewProjectStage_2', '挂起'], ['renewProjectStage_3', '赢单'], ['renewProjectStage_5', '丢单']]],
  ['renewalResult', '续费结果', '续费列表', 1, [['renewalResult_1', '部分续费'], ['renewalResult_2', '全部续费']]],
  ['renewLose', '续费输单原因', '续费列表', 0, [['code99208022894860', '已升级新设备'], ['code86725752897222', '已更换友商设备'], ['code9572212902666', '价格没谈拢'], ['code40172792908162', '无续费预算'], ['code15079662912847', '选择无服务使用'], ['code56589612918356', '促达不了客户'], ['code63886092922392', '其他']]],
  ['projectNode', '项目节点', '续费列表', 1, [['projectNode_1', '清单同步'], ['projectNode_2', '项目沟通'], ['projectNode_3', '报价推送'], ['projectNode_5', '确认价格'], ['projectNode_6', '合同签约'], ['projectNode_7', '采购下单']]],
  ['renewProjectState', '续费项目阶段', '续费列表', 1, [['renewProjectState_1', '项目覆盖'], ['renewProjectState_2', '项目报价'], ['renewProjectState_3', '合同签约']]],
  ['renewIsValid', '续费赢单状态', '续费列表', 1, [['renewIsValid_1', '必签'], ['renewIsValid_2', '可控'], ['renewIsValid_3', '参与'], ['renewIsValid_5', '提醒']]],
  ['inspectionStage', '巡检状态', '巡检工单', 1, [['inspectionStage_1', '启动'], ['inspectionStage_2', '执行'], ['inspectionStage_3', '复核'], ['inspectionStage_5', '评价'], ['inspectionStage_6', '完成'], ['inspectionStage_7', '作废']]],
  ['inspectionType', '巡检类型', '巡检工单', 0, [['inspectionType_1', '设备巡检'], ['inspectionType_2', '客户关怀']]],
  ['problemStage', '问题状态', '问题工单', 1, [['problemStage_1', '启动'], ['problemStage_2', '执行'], ['problemStage_3', '复核'], ['problemStage_5', '评价'], ['problemStage_6', '完成'], ['problemStage_7', '作废']]],
  ['manageType', '问题处理方式', '问题工单', 0, [['manageType_1', '远程'], ['manageType_2', '上门']]],
  ['exigency', '紧急程度', '问题工单', 0, [['exigency_1', '紧急'], ['exigency_2', '非紧急']]],
  ['caseType', '问题类型', '问题工单', 0, [['caseType_1', '配置问题'], ['caseType_2', '终端环境问题'], ['caseType_3', '第三方问题'], ['caseType_5', '性能不足'], ['caseType_6', '已知BUG'], ['caseType_7', '未知BUG'], ['caseType_8', '硬件故障'], ['caseType_9', '技术交流']]],
  ['task_Type', '问题类别', '问题工单', 0, [['taskType_1', '交流咨询'], ['taskType_2', '客户培训'], ['taskType_3', '软件升级'], ['taskType_5', '授权更新'], ['taskType_6', '故障处理'], ['taskType_7', '保障值守']]],
  ['role', '干系人角色', '交付列表', 1, [['role_1', '内部'], ['role_2', '渠道'], ['role_3', '客户'], ['role_5', '原厂']]],
  ['testResult', '测试结果', '测试列表', 0, [['testResult_1', '测试成功'], ['testResult_2', '测试失败'], ['testResult_3', '测试中']]],
  ['project_Stage', '交付项目状态', '交付列表', 1, [['project_Stage_1', '启动'], ['project_Stage_2', '执行'], ['project_Stage_3', '收尾'], ['project_Stage_5', '复核'], ['project_Stage_6', '评价'], ['project_Stage_7', '完成'], ['project_Stage_8', '作废']]],
  ['handleType', '处理方式', '交付列表', 0, [['handleType_1', '升级原厂'], ['handleType_2', '内部协助'], ['handleType_3', '自闭环']]],
  ['projectStage', '执行状态', '交付列表', 0, [['stage_1', '未完成'], ['stage_2', '已完成']]],
  ['conferenceWay', '会议方式', '交付列表', 0, [['conferenceWay_1', '电话'], ['conferenceWay_2', '视频'], ['conferenceWay_3', '现场']]],
  ['chequeType', '支票类型', '支票管理', 0, [['chequeType_1', '账期'], ['chequeType_2', '预付款']]],
  ['invoice_Type', '开票类型', '开票管理', 0, [['invoice_Type_1', '销售开票'], ['invoice_Type_2', '采购开票']]],
  ['topBankAccount', '厂家开户账号', '付款申请', 0, [['topBankAccount_1', '755901852710611'], ['topBankAccount_2', '811980479210001'], ['topBankAccount_3', '810000194191000001'], ['topBankAccount_5', '755919230510505'], ['topBankAccount_6', '120902586910804']]],
  ['topBank', '厂家开户银行', '付款申请', 0, [['topBank_1', '招商银行股份有限公司深圳总行大厦营业部'], ['topBank_2', '招商银行深圳高新园支行'], ['topBank_3', '招商银行股份有限公司深圳高新园科创支行'], ['topBank_5', '长沙银行股份有限公司高新支行'], ['topBank_6', '招商银行广州天府路支行']]],
  ['applyWay', '付款申请类型', '付款申请', 0, [['applyType_1', '借测付款'], ['applyType_2', '采购付款'], ['applyType_3', '销售退换'], ['applyType_5', '借测退还'], ['applyType_6', '预付款'], ['applyType_7', '个人担保金'], ['applyType_8', '其它']]],
  ['paymentWay', '付款方法', '付款核销单', 0, [['paymentType_1', '转账'], ['paymentType_2', '现金'], ['paymentType_3', '支票'], ['paymentType_5', '核销'], ['paymentType_6', '其它']]],
  ['payWay', '付款方式', '付款核销单', 0, [['payWay_1', '扣预付款'], ['payWay_2', '打现款']]],
  ['payType', '付款类型', '付款核销单', 0, [['payType_1', '借测付款'], ['payType_2', '采购付款'], ['payType_3', '销售退换'], ['payType_5', '借测退还'], ['payType_6', '其他']]],
  ['payCondition', '收付款方式', '收款核销单', 0, [['payCondition_1', '转账'], ['payCondition_2', '现金'], ['payCondition_3', '支票'], ['payCondition_5', '预付款'], ['payCondition_6', '其他']]],
  ['proceedsType', '收款核销类型', '收款核销单', 1, [['proceedsType_1', '销售合同核销'], ['proceedsType_2', '销售借测核销'], ['proceedsType_3', '采购合同核销'], ['proceedsType_5', '销售合同退还'], ['proceedsType_6', '销售借测退还'], ['proceedsType_7', '其他']]],
  ['check', '核销类型', '收付款流水单', 1, [['check_1', '收款核销'], ['check_2', '付款核销']]],
  ['inputType', '入库类型', '入库单', 1, [['inputType_1', '采购合同入库'], ['inputType_2', '销售合同退还入库'], ['inputType_3', '采购借测入库'], ['inputType_5', '销售借测退还入库']]],
  ['paymentType', '结算方式', '销售退换', 0, [['paymentType_1', '转账'], ['paymentType_2', '现金'], ['paymentType_3', '核销']]],
  ['returnType', '退还类型', '销售退换', 0, [['returnType_1', '销售退换'], ['returnType_2', '借测退还']]],
  ['bankAccount', '银行账户', '费用报销', 0, [['bankAccount_1', '中国工商'], ['bankAccount_2', '中国建设'], ['bankAccount_3', '中国农业'], ['bankAccount_5', '中国邮政'], ['bankAccount_6', '兴业银行'], ['bankAccount_7', '浦发银行']]],
  ['testLoanState', '借测进展', '销售借测', 1, [['testState_1', '待执行'], ['testState_2', '设备准备'], ['testState_3', '收款核销'], ['testState_5', '到货确认'], ['testState_6', '项目测试'], ['testState_7', '设备退库'], ['testState_8', '完成'], ['testState_9', '作废']]],
  ['testPerson', '测试方', '销售借测', 0, [['testPerson_1', '内部'], ['testPerson_2', '外部']]],
  ['loanType', '借测类型', '销售借测', 0, [['loanType_1', '渠道付款'], ['loanType_2', '公司垫款'], ['loanType_3', '个人单保']]],
  ['flowState', '流程状态', '销售合同', 1, [['flowState_1', '未启动'], ['flowState_2', '进行中'], ['flowState_3', '已完成'], ['flowState_5', '已作废']]],
  ['flowStage', '流程进展', '销售合同', 1, [['flowStage_1', '待启动'], ['flowStage_2', '待处理'], ['flowStage_3', '待盖章'], ['flowStage_5', '待核销'], ['flowStage_6', '待签订'], ['flowStage_7', '待采购'], ['flowStage_8', '待出库'], ['flowStage_9', '待交付'], ['flowStage_10', '已完成'], ['flowStage_11', '已作废']]],
  ['serviceDuration', '服务周期', '销售合同', 1, [['serviceDuration_1', '0年'], ['serviceDuration_2', '1年'], ['serviceDuration_3', '2年'], ['serviceDuration_5', '3年'], ['serviceDuration_6', '5年'], ['serviceDuration_7', '其他']]],
  ['originalType', '原件类型', '销售合同', 0, [['originalType_1', '纸质'], ['originalType_2', '扫描']]],
  ['serviceType', '服务类型', '销售合同', 1, [['serviceType_1', '原厂服务'], ['serviceType_2', '我司服务'], ['serviceType_3', '渠道服务'], ['serviceType_5', '第三方服务'], ['serviceType_6', '无服务']]],
  ['contractType', '合同类型', '销售合同', 0, [['contractType_1', '销售合同'], ['contractType_2', '服务合同']]],
  ['orderType', '销售类型', '销售合同', 0, [['orderType_1', '分销'], ['orderType_2', '直签']]],
  ['projectLose', '输单原因', '项目列表', 0, [['projectLose_1', '需求不匹配'], ['projectLose_2', '测试未通过'], ['projectLose_3', '价格丢单'], ['projectLose_5', '关系不足'], ['projectLose_6', '客户无预算'], ['projectLose_7', '渠道搞不定'], ['projectLose_8', '其他']]],
  ['testState', '测试状态', '项目列表', 0, [['testState_1', '待测试'], ['testState_2', '测试中'], ['testState_3', '测试成功'], ['testState_5', '测试失败']]],
  ['projectState', '项目状态', '项目列表', 1, [['projectState_1', '跟单中'], ['projectState_2', '签约'], ['projectState_3', '丢单']]],
  ['riskType', '风险类型', '项目列表', 0, [['riskType_1', '技术风险'], ['riskType_2', '商务风险'], ['riskType_3', '客情风险'], ['riskType_5', '时间风险'], ['riskType_6', '无风险']]],
  ['projectListSource', '项目来源', '项目列表', 1, [['projectSource_1', '主动拓展'], ['projectSource_2', '经营线索'], ['projectSource_3', '交付线索']]],
  ['isValid', '赢单状态', '项目列表', 1, [['isValid_1', '必签'], ['isValid_2', '可控'], ['isValid_3', '参与']]],
  ['unit', '单位', '产品档案', 0, [['unit_1', '个'], ['unit_2', '台'], ['unit_3', '块'], ['unit_5', '天'], ['unit_6', '套'], ['unit_7', '年'], ['unit_8', '张'], ['unit_9', '元'], ['unit_10', '条'], ['unit_11', '盒'], ['unit_12', '箱'], ['unit_13', '项'], ['unit_15', '无']]],
  ['projectPropel', '项目驱动力', '项目列表', 0, [['projectPropel_1', '业务需求驱动'], ['projectPropel_2', '内部决策驱动'], ['projectPropel_3', '监管要求驱动'], ['projectPropel_5', '政策引导驱动']]],
  ['projectWay', '跟进方式', '项目列表', 1, [['projectWay_1', '选型报价'], ['projectWay_2', '配合跟进'], ['projectWay_3', '主导项目']]],
  ['projectType', '项目类型', '项目列表', 0, [['projectType_1', '过单'], ['projectType_2', '自产'], ['projectType_3', '支撑']]],
  ['lose', '放弃原因', '项目线索', 0, [['lose_1', '需求不匹配'], ['lose_2', '测试未通过'], ['lose_3', '价格丢单'], ['lose_5', '关系不足'], ['lose_6', '客户无预算'], ['lose_7', '渠道搞不定'], ['lose_8', '其他']]],
  ['objectSource', '来源对象', '项目线索', 0, [['objectSource_1', '手动新建'], ['objectSource_2', '客户经营'], ['objectSource_3', '产品经营'], ['objectSource_5', '渠道经营'], ['objectSource_6', '服务续费'], ['objectSource_7', '项目测试'], ['objectSource_8', '项目交付'], ['objectSource_9', '400工单'], ['objectSource_10', '客户巡检']]],
  ['clueState', '线索状态', '项目线索', 0, [['clueState_1', '待领取'], ['clueState_2', '已领取'], ['clueState_3', '转项目'], ['clueState_5', '无机会放弃']]],
  ['projectSource', '线索来源', '项目线索', 0, [['projectSource_1', '经营线索'], ['projectSource_2', '交付线索'], ['projectSource_3', '手动新建']]],
  ['applyType', '申请类型', '渠道申请', 0, [['applyType_1', '项目合作'], ['applyType_2', '共同经营']]],
  ['offerType', '报价单类型', '工单任务', 0, [['offerType_1', '个人目标'], ['offerType_2', '客户目标']]],
  ['taskWorkType', '工单类型', '工单任务', 0, [['workType_1', '新渠道拓展'], ['workType_2', '渠道经营'], ['workType_3', '项目跟进'], ['workType_5', '渠道公关'], ['workType_6', '渠道赋能'], ['workType_7', '新客户拓展'], ['workType_8', '客户经营'], ['workType_9', '客户公关'], ['workType_10', '客户赋能'], ['workType_11', '测试交付'], ['workType_12', '问题处理'], ['workType_13', '主动巡检'], ['workType_15', '市场活动'], ['workType_16', '业务培训'], ['workType_17', '知识生产']]],
  ['workMode', '工单方式', '工单任务', 0, [['workMode_1', '协同上门'], ['workMode_2', '远程支持']]],
  ['taskType', '工单对象', '工单任务', 0, [['taskType_1', '渠道伙伴'], ['taskType_2', '最终用户'], ['taskType_3', '市场活动'], ['taskType_5', '培训学习'], ['taskType_6', '知识生产']]],
  ['followType', '跟进对象', '业务跟进', 0, [['followType_1', '渠道跟进'], ['followType_2', '客户跟进'], ['followType_3', '项目跟进'], ['followType_5', '测试跟进'], ['followType_6', '交付跟进'], ['followType_7', '问题跟进'], ['followType_8', '巡检跟进'], ['followType_9', '经营跟进'], ['followType_10', '续费跟进'], ['followType_11', '运维跟进']]],
  ['reimburse', '报销类型', '费用报销', 0, [['reimburse_1', '交通费'], ['reimburse_2', '电话网络费'], ['reimburse_3', '业务招待费'], ['reimburse_5', '福利费'], ['reimburse_6', '邮寄费'], ['reimburse_7', '住宿费'], ['reimburse_8', '办公费'], ['reimburse_9', '差旅费'], ['reimburse_10', '运输费'], ['reimburse_11', '车辆使用费'], ['reimburse_12', '招聘费'], ['reimburse_13', '会务费'], ['reimburse_15', '培训费'], ['reimburse_16', '维修费'], ['reimburse_17', '其他']]],
  ['cultivateType', '培训类型', '业务培训', 0, [['cultivateType_1', '渠道赋能'], ['cultivateType_2', '内部赋能'], ['cultivateType_3', '其他赋能']]],
  ['workType', '工作类型', '工作报告', 0, [['workType_1', '新渠道拓展'], ['workType_2', '渠道经营'], ['workType_5', '渠道赋能'], ['workType_6', '新客户拓展'], ['workType_7', '客户公关'], ['workType_8', '客户赋能'], ['workType_9', '客户经营'], ['workType_10', '项目跟进'], ['workType_11', '测试交付'], ['workType_12', '问题处理'], ['workType_13', '主动巡检'], ['workType_15', '市场活动'], ['workType_16', '业务培训'], ['workType_17', '知识生产']]],
  ['workWay', '工作方式', '工作报告', 0, [['workWay_1', '上门'], ['workWay_2', '远程'], ['workWay_3', '管理']]],
  ['type', '工作对象', '工作报告', 0, [['type_1', '渠道伙伴'], ['type_2', '最终用户'], ['type_3', '市场活动'], ['type_5', '培训学习'], ['type_6', '知识生产']]],
  ['scope', '职权范围', '联系人', 0, [['scope_1', '参与权'], ['scope_2', '建议权'], ['scope_3', '决策权'], ['scope_5', '拍板权']]],
  ['incline', '合作倾向', '联系人', 1, [['incline_1', '内部教练'], ['incline_2', '倾向支持'], ['incline_3', '倾向中立'], ['incline_5', '倾向反对']]],
  ['duties', '职务', '联系人', 0, [['duties_1', '总经理'], ['duties_2', '部门经理'], ['duties_3', '部门骨干'], ['duties_5', '部门职员']]],
  ['dept', '部门', '联系人', 0, [['dept_1', '销售部'], ['dept_2', '技服部'], ['dept_3', '售前部'], ['dept_5', '采购部'], ['dept_6', '行政部'], ['dept_7', '总经办'], ['dept_8', 'IT部'], ['dept_9', '其他']]],
  ['post', '岗位职责', '联系人', 0, [['post_1', '原厂销售'], ['post_2', '原厂售前'], ['post_3', '原厂售后'], ['post_5', '原厂商务'], ['post_6', '总代销售'], ['post_7', '总代售前'], ['post_8', '总代售后'], ['post_9', '总代商务']]],
  ['cInvoiceType', '渠道发票类型', '渠道档案', 0, [['cInvoiceType_1', '增票(6%)'], ['cInvoiceType_2', '增票(13%)'], ['cInvoiceType_3', '普票(13%)'], ['cInvoiceType_5', '普通发票(6%)'], ['cInvoiceType_6', '收据(0%)'], ['cInvoiceType_7', '其他']]],
  ['healthy', '财务健康度', '渠道档案', 1, [['healthy_1', '有预付款'], ['healthy_2', '准时兑付'], ['healthy_3', '偶有逾期'], ['healthy_5', '长期欠款']]],
  ['cActive', '渠道活跃状态', '渠道档案', 1, [['cActive_1', '初始'], ['cActive_2', '激活'], ['cActive_3', '成长'], ['cActive_5', '成熟'], ['cActive_6', '繁荣'], ['cActive_7', '沉默'], ['cActive_8', '流失']]],
  ['cConcern', '合作紧密度', '渠道档案', 1, [['cConcern_1', '无合作'], ['cConcern_2', '多产品合作'], ['cConcern_3', '单产品合作']]],
  ['cGrade', '业绩等级', '渠道档案', 1, [['cGrade_1', '连续两年达标'], ['cGrade_2', '上一年达标'], ['cGrade_3', '当前年达标'], ['cGrade_5', '未达标']]],
  ['trend', '业绩趋势', '渠道档案', 1, [['trend_1', '增长'], ['trend_2', '稳定'], ['trend_3', '下滑']]],
  ['performance', '年营业额', '渠道档案', 0, [['performance_1', '1000万以内'], ['performance_2', '1000万-3000万'], ['performance_3', '3000万-5000万'], ['performance_5', '5000万以上']]],
  ['stage', '合作阶段', '渠道档案', 1, [['stage_1', '合作探索'], ['stage_2', '合作孵化'], ['stage_3', '合作项目'], ['stage_5', '合作运营']]],
  ['channelGrade', '渠道等级', '渠道档案', 0, [['channelGrade_1', '我司-钻石'], ['channelGrade_2', '我司-铂金'], ['channelGrade_3', '我司-金牌'], ['channelGrade_5', '我司-银牌'], ['channelGrade_6', '原厂-钻石'], ['channelGrade_7', '原厂-铂金'], ['channelGrade_8', '原厂-商金'], ['channelGrade_9', '原厂-行金'], ['channelGrade_10', '合作渠道'], ['channelGrade_11', '待签约渠道'], ['channelGrade_12', '非签约渠道'], ['channelGrade_13', '废弃渠道'], ['channelGrade_15', '黑名单']]],
  ['channelSource', '渠道来源', '渠道档案', 0, [['channelSource_1', '主动拓展'], ['channelSource_2', '公司资源'], ['channelSource_3', '老渠道介绍'], ['channelSource_4', '其他']]],
  ['channelType', '渠道类型', '渠道档案', 1, [['channelType_1', '新渠道'], ['channelType_2', '老渠道']]],
  ['invoiceType', '发票类型', '客户档案', 0, [['invoiceType_1', '增票(13%)'], ['invoiceType_2', '增票(6%)'], ['invoiceType_3', '普票(13%)'], ['invoiceType_5', '普通发票(6%)'], ['invoiceType_6', '收据(0%)'], ['invoiceType_7', '其他']]],
  ['operateNumber', '经营状态', '客户档案', 1, [['operateNumber_1', '待经营'], ['operateNumber_2', '经营中'], ['operateNumber_3', '签约'], ['operateNumber_5', '丢单/取消']]],
  ['satisfaction', '满意度', '客户档案', 1, [['satisfaction_1', '非常满意'], ['satisfaction_2', '满意'], ['satisfaction_3', '一般'], ['satisfaction_5', '不满意'], ['satisfaction_6', '非常不满意']]],
  ['payment', '回款情况', '客户档案', 1, [['payment_1', '准时兑付'], ['payment_2', '偶有逾期'], ['payment_3', '长期欠款']]],
  ['active', '活跃状态', '客户档案', 1, [['active_1', '初始'], ['active_2', '激活'], ['active_3', '成长'], ['active_5', '成熟'], ['active_6', '繁荣'], ['active_7', '沉默'], ['active_8', '流失']]],
  ['concern', '客情关系', '客户档案', 1, [['concern_1', '有教练有合作'], ['concern_2', '有教练无合作'], ['concern_3', '无教练有合作'], ['concern_5', '无教练无合作']]],
  ['grade', '客户等级', '客户档案', 1, [['grade_1', '常规客户'], ['grade_2', '潜力客户'], ['grade_3', '金牛客户'], ['grade_5', '明星客户'], ['grade_6', '一般客户']]],
  ['purchase', '采购偏好', '客户档案', 0, [['purchase_1', '技术决策型'], ['purchase_2', '价格决策型'], ['purchase_3', '品牌决策型']]],
  ['rank', '行业地位', '客户档案', 0, [['rank_1', '领头羊'], ['rank_2', '挑战者'], ['rank_3', '追随者'], ['rank_5', '新势力'], ['rank_6', '参与者']]],
  ['scale', '企业规模', '客户档案', 0, [['scale_1', '200人以下'], ['scale_2', '200-500人'], ['scale_3', '500-1000人'], ['scale_5', '1000人及以上']]],
  ['clientType', '客户类型', '客户档案', 0, [['clientType_1', '新客户'], ['clientType_2', '老客户']]],
  ['clientSource', '客户来源', '客户档案', 0, [['clientSource_1', '主动拓展'], ['clientSource_2', '公司资源'], ['clientSource_3', '老客户介绍'], ['clientSource_5', '渠道客户']]],
  ['chn_coop_stage', '渠道合作阶段', '渠道档案', 0, [['合作运营', '合作运营'], ['合作孵化', '合作孵化'], ['合作项目', '合作项目'], ['合作探索', '合作探索'], ['成交过渠道', '成交过渠道'], ['原厂渠道', '原厂渠道'], ['未激活渠道', '未激活渠道'], ['公海渠道', '公海渠道']]],
  ['chn_coop_level', '渠道合作等级', '渠道档案', 0, [['原厂-钻石', '原厂-钻石'], ['原厂-铂金', '原厂-铂金'], ['众安-铂金', '众安-铂金'], ['众安-金牌', '众安-金牌'], ['金牌总代', '金牌总代'], ['核心银牌', '核心银牌'], ['认证伙伴', '认证伙伴']]],
  ['chn_ops_tier', '渠道运营分层', '渠道档案', 0, [['基本盘渠道', '基本盘渠道'], ['高价值渠道', '高价值渠道'], ['待转化渠道', '待转化渠道'], ['普通运营', '普通运营'], ['普通渠道', '普通渠道'], ['公海渠道', '公海渠道']]],
  ['com_reject_reason', '合同审批驳回细项', '销售合同', 0, [['税率修改', '税率修改'], ['渠道更改', '渠道更改'], ['价格调整', '价格调整'], ['项目类型', '项目类型'], ['服务类型', '服务类型'], ['业务归属', '业务归属'], ['基础信息', '基础信息'], ['付款方式', '付款方式'], ['服务时间', '服务时间']]],
  ['sal_biz_mode', '商机业务类型', '项目列表', 0, [['自产', '自产'], ['支撑', '支撑'], ['过单', '过单']]],
  ['op_renewal_lost_type', '续费输单原因', '续费列表', 0, [['价格偏高', '价格偏高'], ['切换竞品', '切换竞品'], ['客户停用设备', '客户停用设备'], ['预算取消', '预算取消'], ['原厂直签', '原厂直签'], ['渠道流失', '渠道流失']]],
];

const MOCK_DICT_STORAGE_KEY = 'zhonganoa_admin_dicts_v1';

function buildSeedDictionaries(): SystemDictionary[] {
  return RAW_DICT_103_SEED.map(([code, name, category, ruleProtected, items], idx) => ({
    id: `dict-${idx + 1}`,
    code,
    name,
    type: '简单键值',
    category,
    status: '有效',
    ruleProtected: ruleProtected === 1,
    creator: idx % 3 === 0 ? '向望俊' : idx % 3 === 1 ? '林婉晴' : '吴思琪',
    createdAt: '2025-02-10',
    updatedAt: '2026-12-28',
    entries: items.map(([itemCode, itemLabel], itemIdx) => ({
      id: `${code}-item-${itemIdx + 1}`,
      code: itemCode,
      label: itemLabel,
      sort: itemIdx + 1,
      enabled: true,
    })),
  }));
}

function loadPersistedMockDictionaries(): SystemDictionary[] {
  const seeds = buildSeedDictionaries();
  try {
    const raw = localStorage.getItem(MOCK_DICT_STORAGE_KEY);
    if (!raw) return seeds;
    const saved = JSON.parse(raw) as SystemDictionary[];
    if (!Array.isArray(saved) || saved.length === 0) return seeds;
    const existingCodes = new Set(saved.map((d) => d.code));
    const missingSeeds = seeds.filter((s) => !existingCodes.has(s.code));
    return [...missingSeeds, ...saved];
  } catch {
    return seeds;
  }
}

function persistMockDictionaries(list: SystemDictionary[]) {
  try {
    localStorage.setItem(MOCK_DICT_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota error
  }
}

/* ============================================================================
 * Mock 会话持久化状态（支持增删改实时同步与自动生成防篡改哈希链审计日志）
 * ========================================================================== */

const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

let mockDictionaries: SystemDictionary[] = loadPersistedMockDictionaries();

let mockSettings: SystemSettingsState = {
  orgSync: {
    mode: '自主维护并同步至钉钉',
    corpName: BRAND_CONFIG.shortName,
    corpId: 'ding8f9a10c2e4b67890',
    appSecretMasked: 'sec_9b••••3b2c',
    callbackUrl: 'https://oa.enterprise.cn/api/v1/sync/callback',
    syncEnabled: true,
    lastSyncAt: '2026-12-26 08:30:00',
  },
  security: {
    watermarkEnabled: BRAND_CONFIG.defaultWatermarkEnabled,
    sessionTimeoutMinutes: 120,
    passwordMinLength: 10,
    loginLockThreshold: 5,
  },
  storage: {
    protocol: 'MinIO / S3',
    endpoint: '127.0.0.1:19000',
    bucket: 'zhonganoa-files',
    accessKeyMasked: 'za_min••••8f2a',
    secretKeyMasked: '••••••••••••••••',
    useSSL: false,
    maxFileSizeMb: 100,
  },
  preview: {
    enabled: true,
    serviceUrl: 'https://preview.internal.local/onlinePreview',
    watermarkOnPreview: true,
  },
  mail: {
    smtpHost: 'smtp.exmail.qq.com',
    smtpPort: 465,
    useSsl: true,
    sender: 'oa-noreply@enterprise-oa.cn',
    authSecretMasked: '••••••••••••••••',
  },
  notify: {
    dingtalk: true,
    wecom: true,
    email: true,
    sms: false,
    smsUrge: true,
  },
};

let mockAdmins: AdminAccountItem[] = INITIAL_ADMINS.map((a, idx) => ({
  id: a.id,
  username: a.username,
  name: a.name,
  org: a.org,
  isSystem: a.isSystem,
  modules: a.modules ? a.modules.split('、').filter(Boolean) : [],
  orgScope: a.orgScope || (a.isSystem ? '全公司' : '本部门'),
  grantedAt: `2026-0${Math.min(9, (idx % 9) + 1)}-12`,
}));

let mockOAuthClients: OAuthClientItem[] = [
  ...INITIAL_OAUTH_CLIENTS.map((c, idx) => ({
    id: c.id,
    clientId: c.clientId,
    name: idx === 0 ? '门户统一登录客户端' : '财务对公流水同步客户端',
    clientSecretMasked: maskSecret(c.clientSecret),
    grantTypes: c.grantTypes.split(',').map((s) => s.trim()).filter(Boolean),
    redirectUri: c.redirectUri,
    scopes: idx === 0 ? ['openid', 'profile', 'workflow:read'] : ['finance:sync', 'contract:read'],
    accessTokenValidity: c.accessTokenValidity,
    refreshTokenValidity: c.refreshTokenValidity,
    status: '启用' as const,
    lastUsedAt: idx === 0 ? '2026-12-26 09:41:12' : '2026-12-26 06:00:08',
    updatedAt: '2026-12-20',
    remark: c.remark,
  })),
  {
    id: 'oc-3',
    clientId: 'wecom-ticket-bot',
    name: '企微故障工单回传客户端',
    clientSecretMasked: 'za_sec••••7e4c',
    grantTypes: ['client_credentials'],
    redirectUri: 'https://wecom.internal.local/oa/callback',
    scopes: ['ticket:write', 'attachment:upload'],
    accessTokenValidity: 3600,
    refreshTokenValidity: 86400,
    status: '启用',
    lastUsedAt: '2026-12-25 18:19:45',
    updatedAt: '2026-12-18',
    remark: '企微群运维故障截图自动建单接口',
  },
];

const mockLoginLogs: LoginLogRecord[] = [
  ...INITIAL_LOGIN_LOGS.map((l) => ({
    ...l,
    status: '成功' as const,
    location: l.ip.startsWith('113.87') ? '广东 深圳' : '广东 广州',
  })),
  {
    id: 'll-6',
    name: '向望俊',
    username: 'xiangwangjun',
    source: '管理后台',
    status: '成功',
    time: '2026-12-26 09:15:22',
    browser: 'Chrome 132 / Windows 11',
    ip: '113.87.162.45',
    location: '广东 深圳',
  },
  {
    id: 'll-7',
    name: '赵建国',
    username: 'zhaojianguo',
    source: 'PC门户',
    status: '成功',
    time: '2026-12-25 16:08:11',
    browser: 'Edge 131 / Windows 11',
    ip: '113.87.162.61',
    location: '广东 深圳',
  },
  {
    id: 'll-8',
    name: '王海洋',
    username: 'wanghy',
    source: '移动端',
    status: '失败',
    time: '2026-12-24 21:33:47',
    browser: 'WeCom iOS 4.1',
    ip: '183.14.29.104',
    location: '广东 惠州',
  },
  {
    id: 'll-9',
    name: '李嘉豪',
    username: 'lijiahao',
    source: 'PC门户',
    status: '成功',
    time: '2026-12-24 09:02:18',
    browser: 'Chrome 131 / macOS 15',
    ip: '113.87.162.70',
    location: '广东 深圳',
  },
  {
    id: 'll-10',
    name: '吴思琪',
    username: 'wusiqi',
    source: '管理后台',
    status: '成功',
    time: '2026-12-23 14:27:05',
    browser: 'Chrome 131 / Windows 11',
    ip: '113.87.162.49',
    location: '广东 深圳',
  },
];

function buildInitialAuditChain(): AuditLogRecord[] {
  const seedRaw: {
    id: string;
    operator: string;
    username: string;
    module: string;
    action: string;
    target: string;
    time: string;
    ip: string;
    detail: string;
    beforeData: Record<string, unknown> | null;
    afterData: Record<string, unknown> | null;
  }[] = [
    {
      id: 'al-seed-1',
      operator: '孙晓梅',
      username: 'sunxiaomei',
      module: '商务管理',
      action: '确认收款核销单',
      target: 'SKHX-202612-0091 · ¥420,000',
      time: '2026-12-21 17:32:10',
      ip: '113.87.162.52',
      detail: INITIAL_AUDIT_LOGS[3]?.detail || '银行流水核销完成，关联合同未收款余额已清零。',
      beforeData: { receiptNo: 'SKHX-202612-0091', status: '待核销', uncollectedAmount: 420000 },
      afterData: { receiptNo: 'SKHX-202612-0091', status: '已核销', uncollectedAmount: 0, verifiedBy: 'sunxiaomei' },
    },
    {
      id: 'al-seed-2',
      operator: '陈志远',
      username: 'chenzhiyuan',
      module: '销售管理',
      action: '线索转为正式项目',
      target: 'PRJ-2026-0312 · 零信任接入一期',
      time: '2026-12-22 11:04:29',
      ip: '183.14.29.110',
      detail: INITIAL_AUDIT_LOGS[2]?.detail || '由销售线索转化立项，初始阶段设为需求挖掘。',
      beforeData: { clueNo: 'CLUE-202612-019', clueState: '已领取', projectId: null },
      afterData: { clueNo: 'CLUE-202612-019', clueState: '转项目', projectId: 'PRJ-2026-0312', stage: '需求挖掘' },
    },
    {
      id: 'al-seed-3',
      operator: '林婉晴',
      username: 'linwanqing',
      module: '商务管理',
      action: '审批通过销售合同',
      target: 'XSHT-202612-0188 · 华强智造安全底座采购',
      time: '2026-12-22 15:18:05',
      ip: '113.87.162.48',
      detail: INITIAL_AUDIT_LOGS[1]?.detail || '商务审核通过，合同含税金额 ¥1,865,000。',
      beforeData: { contractNo: 'XSHT-202612-0188', flowStage: '待处理', taxIncludedAmount: 1865000 },
      afterData: { contractNo: 'XSHT-202612-0188', flowStage: '待盖章', taxIncludedAmount: 1865000, approved: true },
    },
    {
      id: 'al-seed-4',
      operator: '向望俊',
      username: 'xiangwangjun',
      module: '经营分析',
      action: '更新季度业绩比例',
      target: 'Q1:15% / Q2:15% / Q3:30% / Q4:40%',
      time: '2026-12-22 16:40:12',
      ip: '113.87.162.45',
      detail: INITIAL_AUDIT_LOGS[0]?.detail || '更新 2026 年度四季度目标分配比例。',
      beforeData: { year: 2026, q1: 20, q2: 20, q3: 30, q4: 30 },
      afterData: { year: 2026, q1: 15, q2: 15, q3: 30, q4: 40 },
    },
    {
      id: 'al-seed-5',
      operator: '向望俊',
      username: 'xiangwangjun',
      module: '数据字典',
      action: '新增字典枚举项',
      target: 'problemPriority · P4-低优建议',
      time: '2026-12-24 10:15:38',
      ip: '113.87.162.45',
      detail: '在问题工单紧急度字典中新增选项并调整排序。',
      beforeData: { dictCode: 'exigency', itemCount: 2, status: '有效' },
      afterData: { dictCode: 'exigency', itemCount: 2, status: '有效', lastReviewedBy: 'xiangwangjun' },
    },
    {
      id: 'al-seed-6',
      operator: '周明辉',
      username: 'zhouminghui',
      module: '开放接口',
      action: '轮换客户端密钥',
      target: 'erp-finance-sync',
      time: '2026-12-25 14:22:09',
      ip: '113.87.162.46',
      detail: '按季度安全策略轮换财务流水同步客户端 OAuth2 密钥，旧凭证立即失效。',
      beforeData: { clientId: 'erp-finance-sync', secretFingerprint: 'oa_dem••••1a2b', accessTokenValidity: 3600 },
      afterData: { clientId: 'erp-finance-sync', secretFingerprint: 'za_sec••••9d8e', accessTokenValidity: 3600 },
    },
    {
      id: 'al-seed-7',
      operator: '向望俊',
      username: 'xiangwangjun',
      module: '系统设置',
      action: '更新安全策略与存储挂载',
      target: 'MinIO zhonganoa-files · 暗水印策略',
      time: '2026-12-26 09:20:44',
      ip: '113.87.162.45',
      detail: '确认附件存储桶挂载为 zhonganoa-files 并开启防泄密暗水印保护。',
      beforeData: { bucket: 'oa-attachments', watermarkEnabled: false, sessionTimeoutMinutes: 60 },
      afterData: { bucket: 'zhonganoa-files', watermarkEnabled: true, sessionTimeoutMinutes: 120 },
    },
  ];

  let prevHash = GENESIS_HASH;
  return seedRaw.map((item, idx) => {
    const seqNo = idx + 1;
    const currHash = computeAuditBlockHash({
      seqNo,
      time: item.time,
      username: item.username,
      module: item.module,
      action: item.action,
      target: item.target,
      beforeData: item.beforeData,
      afterData: item.afterData,
      prevHash,
    });
    const record: AuditLogRecord = {
      ...item,
      seqNo,
      prevHash,
      currHash,
      hashVerified: true,
    };
    prevHash = currHash;
    return record;
  });
}

let mockAuditLogs: AuditLogRecord[] = buildInitialAuditChain();

function appendMockAuditLog(input: {
  module: string;
  action: string;
  target: string;
  detail: string;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  operator?: string;
  username?: string;
}) {
  const prev = mockAuditLogs[mockAuditLogs.length - 1];
  const seqNo = (prev?.seqNo || 0) + 1;
  const prevHash = prev?.currHash || GENESIS_HASH;
  const time = getNowDateTimeStr();
  const operator = input.operator || '向望俊';
  const username = input.username || 'xiangwangjun';

  const currHash = computeAuditBlockHash({
    seqNo,
    time,
    username,
    module: input.module,
    action: input.action,
    target: input.target,
    beforeData: input.beforeData,
    afterData: input.afterData,
    prevHash,
  });

  mockAuditLogs = [
    ...mockAuditLogs,
    {
      id: `al-${Date.now()}-${seqNo}`,
      seqNo,
      operator,
      username,
      module: input.module,
      action: input.action,
      target: input.target,
      time,
      ip: '113.87.162.45',
      detail: input.detail,
      beforeData: input.beforeData,
      afterData: input.afterData,
      prevHash,
      currHash,
      hashVerified: true,
    },
  ];
}

let mockExternalIntegrations: ExternalIntegrationItem[] = [
  {
    id: 'ext-1',
    code: 'amap_map',
    name: '高德地图服务',
    provider: '高德开放平台',
    serviceType: '地图定位',
    authType: 'API Key',
    endpoint: 'https://restapi.amap.com/v3/geocode/geo',
    apiKeyMasked: 'amap_k••••4c91',
    apiSecretMasked: '••••••••••••••••',
    enabled: true,
    latencyMs: 38,
    lastTestedAt: '2026-12-26 09:10:00',
    remark: '客户地址联想与外勤签到定位',
  },
  {
    id: 'ext-2',
    code: 'BasicInfo',
    name: '启信工商查验',
    provider: '启信宝企业版',
    serviceType: '工商查验',
    authType: 'HMAC-SHA256',
    endpoint: 'https://api.qixin.com/APIService/enterprise/getBasicInfo',
    apiKeyMasked: 'qx_app••••91b4',
    apiSecretMasked: '••••••••••••••••',
    enabled: true,
    latencyMs: 62,
    lastTestedAt: '2026-12-26 09:10:05',
    remark: '客户建档工商信息一键补全',
  },
  {
    id: 'ext-3',
    code: 'advSearch',
    name: '全局语义检索引擎',
    provider: '本地向量服务',
    serviceType: '全文检索',
    authType: '内网令牌',
    endpoint: 'http://127.0.0.1:11434/v1/embeddings',
    apiKeyMasked: 'local_••••cred',
    apiSecretMasked: '••••••••••••••••',
    enabled: true,
    latencyMs: 18,
    lastTestedAt: '2026-12-26 09:12:14',
    remark: '客户、项目、合同与知识库语义检索',
  },
  {
    id: 'ext-4',
    code: 'esign_contract',
    name: '电子签章服务',
    provider: 'e签宝私有化网关',
    serviceType: '电子签章',
    authType: 'OAuth2',
    endpoint: 'https://esign.internal.local/v3/sign-flows',
    apiKeyMasked: 'es_cli••••2e08',
    apiSecretMasked: '••••••••••••••••',
    enabled: true,
    latencyMs: 49,
    lastTestedAt: '2026-12-25 17:45:00',
    remark: '制式销售合同用印与归档 PDF 回传',
  },
  {
    id: 'ext-5',
    code: 'erp_finance_gw',
    name: '财务凭证同步网关',
    provider: '内部财税中台',
    serviceType: '财税同步',
    authType: 'HMAC-SHA256',
    endpoint: 'https://erp.internal.local/api/v2/vouchers',
    apiKeyMasked: 'erp_gw••••6f30',
    apiSecretMasked: '••••••••••••••••',
    enabled: false,
    latencyMs: 0,
    lastTestedAt: '2026-12-20 11:20:00',
    remark: '收付款核销单与发票凭证异步推送',
  },
];

/* ============================================================================
 * 1. 数据字典 API（103 组字典 + 键值项 CRUD）
 * ========================================================================== */

function cloneDict(d: SystemDictionary): SystemDictionary {
  return { ...d, entries: d.entries.map((e) => ({ ...e })) };
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function formatSafeDateTime(raw: unknown, withSeconds = false): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return '';
  if (/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(trimmed)) {
    return withSeconds ? trimmed : trimmed.slice(0, 16);
  }
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return trimmed;
  const base = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
  return withSeconds ? `${base}:${pad2(dt.getSeconds())}` : base;
}

function normalizeDictEntry(raw: Record<string, unknown>, idx: number): DictEntryItem {
  const status = typeof raw.status === 'string' ? raw.status : '有效';
  return {
    id: String(raw.id || `item-${idx}`),
    code: String(raw.code || ''),
    label: String(raw.label ?? raw.name ?? ''),
    sort:
      typeof raw.sort === 'number'
        ? raw.sort
        : typeof raw.sortOrder === 'number'
        ? raw.sortOrder
        : idx + 1,
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : status !== '停用',
  };
}

function normalizeDictionary(raw: Record<string, unknown>): SystemDictionary {
  const rawEntries = Array.isArray(raw.entries)
    ? raw.entries
    : Array.isArray(raw.items)
    ? raw.items
    : [];
  const description = typeof raw.description === 'string' ? raw.description : '';
  const updatedAt = formatSafeDateTime(
    raw.updatedAt ?? raw.updated_at ?? raw.createdAt ?? raw.created_at,
    false
  );
  const createdAt = formatSafeDateTime(raw.createdAt ?? raw.created_at, false);
  const dictType = raw.type === '树形字典' || raw.dictType === '树形字典' ? '树形字典' : '简单键值';
  return {
    id: String(raw.id || raw.code || ''),
    code: String(raw.code || ''),
    name: String(raw.name || ''),
    type: dictType,
    category: String(raw.category || '协同办公'),
    status: raw.status === '停用' ? '停用' : '有效',
    ruleProtected:
      typeof raw.ruleProtected === 'boolean'
        ? raw.ruleProtected
        : description.includes('谨慎') || description.includes('后台规则'),
    creator: typeof raw.creator === 'string' && raw.creator.trim() ? raw.creator : '系统管理员',
    createdAt: createdAt ? createdAt.slice(0, 10) : '',
    updatedAt,
    entries: rawEntries.map((entry, idx) =>
      normalizeDictEntry((entry || {}) as Record<string, unknown>, idx)
    ),
  };
}

async function fetchRemoteDictionaryByCode(dictCode: string): Promise<SystemDictionary> {
  const list = await listDictionaries();
  const matched = list.find((d) => d.code === dictCode);
  if (matched) return matched;
  const res = await request<Record<string, unknown>[]>(
    `/admin/system/dictionaries?code=${encodeURIComponent(dictCode)}`
  );
  const arr = Array.isArray(res.data) ? res.data : [];
  if (arr.length > 0) return normalizeDictionary(arr[0]);
  throw new Error('未能加载更新后的字典数据');
}

function isDictVisibleInProductLine(d: SystemDictionary): boolean {
  if (!IS_ECP) return true;
  if (d.category === '渠道档案' || d.category === '渠道申请' || d.category === '销售借测') return false;
  if (d.code.startsWith('chn_') || d.code.startsWith('channel')) return false;
  return true;
}

export async function listDictionaries(params?: {
  category?: string;
  keyword?: string;
  status?: string;
}): Promise<SystemDictionary[]> {
  if (API_MODE === 'remote') {
    const qs = new URLSearchParams();
    if (params?.category) qs.set('category', params.category);
    if (params?.keyword) qs.set('keyword', params.keyword);
    if (params?.status) qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    try {
      const res = await request<Record<string, unknown>[] | { items: Record<string, unknown>[] }>(
        `/admin/system/dictionaries${suffix}`
      );
      const list = Array.isArray(res.data) ? res.data : res.data?.items || [];
      const normalized = list.map((item) => normalizeDictionary(item));
      const existingCodes = new Set(normalized.map((d) => d.code));
      const supplemental = mockDictionaries.filter(
        (d) =>
          ['chn_coop_stage', 'chn_coop_level', 'chn_ops_tier', 'com_reject_reason', 'sal_biz_mode', 'op_renewal_lost_type'].includes(d.code) &&
          !existingCodes.has(d.code)
      );
      return [...supplemental, ...normalized]
        .filter(isDictVisibleInProductLine)
        .filter((d) => {
          if (params?.category && params.category !== '全部' && d.category !== params.category) return false;
          if (params?.status && d.status !== params.status) return false;
          if (params?.keyword?.trim()) {
            const kw = params.keyword.trim().toLowerCase();
            return (
              d.code.toLowerCase().includes(kw) ||
              d.name.toLowerCase().includes(kw) ||
              d.category.toLowerCase().includes(kw) ||
              d.entries.some((e) => e.code.toLowerCase().includes(kw) || e.label.toLowerCase().includes(kw))
            );
          }
          return true;
        });
    } catch {
      // fallback to local persisted dictionaries when backend is offline
    }
  }

  return mockDictionaries
    .filter(isDictVisibleInProductLine)
    .filter((d) => {
      if (params?.category && params.category !== '全部' && d.category !== params.category) return false;
      if (params?.status && d.status !== params.status) return false;
      if (params?.keyword?.trim()) {
        const kw = params.keyword.trim().toLowerCase();
        const matchHeader =
          d.code.toLowerCase().includes(kw) ||
          d.name.toLowerCase().includes(kw) ||
          d.category.toLowerCase().includes(kw);
        const matchEntry = d.entries.some(
          (e) => e.code.toLowerCase().includes(kw) || e.label.toLowerCase().includes(kw)
        );
        return matchHeader || matchEntry;
      }
      return true;
    })
    .map(cloneDict);
}

export async function createDictionary(payload: CreateDictionaryPayload): Promise<SystemDictionary> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>('/admin/system/dictionaries', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return normalizeDictionary(res.data || {});
  }

  const code = payload.code.trim();
  if (mockDictionaries.some((d) => d.code.toLowerCase() === code.toLowerCase())) {
    throw new Error(`字典编码 ${code} 已存在`);
  }
  const today = getTodayStr();
  const created: SystemDictionary = {
    id: `dict-${Date.now()}`,
    code,
    name: payload.name.trim(),
    type: payload.type || '简单键值',
    category: payload.category.trim() || '客户档案',
    status: '有效',
    ruleProtected: false,
    creator: '向望俊',
    createdAt: today,
    updatedAt: today,
    entries: (payload.entries?.length ? payload.entries : [{ code: `${code}_1`, label: '默认项', sort: 1 }]).map(
      (e, idx) => ({
        id: `${code}-item-${Date.now()}-${idx}`,
        code: e.code.trim(),
        label: e.label.trim(),
        sort: e.sort ?? idx + 1,
        enabled: e.enabled ?? true,
      })
    ),
  };

  mockDictionaries = [created, ...mockDictionaries];
  persistMockDictionaries(mockDictionaries);
  appendMockAuditLog({
    module: '数据字典',
    action: '新增数据字典',
    target: `${created.name} (${created.code})`,
    detail: `新增字典 ${created.name}，归属分类「${created.category}」，初始化 ${created.entries.length} 个选项。`,
    beforeData: null,
    afterData: { code: created.code, name: created.name, category: created.category, entryCount: created.entries.length },
  });
  return cloneDict(created);
}

export async function toggleDictionaryStatus(
  dictCode: string,
  status: '有效' | '停用'
): Promise<SystemDictionary> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(
      `/admin/system/dictionaries/${encodeURIComponent(dictCode)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ status }),
      }
    );
    return normalizeDictionary(res.data || {});
  }

  const target = mockDictionaries.find((d) => d.code === dictCode);
  if (!target) throw new Error('字典不存在');
  const prevStatus = target.status;
  const updated: SystemDictionary = {
    ...target,
    status,
    updatedAt: getTodayStr(),
  };
  mockDictionaries = mockDictionaries.map((d) => (d.code === dictCode ? updated : d));
  persistMockDictionaries(mockDictionaries);
  appendMockAuditLog({
    module: '数据字典',
    action: status === '有效' ? '启用数据字典' : '停用数据字典',
    target: `${updated.name} (${updated.code})`,
    detail: `将字典「${updated.name}」状态由 ${prevStatus} 变更为 ${status}。`,
    beforeData: { code: updated.code, status: prevStatus },
    afterData: { code: updated.code, status },
  });
  return cloneDict(updated);
}

export async function createDictionaryItem(
  dictCode: string,
  payload: UpsertDictItemPayload
): Promise<SystemDictionary> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(
      `/admin/system/dictionaries/${encodeURIComponent(dictCode)}/items`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    if (res.data && (Array.isArray(res.data.entries) || Array.isArray(res.data.items))) {
      return normalizeDictionary(res.data);
    }
    return fetchRemoteDictionaryByCode(dictCode);
  }

  const target = mockDictionaries.find((d) => d.code === dictCode);
  if (!target) throw new Error('字典不存在');
  const itemCode = payload.code.trim();
  if (target.entries.some((e) => e.code.toLowerCase() === itemCode.toLowerCase())) {
    throw new Error(`选项编码 ${itemCode} 已存在`);
  }

  const newItem: DictEntryItem = {
    id: `${dictCode}-item-${Date.now()}`,
    code: itemCode,
    label: payload.label.trim(),
    sort: payload.sort ?? target.entries.length + 1,
    enabled: payload.enabled ?? true,
  };
  const nextEntries = [...target.entries, newItem].sort((a, b) => a.sort - b.sort);
  const updated: SystemDictionary = {
    ...target,
    updatedAt: getTodayStr(),
    entries: nextEntries,
  };
  mockDictionaries = mockDictionaries.map((d) => (d.code === dictCode ? updated : d));
  persistMockDictionaries(mockDictionaries);
  appendMockAuditLog({
    module: '数据字典',
    action: '新增字典选项',
    target: `${target.code} · ${newItem.code} (${newItem.label})`,
    detail: `在字典「${target.name}」下新增键值项 ${newItem.label}。`,
    beforeData: { dictCode, entryCount: target.entries.length },
    afterData: { dictCode, entryCount: nextEntries.length, added: { code: newItem.code, label: newItem.label, sort: newItem.sort } },
  });
  return cloneDict(updated);
}

export async function updateDictionaryItem(
  dictCode: string,
  itemId: string,
  payload: Partial<UpsertDictItemPayload>
): Promise<SystemDictionary> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(
      `/admin/system/dictionaries/${encodeURIComponent(dictCode)}/items/${encodeURIComponent(itemId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
    if (res.data && (Array.isArray(res.data.entries) || Array.isArray(res.data.items))) {
      return normalizeDictionary(res.data);
    }
    return fetchRemoteDictionaryByCode(dictCode);
  }

  const target = mockDictionaries.find((d) => d.code === dictCode);
  if (!target) throw new Error('字典不存在');
  const prevItem = target.entries.find((e) => e.id === itemId);
  if (!prevItem) throw new Error('选项不存在');

  const nextItem: DictEntryItem = {
    ...prevItem,
    ...(payload.code !== undefined ? { code: payload.code.trim() } : {}),
    ...(payload.label !== undefined ? { label: payload.label.trim() } : {}),
    ...(payload.sort !== undefined ? { sort: payload.sort } : {}),
    ...(payload.enabled !== undefined ? { enabled: payload.enabled } : {}),
  };

  const nextEntries = target.entries
    .map((e) => (e.id === itemId ? nextItem : e))
    .sort((a, b) => a.sort - b.sort);
  const updated: SystemDictionary = {
    ...target,
    updatedAt: getTodayStr(),
    entries: nextEntries,
  };
  mockDictionaries = mockDictionaries.map((d) => (d.code === dictCode ? updated : d));
  persistMockDictionaries(mockDictionaries);
  appendMockAuditLog({
    module: '数据字典',
    action: '更新字典选项',
    target: `${target.code} · ${nextItem.code}`,
    detail: `更新字典「${target.name}」选项 ${nextItem.label}。`,
    beforeData: { code: prevItem.code, label: prevItem.label, sort: prevItem.sort, enabled: prevItem.enabled },
    afterData: { code: nextItem.code, label: nextItem.label, sort: nextItem.sort, enabled: nextItem.enabled },
  });
  return cloneDict(updated);
}

export async function deleteDictionaryItem(dictCode: string, itemId: string): Promise<SystemDictionary> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(
      `/admin/system/dictionaries/${encodeURIComponent(dictCode)}/items/${encodeURIComponent(itemId)}`,
      { method: 'DELETE' }
    );
    if (res.data && (Array.isArray(res.data.entries) || Array.isArray(res.data.items))) {
      return normalizeDictionary(res.data);
    }
    return fetchRemoteDictionaryByCode(dictCode);
  }

  const target = mockDictionaries.find((d) => d.code === dictCode);
  if (!target) throw new Error('字典不存在');
  const removed = target.entries.find((e) => e.id === itemId);
  if (!removed) throw new Error('选项不存在');

  const updated: SystemDictionary = {
    ...target,
    updatedAt: getTodayStr(),
    entries: target.entries.filter((e) => e.id !== itemId),
  };
  mockDictionaries = mockDictionaries.map((d) => (d.code === dictCode ? updated : d));
  persistMockDictionaries(mockDictionaries);
  appendMockAuditLog({
    module: '数据字典',
    action: '删除字典选项',
    target: `${target.code} · ${removed.code} (${removed.label})`,
    detail: `从字典「${target.name}」移除了选项 ${removed.label}。`,
    beforeData: { dictCode, removed: { code: removed.code, label: removed.label } },
    afterData: { dictCode, entryCount: updated.entries.length },
  });
  return cloneDict(updated);
}

/* ============================================================================
 * 2. 常规设置、安全水印与通知存储 API
 * ========================================================================== */

function cloneSettings(s: SystemSettingsState): SystemSettingsState {
  return {
    orgSync: { ...s.orgSync },
    security: { ...s.security },
    storage: { ...s.storage },
    preview: { ...s.preview },
    mail: { ...s.mail },
    notify: { ...s.notify },
  };
}

function normalizeSystemSettings(raw: Record<string, unknown> | null | undefined): SystemSettingsState {
  if (!raw || typeof raw !== 'object') throw new Error('系统配置加载失败');
  // 缺少已保存的外部配置时，不从演示数据带入地址、组织或开关。
  const base: SystemSettingsState = {
    orgSync: { mode: '', corpName: '', corpId: '', appSecretMasked: '', callbackUrl: '', syncEnabled: false, lastSyncAt: '' },
    security: { watermarkEnabled: false, sessionTimeoutMinutes: 120, passwordMinLength: 10, loginLockThreshold: 5 },
    storage: { protocol: 'MinIO / S3', endpoint: '', bucket: '', accessKeyMasked: '', secretKeyMasked: '', useSSL: false, maxFileSizeMb: 100 },
    preview: { enabled: false, serviceUrl: '', watermarkOnPreview: false },
    mail: { smtpHost: '', smtpPort: 465, useSsl: true, sender: '', authSecretMasked: '' },
    notify: { dingtalk: false, wecom: false, email: false, sms: false, smsUrge: false },
  };
  const rawOrgSync = (raw.orgSync && typeof raw.orgSync === 'object' ? raw.orgSync : {}) as Record<string, unknown>;
  const rawSecurity = (raw.security && typeof raw.security === 'object' ? raw.security : {}) as Record<string, unknown>;
  const rawStorage = (raw.storage && typeof raw.storage === 'object' ? raw.storage : {}) as Record<string, unknown>;
  const rawPreview = (raw.preview && typeof raw.preview === 'object' ? raw.preview : {}) as Record<string, unknown>;
  const rawMail = (raw.mail && typeof raw.mail === 'object' ? raw.mail : {}) as Record<string, unknown>;
  const rawNotify = (raw.notify && typeof raw.notify === 'object' ? raw.notify : {}) as Record<string, unknown>;

  const watermarkEnabled =
    typeof rawSecurity.watermarkEnabled === 'boolean'
      ? rawSecurity.watermarkEnabled
      : typeof raw.watermarkEnabled === 'boolean'
      ? raw.watermarkEnabled
      : base.security.watermarkEnabled;

  const rawMode =
    (typeof rawOrgSync.mode === 'string' && rawOrgSync.mode.trim()) ||
    (typeof raw.orgSyncMode === 'string' && raw.orgSyncMode.trim()) ||
    base.orgSync.mode;
  const normalizedMode =
    rawMode === 'manual' || rawMode === 'MANUAL'
      ? '自主维护并同步至钉钉'
      : rawMode === 'dingtalk' || rawMode === 'wecom'
      ? '钉钉 / 企微组织单向拉取'
      : rawMode === 'ldap' || rawMode === 'ad'
      ? 'LDAP / AD 域同步'
      : rawMode;

  const pickPositive = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback;

  return {
    orgSync: {
      ...base.orgSync,
      ...(rawOrgSync as Partial<SystemSettingsState['orgSync']>),
      mode: normalizedMode,
      corpName:
        (typeof rawOrgSync.corpName === 'string' && rawOrgSync.corpName) ||
        (typeof raw.companyName === 'string' && raw.companyName) ||
        base.orgSync.corpName,
    },
    security: {
      ...base.security,
      ...(rawSecurity as Partial<SystemSettingsState['security']>),
      watermarkEnabled,
      sessionTimeoutMinutes: pickPositive(rawSecurity.sessionTimeoutMinutes, base.security.sessionTimeoutMinutes),
      passwordMinLength: pickPositive(rawSecurity.passwordMinLength, base.security.passwordMinLength),
      loginLockThreshold: pickPositive(rawSecurity.loginLockThreshold, base.security.loginLockThreshold),
    },
    storage: {
      ...base.storage,
      ...(rawStorage as Partial<SystemSettingsState['storage']>),
    },
    preview: {
      ...base.preview,
      ...(rawPreview as Partial<SystemSettingsState['preview']>),
    },
    mail: {
      ...base.mail,
      ...(rawMail as Partial<SystemSettingsState['mail']>),
    },
    notify: {
      ...base.notify,
      ...(rawNotify as Partial<SystemSettingsState['notify']>),
    },
  };
}

export async function getSystemSettings(): Promise<SystemSettingsState> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>('/admin/system/settings');
    return normalizeSystemSettings(res.data);
  }
  return cloneSettings(mockSettings);
}

export async function updateSystemSettings(
  payload: UpdateSystemSettingsPayload
): Promise<SystemSettingsState> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>('/admin/system/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return normalizeSystemSettings(res.data);
  }

  const beforeSnapshot = {
    orgMode: mockSettings.orgSync.mode,
    corpName: mockSettings.orgSync.corpName,
    watermarkEnabled: mockSettings.security.watermarkEnabled,
    storageBucket: mockSettings.storage.bucket,
    notify: { ...mockSettings.notify },
  };

  const next = cloneSettings(mockSettings);
  if (payload.orgSync) {
    const { appSecretPlain, ...rest } = payload.orgSync;
    next.orgSync = {
      ...next.orgSync,
      ...rest,
      ...(appSecretPlain?.trim() ? { appSecretMasked: maskSecret(appSecretPlain) } : {}),
    };
  }
  if (payload.security) {
    next.security = { ...next.security, ...payload.security };
  }
  if (payload.storage) {
    const { accessKeyPlain, secretKeyPlain, ...rest } = payload.storage;
    next.storage = {
      ...next.storage,
      ...rest,
      ...(accessKeyPlain?.trim() ? { accessKeyMasked: maskSecret(accessKeyPlain) } : {}),
      ...(secretKeyPlain?.trim() ? { secretKeyMasked: '••••••••••••••••' } : {}),
    };
  }
  if (payload.preview) {
    next.preview = { ...next.preview, ...payload.preview };
  }
  if (payload.mail) {
    const { authSecretPlain, ...rest } = payload.mail;
    next.mail = {
      ...next.mail,
      ...rest,
      ...(authSecretPlain?.trim() ? { authSecretMasked: '••••••••••••••••' } : {}),
    };
  }
  if (payload.notify) {
    next.notify = { ...next.notify, ...payload.notify };
  }

  mockSettings = next;
  appendMockAuditLog({
    module: '系统设置',
    action: '保存系统配置',
    target: payload.storage ? `存储与通知 · ${next.storage.bucket}` : `${next.orgSync.corpName} · 常规与安全策略`,
    detail: '已保存系统配置变更（密钥字段均脱敏存储）。',
    beforeData: beforeSnapshot,
    afterData: {
      orgMode: next.orgSync.mode,
      corpName: next.orgSync.corpName,
      watermarkEnabled: next.security.watermarkEnabled,
      storageBucket: next.storage.bucket,
      notify: { ...next.notify },
    },
  });
  return cloneSettings(next);
}

export async function testChannelConnection(
  channel: 'storage' | 'preview' | 'mail' | 'notify'
): Promise<{ ok: boolean; latencyMs: number; checkedAt: string; message: string }> {
  if (API_MODE === 'remote') {
    const res = await request<{ ok: boolean; latencyMs: number; checkedAt: string; message: string }>(
      `/admin/system/settings/test?channel=${channel}`,
      { method: 'POST' }
    );
    return res.data;
  }

  const map: Record<typeof channel, { latencyMs: number; message: string }> = {
    storage: { latencyMs: 4, message: `MinIO 桶 ${mockSettings.storage.bucket} 读写校验通过` },
    preview: { latencyMs: 26, message: '附件在线预览服务响应正常' },
    mail: { latencyMs: 84, message: `SMTP ${mockSettings.mail.smtpHost}:${mockSettings.mail.smtpPort} 握手成功` },
    notify: { latencyMs: 32, message: '已启用通知通道探测正常' },
  };
  return { ok: true, checkedAt: getNowDateTimeStr(), ...map[channel] };
}

/* ============================================================================
 * 3. 系统管理员与分管管理员 API
 * ========================================================================== */

function normalizeAdminAccount(raw: Record<string, unknown>): AdminAccountItem {
  const modules = Array.isArray(raw.modules) ? raw.modules.map(String) : [];
  const isSystem =
    typeof raw.isSystem === 'boolean'
      ? raw.isSystem
      : modules.length === 0 && (raw.orgScope === '全公司' || raw.id === 'admin:super');
  const grantedAt =
    formatSafeDateTime(raw.grantedAt ?? raw.createdAt, false).slice(0, 10) || getTodayStr();
  return {
    id: String(raw.id || ''),
    username: String(raw.username || raw.userId || ''),
    name: String(raw.name || raw.username || '管理员'),
    org: String(raw.org || raw.deptName || '总经办'),
    isSystem,
    modules,
    orgScope: String(raw.orgScope || (isSystem ? '全公司' : '本部门')),
    grantedAt,
  };
}

export async function listAdmins(): Promise<AdminAccountItem[]> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>[] | { items: Record<string, unknown>[] }>(
      '/admin/system/admins'
    );
    const list = Array.isArray(res.data) ? res.data : res.data?.items || [];
    return list.map(normalizeAdminAccount);
  }
  return mockAdmins.map((a) => ({ ...a, modules: [...a.modules] }));
}

export async function createAdmin(payload: CreateAdminPayload): Promise<AdminAccountItem> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>('/admin/system/admins', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return normalizeAdminAccount(res.data || {});
  }

  const username = payload.username.trim();
  if (mockAdmins.some((a) => a.username.toLowerCase() === username.toLowerCase())) {
    throw new Error(`账号 ${username} 已在管理员名单中`);
  }

  const created: AdminAccountItem = {
    id: `adm-${Date.now()}`,
    username,
    name: payload.name.trim(),
    org: payload.org.trim() || '总经办',
    isSystem: payload.isSystem,
    modules: payload.isSystem ? [] : payload.modules,
    orgScope: payload.isSystem ? '全公司' : payload.orgScope.trim() || '本部门',
    grantedAt: getTodayStr(),
  };
  mockAdmins = [created, ...mockAdmins];
  appendMockAuditLog({
    module: '管理员授权',
    action: created.isSystem ? '新增系统管理员' : '新增分管管理员',
    target: `${created.name} (${created.username})`,
    detail: created.isSystem
      ? `授予 ${created.name} 系统管理员权限。`
      : `授予 ${created.name} 分管权限，模块范围：${created.modules.join('、') || '未指定'}。`,
    beforeData: null,
    afterData: {
      username: created.username,
      isSystem: created.isSystem,
      modules: created.modules,
      orgScope: created.orgScope,
    },
  });
  return { ...created, modules: [...created.modules] };
}

export async function deleteAdmin(id: string): Promise<void> {
  if (API_MODE === 'remote') {
    await request<null>(`/admin/system/admins/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return;
  }

  const target = mockAdmins.find((a) => a.id === id);
  if (!target) return;
  if (target.isSystem && mockAdmins.filter((a) => a.isSystem).length <= 1) {
    throw new Error('至少需保留一名系统管理员');
  }
  mockAdmins = mockAdmins.filter((a) => a.id !== id);
  appendMockAuditLog({
    module: '管理员授权',
    action: '移除管理员',
    target: `${target.name} (${target.username})`,
    detail: `已撤销 ${target.name} 的${target.isSystem ? '系统管理员' : '分管管理员'}权限。`,
    beforeData: { username: target.username, isSystem: target.isSystem, modules: target.modules },
    afterData: null,
  });
}

/* ============================================================================
 * 4. 开放接口 OAuth2 客户端 API（Secret 强制掩码）
 * ========================================================================== */

function normalizeOAuthClient(raw: Record<string, unknown>): OAuthClientItem {
  const rawStatus = String(raw.status || '启用');
  return {
    id: String(raw.id || ''),
    clientId: String(raw.clientId || ''),
    name: String(raw.name || raw.clientId || ''),
    clientSecretMasked: String(raw.clientSecretMasked || '••••••••••••••••'),
    grantTypes: Array.isArray(raw.grantTypes) && raw.grantTypes.length > 0
      ? raw.grantTypes.map(String)
      : ['authorization_code'],
    redirectUri: String(raw.redirectUri || ''),
    scopes: Array.isArray(raw.scopes) ? raw.scopes.map(String) : [],
    accessTokenValidity: typeof raw.accessTokenValidity === 'number' ? raw.accessTokenValidity : 7200,
    refreshTokenValidity: typeof raw.refreshTokenValidity === 'number' ? raw.refreshTokenValidity : 604800,
    status: rawStatus === 'disabled' || rawStatus === '停用' ? '停用' : '启用',
    lastUsedAt: String(raw.lastUsedAt || '尚未调用'),
    updatedAt: formatSafeDateTime(raw.updatedAt, false) || getTodayStr(),
    remark: String(raw.remark || ''),
  };
}

export async function listOAuthClients(): Promise<OAuthClientItem[]> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>[] | { items: Record<string, unknown>[] }>(
      '/admin/system/oauth-clients'
    );
    const items = Array.isArray(res.data) ? res.data : res.data?.items || [];
    return items.map(normalizeOAuthClient);
  }
  return mockOAuthClients.map((c) => ({ ...c, grantTypes: [...c.grantTypes], scopes: [...c.scopes] }));
}

export async function createOAuthClient(
  payload: CreateOAuthClientPayload
): Promise<OAuthClientSecretResult> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>('/admin/system/oauth-clients', {
      method: 'POST',
      body: JSON.stringify({ clientId: payload.clientId, scopes: payload.scopes, redirectUri: payload.redirectUri }),
    });
    const d = res.data || {};
    const clientRaw = (d.client && typeof d.client === 'object' ? d.client : d) as Record<string, unknown>;
    return {
      client: normalizeOAuthClient(clientRaw),
      oneTimeSecret: String(d.oneTimeSecret || ''),
    };
  }

  const clientId = payload.clientId.trim();
  if (mockOAuthClients.some((c) => c.clientId.toLowerCase() === clientId.toLowerCase())) {
    throw new Error(`Client ID ${clientId} 已存在`);
  }

  const oneTimeSecret = generateRandomSecret('za_sec_');
  const client: OAuthClientItem = {
    id: `oc-${Date.now()}`,
    clientId,
    name: payload.name.trim() || clientId,
    clientSecretMasked: maskSecret(oneTimeSecret),
    grantTypes: payload.grantTypes.length ? payload.grantTypes : ['authorization_code'],
    redirectUri: payload.redirectUri.trim(),
    scopes: payload.scopes.length ? payload.scopes : ['openid', 'profile'],
    accessTokenValidity: payload.accessTokenValidity || 7200,
    refreshTokenValidity: 604800,
    status: '启用',
    lastUsedAt: '尚未调用',
    updatedAt: getTodayStr(),
    remark: payload.remark?.trim() || '',
  };

  mockOAuthClients = [client, ...mockOAuthClients];
  appendMockAuditLog({
    module: '开放接口',
    action: '新建 OAuth2 客户端',
    target: `${client.name} (${client.clientId})`,
    detail: `创建开放接口客户端 ${client.clientId}，授权模式：${client.grantTypes.join(', ')}。`,
    beforeData: null,
    afterData: {
      clientId: client.clientId,
      grantTypes: client.grantTypes,
      redirectUri: client.redirectUri,
      secretFingerprint: client.clientSecretMasked,
    },
  });

  return {
    client: { ...client, grantTypes: [...client.grantTypes], scopes: [...client.scopes] },
    oneTimeSecret,
  };
}

export async function rotateOAuthClientSecret(id: string): Promise<OAuthClientSecretResult> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(
      `/admin/system/oauth-clients/${encodeURIComponent(id)}/rotate-secret`,
      { method: 'POST', body: '{}' }
    );
    const d = res.data || {};
    const clientRaw = (d.client && typeof d.client === 'object' ? d.client : d) as Record<string, unknown>;
    return {
      client: normalizeOAuthClient(clientRaw),
      oneTimeSecret: String(d.oneTimeSecret || ''),
    };
  }

  const target = mockOAuthClients.find((c) => c.id === id);
  if (!target) throw new Error('客户端不存在');
  const prevMask = target.clientSecretMasked;
  const oneTimeSecret = generateRandomSecret('za_sec_');
  const updated: OAuthClientItem = {
    ...target,
    clientSecretMasked: maskSecret(oneTimeSecret),
    updatedAt: getTodayStr(),
  };
  mockOAuthClients = mockOAuthClients.map((c) => (c.id === id ? updated : c));
  appendMockAuditLog({
    module: '开放接口',
    action: '重置客户端密钥',
    target: `${updated.name} (${updated.clientId})`,
    detail: `已重新签发客户端 ${updated.clientId} 密钥，旧密钥立即作废。`,
    beforeData: { clientId: updated.clientId, secretFingerprint: prevMask },
    afterData: { clientId: updated.clientId, secretFingerprint: updated.clientSecretMasked },
  });
  return {
    client: { ...updated, grantTypes: [...updated.grantTypes], scopes: [...updated.scopes] },
    oneTimeSecret,
  };
}

export async function deleteOAuthClient(id: string): Promise<void> {
  if (API_MODE === 'remote') {
    await request<null>(`/admin/system/oauth-clients/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return;
  }
  const target = mockOAuthClients.find((c) => c.id === id);
  if (!target) return;
  mockOAuthClients = mockOAuthClients.filter((c) => c.id !== id);
  appendMockAuditLog({
    module: '开放接口',
    action: '删除 OAuth2 客户端',
    target: `${target.name} (${target.clientId})`,
    detail: `已注销开放接口客户端 ${target.clientId}。`,
    beforeData: { clientId: target.clientId, grantTypes: target.grantTypes },
    afterData: null,
  });
}

/* ============================================================================
 * 5. 防篡改审计日志 & 登录日志 API
 * ========================================================================== */

export function verifyAuditLogsChain(records: AuditLogRecord[]): {
  records: AuditLogRecord[];
  summary: AuditChainSummary;
} {
  const ordered = [...records].sort((a, b) => a.seqNo - b.seqNo);
  let expectedPrev = GENESIS_HASH;
  let verifiedCount = 0;

  const verifiedOrdered = ordered.map((rec) => {
    const recomputed = computeAuditBlockHash(rec);
    const linkOk = rec.prevHash === expectedPrev && rec.currHash === recomputed;
    if (linkOk) verifiedCount += 1;
    expectedPrev = rec.currHash;
    return { ...rec, hashVerified: linkOk };
  });

  const headHash = verifiedOrdered[verifiedOrdered.length - 1]?.currHash || GENESIS_HASH;
  return {
    records: verifiedOrdered.reverse(),
    summary: {
      total: verifiedOrdered.length,
      verifiedCount,
      brokenCount: verifiedOrdered.length - verifiedCount,
      allValid: verifiedCount === verifiedOrdered.length,
      headHash,
      checkedAt: getNowDateTimeStr(),
    },
  };
}

const KNOWN_ACCOUNT_DISPLAY_NAMES: Record<string, string> = {
  admin: '向望俊',
  xiangwangjun: '向望俊',
  chenzy: '陈志远',
  wanghy: '王海洋',
  fangm: '方明',
  lijh: '李嘉豪',
  lijiahao: '李嘉豪',
  wusq: '吴思琪',
  wusiqi: '吴思琪',
  sunxm: '孙晓梅',
  zhaojianguo: '赵建国',
};

const KNOWN_DEPT_DISPLAY_NAMES: Record<string, string> = {
  'dept:office': '龙讯智算',
  'dept:sales-1': '销售一部',
  'dept:presales': '售前部',
  'dept:finance': '财务部',
};

const KNOWN_ROLE_DISPLAY_NAMES: Record<string, string> = {
  'role:admin': '总经理',
  'role:director': '销售总监',
  'role:sales': '销售职员',
  'role:presales': '售前职员',
  'role:delivery': '售后职员',
  'role:finance': '财务职员',
  'role:business-finance': '商务职员',
};

const KNOWN_POST_DISPLAY_NAMES: Record<string, string> = {
  'post:post_gm': '总经理',
  'post:post_admin': '系统管理员',
  'post:post_sales_director': '销售总监',
  'post:post_sales_ka': '高级客户经理',
  'post:post_sales': '客户经理',
  'post:post_presales': '售前架构师',
  'post:post_delivery': '交付工程师',
  'post:post_service': '售后工程师',
  'post:post_finance': '商务财务主管',
  'post:post_business': '商务财务专员',
};

const KNOWN_CONFIG_DISPLAY_NAMES: Record<string, string> = {
  'security.watermark.enabled': '系统参数 · 防泄密暗水印开关',
  'security.session.timeout_minutes': '系统参数 · 会话超时时长',
  'security.password.min_length': '系统参数 · 密码最小长度',
  'security.login.lock_threshold': '系统参数 · 登录错误锁定阈值',
  'ai.default_model': '系统参数 · 默认 AI 模型',
  'ai.embedding_model': '系统参数 · 知识库向量模型',
  'workflow.default_timeout_hours': '系统参数 · 默认审批时限',
  'workflow.default_sla_hours': '系统参数 · 默认审批时限',
  'workflow.auto_remind_enabled': '系统参数 · 审批自动催办',
  'commerce.contract.prefix': '系统参数 · 销售合同编号前缀',
  'consign.kcp.required_grades': '系统参数 · KCP 必填级别',
  'sales.margin.redline_pct': '系统参数 · 销售报价毛利红线',
  'sales.pool.recycle_days': '系统参数 · 公海回收天数',
  'operation.renewal.notice_days': '系统参数 · 续费提醒天数',
  'company.name': '系统参数 · 企业名称',
  'system.company_name': '系统参数 · 企业名称',
};

function resolveAccountDisplayName(value: string): string {
  const key = value.trim().toLowerCase().replace(/^user:/, '');
  return KNOWN_ACCOUNT_DISPLAY_NAMES[key] || '';
}

export const AUDIT_MODULE_LABELS: Record<string, string> = {
  depts: '组织架构',
  users: '组织架构',
  org: '组织架构',
  roles: '组织角色',
  posts: '岗位管理',
  menus: '菜单管理',
  configs: '参数配置',
  dictionaries: '数据字典',
  'dictionary-items': '数据字典',
  settings: '系统设置',
  system: '系统设置',
  admins: '管理员授权',
  auth: '统一认证',
  'oauth-clients': '开放接口',
  'external-configs': '外部对接',
  customer: '客户渠道',
  customers: '客户渠道',
  assetchannel: '渠道资产',
  channel: '渠道资产',
  sales: '销售管理',
  commerce: '商务管理',
  contract: '商务管理',
  delivery: '交付管理',
  project: '交付管理',
  serviceticket: '工单服务',
  ticket: '工单服务',
  operation: '续费经营',
  renewal: '续费经营',
  kpi: '经营分析',
  analytics: '经营分析',
  synergy: '协同办公',
  workflow: '流程审批',
  methodology: '销售方法论',
  ai: 'AI 助理',
  integration: '外部对接',
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  create: '新增记录',
  update: '更新配置',
  delete: '删除记录',
  remove: '删除记录',
  seal: '电子签章',
  urge: '合同催办',
  'daily-report.review': '日报批复',
  'daily_report.review': '日报批复',
  'daily-report.create': '提交日报',
  'daily_report.create': '提交日报',
  'daily-report.update': '更新日报',
  'daily_report.update': '更新日报',
  approve: '审批通过',
  reject: '审批驳回',
  return: '审批退回',
  submit: '提交审批',
  cancel: '撤回申请',
  resign: '离职交接',
  handover: '资产交接',
  'reset-password': '重置密码',
  'reset_password': '重置密码',
  members: '分配角色成员',
  'rotate-secret': '重置客户端密钥',
  'rotate_secret': '重置客户端密钥',
  'settings.update': '保存系统设置',
  'methodology.update': '更新销售方法论',
  calibrate: '校准经营指标',
  claim: '认领公海客户',
  review: '审批复核',
  contact: '维护客户联系人',
  'iron-triangle': '调整铁三角成员',
  'iron_triangle': '调整铁三角成员',
  advance: '推进项目阶段',
  'renewals.generate': '生成续费机会',
  'renewals.confirm_win': '确认续费赢单',
  'renewals.confirm-win': '确认续费赢单',
  'renewals.update': '更新续费记录',
  'brand.convert': '品牌线索转化',
  'customer.create': '新建客户商机',
  'customer.stage': '推进客户阶段',
  'channel.follow': '记录渠道跟进',
  'channel.handover': '渠道资产交接',
  'channel.export': '导出渠道数据',
  export: '导出数据',
  import: '导入数据',
  login: '账号登录',
  logout: '退出登录',
  kick: '强制下线',
  enable: '启用配置',
  disable: '停用配置',
  sync: '数据同步',
  publish: '发布配置',
  assign: '指派负责人',
  transfer: '移交记录',
  close: '关闭单据',
  reopen: '重新开启',
  'delivery.checklist': '交付检查卡核验',
  checklist: '交付检查卡核验',
  'delivery.kcp': '交付里程碑推进',
  kcp: '交付里程碑推进',
  comment: '添加批注',
  upload: '上传附件',
  download: '下载文件',
};

const AUDIT_ACTION_NOUNS: Record<string, string> = {
  'daily-report': '日报',
  'daily_report': '日报',
  report: '报表',
  settings: '系统设置',
  setting: '系统设置',
  contract: '合同',
  seal: '签章',
  order: '单据',
  ticket: '工单',
  'service-ticket': '工单',
  project: '项目',
  customer: '客户',
  channel: '渠道',
  user: '成员',
  role: '角色',
  dept: '部门',
  dict: '数据字典',
  dictionary: '数据字典',
  renewal: '续费',
  renewals: '续费',
  opportunity: '商机',
  workflow: '流程',
  invoice: '开票',
  payment: '回款',
  methodology: '方法论',
};

const AUDIT_ACTION_VERBS: Record<string, string> = {
  create: '新增',
  add: '新增',
  update: '更新',
  edit: '编辑',
  save: '保存',
  delete: '删除',
  remove: '删除',
  review: '批复',
  approve: '审批通过',
  reject: '审批驳回',
  seal: '电子签章',
  urge: '催办',
  handover: '资产交接',
  resign: '离职交接',
  export: '导出',
  import: '导入',
  sync: '同步',
  assign: '指派',
  close: '关闭',
  cancel: '撤回',
  submit: '提交',
  advance: '推进',
  convert: '转化',
  calibrate: '校准',
  follow: '跟进',
};

function hasChinese(text: string): boolean {
  return /[\u4e00-\u9fa5]/.test(text);
}

function formatAuditModule(rawModule: string): string {
  const trimmed = rawModule.trim();
  if (!trimmed) return '系统治理';
  const lower = trimmed.toLowerCase();
  if (AUDIT_MODULE_LABELS[lower]) return AUDIT_MODULE_LABELS[lower];
  if (hasChinese(trimmed)) return trimmed;
  return '系统治理';
}

function formatAuditAction(rawAction: string, rawModule: string, moduleLabel: string): string {
  const trimmed = rawAction.trim();
  if (!trimmed) return '业务操作';
  if (hasChinese(trimmed)) return trimmed;

  const lower = trimmed.toLowerCase();
  const hyphenated = lower.replace(/_/g, '-');
  const modLower = rawModule.trim().toLowerCase();

  // 1. 模块限定精确匹配（如 settings + update -> 保存系统设置）
  const scopedKey = `${modLower}.${lower}`;
  const scopedHyphenKey = `${modLower}.${hyphenated}`;
  if (AUDIT_ACTION_LABELS[scopedKey]) return AUDIT_ACTION_LABELS[scopedKey];
  if (AUDIT_ACTION_LABELS[scopedHyphenKey]) return AUDIT_ACTION_LABELS[scopedHyphenKey];

  // 2. 动作直接匹配
  if (AUDIT_ACTION_LABELS[lower]) return AUDIT_ACTION_LABELS[lower];
  if (AUDIT_ACTION_LABELS[hyphenated]) return AUDIT_ACTION_LABELS[hyphenated];

  // 3. HTTP 方法 + 路径格式兜底（如 POST /api/v1/service-tickets/:id/close）
  const httpMatch = /^(GET|POST|PUT|PATCH|DELETE)\s+(\S+)$/i.exec(trimmed);
  if (httpMatch) {
    const method = httpMatch[1].toUpperCase();
    const path = httpMatch[2].toLowerCase();
    if (path.includes('seal')) return '电子签章';
    if (path.includes('review')) return '审批批复';
    if (path.includes('approve')) return '审批通过';
    if (path.includes('reject')) return '审批驳回';
    if (path.includes('close')) return '关闭单据';
    if (path.includes('assign')) return '指派处理人';
    if (path.includes('handover')) return '资产交接';
    if (path.includes('comment') || path.includes('reply')) return '工单回复';
    if (method === 'POST') return `新增${moduleLabel}记录`;
    if (method === 'PUT' || method === 'PATCH') return `更新${moduleLabel}记录`;
    if (method === 'DELETE') return `删除${moduleLabel}记录`;
  }

  // 4. 点分/下划线复合动作拆解兜底
  const dotParts = lower.split('.').filter(Boolean);
  if (dotParts.length >= 2) {
    const nounRaw = dotParts[0];
    const verbRaw = dotParts[dotParts.length - 1];
    const noun = AUDIT_ACTION_NOUNS[nounRaw] || AUDIT_ACTION_NOUNS[nounRaw.replace(/_/g, '-')];
    const verb = AUDIT_ACTION_VERBS[verbRaw] || AUDIT_ACTION_VERBS[verbRaw.replace(/_/g, '-')];
    if (noun && verb) return `${verb}${noun}`;
    if (verb) return `${verb}${moduleLabel}`;
  }

  const tokens = hyphenated.split('-').filter(Boolean);
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const verb = AUDIT_ACTION_VERBS[tokens[i]];
    if (verb) {
      const nounToken = tokens.slice(0, i).join('-');
      const noun = AUDIT_ACTION_NOUNS[nounToken];
      return noun ? `${verb}${noun}` : `${verb}${moduleLabel}`;
    }
  }

  return `${moduleLabel}操作`;
}

function pickReadableString(obj: Record<string, unknown> | null, keys: string[]): string {
  if (!obj) return '';
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

function isOpaqueInternalId(val: string): boolean {
  const s = val.trim();
  if (!s || s === '-') return true;
  if (/^\d+$/.test(s)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return true;
  if (
    /^(?:menu|post|role|user|dept|config|dict|org|admin|oauth|client|sys_settings|settings|ext|external):[^\s]+$/i.test(
      s
    )
  ) {
    return true;
  }
  if (/^[a-z][a-z0-9_-]*(?:\.[a-z0-9_-]+)+$/i.test(s)) return true;
  if (/^[a-z]{1,12}\d*[-_:][a-z0-9_.:-]{1,64}$/i.test(s)) return true;
  return false;
}

function formatAuditTarget(
  rawTarget: string,
  rawModule: string,
  rawAction: string,
  moduleLabel: string,
  actionLabel: string,
  detailStr: string,
  beforeData: Record<string, unknown> | null,
  afterData: Record<string, unknown> | null
): string {
  const trimmed = rawTarget.trim();
  if (trimmed && hasChinese(trimmed)) return trimmed;

  const lower = trimmed.toLowerCase();
  const actionLower = rawAction.trim().toLowerCase();
  const modLower = rawModule.trim().toLowerCase();

  // 1. 系统预置对象标识友好转换
  if (lower === 'sys_settings:1' || lower === 'settings:1' || (modLower === 'settings' && lower === '1')) {
    return '企业基础与安全策略配置';
  }
  if (lower === 'org:baseline') return '组织架构与 20 项标准角色基线';
  if (lower === 'dict:catalog') return '全量标准业务数据字典目录';
  if (lower === 'admin:super') return '系统超级管理员授权';

  if (lower.startsWith('config:')) {
    const configKey = lower.slice('config:'.length).trim();
    if (KNOWN_CONFIG_DISPLAY_NAMES[configKey]) {
      return KNOWN_CONFIG_DISPLAY_NAMES[configKey];
    }
    const cfgName =
      pickReadableString(afterData, ['configName', 'name', 'title']) ||
      pickReadableString(beforeData, ['configName', 'name', 'title']);
    if (cfgName && hasChinese(cfgName)) {
      return `系统参数 · ${cfgName}`;
    }
    return '系统参数配置';
  }
  if (KNOWN_CONFIG_DISPLAY_NAMES[lower]) {
    return KNOWN_CONFIG_DISPLAY_NAMES[lower];
  }

  if (lower.startsWith('menu:')) {
    const mTitle =
      pickReadableString(afterData, ['title', 'name']) ||
      pickReadableString(beforeData, ['title', 'name']);
    return mTitle && hasChinese(mTitle) ? `系统菜单 · ${mTitle}` : '系统菜单配置';
  }
  if (lower.startsWith('post:')) {
    const pName =
      KNOWN_POST_DISPLAY_NAMES[lower] ||
      pickReadableString(afterData, ['name', 'title']) ||
      pickReadableString(beforeData, ['name', 'title']);
    return pName && hasChinese(pName) ? `岗位体系 · ${pName}` : '岗位体系配置';
  }
  if (lower.startsWith('user:')) {
    const disp =
      resolveAccountDisplayName(lower) ||
      pickReadableString(afterData, ['name', 'realName', 'displayName']) ||
      pickReadableString(beforeData, ['name', 'realName', 'displayName']);
    return disp && hasChinese(disp) ? `员工档案 · ${disp}` : '员工档案记录';
  }
  if (lower.startsWith('dept:')) {
    const dName = KNOWN_DEPT_DISPLAY_NAMES[lower] || pickReadableString(afterData, ['name']) || pickReadableString(beforeData, ['name']);
    return dName ? `组织部门 · ${dName}` : '组织部门节点';
  }
  if (lower.startsWith('role:')) {
    const rName = KNOWN_ROLE_DISPLAY_NAMES[lower] || pickReadableString(afterData, ['name']) || pickReadableString(beforeData, ['name']);
    return rName ? `组织角色 · ${rName}` : '组织角色配置';
  }

  // 2. 从变更上下文提取业务可读标题/单号/归属人
  const titleFromData =
    pickReadableString(afterData, [
      'contractName',
      'projectName',
      'customerName',
      'title',
      'name',
      'label',
      'companyName',
      'clientName',
      'summary',
    ]) ||
    pickReadableString(beforeData, [
      'contractName',
      'projectName',
      'customerName',
      'title',
      'name',
      'label',
      'companyName',
      'clientName',
      'summary',
    ]);
  const codeFromData =
    pickReadableString(afterData, ['contractNo', 'orderNo', 'ticketNo', 'code', 'clientId']) ||
    pickReadableString(beforeData, ['contractNo', 'orderNo', 'ticketNo', 'code', 'clientId']);
  const ownerId =
    pickReadableString(afterData, ['ownerName', 'ownerId', 'userName', 'username']) ||
    pickReadableString(beforeData, ['ownerName', 'ownerId', 'userName', 'username']);
  const ownerDisplay = ownerId
    ? hasChinese(ownerId)
      ? ownerId
      : resolveAccountDisplayName(ownerId)
    : '';

  if (actionLower.includes('daily-report') || actionLower.includes('daily_report') || /^dr[-_]/i.test(trimmed)) {
    if (titleFromData && hasChinese(titleFromData)) return titleFromData;
    return ownerDisplay ? `工作日报 · ${ownerDisplay}` : '员工工作日报审阅单';
  }

  if (actionLower === 'seal' || /^sc\d*[-_]/i.test(trimmed)) {
    if (titleFromData && codeFromData) return `${codeFromData} · ${titleFromData}`;
    if (titleFromData) return `销售合同签章 · ${titleFromData}`;
    if (codeFromData) return `销售合同签章单 · ${codeFromData}`;
    return '销售合同电子签章单';
  }

  if (actionLower === 'methodology.update') {
    const ver = afterData?.version;
    return ver !== undefined ? `销售方法论配置 (v${String(ver)})` : '销售方法论配置';
  }

  if (titleFromData && codeFromData && titleFromData !== codeFromData) {
    return `${titleFromData} (${codeFromData})`;
  }
  if (titleFromData && hasChinese(titleFromData)) {
    return titleFromData;
  }

  // 3. 常见内部短 ID 前缀语义映射
  if (/^(po|prj|dlv|del)[-_:]?/i.test(trimmed) && /^(po|prj|dlv|del)[-_:]/.test(trimmed.toLowerCase())) {
    const suffix = trimmed.replace(/^(po|prj|dlv|del)[-_:]?/i, '');
    return suffix ? `交付项目实施单 (${suffix})` : '交付项目实施单';
  }
  if (/^(tk|wo|st)[-_]/i.test(trimmed)) return '运维服务工单';
  if (/^(opp|lead)[-_]/i.test(trimmed)) return '销售商机记录';
  if (/^(cust|cus)[-_]/i.test(trimmed)) return '客户主数据档案';
  if (/^(wf|proc)[-_]/i.test(trimmed)) return '业务审批流程单';
  if (/^(rn|ren)[-_]/i.test(trimmed)) return '维保续费机会单';
  if (/^(ch|partner)[-_]/i.test(trimmed)) return '渠道伙伴档案';

  // 4. 若 detail 有精炼中文摘要且原 target 是无语义内部短 ID，则优先采用摘要
  if (detailStr && hasChinese(detailStr) && !detailStr.startsWith('{') && isOpaqueInternalId(trimmed)) {
    return detailStr.length > 36 ? `${detailStr.slice(0, 36)}…` : detailStr;
  }

  if (codeFromData) {
    return `${moduleLabel} · ${codeFromData}`;
  }

  if (isOpaqueInternalId(trimmed)) {
    return ownerDisplay ? `${actionLabel} · ${ownerDisplay}` : `${moduleLabel}业务单据`;
  }

  return trimmed;
}

function normalizeAuditLogRecord(raw: Record<string, unknown>): AuditLogRecord {
  const rawModule = String(raw.module || '');
  const rawAction = String(raw.action || '');
  const moduleName = formatAuditModule(rawModule);
  const actionName = formatAuditAction(rawAction, rawModule, moduleName);
  const beforeData =
    raw.beforeData && typeof raw.beforeData === 'object' && !Array.isArray(raw.beforeData)
      ? (raw.beforeData as Record<string, unknown>)
      : null;
  const afterData =
    raw.afterData && typeof raw.afterData === 'object' && !Array.isArray(raw.afterData)
      ? (raw.afterData as Record<string, unknown>)
      : null;
  let detailStr = typeof raw.detail === 'string' ? raw.detail.trim() : '';
  let resolvedBefore = beforeData;
  let resolvedAfter = afterData;
  if (detailStr.startsWith('{')) {
    try {
      const parsed = JSON.parse(detailStr) as Record<string, unknown>;
      if (typeof parsed.summary === 'string' && parsed.summary.trim()) {
        detailStr = parsed.summary.trim();
      } else {
        detailStr = '';
      }
      if (!resolvedBefore && parsed.beforeData && typeof parsed.beforeData === 'object') {
        resolvedBefore = parsed.beforeData as Record<string, unknown>;
      }
      if (!resolvedAfter && parsed.afterData && typeof parsed.afterData === 'object') {
        resolvedAfter = parsed.afterData as Record<string, unknown>;
      }
      if (!resolvedBefore && !resolvedAfter && Object.keys(parsed).length > 0) {
        resolvedAfter = parsed;
      }
    } catch {
      // keep raw detail string
    }
  }
  const configDetailMatch = /^(保存参数|删除参数)\s+([a-z0-9_.:-]+)$/i.exec(detailStr);
  if (configDetailMatch) {
    const verb = configDetailMatch[1];
    const rawCfgKey = configDetailMatch[2].toLowerCase().replace(/^config:/, '');
    const mappedCfg = KNOWN_CONFIG_DISPLAY_NAMES[rawCfgKey];
    const cfgName =
      pickReadableString(resolvedAfter, ['configName', 'name']) ||
      pickReadableString(resolvedBefore, ['configName', 'name']);
    if (mappedCfg) {
      detailStr = `${verb} · ${mappedCfg.replace(/^系统参数\s*·\s*/, '')}`;
    } else if (cfgName && hasChinese(cfgName)) {
      detailStr = `${verb} · ${cfgName}`;
    } else {
      detailStr = `${verb}配置`;
    }
  }
  const rawOperator = String(raw.operator || raw.userName || '').trim();
  const username = String(raw.username || raw.userId || 'system').trim();
  const resolvedOperator =
    (rawOperator && hasChinese(rawOperator) ? rawOperator : '') ||
    resolveAccountDisplayName(rawOperator || username) ||
    rawOperator ||
    '系统';
  const rawTarget = String(raw.target || raw.targetId || '');
  const friendlyTarget = formatAuditTarget(
    rawTarget,
    rawModule,
    rawAction,
    moduleName,
    actionName,
    detailStr,
    resolvedBefore,
    resolvedAfter
  );

  return {
    id: String(raw.id || ''),
    seqNo: typeof raw.seqNo === 'number' ? raw.seqNo : Number(raw.seqNo || 0),
    operator: resolvedOperator,
    username: username || 'system',
    module: moduleName,
    moduleCode: rawModule,
    action: actionName,
    target: friendlyTarget,
    time: formatSafeDateTime(raw.time ?? raw.createdAt, true) || getNowDateTimeStr(),
    ip: String(raw.ip || '127.0.0.1'),
    detail: detailStr === '{}' ? '' : detailStr,
    beforeData: resolvedBefore,
    afterData: resolvedAfter,
    prevHash: String(raw.prevHash || ''),
    currHash: String(raw.currHash || ''),
    hashVerified: typeof raw.hashVerified === 'boolean' ? raw.hashVerified : true,
  };
}

function summarizeUserAgent(ua: string): string {
  if (!ua) return '未知终端';
  let browser = '浏览器';
  if (ua.includes('Edg/')) browser = 'Edge';
  else if (ua.includes('Chrome/')) browser = 'Chrome';
  else if (ua.includes('Firefox/')) browser = 'Firefox';
  else if (ua.includes('Safari/') && !ua.includes('Chrome')) browser = 'Safari';
  else if (ua.toLowerCase().includes('curl')) browser = 'API Client';

  let os = '';
  if (ua.includes('Windows')) os = 'Windows';
  else if (ua.includes('Mac OS X')) os = 'macOS';
  else if (ua.includes('Android')) os = 'Android';
  else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS';
  else if (ua.includes('Linux')) os = 'Linux';
  return os ? `${browser} / ${os}` : ua.length > 42 ? `${ua.slice(0, 40)}…` : ua;
}

function normalizeLoginLogRecord(raw: Record<string, unknown>): LoginLogRecord {
  const ua = String(raw.browser || raw.userAgent || '');
  const ip = String(raw.ip || '127.0.0.1');
  const rawStatus = String(raw.status || '');
  const username = String(raw.username || '').trim();
  const candidateNames = [raw.userName, raw.name, raw.displayName, raw.realName]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean);
  const preferredChinese = candidateNames.find((n) => hasChinese(n));
  const mappedFallback = resolveAccountDisplayName(username);
  const nonIdenticalCandidate = candidateNames.find(
    (n) => n.toLowerCase() !== username.toLowerCase()
  );
  const resolvedName = preferredChinese || mappedFallback || nonIdenticalCandidate || username || '系统用户';
  const source: LoginLogRecord['source'] =
    raw.source === 'PC门户' || raw.source === '移动端' || raw.source === '管理后台'
      ? raw.source
      : /Mobile|Android|iPhone/i.test(ua)
      ? '移动端'
      : username === 'admin'
      ? '管理后台'
      : 'PC门户';
  const isPrivateIp =
    ip === '::1' ||
    ip.startsWith('127.') ||
    ip.startsWith('10.') ||
    ip.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
  return {
    id: String(raw.id || ''),
    name: resolvedName,
    username: username || '-',
    source,
    status: rawStatus === 'success' || rawStatus === '成功' ? '成功' : '失败',
    time: formatSafeDateTime(raw.time ?? raw.createdAt, true) || getNowDateTimeStr(),
    browser: raw.browser ? String(raw.browser) : summarizeUserAgent(ua),
    ip,
    location: String(raw.location || (isPrivateIp ? '内网' : '国内')),
  };
}

function auditParams(query?: AuditLogsQuery) {
  const qs = new URLSearchParams();
  if (query?.startDate) qs.set('startDate', query.startDate);
  if (query?.endDate) qs.set('endDate', query.endDate);
  if (query?.operator?.trim()) qs.set('operator', query.operator.trim());
  if (query?.keyword?.trim()) qs.set('keyword', query.keyword.trim());
  if (query?.module && query.module !== '全部') qs.set('module', query.module);
  return qs;
}

export async function exportAuditLogs(query: AuditLogsQuery): Promise<void> {
  if (API_MODE !== 'remote') {
    const { items } = await listAuditLogs(query);
    exportSafeCsv(
      `安全审计日志_${getTodayStr()}`,
      ['时间', '操作人', '账号', '模块', '动作', '目标对象', '详情', '来源IP', '链哈希', '校验状态'],
      items.map((r) => [
        r.time,
        r.operator,
        r.username,
        r.module,
        r.action,
        r.target,
        r.detail,
        r.ip,
        r.currHash,
        r.hashVerified ? '已校验' : '异常',
      ])
    );
    return;
  }
  const qs = auditParams(query).toString();
  await downloadBlob(`/admin/system/audit-logs/export${qs ? '?' + qs : ''}`, 'audit-logs.csv');
}

export async function listAuditLogs(query?: AuditLogsQuery): Promise<{
  items: AuditLogRecord[];
  summary: AuditChainSummary;
  total?: number;
}> {
  if (API_MODE === 'remote') {
    const qs = auditParams(query);
    qs.set('page', String(query?.page ?? 1));
    qs.set('pageSize', String(query?.pageSize ?? 12));
    const { data } = await request<{
      items: Record<string, unknown>[];
      summary: AuditChainSummary;
      total: number;
    }>(`/admin/system/audit-logs?${qs}`);
    return { items: data.items.map(normalizeAuditLogRecord), summary: data.summary, total: data.total };
  }

  const { records, summary } = verifyAuditLogsChain(mockAuditLogs);
  const filtered = records.filter((rec) => {
    const datePart = rec.time.slice(0, 10);
    if (query?.startDate && datePart < query.startDate) return false;
    if (query?.endDate && datePart > query.endDate) return false;
    if (query?.module && query.module !== '全部' && rec.module !== query.module) return false;
    if (query?.operator?.trim()) {
      const op = query.operator.trim().toLowerCase();
      if (!rec.operator.toLowerCase().includes(op) && !rec.username.toLowerCase().includes(op)) {
        return false;
      }
    }
    if (query?.keyword?.trim()) {
      const kw = query.keyword.trim().toLowerCase();
      return (
        rec.operator.toLowerCase().includes(kw) ||
        rec.username.toLowerCase().includes(kw) ||
        rec.module.toLowerCase().includes(kw) ||
        rec.action.toLowerCase().includes(kw) ||
        rec.target.toLowerCase().includes(kw) ||
        rec.ip.includes(kw)
      );
    }
    return true;
  });

  return { items: filtered, summary };
}

export async function listLoginLogs(query?: LoginLogsQuery): Promise<LoginLogRecord[]> {
  if (API_MODE === 'remote') {
    const qs = new URLSearchParams();
    qs.set('pageSize', '50');
    if (query?.startDate) qs.set('startDate', query.startDate);
    if (query?.endDate) qs.set('endDate', query.endDate);
    if (query?.source) qs.set('source', query.source);
    if (query?.keyword) qs.set('keyword', query.keyword);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await request<Record<string, unknown>[] | { items: Record<string, unknown>[] }>(
      `/auth/login-logs${suffix}`
    );
    const raw = Array.isArray(res.data) ? res.data : res.data?.items || [];
    return raw.map(normalizeLoginLogRecord).filter((l) => {
      const datePart = l.time.slice(0, 10);
      if (query?.startDate && datePart < query.startDate) return false;
      if (query?.endDate && datePart > query.endDate) return false;
      if (query?.source && query.source !== '全部' && l.source !== query.source) return false;
      if (query?.keyword?.trim()) {
        const kw = query.keyword.trim().toLowerCase();
        return (
          l.name.toLowerCase().includes(kw) ||
          l.username.toLowerCase().includes(kw) ||
          l.ip.includes(kw) ||
          l.browser.toLowerCase().includes(kw)
        );
      }
      return true;
    });
  }

  return [...mockLoginLogs]
    .sort((a, b) => b.time.localeCompare(a.time))
    .filter((l) => {
      const datePart = l.time.slice(0, 10);
      if (query?.startDate && datePart < query.startDate) return false;
      if (query?.endDate && datePart > query.endDate) return false;
      if (query?.source && query.source !== '全部' && l.source !== query.source) return false;
      if (query?.keyword?.trim()) {
        const kw = query.keyword.trim().toLowerCase();
        return (
          l.name.toLowerCase().includes(kw) ||
          l.username.toLowerCase().includes(kw) ||
          l.ip.includes(kw) ||
          l.browser.toLowerCase().includes(kw)
        );
      }
      return true;
    });
}

/* ============================================================================
 * 6. 健康探测与阿里云隔离组件运行状态 API（严禁暴露任何明文密码）
 * ========================================================================== */

interface RuntimeMetaOverrides {
  serviceName?: string;
  apiListen?: string;
  webGateway?: string;
  dictionaryCount?: number;
  activeDepts?: number;
  uptime?: string;
  checkedAt?: string;
}

function resolveWebGateway(backendGateway?: string): string {
  if (typeof window !== 'undefined' && window.location?.host) {
    return window.location.host;
  }
  if (backendGateway && backendGateway.trim()) {
    return backendGateway.trim();
  }
  return 'localhost';
}

function buildSanitizedRuntimeFromHealth(
  health: HealthCheckResponse,
  meta?: RuntimeMetaOverrides
): SystemRuntimeSnapshot {
  const checkedAt = meta?.checkedAt || getNowDateTimeStr();
  return {
    version: BRAND_CONFIG.version,
    environment: '生产环境',
    serviceName: meta?.serviceName || health.service || 'zhonganoa-api',
    apiListen: meta?.apiListen || '127.0.0.1:18050',
    webGateway: resolveWebGateway(meta?.webGateway),
    hostOs: 'Ubuntu 24.04.5 LTS',
    hostSpec: '8 vCPU / 14 GiB RAM',
    uptime: meta?.uptime || '持续运行中',
    licensedSeats: 2000,
    activeDepts: typeof meta?.activeDepts === 'number' && meta.activeDepts > 0 ? meta.activeDepts : 15,
    dictionaryCount:
      typeof meta?.dictionaryCount === 'number' && meta.dictionaryCount > 0
        ? meta.dictionaryCount
        : mockDictionaries.length,
    checkedAt,
    components: [
      {
        key: 'postgres',
        name: 'PostgreSQL + pgvector',
        container: 'mop-lan-postgres',
        endpoint: '127.0.0.1:12060',
        isolation: '库 zhonganoa · 账号 zhonganoa_app · pgvector',
        engine: 'PostgreSQL 16',
        status: health.postgres ? 'online' : 'offline',
        latencyMs: health.postgres ? 3 : 0,
      },
      {
        key: 'redis',
        name: 'Redis 缓存与会话锁',
        container: 'mop-lan-redis',
        endpoint: '127.0.0.1:12070',
        isolation: 'DB 6 · 键前缀 zhonganoa:',
        engine: 'Redis 7.4',
        status: health.redis ? 'online' : 'offline',
        latencyMs: health.redis ? 1 : 0,
      },
      {
        key: 'minio',
        name: 'MinIO 对象存储',
        container: 'mop-lan-minio',
        endpoint: '127.0.0.1:19000',
        isolation: '独立桶 zhonganoa-files',
        engine: 'MinIO S3',
        status: health.minio ? 'online' : 'offline',
        latencyMs: health.minio ? 4 : 0,
      },
      {
        key: 'rabbitmq',
        name: 'RabbitMQ 消息队列',
        container: 'mop-lan-rabbitmq',
        endpoint: '127.0.0.1:5673',
        isolation: 'VHost /zhonganoa · 队列 zhonganoa.*',
        engine: 'RabbitMQ AMQP',
        status: health.rabbitmq ? 'online' : 'offline',
        latencyMs: health.rabbitmq ? 2 : 0,
      },
      {
        key: 'embedding',
        name: '本地知识向量服务',
        container: 'mop-kb-embedding.service',
        endpoint: '127.0.0.1:11434',
        isolation: '模型 qwen3-embedding:0.6b',
        engine: 'Embedding API',
        status: health.embedding === false ? 'degraded' : 'online',
        latencyMs: health.embedding === false ? 0 : 18,
      },
    ],
  };
}

export async function getHealthStatus(): Promise<HealthCheckResponse> {
  if (API_MODE === 'remote') {
    const res = await request<HealthCheckResponse>('/health');
    return res.data;
  }
  return {
    status: 'ok',
    service: 'zhonganoa-api',
    postgres: true,
    redis: true,
    minio: true,
    rabbitmq: true,
    embedding: true,
    time: new Date().toISOString(),
  };
}

export async function getSystemRuntime(): Promise<SystemRuntimeSnapshot> {
  if (API_MODE === 'mock') return buildSanitizedRuntimeFromHealth(await getHealthStatus());

  const { data } = await request<SystemRuntimeSnapshot & HealthCheckResponse>('/admin/system/runtime');
  const names: Record<RuntimeComponentStatus['key'], string> = {
    postgres: 'PostgreSQL',
    redis: 'Redis 缓存与会话锁',
    minio: 'MinIO 对象存储',
    rabbitmq: 'RabbitMQ 消息队列',
    embedding: '本地知识向量服务',
  };
  // 当前服务只返回各组件的可用状态，不提供逐项延迟或授权席位。
  const keys = Object.keys(names) as RuntimeComponentStatus['key'][];
  return {
    ...data,
    webGateway: resolveWebGateway(data.webGateway),
    components: data.components ?? keys.map(key => ({
      key, name: names[key], status: data[key] === true ? 'online' : 'degraded',
    })),
  };
}

/* ============================================================================
 * 7. 外部应用对接配置 API（供 ExternalConfigPage 使用）
 * ========================================================================== */

export async function listExternalIntegrations(): Promise<ExternalIntegrationItem[]> {
  if (API_MODE === 'remote') {
    const { data } = await request<ExternalIntegrationItem[]>('/admin/system/external-configs');
    return data;
  }
  return mockExternalIntegrations.map((i) => ({ ...i }));
}

export async function saveExternalIntegration(
  payload: SaveExternalIntegrationPayload
): Promise<ExternalIntegrationItem> {
  if (API_MODE === 'remote') {
    const method = payload.id ? 'PUT' : 'POST';
    const path = payload.id
      ? `/admin/system/external-configs/${encodeURIComponent(payload.id)}`
      : '/admin/system/external-configs';
    const res = await request<ExternalIntegrationItem>(path, {
      method,
      body: JSON.stringify(payload),
    });
    return res.data;
  }

  const existing = payload.id
    ? mockExternalIntegrations.find((i) => i.id === payload.id)
    : undefined;

  const saved: ExternalIntegrationItem = {
    id: existing?.id || `ext-${Date.now()}`,
    code: payload.code.trim(),
    name: payload.name.trim(),
    provider: payload.provider.trim(),
    serviceType: payload.serviceType,
    authType: payload.authType,
    endpoint: payload.endpoint.trim(),
    apiKeyMasked: payload.apiKeyPlain?.trim()
      ? maskSecret(payload.apiKeyPlain)
      : existing?.apiKeyMasked || 'key_••••0000',
    apiSecretMasked: payload.apiSecretPlain?.trim()
      ? '••••••••••••••••'
      : existing?.apiSecretMasked || '••••••••••••••••',
    enabled: payload.enabled,
    latencyMs: existing?.latencyMs ?? 0,
    lastTestedAt: existing?.lastTestedAt || '尚未测试',
    remark: payload.remark?.trim() || '',
  };

  if (existing) {
    mockExternalIntegrations = mockExternalIntegrations.map((i) => (i.id === existing.id ? saved : i));
  } else {
    mockExternalIntegrations = [saved, ...mockExternalIntegrations];
  }

  appendMockAuditLog({
    module: '外部对接',
    action: existing ? '更新外部服务配置' : '新增外部服务配置',
    target: `${saved.name} (${saved.code})`,
    detail: `${existing ? '更新' : '新增'}外部服务 ${saved.name}，启用状态：${saved.enabled ? '启用' : '停用'}。`,
    beforeData: existing ? { code: existing.code, endpoint: existing.endpoint, enabled: existing.enabled } : null,
    afterData: { code: saved.code, endpoint: saved.endpoint, enabled: saved.enabled },
  });

  return { ...saved };
}

export async function testExternalIntegration(
  id: string
): Promise<{ item: ExternalIntegrationItem; ok: boolean; latencyMs: number }> {
  if (API_MODE === 'remote') {
    const res = await request<{ item: ExternalIntegrationItem; ok: boolean; latencyMs: number }>(
      `/admin/system/external-configs/${encodeURIComponent(id)}/test`,
      { method: 'POST' }
    );
    if (res.data?.ok !== true) throw new Error('连接测试失败');
    return res.data;
  }

  const target = mockExternalIntegrations.find((i) => i.id === id);
  if (!target) throw new Error('服务配置不存在');
  const latencyMs = Math.max(12, Math.min(95, (target.latencyMs || 36) + (Date.now() % 11) - 5));
  const updated: ExternalIntegrationItem = {
    ...target,
    latencyMs,
    lastTestedAt: getNowDateTimeStr(),
  };
  mockExternalIntegrations = mockExternalIntegrations.map((i) => (i.id === id ? updated : i));
  return { item: { ...updated }, ok: true, latencyMs };
}

export async function resetExternalIntegrationSecret(
  id: string
): Promise<{ item: ExternalIntegrationItem; oneTimeSecret: string }> {
  if (API_MODE === 'remote') {
    const res = await request<{ item: ExternalIntegrationItem; oneTimeSecret: string }>(
      `/admin/system/external-configs/${encodeURIComponent(id)}/reset-secret`,
      { method: 'POST' }
    );
    return res.data;
  }

  const target = mockExternalIntegrations.find((i) => i.id === id);
  if (!target) throw new Error('服务配置不存在');
  const oneTimeSecret = generateRandomSecret('ext_sec_');
  const updated: ExternalIntegrationItem = {
    ...target,
    apiSecretMasked: maskSecret(oneTimeSecret),
  };
  mockExternalIntegrations = mockExternalIntegrations.map((i) => (i.id === id ? updated : i));
  appendMockAuditLog({
    module: '外部对接',
    action: '重置服务密钥',
    target: `${updated.name} (${updated.code})`,
    detail: `重新生成了外部对接 ${updated.name} 的签名密钥。`,
    beforeData: { code: updated.code, secretFingerprint: target.apiSecretMasked },
    afterData: { code: updated.code, secretFingerprint: updated.apiSecretMasked },
  });
  return { item: { ...updated }, oneTimeSecret };
}
