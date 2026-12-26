import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Compass,
  FileBadge2,
  FileText,
  HelpCircle,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo, isKnownVendor } from '@/components/common/VendorLogo';
import { TalentRoiQuadrantChart } from '@/components/hr/HrAdvancedCharts';
import { DualPortraitRadar, RecruitStageTrack, TrackLevelChip } from '@/components/hr/HrVizWidgets';
import { BulletBar, RingGauge } from '@/components/ui/DataVizKit';
import { FormField, LivePreviewStrip, MetricSliderRow } from '@/components/ui/OverlayFormKit';
import { ActionPill, AvatarChip, SegmentedTabs } from '@/components/ui/StripeKit';
import { AmountCell, CodeChip } from '@/components/ui/TableKit';
import { TRACK_DIMENSION_LABELS, calcPortraitMatchScore } from '@/mock/hrSeedData';
import { isRemoteApiMode } from '@/services/api/auth.api';
import { hrApi } from '@/services/api/hr.api';
import { HrOriginalFiles, useHrOriginals } from '@/components/hr/HrOriginalFiles';
import { useHRStore } from '@/store/HRStoreContext';
import { useOAStore } from '@/store/OAStoreContext';
import type {
  CompetencyFiveScores,
  EmployeeIdpPlan,
  HrCandidateRecord,
  HrEmployeeArchive,
  PortraitTrackKey,
} from '@/types/hr';
import {
  RESUME_QUICK_SAMPLES,
  auditOrgCredentials,
  buildCandidateInterviewCopilot,
  buildEmployeeIdpSuggestion,
  computeOrgTalentRoi,
  computeRetentionAndMeritPlan,
  polishInterviewNotes,
  type MeritAndRetentionPlan,
  type ParsedResumeResult,
} from '@/utils/hrAiEngine';

/* ============================================================================
 * 1. 简历粘贴与示例一键解析条（复用于入职建档 & 录入候选人弹窗）
 * ========================================================================== */
