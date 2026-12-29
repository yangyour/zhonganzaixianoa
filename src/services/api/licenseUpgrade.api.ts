import { IS_ECP, PRODUCT_LINE } from '@/config/productLine';
import { API_MODE, GO_API_ENDPOINTS, request } from '@/services/http';
import type { LicenseDegradationStage, LicenseEditionCode, LicenseStatus, LocalUpdateStatus, LocalUpgradeHistoryItem } from '@/types/oa';
import { notifyLicenseStatusChanged, setGlobalLicenseStage } from '@/utils/orgModeStore';

const LICENSE_KEY = `zhonganoa_${PRODUCT_LINE}_license_state_v1`;
const UPDATE_KEY = `zhonganoa_${PRODUCT_LINE}_local_upgrade_v1`;

export const LICENSE_EDITION_LABELS: Record<LicenseEditionCode, string> = IS_ECP
  ? {
      basic: 'ECP 基础版',
      elite: 'ECP 精英版',
      pro: 'ECP 专业版',
      enterprise: 'ECP 旗舰版',
      distributor: 'ECP 旗舰版',
    }
  : {
      basic: 'DMP 基础版',
      elite: 'DMP 精英版',
      pro: 'DMP 专业版',
      enterprise: 'DMP 旗舰版',
      distributor: 'DMP 总代旗舰版',
    };

export interface DemoLicensePreset { code: string; label: string; tag: string; stage: LicenseDegradationStage; }

export const DEMO_LICENSE_PRESETS: DemoLicensePreset[] = [
  ...(IS_ECP
    ? [{ code: 'ZAOA-ENTERPRISE-2027', label: 'ECP 旗舰版 · 年度全速', tag: '全速', stage: 0 as LicenseDegradationStage }]
    : [{ code: 'ZAOA-DISTRIBUTOR-2027', label: 'DMP 总代旗舰版 · 年度全速', tag: '全速', stage: 0 as LicenseDegradationStage }]),
  { code: 'ZAOA-PRO-2027-ANNUAL', label: IS_ECP ? 'ECP 专业版 · 年度续费' : 'DMP 专业版 · 年度续费', tag: '全速', stage: 0 },
  { code: 'ZAOA-EMERGENCY-7D', label: '7 天临时应急解锁', tag: '临期', stage: 1 },
  { code: 'ZAOA-EXPIRING-12D', label: '临期提醒 · 剩余 12 天', tag: '临期', stage: 1 },
  { code: 'ZAOA-EXPIRED-5D', label: '逾期 5 天 · 轻度降速', tag: '轻降速', stage: 2 },
  { code: 'ZAOA-EXPIRED-20D', label: '逾期 20 天 · 导出受限', tag: '导出受限', stage: 3 },
  { code: 'ZAOA-EXPIRED-70D', label: '逾期 70 天 · 保底查阅', tag: '保底只读', stage: 4 },
];

const EDITION_RANK: Record<LicenseEditionCode, number> = {
  basic: 1,
  elite: 2,
  pro: 3,
  enterprise: 4,
  distributor: 5,
};

export interface LicenseStageMeta { stage: LicenseDegradationStage; label: string; speedLabel: string; badgeStatus: string; summary: string; }

const STAGE_META_MAP: Record<LicenseDegradationStage, LicenseStageMeta> = {
  0: { stage: 0, label: '正常全速', speedLabel: '全速响应 · 全部功能可用', badgeStatus: '生效中', summary: '年度授权有效，各项业务与导出正常运行' },
  1: { stage: 1, label: '临期提醒', speedLabel: '全速响应 · 建议提前续期', badgeStatus: '即将到期', summary: '距授权到期不足 30 天，当前使用不受限制' },
  2: { stage: 2, label: '轻度降速', speedLabel: '响应延迟 1.5s · 日常操作可用', badgeStatus: '已逾期', summary: '授权逾期 1–15 天，激活新授权码立即恢复全速' },
  3: { stage: 3, label: '深度降速', speedLabel: '响应延迟 4.0s · 暂缓批量导出', badgeStatus: '高风险', summary: '授权逾期 16–60 天，已暂缓批量导出与云端升级' },
  4: { stage: 4, label: '保底查阅', speedLabel: '响应延迟 5.0s · 历史数据可查', badgeStatus: '已到期', summary: '授权逾期超 60 天，历史查询与在途审批不受影响' },
};

