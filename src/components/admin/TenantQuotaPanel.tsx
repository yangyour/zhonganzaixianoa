import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, CalendarClock, HardDrive, Pencil, Plus, RefreshCw, Sparkles, Users } from 'lucide-react';
import type { EditionId } from '@/config/editions';
import { Drawer } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { FilterToolbar, PageSkeleton, ProgressBar, SurfaceCard, type StripeTone } from '@/components/ui/StripeKit';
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

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [u, list] = await Promise.all([
        tenantApi.getTenantUsage(),
        isPlatformAdmin ? tenantApi.listTenants().catch(() => []) : Promise.resolve([]),
      ]);
      setUsage(u);
      setTenants(list);
    } catch (e) {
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

  const quotaRows = useMemo(() => {
    if (!usage) return [];
    const seatPct = calcPct(usage.activeSeats, usage.maxSeats);
    const aiPct = calcPct(usage.todayAiTokensUsed, usage.dailyAiTokenLimit);
    const storagePct = calcPct(usage.storageUsedMb, usage.storageQuotaMb);
    return [
      { key: 'seats', label: '在职账号席位', icon: <Users className="h-4 w-4 text-[#2356D8]" />, used: `${usage.activeSeats.toLocaleString('zh-CN')} 人`, limit: `上限 ${usage.maxSeats.toLocaleString('zh-CN')} 人`, pct: seatPct, tone: barTone(seatPct) },
      { key: 'ai', label: '今日智能体额度', icon: <Sparkles className="h-4 w-4 text-[#0E7490]" />, used: fmtQuota(usage.todayAiTokensUsed), limit: `日上限 ${fmtQuota(usage.dailyAiTokenLimit)}`, pct: aiPct, tone: barTone(aiPct) },
      { key: 'storage', label: '附件存储空间', icon: <HardDrive className="h-4 w-4 text-[#0F8A5F]" />, used: fmtStorage(usage.storageUsedMb), limit: `配额 ${fmtStorage(usage.storageQuotaMb)}`, pct: storagePct, tone: barTone(storagePct) },
    ];
  }, [usage]);

  if (loading && !usage) return <PageSkeleton variant="cards" />;

  return (
    <div className="min-w-0">
      <FilterToolbar className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {usage && (
            <>
              <span className="truncate text-xs font-semibold text-slate-900">{usage.name}</span>
              <span className="hidden sm:inline rounded-md bg-[#EEF3FF] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1D46B8]">{usage.code}</span>
              <StatusBadge value={TENANT_STATUS_LABELS[usage.status]} />
              <span className="hidden sm:inline rounded-full bg-[#F3F6FA] px-2 py-0.5 text-[11px] font-medium text-slate-600">{TENANT_EDITION_LABELS[usage.editionId]}</span>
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

      <div className="space-y-4 px-3 pb-6 pt-4 sm:px-4 lg:px-6">
        {usage && (
          <SurfaceCard title="本企业资源配额与套餐" icon={<Building2 className="h-3.5 w-3.5" />} tone="brand" badge={TENANT_EDITION_LABELS[usage.editionId]} noPadding>
            <div className="grid grid-cols-1 divide-y divide-[#EDF2F7] md:grid-cols-2 md:divide-x md:divide-y-0 lg:grid-cols-4">
              {quotaRows.map((row) => (
                <div key={row.key} className="space-y-2.5 px-4 py-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">{row.icon}{row.label}</span>
                    <span className="text-[11px] tabular-nums text-slate-400">{row.limit}</span>
                  </div>
                  <div className="text-[18px] font-bold tracking-tight text-slate-900 tabular-nums">{row.used}</div>
                  <ProgressBar value={row.pct} widthClass="w-full max-w-[160px]" tone={row.tone} />
                </div>
              ))}
              <div className="space-y-2.5 border-t border-[#EDF2F7] px-4 py-4 lg:border-t-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                    <CalendarClock className="h-4 w-4 text-[#D97706]" />
                    套餐有效期
                  </span>
                  <StatusBadge value={TENANT_STATUS_LABELS[usage.status]} />
                </div>
                <div className="text-[18px] font-bold tracking-tight text-slate-900 tabular-nums">{usage.expireDate || '长期有效'}</div>
                <div className="text-[11.5px] text-slate-500">当前版本：{TENANT_EDITION_LABELS[usage.editionId]}</div>
              </div>
            </div>
          </SurfaceCard>
        )}

        {isPlatformAdmin && (
          <SurfaceCard title="企业租户空间清单" icon={<Building2 className="h-3.5 w-3.5" />} tone="emerald" badge={`${tenants.length} 家`} noPadding>
            <div className="divide-y divide-[#EDF2F7]">
              {tenants.map((item) => {
                const seatPct = calcPct(item.activeSeats, item.maxSeats);
                return (
                  <div key={item.id} className="flex flex-col gap-3 px-4 py-3.5 transition hover:bg-[#FAFBFD] md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[13px] font-bold text-slate-900">{item.name}</span>
                        <span className="rounded bg-[#F3F6FA] px-1.5 py-0.5 font-mono text-[11px] text-slate-600">{item.code}</span>
                        <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">{TENANT_EDITION_LABELS[item.editionId]}</span>
                        <StatusBadge value={TENANT_STATUS_LABELS[item.status]} />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-slate-500 tabular-nums">
                        <span>席位 {item.activeSeats} / {item.maxSeats}</span>
                        <span>日额度 {fmtQuota(item.todayAiTokensUsed)} / {fmtQuota(item.dailyAiTokenLimit)}</span>
                        <span>存储 {fmtStorage(item.storageUsedMb)} / {fmtStorage(item.storageQuotaMb)}</span>
                        <span>到期 {item.expireDate || '长期'}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-3 md:justify-end">
                      <ProgressBar value={seatPct} widthClass="w-20" tone={barTone(seatPct)} />
                      <button type="button" onClick={() => openEdit(item)} className="oa-btn-ghost h-7 px-2.5 text-[11.5px]">
                        <Pencil className="h-3 w-3" />
                        调整配额
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </SurfaceCard>
        )}
      </div>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? `调整配额 · ${editing.name}` : '新增企业租户'}
        widthClass="max-w-lg"
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <button type="button" onClick={() => setDrawerOpen(false)} className="oa-btn-ghost h-8 px-3 text-xs">取消</button>
            <button type="submit" form="tenant-quota-form" disabled={saving} className="oa-btn-brand h-8 px-4 text-xs">
              {saving ? '提交中...' : editing ? '保存变更' : '立即开通'}
            </button>
          </div>
        }
      >
        <form id="tenant-quota-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <SurfaceCard title="企业空间与套餐" tone="brand">
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium text-slate-600">企业名称</label>
                <input required value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} placeholder="如：华东网安系统集成有限公司" className="oa-input h-9" />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">租户编码</label>
                <input required disabled={Boolean(editing)} value={form.code} onChange={(e) => setForm((p) => ({ ...p, code: e.target.value.toLowerCase().trim() }))} placeholder="如 huadong-sec" className="oa-input h-9 font-mono disabled:bg-slate-50 disabled:text-slate-400" />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">套餐版本</label>
                <select value={form.editionId} onChange={(e) => setForm((p) => ({ ...p, editionId: e.target.value as EditionId }))} className="oa-input h-9">
                  <option value="basic">基础版</option>
                  <option value="elite">精锐版</option>
                  <option value="pro">专业版</option>
                  <option value="enterprise">旗舰版</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">在职席位上限</label>
                <input type="number" min={1} required value={form.maxSeats} onChange={(e) => setForm((p) => ({ ...p, maxSeats: Number(e.target.value) }))} className="oa-input h-9 tabular-nums" />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">智能体每日上限</label>
                <input type="number" min={0} step={1} required value={form.dailyAiTokenLimit} onChange={(e) => setForm((p) => ({ ...p, dailyAiTokenLimit: Number(e.target.value) }))} className="oa-input h-9 tabular-nums" />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">存储配额（GB）</label>
                <input type="number" min={1} required value={form.storageQuotaGb} onChange={(e) => setForm((p) => ({ ...p, storageQuotaGb: Number(e.target.value) }))} className="oa-input h-9 tabular-nums" />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">套餐有效期</label>
                <input type="date" disabled={editing?.id === 'default'} value={form.expireDate} onChange={(e) => setForm((p) => ({ ...p, expireDate: e.target.value }))} className="oa-input h-9 tabular-nums" />
              </div>
              {editing && editing.id !== 'default' && (
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-medium text-slate-600">空间状态</label>
                  <select value={form.status} onChange={(e) => setForm((p) => ({ ...p, status: e.target.value as TenantStatus }))} className="oa-input h-9">
                    <option value="active">生效中</option>
                    <option value="suspended">已停用</option>
                    <option value="expired">已到期</option>
                  </select>
                </div>
              )}
            </div>
          </SurfaceCard>
          {!editing && (
            <SurfaceCard title="初始管理员账号" tone="emerald">
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-600">管理员姓名</label>
                  <input required value={form.adminName} onChange={(e) => setForm((p) => ({ ...p, adminName: e.target.value }))} placeholder="如：周明远" className="oa-input h-9" />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">登录账号</label>
                  <input required value={form.adminUsername} onChange={(e) => setForm((p) => ({ ...p, adminUsername: e.target.value }))} placeholder="如：zhoumy" className="oa-input h-9 font-mono" />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-medium text-slate-600">初始登录密码</label>
                  <input type="password" required minLength={6} autoComplete="new-password" value={form.adminPassword} onChange={(e) => setForm((p) => ({ ...p, adminPassword: e.target.value }))} placeholder="至少 6 位字符" className="oa-input h-9" />
                </div>
              </div>
            </SurfaceCard>
          )}
        </form>
      </Drawer>
    </div>
  );
};
