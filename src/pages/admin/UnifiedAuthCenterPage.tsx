import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Monitor,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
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
import { CodeChip, TableFooter } from '@/components/ui/TableKit';
import { useOAStore } from '@/store/OAStoreContext';
import type { PermissionCode } from '@/types/oa';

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
  { id: 'app2', name: 'CRM 客户与渠道管理子系统', protocol: 'OIDC / OAuth 2.0', entryUrl: '/application/basics/channelManage', category: '业务营销', enabled: true, todayLogins: 94, tone: 'bg-emerald-50 text-[#0F8A5F]' },
  { id: 'app3', name: 'ERP 商务合同与财务核销系统', protocol: 'SAML 2.0', entryUrl: '/application/commerce/contractsOverview', category: '业财一体', enabled: true, todayLogins: 68, tone: 'bg-amber-50 text-[#D97706]' },
  { id: 'app4', name: '经营指挥大屏与实时报表中心', protocol: '内部单点令牌', entryUrl: '/screen/command', category: '决策分析', enabled: true, todayLogins: 41, tone: 'bg-indigo-50 text-[#4338CA]' },
  { id: 'app5', name: 'AD / LDAP 企业内网域控认证源', protocol: 'LDAP / AD 域控', entryUrl: 'ldaps://ad.company.local:636', category: '身份目录', enabled: true, todayLogins: 122, tone: 'bg-cyan-50 text-[#0E7490]' },
];

const INITIAL_SESSIONS: OnlineSessionItem[] = [
  { id: 's1', user: '向望俊', role: '系统管理员', method: '账号密码', ip: '10.18.24.102', device: 'Chrome 131 · Windows 11', loginAt: '今天 09:02' },
  { id: 's2', user: '陈志远', role: '销售总监', method: '企业微信 SSO', ip: '10.18.24.145', device: 'Edge 131 · Windows 11', loginAt: '今天 09:15' },
  { id: 's3', user: '孙晓梅', role: '商务财务主管', method: '钉钉统一认证', ip: '10.18.26.38', device: 'Chrome 130 · macOS', loginAt: '今天 09:28' },
  { id: 's4', user: '王海洋', role: '高级客户经理', method: 'LDAP 域控', ip: '10.18.29.77', device: 'Chrome 131 · Windows 10', loginAt: '今天 10:04' },
];

const PERM_LABELS: { code: PermissionCode; label: string }[] = [
  { code: 'admin:access', label: '管理后台' },
  { code: 'workflow:batchApprove', label: '批量审批' },
  { code: 'data:export', label: '报表导出' },
  { code: 'data:batchDelete', label: '批量删除' },
  { code: 'field:unmaskPhone', label: '手机明文' },
  { code: 'field:unmaskAmount', label: '金额明文' },
  { code: 'channel:manage', label: '渠道管理' },
  { code: 'screen:view', label: '经营大屏' },
];

export const UnifiedAuthCenterPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, hasPermission, switchPersona, pushToast } = useOAStore();
  const [tab, setTab] = useState<'sso' | 'rbac' | 'sessions'>('sso');
  const [apps, setApps] = useState(INITIAL_PORTAL_APPS);
  const [sessions, setSessions] = useState(INITIAL_SESSIONS);

  const canPhone = hasPermission('field:unmaskPhone');
  const canAmount = hasPermission('field:unmaskAmount');

  const toggleApp = (id: string) => {
    setApps((prev) =>
      prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a))
    );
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
          onChange={(v) => setTab(v as 'sso' | 'rbac' | 'sessions')}
          options={[
            { value: 'sso', label: '统一门户 SSO 应用', count: apps.length },
            { value: 'rbac', label: '角色与脱敏矩阵', count: BRAND_CONFIG.demoPersonas.length },
            { value: 'sessions', label: '在线会话审计', count: sessions.length },
          ]}
        />
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FF] px-3 py-1 text-xs font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#2356D8]" />
          {BRAND_CONFIG.deploymentMode}
        </span>
      </FilterToolbar>

      <MetricBand cols={4}>
        <MetricTile
          label="已接通单点应用"
          value={`${apps.filter((a) => a.enabled).length} / ${apps.length}`}
          tone="brand"
          progress={Math.round((apps.filter((a) => a.enabled).length / apps.length) * 100)}
          icon={<KeyRound className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="当前鉴权角色"
          value={user?.role || '系统管理员'}
          subLabel={user?.authMethod || '账号密码'}
          tone="emerald"
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="今日统一认证次数"
          value={apps.reduce((s, a) => s + a.todayLogins, 0)}
          trend="+14.2%"
          sparkline={[280, 320, 360, 410, 470, 511]}
          tone="brand"
          icon={<UserCheck className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="在线活跃会话"
          value={sessions.length}
          unit="台终端"
          tone="amber"
          icon={<Monitor className="h-3.5 w-3.5" />}
        />
      </MetricBand>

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

      {tab === 'rbac' && (
        <div className="space-y-4 px-6 pb-6">
          {/* 实时字段脱敏效果演示条 */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C7D8FE] bg-[#EEF3FF]/65 px-4 py-3 text-xs">
            <div className="flex items-center gap-2 font-semibold text-[#1D46B8]">
              {canPhone && canAmount ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              <span>当前视角字段脱敏实测（{user?.role}）：</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 font-mono text-xs">
              <span className="rounded-md bg-white px-2.5 py-1 text-slate-700 ring-1 ring-[#DCE3EE]">
                客户手机：<strong>{maskPhone('13823118890', canPhone)}</strong>
              </span>
              <span className="rounded-md bg-white px-2.5 py-1 text-slate-700 ring-1 ring-[#DCE3EE]">
                合同底价：<strong>{maskAmount(1865000, canAmount)}</strong>
              </span>
            </div>
          </div>

          <SurfaceCard
            title="角色功能与敏感字段脱敏权限矩阵"
            icon={<Users className="h-3.5 w-3.5" />}
            tone="brand"
            noPadding
          >
            <div className="overflow-x-auto">
              <table className="oa-table min-w-[760px] text-xs">
                <thead>
                  <tr>
                    <th className="px-4 py-2.5">岗位角色</th>
                    {PERM_LABELS.map((p) => (
                      <th key={p.code} className="px-2.5 py-2.5 text-center">
                        {p.label}
                      </th>
                    ))}
                    <th className="px-4 py-2.5 text-right">实时切换</th>
                  </tr>
                </thead>
                <tbody>
                  {BRAND_CONFIG.demoPersonas.map((persona) => {
                    const isCurrent = user?.personaId === persona.id;
                    return (
                      <tr key={persona.id} className={isCurrent ? 'oa-row-selected' : 'oa-row'}>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <AvatarChip name={persona.name} size="sm" />
                            <div>
                              <div className="font-semibold text-slate-900">{persona.role}</div>
                              <div className="text-[11px] text-slate-400">{persona.department}</div>
                            </div>
                          </div>
                        </td>
                        {PERM_LABELS.map((perm) => {
                          const ok = persona.isAdmin || persona.permissions.includes(perm.code);
                          return (
                            <td key={perm.code} className="px-2.5 py-3 text-center">
                              {ok ? (
                                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200">
                                  <Check className="h-3 w-3" />
                                </span>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={isCurrent}
                            onClick={() => switchPersona(persona.id)}
                            className={
                              isCurrent
                                ? 'oa-btn-subtle h-7 px-2.5 text-[11px]'
                                : 'oa-btn-ghost h-7 px-2.5 text-[11px]'
                            }
                          >
                            {isCurrent ? '当前视角' : '切换体验'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </SurfaceCard>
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
