import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
  Check,
  ExternalLink,
  Globe,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  Monitor,
  ShieldCheck,
  Sliders,
  Users,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import {
  EDITION_LIST,
  EDITION_PACKAGES,
  FEATURE_META_LIST,
  countEnabledFeatures,
  type EditionId,
  type FeatureKey,
  type FeatureMetaItem,
} from '@/config/editions';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  AvatarChip,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { PermissionMatrixStudio } from '@/components/ui/PermissionMatrixStudio';
import { CodeChip } from '@/components/ui/TableKit';
import { authApi, type OnlineSessionRecord } from '@/services/api/auth.api';
import { editionApi } from '@/services/api/edition.api';
import { useOAStore } from '@/store/OAStoreContext';
import type { DataScopeMode, PermissionCode, RolePersonaId } from '@/types/oa';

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

  // 已格式化过的简明终端名直接返回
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
  { id: 'app1', name: '智企 OA 协同与审批中心', protocol: 'OIDC / OAuth 2.0', entryUrl: '/application/synergy/enterprisePortal', category: '核心办公', enabled: true, todayLogins: 186, tone: 'bg-[#EEF3FF] text-[#2356D8]' },
  { id: 'app2', name: 'CRM 客户与项目管理子系统', protocol: 'OIDC / OAuth 2.0', entryUrl: '/application/sales/projectManage', category: '销售打单', enabled: true, todayLogins: 128, tone: 'bg-emerald-50 text-[#0F8A5F]' },
  { id: 'app3', name: '内部 ERP 与财务核销系统', protocol: 'SAML 2.0', entryUrl: '/application/commerce/contractsOverview', category: '业财一体', enabled: true, todayLogins: 68, tone: 'bg-amber-50 text-[#D97706]' },
  { id: 'app4', name: '外部 MSP 技服工单平台', protocol: 'OIDC / OAuth 2.0', entryUrl: '/application/consign/serviceManagementOverview', category: '技服协作', enabled: true, todayLogins: 52, tone: 'bg-cyan-50 text-[#0E7490]' },
  { id: 'app5', name: '经营指挥大屏与实时报表中心', protocol: '内部单点令牌', entryUrl: '/screen/command', category: '决策分析', enabled: true, todayLogins: 41, tone: 'bg-indigo-50 text-[#4338CA]' },
];

