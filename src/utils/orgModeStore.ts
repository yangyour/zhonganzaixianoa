import { useCallback, useEffect, useState } from 'react';
import { IS_ECP, PRODUCT_LINE } from '@/config/productLine';
import type {
  LicenseDegradationStage,
  OrgMode,
  OrgSharingPolicy,
} from '@/types/oa';

export const ORG_MODE_STORAGE_KEY = `zhonganoa_${PRODUCT_LINE}_active_org_mode_v1`;
export const ORG_SHARING_POLICY_STORAGE_KEY = `zhonganoa_${PRODUCT_LINE}_org_sharing_policy_v1`;
export const LICENSE_STAGE_STORAGE_KEY = `zhonganoa_${PRODUCT_LINE}_license_stage_v1`;
const DUAL_ORG_FEATURE_MIGRATED_KEY = `zhonganoa_${PRODUCT_LINE}_dual_org_feature_init_v1`;
const OA_STATE_STORAGE_KEY = 'zhonganoa_refined_state_v13';

export const ORG_MODE_CHANGED_EVENT = 'oa:org-mode-changed';
export const ORG_SHARING_POLICY_CHANGED_EVENT = 'oa:org-sharing-policy-changed';
export const LICENSE_STATUS_CHANGED_EVENT = 'oa:license-status-changed';
export const OPEN_LOCAL_UPGRADE_MODAL_EVENT = 'oa:open-local-upgrade-modal';
export const OPEN_LICENSE_ACTIVATE_MODAL_EVENT = 'oa:open-license-activate-modal';

export const DEFAULT_ORG_SHARING_POLICY: OrgSharingPolicy = IS_ECP
  ? {
      defaultOrgMode: 'reseller',
      enableDualOrg: false,
      shareProducts: true,
      shareCustomers: true,
      shareSuppliers: true,
      shareKnowledgeBase: true,
      distributorLabel: '总代业务体系',
      resellerLabel: '企业直客体系',
      updatedBy: '系统管理员',
      updatedAt: '2026-12-20 09:30',
    }
  : {
      defaultOrgMode: 'distributor',
      enableDualOrg: true,
      shareProducts: true,
      shareCustomers: true,
      shareSuppliers: true,
      shareKnowledgeBase: true,
      distributorLabel: '总代业务体系',
      resellerLabel: '代理商业务体系',
      updatedBy: '系统管理员',
      updatedAt: '2026-12-20 09:30',
    };

let cachedLicenseStage: LicenseDegradationStage = readStoredLicenseStage();
let dispatchingOrgMode = false;
let dispatchingLicenseStatus = false;

function readStoredLicenseStage(): LicenseDegradationStage {
  try {
    const raw = localStorage.getItem(LICENSE_STAGE_STORAGE_KEY);
    const num = Number(raw);
    if (num === 0 || num === 1 || num === 2 || num === 3 || num === 4) {
      return num;
    }
  } catch {
    // ignore storage errors
  }
  return 0;
}

/**
 * 首次升级至总代双组织版本时，自动为存量旗舰版演示缓存点亮渠道与借测入口；
 * 仅执行一次，后续管理员手动关闭仍保持生效。
 */
