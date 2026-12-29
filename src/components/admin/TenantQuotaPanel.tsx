import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, CalendarClock, HardDrive, Plus, RefreshCw, Sparkles, Users } from 'lucide-react';
import type { EditionId } from '@/config/editions';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  ActionPill,
  DataTableCard,
  EmptyState,
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageSkeleton,
  ProgressBar,
  SearchPillInput,
  type StripeTone,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import {
  TENANT_EDITION_LABELS,
  TENANT_STATUS_LABELS,
  tenantApi,
  type TenantStatus,
  type TenantSummary,
  type TenantUsageSummary,
} from '@/services/api/tenant.api';
import { useOAStore } from '@/store/OAStoreContext';

const calcPct = (used: number, limit: number) =>
  limit <= 0 ? (used > 0 ? 100 : 0) : Math.min(100, Math.round((used / limit) * 100));

const barTone = (pct: number): StripeTone => (pct >= 90 ? 'rose' : pct >= 75 ? 'amber' : 'brand');

const fmtQuota = (n: number) =>
  n >= 10000 ? `${(n / 10000).toFixed(n % 10000 === 0 ? 0 : 1)} 万` : n.toLocaleString('zh-CN');

const fmtStorage = (mb: number) =>
  mb >= 1024 ? `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB` : `${mb.toLocaleString('zh-CN')} MB`;

interface TenantFormState {
  name: string;
  code: string;
  editionId: EditionId;
  status: TenantStatus;
  maxSeats: number;
  dailyAiTokenLimit: number;
  storageQuotaGb: number;
  expireDate: string;
  adminName: string;
  adminUsername: string;
  adminPassword: string;
}

const EMPTY_FORM: TenantFormState = {
  name: '', code: '', editionId: 'pro', status: 'active', maxSeats: 100,
  dailyAiTokenLimit: 2000000, storageQuotaGb: 20, expireDate: '2027-12-31',
  adminName: '', adminUsername: '', adminPassword: '',
};