export const getLicenseStageMeta = (stage: LicenseDegradationStage): LicenseStageMeta => STAGE_META_MAP[stage];

const STAGE_DEFAULTS: Record<LicenseDegradationStage, [number, number, boolean, boolean, boolean]> = {
  0: [365, 0, true, true, true],
  1: [12, 0, true, true, true],
  2: [-5, 1500, true, true, false],
  3: [-20, 4000, false, true, false],
  4: [-70, 5000, false, false, false],
};

const addDaysIso = (offset: number) => new Date(Date.now() + offset * 86400_000).toISOString().slice(0, 10);
const nowStr = () => new Date().toISOString().slice(0, 16).replace('T', ' ');

function applyStage(base: LicenseStatus, stage: LicenseDegradationStage, patch: Partial<LicenseStatus> = {}): LicenseStatus {
  const [rem, delay, exp, createDoc, cloud] = STAGE_DEFAULTS[stage];
  const remainingDays = patch.remainingDays ?? rem;
  const editionId = patch.editionId ?? base.editionId;
  return {
    ...base, degradationStage: stage, remainingDays, throttleDelayMs: delay, allowBatchExport: exp,
    allowCreatePrimaryDoc: createDoc, allowCloudUpgrade: cloud, ...patch, editionId,
    editionName: LICENSE_EDITION_LABELS[editionId] || '总代旗舰版',
    expiresAt: patch.expiresAt ?? addDaysIso(remainingDays), updatedAt: nowStr(),
  };
}

const defaultLicense = (): LicenseStatus =>
  IS_ECP
    ? {
        licenseId: 'LIC-2026-ECP-0891',
        customerName: '龙讯智算科技有限公司',
        instanceFingerprint: 'ECP-HW-7A2C-4E19-66D3',
        editionId: 'enterprise',
        editionName: 'ECP 旗舰版',
        maxSeats: 100,
        activeSeats: 36,
        issuedAt: '2026-01-15',
        expiresAt: addDaysIso(365),
        remainingDays: 365,
        degradationStage: 0,
        throttleDelayMs: 0,
        allowBatchExport: true,
        allowCreatePrimaryDoc: true,
        allowCloudUpgrade: true,
        clockRollbackDetected: false,
        upgradeChannel: 'stable',
        signatureValid: true,
        activatedBy: '向望俊',
        updatedAt: '2026-12-20 09:30',
      }
    : {
        licenseId: 'LIC-2026-DMP-0891',
        customerName: '龙讯智算科技有限公司',
        instanceFingerprint: 'DMP-HW-9F4A-7C2E-88B1',
        editionId: 'distributor',
        editionName: 'DMP 总代旗舰版',
        maxSeats: 200,
        activeSeats: 48,
        issuedAt: '2026-01-15',
        expiresAt: addDaysIso(365),
        remainingDays: 365,
        degradationStage: 0,
        throttleDelayMs: 0,
        allowBatchExport: true,
        allowCreatePrimaryDoc: true,
        allowCloudUpgrade: true,
        clockRollbackDetected: false,
        upgradeChannel: 'stable',
        signatureValid: true,
        activatedBy: '向望俊',
        updatedAt: '2026-12-20 09:30',
      };

