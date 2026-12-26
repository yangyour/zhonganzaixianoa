import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  Monitor,
  ShieldCheck,
  Sliders,
  UserCheck,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import {
  EDITION_LIST,
  EDITION_PACKAGES,
  FEATURE_META_LIST,
  countEnabledFeatures,
  type FeatureMetaItem,
} from '@/config/editions';
import { StatusBadge } from '@/components/common/StatusBadge';
import { maskAmount, maskPhone } from '@/components/common/PermissionGuard';
import {
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { PermissionMatrixStudio } from '@/components/ui/PermissionMatrixStudio';
import { CodeChip, TableFooter } from '@/components/ui/TableKit';
import { useOAStore } from '@/store/OAStoreContext';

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

interface OnlineSessionItem {
  id: string;
  user: string;
  role: string;
  method: string;
  ip: string;
  device: string;
  loginAt: string;
}

const INITIAL_PORTAL_APPS: PortalAppItem[] = [
  { id: 'app1', name: '智企 OA 协同与审批中心', protocol: 'OIDC / OAuth 2.0', entryUrl: '/application/synergy/enterprisePortal', category: '核心办公', enabled: true, todayLogins: 186, tone: 'bg-[#EEF3FF] text-[#2356D8]' },
  { id: 'app2', name: 'CRM 客户与项目管理子系统', protocol: 'OIDC / OAuth 2.0', entryUrl: '/application/sales/projectManage', category: '销售打单', enabled: true, todayLogins: 128, tone: 'bg-emerald-50 text-[#0F8A5F]' },
  { id: 'app3', name: '内部 ERP 与财务核销集成网关', protocol: 'SAML 2.0', entryUrl: '/application/commerce/contractsOverview', category: '业财一体', enabled: true, todayLogins: 68, tone: 'bg-amber-50 text-[#D97706]' },
  { id: 'app4', name: '外部 MSP 技服工单双向通道', protocol: 'OIDC / OAuth 2.0', entryUrl: '/application/consign/serviceManagementOverview', category: '技服打通', enabled: true, todayLogins: 52, tone: 'bg-cyan-50 text-[#0E7490]' },
  { id: 'app5', name: '经营指挥大屏与实时报表中心', protocol: '内部单点令牌', entryUrl: '/screen/command', category: '决策分析', enabled: true, todayLogins: 41, tone: 'bg-indigo-50 text-[#4338CA]' },
];

const INITIAL_SESSIONS: OnlineSessionItem[] = [
  { id: 's1', user: '向望俊', role: '系统管理员', method: '账号密码', ip: '10.18.24.102', device: 'Chrome 131 · Windows 11', loginAt: '今天 09:02' },
  { id: 's2', user: '陈志远', role: '销售总监（主管）', method: '企业微信 SSO', ip: '10.18.24.145', device: 'Edge 131 · Windows 11', loginAt: '今天 09:15' },
  { id: 's3', user: '王海洋', role: '客户经理（可下载）', method: 'LDAP 域控', ip: '10.18.29.77', device: 'Chrome 131 · Windows 10', loginAt: '今天 09:34' },
  { id: 's4', user: '方明', role: '客户经理（禁下载）', method: '企业微信 SSO', ip: '10.18.29.88', device: 'Chrome 131 · Windows 11', loginAt: '今天 09:41' },
  { id: 's5', user: '李嘉豪', role: '售前架构师', method: '钉钉统一认证', ip: '10.18.26.38', device: 'Chrome 130 · macOS', loginAt: '今天 10:04' },
];

export const UnifiedAuthCenterPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    editionConfig,
    switchEdition,
    toggleFeature,
    userActionOverrides,
    setUserActionOverride,
    roleDeniedMenus,
    toggleRoleMenuAccess,
    roleDataScopes,
    setRoleDataScope,
    hasPermission,
    switchPersona,
    visibleCustomers,
    visibleProjects,
    customers,
    projects,
    pushToast,
  } = useOAStore();

  const [tab, setTab] = useState<'edition' | 'rbac' | 'sso' | 'sessions'>('edition');
  const [apps, setApps] = useState(INITIAL_PORTAL_APPS);
  const [sessions, setSessions] = useState(INITIAL_SESSIONS);

  const canPhone = hasPermission('field:unmaskPhone');
  const canAmount = hasPermission('field:unmaskAmount');
  const canExport = hasPermission('data:export');
  const canDownload = hasPermission('data:download');

  const activeEdition = EDITION_PACKAGES[editionConfig.editionId];
  const enabledCount = countEnabledFeatures(editionConfig.features);

  const groupedFeatures = useMemo(() => {
    const map = new Map<FeatureMetaItem['group'], FeatureMetaItem[]>();
    for (const item of FEATURE_META_LIST) {
      const list = map.get(item.group) || [];
      list.push(item);
      map.set(item.group, list);
    }
    return Array.from(map.entries());
  }, []);

  const toggleApp = (id: string) => {
    setApps((prev) => prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)));
    pushToast('单点登录应用接入状态已更新', 'success');
  };

  const kickSession = (s: OnlineSessionItem) => {
    setSessions((prev) => prev.filter((item) => item.id !== s.id));
    pushToast(`已强制下线 ${s.user}（${s.ip}）的当前会话`, 'warning');
  };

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
            { value: 'sso', label: '单点登录 SSO 应用', count: apps.length },
            { value: 'sessions', label: '在线会话审计', count: sessions.length },
          ]}
        />
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FF] px-3 py-1 text-xs font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#2356D8]" />
          当前版本：{activeEdition.name.split('（')[0]} · {enabledCount}/{FEATURE_META_LIST.length} 模块
        </span>
      </FilterToolbar>

      <MetricBand cols={4}>
        <MetricTile
          label="激活商业版本"
          value={activeEdition.name.split('（')[0]}
          subLabel={`${activeEdition.priceHint} · ${activeEdition.teamScale}`}
          tone="brand"
          icon={<Layers className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="已启用功能模块"
          value={`${enabledCount} / ${FEATURE_META_LIST.length}`}
          progress={Math.round((enabledCount / FEATURE_META_LIST.length) * 100)}
          subLabel="按需开关各业务模块"
          tone="emerald"
          icon={<Sliders className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="当前角色可见数据范围"
          value={`${visibleProjects.length} 项 / ${visibleCustomers.length} 客`}
          subLabel={`全量 ${projects.length} 项目 · ${customers.length} 客户（实时隔离）`}
          tone="amber"
          icon={<UserCheck className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="个人级动作 Override"
          value={userActionOverrides.length}
          unit="条差异规则"
          subLabel="支持同级人员独立控制下载/导出"
          tone="violet"
          icon={<Lock className="h-3.5 w-3.5" />}
        />
      </MetricBand>

      {tab === 'edition' && (
        <div className="space-y-4 px-6 pb-6">
          {/* 4 套商业版本一键切换卡 */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            {EDITION_LIST.map((ed) => {
              const active = editionConfig.editionId === ed.id;
              const edCount = countEnabledFeatures(ed.features);
              return (
                <button
                  key={ed.id}
                  type="button"
                  onClick={() => switchEdition(ed.id)}
                  className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition ${
                    active
                      ? 'border-[#2356D8] bg-[#EEF3FF]/65 shadow-[0_4px_14px_rgba(35,86,216,0.12)] ring-1 ring-[#2356D8]'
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
                    <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                      适用：{ed.teamScale} · 含 {edCount} 个模块
                    </div>
                    <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500">{ed.summary}</p>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-[#E8EDF5] pt-2.5 text-[11px] font-semibold">
                    <span className={active ? 'text-[#2356D8]' : 'text-slate-400 group-hover:text-[#2356D8]'}>
                      {active ? '当前已生效' : '点击一键切换此套餐'}
                    </span>
                    {active && <Check className="h-3.5 w-3.5 text-[#2356D8]" />}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 26 项原子功能点选开关面板 */}
          <SurfaceCard
            title="单底座全量功能模块开关（点选即生效 · 关闭模块自动松耦合降级）"
            icon={<Sliders className="h-3.5 w-3.5" />}
            tone="brand"
          >
            <div className="space-y-4">
              {groupedFeatures.map(([groupName, items]) => (
                <div key={groupName}>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">{groupName}</span>
                    <span className="text-[11px] tabular-nums text-slate-400">
                      已开 {items.filter((i) => editionConfig.features[i.key]).length} / {items.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                    {items.map((item) => {
                      const on = Boolean(editionConfig.features[item.key]);
                      return (
                        <div
                          key={item.key}
                          onClick={() => toggleFeature(item.key)}
                          className={`flex cursor-pointer items-start justify-between gap-3 rounded-lg border p-3 transition ${
                            on
                              ? 'border-[#C7D8FE] bg-[#F8FAFF]'
                              : 'border-[#E2E8F0] bg-white opacity-75 hover:opacity-100'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold text-slate-900">{item.label}</span>
                              {item.key === 'commerce.loan' && (
                                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-[#B45309] ring-1 ring-amber-200">
                                  本期默认关
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] leading-snug text-slate-500">
                              {item.desc}
                            </div>
                            {item.bypassNote && (
                              <div className="mt-1 text-[10.5px] font-medium text-[#0F8A5F]">
                                {item.bypassNote}
                              </div>
                            )}
                          </div>
                          <span
                            className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                              on ? 'bg-[#2356D8]' : 'bg-slate-300'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                                on ? 'translate-x-5' : 'translate-x-0.5'
                              }`}
                            />
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </SurfaceCard>
        </div>
      )}

      {tab === 'rbac' && (
        <div className="space-y-4 px-6 pb-6">
          {/* 当前视角实测回显条 */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C7D8FE] bg-[#EEF3FF]/65 px-4 py-3 text-xs">
            <div className="flex items-center gap-2 font-semibold text-[#1D46B8]">
              {canPhone && canAmount ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              <span>
                当前视角实测（{user?.name} · {user?.role}）：
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <span className="rounded-md bg-white px-2.5 py-1 text-slate-700 ring-1 ring-[#DCE3EE]">
                可见客户/项目：<strong>{visibleCustomers.length} 家 / {visibleProjects.length} 个</strong>
              </span>
              <span className="rounded-md bg-white px-2.5 py-1 text-slate-700 ring-1 ring-[#DCE3EE]">
                导出/下载：
                <strong className={canExport && canDownload ? 'text-[#0F8A5F]' : 'text-[#DC2626]'}>
                  {canExport ? '可导出' : '禁导出'} · {canDownload ? '可下载' : '禁下载'}
                </strong>
              </span>
              <span className="rounded-md bg-white px-2.5 py-1 font-mono text-slate-700 ring-1 ring-[#DCE3EE]">
                手机：{maskPhone('13823118890', canPhone)} · 金额：{maskAmount(1865000, canAmount)}
              </span>
            </div>
          </div>

          <PermissionMatrixStudio
            currentPersonaId={user?.personaId}
            roleDataScopes={roleDataScopes}
            userActionOverrides={userActionOverrides}
            roleDeniedMenus={roleDeniedMenus}
            onSetRoleDataScope={setRoleDataScope}
            onSetUserActionOverride={setUserActionOverride}
            onSwitchPersona={switchPersona}
            onToggleRoleMenuAccess={toggleRoleMenuAccess}
          />
        </div>
      )}

      {tab === 'sso' && (
        <div className="grid grid-cols-1 gap-3.5 px-6 pb-6 md:grid-cols-2 xl:grid-cols-3">
          {apps.map((app) => (
            <div
              key={app.id}
              className={`group flex flex-col justify-between rounded-xl border bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition hover:border-[#9BB8FD] hover:shadow-[0_6px_18px_rgba(35,86,216,0.08)] ${
                app.enabled ? 'border-[#E2E8F0]' : 'border-dashed border-[#CBD5E1] opacity-75'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${app.tone}`}>
                      <KeyRound className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-[13px] font-semibold text-slate-900">{app.name}</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">{app.category}</div>
                    </div>
                  </div>
                  <StatusBadge value={app.enabled ? '生效中' : '已停用'} />
                </div>

                <div className="mt-3.5 flex items-center justify-between rounded-lg bg-[#F8FAFC] px-3 py-2 text-[11px]">
                  <CodeChip value={app.protocol} copyable={false} />
                  <span className="font-semibold tabular-nums text-slate-700">今日 {app.todayLogins} 次</span>
                </div>
                <div className="mt-2 truncate font-mono text-[11px] text-slate-400">{app.entryUrl}</div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-[#EDF2F7] pt-3">
                <button
                  type="button"
                  onClick={() => toggleApp(app.id)}
                  className="oa-btn-ghost h-7 px-2.5 text-[11px]"
                >
                  {app.enabled ? '停用接入' : '启用接入'}
                </button>
                {app.entryUrl.startsWith('/') && (
                  <button
                    type="button"
                    onClick={() => navigate(app.entryUrl)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#2356D8] hover:underline"
                  >
                    <span>单点直达</span>
                    <ExternalLink className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'sessions' && (
        <DataTableCard>
          <table className="oa-table text-xs">
            <thead>
              <tr>
                <th className="px-5 py-2.5">在线用户</th>
                <th className="px-4 py-2.5">岗位角色</th>
                <th className="px-4 py-2.5">统一认证方式</th>
                <th className="px-4 py-2.5">终端与内网 IP</th>
                <th className="px-4 py-2.5">登录时间</th>
                <th className="px-5 py-2.5 text-right">会话控制</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id} className="oa-row">
                  <td className="px-5 py-3">
                    <AvatarChip name={s.user} showName size="sm" />
                  </td>
                  <td className="px-4 py-3 text-slate-600">{s.role}</td>
                  <td className="px-4 py-3">
                    <CodeChip value={s.method} copyable={false} />
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    <span className="font-mono text-[11px] font-medium text-slate-700">{s.ip}</span> · {s.device}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-slate-500">{s.loginAt}</td>
                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => kickSession(s)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-[11px] font-medium text-[#DC2626] transition hover:bg-rose-50"
                    >
                      <LogOut className="h-3 w-3" />
                      强制下线
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableFooter total={sessions.length} />
        </DataTableCard>
      )}
    </PageShell>
  );
};