export function ensureDualOrgDemoFeatureDefaults(): void {
  if (IS_ECP) return;
  try {
    if (localStorage.getItem(DUAL_ORG_FEATURE_MIGRATED_KEY) === '1') return;
    localStorage.setItem(DUAL_ORG_FEATURE_MIGRATED_KEY, '1');
    const raw = localStorage.getItem(OA_STATE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as {
      editionConfig?: {
        editionId?: string;
        features?: Record<string, boolean>;
      };
    };
    if (
      parsed?.editionConfig &&
      parsed.editionConfig.editionId === 'enterprise' &&
      parsed.editionConfig.features
    ) {
      parsed.editionConfig.features['basics.channel'] = true;
      parsed.editionConfig.features['commerce.loan'] = true;
      localStorage.setItem(OA_STATE_STORAGE_KEY, JSON.stringify(parsed));
    }
  } catch {
    // ignore storage errors
  }
}

export function getCachedOrgSharingPolicy(): OrgSharingPolicy {
  if (IS_ECP) return { ...DEFAULT_ORG_SHARING_POLICY };
  try {
    const raw = localStorage.getItem(ORG_SHARING_POLICY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<OrgSharingPolicy>;
      return {
        ...DEFAULT_ORG_SHARING_POLICY,
        ...parsed,
        defaultOrgMode:
          parsed.defaultOrgMode === 'reseller' ? 'reseller' : 'distributor',
        distributorLabel: parsed.distributorLabel?.trim() || DEFAULT_ORG_SHARING_POLICY.distributorLabel,
        resellerLabel: parsed.resellerLabel?.trim() || DEFAULT_ORG_SHARING_POLICY.resellerLabel,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_ORG_SHARING_POLICY };
}

export function setCachedOrgSharingPolicy(policy: OrgSharingPolicy): void {
  if (IS_ECP) return;
  const normalized: OrgSharingPolicy = {
    ...DEFAULT_ORG_SHARING_POLICY,
    ...policy,
    distributorLabel: policy.distributorLabel?.trim() || DEFAULT_ORG_SHARING_POLICY.distributorLabel,
    resellerLabel: policy.resellerLabel?.trim() || DEFAULT_ORG_SHARING_POLICY.resellerLabel,
  };
  try {
    localStorage.setItem(ORG_SHARING_POLICY_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(ORG_SHARING_POLICY_CHANGED_EVENT, { detail: normalized })
    );
  }
}

export function getActiveOrgMode(): OrgMode {
  if (IS_ECP) return 'reseller';
  try {
    const raw = localStorage.getItem(ORG_MODE_STORAGE_KEY);
    if (raw === 'distributor' || raw === 'reseller') return raw;
  } catch {
    // ignore storage errors
  }
  return getCachedOrgSharingPolicy().defaultOrgMode;
}

export function setActiveOrgMode(
  orgMode: OrgMode,
  detail?: { deptId?: string; deptName?: string; postTitle?: string }
): void {
  const effectiveMode: OrgMode = IS_ECP ? 'reseller' : orgMode;
  try {
    localStorage.setItem(ORG_MODE_STORAGE_KEY, effectiveMode);
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined' && !dispatchingOrgMode) {
    dispatchingOrgMode = true;
    try {
      window.dispatchEvent(
        new CustomEvent(ORG_MODE_CHANGED_EVENT, {
          detail: { orgMode: effectiveMode, ...detail },
        })
      );
    } finally {
      dispatchingOrgMode = false;
    }
  }
}

export function getOrgModeDisplayLabel(
  orgMode: OrgMode,
  policy: OrgSharingPolicy = getCachedOrgSharingPolicy()
): string {
  return orgMode === 'distributor' ? policy.distributorLabel : policy.resellerLabel;
}

export function getGlobalLicenseStage(): LicenseDegradationStage {
  return cachedLicenseStage;
}

export function setGlobalLicenseStage(stage: LicenseDegradationStage): void {
  const changed = cachedLicenseStage !== stage;
  cachedLicenseStage = stage;
  try {
    localStorage.setItem(LICENSE_STAGE_STORAGE_KEY, String(stage));
  } catch {
    // ignore storage errors
  }
  if (changed && typeof window !== 'undefined' && !dispatchingLicenseStatus) {
    dispatchingLicenseStatus = true;
    try {
      window.dispatchEvent(
        new CustomEvent(LICENSE_STATUS_CHANGED_EVENT, { detail: { stage } })
      );
    } finally {
      dispatchingLicenseStatus = false;
    }
  }
}

export function notifyLicenseStatusChanged(stage?: LicenseDegradationStage): void {
  if (stage !== undefined) {
    cachedLicenseStage = stage;
    try {
      localStorage.setItem(LICENSE_STAGE_STORAGE_KEY, String(stage));
    } catch {
      // ignore storage errors
    }
  }
  if (typeof window !== 'undefined' && !dispatchingLicenseStatus) {
    dispatchingLicenseStatus = true;
    try {
      window.dispatchEvent(
        new CustomEvent(LICENSE_STATUS_CHANGED_EVENT, {
          detail: { stage: cachedLicenseStage },
        })
      );
    } finally {
      dispatchingLicenseStatus = false;
    }
  }
}

export function openLocalUpgradeModal(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_LOCAL_UPGRADE_MODAL_EVENT));
  }
}

export function openLicenseActivateModal(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_LICENSE_ACTIVATE_MODAL_EVENT));
  }
}

export function useActiveOrgMode() {
  const [orgMode, setOrgModeState] = useState<OrgMode>(() => getActiveOrgMode());
  const [policy, setPolicyState] = useState<OrgSharingPolicy>(() => getCachedOrgSharingPolicy());

  useEffect(() => {
    const onOrgModeChanged = () => setOrgModeState(getActiveOrgMode());
    const onPolicyChanged = () => setPolicyState(getCachedOrgSharingPolicy());
    window.addEventListener(ORG_MODE_CHANGED_EVENT, onOrgModeChanged);
    window.addEventListener(ORG_SHARING_POLICY_CHANGED_EVENT, onPolicyChanged);
    return () => {
      window.removeEventListener(ORG_MODE_CHANGED_EVENT, onOrgModeChanged);
      window.removeEventListener(ORG_SHARING_POLICY_CHANGED_EVENT, onPolicyChanged);
    };
  }, []);

  const updateOrgMode = useCallback((next: OrgMode) => {
    setActiveOrgMode(next);
  }, []);

  return { orgMode, setOrgMode: updateOrgMode, policy };
}

export function useLicenseStage(): LicenseDegradationStage {
  const [stage, setStage] = useState<LicenseDegradationStage>(() => getGlobalLicenseStage());

  useEffect(() => {
    const onChanged = () => setStage(getGlobalLicenseStage());
    window.addEventListener(LICENSE_STATUS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(LICENSE_STATUS_CHANGED_EVENT, onChanged);
  }, []);

  return stage;
}

ensureDualOrgDemoFeatureDefaults();