const defaultUpdate = (): LocalUpdateStatus =>
  IS_ECP
    ? {
        currentVersion: 'v3.6.2',
        latestVersion: 'v3.8.0',
        currentEdition: 'enterprise',
        targetEdition: 'enterprise',
        hasUpdate: true,
        packageSizeMb: 54.2,
        state: 'IDLE',
        progressPct: 0,
        stepMessage: '新版本升级包已就绪，升级全程自动备份并保留全部历史数据',
        releaseNotes: [
          '优化客户 360°、合同履约与到期续费工作台协同效率',
          '增强 PMP 项目交付与 400 售后工单状态联动体验',
          '优化审批中心响应速度与本地数据自动归档机制',
        ],
        history: [
          { id: 'upg-20261118', fromEdition: 'pro', targetEdition: 'enterprise', fromVersion: 'v3.5.0', targetVersion: 'v3.6.2', licenseId: 'LIC-2026-ECP-0891', state: 'COMPLETED', backupFile: 'backup_ecp_20261118.dump', triggeredBy: '向望俊', createdAt: '2026-11-18 02:15', completedAt: '2026-11-18 02:19', note: '升级至 ECP 旗舰版，历史数据完整保留' },
          { id: 'upg-20260806', fromEdition: 'elite', targetEdition: 'pro', fromVersion: 'v3.3.4', targetVersion: 'v3.5.0', licenseId: 'LIC-2026-PRO-0412', state: 'COMPLETED', backupFile: 'backup_ecp_20260806.dump', triggeredBy: '向望俊', createdAt: '2026-08-06 23:08', completedAt: '2026-08-06 23:11', note: '增开采购财务与交付模块，业务数据零丢失' },
        ],
      }
    : {
        currentVersion: 'v3.6.2',
        latestVersion: 'v3.8.0',
        currentEdition: 'distributor',
        targetEdition: 'distributor',
        hasUpdate: true,
        packageSizeMb: 68.4,
        state: 'IDLE',
        progressPct: 0,
        stepMessage: '新版本升级包已就绪，升级全程自动备份并保留全部历史数据',
        releaseNotes: [
          '新增双组织架构切换、跨组织兼岗与主数据共享配置',
          '升级渠道档案分层树、公海交接与销售借测全流程',
          '优化审批中心响应速度与本地数据自动归档机制',
        ],
        history: [
          { id: 'upg-20261118', fromEdition: 'pro', targetEdition: 'distributor', fromVersion: 'v3.5.0', targetVersion: 'v3.6.2', licenseId: 'LIC-2026-DMP-0891', state: 'COMPLETED', backupFile: 'backup_dmp_20261118.dump', triggeredBy: '向望俊', createdAt: '2026-11-18 02:15', completedAt: '2026-11-18 02:19', note: '升级至 DMP 总代旗舰版，历史数据完整保留' },
          { id: 'upg-20260806', fromEdition: 'elite', targetEdition: 'pro', fromVersion: 'v3.3.4', targetVersion: 'v3.5.0', licenseId: 'LIC-2026-PRO-0412', state: 'COMPLETED', backupFile: 'backup_dmp_20260806.dump', triggeredBy: '向望俊', createdAt: '2026-08-06 23:08', completedAt: '2026-08-06 23:11', note: '增开采购财务与交付模块，业务数据零丢失' },
        ],
      };

function readLicense(): LicenseStatus {
  try {
    const raw = localStorage.getItem(LICENSE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LicenseStatus>;
      if (parsed.licenseId && parsed.editionId) return { ...defaultLicense(), ...parsed };
    }
  } catch { /* ignore */ }
  const seed = defaultLicense();
  writeLicense(seed, false);
  return seed;
}

function writeLicense(s: LicenseStatus, notify = true) {
  try { localStorage.setItem(LICENSE_KEY, JSON.stringify(s)); } catch { /* ignore */ }
  if (notify) {
    notifyLicenseStatusChanged(s.degradationStage);
  } else {
    setGlobalLicenseStage(s.degradationStage);
  }
}

function readUpdate(): LocalUpdateStatus {
  try {
    const raw = localStorage.getItem(UPDATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalUpdateStatus>;
      if (parsed.currentVersion && Array.isArray(parsed.history)) return { ...defaultUpdate(), ...parsed };
    }
  } catch { /* ignore */ }
  const seed = defaultUpdate();
  writeUpdate(seed);
  return seed;
}

const writeUpdate = (u: LocalUpdateStatus) => {
  try { localStorage.setItem(UPDATE_KEY, JSON.stringify(u)); } catch { /* ignore */ }
};

