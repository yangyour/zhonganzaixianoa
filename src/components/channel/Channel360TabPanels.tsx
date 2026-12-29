import React, { useState } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Award,
  Briefcase,
  Building2,
  ChevronDown,
  ChevronRight,
  FileText,
  GraduationCap,
  Layers,
  Plus,
  Receipt,
  Sparkles,
  Target,
  Users,
  Wrench,
} from 'lucide-react';
import { maskPhone } from '@/components/common/PermissionGuard';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { EmptyState } from '@/components/ui/StripeKit';
import { ChannelAiLifecyclePanel } from './ChannelAiLifecyclePanel';
import {
  assetChannelApi,
  type Channel360DetailResult,
  type ChannelBriefingRecord,
} from '@/services/api/assetChannel.api';

export {
  ChannelBriefingsTab,
  ChannelDomainTabView,
  ChannelGenericTabTable,
  ChannelSalesContractsTab,
} from './Channel360ExtraTabs';

export type MainSubTabKey =
  | 'profile'
  | 'execBrief'
  | 'contacts'
  | 'workLogs'
  | 'training'
  | 'targets'
  | 'expenses'
  | 'aiEval'
  | 'products';

const MAIN_SUB_TABS: { key: MainSubTabKey; label: string; icon: React.ReactNode }[] = [
  { key: 'profile', label: '企业档案', icon: <Building2 className="h-3.5 w-3.5" /> },
  { key: 'execBrief', label: '高层对接汇报', icon: <FileText className="h-3.5 w-3.5" /> },
  { key: 'contacts', label: '联系人', icon: <Users className="h-3.5 w-3.5" /> },
  { key: 'workLogs', label: '工作明细', icon: <Briefcase className="h-3.5 w-3.5" /> },
  { key: 'training', label: '业务培训', icon: <GraduationCap className="h-3.5 w-3.5" /> },
  { key: 'targets', label: '业绩目标', icon: <Target className="h-3.5 w-3.5" /> },
  { key: 'expenses', label: '费用报销', icon: <Receipt className="h-3.5 w-3.5" /> },
  { key: 'aiEval', label: '渠道评估', icon: <Sparkles className="h-3.5 w-3.5" /> },
  { key: 'products', label: '合作产品线', icon: <Layers className="h-3.5 w-3.5" /> },
];

