import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  Clock,
  Compass,
  Crosshair,
  FileBadge2,
  FileText,
  HelpCircle,
  RefreshCw,
  RotateCcw,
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
import {
  ROI_QUADRANT_META,
  ROI_QUADRANT_ORDER,
  TalentRoiQuadrantChart,
  type TalentRoiQuadrant,
} from '@/components/hr/HrAdvancedCharts';
import {
  HR_DRAWER_BODY_CLS,
  HR_HSCROLL_TABS_CLS,
  HR_PILL_INLINE_CLS,
  HrCardMetricStrip,
  HrHScrollFade,
} from '@/components/hr/HrMobileKit';
import { DualPortraitRadar, RecruitStageTrack, TrackLevelChip } from '@/components/hr/HrVizWidgets';
import { useViewport } from '@/hooks/useViewport';
import { BenchmarkRankChart } from '@/components/ui/BenchmarkRankChart';
import { BulletBar, RingGauge } from '@/components/ui/DataVizKit';
import { FormField, LivePreviewStrip, MetricSliderRow } from '@/components/ui/OverlayFormKit';
import {
  ActionPill,
  AvatarChip,
  FormattedMetricValue,
  SearchPillInput,
  SegmentedTabs,
} from '@/components/ui/StripeKit';
import { AmountCell, CodeChip, SortableTh, cycleSort, type SortState } from '@/components/ui/TableKit';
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
  summarizeTalentRoiScope,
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
    const res = await hrApi.parseResumeAi(text, recruitmentMolds || portraitMolds)
      .catch(() => null)
      .finally(() => setParsing(false));
    if (!res || res.source === 'fallback') {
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
                aria-pressed={active}
                disabled={parsing}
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
              disabled={parsing}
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
        <div className="flex flex-col gap-2 sm:flex-row">
          <textarea
            aria-label="简历文本"
            readOnly={parsing}
            rows={2}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setLastParsed(null);
              setActiveSampleId(null);
            }}
            placeholder="粘贴简历中的个人信息、学历和工作经历"
            className="oa-input flex-1 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={() => runParse(rawText)}
            disabled={!rawText.trim() || parsing}
            className="oa-btn-brand h-9 shrink-0 justify-center px-3 text-xs disabled:opacity-45 sm:h-auto"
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
  const { isMobile } = useViewport();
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

  const [renewing, setRenewing] = useState(false);
  const handleRenewAll = async () => {
    if (renewing) return;
    setRenewing(true);
    try {
      await Promise.all(expiringCerts.map((item) => {
        const nextTwoYears = `${Number(item.cert.expireDate?.slice(0, 4) || 2027) + 2}${
          item.cert.expireDate?.slice(4) || '-12-31'
        }`;
        return renewEmployeeCertificate(item.empId, item.cert.id, nextTwoYears);
      }));
    } finally {
      setRenewing(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="资质效期与骨干保留巡检"
      subtitle={`临期资质 ${expiringCerts.length} 项 · 序列缺口 ${missingTrackCount} 处 · 重点保留 ${highRiskCount} 人`}
      tone={expiringCerts.length > 0 ? 'amber' : 'brand'}
      widthClass="max-w-3xl"
      allowFullscreen={!isMobile}
      bodyClassName={HR_DRAWER_BODY_CLS}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-500 tabular-nums">
            在岗覆盖 {employees.filter((e) => e.status !== '已离职').length} 人 · 5 条序列
          </span>
          <div className="ml-auto flex items-center gap-2">
            {tab === 'certs' && expiringCerts.length > 1 && (
              <button
                type="button"
                disabled={renewing}
                onClick={handleRenewAll}
                className="oa-btn-subtle h-9 px-3 text-xs sm:h-8"
              >
                <CheckCheck className="h-3.5 w-3.5 shrink-0" />
                {renewing ? '续期中…' : `全部续期 (${expiringCerts.length})`}
              </button>
            )}
            <button type="button" onClick={onClose} className="oa-btn-ghost h-9 px-3 text-xs sm:h-8">
              关闭
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* 顶部三联摘要带（手机统一 3 列等分细线条，消除 2+1 不对称留白） */}
        <div className="grid grid-cols-3 divide-x divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white sm:gap-3 sm:divide-x-0 sm:overflow-visible sm:rounded-none sm:border-0 sm:bg-transparent">
          <div className="flex items-center justify-between px-3 py-2.5 sm:rounded-xl sm:border sm:border-[#E2E8F0] sm:bg-white sm:px-4 sm:py-3 sm:shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="min-w-0">
              <div className="truncate text-[10.5px] font-medium text-slate-400 sm:text-[11px]">120天临期</div>
              <div className="mt-1 text-base font-bold text-[#B45309] tabular-nums sm:text-lg">
                {expiringCerts.length}
                <span className="ml-0.5 text-[11px] font-medium text-slate-400">张</span>
              </div>
            </div>
            <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-[#D97706] ring-1 ring-inset ring-amber-200/80 sm:flex">
              <Clock className="h-4 w-4" />
            </span>
          </div>

          <div className="flex items-center justify-between px-3 py-2.5 sm:rounded-xl sm:border sm:border-[#E2E8F0] sm:bg-white sm:px-4 sm:py-3 sm:shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="min-w-0">
              <div className="truncate text-[10.5px] font-medium text-slate-400 sm:text-[11px]">原厂缺口</div>
              <div className="mt-1 text-base font-bold text-[#2356D8] tabular-nums sm:text-lg">
                {missingTrackCount}
                <span className="ml-0.5 text-[11px] font-medium text-slate-400">序列</span>
              </div>
            </div>
            <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/80 sm:flex">
              <FileBadge2 className="h-4 w-4" />
            </span>
          </div>

          <div className="flex items-center justify-between px-3 py-2.5 sm:rounded-xl sm:border sm:border-[#E2E8F0] sm:bg-white sm:px-4 sm:py-3 sm:shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="min-w-0">
              <div className="truncate text-[10.5px] font-medium text-slate-400 sm:text-[11px]">重点保留</div>
              <div className="mt-1 text-base font-bold text-[#BE123C] tabular-nums sm:text-lg">
                {highRiskCount}
                <span className="ml-0.5 text-[11px] font-medium text-slate-400">人</span>
              </div>
            </div>
            <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-[#DC2626] ring-1 ring-inset ring-rose-200/80 sm:flex">
              <ShieldAlert className="h-4 w-4" />
            </span>
          </div>
        </div>

        <HrHScrollFade>
          <SegmentedTabs
            layoutId="hr-org-inspect-tabs"
            value={tab}
            onChange={(v) => setTab(v as typeof tab)}
            className={`w-full pr-4 ${HR_HSCROLL_TABS_CLS}`}
            options={[
              { value: 'certs', label: '原厂与专业资质效期', count: expiringCerts.length },
              { value: 'retention', label: '骨干保留与负荷关注', count: retentionPlans.length },
            ]}
          />
        </HrHScrollFade>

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
                    <>
                    {/* 手机端卡片流 */}
                    <div className="divide-y divide-[#EDF2F7] md:hidden">
                      {expiringCerts.map((item) => {
                        const nextTwoYears = `${
                          Number(item.cert.expireDate?.slice(0, 4) || 2027) + 2
                        }${item.cert.expireDate?.slice(4) || '-12-31'}`;
                        return (
                          <div key={item.cert.id} className="space-y-2 p-3.5 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  openEmployee360(item.empId);
                                }}
                                className="min-w-0 text-left"
                              >
                                <AvatarChip name={item.empName} showName />
                              </button>
                              <span
                                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ring-1 ring-inset ${
                                  item.urgency === 'expired' || item.urgency === 'critical'
                                    ? 'bg-rose-50 text-[#BE123C] ring-rose-200/80'
                                    : 'bg-amber-50 text-[#B45309] ring-amber-200/80'
                                }`}
                              >
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                {item.daysLeft < 0
                                  ? `逾期 ${Math.abs(item.daysLeft)} 天`
                                  : `剩 ${item.daysLeft} 天`}
                              </span>
                            </div>
                            <div className="font-semibold text-slate-900">{item.cert.name}</div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {item.cert.vendor && isKnownVendor(item.cert.vendor) ? (
                                <VendorLogo brand={item.cert.vendor} size="xs" variant="pill" />
                              ) : (
                                <StatusBadge value={item.cert.category} />
                              )}
                              <CodeChip value={item.cert.certNo} />
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1">
                              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                                到期：{item.cert.expireDate}
                              </span>
                              <ActionPill
                                className={`!h-9 !px-3 ${HR_PILL_INLINE_CLS}`}
                                disabled={renewing}
                                onClick={() => {
                                  setRenewing(true);
                                  void renewEmployeeCertificate(item.empId, item.cert.id, nextTwoYears).finally(() => setRenewing(false));
                                }}
                              >
                                <RefreshCw className="h-3 w-3 shrink-0" />
                                续期两年
                              </ActionPill>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="hidden overflow-x-auto md:block">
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
                                    className={HR_PILL_INLINE_CLS}
                                    disabled={renewing}
                                    onClick={() => {
                                      setRenewing(true);
                                      void renewEmployeeCertificate(item.empId, item.cert.id, nextTwoYears).finally(() => setRenewing(false));
                                    }}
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
                    </>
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
                          <div className="min-w-0 flex-1 space-y-1.5">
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
                                className={HR_PILL_INLINE_CLS}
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

                          <div className="mt-2 flex flex-wrap gap-1.5 pl-0 sm:pl-9">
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
  const { isMobile } = useViewport();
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
  const [saving, setSaving] = useState(false);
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
    if (saving) return false;
    setSaving(true);
    const saved = await updateCandidateInterview(candidate.id, {
      candScores: scoresDraft,
      interviewNote: noteDraft,
      interviewer: interviewerDraft,
      advanceStage,
    }).finally(() => setSaving(false));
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
      onClose={() => !saving && onClose()}
      title={`${candidate.name} · 面试评估与画像诊断`}
      subtitle={`${candidate.code} · ${candidate.applyTitle} · ${candidate.education} / ${candidate.school}（${candidate.workYears}年）`}
      badge={isMobile ? <StatusBadge value={candidate.stage} /> : <RecruitStageTrack stage={candidate.stage} />}
      tone={copilot.matchScore >= 85 ? 'emerald' : 'brand'}
      widthClass="max-w-4xl"
      allowFullscreen={!isMobile}
      bodyClassName={HR_DRAWER_BODY_CLS}
      footer={
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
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
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" disabled={saving} onClick={onClose} className="oa-btn-ghost h-9 text-xs sm:h-8">
              关闭
            </button>
            <button
              type="button"
              disabled={saving || candidate.stage === '已入职'}
              onClick={() => handleSave(false)}
              className="oa-btn-subtle h-9 text-xs sm:h-8"
            >
              <Save className="h-3.5 w-3.5 shrink-0" />
              {saving ? '保存中…' : '保存复评'}
            </button>
            {candidate.stage === 'Offer待入职' ? (
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  if (await handleSave(false)) onOnboard(candidate.id);
                }}
                className="oa-btn-brand h-9 text-xs sm:h-8"
              >
                <UserCheck className="h-3.5 w-3.5 shrink-0" />
                确认并办理入职
              </button>
            ) : (
              candidate.stage !== '已入职' && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(true)}
                  className="oa-btn-brand h-9 text-xs sm:h-8"
                >
                  保存并推进
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                </button>
              )
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {isMobile && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-xs">
            <span className="font-medium text-slate-500">当前进度</span>
            <RecruitStageTrack stage={candidate.stage} compact />
          </div>
        )}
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
            title="契合评估与谈薪参考"
            icon={<Sparkles className="h-3.5 w-3.5" />}
            tone="emerald"
            className="lg:col-span-7"
          >
            <div className="space-y-3.5 text-xs">
              {/* 单层无套盒期望薪资 + 契合度并排对齐条 */}
              <div className="flex items-center justify-between gap-3 border-b border-[#EDF2F7] pb-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-900">
                    <Wallet className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                    <span>期望 {candidate.expectedSalaryK}</span>
                    <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                      {copilot.salaryInsight.tag}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] leading-snug text-slate-500">
                    {copilot.salaryInsight.detail}
                  </div>
                </div>
                <div className="shrink-0">
                  <RingGauge
                    value={copilot.matchScore}
                    size={44}
                    strokeWidth={4}
                    color={copilot.matchScore >= 85 ? '#0F8A5F' : '#2356D8'}
                    label={`${copilot.matchScore}%`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {(() => {
                  const hasPositiveStrength = copilot.strengths.some((st) => st.delta >= 0);
                  return (
                    <div>
                      <div className="mb-1.5 text-[11px] font-semibold text-slate-400">
                        {hasPositiveStrength ? '优势长板维度' : '相对靠前维度'}
                      </div>
                      <div
                        className={`divide-y divide-[#EDF2F7] border-l-2 pl-2.5 ${
                          hasPositiveStrength ? 'border-[#0F8A5F]' : 'border-slate-300'
                        }`}
                      >
                        {copilot.strengths.map((st) => (
                          <div
                            key={st.label}
                            className="flex items-center justify-between py-1.5 text-[11.5px]"
                          >
                            <span className="font-medium text-slate-800">{st.label}</span>
                            <span
                              className={`font-mono font-bold tabular-nums ${
                                st.delta >= 0 ? 'text-[#0F8A5F]' : 'text-slate-600'
                              }`}
                            >
                              {st.score} ({st.delta >= 0 ? `+${st.delta}` : st.delta})
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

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
                    aria-pressed={verified}
                    onClick={() => toggleQuestion(item.id)}
                    title={verified ? '取消已核验标记' : '标记此题已追问核验'}
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-[11px] font-bold transition active:scale-95 sm:h-6 sm:w-6 ${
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
                  <input aria-label="主面试官"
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
                      aria-pressed={active}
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
                aria-label="面试速记"
                value={rawMemo}
                onChange={(e) => setRawMemo(e.target.value)}
                placeholder="补充面试速记"
                className="oa-input w-full"
              />

              <FormField label="正式评估结论">
                <textarea aria-label="正式评估结论"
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
  const { isMobile } = useViewport();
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
      allowFullscreen={!isMobile}
      bodyClassName={HR_DRAWER_BODY_CLS}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-500 tabular-nums">
            当前列表 {filteredPlans.length} 人 · 月增资{' '}
            <strong className="font-bold text-[#0F8A5F]">
              +¥{filteredMonthlyDelta.toLocaleString()}
            </strong>
          </span>
          <button type="button" onClick={onClose} className="oa-btn-ghost ml-auto h-9 px-3 text-xs sm:h-8">
            关闭
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* 手机统一 3 列等分细线摘要条，消除 2+1 不对称 */}
        <div className="grid grid-cols-3 divide-x divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white sm:gap-3 sm:divide-x-0 sm:overflow-visible sm:rounded-none sm:border-0 sm:bg-transparent">
          <div className="flex items-center justify-between px-3 py-2.5 sm:rounded-xl sm:border sm:border-[#E2E8F0] sm:bg-white sm:px-4 sm:py-3 sm:shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="min-w-0">
              <div className="truncate text-[10.5px] font-medium text-slate-400 sm:text-[11px]">重点保留</div>
              <div className="mt-1 text-base font-bold text-[#BE123C] tabular-nums sm:text-lg">
                {highCount}
                <span className="ml-0.5 text-[11px] font-medium text-slate-400">人</span>
              </div>
            </div>
            <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-[#DC2626] ring-1 ring-inset ring-rose-200/80 sm:flex">
              <ShieldAlert className="h-4 w-4" />
            </span>
          </div>

          <div className="flex items-center justify-between px-3 py-2.5 sm:rounded-xl sm:border sm:border-[#E2E8F0] sm:bg-white sm:px-4 sm:py-3 sm:shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="min-w-0">
              <div className="truncate text-[10.5px] font-medium text-slate-400 sm:text-[11px]">低于中位</div>
              <div className="mt-1 text-base font-bold text-[#2356D8] tabular-nums sm:text-lg">
                {belowCount}
                <span className="ml-0.5 text-[11px] font-medium text-slate-400">人</span>
              </div>
            </div>
            <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/80 sm:flex">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>

          <div className="flex items-center justify-between px-3 py-2.5 sm:rounded-xl sm:border sm:border-[#E2E8F0] sm:bg-white sm:px-4 sm:py-3 sm:shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="min-w-0">
              <div className="truncate text-[10.5px] font-medium text-slate-400 sm:text-[11px]">月增资测算</div>
              <div className="mt-1 truncate text-sm font-bold text-[#0F8A5F] tabular-nums sm:text-lg">
                +¥{totalMonthlyDelta.toLocaleString()}
              </div>
            </div>
            <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80 sm:flex">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
        </div>

        <HrHScrollFade>
          <SegmentedTabs
            layoutId="hr-merit-filter-tabs"
            value={filterTab}
            onChange={(v) => setFilterTab(v as typeof filterTab)}
            className={`w-full pr-4 ${HR_HSCROLL_TABS_CLS}`}
            options={[
              { value: 'all', label: '全部', count: plans.length },
              { value: 'high', label: '重点保留', count: highCount },
              { value: 'below', label: '低于中位', count: belowCount },
              { value: 'watch', label: '持续关注', count: watchCount },
            ]}
          />
        </HrHScrollFade>

        <DrawerSection
          title="在岗员工薪酬分位与调薪测算清单"
          icon={<Wallet className="h-3.5 w-3.5" />}
          noPadding
        >
          {/* 手机端扁平细线清单 (<768px，单层白卡零套盒) */}
          <div className="divide-y divide-[#EDF2F7] md:hidden">
            {filteredPlans.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                当前筛选条件下暂无员工
                {filterTab !== 'all' && <button type="button" className="oa-btn-ghost ml-2 h-8" onClick={() => setFilterTab('all')}>查看全部</button>}
              </div>
            ) : (
              filteredPlans.map((p) => {
                const emp = employees.find((e) => e.id === p.empId);
                return (
                  <div key={p.empId} className="px-3.5 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <AvatarChip name={p.empName} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-bold text-slate-900">{p.empName}</span>
                            {emp && <StatusBadge value={emp.currentPerfGrade} />}
                          </div>
                          <div className="mt-0.5">
                            <TrackLevelChip track={p.track} level={emp?.level} compact />
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${
                          p.retentionLevel === '重点保留'
                            ? 'bg-rose-50 text-[#BE123C] ring-rose-200/80'
                            : p.retentionLevel === '持续关注'
                            ? 'bg-amber-50 text-[#B45309] ring-amber-200/80'
                            : 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                        }`}
                      >
                        {p.retentionLevel}
                      </span>
                    </div>

                    <HrCardMetricStrip
                      className="mt-2.5"
                      items={[
                        {
                          label: '当前月薪',
                          value: `¥${p.currentSalary.toLocaleString()}`,
                          sub: `中位 ¥${p.trackMedianSalary.toLocaleString()}`,
                        },
                        {
                          label: '序列分位',
                          value: `${p.compaRatioPct}%`,
                          sub: p.bandLabel,
                        },
                        {
                          label: '建议调薪',
                          value: <span className="text-[#0F8A5F]">+{p.suggestedMinPct}%~{p.suggestedMaxPct}%</span>,
                          sub: `¥${p.suggestedSalary.toLocaleString()}`,
                        },
                      ]}
                    />

                    <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2">
                      <span className="min-w-0 truncate text-[11px] text-slate-500">
                        {p.riskReasons[0] || '薪酬结构稳健'}
                      </span>
                      <ActionPill
                        className={`!h-9 shrink-0 !px-3 ${HR_PILL_INLINE_CLS}`}
                        onClick={() => {
                          onPickEmployeeForRaise(p);
                          onClose();
                        }}
                      >
                        <TrendingUp className="h-3 w-3 shrink-0" />
                        带入调薪
                      </ActionPill>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="hidden overflow-x-auto md:block">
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
                    {filterTab !== 'all' && <button type="button" className="oa-btn-ghost ml-2 h-8" onClick={() => setFilterTab('all')}>查看全部</button>}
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
                            className={HR_PILL_INLINE_CLS}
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
  const { isMobile } = useViewport();
  const { employees, portraitMolds, getLiveOaMetrics, saveEmployeeIdp } = useHRStore();

  const [planDraft, setPlanDraft] = useState<EmployeeIdpPlan | null>(null);
const [saving, setSaving] = useState(false);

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
    if (saving) return;
    setSaving(true);
    try {
      if (await saveEmployeeIdp(employee.id, planDraft)) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={Boolean(employee)}
      onClose={() => !saving && onClose()}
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
      allowFullscreen={!isMobile}
      bodyClassName={HR_DRAWER_BODY_CLS}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <button type="button" disabled={saving} onClick={handleRegenerate} className="oa-btn-ghost h-9 text-xs sm:h-8">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
            按能力短板重算
          </button>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" disabled={saving} onClick={onClose} className="oa-btn-ghost h-9 text-xs sm:h-8">
              取消
            </button>
            <button type="button" disabled={saving} onClick={handleSave} className="oa-btn-brand h-9 text-xs sm:h-8">
              <Save className="h-3.5 w-3.5 shrink-0" />
              {saving ? '保存中…' : '保存至员工档案'}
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
              <select aria-label="配对带教导师"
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
                {!mentorOptions.some((m) => m.name === planDraft.mentorName) && (
                  <option value={planDraft.mentorName}>{planDraft.mentorName || '暂无可选导师'}</option>
                )}
                {mentorOptions.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.name}（{m.title} · {m.currentPerfGrade}级）
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="目标攻克认证">
              <input aria-label="目标攻克认证"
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
                  aria-label={`${st.tag} ${st.title}`}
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
const fmtWan = (val: number, decimals = 1) =>
  Number(val || 0).toLocaleString('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

const fmtRoi = (val: number) => `${Number(val || 0).toFixed(1)}x`;

const shortDeptLabel = (dept: string) => dept.replace(/（.*?）|\(.*?\)/g, '').trim() || dept;

function allocateIntegerPercents(values: number[]): number[] {
  const total = values.reduce((s, v) => s + Math.max(0, v), 0);
  if (total <= 0) return values.map(() => 0);
  const raw = values.map((v) => (Math.max(0, v) / total) * 100);
  const floors = raw.map((v) => Math.floor(v));
  let remainder = 100 - floors.reduce((s, v) => s + v, 0);
  const order = raw
    .map((v, idx) => ({ idx, frac: v - floors[idx], val: values[idx] }))
    .filter((item) => item.val > 0)
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < order.length && remainder > 0; i += 1) {
    floors[order[i].idx] += 1;
    remainder -= 1;
  }
  return floors;
}

const GRADE_PILL_CLS: Record<string, string> = {
  S: 'bg-[#EEF3FF] text-[#1D46B8]',
  A: 'bg-emerald-50 text-[#0F8A5F]',
  'B+': 'bg-cyan-50 text-[#0E7490]',
  B: 'bg-amber-50 text-[#B45309]',
  C: 'bg-rose-50 text-[#BE123C]',
};

export const TalentRoiAnalyticsDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const { isMobile } = useViewport();
  const { projects } = useOAStore();
  const { employees, payrollSlips, getLiveOaMetrics, openEmployee360 } = useHRStore();
  const [quadFilter, setQuadFilter] = useState<'全部' | TalentRoiQuadrant>('全部');
  const [trackFilter, setTrackFilter] = useState<string>('全部');
  const [chartMode, setChartMode] = useState<'quadrant' | 'rank'>('quadrant');
  const [hoveredQuad, setHoveredQuad] = useState<TalentRoiQuadrant | null>(null);
  const [focusedEmpId, setFocusedEmpId] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [sortState, setSortState] = useState<SortState | null>({ key: 'roiMultiple', dir: 'desc' });

  useEffect(() => {
    if (!open) {
      setFocusedEmpId(null);
      setHoveredQuad(null);
    }
  }, [open]);

  const fullRoiReport = useMemo(
    () =>
      computeOrgTalentRoi({
        employees,
        payrollSlips,
        projects,
        getLiveOaMetrics,
      }),
    [employees, payrollSlips, projects, getLiveOaMetrics]
  );

  const trackOptions = useMemo(() => {
    const counts = new Map<string, number>();
    fullRoiReport.rows.forEach((r) => {
      counts.set(r.track, (counts.get(r.track) || 0) + 1);
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([track, count]) => ({ value: track, label: `${track} (${count})` }));
  }, [fullRoiReport.rows]);

  const scopedReport = useMemo(() => {
    if (trackFilter === '全部') return fullRoiReport;
    const subRows = fullRoiReport.rows.filter((r) => r.track === trackFilter);
    return summarizeTalentRoiScope(subRows);
  }, [fullRoiReport, trackFilter]);

  const quadSummaryMap = useMemo(() => {
    const totalCount = scopedReport.rows.length;
    const grouped = ROI_QUADRANT_ORDER.map((q) => {
      const members = scopedReport.rows.filter((r) => r.quadrant === q);
      const qCost = members.reduce((s, r) => s + r.annualCostWan, 0);
      const qOut = members.reduce((s, r) => s + r.attributedOutputWan, 0);
      return { q, members, qCost, qOut };
    });
    const outputPcts = allocateIntegerPercents(grouped.map((g) => g.qOut));

    const map = {} as Record<
      TalentRoiQuadrant,
      { count: number; headcountPct: number; outputSharePct: number; avgRoi: number }
    >;

    grouped.forEach(({ q, members, qCost, qOut }, idx) => {
      map[q] = {
        count: members.length,
        headcountPct: totalCount > 0 ? Math.round((members.length / totalCount) * 100) : 0,
        outputSharePct: outputPcts[idx],
        avgRoi: members.length > 0 ? Number((qOut / Math.max(1, qCost)).toFixed(1)) : 0,
      };
    });
    return map;
  }, [scopedReport]);

  const aboveAvgCount = useMemo(
    () => scopedReport.rows.filter((r) => r.roiMultiple >= scopedReport.avgRoiMultiple).length,
    [scopedReport]
  );

  const topRow = scopedReport.rows[0] || null;
  const spotlightRow = useMemo(() => {
    if (focusedEmpId) {
      return scopedReport.rows.find((r) => r.empId === focusedEmpId) || topRow;
    }
    if (quadFilter !== '全部') {
      return scopedReport.rows.find((r) => r.quadrant === quadFilter) || topRow;
    }
    return scopedReport.rows.find((r) => r.quadrant === '高产低薪洼地') || topRow;
  }, [focusedEmpId, quadFilter, scopedReport.rows, topRow]);

  const quadFilteredRows = useMemo(
    () =>
      quadFilter === '全部'
        ? scopedReport.rows
        : scopedReport.rows.filter((r) => r.quadrant === quadFilter),
    [scopedReport.rows, quadFilter]
  );

  const visibleRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = q
      ? quadFilteredRows.filter(
          (r) =>
            r.name.toLowerCase().includes(q) ||
            r.dept.toLowerCase().includes(q) ||
            r.track.toLowerCase().includes(q) ||
            r.outputNote.toLowerCase().includes(q)
        )
      : [...quadFilteredRows];

    if (sortState) {
      const mul = sortState.dir === 'asc' ? 1 : -1;
      list.sort((a, b) => {
        if (sortState.key === 'annualCostWan') return (a.annualCostWan - b.annualCostWan) * mul;
        if (sortState.key === 'attributedOutputWan')
          return (a.attributedOutputWan - b.attributedOutputWan) * mul;
        return (a.roiMultiple - b.roiMultiple) * mul;
      });
    }
    return list;
  }, [quadFilteredRows, searchText, sortState]);

  const rankChartItems = useMemo(
    () =>
      [...quadFilteredRows]
        .sort((a, b) => b.roiMultiple - a.roiMultiple)
        .map((r) => ({
          id: r.empId,
          name: r.name,
          subtitle: `${r.track} · ¥${fmtWan(r.annualCostWan)}万 → ¥${fmtWan(r.attributedOutputWan)}万`,
          value: r.roiMultiple,
        })),
    [quadFilteredRows]
  );

  const filteredCostWan = useMemo(
    () => Number(visibleRows.reduce((s, r) => s + r.annualCostWan, 0).toFixed(1)),
    [visibleRows]
  );
  const filteredOutputWan = useMemo(
    () => Number(visibleRows.reduce((s, r) => s + r.attributedOutputWan, 0).toFixed(1)),
    [visibleRows]
  );
  const filteredAvgRoi = useMemo(
    () => Number((filteredOutputWan / Math.max(1, filteredCostWan)).toFixed(1)),
    [filteredOutputWan, filteredCostWan]
  );
  const maxRoi = useMemo(
    () => Math.max(8, ...scopedReport.rows.map((r) => r.roiMultiple)),
    [scopedReport.rows]
  );

  const hasActiveFilter = quadFilter !== '全部' || trackFilter !== '全部' || searchText.trim() !== '';

  const resetFilters = () => {
    setQuadFilter('全部');
    setTrackFilter('全部');
    setSearchText('');
    setFocusedEmpId(null);
  };

  const handleOpenEmployee = (empId: string) => {
    onClose();
    openEmployee360(empId);
  };

  const valuePoolSummary = quadSummaryMap['高产低薪洼地'];

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="组织人效与投入产出 ROI"
      subtitle={`${trackFilter === '全部' ? '全司' : trackFilter} · 在岗 ${scopedReport.rows.length} 人`}
      tone="brand"
      widthClass="max-w-[1060px]"
      allowFullscreen={!isMobile}
      bodyClassName={HR_DRAWER_BODY_CLS}
      headerExtra={
        trackOptions.length > 1 ? (
          <Select
            size="small"
            value={trackFilter}
            onChange={(val) => {
              setTrackFilter(val);
              setQuadFilter('全部');
              setFocusedEmpId(null);
            }}
            popupMatchSelectWidth={false}
            className="w-[106px] sm:w-[128px]"
            options={[
              { value: '全部', label: `全部序列 (${fullRoiReport.rows.length})` },
              ...trackOptions,
            ]}
          />
        ) : undefined
      }
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 tabular-nums">
            <span>
              {visibleRows.length === scopedReport.rows.length
                ? `共 ${visibleRows.length} 人`
                : `筛选 ${visibleRows.length} / ${scopedReport.rows.length} 人`}
            </span>
            <span className="h-3 w-px bg-[#E2E8F0]" aria-hidden="true" />
            <span>
              成本 <strong className="font-semibold text-slate-800">¥{fmtWan(filteredCostWan)}万</strong>
            </span>
            <span className="h-3 w-px bg-[#E2E8F0]" aria-hidden="true" />
            <span>
              产出 <strong className="font-semibold text-slate-900">¥{fmtWan(filteredOutputWan)}万</strong>
            </span>
            {visibleRows.length > 0 && (
              <>
                <span className="hidden h-3 w-px bg-[#E2E8F0] sm:inline-block" aria-hidden="true" />
                <span className="hidden sm:inline">
                  均效 <strong className="font-semibold text-[#0F8A5F]">{fmtRoi(filteredAvgRoi)}</strong>
                </span>
              </>
            )}
          </div>
          <div className="ml-auto flex items-center gap-2">
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="oa-btn-ghost inline-flex h-8 items-center gap-1 px-2.5 text-xs text-slate-600"
              >
                <RotateCcw className="h-3 w-3" />
                <span>重置筛选</span>
              </button>
            )}
            <button type="button" onClick={onClose} className="oa-btn-ghost h-9 px-3.5 text-xs sm:h-8">
              关闭
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* 1. 极简金融级核心指标带（纯排版秩序，零杂乱图标盒与多色徽章堆砌） */}
        <section className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="grid grid-cols-2 divide-[#EDF2F7] lg:grid-cols-4 lg:divide-x">
            <div className="px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="text-[11.5px] font-medium text-slate-500">在岗年化总包</div>
              <div className="mt-1.5 flex items-baseline gap-1 text-[22px] font-semibold leading-none tracking-[-0.03em] text-slate-900 tabular-nums sm:text-[25px]">
                <FormattedMetricValue value={`¥${fmtWan(scopedReport.totalAnnualCostWan)}`} />
                <span className="text-xs font-medium text-slate-400">万</span>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-400 tabular-nums">
                人均 ¥{fmtWan(scopedReport.avgAnnualCostWan)}万/年
              </div>
            </div>

            <div className="border-l border-[#EDF2F7] px-4 py-3.5 sm:px-5 sm:py-4 lg:border-l-0">
              <div className="text-[11.5px] font-medium text-slate-500">关联业务产出</div>
              <div className="mt-1.5 flex items-baseline gap-1 text-[22px] font-semibold leading-none tracking-[-0.03em] text-[#2356D8] tabular-nums sm:text-[25px]">
                <FormattedMetricValue value={`¥${fmtWan(scopedReport.totalAttributedWan)}`} />
                <span className="text-xs font-medium text-slate-400">万</span>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-400 tabular-nums">
                人均 ¥{fmtWan(scopedReport.avgAttributedWan)}万/年
              </div>
            </div>

            <div className="border-t border-[#EDF2F7] px-4 py-3.5 sm:px-5 sm:py-4 lg:border-t-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-slate-500">团队投入产出比</span>
                <span className="text-[11px] font-medium text-[#0F8A5F] tabular-nums">
                  {aboveAvgCount}/{scopedReport.rows.length} 超均效
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline gap-1 text-[22px] font-semibold leading-none tracking-[-0.03em] text-slate-900 tabular-nums sm:text-[25px]">
                <FormattedMetricValue value={fmtRoi(scopedReport.avgRoiMultiple)} />
              </div>
              <div className="mt-1.5 text-[11px] text-slate-400 tabular-nums">
                中位 {fmtRoi(scopedReport.medianRoiMultiple)}
                {topRow ? ` · 峰值 ${fmtRoi(topRow.roiMultiple)}` : ''}
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                setQuadFilter((prev) => (prev === '高产低薪洼地' ? '全部' : '高产低薪洼地'))
              }
              className={`group relative border-l border-t border-[#EDF2F7] px-4 py-3.5 text-left transition-colors sm:px-5 sm:py-4 lg:border-l-0 lg:border-t-0 ${
                quadFilter === '高产低薪洼地' ? 'bg-[#FFFDF7]' : 'hover:bg-[#FAFBFD]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-[#D97706] transition-transform duration-200 ${
                  quadFilter === '高产低薪洼地'
                    ? 'scale-x-100'
                    : 'scale-x-0 group-hover:scale-x-100'
                }`}
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-slate-500">高产低薪洼地</span>
                <ChevronRight
                  className={`h-3.5 w-3.5 transition-transform ${
                    quadFilter === '高产低薪洼地'
                      ? 'translate-x-0.5 text-[#D97706]'
                      : 'text-slate-300 group-hover:translate-x-0.5 group-hover:text-slate-500'
                  }`}
                />
              </div>
              <div className="mt-1.5 flex items-baseline gap-1 text-[22px] font-semibold leading-none tracking-[-0.03em] tabular-nums sm:text-[25px]">
                <span className={valuePoolSummary.count > 0 ? 'text-[#B45309]' : 'text-slate-400'}>
                  {valuePoolSummary.count}
                </span>
                <span className="text-xs font-medium text-slate-400">人</span>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-400 tabular-nums">
                {valuePoolSummary.count > 0
                  ? `贡献 ${valuePoolSummary.outputSharePct}% 产出 · 优先激励`
                  : '当前分布均衡'}
              </div>
            </button>
          </div>
        </section>

        {/* 2. 主分析工作台（Bento 左右分栏：纯白编辑式主图 + 248px 象限筛选与聚焦侧栏） */}
        <section className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_248px]">
            {/* 左侧主可视化舞台 */}
            <div className="flex min-w-0 flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F1F5F9] px-4 py-3 sm:px-5">
                <h3 className="text-[13.5px] font-semibold tracking-tight text-slate-900">
                  {chartMode === 'quadrant' ? '人效四象限分布' : '投入产出比排行'}
                </h3>
                <SegmentedTabs
                  layoutId="hr-roi-chart-mode"
                  value={chartMode}
                  onChange={(v) => setChartMode(v as 'quadrant' | 'rank')}
                  options={[
                    {
                      value: 'quadrant',
                      label: '四象限',
                      icon: <Crosshair className="h-3 w-3" />,
                    },
                    {
                      value: 'rank',
                      label: '效率排行',
                      icon: <BarChart3 className="h-3 w-3" />,
                    },
                  ]}
                />
              </div>

              <div className="flex-1">
                <AnimatePresence mode="wait" initial={false}>
                  {chartMode === 'quadrant' ? (
                    <motion.div
                      key="quadrant-view"
                      initial={{ opacity: 0, y: 3 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -3 }}
                      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    >
                      <TalentRoiQuadrantChart
                        embedded
                        rows={scopedReport.rows}
                        activeQuadrant={quadFilter}
                        hoveredQuadrant={hoveredQuad}
                        focusedEmpId={focusedEmpId}
                        onFocusEmployee={setFocusedEmpId}
                        onSelectEmployee={handleOpenEmployee}
                      />
                    </motion.div>
                  ) : (
                    <motion.div
                      key="rank-view"
                      initial={{ opacity: 0, y: 3 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -3 }}
                      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      className="max-h-[344px] overflow-y-auto px-4 py-3.5 sm:px-5"
                    >
                      {rankChartItems.length === 0 ? (
                        <div className="flex h-[260px] flex-col items-center justify-center gap-2 text-xs text-slate-400">
                          <span>当前象限暂无成员</span>
                          <button
                            type="button"
                            onClick={() => setQuadFilter('全部')}
                            className="font-semibold text-[#2356D8] hover:underline"
                          >
                            查看全员
                          </button>
                        </div>
                      ) : (
                        <BenchmarkRankChart
                          items={rankChartItems}
                          variant="attainment"
                          unit="x"
                          compact={rankChartItems.length > 6}
                          targetThreshold={scopedReport.avgRoiMultiple}
                          thresholdLabel="团队均效"
                          qualifiedLabel="超均效"
                          showAvatar
                          animateKey={`${trackFilter}-${quadFilter}`}
                          onItemClick={(item) => handleOpenEmployee(item.id)}
                        />
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* 右侧 248px 象限结构与实时聚焦侧栏（无套盒，1px 细线分隔） */}
            <aside className="flex flex-col justify-between border-t border-[#EDF2F7] bg-[#FCFDFE] md:border-l md:border-t-0">
              <div className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-semibold text-slate-500">象限产出占比</span>
                  {quadFilter !== '全部' && (
                    <button
                      type="button"
                      onClick={() => setQuadFilter('全部')}
                      className="text-[11px] font-medium text-[#2356D8] hover:underline"
                    >
                      查看全员
                    </button>
                  )}
                </div>

                {/* 单条极简比例分段轨 */}
                <div className="mt-2.5 flex h-[6px] w-full gap-[2px] overflow-hidden rounded-full bg-[#EDF2F7]">
                  {ROI_QUADRANT_ORDER.map((q) => {
                    const stat = quadSummaryMap[q];
                    if (stat.outputSharePct <= 0) return null;
                    const meta = ROI_QUADRANT_META[q];
                    const dimmed =
                      (hoveredQuad !== null && hoveredQuad !== q) ||
                      (quadFilter !== '全部' && quadFilter !== q);
                    return (
                      <div
                        key={q}
                        style={{
                          width: `${stat.outputSharePct}%`,
                          backgroundColor: meta.color,
                          opacity: dimmed ? 0.22 : 0.9,
                        }}
                        className="h-full transition-all duration-200 first:rounded-l-full last:rounded-r-full"
                      />
                    );
                  })}
                </div>

                {/* 4 象限极简列表（悬浮联动主图，点击即筛选） */}
                <div className="mt-3 grid grid-cols-2 gap-1 md:grid-cols-1 md:gap-0.5">
                  {ROI_QUADRANT_ORDER.map((q) => {
                    const meta = ROI_QUADRANT_META[q];
                    const stat = quadSummaryMap[q];
                    const isActive = quadFilter === q;
                    const isDimmed = quadFilter !== '全部' && !isActive;

                    return (
                      <button
                        key={q}
                        type="button"
                        aria-pressed={quadFilter === q}
                        onFocus={() => setHoveredQuad(q)}
                        onBlur={() => setHoveredQuad(null)}
                        onMouseEnter={() => setHoveredQuad(q)}
                        onMouseLeave={() => setHoveredQuad(null)}
                        onClick={() => setQuadFilter((prev) => (prev === q ? '全部' : q))}
                        className={`group relative flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-all duration-150 ${
                          isActive
                            ? `${meta.activeSurface} ring-1 ring-inset ring-[#E2E8F0]`
                            : 'hover:bg-[#F3F6FA]'
                        } ${isDimmed ? 'opacity-45 hover:opacity-90' : 'opacity-100'}`}
                      >
                        <span
                          aria-hidden="true"
                          className={`absolute bottom-2 left-0 top-2 w-[2.5px] rounded-r-full transition-opacity ${
                            isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-60'
                          }`}
                          style={{ backgroundColor: meta.color }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: meta.color }}
                            />
                            <span className="truncate text-xs font-semibold text-slate-800">
                              {meta.shortLabel}
                            </span>
                          </div>
                          <div className="mt-0.5 pl-3.5 text-[10.5px] text-slate-400 tabular-nums">
                            {stat.count > 0 ? `均效 ${fmtRoi(stat.avgRoi)}` : meta.actionHint}
                          </div>
                        </div>

                        <div className="shrink-0 text-right tabular-nums">
                          <div className="text-xs font-semibold text-slate-900">
                            {stat.count}
                            <span className="ml-0.5 text-[10px] font-normal text-slate-400">人</span>
                          </div>
                          <div className="text-[10.5px] text-slate-400">{stat.outputSharePct}%</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 底部聚焦成员卡片（随悬停实时切换，无悬停时默认展示重点激励/领航对象） */}
              {spotlightRow && (
                <div className="border-t border-[#EDF2F7] px-4 py-3">
                  <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                    <span>{focusedEmpId ? '当前聚焦' : '优先关注'}</span>
                    <button
                      type="button"
                      onClick={() => handleOpenEmployee(spotlightRow.empId)}
                      className="font-medium text-[#2356D8] hover:underline"
                    >
                      360° 档案 →
                    </button>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <AvatarChip name={spotlightRow.name} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-900">
                          {spotlightRow.name}
                        </div>
                        <div className="truncate text-[10.5px] text-slate-400">
                          {spotlightRow.track}
                        </div>
                      </div>
                    </div>
                    <span
                      className="shrink-0 font-mono text-sm font-bold tabular-nums"
                      style={{ color: ROI_QUADRANT_META[spotlightRow.quadrant].color }}
                    >
                      {fmtRoi(spotlightRow.roiMultiple)}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                    <span>成本 ¥{fmtWan(spotlightRow.annualCostWan)}万</span>
                    <span className="font-medium text-slate-800">
                      产出 ¥{fmtWan(spotlightRow.attributedOutputWan)}万
                    </span>
                  </div>
                </div>
              )}
            </aside>
          </div>
        </section>

        {/* 3. 低噪金融级效能明细表（行悬停与散点脉动双向联动） */}
        <section className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F1F5F9] px-4 py-3 sm:px-5">
            <div className="flex items-center gap-2">
              <h3 className="text-[13.5px] font-semibold tracking-tight text-slate-900">
                个人效能明细
              </h3>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {visibleRows.length}
              </span>
              {quadFilter !== '全部' && (
                <button
                  type="button"
                  onClick={() => setQuadFilter('全部')}
                  className="inline-flex h-6 items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-[11px] font-medium text-slate-700 transition hover:border-slate-300"
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: ROI_QUADRANT_META[quadFilter].color }}
                  />
                  <span>{ROI_QUADRANT_META[quadFilter].shortLabel}</span>
                  <X className="h-3 w-3 text-slate-400" />
                </button>
              )}
            </div>

            <SearchPillInput
              value={searchText}
              onChange={setSearchText}
              placeholder="搜索姓名、部门或序列"
              widthClass="w-40 sm:w-52"
            />
          </div>

          {/* 手机端极简细线清单 (<768px) */}
          <div className="divide-y divide-[#F1F5F9] md:hidden">
            {visibleRows.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                暂无匹配员工
                {(searchText || trackFilter !== '全部' || quadFilter !== '全部') && <button type="button" className="oa-btn-ghost ml-2 h-8" onClick={resetFilters}>清空筛选</button>}
              </div>
            ) : (
              visibleRows.map((row) => {
                const meta = ROI_QUADRANT_META[row.quadrant];
                const delta = Number((row.roiMultiple - scopedReport.avgRoiMultiple).toFixed(1));
                return (
                  <div
                    key={row.empId}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleOpenEmployee(row.empId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenEmployee(row.empId);
                      }
                    }}
                    className="cursor-pointer px-4 py-3 transition active:bg-[#F8FAFF]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <AvatarChip name={row.name} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-slate-900">
                              {row.name}
                            </span>
                            <span
                              className={`rounded px-1.5 py-[1px] text-[10px] font-semibold ${
                                GRADE_PILL_CLS[row.perfGrade] || 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {row.perfGrade}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-400">
                            {row.track} · {shortDeptLabel(row.dept)}
                          </div>
                        </div>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-slate-600">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: meta.color }}
                        />
                        <span>{meta.shortLabel}</span>
                      </span>
                    </div>

                    <HrCardMetricStrip
                      className="mt-2.5"
                      items={[
                        { label: '年化成本', value: `¥${fmtWan(row.annualCostWan)}万` },
                        { label: '业务产出', value: `¥${fmtWan(row.attributedOutputWan)}万` },
                        {
                          label: '投入产出比',
                          value: (
                            <span style={{ color: meta.color }}>
                              {fmtRoi(row.roiMultiple)}
                              <span className="ml-1 text-[10px] font-normal text-slate-400">
                                {delta === 0 ? '持平' : `${delta > 0 ? '+' : ''}${delta.toFixed(1)}x`}
                              </span>
                            </span>
                          ),
                        },
                      ]}
                    />

                    <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="min-w-0 truncate">{row.outputNote}</span>
                      <span className="shrink-0 font-medium text-[#2356D8]">档案 →</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* 桌面端金融级低噪表格 (>=768px) */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11px] font-medium text-slate-500">
                  <th className="whitespace-nowrap py-2.5 pl-5 pr-3">员工</th>
                  <SortableTh
                    label="年化成本"
                    sortKey="annualCostWan"
                    sortState={sortState}
                    onSort={(k) => setSortState((prev) => cycleSort(prev, k))}
                    align="right"
                    className="px-3"
                  />
                  <SortableTh
                    label="业务产出"
                    sortKey="attributedOutputWan"
                    sortState={sortState}
                    onSort={(k) => setSortState((prev) => cycleSort(prev, k))}
                    align="right"
                    className="px-3"
                  />
                  <SortableTh
                    label="投入产出比"
                    sortKey="roiMultiple"
                    sortState={sortState}
                    onSort={(k) => setSortState((prev) => cycleSort(prev, k))}
                    className="px-3"
                  />
                  <th className="hidden whitespace-nowrap px-3 py-2.5 lg:table-cell">实绩构成</th>
                  <th className="whitespace-nowrap px-3 py-2.5">人效象限</th>
                  <th className="w-16 whitespace-nowrap py-2.5 pl-2 pr-5 text-right" aria-label="操作" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-slate-400">
                      暂无匹配员工
                    {(searchText || trackFilter !== '全部' || quadFilter !== '全部') && <button type="button" className="oa-btn-ghost ml-2 h-8" onClick={resetFilters}>清空筛选</button>}
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((row, idx) => {
                    const meta = ROI_QUADRANT_META[row.quadrant];
                    const delta = Number((row.roiMultiple - scopedReport.avgRoiMultiple).toFixed(1));
                    const isFocused = focusedEmpId === row.empId;

                    return (
                      <tr
                        key={row.empId}
                        onMouseEnter={() => setFocusedEmpId(row.empId)}
                        onMouseLeave={() => setFocusedEmpId(null)}
                        onClick={() => handleOpenEmployee(row.empId)}
                        className={`group cursor-pointer transition-colors ${
                          isFocused ? 'bg-[#F5F8FF]' : 'hover:bg-[#FAFBFD]'
                        }`}
                      >
                        <td className="whitespace-nowrap py-3 pl-5 pr-3">
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`w-4 shrink-0 text-center font-mono text-[11px] tabular-nums ${
                                idx === 0
                                  ? 'font-bold text-[#2356D8]'
                                  : 'font-medium text-slate-300'
                              }`}
                            >
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <AvatarChip name={row.name} size="sm" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <button type="button" aria-haspopup="dialog" onFocus={() => setFocusedEmpId(row.empId)} onBlur={() => setFocusedEmpId(null)} className="rounded font-semibold text-slate-900 hover:text-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500">{row.name}</button>
                                <span
                                  className={`rounded px-1.5 py-[1px] text-[10px] font-semibold leading-tight ${
                                    GRADE_PILL_CLS[row.perfGrade] || 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {row.perfGrade}
                                </span>
                              </div>
                              <div
                                title={`${row.track} · ${row.dept}`}
                                className="mt-0.5 max-w-[168px] truncate text-[11px] text-slate-400"
                              >
                                {row.track} · {shortDeptLabel(row.dept)}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right">
                          <AmountCell value={row.annualCostWan} decimals={1} unit="万" tone="muted" />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right">
                          <AmountCell value={row.attributedOutputWan} decimals={1} unit="万" tone="default" />
                        </td>
                        <td className="px-3 py-3">
                          <div className="w-[118px] space-y-1.5">
                            <div className="flex items-baseline justify-between gap-2 tabular-nums">
                              <span
                                className="font-mono text-[13px] font-bold leading-none"
                                style={{ color: meta.color }}
                              >
                                {fmtRoi(row.roiMultiple)}
                              </span>
                              <span
                                className={`font-mono text-[10.5px] font-medium leading-none ${
                                  delta > 0 ? 'text-[#0F8A5F]' : 'text-slate-400'
                                }`}
                              >
                                {delta === 0
                                  ? '持平'
                                  : delta > 0
                                  ? `+${delta.toFixed(1)}x`
                                  : `${delta.toFixed(1)}x`}
                              </span>
                            </div>
                            <BulletBar
                              value={Math.min(100, Math.round((row.roiMultiple / maxRoi) * 100))}
                              target={Math.min(
                                100,
                                Math.round((scopedReport.avgRoiMultiple / maxRoi) * 100)
                              )}
                              color={meta.color}
                              height={4}
                            />
                          </div>
                        </td>
                        <td className="hidden max-w-[295px] px-3 py-3 text-[11.5px] leading-snug text-slate-500 lg:table-cell">
                          <span className="line-clamp-1" title={row.outputNote}>
                            {row.outputNote}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-slate-700">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: meta.color }}
                            />
                            <span>{row.quadrant}</span>
                          </span>
                        </td>
                        <td className="whitespace-nowrap py-3 pl-2 pr-5 text-right">
                          <span className="inline-flex items-center gap-0.5 text-[11.5px] font-medium text-slate-400 transition-colors group-hover:text-[#2356D8]">
                            <span>档案</span>
                            <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </Drawer>
  );
};