export async function getLicenseStatus(): Promise<LicenseStatus> {
  if (API_MODE === 'remote') {
    const res = await request<LicenseStatus>(GO_API_ENDPOINTS.auth.licenseStatus, { method: 'GET' });
    const editionId: LicenseEditionCode = IS_ECP && res.data.editionId === 'distributor' ? 'enterprise' : res.data.editionId;
    const data = {
      ...res.data,
      editionId,
      editionName: LICENSE_EDITION_LABELS[editionId] || res.data.editionName || '企业版',
    };
    setGlobalLicenseStage(data.degradationStage);
    return data;
  }
  const s = readLicense();
  setGlobalLicenseStage(s.degradationStage);
  return s;
}

export async function activateLicense(
  licenseToken: string
): Promise<{ status: LicenseStatus; upgradedPackageAvailable: boolean; message: string }> {
  const rawToken = licenseToken.trim();
  if (!rawToken) throw new Error('请先输入授权码');
  if (API_MODE === 'remote') {
    const res = await request<{ status?: LicenseStatus; upgradedPackageAvailable?: boolean; message?: string } & Partial<LicenseStatus>>(
      GO_API_ENDPOINTS.auth.licenseActivate,
      { method: 'POST', body: JSON.stringify({ licenseToken: rawToken }) }
    );
    const raw = (res.data?.status || res.data) as LicenseStatus;
    const status = { ...raw, editionName: raw.editionName || LICENSE_EDITION_LABELS[raw.editionId] || '企业版' };
    notifyLicenseStatusChanged(status.degradationStage);
    return { status, upgradedPackageAvailable: Boolean(res.data?.upgradedPackageAvailable), message: res.data?.message || '授权码已激活' };
  }
  const token = rawToken.toUpperCase();
  if (!token.startsWith('ZAOA-') || token.length < 10) throw new Error('授权码格式无效，请核对后重试');

  const cur = readLicense();
  let next: LicenseStatus;
  let upgradedPackageAvailable = false;
  if (token.includes('EXPIRED-70D')) next = applyStage(cur, 4, { licenseId: 'LIC-EXP-70D', remainingDays: -70, clockRollbackDetected: false });
  else if (token.includes('EXPIRED-20D')) next = applyStage(cur, 3, { licenseId: 'LIC-EXP-20D', remainingDays: -20, clockRollbackDetected: false });
  else if (token.includes('EXPIRED-5D')) next = applyStage(cur, 2, { licenseId: 'LIC-EXP-05D', remainingDays: -5, clockRollbackDetected: false });
  else if (token.includes('EXPIRING')) next = applyStage(cur, 1, { licenseId: 'LIC-WARN-12D', remainingDays: 12, clockRollbackDetected: false });
  else if (token.includes('EMERGENCY')) next = applyStage(cur, 1, { licenseId: 'LIC-EMERG-7D', remainingDays: 7, clockRollbackDetected: false });
  else if (token.includes('DISTRIBUTOR')) {
    upgradedPackageAvailable = EDITION_RANK.distributor > EDITION_RANK[cur.editionId];
    next = applyStage(cur, 0, { licenseId: 'LIC-2027-DIST-9001', editionId: 'distributor', maxSeats: 300, remainingDays: 365, clockRollbackDetected: false });
  } else if (token.includes('ENTERPRISE')) {
    upgradedPackageAvailable = EDITION_RANK.enterprise > EDITION_RANK[cur.editionId];
    next = applyStage(cur, 0, { licenseId: 'LIC-2027-ENT-6012', editionId: 'enterprise', maxSeats: 200, remainingDays: 365, clockRollbackDetected: false });
  } else if (token.includes('PRO')) {
    upgradedPackageAvailable = EDITION_RANK.pro > EDITION_RANK[cur.editionId];
    next = applyStage(cur, 0, { licenseId: 'LIC-2027-PRO-3028', editionId: 'pro', maxSeats: 120, remainingDays: 365, clockRollbackDetected: false });
  } else if (token.includes('ELITE')) {
    upgradedPackageAvailable = EDITION_RANK.elite > EDITION_RANK[cur.editionId];
    next = applyStage(cur, 0, { licenseId: 'LIC-2027-ELITE-2010', editionId: 'elite', maxSeats: 50, remainingDays: 365, clockRollbackDetected: false });
  } else if (token.includes('BASIC')) {
    next = applyStage(cur, 0, { licenseId: 'LIC-2027-BASIC-1001', editionId: 'basic', maxSeats: 20, remainingDays: 365, clockRollbackDetected: false });
  } else {
    next = applyStage(cur, 0, { licenseId: `LIC-${Date.now().toString().slice(-6)}`, remainingDays: 365, clockRollbackDetected: false });
  }
  writeLicense(next);
  if (upgradedPackageAvailable) {
    writeUpdate({
      ...readUpdate(),
      targetEdition: next.editionId,
      latestVersion: 'v3.8.0',
      hasUpdate: true,
    });
  }
  return {
    status: next,
    upgradedPackageAvailable,
    message: next.degradationStage === 0 ? `已激活${next.editionName}授权，系统恢复全速运行` : `授权状态已更新为「${getLicenseStageMeta(next.degradationStage).label}」`,
  };
}