interface MainInfoPanelProps {
  detail: Channel360DetailResult;
  briefings: ChannelBriefingRecord[];
  subTab: MainSubTabKey;
  onSubTabChange: (t: MainSubTabKey) => void;
  canUnmaskPhone: boolean;
  canManage: boolean;
  operatorName: string;
  onDispatchSupport?: (brand?: string) => void;
  onReload?: () => void;
  onToast: (msg: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}

export const ChannelMainInfoPanel: React.FC<MainInfoPanelProps> = ({
  detail,
  briefings,
  subTab,
  onSubTabChange,
  canUnmaskPhone,
  canManage,
  operatorName,
  onDispatchSupport,
  onReload,
  onToast,
}) => {
  const p = detail.partner;
  const [profileSection, setProfileSection] = useState<'none' | 'staff' | 'risk' | 'invoice' | 'output'>('none');
  const [addingContact, setAddingContact] = useState(false);
  const [ctName, setCtName] = useState('');
  const [ctTitle, setCtTitle] = useState('');
  const [ctDept, setCtDept] = useState('业务部');
  const [ctPhone, setCtPhone] = useState('');
  const [ctEmail, setCtEmail] = useState('');
  const [ctRole, setCtRole] = useState<'高层决策' | '业务对接' | '商务结算' | '技术接口'>('业务对接');
  const [savingContact, setSavingContact] = useState(false);

  React.useEffect(() => {
    setProfileSection('none');
    setAddingContact(false);
    setCtName('');
    setCtTitle('');
    setCtDept('业务部');
    setCtPhone('');
    setCtEmail('');
    setCtRole('业务对接');
  }, [p.id]);

  const handleAddContact = async () => {
    if (!ctName.trim() || savingContact) return;
    setSavingContact(true);
    try {
      await assetChannelApi.addChannelContact(p.id, {
        name: ctName.trim(),
        title: ctTitle.trim() || '业务经理',
        department: ctDept.trim() || '业务部',
        phone: ctPhone.trim(),
        email: ctEmail.trim() || '-',
        roleTag: ctRole,
        isPrimary: false,
      });
      setCtName('');
      setCtTitle('');
      setCtPhone('');
      setCtEmail('');
      setCtDept('业务部');
      setCtRole('业务对接');
      setAddingContact(false);
      onToast('已新增渠道联系人', 'success');
      onReload?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '新增联系人失败', 'error');
    } finally {
      setSavingContact(false);
    }
  };
  return (
    <div className="space-y-3 text-xs">
      <div className="flex overflow-x-auto sm:flex-wrap items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white p-1.5">
        {MAIN_SUB_TABS.map((t) => {
          const active = subTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              aria-pressed={active}
              onClick={() => onSubTabChange(t.key)}
              className={`inline-flex min-h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition ${
                active
                  ? 'bg-[#EEF3FF] font-semibold text-[#2356D8]'
                  : 'text-slate-600 hover:bg-[#F7F9FC] hover:text-slate-900'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {subTab === 'profile' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:grid-cols-3">
            {[
              ['渠道编码', p.code],
              ['ERP 编码', p.erpCode || '-'],
              ['上游渠道', p.upstreamChannel || '总代直管'],
              ['合作阶段', p.coopStage],
              ['合作等级', p.level || p.tier],
              ['运营分层', p.tierGroup],
              ['归属大区', p.region],
              ['业务接口人', p.owner],
              ['服务专员', p.serviceSpecialistName],
              ['售前支持', p.presalesOwnerName],
              ['原厂接口人', p.vendorLiaison],
              ['人员规模', p.employeeScale],
              ['聚焦行业', p.industry],
              ['资信评级', `${p.creditLevel}（授信 ¥${p.creditLimitWan}万）`],
              ['阶梯返点', p.rebateRate],
              ['签约状态', p.signStatus],
            ].map(([k, v]) => (
              <div key={k}>
                <div className="text-[11px] text-slate-400">{k}</div>
                <div className="mt-0.5 font-medium text-slate-900 tabular-nums">{v}</div>
              </div>
            ))}
            <div className="col-span-2 border-t border-[#EDF2F7] pt-2.5 sm:col-span-3">
              <div className="text-[11px] text-slate-400">主营业务与办公地址</div>
              <div className="mt-0.5 text-slate-700">
                {p.mainBusiness} · {p.officeAddress || p.regAddress || '待完善办公地址'}
              </div>
            </div>
          </div>

          {/* 按需展开的二级档案块（人员投入 / 授信风险 / 开票信息 / 业绩输出） */}
          <div className="divide-y divide-[#EDF2F7] rounded-xl border border-[#E2E8F0] bg-white">
            {(
              [
                {
                  key: 'staff',
                  title: '人员投入与团队配置',
                  summary: `人员规模 ${p.employeeScale} · 配备专职销售与交付支持`,
                  rows: [
                    ['总代接口人', p.owner],
                    ['服务专员', p.serviceSpecialistName],
                    ['售前对接', p.presalesOwnerName],
                    ['原厂接口', p.vendorLiaison],
                  ],
                },
                {
                  key: 'risk',
                  title: '授信与风险评估',
                  summary: `资信 ${p.creditLevel} · 授信额度 ¥${p.creditLimitWan}万 · 返点 ${p.rebateRate}`,
                  rows: [
                    ['资信评级', p.creditLevel],
                    ['授信总额', `¥${p.creditLimitWan}万`],
                    ['未访天数', `${p.overdueFollowDays} 天`],
                    ['风险判定', p.overdueFollowDays > 14 ? '建议尽快回访' : '合作稳健'],
                  ],
                },
                {
                  key: 'invoice',
                  title: '开票与结算信息',
                  summary: `增值税专票 13% · 签约状态 ${p.signStatus}`,
                  rows: [
                    ['抬头名称', p.name],
                    ['ERP 编码', p.erpCode || '-'],
                    ['默认税率', '13% 增值税专用发票'],
                    ['注册地址', p.regAddress || p.officeAddress || '-'],
                  ],
                },
                {
                  key: 'output',
                  title: '业绩输出与合作品牌',
                  summary: `年度实绩 ¥${p.actualAmount}万 · 同比 ${p.yoyGrowthPct >= 0 ? '+' : ''}${p.yoyGrowthPct}%`,
                  rows: [
                    ['年度目标', `¥${p.annualTarget}万`],
                    ['年度实绩', `¥${p.actualAmount}万`],
                    ['上年实绩', `¥${p.lastYearActual}万`],
                    ['授权品牌', '__BRANDS__'],
                  ],
                },
              ] as const
            ).map((sec) => {
              const open = profileSection === sec.key;
              return (
                <div key={sec.key}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setProfileSection(open ? 'none' : sec.key)}
                    className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition hover:bg-[#FAFBFD]"
                  >
                    <div className="flex items-center gap-2">
                      {open ? (
                        <ChevronDown className="h-3.5 w-3.5 text-[#2356D8]" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                      )}
                      <span className="font-semibold text-slate-800">{sec.title}</span>
                    </div>
                    <span className="min-w-0 truncate text-[11px] text-slate-500" title={sec.summary}>{sec.summary}</span>
                  </button>
                  <AnimatePresence initial={false}>
                    {open && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        className="overflow-hidden"
                      >
                        <div className="grid grid-cols-2 gap-3 border-t border-[#EDF2F7] bg-[#FAFBFD] px-4 py-3 sm:grid-cols-4">
                          {sec.rows.map(([rk, rv]) => (
                            <div key={rk}>
                              <div className="text-[10.5px] text-slate-400">{rk}</div>
                              {rv === '__BRANDS__' ? (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {p.brands.length > 0 ? (
                                    p.brands.map((b) => <VendorLogo key={b} brand={b} size="xs" variant="pill" />)
                                  ) : (
                                    <span className="font-medium text-slate-500">-</span>
                                  )}
                                </div>
                              ) : (
                                <div className="mt-0.5 font-medium tabular-nums text-slate-800">{rv}</div>
                              )}
                            </div>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {subTab === 'execBrief' && (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
          {briefings.length === 0 ? (
            <EmptyState title="暂无高层对接汇报记录" />
          ) : (
            <table className="w-full min-w-[600px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11px] text-slate-500">
                  <th className="px-3.5 py-2.5">汇报单号</th>
                  <th className="px-3 py-2.5">对接高层</th>
                  <th className="px-3 py-2.5 text-right">业绩达成</th>
                  <th className="px-3 py-2.5">管理层批复</th>
                  <th className="px-3 py-2.5">状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7]">
                {briefings.map((b) => (
                  <tr key={b.id}>
                    <td className="px-3.5 py-2.5 font-mono font-medium text-slate-800">{b.briefingNo}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-700">
                      {b.senderName}
                      {b.senderTitle ? ` · ${b.senderTitle}` : ''}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[#2356D8]">
                      ¥{b.completedAmount}/{b.targetAmount}万
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{b.managerReply || '待批复'}</td>
                    <td className="px-3 py-2.5"><StatusBadge value={b.sendStatus === '已批复' ? '已批复' : '已发送'} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {subTab === 'contacts' && (
        <div className="space-y-2.5">
          {canManage && (
            <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-800">联系人通讯录</span>
                <span className="rounded-full bg-[#F3F6FA] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-slate-500">
                  {detail.contacts.length}
                </span>
              </div>
              <button type="button" aria-expanded={addingContact} disabled={savingContact} onClick={() => setAddingContact((v) => !v)} className="oa-btn-brand h-7 px-2.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                {addingContact ? '收起表单' : '新增联系人'}
              </button>
            </div>
          )}
          {addingContact && (
            <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-[#C7D8FE] bg-white p-3.5 sm:grid-cols-3">
              <input
                aria-label="联系人姓名" autoFocus
                value={ctName}
                onChange={(e) => setCtName(e.target.value)}
                onKeyDown={(e) => { if (!e.nativeEvent.isComposing && e.key === 'Enter' && ctName.trim()) void handleAddContact(); }}
                placeholder="姓名 *"
                className="oa-input h-8"
              />
              <input aria-label="职务" value={ctTitle} onChange={(e) => setCtTitle(e.target.value)} placeholder="职务，如销售总监" className="oa-input h-8" />
              <input aria-label="部门" value={ctDept} onChange={(e) => setCtDept(e.target.value)} placeholder="部门" className="oa-input h-8" />
              <input aria-label="手机号" inputMode="tel" value={ctPhone} onChange={(e) => setCtPhone(e.target.value)} placeholder="手机号" className="oa-input h-8 font-mono" />
              <input aria-label="邮箱" inputMode="email" value={ctEmail} onChange={(e) => setCtEmail(e.target.value)} placeholder="邮箱" className="oa-input h-8" />
              <div className="flex items-center gap-1.5">
                <Select
                  aria-label="角色定位"
                  size="small"
                  value={ctRole}
                  onChange={setCtRole}
                  className="flex-1"
                  options={['高层决策', '业务对接', '商务结算', '技术接口'].map((v) => ({ value: v, label: v }))}
                />
                <button
                  type="button"
                  disabled={savingContact}
                  onClick={() => setAddingContact(false)}
                  className="oa-btn-ghost h-8 shrink-0 px-2.5 text-xs"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={!ctName.trim() || savingContact}
                  onClick={() => void handleAddContact()}
                  className="oa-btn-primary h-8 shrink-0 px-3 text-xs disabled:opacity-45"
                >
                  {savingContact ? '保存中...' : '保存'}
                </button>
              </div>
            </div>
          )}
          <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
            {detail.contacts.length === 0 ? (
              <EmptyState title="暂无渠道联系人" />
            ) : (
              <table className="w-full min-w-[560px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11px] text-slate-500">
                    <th className="sticky left-0 bg-[#F8FAFC] px-3.5 py-2.5">姓名</th>
                    <th className="px-3 py-2.5">职务 / 部门</th>
                    <th className="px-3 py-2.5">角色定位</th>
                    <th className="px-3 py-2.5">联系电话</th>
                    <th className="px-3 py-2.5">邮箱</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF2F7]">
                  {detail.contacts.map((ct) => (
                    <tr key={ct.id}>
                      <td className="sticky left-0 bg-white px-3.5 py-2.5 font-semibold text-slate-900">
                        {ct.name}
                        {ct.isPrimary && (
                          <span className="ml-1.5 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] text-[#2356D8]">主联系人</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{ct.title} · {ct.department}</td>
                      <td className="px-3 py-2.5"><StatusBadge value={ct.roleTag} /></td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-slate-700">
                        {canUnmaskPhone ? ct.phone : maskPhone(ct.phone, false)}
                      </td>
                      <td className="px-3 py-2.5 break-all text-slate-500">{ct.email}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {subTab === 'workLogs' && (
        <div className="divide-y divide-[#EDF2F7] rounded-xl border border-[#E2E8F0] bg-white px-4 py-2">
          {p.followLogs.length === 0 ? (
            <EmptyState title="暂无工作跟进记录" />
          ) : (
            p.followLogs.map((log) => (
              <div key={log.id} className="py-2.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="font-semibold text-slate-800">{log.operator}</span>
                  <span className="tabular-nums">{log.date}</span>
                </div>
                <p className="mt-1 text-slate-700">{log.content}</p>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'training' && (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
          {detail.trainings.length === 0 ? (
            <EmptyState title="暂无赋能培训记录" />
          ) : (
            <table className="w-full min-w-[580px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11px] text-slate-500">
                <th className="px-3.5 py-2.5">培训日期</th>
                <th className="px-3 py-2.5">原厂品牌</th>
                <th className="px-3 py-2.5">培训主题</th>
                <th className="px-3 py-2.5">主讲人</th>
                <th className="px-3 py-2.5 text-right">参训人数</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
              {detail.trainings.map((tr) => (
                <tr key={tr.id}>
                  <td className="px-3.5 py-2.5 tabular-nums text-slate-500">{tr.date}</td>
                  <td className="px-3 py-2.5"><VendorLogo brand={tr.brand} size="xs" variant="pill" /></td>
                  <td className="px-3 py-2.5 font-medium text-slate-800">{tr.topic}</td>
                  <td className="px-3 py-2.5 text-slate-600">{tr.trainer}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{tr.attendees} 人</td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
        </div>
      )}

      {subTab === 'targets' && (
        <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 tabular-nums">
            {(['Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => {
              const tgt = p.qTargets[q] || 0;
              const act = p.qActuals[q] || 0;
              const rate = tgt > 0 ? Math.round((act / tgt) * 100) : 0;
              return (
                <div key={q} className="rounded-lg bg-[#F7F9FC] p-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-800">{new Date().getFullYear()} {q}</span>
                    <span className="font-semibold text-[#2356D8]">{tgt > 0 ? `${rate}%` : '未定标'}</span>
                  </div>
                  <div className="mt-1 break-words text-[13px] font-bold text-slate-900">
                    ¥{act} <span className="text-[11px] font-normal text-slate-400">/ {tgt}万</span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="grid grid-cols-1 gap-3 border-t border-[#EDF2F7] pt-3 sm:grid-cols-2">
            <div>
              <div className="text-[11px] text-slate-400">年度发展目标</div>
              <div className="mt-1 whitespace-pre-wrap break-words text-slate-700">{p.devGoalNote || '-'}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">阶段工作计划</div>
              <div className="mt-1 whitespace-pre-wrap break-words text-slate-700">{p.workPlanNote || '-'}</div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'expenses' && (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
          {detail.expenses.length === 0 ? (
            <EmptyState title="暂无费用报销记录" />
          ) : (
            <table className="w-full min-w-[600px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11px] text-slate-500">
                <th className="px-3.5 py-2.5">报销单号</th>
                <th className="px-3 py-2.5">日期</th>
                <th className="px-3 py-2.5">费用科目</th>
                <th className="px-3 py-2.5">申请人</th>
                <th className="px-3 py-2.5 text-right">金额（万）</th>
                <th className="px-3 py-2.5">状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
              {detail.expenses.map((ex) => (
                <tr key={ex.id}>
                  <td className="px-3.5 py-2.5 font-mono text-slate-700">{ex.code}</td>
                  <td className="px-3 py-2.5 tabular-nums text-slate-500">{ex.date}</td>
                  <td className="px-3 py-2.5 font-medium text-slate-800">{ex.category}</td>
                  <td className="px-3 py-2.5 text-slate-600">{ex.applicant}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">¥{ex.amount.toFixed(2)}万</td>
                  <td className="px-3 py-2.5"><StatusBadge value={ex.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
        </div>
      )}

      {subTab === 'aiEval' && (
        <ChannelAiLifecyclePanel
          partnerId={p.id}
          operatorName={operatorName}
          canManage={canManage}
          onToast={onToast}
        />
      )}

      {subTab === 'products' && (
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          <div className="flex items-center justify-between border-b border-[#EDF2F7] px-4 py-2.5">
            <span className="flex items-center gap-1.5 font-semibold text-slate-800">
              <Award className="h-3.5 w-3.5 text-[#2356D8]" />
              <span>已授权合作原厂产线（{p.brands.length} 条）</span>
            </span>
            <span className="text-[11px] text-slate-400">统一返点政策 {p.rebateRate}</span>
          </div>
          {p.brands.length === 0 ? (
            <EmptyState title="暂未配置合作产品线" />
          ) : (
            <div className="divide-y divide-[#EDF2F7]">
              {p.brands.map((b) => (
                <div key={b} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-[#FAFBFD]">
                  <div className="flex items-center gap-3">
                    <VendorLogo brand={b} size="sm" showName />
                    <span className="text-[11px] text-slate-500">合作等级 {p.level || p.tier} · 阶梯返点 {p.rebateRate}</span>
                  </div>
                  {canManage && onDispatchSupport && (
                    <button
                      type="button"
                      onClick={() => onDispatchSupport(b)}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#2356D8] transition hover:bg-[#DCE7FE]"
                    >
                      <Wrench className="h-3 w-3" />
                      派发工单
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