export const ResumeSmartParseBox: React.FC<{
  onParsed: (res: ParsedResumeResult) => void;
}> = ({ onParsed }) => {
  const { portraitMolds, recruitmentMolds } = useHRStore();
  const [rawText, setRawText] = useState('');
  const [activeSampleId, setActiveSampleId] = useState<string | null>(null);
  const [lastParsed, setLastParsed] = useState<ParsedResumeResult | null>(null);

  const { pushToast } = useOAStore();
  const [parsing, setParsing] = useState(false);
  const runParse = async (text: string) => {
    if (!text.trim() || parsing) return;
    setParsing(true);
    const res = await hrApi.parseResumeAi(text, recruitmentMolds || portraitMolds).finally(() => setParsing(false));
    if (res.source === 'fallback') {
      pushToast('简历提取失败，请稍后重试', 'error');
      return;
    }
    setLastParsed(res.data.result);
    onParsed(res.data.result);
  };

  return (
    <div className="overflow-hidden rounded-xl border border-[#D8E2F3] bg-white shadow-[0_1px_2px_rgba(35,86,216,0.04)] text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6EEF9] bg-gradient-to-r from-[#F4F7FF] via-[#F8FAFF] to-white px-3.5 py-2">
        <div className="flex items-center gap-2 font-semibold text-slate-800">
          <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/80">
            <Sparkles className="h-3 w-3" />
          </span>
          <span>简历文本快速提取</span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {!isRemoteApiMode() && RESUME_QUICK_SAMPLES.map((s) => {
            const active = activeSampleId === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setActiveSampleId(s.id);
                  setRawText(s.rawText);
                  runParse(s.rawText);
                }}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition active:scale-[0.97] ${
                  active
                    ? 'bg-[#2356D8] text-white shadow-[0_1px_2px_rgba(35,86,216,0.25)]'
                    : 'border border-[#D8E0EB] bg-white text-slate-600 hover:border-[#2356D8] hover:text-[#2356D8]'
                }`}
              >
                {s.label.replace('示例：', '')}
              </button>
            );
          })}
          {rawText && (
            <button
              type="button"
              onClick={() => {
                setRawText('');
                setActiveSampleId(null);
                setLastParsed(null);
              }}
              title="清空文本"
              className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      <div className="p-3">
        <div className="flex gap-2">
          <textarea
            rows={2}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setActiveSampleId(null);
            }}
            placeholder="粘贴姓名、院校、工作年限、原厂认证与履历段落，一键预填表单..."
            className="oa-input flex-1 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={() => runParse(rawText)}
            disabled={!rawText.trim() || parsing}
            className="oa-btn-brand h-auto shrink-0 px-3 text-xs disabled:opacity-45"
          >
            <FileText className="h-3.5 w-3.5 shrink-0" />
            {parsing ? '提取中' : '提取填入'}
          </button>
        </div>

        <AnimatePresence>
          {lastParsed && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50/70 px-2.5 py-1.5 ring-1 ring-inset ring-emerald-200/70"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 font-semibold text-[#0F8A5F]">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  已填入 {lastParsed.name}
                </span>
                <TrackLevelChip track={lastParsed.track} compact />
                {lastParsed.vendorCerts.map((v) =>
                  isKnownVendor(v) ? (
                    <VendorLogo key={v} brand={v} size="xs" variant="pill" />
                  ) : null
                )}
              </div>
              <span className="text-[11px] font-medium text-[#0F8A5F] tabular-nums">
                {lastParsed.highlights[lastParsed.highlights.length - 1]}
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. 原厂资质效期巡检 & 核心骨干保留关注抽屉（员工全周期档案页）
 * ========================================================================== */
export const OrgCredentialAndRetentionDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const navigate = useNavigate();
  const {
    employees,
    portraitMolds,
    salaryHonorLogs,
    attendanceList,
    getLiveOaMetrics,
    renewEmployeeCertificate,
    openEmployee360,
  } = useHRStore();

  const [tab, setTab] = useState<'certs' | 'retention'>('certs');

  const { expiringCerts, trackGaps } = useMemo(
    () => auditOrgCredentials(employees, portraitMolds),
    [employees, portraitMolds]
  );

  const missingTrackCount = useMemo(
    () => trackGaps.filter((g) => g.missingVendors.length > 0).length,
    [trackGaps]
  );

  const retentionPlans = useMemo(() => {
    const active = employees.filter((e) => e.status !== '已离职');
    return active
      .map((emp) =>
        computeRetentionAndMeritPlan(
          emp,
          active,
          salaryHonorLogs,
          attendanceList,
          getLiveOaMetrics(emp)
        )
      )
      .filter((p) => p.retentionLevel !== '状态稳健')
      .sort((a, b) => {
        if (a.retentionLevel === b.retentionLevel) return a.compaRatioPct - b.compaRatioPct;
        return a.retentionLevel === '重点保留' ? -1 : 1;
      });
  }, [employees, salaryHonorLogs, attendanceList, getLiveOaMetrics]);

  const highRiskCount = retentionPlans.filter((p) => p.retentionLevel === '重点保留').length;

  const handleRenewAll = () => {
    expiringCerts.forEach((item) => {
      const nextTwoYears = `${Number(item.cert.expireDate?.slice(0, 4) || 2027) + 2}${
        item.cert.expireDate?.slice(4) || '-12-31'
      }`;
      renewEmployeeCertificate(item.empId, item.cert.id, nextTwoYears);
    });
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="资质效期与骨干保留巡检"
      subtitle={`临期资质 ${expiringCerts.length} 项 · 序列缺口 ${missingTrackCount} 处 · 重点保留 ${highRiskCount} 人`}
      tone={expiringCerts.length > 0 ? 'amber' : 'brand'}
      widthClass="max-w-3xl"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <span className="text-xs text-slate-500 tabular-nums">
            在岗覆盖 {employees.filter((e) => e.status !== '已离职').length} 人 · 5 条岗位序列
          </span>
          <div className="flex items-center gap-2">
            {tab === 'certs' && expiringCerts.length > 1 && (
              <button
                type="button"
                onClick={handleRenewAll}
                className="oa-btn-subtle h-8 px-3 text-xs"
              >
                <CheckCheck className="h-3.5 w-3.5 shrink-0" />
                全部续期两年 ({expiringCerts.length})
              </button>
            )}
            <button type="button" onClick={onClose} className="oa-btn-ghost h-8 px-3 text-xs">
              关闭
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* 顶部三联摘要带 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div>
              <div className="text-[11px] font-medium text-slate-400">120 天内临期证书</div>
              <div className="mt-1 text-lg font-bold text-[#B45309] tabular-nums">
                {expiringCerts.length}
                <span className="ml-1 text-xs font-medium text-slate-400">张</span>
              </div>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-[#D97706] ring-1 ring-inset ring-amber-200/80">
              <Clock className="h-4 w-4" />
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div>
              <div className="text-[11px] font-medium text-slate-400">序列原厂缺口</div>
              <div className="mt-1 text-lg font-bold text-[#2356D8] tabular-nums">
                {missingTrackCount}
                <span className="ml-1 text-xs font-medium text-slate-400">条序列</span>
              </div>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/80">
              <FileBadge2 className="h-4 w-4" />
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div>
              <div className="text-[11px] font-medium text-slate-400">重点保留与高负荷</div>
              <div className="mt-1 text-lg font-bold text-[#BE123C] tabular-nums">
                {retentionPlans.length}
                <span className="ml-1 text-xs font-medium text-slate-400">人</span>
              </div>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-[#DC2626] ring-1 ring-inset ring-rose-200/80">
              <ShieldAlert className="h-4 w-4" />
            </span>
          </div>
        </div>

        <SegmentedTabs
          layoutId="hr-org-inspect-tabs"
          value={tab}
          onChange={(v) => setTab(v as typeof tab)}
          options={[
            { value: 'certs', label: '原厂与专业资质效期', count: expiringCerts.length },
            { value: 'retention', label: '骨干保留与负荷关注', count: retentionPlans.length },
          ]}
        />

        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            {tab === 'certs' ? (
              <div className="space-y-4">
                <DrawerSection
                  title="120 天内临期与待续期证书"
                  icon={<FileBadge2 className="h-3.5 w-3.5" />}
                  tone="amber"
                  noPadding
                >
                  {expiringCerts.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-1.5 py-10 text-xs text-slate-400">
                      <CheckCircle2 className="h-5 w-5 text-[#0F8A5F]" />
                      <span>全部在档原厂与行业资质均在有效期内</span>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="oa-table text-xs">
                        <thead>
                          <tr>
                            <th className="whitespace-nowrap px-4 py-2.5">持证员工</th>
                            <th className="whitespace-nowrap px-3 py-2.5">证书与厂家</th>
                            <th className="whitespace-nowrap px-3 py-2.5">编号</th>
                            <th className="whitespace-nowrap px-3 py-2.5">剩余效期</th>
                            <th className="whitespace-nowrap px-4 py-2.5 text-right">操作</th>
                          </tr>
                        </thead>
                        <tbody>
                          {expiringCerts.map((item) => {
                            const nextTwoYears = `${
                              Number(item.cert.expireDate?.slice(0, 4) || 2027) + 2
                            }${item.cert.expireDate?.slice(4) || '-12-31'}`;
                            return (
                              <tr key={item.cert.id} className="oa-row">
                                <td className="whitespace-nowrap px-4 py-3">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onClose();
                                      openEmployee360(item.empId);
                                    }}
                                    className="text-left transition hover:text-[#2356D8]"
                                  >
                                    <AvatarChip name={item.empName} showName />
                                  </button>
                                </td>
                                <td className="px-3 py-3">
                                  <div className="font-medium text-slate-900">{item.cert.name}</div>
                                  <div className="mt-1 flex items-center gap-1.5">
                                    {item.cert.vendor && isKnownVendor(item.cert.vendor) ? (
                                      <VendorLogo brand={item.cert.vendor} size="xs" variant="pill" />
                                    ) : (
                                      <StatusBadge value={item.cert.category} />
                                    )}
                                    <span className="text-[11px] text-slate-400">
                                      {item.cert.level}
                                    </span>
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-3 py-3">
                                  <CodeChip value={item.cert.certNo} />
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                                      item.urgency === 'expired' || item.urgency === 'critical'
                                        ? 'bg-rose-50 text-[#BE123C] ring-rose-200/80'
                                        : 'bg-amber-50 text-[#B45309] ring-amber-200/80'
                                    }`}
                                  >
                                    <AlertTriangle className="h-3 w-3 shrink-0" />
                                    {item.daysLeft < 0
                                      ? `已逾期 ${Math.abs(item.daysLeft)} 天`
                                      : `${item.daysLeft} 天后到期`}
                                  </span>
                                  <div className="mt-0.5 text-[11px] text-slate-400">
                                    {item.cert.expireDate}
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-4 py-3 text-right">
                                  <ActionPill
                                    onClick={() =>
                                      renewEmployeeCertificate(
                                        item.empId,
                                        item.cert.id,
                                        nextTwoYears
                                      )
                                    }
                                  >
                                    <RefreshCw className="h-3 w-3 shrink-0" />
                                    续期两年
                                  </ActionPill>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </DrawerSection>

                <DrawerSection
                  title="各岗位序列原厂认证覆盖对照"
                  icon={<Compass className="h-3.5 w-3.5" />}
                  tone="brand"
                >
                  <div className="divide-y divide-[#EDF2F7] text-xs">
                    {trackGaps.map((g) => {
                      const pct = Math.round((g.holderCount / Math.max(1, g.teamCount)) * 100);
                      return (
                        <div
                          key={g.track}
                          className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="min-w-[240px] flex-1 space-y-1.5">
                            <div className="flex items-center gap-2.5">
                              <TrackLevelChip track={g.track} />
                              <div className="w-28">
                                <BulletBar
                                  value={pct}
                                  target={100}
                                  color={g.missingVendors.length === 0 ? '#0F8A5F' : '#2356D8'}
                                  height={5}
                                />
                              </div>
                              <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                                持证 {g.holderCount}/{g.teamCount} 人
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] text-slate-400">要求厂家</span>
                              {g.requiredVendors.map((v) => (
                                <VendorLogo key={v} brand={v} size="xs" variant="pill" />
                              ))}
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            {g.missingVendors.length === 0 ? (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                                <CheckCircle2 className="h-3 w-3 shrink-0" />
                                要求品牌已全覆盖
                              </span>
                            ) : (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                                  待补齐：{g.missingVendors.join('、')}
                                </span>
                                <div className="text-[11px] text-slate-500">
                                  建议备考：{g.recommendAssignee}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </DrawerSection>
              </div>
            ) : (
              <DrawerSection
                title="核心骨干保留与工作负荷预警清单"
                icon={<ShieldAlert className="h-3.5 w-3.5" />}
                tone="emerald"
              >
                {retentionPlans.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-1.5 py-10 text-xs text-slate-400">
                    <CheckCircle2 className="h-5 w-5 text-[#0F8A5F]" />
                    <span>当前在岗核心团队薪酬分位与工作负荷均处于稳健状态</span>
                  </div>
                ) : (
                  <div className="divide-y divide-[#EDF2F7] text-xs">
                    {retentionPlans.map((plan) => {
                      const emp = employees.find((e) => e.id === plan.empId);
                      return (
                        <div key={plan.empId} className="py-3.5 first:pt-0 last:pb-0">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5">
                              <AvatarChip name={plan.empName} size="md" />
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold text-slate-900">
                                    {plan.empName}
                                  </span>
                                  <TrackLevelChip track={plan.track} level={emp?.level} compact />
                                  {emp && <StatusBadge value={emp.currentPerfGrade} />}
                                  <span
                                    className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${
                                      plan.retentionLevel === '重点保留'
                                        ? 'bg-rose-50 text-[#BE123C] ring-rose-200/80'
                                        : 'bg-amber-50 text-[#B45309] ring-amber-200/80'
                                    }`}
                                  >
                                    {plan.retentionLevel}
                                  </span>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500 tabular-nums">
                                  <span>月薪 ¥{plan.currentSalary.toLocaleString()}</span>
                                  <span className="text-slate-300">|</span>
                                  <div className="inline-flex items-center gap-1.5">
                                    <span>序列分位 {plan.compaRatioPct}%</span>
                                    <div className="w-20">
                                      <BulletBar
                                        value={Math.min(100, Math.round((plan.compaRatioPct / 120) * 100))}
                                        target={83}
                                        color={plan.compaRatioPct < 95 ? '#D97706' : '#2356D8'}
                                        height={4}
                                      />
                                    </div>
                                    <span className="text-slate-400">({plan.bandLabel})</span>
                                  </div>
                                </div>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <ActionPill
                                variant="neutral"
                                onClick={() => {
                                  onClose();
                                  openEmployee360(plan.empId);
                                }}
                              >
                                360° 档案
                              </ActionPill>
                              <ActionPill
                                onClick={() => {
                                  onClose();
                                  navigate('/application/hr/compensation');
                                }}
                              >
                                <TrendingUp className="h-3 w-3 shrink-0" />
                                前往调薪
                              </ActionPill>
                            </div>
                          </div>

                          <div className="mt-2 flex flex-wrap gap-1.5 pl-9">
                            {plan.riskReasons.map((r) => (
                              <span
                                key={r}
                                className="inline-flex items-center gap-1 rounded-md bg-[#F8FAFC] px-2 py-0.5 text-[11px] text-slate-600 ring-1 ring-inset ring-[#E2E8F0]"
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    plan.retentionLevel === '重点保留'
                                      ? 'bg-[#DC2626]'
                                      : 'bg-[#D97706]'
                                  }`}
                                />
                                {r}
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </DrawerSection>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </Drawer>
  );
};

/* ============================================================================
 * 3. 候选人画像差距诊断 & STAR 结构化面试辅助抽屉（招聘管理页）
 * ========================================================================== */
const QUICK_INTERVIEW_TAGS = [
  '白板推演架构清晰',
  '原厂生态与认证扎实',
  'POC控场与差异化强',
  '自带成熟渠道/客户资源',
  '大单决策链拆解待加强',
  '薪资预期可在区间内沟通',
];

export const CandidateInterviewDrawer: React.FC<{
  candidate: HrCandidateRecord | null;
  onClose: () => void;
  onOnboard: (id: string) => void;
}> = ({ candidate, onClose, onOnboard }) => {
  const { employees, portraitMolds: drafts, recruitmentMolds, updateCandidateInterview } = useHRStore();
  const portraitMolds = recruitmentMolds || drafts;
  const originals = useHrOriginals('candidates', candidate?.id);

  const [scoresDraft, setScoresDraft] = useState<CompetencyFiveScores>(
    candidate?.candScores || { d1: 85, d2: 85, d3: 85, d4: 85, d5: 85 }
  );
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [rawMemo, setRawMemo] = useState('');
  const [noteDraft, setNoteDraft] = useState(candidate?.interviewNote || '');
  const [interviewerDraft, setInterviewerDraft] = useState(candidate?.interviewer || '李嘉豪');
  const [checkedQIds, setCheckedQIds] = useState<string[]>([]);

  useEffect(() => {
    if (!candidate) return;
    setScoresDraft({ ...candidate.candScores });
    setNoteDraft(candidate.interviewNote);
    setInterviewerDraft(candidate.interviewer);
    setSelectedTags([]);
    setRawMemo('');
    setCheckedQIds([]);
  }, [candidate]);

  const mold = useMemo(() => {
    if (!candidate) return portraitMolds['售前方案'];
    const key: PortraitTrackKey = candidate.track === '商务职能' ? '销售序列' : candidate.track;
    return portraitMolds[key];
  }, [candidate, portraitMolds]);

  const liveCand = useMemo(
    () => (candidate ? { ...candidate, candScores: scoresDraft } : null),
    [candidate, scoresDraft]
  );

  const copilot = useMemo(
    () => (liveCand ? buildCandidateInterviewCopilot(liveCand, mold, employees) : null),
    [liveCand, mold, employees]
  );

  if (!candidate || !copilot) return null;

  const labels = TRACK_DIMENSION_LABELS[candidate.track];
  const radarAxes = labels.map((label, idx) => {
    const k = `d${idx + 1}` as keyof CompetencyFiveScores;
    return {
      label,
      primary: scoresDraft[k],
      secondary: mold.benchmarkScores[k],
    };
  });

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const toggleQuestion = (id: string) => {
    setCheckedQIds((prev) =>
      prev.includes(id) ? prev.filter((q) => q !== id) : [...prev, id]
    );
  };

  const handlePolishNote = () => {
    const combinedMemo = [...selectedTags, rawMemo.trim()].filter(Boolean).join('；');
    const polished = polishInterviewNotes(
      combinedMemo || noteDraft,
      { ...candidate, candScores: scoresDraft },
      copilot.matchScore
    );
    setNoteDraft(polished);
  };

  const handleSave = async (advanceStage: boolean) => {
    const saved = await updateCandidateInterview(candidate.id, {
      candScores: scoresDraft,
      interviewNote: noteDraft,
      interviewer: interviewerDraft,
      advanceStage,
    });
    if (saved) onClose();
    return saved;
  };

  const initialMatchScore = calcPortraitMatchScore(
    candidate.candScores,
    mold.benchmarkScores
  );
  const matchDelta = copilot.matchScore - initialMatchScore;

  return (
    <Drawer
      open={Boolean(candidate)}
      onClose={onClose}
      title={`${candidate.name} · 面试评估与画像诊断`}
      subtitle={`${candidate.code} · ${candidate.applyTitle} · ${candidate.education} / ${candidate.school}（${candidate.workYears}年）`}
      badge={<RecruitStageTrack stage={candidate.stage} />}
      tone={copilot.matchScore >= 85 ? 'emerald' : 'brand'}
      widthClass="max-w-4xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span>画像契合度</span>
            <strong className="text-sm font-bold text-slate-900">{copilot.matchScore}%</strong>
            {matchDelta !== 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-bold ${
                  matchDelta > 0
                    ? 'bg-emerald-50 text-[#0F8A5F]'
                    : 'bg-amber-50 text-[#B45309]'
                }`}
              >
                {matchDelta > 0 ? `+${matchDelta}%` : `${matchDelta}%`}
              </span>
            )}
            <span className="text-slate-300">|</span>
            <span>
              STAR 核验 {checkedQIds.length}/{copilot.starQuestions.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="oa-btn-ghost text-xs">
              关闭
            </button>
            <button
              type="button"
              disabled={candidate.stage === '已入职'}
              onClick={() => handleSave(false)}
              className="oa-btn-subtle text-xs"
            >
              <Save className="h-3.5 w-3.5 shrink-0" />
              保存复评
            </button>
            {candidate.stage === 'Offer待入职' ? (
              <button
                type="button"
                onClick={async () => {
                  if (await handleSave(false)) onOnboard(candidate.id);
                }}
                className="oa-btn-brand text-xs"
              >
                <UserCheck className="h-3.5 w-3.5 shrink-0" />
                确认并办理入职
              </button>
            ) : (
              candidate.stage !== '已入职' && (
                <button
                  type="button"
                  onClick={() => handleSave(true)}
                  className="oa-btn-brand text-xs"
                >
                  保存并推进下一阶段
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                </button>
              )
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {originals.path && (
          <div key={candidate.id} className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-[#EDF2F7] pb-3">
            <HrOriginalFiles originals={originals} editable={candidate.stage !== '已入职'} />
            {[...new Set(candidate.vendorCerts)].map((vendor) => (
              <div key={vendor} className="flex min-w-0 items-center gap-2">
                <VendorLogo brand={vendor} size="xs" variant="pill" />
                <HrOriginalFiles originals={originals} editable={candidate.stage !== '已入职'} vendor={vendor} />
              </div>
            ))}
          </div>
        )}
        {/* 第一部分：双雷达对比 + 亮点短板与谈薪参考 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <DrawerSection
            title="人岗画像五维对照"
            icon={<Compass className="h-3.5 w-3.5" />}
            className="lg:col-span-5"
          >
            <DualPortraitRadar
              axes={radarAxes}
              primaryLabel={candidate.name}
              secondaryLabel="岗位标杆"
              height={212}
            />
          </DrawerSection>

          <DrawerSection
            title="契合亮点、短板与谈薪参考"
            icon={<Sparkles className="h-3.5 w-3.5" />}
            tone="emerald"
            className="lg:col-span-7"
          >
            <div className="space-y-3.5 text-xs">
              <LivePreviewStrip
                tone={copilot.matchScore >= 85 ? 'emerald' : 'brand'}
                icon={<Wallet className="h-4 w-4" />}
                title={`期望薪资 ${candidate.expectedSalaryK} · ${copilot.salaryInsight.tag}`}
                detail={copilot.salaryInsight.detail}
                right={
                  <RingGauge
                    value={copilot.matchScore}
                    size={42}
                    strokeWidth={4}
                    color={copilot.matchScore >= 85 ? '#0F8A5F' : '#2356D8'}
                    label={`${copilot.matchScore}%`}
                  />
                }
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold text-slate-400">
                    突出长板维度
                  </div>
                  <div className="divide-y divide-[#EDF2F7] border-l-2 border-[#0F8A5F] pl-2.5">
                    {copilot.strengths.map((st) => (
                      <div
                        key={st.label}
                        className="flex items-center justify-between py-1.5 text-[11.5px]"
                      >
                        <span className="font-medium text-slate-800">{st.label}</span>
                        <span className="font-mono font-bold text-[#0F8A5F] tabular-nums">
                          {st.score} ({st.delta >= 0 ? `+${st.delta}` : st.delta})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-[11px] font-semibold text-slate-400">
                    重点追问核验项
                  </div>
                  <div className="divide-y divide-[#EDF2F7] border-l-2 border-[#D97706] pl-2.5">
                    {copilot.gaps.map((g) => (
                      <div
                        key={g.label}
                        className="flex items-center justify-between py-1.5 text-[11.5px]"
                      >
                        <span className="font-medium text-slate-800">{g.label}</span>
                        <span className="font-mono font-bold text-[#B45309] tabular-nums">
                          {g.score} / 标杆 {g.benchmark}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-400">已持资质</span>
                  {candidate.vendorCerts.length > 0 ? (
                    candidate.vendorCerts.map((v) => (
                      <VendorLogo key={v} brand={v} size="xs" variant="pill" />
                    ))
                  ) : (
                    <span className="text-[11px] text-slate-500">{candidate.certSummary}</span>
                  )}
                </div>
                {copilot.missingVendors.length > 0 && (
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                    待补齐：{copilot.missingVendors.join('、')}
                  </span>
                )}
              </div>
            </div>
          </DrawerSection>
        </div>

        {/* 第二部分：针对短板自动生成的 STAR 行为面试追问提纲（支持逐题打卡核验） */}
        <DrawerSection
          title="STAR 行为追问提纲"
          icon={<HelpCircle className="h-3.5 w-3.5" />}
          tone="indigo"
          badge={
            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ring-1 ring-inset ${
                checkedQIds.length === copilot.starQuestions.length
                  ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                  : 'bg-indigo-50 text-[#3730A3] ring-indigo-200/80'
              }`}
            >
              已核验 {checkedQIds.length}/{copilot.starQuestions.length}
            </span>
          }
        >
          <div className="divide-y divide-[#EDF2F7] text-xs">
            {copilot.starQuestions.map((item, idx) => {
              const verified = checkedQIds.includes(item.id);
              return (
                <div key={item.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    onClick={() => toggleQuestion(item.id)}
                    title={verified ? '取消已核验标记' : '标记此题已追问核验'}
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg font-mono text-[11px] font-bold transition active:scale-95 ${
                      verified
                        ? 'bg-[#0F8A5F] text-white shadow-[0_1px_2px_rgba(15,138,95,0.3)]'
                        : 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE] hover:bg-[#DCE7FE]'
                    }`}
                  >
                    {verified ? <Check className="h-3.5 w-3.5 stroke-[2.8]" /> : `Q${idx + 1}`}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`font-semibold ${
                            verified ? 'text-slate-500 line-through' : 'text-slate-900'
                          }`}
                        >
                          {item.targetDimension}
                        </span>
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/75">
                          {item.gapLabel}
                        </span>
                        {verified && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F]">
                            已核验
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (!verified) toggleQuestion(item.id);
                          const snippet = `${item.targetDimension}已深度追问核验`;
                          setRawMemo((prev) =>
                            prev.includes(snippet) ? prev : prev ? `${prev}；${snippet}` : snippet
                          );
                        }}
                        className="text-[11px] font-medium text-[#2356D8] transition hover:underline"
                      >
                        + 记入速记
                      </button>
                    </div>
                    <p
                      className={`mt-1 leading-relaxed ${
                        verified ? 'text-slate-400' : 'text-slate-700'
                      }`}
                    >
                      {item.question}
                    </p>
                    <div className="mt-1 text-[11px] text-slate-400">
                      考察要点：{item.verifyPoints}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </DrawerSection>

        {/* 第三部分：面试官实时复评打分与纪要一键规整 */}
        <DrawerSection
          title="面试复评打分与结论整理"
          icon={<FileText className="h-3.5 w-3.5" />}
          tone="brand"
        >
          <div className="grid grid-cols-1 gap-5 text-xs lg:grid-cols-12">
            <div className="space-y-2.5 lg:col-span-5">
              <div className="flex items-center justify-between text-[11.5px] font-semibold text-slate-700">
                <span>五维复评打分</span>
                <span className="font-normal text-slate-400">竖线为岗位标杆</span>
              </div>
              {labels.map((dim, idx) => {
                const key = `d${idx + 1}` as keyof CompetencyFiveScores;
                return (
                  <MetricSliderRow
                    key={dim}
                    label={dim}
                    value={scoresDraft[key]}
                    benchmark={mold.benchmarkScores[key]}
                    min={55}
                    max={98}
                    onChange={(v) => setScoresDraft((prev) => ({ ...prev, [key]: v }))}
                  />
                );
              })}
              <div className="pt-1">
                <FormField label="主面试官">
                  <input
                    value={interviewerDraft}
                    onChange={(e) => setInterviewerDraft(e.target.value)}
                    className="oa-input w-full"
                  />
                </FormField>
              </div>
            </div>

            <div className="space-y-3 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-700">面试印象速记</span>
                <button
                  type="button"
                  onClick={handlePolishNote}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/80 transition hover:bg-[#DCE7FE] active:scale-[0.98]"
                >
                  <Sparkles className="h-3 w-3 shrink-0" />
                  整理为规范评语
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_INTERVIEW_TAGS.map((tag) => {
                  const active = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition active:scale-[0.97] ${
                        active
                          ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#2356D8]'
                          : 'border border-[#E2E8F0] bg-[#F8FAFC] text-slate-600 hover:border-[#2356D8] hover:text-[#2356D8]'
                      }`}
                    >
                      {active ? <Check className="h-3 w-3 shrink-0" /> : <span>+</span>}
                      {tag}
                    </button>
                  );
                })}
              </div>

              <input
                value={rawMemo}
                onChange={(e) => setRawMemo(e.target.value)}
                placeholder="补充手写速记，再点「整理为规范评语」一键生成结构化面评..."
                className="oa-input w-full"
              />

              <FormField label="正式评估结论">
                <textarea
                  rows={3}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  className="oa-input w-full py-2"
                />
              </FormField>
            </div>
          </div>
        </DrawerSection>
      </div>
    </Drawer>
  );
};

/* ============================================================================
 * 4. 团队薪酬分位与智能调薪沙盘抽屉（薪酬与调薪页）
 * ========================================================================== */
export const TeamMeritMatrixDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  onPickEmployeeForRaise: (plan: MeritAndRetentionPlan) => void;
}> = ({ open, onClose, onPickEmployeeForRaise }) => {
  const { employees, salaryHonorLogs, attendanceList, getLiveOaMetrics } = useHRStore();
  const [filterTab, setFilterTab] = useState<'all' | 'high' | 'below' | 'watch'>('all');

  const plans = useMemo(() => {
    const active = employees.filter((e) => e.status !== '已离职');
    return active
      .map((emp) =>
        computeRetentionAndMeritPlan(
          emp,
          active,
          salaryHonorLogs,
          attendanceList,
          getLiveOaMetrics(emp)
        )
      )
      .sort((a, b) => {
        const order = { 重点保留: 0, 持续关注: 1, 状态稳健: 2 };
        if (order[a.retentionLevel] !== order[b.retentionLevel]) {
          return order[a.retentionLevel] - order[b.retentionLevel];
        }
        return a.compaRatioPct - b.compaRatioPct;
      });
  }, [employees, salaryHonorLogs, attendanceList, getLiveOaMetrics]);

  const highCount = plans.filter((p) => p.retentionLevel === '重点保留').length;
  const belowCount = plans.filter((p) => p.compaRatioPct < 95).length;
  const watchCount = plans.filter((p) => p.retentionLevel === '持续关注').length;

  const filteredPlans = useMemo(() => {
    if (filterTab === 'high') return plans.filter((p) => p.retentionLevel === '重点保留');
    if (filterTab === 'below') return plans.filter((p) => p.compaRatioPct < 95);
    if (filterTab === 'watch') return plans.filter((p) => p.retentionLevel === '持续关注');
    return plans;
  }, [plans, filterTab]);

  const totalMonthlyDelta = useMemo(
    () =>
      plans
        .filter((p) => p.retentionLevel === '重点保留')
        .reduce((s, p) => s + Math.max(0, p.suggestedSalary - p.currentSalary), 0),
    [plans]
  );

  const filteredMonthlyDelta = useMemo(
    () =>
      filteredPlans.reduce((s, p) => s + Math.max(0, p.suggestedSalary - p.currentSalary), 0),
    [filteredPlans]
  );

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="薪酬分位与调薪优先级"
      subtitle={`在岗 ${plans.length} 人 · 重点保留 ${highCount} 人 · 低于序列中位 ${belowCount} 人`}
      tone="emerald"
      widthClass="max-w-5xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-500 tabular-nums">
            当前列表 {filteredPlans.length} 人 · 预计月增资合计{' '}
            <strong className="font-bold text-[#0F8A5F]">
              +¥{filteredMonthlyDelta.toLocaleString()}
            </strong>
          </span>
          <button type="button" onClick={onClose} className="oa-btn-ghost h-8 px-3 text-xs">
            关闭
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div>
              <div className="text-[11px] font-medium text-slate-400">重点保留优先调薪</div>
              <div className="mt-1 text-lg font-bold text-[#BE123C] tabular-nums">
                {highCount}
                <span className="ml-1 text-xs font-medium text-slate-400">人</span>
              </div>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-[#DC2626] ring-1 ring-inset ring-rose-200/80">
              <ShieldAlert className="h-4 w-4" />
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div>
              <div className="text-[11px] font-medium text-slate-400">低于序列中位 (&lt;95%)</div>
              <div className="mt-1 text-lg font-bold text-[#2356D8] tabular-nums">
                {belowCount}
                <span className="ml-1 text-xs font-medium text-slate-400">人</span>
              </div>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/80">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div>
              <div className="text-[11px] font-medium text-slate-400">重点池月增资测算</div>
              <div className="mt-1 text-lg font-bold text-[#0F8A5F] tabular-nums">
                +¥{totalMonthlyDelta.toLocaleString()}
              </div>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
        </div>

        <SegmentedTabs
          layoutId="hr-merit-filter-tabs"
          value={filterTab}
          onChange={(v) => setFilterTab(v as typeof filterTab)}
          options={[
            { value: 'all', label: '全部在岗', count: plans.length },
            { value: 'high', label: '重点保留', count: highCount },
            { value: 'below', label: '低于中位', count: belowCount },
            { value: 'watch', label: '持续关注', count: watchCount },
          ]}
        />

        <DrawerSection
          title="在岗员工薪酬分位与调薪测算清单"
          icon={<Wallet className="h-3.5 w-3.5" />}
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="oa-table text-xs">
              <thead>
                <tr>
                  <th className="whitespace-nowrap py-2.5 pl-4 pr-2.5">员工 / 关注信号</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5">绩效</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 text-right">当前月薪</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5">序列分位</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5">优先级</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 text-right">建议调薪</th>
                  <th className="whitespace-nowrap py-2.5 pl-2.5 pr-4 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredPlans.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-slate-400">
                      当前筛选条件下暂无员工
                    </td>
                  </tr>
                ) : (
                  filteredPlans.map((p) => {
                    const emp = employees.find((e) => e.id === p.empId);
                    return (
                      <tr key={p.empId} className="oa-row">
                        <td className="py-3 pl-4 pr-2.5">
                          <div className="flex items-start gap-2.5">
                            <AvatarChip name={p.empName} size="sm" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 whitespace-nowrap">
                                <span className="font-semibold text-slate-900">{p.empName}</span>
                                <TrackLevelChip track={p.track} level={emp?.level} compact />
                              </div>
                              {p.riskReasons[0] && (
                                <div className="mt-0.5 max-w-[180px] truncate text-[11px] text-slate-400">
                                  {p.riskReasons[0]}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3">
                          {emp && <StatusBadge value={emp.currentPerfGrade} />}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3 text-right">
                          <AmountCell value={p.currentSalary} />
                          <div className="text-[10.5px] text-slate-400 tabular-nums">
                            中位 ¥{p.trackMedianSalary.toLocaleString()}
                          </div>
                        </td>
                        <td className="px-2.5 py-3">
                          <div className="w-28 space-y-1">
                            <div className="flex items-center justify-between text-[11px] tabular-nums">
                              <span
                                className={`font-bold ${
                                  p.compaRatioPct < 92
                                    ? 'text-[#B45309]'
                                    : p.compaRatioPct > 110
                                    ? 'text-slate-600'
                                    : 'text-[#1D46B8]'
                                }`}
                              >
                                {p.compaRatioPct}%
                              </span>
                              <span className="text-[10.5px] text-slate-400">{p.bandLabel}</span>
                            </div>
                            <BulletBar
                              value={Math.min(100, Math.round((p.compaRatioPct / 120) * 100))}
                              target={83}
                              color={
                                p.compaRatioPct < 92
                                  ? '#D97706'
                                  : p.compaRatioPct > 110
                                  ? '#64748B'
                                  : '#2356D8'
                              }
                              height={5}
                            />
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3">
                          <span
                            className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                              p.retentionLevel === '重点保留'
                                ? 'bg-rose-50 text-[#BE123C] ring-rose-200/80'
                                : p.retentionLevel === '持续关注'
                                ? 'bg-amber-50 text-[#B45309] ring-amber-200/80'
                                : 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                            }`}
                          >
                            {p.retentionLevel}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums">
                          <div className="font-bold text-[#0F8A5F]">
                            +{p.suggestedMinPct}% ~ +{p.suggestedMaxPct}%
                          </div>
                          <div className="text-[11px] text-slate-500">
                            ¥{p.suggestedSalary.toLocaleString()}
                          </div>
                        </td>
                        <td className="whitespace-nowrap py-3 pl-2.5 pr-4 text-right">
                          <ActionPill
                            onClick={() => {
                              onPickEmployeeForRaise(p);
                              onClose();
                            }}
                          >
                            <TrendingUp className="h-3 w-3 shrink-0" />
                            带入调薪
                          </ActionPill>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </DrawerSection>
      </div>
    </Drawer>
  );
};

/* ============================================================================
 * 5. 员工个人发展与导师带教方案（IDP）抽屉（复用于九宫格盘点页 & 360 档案抽屉）
 * ========================================================================== */
const IDP_MILESTONE_STEPS = [
  {
    key: 'day30' as const,
    tag: '30天',
    title: '跟岗对齐与业务破局',
    dotClass: 'bg-[#2356D8] ring-[#C7D8FE]',
    badgeClass: 'bg-[#EEF3FF] text-[#1D46B8]',
  },
  {
    key: 'day60' as const,
    tag: '60天',
    title: '原厂认证考取与独立攻坚',
    dotClass: 'bg-[#0E7490] ring-cyan-200',
    badgeClass: 'bg-cyan-50 text-[#0E7490]',
  },
  {
    key: 'day90' as const,
    tag: '90天',
    title: '标准沉淀与标杆画像达标验收',
    dotClass: 'bg-[#0F8A5F] ring-emerald-200',
    badgeClass: 'bg-emerald-50 text-[#0F8A5F]',
  },
];

export const EmployeeIdpDrawer: React.FC<{
  employee: HrEmployeeArchive | null;
  onClose: () => void;
}> = ({ employee, onClose }) => {
  const { employees, portraitMolds, getLiveOaMetrics, saveEmployeeIdp } = useHRStore();

  const [planDraft, setPlanDraft] = useState<EmployeeIdpPlan | null>(null);

  useEffect(() => {
    if (!employee) {
      setPlanDraft(null);
      return;
    }
    const suggested = buildEmployeeIdpSuggestion(
      employee,
      employees,
      portraitMolds,
      getLiveOaMetrics(employee)
    );
    setPlanDraft(suggested);
  }, [employee, employees, portraitMolds, getLiveOaMetrics]);

  if (!employee || !planDraft) return null;

  const mentorOptions = employees.filter(
    (e) => e.id !== employee.id && e.status === '在职'
  );

  const handleRegenerate = () => {
    const fresh = buildEmployeeIdpSuggestion(
      { ...employee, idpPlan: undefined },
      employees,
      portraitMolds,
      getLiveOaMetrics(employee)
    );
    setPlanDraft(fresh);
  };

  const handleSave = async () => {
    if (await saveEmployeeIdp(employee.id, planDraft)) onClose();
  };

  return (
    <Drawer
      open={Boolean(employee)}
      onClose={onClose}
      zIndexClass="z-[55]"
      title={`${employee.name} · 个人培养与导师带教`}
      subtitle={`${employee.dept} · ${employee.title}`}
      badge={
        <div className="flex items-center gap-1.5">
          <TrackLevelChip track={employee.track} level={employee.level} compact />
          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
            {employee.developmentAction}
          </span>
        </div>
      }
      tone="brand"
      widthClass="max-w-2xl"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <button type="button" onClick={handleRegenerate} className="oa-btn-ghost text-xs">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
            按能力短板重算
          </button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button type="button" onClick={handleSave} className="oa-btn-brand text-xs">
              <Save className="h-3.5 w-3.5 shrink-0" />
              保存至员工档案
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <LivePreviewStrip
          tone="brand"
          icon={<AvatarChip name={planDraft.mentorName} size="sm" />}
          title={`带教导师：${planDraft.mentorName}（${planDraft.mentorTitle}）`}
          detail={
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <span>聚焦补强：</span>
              {planDraft.focusDimensions.map((d) => (
                <span
                  key={d}
                  className="rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]"
                >
                  {d}
                </span>
              ))}
            </span>
          }
          right={
            planDraft.targetVendor && isKnownVendor(planDraft.targetVendor) ? (
              <VendorLogo brand={planDraft.targetVendor} size="xs" variant="pill" />
            ) : undefined
          }
        />

        <DrawerSection
          title="内部导师配对与认证目标"
          icon={<Award className="h-3.5 w-3.5" />}
          tone="brand"
        >
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <FormField label="配对带教导师" required>
              <select
                value={planDraft.mentorName}
                onChange={(e) => {
                  const found = mentorOptions.find((m) => m.name === e.target.value);
                  setPlanDraft((prev) =>
                    prev
                      ? {
                          ...prev,
                          mentorName: e.target.value,
                          mentorTitle: found?.title || prev.mentorTitle,
                        }
                      : prev
                  );
                }}
                className="oa-input w-full"
              >
                {mentorOptions.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.name}（{m.title} · {m.currentPerfGrade}级）
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="目标攻克认证">
              <input
                value={planDraft.targetCert}
                onChange={(e) =>
                  setPlanDraft((prev) => (prev ? { ...prev, targetCert: e.target.value } : prev))
                }
                className="oa-input w-full"
              />
            </FormField>
          </div>
        </DrawerSection>

        <DrawerSection
          title="30 - 60 - 90 天成长行动路线"
          icon={<Compass className="h-3.5 w-3.5" />}
          tone="emerald"
        >
          <div className="relative space-y-4 pl-6 before:absolute before:bottom-4 before:left-[9px] before:top-3 before:w-[1.5px] before:bg-gradient-to-b before:from-[#2356D8]/40 before:via-[#0E7490]/40 before:to-[#0F8A5F]/50">
            {IDP_MILESTONE_STEPS.map((st) => (
              <div key={st.key} className="relative">
                <span
                  aria-hidden="true"
                  className={`absolute -left-[22px] top-1 h-3.5 w-3.5 rounded-full border-2 border-white ring-2 ${st.dotClass}`}
                />
                <div className="mb-1.5 flex items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-bold tabular-nums ${st.badgeClass}`}
                  >
                    {st.tag}
                  </span>
                  <span className="font-semibold text-slate-800">{st.title}</span>
                </div>
                <textarea
                  rows={2}
                  value={planDraft.milestones[st.key]}
                  onChange={(e) =>
                    setPlanDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            milestones: { ...prev.milestones, [st.key]: e.target.value },
                          }
                        : prev
                    )
                  }
                  className="oa-input w-full py-1.5"
                />
              </div>
            ))}
          </div>
        </DrawerSection>
      </div>
    </Drawer>
  );
};

/* ============================================================================
 * 6. 业财人一体化「组织人效 ROI 驾驶舱」抽屉（薪酬成本 × 业务产出四象限）
 * ========================================================================== */
export const TalentRoiAnalyticsDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const { projects } = useOAStore();
  const { employees, payrollSlips, getLiveOaMetrics, openEmployee360 } = useHRStore();
  const [quadFilter, setQuadFilter] = useState<string>('全部');

  const roiReport = useMemo(
    () =>
      computeOrgTalentRoi({
        employees,
        payrollSlips,
        projects,
        getLiveOaMetrics,
      }),
    [employees, payrollSlips, projects, getLiveOaMetrics]
  );

  const filteredRows = useMemo(
    () =>
      quadFilter === '全部'
        ? roiReport.rows
        : roiReport.rows.filter((r) => r.quadrant === quadFilter),
    [roiReport.rows, quadFilter]
  );

  const quadCounts = useMemo(
    () => ({
      star: roiReport.rows.filter((r) => r.quadrant === '高产领航标杆').length,
      value: roiReport.rows.filter((r) => r.quadrant === '高产低薪洼地').length,
      grow: roiReport.rows.filter((r) => r.quadrant === '新锐蓄力成长').length,
      watch: roiReport.rows.filter((r) => r.quadrant === '高薪低效关注').length,
    }),
    [roiReport.rows]
  );

  const filteredCostWan = useMemo(
    () => Number(filteredRows.reduce((s, r) => s + r.annualCostWan, 0).toFixed(1)),
    [filteredRows]
  );
  const filteredOutputWan = useMemo(
    () => Number(filteredRows.reduce((s, r) => s + r.attributedOutputWan, 0).toFixed(1)),
    [filteredRows]
  );
  const maxRoi = useMemo(
    () => Math.max(8, ...roiReport.rows.map((r) => r.roiMultiple)),
    [roiReport.rows]
  );

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="组织人效与投入产出 ROI"
      subtitle={`在岗 ${roiReport.rows.length} 人 · 平均人效 ${roiReport.avgRoiMultiple}x · 高产低薪洼地 ${quadCounts.value} 人`}
      tone="brand"
      widthClass="max-w-5xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-500 tabular-nums">
            当前列表 {filteredRows.length} 人 · 年化成本{' '}
            <strong className="text-slate-800">¥{filteredCostWan} 万</strong> · 关联产出{' '}
            <strong className="text-[#2356D8]">¥{filteredOutputWan} 万</strong>
          </span>
          <button type="button" onClick={onClose} className="oa-btn-ghost h-8 px-3 text-xs">
            关闭
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div>
              <div className="text-[11px] font-medium text-slate-400">在岗年化总包</div>
              <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                ¥{roiReport.totalAnnualCostWan} 万
              </div>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div>
              <div className="text-[11px] font-medium text-slate-400">关联业务产出</div>
              <div className="mt-1 text-base font-bold text-[#2356D8] tabular-nums">
                ¥{roiReport.totalAttributedWan} 万
              </div>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/80">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div>
              <div className="text-[11px] font-medium text-slate-400">平均投入产出比</div>
              <div className="mt-1 text-base font-bold text-[#0F8A5F] tabular-nums">
                {roiReport.avgRoiMultiple}x
              </div>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
              <Award className="h-4 w-4" />
            </span>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div>
              <div className="text-[11px] font-medium text-slate-400">高产低薪洼地</div>
              <div className="mt-1 text-base font-bold text-[#B45309] tabular-nums">
                {quadCounts.value}
                <span className="ml-1 text-xs font-medium text-slate-400">人</span>
              </div>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-[#D97706] ring-1 ring-inset ring-amber-200/80">
              <Sparkles className="h-4 w-4" />
            </span>
          </div>
        </div>

        <TalentRoiQuadrantChart
          rows={roiReport.rows}
          activeQuadrant={quadFilter}
          onSelectEmployee={(empId) => {
            onClose();
            openEmployee360(empId);
          }}
        />

        <SegmentedTabs
          layoutId="hr-roi-quad-tabs"
          value={quadFilter}
          onChange={setQuadFilter}
          options={[
            { value: '全部', label: '全员人效榜', count: roiReport.rows.length },
            { value: '高产领航标杆', label: '高产领航标杆', count: quadCounts.star },
            { value: '高产低薪洼地', label: '高产低薪洼地', count: quadCounts.value },
            { value: '新锐蓄力成长', label: '新锐蓄力成长', count: quadCounts.grow },
            { value: '高薪低效关注', label: '效能激活关注', count: quadCounts.watch },
          ]}
        />

        <DrawerSection
          title="个人薪酬投入与业务产出效能对照表"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="oa-table text-xs">
              <thead>
                <tr>
                  <th className="whitespace-nowrap py-2.5 pl-4 pr-2.5">员工 / 序列</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 text-right">年化成本</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 text-right">业务产出</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5">投入产出比</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5">实绩构成</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5">人效象限</th>
                  <th className="whitespace-nowrap py-2.5 pl-2.5 pr-4 text-right">档案</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-slate-400">
                      当前人效象限下暂无员工
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => (
                    <tr key={row.empId} className="oa-row">
                      <td className="whitespace-nowrap py-3 pl-4 pr-2.5">
                        <div className="flex items-center gap-2">
                          <AvatarChip name={row.name} size="sm" />
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-slate-900">{row.name}</span>
                              <StatusBadge value={row.perfGrade} />
                            </div>
                            <div className="mt-0.5">
                              <TrackLevelChip track={row.track} compact />
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-3 text-right font-medium text-slate-600 tabular-nums">
                        ¥{row.annualCostWan} 万
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-3 text-right font-bold text-[#2356D8] tabular-nums">
                        ¥{row.attributedOutputWan} 万
                      </td>
                      <td className="px-2.5 py-3">
                        <div className="w-24 space-y-1">
                          <div className="flex items-center justify-between text-[11px] tabular-nums">
                            <span
                              className={`font-bold ${
                                row.roiMultiple >= 5
                                  ? 'text-[#0F8A5F]'
                                  : row.roiMultiple >= 3.8
                                  ? 'text-[#1D46B8]'
                                  : 'text-[#B45309]'
                              }`}
                            >
                              {row.roiMultiple}x
                            </span>
                            <span className="text-[10px] text-slate-400">
                              均 {roiReport.avgRoiMultiple}x
                            </span>
                          </div>
                          <BulletBar
                            value={Math.min(100, Math.round((row.roiMultiple / maxRoi) * 100))}
                            target={Math.min(
                              100,
                              Math.round((roiReport.avgRoiMultiple / maxRoi) * 100)
                            )}
                            color={
                              row.roiMultiple >= 5
                                ? '#0F8A5F'
                                : row.roiMultiple >= 3.8
                                ? '#2356D8'
                                : '#D97706'
                            }
                            height={5}
                          />
                        </div>
                      </td>
                      <td className="max-w-[220px] px-2.5 py-3 text-[11px] leading-snug text-slate-500">
                        {row.outputNote}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-3">
                        <span
                          className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                            row.quadrant === '高产领航标杆'
                              ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                              : row.quadrant === '高产低薪洼地'
                              ? 'bg-amber-50 text-[#B45309] ring-amber-200/80'
                              : row.quadrant === '高薪低效关注'
                              ? 'bg-rose-50 text-[#BE123C] ring-rose-200/80'
                              : 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]/80'
                          }`}
                        >
                          {row.quadrant}
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-3 pl-2.5 pr-4 text-right">
                        <ActionPill
                          variant="neutral"
                          onClick={() => {
                            onClose();
                            openEmployee360(row.empId);
                          }}
                        >
                          360°
                        </ActionPill>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </DrawerSection>
      </div>
    </Drawer>
  );
};