export const UnifiedAuthCenterPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    toasts,
    dismissToast,
    editionConfig,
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

  const [tab, setTab] = useState<'edition' | 'rbac' | 'sso' | 'sessions'>('edition');
  const [featureKeyword, setFeatureKeyword] = useState('');
  const [apps, setApps] = useState<PortalAppItem[]>(INITIAL_PORTAL_APPS);
  const [sessions, setSessions] = useState<OnlineSessionRecord[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionKeyword, setSessionKeyword] = useState('');
  const [syncingKey, setSyncingKey] = useState<string | null>(null);

  // 合并批量菜单权限更新引发的重复提示，确保每次树操作仅弹出一条提示
  useEffect(() => {
    const menuToasts = toasts.filter((t) => t.text === '已更新该角色的菜单可见范围');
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
      setSessions(res.data || []);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '会话列表加载失败', 'error');
    } finally {
      setSessionsLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadSessions();
    void editionApi.getRbacMatrix().catch(() => {
      // 后端未就绪时保持本地状态
    });
  }, [loadSessions]);

  const activeEdition = EDITION_PACKAGES[editionConfig.editionId];
  const enabledCount = countEnabledFeatures(editionConfig.features);
  const totalGroupCount = useMemo(
    () => new Set(FEATURE_META_LIST.map((item) => item.group)).size,
    []
  );
  const enabledAppsCount = useMemo(() => apps.filter((a) => a.enabled).length, [apps]);
  const totalAppLogins = useMemo(
    () => apps.reduce((sum, a) => sum + (a.enabled ? a.todayLogins : 0), 0),
    [apps]
  );
  const uniqueSessionUsers = useMemo(
    () => new Set(sessions.map((s) => s.username || s.user)).size,
    [sessions]
  );
  const configuredMenuRolesCount = useMemo(
    () =>
      Object.entries(roleDeniedMenus).filter(
        ([roleId, denied]) => roleId !== 'admin' && denied.length > 0
      ).length,
    [roleDeniedMenus]
  );

  const groupedFeatures = useMemo(() => {
    const kw = featureKeyword.trim().toLowerCase();
    const map = new Map<FeatureMetaItem['group'], FeatureMetaItem[]>();
    for (const item of FEATURE_META_LIST) {
      if (
        kw &&
        !item.label.toLowerCase().includes(kw) &&
        !item.desc.toLowerCase().includes(kw) &&
        !item.group.toLowerCase().includes(kw)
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
    if (editionConfig.editionId === editionId) return;
    switchEdition(editionId);
    setSyncingKey(`ed:${editionId}`);
    try {
      await editionApi.switchEdition(editionId);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '套餐同步失败', 'warning');
    } finally {
      setSyncingKey(null);
    }
  };

  const handleToggleFeature = async (key: FeatureKey) => {
    const nextEnabled = !editionConfig.features[key];
    toggleFeature(key);
    setSyncingKey(`feat:${key}`);
    try {
      await editionApi.toggleFeature(key, nextEnabled);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '模块开关同步失败', 'warning');
    } finally {
      setSyncingKey(null);
    }
  };

  const handleSetRoleDataScope = async (personaId: RolePersonaId, scope: DataScopeMode) => {
    setRoleDataScope(personaId, scope);
    try {
      await editionApi.saveRoleDataScope(personaId, scope);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '数据范围同步失败', 'warning');
    }
  };

  const handleSetUserActionOverride = async (
    userId: string,
    userName: string,
    permission: PermissionCode,
    effect: 'ALLOW' | 'DENY' | 'CLEAR',
    reason?: string
  ) => {
    setUserActionOverride(userId, userName, permission, effect, reason);
    try {
      await editionApi.upsertUserActionOverride({
        userId,
        userName,
        permission,
        effect,
        reason,
      });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '个人权限同步失败', 'warning');
    }
  };

  const handleSaveRoleMenus = async (roleId: string, nextDeniedMenus: string[]) => {
    const currentDenied = roleDeniedMenus[roleId] || [];
    const curSet = new Set(currentDenied);
    const nextSet = new Set(nextDeniedMenus);
    const diffKeys: string[] = [];
    for (const key of new Set([...curSet, ...nextSet])) {
      if (curSet.has(key) !== nextSet.has(key)) {
        diffKeys.push(key);
      }
    }
    for (const key of diffKeys) {
      toggleRoleMenuAccess(roleId, key);
    }
    try {
      await editionApi.saveRoleMenus(roleId, nextDeniedMenus);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '角色菜单保存失败', 'warning');
    }
  };

  const toggleApp = (id: string) => {
    setApps((prev) => prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)));
    pushToast('应用接入状态已更新', 'success');
  };

  const handleKickSession = async (session: OnlineSessionRecord) => {
    if (session.isCurrent) return;
    try {
      await authApi.kickSession(session.id);
      setSessions((prev) => prev.filter((item) => item.id !== session.id));
      pushToast(`已强制下线 ${session.user}（${session.ip}）`, 'warning');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '强制下线失败', 'error');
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

  const sessionColumns: TableProps<OnlineSessionRecord>['columns'] = [
    {
      title: '在线用户',
      key: 'user',
      width: 200,
      render: (_, s) => (
        <div className="flex items-center gap-2">
          <AvatarChip name={s.user} size="sm" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-900">{s.user}</span>
              {s.isCurrent && (
                <span className="rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                  当前
                </span>
              )}
            </div>
            {s.username && <div className="font-mono text-[11px] text-slate-400">@{s.username}</div>}
          </div>
        </div>
      ),
    },
    {
      title: '岗位角色',
      dataIndex: 'role',
      key: 'role',
      width: 184,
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
      width: 132,
      render: (method: string) => <CodeChip value={method} copyable={false} />,
    },
    {
      title: '终端与 IP',
      key: 'terminal',
      render: (_, s) => {
        const deviceLabel = formatDeviceUA(s.device);
        return (
          <div
            className="flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-600"
            title={s.device}
          >
            <span className="font-mono text-[11.5px] font-medium tabular-nums text-slate-800">
              {s.ip}
            </span>
            <span className="text-slate-300">·</span>
            <span className="truncate text-slate-600">{deviceLabel}</span>
          </div>
        );
      },
    },
    {
      title: '登录时间',
      dataIndex: 'loginAt',
      key: 'loginAt',
      width: 156,
      render: (t: string) => (
        <span className="whitespace-nowrap font-mono text-[11.5px] tabular-nums text-slate-500">
          {formatSessionTime(t)}
        </span>
      ),
    },
    {
      title: '会话控制',
      key: 'action',
      width: 116,
      align: 'right',
      render: (_, s) =>
        s.isCurrent ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11.5px] font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#2356D8]" />
            当前会话
          </span>
        ) : (
          <Popconfirm
            title={`确认强制下线 ${s.user} 的登录会话？`}
            okText="确认下线"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => handleKickSession(s)}
          >
            <Button
              size="small"
              danger
              icon={<LogOut className="h-3 w-3" />}
              className="inline-flex items-center text-[11.5px]"
            >
              强制下线
            </Button>
          </Popconfirm>
        ),
    },
  ];

  const tabStatusSummary =
    tab === 'edition'
      ? `当前版本：${activeEdition.name} · ${enabledCount}/${FEATURE_META_LIST.length} 模块`
      : tab === 'rbac'
      ? `${BRAND_CONFIG.demoPersonas.length} 个业务角色 · ${userActionOverrides.length} 条个人特例`
      : tab === 'sso'
      ? `已启用 ${enabledAppsCount}/${apps.length} 个单点应用`
      : `${sessions.length} 个在线会话 · ${uniqueSessionUsers} 位在线成员`;

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <SegmentedTabs
          layoutId="unified-auth-tabs"
          value={tab}
          onChange={(v) => setTab(v as typeof tab)}
          options={[
            { value: 'edition', label: '商业套餐与模块开关', count: enabledCount },
            { value: 'rbac', label: '角色与个人权限', count: BRAND_CONFIG.demoPersonas.length },
            { value: 'sso', label: '单点登录应用', count: apps.length },
            { value: 'sessions', label: '在线会话审计', count: sessions.length },
          ]}
        />
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FF] px-3 py-1 text-xs font-semibold tabular-nums text-[#1D46B8] ring-1 ring-[#C7D8FE]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#2356D8]" />
          {tabStatusSummary}
        </span>
      </FilterToolbar>

      {tab === 'edition' && (
        <>
          <MetricBand cols={3}>
            <MetricTile
              label="当前生效版本"
              value={activeEdition.name}
              subLabel={`${activeEdition.priceHint} · ${activeEdition.teamScale}`}
              tone="brand"
              icon={<Layers className="h-3.5 w-3.5" />}
            />
            <MetricTile
              label="已启用功能模块"
              value={`${enabledCount} / ${FEATURE_META_LIST.length}`}
              progress={Math.round((enabledCount / FEATURE_META_LIST.length) * 100)}
              subLabel="关闭模块后自动隐藏对应菜单入口"
              tone="emerald"
              icon={<Sliders className="h-3.5 w-3.5" />}
            />
            <MetricTile
              label="业务功能分组"
              value={totalGroupCount}
              unit="大域"
              subLabel="覆盖协同、客户、销售、业财、交付与人事"
              tone="teal"
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
            />
          </MetricBand>

          <div className="space-y-4 px-4 pb-6 lg:px-6">
            {/* 4 套商业版本一键切换卡 */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              {EDITION_LIST.map((ed) => {
                const active = editionConfig.editionId === ed.id;
                const edCount = countEnabledFeatures(ed.features);
                const isLoading = syncingKey === `ed:${ed.id}`;
                return (
                  <button
                    key={ed.id}
                    type="button"
                    disabled={isLoading}
                    onClick={() => void handleSwitchEdition(ed.id)}
                    className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition ${
                      active
                        ? 'border-[#2356D8] bg-[#EEF3FF]/60 shadow-[0_4px_14px_rgba(35,86,216,0.10)] ring-1 ring-[#2356D8]'
                        : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD] hover:shadow-sm'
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
                        {ed.teamScale} · 含 {edCount} 个模块
                      </div>
                      <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500">{ed.summary}</p>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-[#E8EDF5] pt-2.5 text-[11px] font-semibold">
                      <span className={active ? 'text-[#2356D8]' : 'text-slate-400 group-hover:text-[#2356D8]'}>
                        {active ? '当前已生效' : '切换至该版本'}
                      </span>
                      {active && <Check className="h-3.5 w-3.5 text-[#2356D8]" />}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* 单层白卡 + 细分割线扁平模块开关矩阵（无卡片套卡片、无单卡孤立行） */}
            <SurfaceCard
              title="功能模块开关"
              icon={<Sliders className="h-3.5 w-3.5" />}
              tone="brand"
              noPadding
              extra={
                <Input
                  size="small"
                  allowClear
                  prefix={<SearchOutlined className="text-slate-400" />}
                  placeholder="筛选模块名称..."
                  value={featureKeyword}
                  onChange={(e) => setFeatureKeyword(e.target.value)}
                  style={{ width: 220 }}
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
                    const groupGridCols =
                      items.length === 1
                        ? 'grid-cols-1'
                        : items.length === 3
                        ? 'grid-cols-1 md:grid-cols-3'
                        : 'grid-cols-1 md:grid-cols-2';
                    const groupEnabled = items.filter((i) => editionConfig.features[i.key]).length;
                    return (
                      <div key={groupName}>
                        <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#FAFBFD] px-5 py-2.5">
                          <span className="text-xs font-semibold text-slate-800">{groupName}</span>
                          <span className="text-[11px] font-medium tabular-nums text-slate-500">
                            已开 {groupEnabled} / {items.length}
                          </span>
                        </div>
                        <div className={`grid gap-px bg-[#EDF2F7] ${groupGridCols}`}>
                          {items.map((item, idx) => {
                            const on = Boolean(editionConfig.features[item.key]);
                            const loading = syncingKey === `feat:${item.key}`;
                            const spanFullOnOddLast =
                              items.length > 3 && items.length % 2 === 1 && idx === items.length - 1;
                            return (
                              <div
                                key={item.key}
                                onClick={() => void handleToggleFeature(item.key)}
                                className={`flex cursor-pointer items-start justify-between gap-4 px-5 py-3.5 transition-colors ${
                                  spanFullOnOddLast ? 'md:col-span-2' : ''
                                } ${
                                  on
                                    ? 'bg-white hover:bg-[#F8FAFF]'
                                    : 'bg-[#FCFDFE] hover:bg-[#F8FAFC]'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2">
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
                                    {item.key === 'commerce.loan' && (
                                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-[#B45309] ring-1 ring-inset ring-amber-200">
                                        默认关闭
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-1 pl-3.5 text-[11.5px] leading-snug text-slate-500">
                                    {item.desc}
                                  </div>
                                  {!on && item.bypassNote && (
                                    <div className="mt-1 pl-3.5 text-[11px] font-medium text-[#0F8A5F]">
                                      {item.bypassNote}
                                    </div>
                                  )}
                                </div>
                                <span onClick={(e) => e.stopPropagation()} className="mt-0.5 shrink-0">
                                  <Switch
                                    size="small"
                                    checked={on}
                                    loading={loading}
                                    onChange={() => void handleToggleFeature(item.key)}
                                  />
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </SurfaceCard>
          </div>
        </>
      )}

      {tab === 'rbac' && (
        <>
          <MetricBand cols={3}>
            <MetricTile
              label="业务角色配置"
              value={BRAND_CONFIG.demoPersonas.length}
              unit="个角色"
              subLabel="支持全公司、部门、本人与业务关联四类范围"
              tone="brand"
              icon={<Users className="h-3.5 w-3.5" />}
            />
            <MetricTile
              label="个人特例规则"
              value={userActionOverrides.length}
              unit="条生效"
              subLabel="可对单个成员单独允许或禁止关键操作"
              tone="amber"
              icon={<Lock className="h-3.5 w-3.5" />}
            />
            <MetricTile
              label="差异化菜单角色"
              value={`${configuredMenuRolesCount} / ${BRAND_CONFIG.demoPersonas.length - 1}`}
              subLabel="按岗位精细控制业务菜单可见范围"
              tone="violet"
              icon={<Sliders className="h-3.5 w-3.5" />}
            />
          </MetricBand>

          <div className="px-4 pb-6 lg:px-6">
            <PermissionMatrixStudio
              currentPersonaId={user?.personaId}
              editionFeatures={editionConfig.features}
              roleDataScopes={roleDataScopes}
              userActionOverrides={userActionOverrides}
              roleDeniedMenus={roleDeniedMenus}
              onSetRoleDataScope={(pid, scope) => void handleSetRoleDataScope(pid, scope)}
              onSetUserActionOverride={(uid, name, perm, effect, reason) =>
                void handleSetUserActionOverride(uid, name, perm, effect, reason)
              }
              onSaveRoleMenus={(rid, denied) => void handleSaveRoleMenus(rid, denied)}
              onToggleRoleMenuAccess={toggleRoleMenuAccess}
            />
          </div>
        </>
      )}

      {tab === 'sso' && (
        <>
          <MetricBand cols={3}>
            <MetricTile
              label="已启用单点应用"
              value={`${enabledAppsCount} / ${apps.length}`}
              subLabel="支持企业内部核心系统统一身份登录"
              tone="brand"
              icon={<KeyRound className="h-3.5 w-3.5" />}
            />
            <MetricTile
              label="今日单点认证"
              value={totalAppLogins}
              unit="次"
              subLabel="覆盖门户、CRM、ERP 与技服工单系统"
              tone="emerald"
              icon={<Globe className="h-3.5 w-3.5" />}
            />
            <MetricTile
              label="支持认证协议"
              value={3}
              unit="类标准"
              subLabel="OIDC / OAuth 2.0 · SAML 2.0 · 内部令牌"
              tone="teal"
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
            />
          </MetricBand>

          <div className="px-4 pb-6 lg:px-6">
            <SurfaceCard
              title="已接入单点应用"
              badge={`${enabledAppsCount} 启用`}
              icon={<KeyRound className="h-3.5 w-3.5" />}
              noPadding
            >
              <div className="divide-y divide-[#EDF2F7]">
                {apps.map((app) => (
                  <div
                    key={app.id}
                    className={`flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-[#F8FAFF] ${
                      app.enabled ? '' : 'opacity-65'
                    }`}
                  >
                    <div className="flex min-w-[260px] flex-1 items-center gap-3.5">
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${app.tone}`}
                      >
                        <KeyRound className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-semibold text-slate-900">{app.name}</span>
                          <span className="rounded bg-[#F3F6FA] px-1.5 py-0.5 text-[10.5px] font-medium text-slate-500">
                            {app.category}
                          </span>
                        </div>
                        <div className="mt-1 truncate font-mono text-[11px] text-slate-400">
                          {app.entryUrl}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-5">
                      <CodeChip value={app.protocol} copyable={false} />
                      <span className="w-24 text-right text-xs font-medium tabular-nums text-slate-600">
                        今日 {app.todayLogins} 次
                      </span>
                      <StatusBadge value={app.enabled ? '生效中' : '已停用'} />
                      <div className="flex items-center gap-3">
                        <Switch size="small" checked={app.enabled} onChange={() => toggleApp(app.id)} />
                        {app.entryUrl.startsWith('/') && (
                          <button
                            type="button"
                            onClick={() => navigate(app.entryUrl)}
                            className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-[#2356D8] hover:underline"
                          >
                            <span>单点直达</span>
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </SurfaceCard>
          </div>
        </>
      )}

      {tab === 'sessions' && (
        <>
          <MetricBand cols={3}>
            <MetricTile
              label="当前在线会话"
              value={sessions.length}
              unit="个"
              subLabel="实时审计有效登录凭证与终端状态"
              tone="brand"
              icon={<Monitor className="h-3.5 w-3.5" />}
            />
            <MetricTile
              label="在线成员人数"
              value={uniqueSessionUsers}
              unit="人"
              subLabel="按登录账号去重统计"
              tone="emerald"
              icon={<Users className="h-3.5 w-3.5" />}
            />
            <MetricTile
              label="其他终端会话"
              value={sessions.filter((s) => !s.isCurrent).length}
              unit="个"
              subLabel="发现异常登录可随时强制下线"
              tone="amber"
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
            />
          </MetricBand>

          <div className="px-4 pb-6 lg:px-6">
            <SurfaceCard
              title="在线登录会话"
              badge={`${filteredSessions.length} 在线`}
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
              noPadding
              extra={
                <div className="flex items-center gap-2">
                  <Input
                    size="small"
                    allowClear
                    prefix={<SearchOutlined className="text-slate-400" />}
                    placeholder="搜索用户、角色、IP 或终端..."
                    value={sessionKeyword}
                    onChange={(e) => setSessionKeyword(e.target.value)}
                    style={{ width: 228 }}
                  />
                  <Button
                    size="small"
                    icon={<ReloadOutlined />}
                    loading={sessionsLoading}
                    onClick={() => void loadSessions()}
                  >
                    刷新
                  </Button>
                </div>
              }
            >
              <Table<OnlineSessionRecord>
                size="small"
                rowKey="id"
                loading={sessionsLoading}
                columns={sessionColumns}
                dataSource={filteredSessions}
                rowClassName={(record) => (record.isCurrent ? 'bg-[#F5F8FF]/65' : '')}
                pagination={filteredSessions.length > 10 ? { pageSize: 10, size: 'small' } : false}
                scroll={{ x: 820 }}
                locale={{
                  emptyText: (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前无在线会话记录" />
                  ),
                }}
              />
            </SurfaceCard>
          </div>
        </>
      )}
    </PageShell>
  );
};