export const TenantQuotaPanel: React.FC = () => {
  const { user, pushToast } = useOAStore();
  const isPlatformAdmin = Boolean(user?.isAdmin && (!user.tenantId || user.tenantId === 'default'));

  const [usage, setUsage] = useState<TenantUsageSummary | null>(null);
  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<TenantSummary | null>(null);
  const [form, setForm] = useState<TenantFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [listFailed, setListFailed] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TenantStatus>('all');

  const loadData = useCallback(async () => {
    setLoading(true);
    setListFailed(false);
    try {
      const [u, list] = await Promise.all([
        tenantApi.getTenantUsage(),
        isPlatformAdmin ? tenantApi.listTenants().catch(() => { setListFailed(true); return []; }) : Promise.resolve([]),
      ]);
      setUsage(u);
      setLoadFailed(false);
      setTenants(list);
    } catch (e) {
      setLoadFailed(true);
      pushToast(e instanceof Error ? e.message : '加载企业配额失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [isPlatformAdmin, pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setDrawerOpen(true);
  };

  const openEdit = (item: TenantSummary) => {
    setEditing(item);
    setForm({
      name: item.name, code: item.code, editionId: item.editionId, status: item.status,
      maxSeats: item.maxSeats, dailyAiTokenLimit: item.dailyAiTokenLimit,
      storageQuotaGb: Math.max(1, Math.round(item.storageQuotaMb / 1024)),
      expireDate: item.expireDate || '', adminName: '', adminUsername: '', adminPassword: '',
    });
    setDrawerOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      if (editing) {
        await tenantApi.updateTenant(editing.id, {
          name: form.name,
          editionId: form.editionId,
          status: form.status,
          maxSeats: Number(form.maxSeats) || 50,
          dailyAiTokenLimit: Number(form.dailyAiTokenLimit) || 0,
          storageQuotaMb: Math.max(1, Number(form.storageQuotaGb) || 10) * 1024,
          expireDate: form.expireDate,
        });
        pushToast(`已更新「${form.name}」空间配额`, 'success');
      } else {
        await tenantApi.createTenant({
          code: form.code,
          name: form.name,
          editionId: form.editionId,
          maxSeats: Number(form.maxSeats) || 50,
          dailyAiTokenLimit: Number(form.dailyAiTokenLimit),
          storageQuotaMb: Math.max(1, Number(form.storageQuotaGb) || 20) * 1024,
          expireDate: form.expireDate,
          adminName: form.adminName,
          adminUsername: form.adminUsername,
          adminPassword: form.adminPassword,
        });
        pushToast(`已开通企业空间「${form.name}」`, 'success');
      }
      setDrawerOpen(false);
      await loadData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存企业空间失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const filteredTenants = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return tenants.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!kw) return true;
      return (
        item.name.toLowerCase().includes(kw) ||
        item.code.toLowerCase().includes(kw) ||
        TENANT_EDITION_LABELS[item.editionId].toLowerCase().includes(kw)
      );
    });
  }, [tenants, keyword, statusFilter]);

  const tenantCounts = useMemo(
    () => ({
      all: tenants.length,
      active: tenants.filter((t) => t.status === 'active').length,
      inactive: tenants.filter((t) => t.status !== 'active').length,
    }),
    [tenants]
  );

  const seatPct = usage ? calcPct(usage.activeSeats, usage.maxSeats) : 0;
  const aiPct = usage ? calcPct(usage.todayAiTokensUsed, usage.dailyAiTokenLimit) : 0;
  const storagePct = usage ? calcPct(usage.storageUsedMb, usage.storageQuotaMb) : 0;

  if (loading && !usage) return <PageSkeleton variant="dashboard" />;

  return (
    <div className="min-w-0 pb-6">
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {usage && (
            <>
              <span className="truncate text-xs font-semibold text-slate-900">{usage.name}</span>
              <CodeChip value={usage.code} copyable={false} className="hidden sm:inline-flex" />
              <StatusBadge value={TENANT_STATUS_LABELS[usage.status]} />
              <span className="hidden rounded-full border border-[#C7D8FE] bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] sm:inline">
                {TENANT_EDITION_LABELS[usage.editionId]}
              </span>
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" disabled={loading} onClick={() => void loadData()} className="oa-btn-ghost h-8 px-2.5 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="sr-only sm:not-sr-only">刷新</span>
          </button>
          {isPlatformAdmin && (
            <button type="button" onClick={openCreate} className="oa-btn-brand h-8 px-3 text-xs">
              <Plus className="h-3.5 w-3.5" />
              新增企业租户
            </button>
          )}
        </div>
      </FilterToolbar>
      {(loadFailed || listFailed) && (
        <div role="alert" className="bg-amber-50 px-4 py-2 text-xs text-amber-900">
          {loadFailed ? '企业配额加载失败，请刷新' : '企业空间列表加载失败，请刷新'}
        </div>
      )}

      {usage && (
        <MetricBand cols={4}>
          <MetricTile
            label="在职账号席位"
            value={usage.activeSeats.toLocaleString('zh-CN')}
            unit="人"
            subLabel={`上限 ${usage.maxSeats.toLocaleString('zh-CN')} 人`}
            icon={<Users className="h-3.5 w-3.5" />}
            tone={barTone(seatPct)}
            progress={seatPct}
          />
          <MetricTile
            label="今日智能体额度"
            value={fmtQuota(usage.todayAiTokensUsed)}
            subLabel={`日上限 ${fmtQuota(usage.dailyAiTokenLimit)}`}
            icon={<Sparkles className="h-3.5 w-3.5" />}
            tone={barTone(aiPct)}
            progress={aiPct}
          />
          <MetricTile
            label="附件存储空间"
            value={fmtStorage(usage.storageUsedMb)}
            subLabel={`总配额 ${fmtStorage(usage.storageQuotaMb)}`}
            icon={<HardDrive className="h-3.5 w-3.5" />}
            tone={barTone(storagePct)}
            progress={storagePct}
          />
          <MetricTile
            label="套餐有效期"
            value={usage.expireDate || '长期有效'}
            subLabel={TENANT_EDITION_LABELS[usage.editionId]}
            badge={TENANT_STATUS_LABELS[usage.status]}
            badgeTone={usage.status === 'active' ? 'emerald' : 'amber'}
            icon={<CalendarClock className="h-3.5 w-3.5" />}
            tone={usage.status === 'active' ? 'emerald' : 'amber'}
          />
        </MetricBand>
      )}

      {isPlatformAdmin && (
        <DataTableCard>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 sm:px-5">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <FilterPillGroup
                layoutId="tenant-quota-status-pills"
                value={statusFilter}
                onChange={(v) => setStatusFilter(v as 'all' | TenantStatus)}
                options={[
                  { value: 'all', label: '全部企业', count: tenantCounts.all },
                  { value: 'active', label: '生效中', count: tenantCounts.active },
                  { value: 'suspended', label: '已停用', count: tenants.filter((t) => t.status === 'suspended').length },
                  { value: 'expired', label: '已过期', count: tenants.filter((t) => t.status === 'expired').length },
                ]}
              />
            </div>
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              className="w-full sm:w-auto"
              placeholder="搜企业名称或编码"
              widthClass="w-full sm:w-52"
            />
          </div>

          {listFailed || (loadFailed && !tenants.length) ? (
            <EmptyState title="暂时无法显示企业列表" action={
              <button type="button" className="oa-btn-ghost h-8 px-3 text-xs" disabled={loading} onClick={() => void loadData()}>重新加载</button>
            } />
          ) : filteredTenants.length === 0 ? (
            <EmptyState
              icon={<Building2 className="h-5 w-5 text-[#2356D8]" />}
              action={(keyword || statusFilter !== 'all') && (
                <button type="button" className="oa-btn-ghost h-8 px-3 text-xs" onClick={() => { setKeyword(''); setStatusFilter('all'); }}>
                  清空筛选
                </button>
              )}
              title={keyword || statusFilter !== 'all' ? '未找到匹配的企业空间' : '暂无已开通的企业租户'}
            />
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table aria-label="企业空间及配额" className="oa-table w-full min-w-[880px] text-xs">
                  <thead>
                    <tr>
                      <th className="py-2.5 pl-5 pr-3">企业名称与空间编码</th>
                      <th className="px-3 py-2.5">套餐版本</th>
                      <th className="px-3 py-2.5">席位水位</th>
                      <th className="px-3 py-2.5">今日智能体额度</th>
                      <th className="px-3 py-2.5">存储与到期日</th>
                      <th className="px-3 py-2.5">状态</th>
                      <th className="py-2.5 pl-3 pr-5 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTenants.map((item) => {
                      const itemSeatPct = calcPct(item.activeSeats, item.maxSeats);
                      return (
                        <tr key={item.id} className="oa-row">
                          <td className="py-3 pl-5 pr-3">
                            <div className="font-semibold text-slate-900">{item.name}</div>
                            <div className="mt-0.5">
                              <CodeChip value={item.code} copyable={false} />
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <span className="rounded-full border border-[#C7D8FE] bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
                              {TENANT_EDITION_LABELS[item.editionId]}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                            <div className="mb-1 text-[11.5px] font-medium text-slate-700">
                              {item.activeSeats} <span className="text-slate-400">/ {item.maxSeats} 人</span>
                            </div>
                            <ProgressBar value={itemSeatPct} widthClass="w-20" tone={barTone(itemSeatPct)} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 tabular-nums text-slate-600">
                            <span className="font-semibold text-slate-900">{fmtQuota(item.todayAiTokensUsed)}</span>
                            <span className="text-slate-400"> / {fmtQuota(item.dailyAiTokenLimit)}</span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 tabular-nums text-slate-500">
                            <div>{fmtStorage(item.storageUsedMb)} / {fmtStorage(item.storageQuotaMb)}</div>
                            <div className="mt-0.5 text-[11px] text-slate-400">到期 {item.expireDate || '长期有效'}</div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <StatusBadge value={TENANT_STATUS_LABELS[item.status]} />
                          </td>
                          <td className="whitespace-nowrap py-3 pl-3 pr-5 text-right">
                            <ActionPill variant="neutral" onClick={() => openEdit(item)}>
                              调整配额
                            </ActionPill>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-[#EDF2F7] md:hidden">
                {filteredTenants.map((item) => {
                  const itemSeatPct = calcPct(item.activeSeats, item.maxSeats);
                  return (
                    <div key={item.id} className="space-y-2.5 p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="truncate font-bold text-slate-900">{item.name}</span>
                          <CodeChip value={item.code} copyable={false} />
                          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                            {TENANT_EDITION_LABELS[item.editionId]}
                          </span>
                        </div>
                        <StatusBadge value={TENANT_STATUS_LABELS[item.status]} />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-slate-500 tabular-nums">
                        <span>席位 {item.activeSeats} / {item.maxSeats}</span>
                        <span>日额度 {fmtQuota(item.todayAiTokensUsed)} / {fmtQuota(item.dailyAiTokenLimit)}</span>
                        <span>存储 {fmtStorage(item.storageUsedMb)} / {fmtStorage(item.storageQuotaMb)}</span>
                        <span>到期 {item.expireDate || '长期'}</span>
                      </div>
                      <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-2">
                        <ProgressBar value={itemSeatPct} widthClass="w-24" tone={barTone(itemSeatPct)} />
                        <ActionPill variant="neutral" onClick={() => openEdit(item)}>
                          调整配额
                        </ActionPill>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </DataTableCard>
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => !saving && setDrawerOpen(false)}
        title={editing ? `调整配额 · ${editing.name}` : '新增企业租户'}
        subtitle={editing ? `空间编码 ${editing.code}` : undefined}
        widthClass="max-w-lg"
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <button type="button" disabled={saving} onClick={() => setDrawerOpen(false)} className="oa-btn-ghost h-8 px-3 text-xs">取消</button>
            <button type="submit" form="tenant-quota-form" disabled={saving} className="oa-btn-brand h-8 px-4 text-xs">
              {saving ? '提交中...' : editing ? '保存变更' : '立即开通'}
            </button>
          </div>
        }
      >
        <form id="tenant-quota-form" aria-busy={saving} onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <DrawerSection title="企业空间与套餐" icon={<Building2 className="h-3.5 w-3.5" />} tone="brand">
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="tenant-name" className="mb-1 block font-medium text-slate-600">企业名称</label>
                <input required id="tenant-name" autoFocus value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} placeholder="如：华东网安系统集成有限公司" className="oa-input h-9" />
              </div>
              <div>
                <label htmlFor="tenant-code" className="mb-1 block font-medium text-slate-600">租户编码</label>
                <input required disabled={Boolean(editing)} id="tenant-code" value={form.code} onChange={(e) => setForm((p) => ({ ...p, code: e.target.value.toLowerCase().trim() }))} placeholder="如 huadong-sec" className="oa-input h-9 font-mono disabled:bg-slate-50 disabled:text-slate-400" />
              </div>
              <div>
                <label htmlFor="tenant-editionId" className="mb-1 block font-medium text-slate-600">套餐版本</label>
                <select id="tenant-editionId" value={form.editionId} onChange={(e) => setForm((p) => ({ ...p, editionId: e.target.value as EditionId }))} className="oa-input h-9">
                  <option value="basic">基础版</option>
                  <option value="elite">精锐版</option>
                  <option value="pro">专业版</option>
                  <option value="enterprise">旗舰版</option>
                </select>
              </div>
              <div>
                <label htmlFor="tenant-maxSeats" className="mb-1 block font-medium text-slate-600">在职席位上限</label>
                <input type="number" min={1} required id="tenant-maxSeats" value={form.maxSeats} onChange={(e) => setForm((p) => ({ ...p, maxSeats: Number(e.target.value) }))} className="oa-input h-9 tabular-nums" />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between gap-1">
                  <label htmlFor="tenant-dailyAiTokenLimit" className="font-medium text-slate-600">智能体每日上限</label>
                  <span className="text-[11px] font-medium tabular-nums text-[#2356D8]">{fmtQuota(Number(form.dailyAiTokenLimit) || 0)}</span>
                </div>
                <input type="number" min={0} step={1} required id="tenant-dailyAiTokenLimit" value={form.dailyAiTokenLimit} onChange={(e) => setForm((p) => ({ ...p, dailyAiTokenLimit: Number(e.target.value) }))} className="oa-input h-9 tabular-nums" />
              </div>
              <div>
                <label htmlFor="tenant-storageQuotaGb" className="mb-1 block font-medium text-slate-600">存储配额（GB）</label>
                <input type="number" min={1} required id="tenant-storageQuotaGb" value={form.storageQuotaGb} onChange={(e) => setForm((p) => ({ ...p, storageQuotaGb: Number(e.target.value) }))} className="oa-input h-9 tabular-nums" />
              </div>
              <div>
                <label htmlFor="tenant-expireDate" className="mb-1 block font-medium text-slate-600">套餐有效期</label>
                <input type="date" disabled={editing?.id === 'default'} id="tenant-expireDate" value={form.expireDate} onChange={(e) => setForm((p) => ({ ...p, expireDate: e.target.value }))} className="oa-input h-9 tabular-nums" />
              </div>
              {editing && editing.id !== 'default' && (
                <div className="sm:col-span-2">
                  <label htmlFor="tenant-status" className="mb-1 block font-medium text-slate-600">空间状态</label>
                  <select id="tenant-status" value={form.status} onChange={(e) => setForm((p) => ({ ...p, status: e.target.value as TenantStatus }))} className="oa-input h-9">
                    <option value="active">生效中</option>
                    <option value="suspended">已停用</option>
                    <option value="expired">已到期</option>
                  </select>
                </div>
              )}
            </div>
          </DrawerSection>
          {!editing && (
            <DrawerSection title="初始管理员账号" icon={<Users className="h-3.5 w-3.5" />} tone="emerald">
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div>
                  <label htmlFor="tenant-adminName" className="mb-1 block font-medium text-slate-600">管理员姓名</label>
                  <input required id="tenant-adminName" value={form.adminName} onChange={(e) => setForm((p) => ({ ...p, adminName: e.target.value }))} placeholder="如：周明远" className="oa-input h-9" />
                </div>
                <div>
                  <label htmlFor="tenant-adminUsername" className="mb-1 block font-medium text-slate-600">登录账号</label>
                  <input required id="tenant-adminUsername" value={form.adminUsername} onChange={(e) => setForm((p) => ({ ...p, adminUsername: e.target.value }))} placeholder="如：zhoumy" className="oa-input h-9 font-mono" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="tenant-adminPassword" className="mb-1 block font-medium text-slate-600">初始登录密码</label>
                  <input type="password" required minLength={6} autoComplete="new-password" id="tenant-adminPassword" value={form.adminPassword} onChange={(e) => setForm((p) => ({ ...p, adminPassword: e.target.value }))} placeholder="至少 6 位字符" className="oa-input h-9" />
                </div>
              </div>
            </DrawerSection>
          )}
        </form>
      </Drawer>
    </div>
  );
};