export async function switchDemoLicenseStage(stage: LicenseDegradationStage): Promise<LicenseStatus> {
  const next = applyStage(readLicense(), stage);
  writeLicense(next);
  return next;
}

export async function getLocalUpdateStatus(): Promise<LocalUpdateStatus> {
  if (API_MODE === 'remote') {
    const res = await request<LocalUpdateStatus>(GO_API_ENDPOINTS.localUpdate.status, { method: 'GET' });
    return res.data;
  }
  return readUpdate();
}

export async function triggerLocalUpdate(targetEdition?: LicenseEditionCode): Promise<LocalUpdateStatus> {
  if (API_MODE === 'remote') {
    const res = await request<LocalUpdateStatus>(GO_API_ENDPOINTS.localUpdate.trigger, {
      method: 'POST', headers: { 'Idempotency-Key': `upg-${Date.now()}` },
      body: JSON.stringify(targetEdition ? { targetEdition } : {}),
    });
    return res.data;
  }
  const lic = readLicense();
  if (lic.degradationStage > 1) throw new Error('当前授权已逾期，请先激活新授权码后再升级');
  const cur = readUpdate();
  const next: LocalUpdateStatus = {
    ...cur, targetEdition: targetEdition || cur.targetEdition || lic.editionId,
    activeJobId: `upg-${Date.now().toString().slice(-6)}`, state: 'DOWNLOADING', progressPct: 12,
    stepMessage: '正在拉取新版本升级包并校验文件完整性',
    backupFile: `backup_zhonganoa_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.dump`,
  };
  writeUpdate(next);
  return next;
}

export function completeMockLocalUpdate(jobId?: string, targetVersion?: string, targetEdition?: LicenseEditionCode): LocalUpdateStatus {
  const cur = readUpdate();
  const lic = readLicense();
  const version = targetVersion || cur.latestVersion || 'v3.8.0';
  const edition = targetEdition || cur.targetEdition || lic.editionId;
  const at = nowStr();
  const record: LocalUpgradeHistoryItem = {
    id: jobId || `upg-${Date.now().toString().slice(-6)}`, fromEdition: cur.currentEdition, targetEdition: edition,
    fromVersion: cur.currentVersion, targetVersion: version, licenseId: lic.licenseId, state: 'COMPLETED',
    backupFile: cur.backupFile || `backup_zhonganoa_${at.slice(0, 10).replace(/-/g, '')}.dump`,
    triggeredBy: lic.activatedBy || '系统管理员', createdAt: at, completedAt: at, note: '无损覆盖升级完成，历史业务数据全程保留',
  };
  const done: LocalUpdateStatus = {
    ...cur, currentVersion: version, latestVersion: version, currentEdition: edition, targetEdition: edition,
    hasUpdate: false, state: 'COMPLETED', progressPct: 100, stepMessage: '升级完成，历史业务数据完整保留',
    history: [record, ...cur.history.filter((h) => h.id !== record.id)],
  };
  writeUpdate(done);
  notifyLicenseStatusChanged();
  return done;
}

export const licenseUpgradeApi = {
  getLicenseStatus, activateLicense, switchDemoLicenseStage, getLocalUpdateStatus, triggerLocalUpdate, completeMockLocalUpdate,
};
