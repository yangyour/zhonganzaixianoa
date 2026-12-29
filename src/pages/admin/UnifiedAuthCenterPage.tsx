import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Button,
  Empty,
  Input,
  Popconfirm,
  Switch,
  Table,
  type TableProps,
} from 'antd';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import {
  ArrowRight,
  ArrowUpCircle,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import {
  ACTIVE_FEATURE_META_LIST,
  EDITION_LIST,
  countEnabledFeatures,
  type EditionId,
  type FeatureKey,
  type FeatureMetaItem,
} from '@/config/editions';
import { BRAND_CONFIG } from '@/config/brand';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  AvatarChip,
  FilterToolbar,
  PageShell,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { PermissionMatrixStudio } from '@/components/ui/PermissionMatrixStudio';
import { MobilePaginationBar } from '@/components/admin/AdminMobilePrimitives';
import { CodeChip } from '@/components/ui/TableKit';
import { authApi, type OnlineSessionRecord } from '@/services/api/auth.api';
import { getEditionState, type RbacMatrixSnapshot } from '@/services/api/edition.api';
import { normalizeEditionId } from '@/config/editions';
import { copyTextToClipboard } from '@/utils/clipboard';
import {
  activateLicense,
  getLicenseStageMeta,
  getLicenseStatus,
  getLocalUpdateStatus,
} from '@/services/api/licenseUpgrade.api';
import { API_MODE, request } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import type {
  DataScopeMode,
  EditionStateConfig,
  LicenseStatus,
  LocalUpdateStatus,
  PermissionCode,
  UserActionOverride,
} from '@/types/oa';
import {
  LICENSE_STATUS_CHANGED_EVENT,
  openLocalUpgradeModal,
} from '@/utils/orgModeStore';

function formatDeviceUA(ua?: string): string {
  const raw = (ua || '').trim();
  if (!raw) return '桌面浏览器';

  if (
    /Python-urllib|python-requests|aiohttp|httpx|curl\/|Wget\/|Go-http-client|axios|node-fetch|Postman|Insomnia|Apifox|okhttp/i.test(
      raw
    )
  ) {
    return '接口客户端';
  }

  if (/HeadlessChrome/i.test(raw)) {
    return '桌面浏览器';
  }

  if (
    !/^(Mozilla|Opera)\//i.test(raw) &&
    !/AppleWebKit|Gecko\/|KHTML|Chrome\/|Edg\/|Safari\/|Firefox\//i.test(raw)
  ) {
    return raw;
  }

  let os = '';
  if (/Windows/i.test(raw)) os = 'Windows';
  else if (/iPhone|iPad|iOS/i.test(raw)) os = 'iOS';
  else if (/Android/i.test(raw)) os = 'Android';
  else if (/Mac OS X|Macintosh/i.test(raw)) os = 'macOS';
  else if (/Linux|X11/i.test(raw)) os = 'Linux';

  let browser = '桌面浏览器';
  if (/Edg(?:e|A|iOS)?\//i.test(raw)) browser = 'Edge';
  else if (/wxwork|MicroMessenger/i.test(raw)) browser = '企业微信';
  else if (/DingTalk/i.test(raw)) browser = '钉钉';
  else if (/Firefox\//i.test(raw)) browser = 'Firefox';
  else if (/Chrome\//i.test(raw)) browser = 'Chrome 浏览器';
  else if (/Safari\//i.test(raw)) browser = 'Safari';

  return os ? `${browser} · ${os}` : browser;
}

function formatSessionTime(iso?: string): string {
  const raw = (iso || '').trim();
  if (!raw) return '-';

  const directMatch = raw.match(
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:[+-]\d{2}:?\d{2})?$/
  );
  if (directMatch) {
    return `${directMatch[1]} ${directMatch[2]}`;
  }

  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    const date = new Date(raw);
    if (!Number.isNaN(date.getTime())) {
      try {
        const parts = new Intl.DateTimeFormat('zh-CN', {
          timeZone: 'Asia/Shanghai',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).formatToParts(date);
        const get = (type: Intl.DateTimeFormatPartTypes) =>
          parts.find((p) => p.type === type)?.value || '';
        return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
      } catch {
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
          date.getHours()
        )}:${pad(date.getMinutes())}`;
      }
    }
  }

  return raw;
}

interface PortalAppItem {
  id: string;
  name: string;
  protocol: 'OIDC / OAuth 2.0' | 'SAML 2.0' | 'LDAP / AD 域控' | '内部单点令牌';
  entryUrl: string;
  category: string;
  enabled: boolean;
  todayLogins: number;
  tone: string;
}

const INITIAL_PORTAL_APPS: PortalAppItem[] = [
  { id: 'app1', name: `${BRAND_CONFIG.shortName} 协同与审批中心`, protocol: 'OIDC / OAuth 2.0', entryUrl: '/application/synergy/enterprisePortal', category: '核心办公', enabled: true, todayLogins: 186, tone: 'bg-[#EEF3FF] text-[#2356D8]' },
  { id: 'app2', name: 'CRM 客户与项目管理子系统', protocol: 'OIDC / OAuth 2.0', entryUrl: '/application/sales/projectManage', category: '销售打单', enabled: true, todayLogins: 128, tone: 'bg-emerald-50 text-[#0F8A5F]' },
  { id: 'app3', name: '内部 ERP 与财务核销系统', protocol: 'SAML 2.0', entryUrl: '/application/commerce/contractsOverview', category: '业财一体', enabled: true, todayLogins: 68, tone: 'bg-amber-50 text-[#D97706]' },
  { id: 'app4', name: '外部 MSP 技服工单平台', protocol: 'OIDC / OAuth 2.0', entryUrl: '/application/consign/serviceManagementOverview', category: '技服协作', enabled: true, todayLogins: 52, tone: 'bg-cyan-50 text-[#0E7490]' },
  { id: 'app5', name: '经营指挥大屏与报表中心', protocol: '内部单点令牌', entryUrl: '/screen/command', category: '决策分析', enabled: true, todayLogins: 41, tone: 'bg-indigo-50 text-[#4338CA]' },
];

export const UnifiedAuthCenterPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    toasts,
    dismissToast,
    editionConfig: storedEdition,
    syncEditionConfig,
    switchEdition,
    toggleFeature,
    userActionOverrides,
    setUserActionOverride,
    roleDeniedMenus,
    toggleRoleMenuAccess,
    roleDataScopes,
    setRoleDataScope,
    pushToast,
  } = useOAStore();

  const remote = API_MODE === 'remote';
  const [matrix, setMatrix] = useState<RbacMatrixSnapshot | null>(null);
  const editionConfig = matrix?.edition ?? storedEdition;
  const [tab, setTab] = useState<'rbac' | 'edition' | 'security'>('rbac');
  const [roleCount, setRoleCount] = useState<number>(20);
  const [featureKeyword, setFeatureKeyword] = useState('');
  const [apps, setApps] = useState<PortalAppItem[]>(INITIAL_PORTAL_APPS);
  const [sessions, setSessions] = useState<OnlineSessionRecord[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionError, setSessionError] = useState(false);
  const [licenseError, setLicenseError] = useState(false);
  const [kickingId, setKickingId] = useState<string | null>(null);
  const [batchKicking, setBatchKicking] = useState(false);
  const [sessionKeyword, setSessionKeyword] = useState('');
  const [sessionPage, setSessionPage] = useState(1);
  const [syncingKey, setSyncingKey] = useState<string | null>(null);
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus | null>(null);
  const [localUpdate, setLocalUpdate] = useState<LocalUpdateStatus | null>(null);
  const [quickLicenseInput, setQuickLicenseInput] = useState('');
  const [quickActivating, setQuickActivating] = useState(false);
  const [copiedFp, setCopiedFp] = useState(false);

  const loadLicenseOverview = useCallback(async () => {
    try {
      const [lic, upd] = await Promise.all([
        getLicenseStatus(),
        getLocalUpdateStatus().catch(() => null),
      ]);
      setLicenseError(false);
      setLicenseStatus(lic);
      setLocalUpdate(upd);
    } catch {
      setLicenseError(true);
    }
  }, []);

  useEffect(() => {
    void loadLicenseOverview();
    const onChanged = () => void loadLicenseOverview();
    window.addEventListener(LICENSE_STATUS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(LICENSE_STATUS_CHANGED_EVENT, onChanged);
  }, [loadLicenseOverview]);

  const handleQuickActivate = async () => {
    if (!quickLicenseInput.trim() || quickActivating) return;
    setQuickActivating(true);
    try {
      const res = await activateLicense(quickLicenseInput);
      setLicenseStatus(res.status);
      setQuickLicenseInput('');
      if (API_MODE === 'remote') {
        void getEditionState()
          .then((ed) => syncEditionConfig(ed.data))
          .catch(() => {});
      } else {
        switchEdition(normalizeEditionId(res.status.editionId));
      }
      pushToast(res.message, 'success');
      await loadLicenseOverview();
      if (res.upgradedPackageAvailable) openLocalUpgradeModal();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '授权码激活失败', 'error');
    } finally {
      setQuickActivating(false);
    }
  };

  // 合并批量菜单权限更新触发的重复提示，保留工作台单条明确保存反馈
  useEffect(() => {
    const menuToasts = toasts.filter((t) => t.text === '已更新该角色的菜单可见范围');
    const hasStudioSaveToast = toasts.some((t) => t.text.includes('权限配置'));
    if (hasStudioSaveToast && menuToasts.length > 0) {
      for (const item of menuToasts) {
        dismissToast(item.id);
      }
      return;
    }
    if (menuToasts.length > 1) {
      for (let i = 0; i < menuToasts.length - 1; i += 1) {
        dismissToast(menuToasts[i].id);
      }
    }
  }, [toasts, dismissToast]);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    try {
      const res = await authApi.listOnlineSessions();
      setSessionError(false);
      setSessions(res.data || []);
    } catch (err) {
      setSessionError(true);
      setSessions([]);
      pushToast(err instanceof Error ? err.message : '会话列表加载失败', 'error');
    } finally {
      setSessionsLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadSessions();
    if (!remote) return;
    let active = true;
    void request<RbacMatrixSnapshot>('/admin/rbac/matrix').then(({ data }) => {
      if (active) setMatrix({ ...data, userActionOverrides: data.userActionOverrides ?? [] });
    }).catch(() => {
      if (active) pushToast('权限配置加载失败，请刷新重试', 'error');
    });
    return () => { active = false; };
  }, [loadSessions, pushToast, remote]);

  const enabledCount = countEnabledFeatures(editionConfig.features);
  const enabledAppsCount = useMemo(() => apps.filter((a) => a.enabled).length, [apps]);

  const groupedFeatures = useMemo(() => {
    const kw = featureKeyword.trim().toLowerCase();
    const map = new Map<FeatureMetaItem['group'], FeatureMetaItem[]>();
    for (const item of ACTIVE_FEATURE_META_LIST) {
      if (
        kw &&
        !item.label.toLowerCase().includes(kw) &&
        !item.desc.toLowerCase().includes(kw) &&
        !item.group.toLowerCase().includes(kw) &&
        !item.key.toLowerCase().includes(kw)
      ) {
        continue;
      }
      const list = map.get(item.group) || [];
      list.push(item);
      map.set(item.group, list);
    }
    return Array.from(map.entries());
  }, [featureKeyword]);

  const handleSwitchEdition = async (editionId: EditionId) => {
    if (syncingKey || (remote && !matrix) || editionConfig.editionId === editionId) return;
    setSyncingKey(`ed:${editionId}`);
    try {
      if (remote) {
        const { data } = await request<EditionStateConfig>('/admin/rbac/edition', {
          method: 'PUT', body: JSON.stringify({ editionId }),
        });
        if (data.editionId !== editionId) throw new Error('套餐切换失败');
        setMatrix(prev => prev && { ...prev, edition: data });
        syncEditionConfig(data);
        pushToast('套餐已切换', 'success');
      } else {
        switchEdition(editionId);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '套餐同步失败', 'warning');
    } finally {
      setSyncingKey(null);
    }
  };

  const handleToggleFeature = async (key: FeatureKey) => {
    if (syncingKey || (remote && !matrix)) return;
    const nextEnabled = !editionConfig.features[key];
    setSyncingKey(`feat:${key}`);
    try {
      if (remote) {
        const { data } = await request<EditionStateConfig>('/admin/rbac/features', {
          method: 'PUT', body: JSON.stringify({ key, enabled: nextEnabled }),
        });
        if (data.features[key] !== nextEnabled) throw new Error('模块开关保存失败');
        setMatrix(prev => prev && { ...prev, edition: data });
        syncEditionConfig(data);
      } else {
        toggleFeature(key);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '模块开关同步失败', 'warning');
    } finally {
      setSyncingKey(null);
    }
  };

  const handleSetUserActionOverride = async (
    userId: string,
    userName: string,
    permission: PermissionCode,
    effect: 'ALLOW' | 'DENY' | 'CLEAR',
    reason?: string
  ) => {
    try {
      if (remote) {
        if (!matrix) throw new Error('请刷新权限配置后再试');
        const { data } = await request<Omit<UserActionOverride, 'effect'> & { effect: typeof effect }>(
          '/admin/rbac/user-overrides',
          { method: 'PUT', body: JSON.stringify({ userId, userName, permission, effect }) }
        );
        if (data.effect !== effect || data.permission !== permission) throw new Error('个人权限保存失败');
        const remaining = matrix.userActionOverrides.filter(item =>
          item.userId !== data.userId || item.permission !== permission
        );
        if (effect !== 'CLEAR') remaining.unshift({ ...data, effect });
        setMatrix(prev => prev && { ...prev, userActionOverrides: remaining });
      }
      setUserActionOverride(userId, userName, permission, effect, reason);
      return true;
    } catch {
      pushToast('个人权限保存失败，请重试', 'error');
      return false;
    }
  };

  // menu-grants 已在同一事务中保存菜单与数据范围。这里仅更新当前页面的本地状态。
  const handleRoleGrantsSaved = (roleId: string, denied: string[], scope?: DataScopeMode) => {
    const key = roleId.replace(/^role:/, '');
    if (scope) setRoleDataScope(key, scope);
    const current = new Set(roleDeniedMenus[key] || []);
    const next = new Set(denied);
    for (const menu of new Set([...current, ...next])) {
      if (current.has(menu) !== next.has(menu)) toggleRoleMenuAccess(key, menu);
    }
  };

  const toggleApp = (id: string) => {
    setApps((prev) => prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)));
    pushToast('应用接入状态已更新', 'success');
  };

  const otherSessions = useMemo(
    () => sessions.filter((item) => !item.isCurrent),
    [sessions]
  );

  const handleKickSession = async (session: OnlineSessionRecord) => {
    if (session.isCurrent || batchKicking || kickingId || sessionsLoading) return;
    setKickingId(session.id);
    try {
      await authApi.kickSession(session.id);
      setSessions((prev) => prev.filter((item) => item.id !== session.id));
      pushToast(`已强制下线 ${session.user}（${session.ip}）`, 'warning');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '强制下线失败', 'error');
    } finally {
      setKickingId(null);
    }
  };

  const handleKickOtherSessions = async () => {
    const targets = sessions.filter((item) => !item.isCurrent);
    if (targets.length === 0 || batchKicking || kickingId || sessionsLoading) return;
    setBatchKicking(true);
    const kickedIds = new Set<string>();
    let failedCount = 0;
    try {
      for (const item of targets) {
        try {
          await authApi.kickSession(item.id);
          kickedIds.add(item.id);
        } catch {
          failedCount += 1;
        }
      }
      if (kickedIds.size > 0) {
        setSessions((prev) => prev.filter((item) => !kickedIds.has(item.id)));
        setSessionPage(1);
      }
      if (failedCount === 0) {
        pushToast(`已下线其他 ${kickedIds.size} 条会话`, 'success');
      } else if (kickedIds.size > 0) {
        pushToast(`已下线 ${kickedIds.size} 条会话，${failedCount} 条失败`, 'warning');
      } else {
        pushToast('下线其他会话失败，请稍后重试', 'error');
      }
    } finally {
      setBatchKicking(false);
    }
  };

  const filteredSessions = useMemo(() => {
    const kw = sessionKeyword.trim().toLowerCase();
    const list = !kw
      ? [...sessions]
      : sessions.filter(
          (s) =>
            s.user.toLowerCase().includes(kw) ||
            (s.username?.toLowerCase().includes(kw) ?? false) ||
            s.role.toLowerCase().includes(kw) ||
            s.ip.toLowerCase().includes(kw) ||
            s.method.toLowerCase().includes(kw) ||
            formatDeviceUA(s.device).toLowerCase().includes(kw)
        );
    return list.sort((a, b) => Number(Boolean(b.isCurrent)) - Number(Boolean(a.isCurrent)));
  }, [sessions, sessionKeyword]);

  const sessionTotalPages = Math.max(1, Math.ceil(filteredSessions.length / 6));
  const safeSessionPage = Math.min(sessionPage, sessionTotalPages);
  const mobilePagedSessions = useMemo(() => {
    const start = (safeSessionPage - 1) * 6;
    return filteredSessions.slice(start, start + 6);
  }, [filteredSessions, safeSessionPage]);

  const emptySession = (
    <Empty
      image={Empty.PRESENTED_IMAGE_SIMPLE}
      description={sessionError ? '会话列表加载失败' : sessionKeyword.trim() ? '没有匹配的会话' : '当前无在线会话记录'}
    >
      {sessionError ? (
        <button type="button" className="oa-btn-ghost h-8 px-3 text-xs" onClick={() => void loadSessions()}>重试</button>
      ) : sessionKeyword.trim() ? (
        <button type="button" className="oa-btn-ghost h-8 px-3 text-xs" onClick={() => { setSessionKeyword(''); setSessionPage(1); }}>清空搜索</button>
      ) : null}
    </Empty>
  );

  const sessionColumns: TableProps<OnlineSessionRecord>['columns'] = [
    {
      title: '在线用户',
      key: 'user',
      width: '18%',
      render: (_, s) => (
        <div className="flex items-center gap-2">
          <AvatarChip name={s.user} size="sm" />
          <div className="min-w-0">
            <div className="truncate font-semibold text-slate-900">{s.user}</div>
            {s.username && (
              <div className="truncate font-mono text-[11px] text-slate-400">@{s.username}</div>
            )}
          </div>
        </div>
      ),
    },
    {
      title: '岗位角色',
      dataIndex: 'role',
      key: 'role',
      width: '21%',
      render: (role: string, s) => (
        <div className="min-w-0">
          <div className="truncate text-xs font-medium text-slate-700">{role.split('（')[0]}</div>
          {s.department && <div className="truncate text-[11px] text-slate-400">{s.department}</div>}
        </div>
      ),
    },
    {
      title: '认证方式',
      dataIndex: 'method',
      key: 'method',
      width: '13%',
      render: (method: string) => <CodeChip value={method} copyable={false} />,
    },
    {
      title: '终端与 IP',
      key: 'terminal',
      width: '23%',
      render: (_, s) => {
        const deviceLabel = formatDeviceUA(s.device);
        return (
          <div
            className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-xs text-slate-600"
            title={s.device}
          >
            <span className="shrink-0 font-mono text-[11.5px] font-medium tabular-nums text-slate-800">
              {s.ip}
            </span>
            <span className="shrink-0 text-slate-300">·</span>
            <span className="truncate text-slate-600">{deviceLabel}</span>
          </div>
        );
      },
    },
    {
      title: '登录时间',
      dataIndex: 'loginAt',
      key: 'loginAt',
      width: '14%',
      render: (t: string) => (
        <span className="whitespace-nowrap font-mono text-[11.5px] tabular-nums text-slate-500">
          {formatSessionTime(t)}
        </span>
      ),
    },
    {
      title: '会话控制',
      key: 'action',
      width: '11%',
      align: 'right',
      render: (_, s) =>
        s.isCurrent ? (
          <span className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#EEF3FF] px-2.5 text-[11.5px] font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#2356D8]" />
            当前会话
          </span>
        ) : (
          <Popconfirm
            title={`确认强制下线 ${s.user} 的登录会话？`}
            okText="确认下线"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            disabled={Boolean(kickingId || batchKicking || sessionsLoading)} onConfirm={() => handleKickSession(s)}
          >
            <button
              type="button" disabled={Boolean(kickingId || batchKicking || sessionsLoading)}
              className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md border border-[#DCE3EE] bg-white px-2 text-[11.5px] font-medium text-slate-600 transition-colors duration-150 hover:border-rose-300 hover:bg-rose-50 hover:text-[#DC2626]"
            >
              <LogOut className="h-3 w-3" />
              <span>{kickingId === s.id ? '下线中…' : '强制下线'}</span>
            </button>
          </Popconfirm>
        ),
    },
  ];

  return (
    <PageShell>
      {/* 单行工具条承载 3 个清晰视角，顶部零大标题横幅 */}
      <FilterToolbar className="flex items-center gap-2.5 overflow-hidden">
        <div className="sidebar-scroll flex min-w-0 max-w-full overflow-x-auto py-0.5">
          <SegmentedTabs
            layoutId="unified-auth-tabs"
            className="!flex-nowrap shrink-0"
            value={tab}
            onChange={(v) => setTab(v as typeof tab)}
            options={[
              { value: 'rbac', label: '角色权限管理', count: roleCount },
              { value: 'edition', label: '模块开关与套餐', count: enabledCount },
              { value: 'security', label: '登录安全与在线会话', count: sessions.length },
            ]}
          />
        </div>
      </FilterToolbar>

      <AnimatePresence mode="wait">
      {/* 视角 1：角色权限管理（默认首屏即用，最大化视口利用率） */}
      {tab === 'rbac' && (
        <motion.div
          key="auth-tab-rbac"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="p-3 sm:px-4 sm:py-4 lg:px-6"
        >
          <PermissionMatrixStudio
            currentPersonaId={user?.personaId}
            editionFeatures={editionConfig.features}
            roleDataScopes={roleDataScopes}
            userActionOverrides={remote ? matrix?.userActionOverrides ?? [] : userActionOverrides}
            roleDeniedMenus={roleDeniedMenus}
            onRoleGrantsSaved={handleRoleGrantsSaved}
            onSetUserActionOverride={handleSetUserActionOverride}
            onRolesLoaded={setRoleCount}
            onNotify={pushToast}
          />
        </motion.div>
      )}

      {/* 视角 2：模块开关与套餐 */}
      {tab === 'edition' && (
        <motion.div
          key="auth-tab-edition"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-4 p-3 pb-6 sm:px-4 sm:py-4 lg:px-6"
        >
          {licenseError && (
            <div role="alert" className="flex items-center justify-between gap-3 bg-amber-50 px-4 py-2 text-xs text-amber-900">
              授权信息加载失败
              <button type="button" className="oa-btn-ghost h-8 px-3" onClick={() => void loadLicenseOverview()}>重试</button>
            </div>
          )}
          {/* 授权与版本升级概览白卡 */}
          {licenseStatus && (
            <SurfaceCard
              title="授权与版本升级"
              badge={getLicenseStageMeta(licenseStatus.degradationStage).label}
              icon={<KeyRound className="h-3.5 w-3.5" />}
              tone={
                licenseStatus.clockRollbackDetected || licenseStatus.degradationStage >= 3
                  ? 'rose'
                  : licenseStatus.degradationStage === 0
                  ? 'brand'
                  : 'amber'
              }
              noPadding
              extra={
                <div className="flex flex-wrap items-center gap-2">
                  {localUpdate?.hasUpdate && licenseStatus.degradationStage <= 1 && (
                    <button
                      type="button"
                      onClick={() => openLocalUpgradeModal()}
                      className="oa-btn-brand h-7 whitespace-nowrap px-2.5 text-[11.5px]"
                    >
                      <ArrowUpCircle className="h-3.5 w-3.5" />
                      <span>升级至 {localUpdate.latestVersion}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => navigate('/admin/system/license')}
                    className="oa-btn-ghost h-7 whitespace-nowrap px-2.5 text-[11.5px]"
                  >
                    <span>完整授权与历史</span>
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              }
            >
              <div className="grid grid-cols-1 divide-y divide-[#EDF2F7] text-xs md:grid-cols-4 md:divide-x md:divide-y-0">
                <div className="px-4 py-3">
                  <div className="text-[11px] text-slate-400">授权企业与规格</div>
                  <div className="mt-1 truncate font-semibold text-slate-900">
                    {licenseStatus.customerName}
                  </div>
                  <div className="mt-0.5 tabular-nums text-[11px] text-[#1D46B8]">
                    {licenseStatus.editionName} · {licenseStatus.maxSeats} 席位
                  </div>
                </div>
                <div className="px-4 py-3">
                  <div className="text-[11px] text-slate-400">本机实例识别码</div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <span className="truncate font-mono text-[11.5px] font-semibold text-slate-800">
                      {licenseStatus.instanceFingerprint}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyTextToClipboard(licenseStatus.instanceFingerprint);
                        if (ok) {
                          setCopiedFp(true);
                          pushToast('本机实例识别码已复制', 'success');
                          window.setTimeout(() => setCopiedFp(false), 1800);
                        } else {
                          pushToast('复制失败，请手动选中复制', 'warning');
                        }
                      }}
                      className="shrink-0 rounded p-0.5 text-slate-400 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                      title={copiedFp ? '已复制' : '复制本机实例识别码'}
                      aria-label="复制本机实例识别码"
                    >
                      {copiedFp ? <Check className="h-3.5 w-3.5 text-[#0F8A5F]" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                    到期：{licenseStatus.expiresAt}
                  </div>
                </div>
                <div className="px-4 py-3">
                  <div className="text-[11px] text-slate-400">运行速率状态</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <StatusBadge value={getLicenseStageMeta(licenseStatus.degradationStage).badgeStatus} />
                    {licenseStatus.clockRollbackDetected && <StatusBadge value="时钟异常" />}
                  </div>
                  <div
                    className="mt-0.5 truncate text-[11px] text-slate-500"
                    title={getLicenseStageMeta(licenseStatus.degradationStage).speedLabel}
                  >
                    {licenseStatus.clockRollbackDetected
                      ? '检测到时钟异常回拨，已降速保护'
                      : getLicenseStageMeta(licenseStatus.degradationStage).speedLabel}
                  </div>
                </div>
                <div className="px-4 py-3">
                  <div className="text-[11px] text-slate-400">快捷激活授权码</div>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <input
                      type="text"
                      aria-label="授权码" disabled={quickActivating} autoComplete="off" value={quickLicenseInput}
                      onChange={(e) => setQuickLicenseInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleQuickActivate();
                      }}
                      placeholder="粘贴授权码激活"
                      className="oa-input h-7 min-w-0 flex-1 font-mono text-xs"
                    />
                    <button
                      type="button"
                      disabled={quickActivating || !quickLicenseInput.trim()}
                      onClick={() => void handleQuickActivate()}
                      className="oa-btn-brand h-7 shrink-0 whitespace-nowrap px-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {quickActivating && <Loader2 className="h-3 w-3 animate-spin" />}
                      <span>激活</span>
                    </button>
                  </div>
                </div>
              </div>
            </SurfaceCard>
          )}

          {/* 4 套商业版本一键切换 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {EDITION_LIST.map((ed) => {
              const active = editionConfig.editionId === ed.id;
              const edCount = countEnabledFeatures(ed.features);
              const isLoading = syncingKey === `ed:${ed.id}`;
              return (
                <button
                  key={ed.id}
                  type="button"
                  disabled={!!syncingKey || (remote && !matrix)}
                  aria-pressed={active} aria-busy={isLoading} onClick={() => void handleSwitchEdition(ed.id)}
                  className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-60 ${
                    active
                      ? 'border-[#2356D8] bg-[#EEF3FF]/55 shadow-[0_4px_14px_rgba(35,86,216,0.08)] ring-1 ring-[#2356D8]'
                      : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD] hover:shadow-[0_4px_14px_rgba(35,86,216,0.06)]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          active
                            ? 'bg-[#2356D8] text-white'
                            : ed.id === 'enterprise'
                            ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {ed.badge}
                      </span>
                      <span className="text-xs font-bold tabular-nums text-[#1D46B8]">
                        {ed.priceHint}
                      </span>
                    </div>
                    <div className="mt-2.5 text-[14px] font-bold text-slate-900">{ed.name}</div>
                    <div className="mt-0.5 text-[11px] font-medium tabular-nums text-slate-500">
                      {ed.teamScale} · {edCount} 个模块
                    </div>
                    <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500">
                      {ed.summary}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-[#E8EDF5] pt-2.5">
                    {active ? (
                      <>
                        <span className="inline-flex h-6 items-center text-[11.5px] font-semibold text-[#2356D8]">
                          当前版本
                        </span>
                        <Check className="h-3.5 w-3.5 text-[#2356D8]" />
                      </>
                    ) : (
                      <span className="inline-flex h-6 items-center gap-1 rounded-md border border-[#DCE3EE] bg-[#F8FAFC] px-2.5 text-[11.5px] font-medium text-slate-600 transition-all duration-150 group-hover:border-[#9BB8FD] group-hover:bg-[#EEF3FF] group-hover:text-[#2356D8]">
                        <span>{isLoading ? '切换中...' : '切换版本'}</span>
                        <ArrowRight className="h-3 w-3 transition-transform duration-150 group-hover:translate-x-0.5" />
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 单层分组模块开关表 */}
          <SurfaceCard
            title="功能模块开关"
            badge={`${enabledCount} / ${ACTIVE_FEATURE_META_LIST.length}`}
            icon={<Sliders className="h-3.5 w-3.5" />}
            tone="brand"
            noPadding
            extra={
              <Input
                size="small"
                allowClear
                prefix={<SearchOutlined className="text-slate-400" />}
                placeholder="筛选模块名称"
                value={featureKeyword}
                onChange={(e) => setFeatureKeyword(e.target.value)}
                className="w-full sm:w-[220px]"
              />
            }
          >
            {groupedFeatures.length === 0 ? (
              <div className="py-10">
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未找到匹配的业务模块" />
              </div>
            ) : (
              <div className="divide-y divide-[#EDF2F7]">
                {groupedFeatures.map(([groupName, items]) => {
                  const groupEnabled = items.filter((i) => editionConfig.features[i.key]).length;
                  return (
                    <div key={groupName}>
                      <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#FAFBFD] px-5 py-2.5">
                        <span className="text-xs font-semibold text-slate-800">{groupName}</span>
                        <span className="text-[11px] font-medium tabular-nums text-slate-500">
                          已开 {groupEnabled} / {items.length}
                        </span>
                      </div>
                      <div className="overflow-hidden bg-white">
                        <div className="-mb-px -mr-px grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
                          {items.map((item) => {
                            const on = Boolean(editionConfig.features[item.key]);
                            const loading = syncingKey === `feat:${item.key}`;
                            const isOptionalOffDefault =
                              item.key === 'basics.channel' || item.key === 'commerce.loan';

                            return (
                              <div
                                key={item.key}
                                onClick={() => !syncingKey && void handleToggleFeature(item.key)}
                                className={`flex min-h-[56px] items-center justify-between gap-3 border-b border-r border-[#EDF2F7] px-4 py-3 transition-colors sm:items-start sm:px-5 sm:py-3.5 ${
                                  syncingKey ? 'cursor-not-allowed opacity-65' : 'cursor-pointer'
                                } ${
                                  on
                                    ? 'bg-white hover:bg-[#F8FAFF]'
                                    : 'bg-[#FCFDFE] hover:bg-[#F8FAFC]'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                        on ? 'bg-[#2356D8]' : 'bg-slate-300'
                                      }`}
                                    />
                                    <span
                                      className={`text-[12.5px] font-semibold ${
                                        on ? 'text-slate-900' : 'text-slate-500'
                                      }`}
                                    >
                                      {item.label}
                                    </span>
                                    {isOptionalOffDefault && (
                                      <span
                                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset ${
                                          on
                                            ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                                            : 'bg-slate-100 text-slate-500 ring-slate-200'
                                        }`}
                                      >
                                        {on ? '总代已启用' : '按需启用'}
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-1 pl-3.5 text-[11.5px] leading-snug text-slate-500">
                                    {item.desc}
                                  </div>
                                </div>
                                <span
                                  onClick={(e) => e.stopPropagation()}
                                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-end sm:mt-0.5 sm:min-h-0 sm:min-w-0"
                                >
                                  <Switch
                                    size="small"
                                    checked={on}
                                    disabled={!!syncingKey || (remote && !matrix)}
                                    loading={loading}
                                    aria-label={item.label} onChange={() => void handleToggleFeature(item.key)}
                                  />
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SurfaceCard>
        </motion.div>
      )}

      {/* 视角 3：登录安全与在线会话 */}
      {tab === 'security' && (
        <motion.div
          key="auth-tab-security"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-3.5 p-3 pb-6 sm:px-4 sm:py-3.5 lg:px-6"
        >
          {/* 在线登录会话（当前会话置顶保护） */}
          <SurfaceCard
            title="在线登录会话"
            badge={sessionError ? '加载失败' : sessionsLoading ? '加载中…' : `${filteredSessions.length} 在线`}
            icon={<ShieldCheck className="h-3.5 w-3.5" />}
            noPadding
            className="[&_.ant-table-thead_th::before]:!hidden [&_.ant-table-tbody>tr>td]:!py-1.5 [&_.ant-table-pagination]:!my-2 [&_.ant-table-pagination]:!px-4"
            extra={
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <Input
                  size="small"
                  allowClear
                  prefix={<SearchOutlined className="text-slate-400" />}
                  placeholder="搜索用户、角色、IP 或终端"
                  value={sessionKeyword}
                  onChange={(e) => {
                    setSessionKeyword(e.target.value);
                    setSessionPage(1);
                  }}
                  className="w-full sm:w-[210px]"
                />
                <Popconfirm
                  title={`确认下线其余 ${otherSessions.length} 条在线会话？`}
                  okText="确认下线"
                  cancelText="取消"
                  okButtonProps={{ danger: true }}
                  disabled={!!kickingId || otherSessions.length === 0 || batchKicking || sessionsLoading}
                  onConfirm={() => handleKickOtherSessions()}
                >
                  <Button
                    size="small"
                    icon={<LogOut className="h-3 w-3" />}
                    loading={batchKicking}
                    disabled={!!kickingId || otherSessions.length === 0 || sessionsLoading}
                    className="inline-flex min-h-[32px] items-center hover:!border-rose-300 hover:!bg-rose-50 hover:!text-[#DC2626] disabled:hover:!border-[#d9d9d9] disabled:hover:!bg-transparent disabled:hover:!text-[rgba(0,0,0,0.25)] sm:min-h-0"
                  >
                    下线其他会话
                  </Button>
                </Popconfirm>
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  loading={sessionsLoading}
                  disabled={Boolean(kickingId || batchKicking)}
                  onClick={() => void loadSessions()}
                  className="min-h-[32px] sm:min-h-0"
                >
                  刷新
                </Button>
              </div>
            }
          >
            {/* 手机端在线会话操作卡片流 (<768px) */}
            <div className="divide-y divide-[#EDF2F7] md:hidden">
              {sessionsLoading && !sessions.length ? (
                <div aria-busy="true" className="oa-skeleton m-4 h-28 rounded-lg" />
              ) : mobilePagedSessions.length === 0 ? (
                <div className="py-10">
                  {emptySession}
                </div>
              ) : (
                <>
                  {mobilePagedSessions.map((s) => (
                    <div
                      key={s.id}
                      className={`space-y-2.5 px-3.5 py-3 ${
                        s.isCurrent ? 'bg-[#F5F8FF]/70' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <AvatarChip name={s.user} size="sm" />
                          <div className="min-w-0 leading-tight">
                            <div className="truncate text-[13px] font-semibold text-slate-900">
                              {s.user}
                            </div>
                            {s.username && (
                              <div className="truncate font-mono text-[11px] text-slate-400">
                                @{s.username}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0">
                          {s.isCurrent ? (
                            <span className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#EEF3FF] px-2.5 text-[11.5px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#2356D8]" />
                              当前会话
                            </span>
                          ) : (
                            <Popconfirm
                              title={`确认强制下线 ${s.user} 的登录会话？`}
                              okText="确认下线"
                              cancelText="取消"
                              okButtonProps={{ danger: true }}
                              disabled={Boolean(kickingId || batchKicking || sessionsLoading)} onConfirm={() => handleKickSession(s)}
                            >
                              <button
                                type="button" disabled={Boolean(kickingId || batchKicking || sessionsLoading)}
                                className="inline-flex min-h-[34px] items-center gap-1 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 text-xs font-medium text-[#DC2626] transition active:scale-[0.98]"
                              >
                                <LogOut className="h-3.5 w-3.5" />
                                <span>{kickingId === s.id ? '下线中…' : '强制下线'}</span>
                              </button>
                            </Popconfirm>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="text-[10.5px] text-slate-400">岗位角色</div>
                          <div className="mt-0.5 truncate font-medium text-slate-800">
                            {s.role.split('（')[0]}
                          </div>
                          {s.department && (
                            <div className="truncate text-[10.5px] text-slate-400">
                              {s.department}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10.5px] text-slate-400">认证方式</div>
                          <div className="mt-0.5">
                            <CodeChip value={s.method} copyable={false} />
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="min-w-0 truncate font-mono tabular-nums">
                          {s.ip} · {formatDeviceUA(s.device)}
                        </span>
                        <span className="shrink-0 font-mono tabular-nums text-slate-400">
                          {formatSessionTime(s.loginAt)}
                        </span>
                      </div>
                    </div>
                  ))}
                  {filteredSessions.length > 6 && (
                    <MobilePaginationBar
                      page={safeSessionPage}
                      pageSize={6}
                      total={filteredSessions.length}
                      unitLabel="条会话"
                      onChange={setSessionPage}
                    />
                  )}
                </>
              )}
            </div>

            {/* 平板与桌面端表格 (>=768px) */}
            <div className="hidden md:block">
              <Table<OnlineSessionRecord>
                size="small"
                rowKey="id"
                loading={sessionsLoading || batchKicking}
                columns={sessionColumns}
                dataSource={filteredSessions}
                rowClassName={(record) => (record.isCurrent ? 'bg-[#F5F8FF]/65' : '')}
                pagination={
                  filteredSessions.length > 0
                    ? {
                        current: safeSessionPage,
                        pageSize: 6,
                        size: 'small',
                        showSizeChanger: false,
                        showTotal: (total) => `共 ${total} 条会话`,
                        onChange: (page) => setSessionPage(page),
                      }
                    : false
                }
                scroll={{ x: 960 }}
                locale={{
                  emptyText: emptySession,
                }}
              />
            </div>
          </SurfaceCard>

          {/* 单点登录应用 */}
          {!remote && <SurfaceCard
            title="单点登录应用"
            badge={`${enabledAppsCount} / ${apps.length} 启用`}
            icon={<KeyRound className="h-3.5 w-3.5" />}
            noPadding
          >
            <div className="divide-y divide-[#EDF2F7]">
              {apps.map((app) => (
                <div
                  key={app.id}
                  className={`flex flex-col gap-2.5 px-4 py-3 transition-colors hover:bg-[#F8FAFF] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-2.5 ${
                    app.enabled ? '' : 'opacity-65'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${app.tone}`}
                    >
                      <KeyRound className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[13px] font-semibold text-slate-900">
                          {app.name}
                        </span>
                        <span className="shrink-0 rounded bg-[#F3F6FA] px-1.5 py-0.5 text-[10.5px] font-medium text-slate-500">
                          {app.category}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                        {app.entryUrl}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end sm:gap-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <CodeChip value={app.protocol} copyable={false} />
                      <span className="text-xs font-medium tabular-nums text-slate-600 sm:w-20 sm:text-right">
                        今日 {app.todayLogins} 次
                      </span>
                      <StatusBadge value={app.enabled ? '生效中' : '已停用'} />
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="flex min-h-[44px] min-w-[44px] items-center justify-center sm:min-h-0 sm:min-w-0">
                        <Switch size="small" aria-label={app.name} checked={app.enabled} onChange={() => toggleApp(app.id)} />
                      </span>
                      {app.entryUrl.startsWith('/') && (
                        <button
                          type="button"
                          onClick={() => navigate(app.entryUrl)}
                          className="inline-flex min-h-[34px] items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-semibold text-[#2356D8] hover:underline sm:min-h-0 sm:px-0"
                        >
                          <span>进入</span>
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </SurfaceCard>}
        </motion.div>
      )}
      </AnimatePresence>
    </PageShell>
  );
};
