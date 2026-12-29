import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Building2, Loader2, Network } from 'lucide-react';
import { IS_ECP } from '@/config/productLine';
import { authApi } from '@/services/api/auth.api';
import { getOrgSharingPolicy, listUserPostings } from '@/services/api/org.api';
import { useOAStore } from '@/store/OAStoreContext';
import type { OrgMode, UserOrgPosting } from '@/types/oa';
import {
  getOrgModeDisplayLabel,
  useActiveOrgMode,
} from '@/utils/orgModeStore';

function toShortLabel(fullLabel: string, fallback: string): string {
  const clean = fullLabel.trim();
  if (!clean) return fallback;
  return clean.replace(/业务体系$|组织架构$/, '') || fallback;
}

export const OrgModeSwitcherPill: React.FC = () => {
  const { user, editionConfig, syncEditionConfig, applyActiveUserPatch, pushToast } = useOAStore();
  const { orgMode, policy } = useActiveOrgMode();
  const [postings, setPostings] = useState<UserOrgPosting[]>([]);
  const [switchingMode, setSwitchingMode] = useState<OrgMode | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!user?.id) {
      setPostings([]);
      return;
    }
    let alive = true;
    void Promise.all([
      listUserPostings(user.id).catch(() => user.availablePostings || []),
      getOrgSharingPolicy().catch(() => null),
    ]).then(([list]) => {
      if (alive) setPostings(list);
    });
    return () => {
      alive = false;
    };
  }, [user?.id, user?.personaId, user?.availablePostings]);

  const canSwitch = useMemo(() => {
    if (IS_ECP || !user || !policy.enableDualOrg) return false;
    if (user.isAdmin) return true;
    const modes = new Set(postings.filter((p) => p.status === 'active').map((p) => p.orgMode));
    return modes.has('distributor') && modes.has('reseller');
  }, [user, policy.enableDualOrg, postings]);

  const activePosting = useMemo(
    () => postings.find((p) => p.orgMode === orgMode && p.status === 'active'),
    [postings, orgMode]
  );

  if (!canSwitch) return null;

  const options: {
    mode: OrgMode;
    shortLabel: string;
    fullLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      mode: 'distributor',
      shortLabel: toShortLabel(policy.distributorLabel, '总代'),
      fullLabel: policy.distributorLabel,
      icon: Network,
    },
    {
      mode: 'reseller',
      shortLabel: toShortLabel(policy.resellerLabel, '代理商'),
      fullLabel: policy.resellerLabel,
      icon: Building2,
    },
  ];

  const handleSelect = async (nextMode: OrgMode) => {
    if (nextMode === orgMode || switchingMode) return;
    setSwitchingMode(nextMode);
    try {
      const targetPosting = postings.find((p) => p.orgMode === nextMode && p.status === 'active');
      const res = await authApi.switchOrgMode(nextMode, targetPosting?.deptId);
      if (res.data.user) {
        applyActiveUserPatch({
          activeOrgMode: nextMode,
          department: res.data.user.department,
          role: res.data.user.role,
          dataScope: res.data.user.dataScope,
          managerName: res.data.user.managerName,
          availablePostings: res.data.user.availablePostings,
        });
      }
      if (nextMode === 'distributor' && res.data.featureFlags) {
        const needUnlock =
          !editionConfig.features['basics.channel'] || !editionConfig.features['commerce.loan'];
        if (needUnlock && editionConfig.editionId !== 'basic' && editionConfig.editionId !== 'elite') {
          syncEditionConfig({
            ...editionConfig,
            features: {
              ...editionConfig.features,
              'basics.channel': true,
              'commerce.loan': true,
            },
          });
        }
      }
      const label = getOrgModeDisplayLabel(nextMode, policy);
      const deptHint = res.data.activePosting?.deptName
        ? `（${res.data.activePosting.deptName}）`
        : '';
      pushToast(`已切换至${label}${deptHint}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '组织切换失败', 'warning');
    } finally {
      if (mountedRef.current) setSwitchingMode(null);
    }
  };

  const postingTitle = activePosting
    ? `当前任职：${activePosting.deptName}${activePosting.postTitle ? ` · ${activePosting.postTitle}` : ''}`
    : getOrgModeDisplayLabel(orgMode, policy);

  return (
    <div
      role="group"
      aria-label="业务组织体系切换"
      title={postingTitle}
      className="inline-flex h-[30px] shrink-0 items-center rounded-[9px] border border-[#D8E1EE] bg-[#E8EEF6]/85 p-[2px]"
    >
      {options.map((item) => {
        const active = orgMode === item.mode;
        const busy = switchingMode === item.mode;
        const Icon = item.icon;
        return (
          <button
            key={item.mode}
            type="button"
            aria-pressed={active}
            disabled={switchingMode !== null}
            onClick={() => void handleSelect(item.mode)}
            title={item.fullLabel}
            className={`relative flex h-full items-center gap-1 whitespace-nowrap rounded-[7px] px-1.5 text-[11px] transition-colors disabled:cursor-wait disabled:opacity-75 sm:px-2 sm:text-[11.5px] ${
              active
                ? 'font-semibold text-[#1D46B8]'
                : 'font-medium text-slate-600 enabled:hover:text-slate-900'
            }`}
          >
            {active && (
              <motion.span
                layoutId="top-org-mode-pill"
                transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                className="absolute inset-0 rounded-[7px] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.08)] ring-1 ring-[#C7D8FE]/80"
              />
            )}
            <span className="relative z-10 flex items-center gap-1">
              {busy ? (
                <Loader2 className="h-3 w-3 animate-spin text-[#2356D8]" />
              ) : (
                <Icon className="h-3 w-3 shrink-0" />
              )}
              <span>{item.shortLabel}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
};
