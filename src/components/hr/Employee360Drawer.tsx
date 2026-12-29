import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Compass,
  CreditCard,
  FileBadge2,
  FileText,
  GraduationCap,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Repeat,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCheck,
  UserMinus,
  X,
} from 'lucide-react';
import {
  getOffboardHandoverPreview,
  submitAtomicOffboard,
  submitProbationConvert,
  type OffboardHandoverPreview,
} from '@/services/api/portalRenewUpgrade.api';
import { listStaffOptions, type StaffOptionItem } from '@/services/api/staffDirectory.api';
import { Drawer, DrawerSection, DrawerStepRail } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo, isKnownVendor } from '@/components/common/VendorLogo';
import { EmployeeGrowthDualChart } from '@/components/hr/HrAdvancedCharts';
import { EmployeeIdpDrawer } from '@/components/hr/HrAiCopilotDrawers';
import {
  HR_DRAWER_BODY_CLS,
  HR_HSCROLL_TABS_CLS,
  HR_PILL_INLINE_CLS,
  HrHScrollFade,
} from '@/components/hr/HrMobileKit';
import { DualPortraitRadar, TrackLevelChip } from '@/components/hr/HrVizWidgets';
import { useViewport } from '@/hooks/useViewport';
import { BulletBar, RingGauge, Sparkline } from '@/components/ui/DataVizKit';
import {
  ChoiceCardGroup,
  FormField,
  LivePreviewStrip,
  QuickPresetChips,
  VendorPickerGrid,
} from '@/components/ui/OverlayFormKit';
import { ActionPill, AvatarChip, SegmentedTabs } from '@/components/ui/StripeKit';
import { AmountCell, CodeChip } from '@/components/ui/TableKit';
import { TRACK_DIMENSION_LABELS } from '@/mock/hrSeedData';
import { HrOriginalFiles, useHrOriginals } from '@/components/hr/HrOriginalFiles';
import { useHRStore } from '@/store/HRStoreContext';
import { isRemoteApiMode } from '@/services/api/auth.api';
import { useOAStore } from '@/store/OAStoreContext';
import { getTodayStr } from '@/utils/date';
import type { PortraitTrackKey } from '@/types/hr';
import {
  CERT_QUICK_SAMPLES,
  evaluateProbationReadiness,
  generatePromotionDraft,
  parseCertificateText,
  recommendCustomerHandoverSuccessor,
} from '@/utils/hrAiEngine';

const VENDOR_CHOICES = ['华为', '深信服', 'IP-guard', '腾讯云', '阿里云', '安恒', '天融信', '长亭', '华三'];

const CERT_LEVEL_PRESETS = ['HCIE / 专家级', 'SCSP / 高级认证', 'PMP / CISP', '金牌销售认证', '全日制本科 / 硕士'];

const LIFECYCLE_PRESETS: Record<'试用转正' | '晋升调级' | '离职归档', string[]> = {
  试用转正: ['试用期目标与方案能力考核达标，按期转正', '提前完成首单签约与客户认可，申请提前转正'],
  晋升调级: ['年度绩效 S/A 级且多维贡献突出，晋升职级', '具备带队与跨部铁三角协同能力，调整为骨干管理岗'],
  离职归档: ['已完成名下客户、合同及文档交接，档案封存留底', '个人职业规划变动，工作交接完毕并归档用于画像复盘'],
};

const OFFBOARD_SYNC_SCOPES = [
  { key: 'customers', label: '客户档案' },
  { key: 'projects', label: '在跟商机' },
  { key: 'contracts', label: '未收尾款合同' },
  { key: 'renewals', label: '在途续费单' },
  { key: 'tasks', label: '待办审批' },
  { key: 'channels', label: '负责渠道' },
  { key: 'wecom_groups', label: '企微外部群' },
] as const;

function isExpiringSoon(dateStr?: string): boolean {
  if (!dateStr) return false;
  const target = new Date(`${dateStr.slice(0, 10)}T00:00:00`).getTime();
  const base = new Date(`${getTodayStr()}T00:00:00`).getTime();
  if (Number.isNaN(target)) return false;
  const diffDays = Math.ceil((target - base) / 86400000);
  return diffDays >= 0 && diffDays <= 90;
}

function calcTenureYears(joinDate: string, endDate?: string): string {
  const start = new Date(`${joinDate.slice(0, 10)}T00:00:00`).getTime();
  const end = new Date(`${(endDate || getTodayStr()).slice(0, 10)}T00:00:00`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return '0.2';
  return ((end - start) / (365.25 * 86400000)).toFixed(1);
}

export const Employee360Drawer: React.FC = () => {
  const navigate = useNavigate();
  const { isMobile } = useViewport();
  const {
    user,
    customers,
    projects,
    tasks,
    getVisibleHubRows,
    handoverCustomers,
    hasPermission,
    pushToast,
  } = useOAStore();
  const {
    employees,
    attendanceList,
    activeEmployee360: emp,
    canViewAllSalaries,
    canViewSalaryOf,
    openEmployee360,
    closeEmployee360,
    getLiveOaMetrics,
    portraitMolds,
    addEmployeeCertificate,
    renewEmployeeCertificate,
    applyLifecycleEvent,
    offboardEmployeeWithHandover,
    refreshHrView,
  } = useHRStore();

  const originals = useHrOriginals('employees', emp?.id);
  const canUpload = canViewAllSalaries && emp?.status !== '已离职';
  const [tab, setTab] = useState<'profile' | 'certs' | 'growth' | 'competency'>('profile');
  const [certFilter, setCertFilter] = useState<'全部' | '原厂认证' | '行业资质' | '学历学位'>('全部');
  const [certModalOpen, setCertModalOpen] = useState(false);
  const [savingCert, setSavingCert] = useState(false);
  const [certRawText, setCertRawText] = useState('');
  const [certParsedLabel, setCertParsedLabel] = useState<string | null>(null);
  const [certName, setCertName] = useState('');
  const [certCat, setCertCat] = useState<'原厂认证' | '行业资质' | '学历学位'>('原厂认证');
  const [certVendor, setCertVendor] = useState<string[]>(['华为']);
  const [certLevel, setCertLevel] = useState('');
  const [certNo, setCertNo] = useState('');
  const [certIssue, setCertIssue] = useState('');
  const [certExpire, setCertExpire] = useState('');

  const [lifeModal, setLifeModal] = useState<'试用转正' | '晋升调级' | '离职归档' | null>(null);
  const [lifeDetail, setLifeDetail] = useState('');
  const [lifeNextTitle, setLifeNextTitle] = useState('');
  const [probationEffectiveDate, setProbationEffectiveDate] = useState(() => getTodayStr());
  const [syncHandoverOnLeave, setSyncHandoverOnLeave] = useState(true);
  const [leaveSuccessor, setLeaveSuccessor] = useState('');
  const [taskSuccessorId, setTaskSuccessorId] = useState('');
  const [syncScopes, setSyncScopes] = useState<string[]>(OFFBOARD_SYNC_SCOPES.map((s) => s.key));
  const [offboardConfirmed, setOffboardConfirmed] = useState(false);
  const [offboardReceipt, setOffboardReceipt] = useState<{
    empName: string;
    successorName: string;
    summary: string;
    scopeLabels: string[];
    transferredAt: string;
  } | null>(null);
  const [handoverPreview, setHandoverPreview] = useState<OffboardHandoverPreview | null>(null);
  const [loadingHandoverPreview, setLoadingHandoverPreview] = useState(false);
  const [staffOptions, setStaffOptions] = useState<StaffOptionItem[]>([]);
  const [submittingLifecycle, setSubmittingLifecycle] = useState(false);
  const [idpOpen, setIdpOpen] = useState(false);

  const empOwnedCustomers = useMemo(
    () => (emp ? customers.filter((c) => c.salesOwner === emp.name) : []),
    [emp, customers]
  );

  const empActiveProjectsCount = useMemo(() => {
    if (!emp) return 0;
    return projects.filter(
      (p) =>
        p.salesOwner === emp.name &&
        p.projectStatus === '跟单中'
    ).length;
  }, [emp, projects]);

  const offboardSuccessors = useMemo(() => {
    if (!emp || empOwnedCustomers.length === 0) return [];
    return recommendCustomerHandoverSuccessor({
      fromOwner: emp.name,
      targetCustomers: empOwnedCustomers,
      allCustomers: customers,
      projects,
      employees,
    });
  }, [emp, empOwnedCustomers, customers, projects, employees]);

  const metrics = useMemo(() => (emp ? getLiveOaMetrics(emp) : null), [emp, getLiveOaMetrics]);

  const localHandoverFallback = useMemo<OffboardHandoverPreview>(() => {
    if (!emp) {
      return {
        customerCount: 0,
        projectCount: 0,
        unpaidContractCount: 0,
        unpaidContractAmount: 0,
        renewalCount: 0,
        pendingTaskCount: 0,
        channelCount: 0,
        wecomGroupCount: 0,
      };
    }
    const salesContracts = getVisibleHubRows('salesContracts').filter(
      (c) => c.owner === emp.name && Math.max(0, (c.amount ?? 0) - (c.receivedAmount ?? 0)) > 0
    );
    const unpaidAmount = salesContracts.reduce(
      (s, c) => s + Math.max(0, (c.amount ?? 0) - (c.receivedAmount ?? 0)),
      0
    );
    const renewRows = getVisibleHubRows('renewProject').filter(
      (r) => r.owner === emp.name && (r.progress ?? 0) < 100
    );
    const pendingTasks = tasks.filter(
      (t) => t.assignee === emp.name && (t.taskState === '未打开' || t.taskState === '处理中')
    );
    return {
      customerCount: empOwnedCustomers.length,
      projectCount: empActiveProjectsCount,
      unpaidContractCount: salesContracts.length,
      unpaidContractAmount: unpaidAmount,
      renewalCount: renewRows.length,
      pendingTaskCount: pendingTasks.length,
      channelCount: metrics?.channelCount ?? 0,
      wecomGroupCount: Math.max(0, Math.min(empOwnedCustomers.length, 4)),
    };
  }, [emp, empOwnedCustomers.length, empActiveProjectsCount, getVisibleHubRows, tasks, metrics?.channelCount]);

  useEffect(() => {
    if (lifeModal !== '离职归档' || !emp) {
      setHandoverPreview(null);
      setLoadingHandoverPreview(false);
      return;
    }
    const controller = new AbortController();
    setLoadingHandoverPreview(true);
    Promise.all([
      getOffboardHandoverPreview(emp.id, localHandoverFallback, controller.signal),
      listStaffOptions({ onlyActive: true }),
    ])
      .then(([previewRes, staffList]) => {
        if (controller.signal.aborted) return;
        setHandoverPreview(previewRes.data);
        setStaffOptions(staffList.filter((s) => s.id !== emp.id && s.name !== emp.name));
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setHandoverPreview(localHandoverFallback);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingHandoverPreview(false);
      });
    return () => controller.abort();
  }, [lifeModal, emp?.id, localHandoverFallback]);

  const empAttendance = useMemo(
    () =>
      emp
        ? attendanceList.find((a) => a.empId === emp.id || a.empName === emp.name)
        : undefined,
    [emp, attendanceList]
  );

  const probationReport = useMemo(
    () =>
      emp && metrics
        ? evaluateProbationReadiness(emp, empAttendance, metrics, portraitMolds)
        : null,
    [emp, empAttendance, metrics, portraitMolds]
  );

  const radarAxes = useMemo(() => {
    if (!emp) return [];
    const labels = TRACK_DIMENSION_LABELS[emp.track];
    const moldKey: PortraitTrackKey = emp.track === '商务职能' ? '销售序列' : emp.track;
    const bench = portraitMolds[moldKey].benchmarkScores;
    return labels.map((label, idx) => {
      const k = `d${idx + 1}` as keyof typeof emp.competencyScores;
      return {
        label,
        primary: emp.competencyScores[k],
        secondary: bench[k],
      };
    });
  }, [emp, portraitMolds]);

  const lifecycleStepIndex = useMemo(() => {
    if (!emp) return 0;
    if (emp.status === '已离职') return 4;
    const hasPromote = emp.milestones.some((m) => m.event === '晋升调级' || m.event === '年度表彰');
    if (hasPromote) return 3;
    if (emp.status === '在职') return 2;
    return 1;
  }, [emp]);

  const salaryGrowthMeta = useMemo(() => {
    if (!emp) return { points: [0, 0], totalDelta: 0, totalPct: 0 };
    const sorted = emp.annualRecords.filter((r) => r.hasSalaryChange !== false).sort((a, b) => a.year - b.year);
    if (sorted.length === 0) {
      return { points: [emp.baseMonthlySalary, emp.baseMonthlySalary], totalDelta: 0, totalPct: 0 };
    }
    const firstBefore = sorted[0].salaryMonthlyBefore;
    const lastAfter = sorted[sorted.length - 1].salaryMonthlyAfter;
    const points =
      sorted.length === 1
        ? [firstBefore, lastAfter]
        : [firstBefore, ...sorted.map((r) => r.salaryMonthlyAfter)];
    const totalDelta = lastAfter - firstBefore;
    const totalPct = firstBefore > 0 ? Number(((totalDelta / firstBefore) * 100).toFixed(1)) : 0;
    return { points, totalDelta, totalPct };
  }, [emp]);

  // 上一位员工未提交的证书内容不能带进下一份档案。
  useEffect(() => {
    setCertModalOpen(false);
    setCertRawText('');
    setCertParsedLabel(null);
    setCertName('');
    setCertNo('');
    setCertLevel('');
    setCertIssue('');
    setCertExpire('');
    setCertCat('原厂认证');
    setCertVendor(['华为']);
    setCertFilter('全部');
  }, [emp?.id]);

  if (!emp || !metrics) return null;

  const canSeeEmpSalary = canViewSalaryOf(emp);
  const canUnmaskAmount = hasPermission('field:unmaskAmount');
  const canOperateLifecycle =
    canViewAllSalaries || (!isRemoteApiMode() && user?.dataScope === 'DEPT_AND_SUB');
  const activeSalesPeers = employees.filter(
    (e) => e.status !== '已离职' && e.track === '销售序列' && e.id !== emp.id
  );
  const resolvedLeaveSuccessor =
    leaveSuccessor ||
    offboardSuccessors[0]?.name ||
    activeSalesPeers[0]?.name ||
    staffOptions[0]?.name ||
    '';

  const invalidCertDate = certCat !== '学历学位' && !!certIssue && !!certExpire && certExpire < certIssue;
  const handleSaveCert = async () => {
    if (savingCert || invalidCertDate || !certName.trim()) return;
    setSavingCert(true);
    const saved = await addEmployeeCertificate(emp.id, {
      name: certName.trim(),
      category: certCat,
      vendor: certCat === '原厂认证' ? certVendor[0] : undefined,
      level: certLevel.trim(),
      certNo: certNo.trim(),
      issueDate: certIssue,
      expireDate: certCat === '学历学位' ? undefined : certExpire || undefined,
    }).catch(() => {
      pushToast('证书归档失败，请重试', 'error');
      return false;
    }).finally(() => setSavingCert(false));
    if (!saved) return;
    setCertRawText('');
    setCertParsedLabel(null);
    setCertLevel('');
    setCertName('');
    setCertNo('');
    setCertIssue('');
    setCertExpire('');
    setCertModalOpen(false);
  };

  const effectivePreview = handoverPreview || localHandoverFallback;
  const totalSevenDimAssets =
    effectivePreview.customerCount +
    effectivePreview.projectCount +
    effectivePreview.unpaidContractCount +
    effectivePreview.renewalCount +
    effectivePreview.pendingTaskCount +
    effectivePreview.channelCount +
    effectivePreview.wecomGroupCount;
  const needsHandover =
    emp.requiresHandover ?? (totalSevenDimAssets > 0 || empOwnedCustomers.length > 0 || empActiveProjectsCount > 0);

  const resolveSuccessorId = (nameOrId: string): string => {
    if (!nameOrId) return '';
    const byStaff = staffOptions.find((s) => s.id === nameOrId || s.name === nameOrId);
    if (byStaff) return byStaff.id;
    const byEmp = employees.find((e) => e.id === nameOrId || e.name === nameOrId);
    return byEmp?.id || nameOrId;
  };

  const canConfirmLifecycle = Boolean(lifeDetail.trim()) &&
      (lifeModal !== '试用转正' || !!probationEffectiveDate) &&
    (lifeModal !== '晋升调级' || Boolean(lifeNextTitle.trim())) && !submittingLifecycle;

  const handleConfirmLifecycle = async () => {
    if (!lifeModal || !canConfirmLifecycle) return;
    if (lifeModal === '离职归档' && !offboardConfirmed) {
      pushToast('请先勾选二次确认后再办理离职归档', 'warning');
      return;
    }
    setSubmittingLifecycle(true);
    try {
      if (lifeModal === '离职归档') {
        const targetOwner =
          syncHandoverOnLeave && needsHandover ? resolvedLeaveSuccessor : '';
        if (needsHandover && syncHandoverOnLeave && !targetOwner) {
          pushToast('请指定在职接棒人', 'warning');
          return;
        }
        const successorId = resolveSuccessorId(targetOwner);
        const atomicRes = await submitAtomicOffboard(emp.id, {
          successorId,
          taskSuccessorId: taskSuccessorId ? resolveSuccessorId(taskSuccessorId) : undefined,
          syncScopes: syncHandoverOnLeave ? syncScopes : [],
          reason: lifeDetail.trim(),
        });
        if (!isRemoteApiMode()) {
          if (targetOwner && empOwnedCustomers.length > 0 && syncScopes.includes('customers')) {
            handoverCustomers({
              customerIds: empOwnedCustomers.map((c) => c.id),
              fromOwner: emp.name,
              toOwner: targetOwner,
              reasonType: '员工离职交接',
              syncActiveProjects: syncScopes.includes('projects'),
              remark: `员工离职留底一键接棒移交：${lifeDetail.trim()}`,
            });
          }
          const saved = await offboardEmployeeWithHandover({
            empId: emp.id,
            detail: lifeDetail.trim(),
            successorName: targetOwner || undefined,
            customerIds: targetOwner ? empOwnedCustomers.map((c) => c.id) : [],
            syncActiveProjects: syncHandoverOnLeave && syncScopes.includes('projects'),
          });
          if (!saved) return;
        } else {
          refreshHrView('employeeArchive', true);
          pushToast(atomicRes.data.summary || `已完成 ${emp.name} 离职清算与资产移交`, 'success');
        }
        const transferredLabels = syncHandoverOnLeave
          ? OFFBOARD_SYNC_SCOPES.filter((s) => syncScopes.includes(s.key)).map((s) => s.label)
          : [];
        setOffboardReceipt({
          empName: emp.name,
          successorName: targetOwner || '无需移交',
          summary: atomicRes.data.summary || `已完成 ${emp.name} 离职清算与档案封存`,
          scopeLabels: transferredLabels,
          transferredAt: atomicRes.data.transferredAt || getTodayStr(),
        });
        setOffboardConfirmed(false);
        return;
      } else if (lifeModal === '试用转正') {
        const convRes = await submitProbationConvert(emp.id, {
          comment: lifeDetail.trim(),
          effectiveDate: probationEffectiveDate || getTodayStr(),
          readinessScore: probationReport?.readyPct,
        });
        if (!isRemoteApiMode()) {
          if (!await applyLifecycleEvent(emp.id, '试用转正', lifeDetail.trim(), '')) return;
        } else {
          pushToast(
            convRes.data.workflowInstanceId
              ? `已发起 ${emp.name} 试用期转正申请`
              : `${emp.name} 已办理试用期转正（生效日 ${convRes.data.regularDate}）`,
            'success'
          );
        }
      } else {
        if (!await applyLifecycleEvent(emp.id, lifeModal, lifeDetail.trim(), lifeNextTitle.trim())) return;
      }
      setLifeDetail('');
      setLifeNextTitle('');
      setTaskSuccessorId('');
      setLifeModal(null);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '操作提交失败，请稍后重试', 'warning');
    } finally {
      setSubmittingLifecycle(false);
    }
  };

  const totalHonors = emp.annualRecords.reduce((s, r) => s + r.honors.length, 0);
  const vendorCertCount = emp.certificates.filter((c) => c.category === '原厂认证').length;
  const expiringCount = emp.certificates.filter((c) => isExpiringSoon(c.expireDate)).length;
  const filteredCerts =
    certFilter === '全部'
      ? emp.certificates
      : emp.certificates.filter((c) => c.category === certFilter);

  const curIndex = employees.findIndex((e) => e.id === emp.id);
  const hasPrev = curIndex > 0;
  const hasNext = curIndex >= 0 && curIndex < employees.length - 1;
  const tenureText = calcTenureYears(emp.joinDate, emp.leaveDate);

  const openProbationModal = () => {
    setProbationEffectiveDate(getTodayStr());
    setOffboardReceipt(null);
    setLifeDetail(probationReport?.draftOpinion || LIFECYCLE_PRESETS['试用转正'][0]);
    setLifeModal('试用转正');
  };
  const openPromoteModal = () => {
    setOffboardReceipt(null);
    const promo = generatePromotionDraft(emp, metrics);
    setLifeNextTitle(promo.nextTitle);
    setLifeDetail(promo.draftDetail);
    setLifeModal('晋升调级');
  };
  const openOffboardModal = () => {
    setOffboardReceipt(null);
    setOffboardConfirmed(false);
    const bestNext = offboardSuccessors[0];
    setLeaveSuccessor(bestNext?.name || activeSalesPeers[0]?.name || '');
    setTaskSuccessorId('');
    setSyncScopes(OFFBOARD_SYNC_SCOPES.map((s) => s.key));
    setSyncHandoverOnLeave(true);
    setLifeDetail(
      bestNext && empOwnedCustomers.length > 0
        ? `离职归档留底，名下 ${empOwnedCustomers.length} 家客户及在途商机移交至 ${bestNext.name}`
        : LIFECYCLE_PRESETS['离职归档'][0]
    );
    setLifeModal('离职归档');
  };

  const hasLifecycleButtons =
    canOperateLifecycle &&
    (emp.status === '试用期' || emp.status === '在职' || emp.status !== '已离职');

  return (
    <>
      <Drawer
        open={Boolean(emp)}
        onClose={closeEmployee360}
        title={`${emp.name} · ${emp.title}`}
        subtitle={`${emp.empCode} · ${emp.dept} · 司龄 ${tenureText} 年（入职 ${emp.joinDate}${
          emp.leaveDate ? ` · 离职 ${emp.leaveDate}` : ''
        }）`}
        tone={emp.status === '已离职' ? 'amber' : emp.currentPerfGrade === 'S' ? 'emerald' : 'brand'}
        allowFullscreen={!isMobile}
        bodyClassName={HR_DRAWER_BODY_CLS}
        badge={
          <div className="flex flex-wrap items-center gap-1">
            {!isMobile && <TrackLevelChip track={emp.track} level={emp.level} compact />}
            <StatusBadge value={emp.status} />
            <StatusBadge value={emp.hasPerformance === false ? '待核定' : emp.currentPerfGrade} />
          </div>
        }
        widthClass="max-w-4xl"
        headerExtra={
          <div className="flex items-center gap-1.5">
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 sm:mr-1">
              <button
                type="button"
                disabled={!hasPrev}
                onClick={() => hasPrev && openEmployee360(employees[curIndex - 1].id)}
                title="上一位员工"
                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition hover:bg-white hover:text-[#2356D8] disabled:opacity-35 sm:h-6 sm:w-6"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-1 font-mono text-[10.5px] font-semibold text-slate-500 tabular-nums">
                {curIndex + 1}/{employees.length}
              </span>
              <button
                type="button"
                disabled={!hasNext}
                onClick={() => hasNext && openEmployee360(employees[curIndex + 1].id)}
                title="下一位员工"
                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition hover:bg-white hover:text-[#2356D8] disabled:opacity-35 sm:h-6 sm:w-6"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
            {!isMobile && canOperateLifecycle && emp.status === '试用期' && (
              <ActionPill onClick={openProbationModal}>
                <UserCheck className="h-3.5 w-3.5" />
                办理转正
              </ActionPill>
            )}
            {!isMobile && canOperateLifecycle && emp.status === '在职' && (
              <ActionPill variant="neutral" onClick={openPromoteModal}>
                <TrendingUp className="h-3.5 w-3.5" />
                晋升调岗
              </ActionPill>
            )}
            {!isMobile && canOperateLifecycle && emp.status !== '已离职' && (
              <ActionPill variant="danger" onClick={openOffboardModal}>
                <UserMinus className="h-3.5 w-3.5" />
                离职留底
              </ActionPill>
            )}
          </div>
        }
        footer={
          isMobile && hasLifecycleButtons ? (
            <div className="flex w-full items-center justify-end gap-2">
              {emp.status === '试用期' && (
                <ActionPill className={`!h-9 !px-3 ${HR_PILL_INLINE_CLS}`} onClick={openProbationModal}>
                  <UserCheck className="h-3.5 w-3.5" />
                  办理转正
                </ActionPill>
              )}
              {emp.status === '在职' && (
                <ActionPill variant="neutral" className={`!h-9 !px-3 ${HR_PILL_INLINE_CLS}`} onClick={openPromoteModal}>
                  <TrendingUp className="h-3.5 w-3.5" />
                  晋升调岗
                </ActionPill>
              )}
              {emp.status !== '已离职' && (
                <button
                  type="button"
                  onClick={openOffboardModal}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-[#DC2626] transition hover:bg-rose-50 active:scale-[0.98]"
                >
                  <UserMinus className="h-3.5 w-3.5 shrink-0" />
                  <span>离职留底</span>
                </button>
              )}
            </div>
          ) : undefined
        }
      >
        <div className="space-y-3.5 sm:space-y-4">
          {/* 全周期成长进度轨（手机端紧凑 5 阶标签与年月，零溢出） */}
          <DrawerStepRail
            className="!px-2.5 !py-3 sm:!px-4 sm:!py-4"
            steps={
              isMobile
                ? [
                    { key: 'join', label: '入职', subLabel: emp.joinDate.slice(2, 7) },
                    { key: 'probation', label: '试用', subLabel: emp.regularDate ? emp.regularDate.slice(2, 7) : '进行中' },
                    { key: 'active', label: '在岗', subLabel: `${emp.workYears}年` },
                    { key: 'growth', label: '表彰', subLabel: `${totalHonors}项` },
                    { key: 'leave', label: '留底', subLabel: emp.leaveDate ? emp.leaveDate.slice(2, 7) : '在职' },
                  ]
                : [
                    { key: 'join', label: '入职建档', subLabel: emp.joinDate },
                    { key: 'probation', label: '试用考察', subLabel: emp.regularDate || '进行中' },
                    { key: 'active', label: '在岗履职', subLabel: `${emp.workYears}年经验` },
                    { key: 'growth', label: '晋升表彰', subLabel: `${totalHonors}项荣誉` },
                    { key: 'leave', label: '离职留底', subLabel: emp.leaveDate || '在职留存' },
                  ]
            }
            currentIndex={lifecycleStepIndex}
            completedAll={emp.status === '已离职'}
          />

          {/* 顶部四联可视化概览带（手机 2×2 紧凑矩阵） */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:px-4 sm:py-3">
              <div className="min-w-0">
                <div className="truncate text-[11px] font-medium text-slate-400">综合能力与贡献</div>
                <div className="mt-1 text-[15px] font-bold text-slate-900 tabular-nums sm:text-base">
                  {metrics.competencyComposite} 分
                </div>
                <div className="mt-0.5 truncate text-[10.5px] font-semibold text-[#0F8A5F] tabular-nums sm:text-[11px]">
                  贡献 +{metrics.contributionPoints}
                </div>
              </div>
              <div className="shrink-0">
                <RingGauge
                  value={metrics.competencyComposite}
                  size={isMobile ? 40 : 48}
                  strokeWidth={isMobile ? 4 : 4.5}
                  color={metrics.competencyComposite >= 88 ? '#0F8A5F' : '#2356D8'}
                  label={`${metrics.competencyComposite}`}
                />
              </div>
            </div>

            <div className="flex min-w-0 items-center justify-between gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:px-4 sm:py-3">
              <div className="min-w-0">
                <div className="truncate text-[11px] font-medium text-slate-400">月基本薪与成长</div>
                {canSeeEmpSalary ? (
                  <>
                    <div className="mt-1 truncate">
                      <AmountCell value={emp.baseMonthlySalary} className="text-[14px] sm:text-[15px]" />
                    </div>
                    <div className="mt-0.5 truncate text-[10.5px] font-medium text-[#0F8A5F] tabular-nums sm:text-[11px]">
                      {salaryGrowthMeta.totalDelta > 0
                        ? `累计 +${salaryGrowthMeta.totalPct}%`
                        : `建档 ${emp.annualRecords.length} 年度`}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="mt-1 inline-flex items-center gap-1 font-mono text-xs font-semibold text-slate-400 sm:text-sm">
                      <Lock className="h-3.5 w-3.5 text-slate-400" />
                      <span>¥***,***</span>
                    </div>
                    <div className="mt-0.5 truncate text-[10.5px] text-slate-400">
                      仅本人及 HR 可见
                    </div>
                  </>
                )}
              </div>
              {canSeeEmpSalary ? (
                <div className="hidden shrink-0 sm:block">
                  <Sparkline data={salaryGrowthMeta.points} color="#0F8A5F" width={64} height={28} />
                </div>
              ) : (
                <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F3F6FA] text-slate-400 sm:flex">
                  <Lock className="h-4 w-4" />
                </span>
              )}
            </div>

            <div className="min-w-0 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:px-4 sm:py-3">
              <div className="truncate text-[11px] font-medium text-slate-400">学历与资质档案</div>
              <div className="mt-1 text-[15px] font-bold text-[#2356D8] tabular-nums sm:text-base">
                {emp.certificates.length} 项在档
              </div>
              <div className="mt-0.5 truncate text-[10.5px] text-slate-500 sm:text-[11px]">
                {emp.education} · 原厂 {vendorCertCount} 项
              </div>
            </div>

            <div className="min-w-0 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:px-4 sm:py-3">
              <div className="truncate text-[11px] font-medium text-slate-400">本年绩效与培养</div>
              <div className="mt-1 flex items-center gap-1.5">
                <span className="text-[15px] font-bold text-slate-900 tabular-nums sm:text-base">
                  {emp.hasPerformance === false ? '—' : emp.currentPerfScore.toFixed(1)}
                </span>
                <StatusBadge value={emp.hasPerformance === false ? '待核定' : emp.currentPerfGrade} />
              </div>
              <div className="mt-0.5 truncate text-[10.5px] text-slate-500 sm:text-[11px]">
                {emp.developmentAction}
              </div>
            </div>
          </div>

          <HrHScrollFade>
            <SegmentedTabs
              layoutId="emp-360-tabs"
              value={tab}
              onChange={(v) => setTab(v as typeof tab)}
              className={`w-full pr-4 [&>button]:!px-2 [&>button]:!text-[11.5px] sm:pr-0 sm:[&>button]:!px-2.5 sm:[&>button]:!text-xs ${HR_HSCROLL_TABS_CLS}`}
              options={[
                { value: 'profile', label: isMobile ? '档案' : '详细档案与入离轨迹', count: emp.milestones.length },
                { value: 'certs', label: isMobile ? '证书' : '学历与专业证书', count: emp.certificates.length },
                {
                  value: 'growth',
                  label: isMobile
                    ? '成长'
                    : canSeeEmpSalary
                    ? '历年绩效·涨薪·荣誉'
                    : '历年绩效与荣誉',
                  count: emp.annualRecords.length,
                },
                { value: 'competency', label: isMobile ? '能力' : '能力评估与贡献画像', count: emp.contributions.length },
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
              {tab === 'profile' && (
                <div className="space-y-4">
                  <DrawerSection
                    title="个人基础与简历档案"
                    icon={<Briefcase className="h-3.5 w-3.5" />}
                  >
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-3">
                      {[
                        {
                          label: '员工工号',
                          value: (
                            <span className="font-mono font-semibold text-slate-800 tabular-nums">
                              {emp.empCode}
                            </span>
                          ),
                        },
                        {
                          label: '部门与职位',
                          value: (
                            <div className="leading-snug">
                              <div className="font-semibold text-slate-900">{emp.title}</div>
                              <div className="mt-0.5 text-[11px] font-normal text-slate-500">
                                {emp.dept.replace(/（.*?）/g, '')}
                              </div>
                            </div>
                          ),
                        },
                        {
                          label: '岗位序列与职级',
                          value: <TrackLevelChip track={emp.track} level={emp.level} compact />,
                        },
                        {
                          label: '毕业院校与专业',
                          value: `${emp.school} · ${emp.major}（${emp.education}）`,
                        },
                        { label: '上家任职单位', value: emp.previousCompany },
                        {
                          label: '联系电话',
                          value: (
                            <a
                              href={`tel:${emp.phone}`}
                              className="font-mono font-semibold text-[#2356D8] tabular-nums hover:underline"
                            >
                              {emp.phone}
                            </a>
                          ),
                        },
                      ].map((it) => (
                        <div key={it.label} className="min-w-0 border-b border-[#F1F5F9] pb-2">
                          <dt className="text-[11px] font-medium text-slate-400">{it.label}</dt>
                          <dd className="mt-1 text-xs font-semibold text-slate-900">{it.value}</dd>
                        </div>
                      ))}
                    </dl>
                    <div className="mt-3 text-xs leading-relaxed text-slate-600">
                      <span className="font-semibold text-slate-800">核心履历：</span>
                      {emp.resumeSummary}
                    </div>
                    <HrOriginalFiles key={emp.id} originals={originals} editable={canUpload} />
                    {emp.leaveReason && (
                      <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-rose-200/80 bg-rose-50/70 px-4 py-2.5 text-xs text-[#BE123C]">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>
                          离职留底说明（{emp.leaveDate}）：{emp.leaveReason}
                        </span>
                      </div>
                    )}
                  </DrawerSection>

                  <DrawerSection
                    title="入离职记录"
                    icon={<ShieldCheck className="h-3.5 w-3.5" />}
                    tone="emerald"
                  >
                    <div className="relative space-y-3 pl-5 before:absolute before:bottom-2 before:left-[7px] before:top-2 before:w-[1.5px] before:bg-[#DCE3EE]">
                      {emp.milestones.map((m, idx) => (
                        <div key={m.id} className="relative flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                          <span
                            className={`absolute -left-5 top-1 h-3.5 w-3.5 rounded-full border-2 border-white shadow-sm ${
                              idx === emp.milestones.length - 1 ? 'bg-[#2356D8]' : 'bg-[#0F8A5F]'
                            }`}
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge value={m.event} />
                            <span className="text-xs text-slate-700">{m.detail}</span>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                            {m.date}
                          </span>
                        </div>
                      ))}
                    </div>
                  </DrawerSection>
                </div>
              )}

              {tab === 'certs' && (
                <DrawerSection
                  title="学历与专业证书"
                  icon={<FileBadge2 className="h-3.5 w-3.5" />}
                  badge={
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8] tabular-nums">
                        {emp.certificates.length} 项
                      </span>
                      {expiringCount > 0 && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80 tabular-nums">
                          {expiringCount} 项临近续期
                        </span>
                      )}
                    </div>
                  }
                  extra={
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#EEF2F7] p-0.5">
                        {(['全部', '原厂认证', '行业资质', '学历学位'] as const).map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            aria-pressed={certFilter === cat}
                            aria-label={cat}
                            onClick={() => setCertFilter(cat)}
                            className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] transition ${
                              certFilter === cat
                                ? 'bg-white font-semibold text-[#1D46B8] shadow-sm'
                                : 'font-medium text-slate-500 hover:text-slate-800'
                            }`}
                          >
                            {isMobile && cat !== '全部' ? cat.slice(0, 2) : cat}
                          </button>
                        ))}
                      </div>
                      {canUpload && (
                        <ActionPill
                          className={`!h-8 !px-2.5 ${HR_PILL_INLINE_CLS}`}
                          onClick={() => setCertModalOpen(true)}
                        >
                          <Plus className="h-3.5 w-3.5 shrink-0" />
                          {isMobile ? '新增' : '新增证书'}
                        </ActionPill>
                      )}
                    </div>
                  }
                >
                  {filteredCerts.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">该类别暂无在档证书</div>
                  ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {filteredCerts.map((c) => {
                      const soon = isExpiringSoon(c.expireDate);
                      const hasVendor = Boolean(c.vendor && isKnownVendor(c.vendor));
                      return (
                        <div
                          key={c.id}
                          className={`group flex items-start gap-3.5 rounded-xl border bg-white p-3.5 transition-all hover:shadow-[0_4px_14px_rgba(15,23,42,0.06)] ${
                            soon
                              ? 'border-amber-200/90 hover:border-amber-300'
                              : 'border-[#E2E8F0] hover:border-[#9BB8FD]'
                          }`}
                        >
                          {hasVendor ? (
                            <VendorLogo brand={c.vendor!} size="md" variant="tile" />
                          ) : (
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ring-1 ring-inset ${
                                c.category === '学历学位'
                                  ? 'bg-indigo-50 text-[#3730A3] ring-indigo-200/80'
                                  : 'bg-cyan-50 text-[#0E7490] ring-cyan-200/80'
                              }`}
                            >
                              {c.category === '学历学位' ? (
                                <GraduationCap className="h-4.5 w-4.5" />
                              ) : (
                                <Award className="h-4.5 w-4.5" />
                              )}
                            </span>
                          )}

                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="text-xs font-bold leading-snug text-slate-900">
                                {c.name}
                              </div>
                              <span className="shrink-0 whitespace-nowrap rounded-md bg-[#F3F6FA] px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-600">
                                {c.level}
                              </span>
                            </div>

                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                              <CodeChip
                                value={c.certNo}
                                onCopied={(v) => pushToast(`已复制证书编号 ${v}`, 'info')}
                              />
                              {soon && canUpload ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80 tabular-nums">
                                    <AlertCircle className="h-3 w-3" />
                                    临近续期 · {c.expireDate}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextYr = `${
                                        Number(c.expireDate?.slice(0, 4) || 2027) + 2
                                      }${c.expireDate?.slice(4) || '-12-31'}`;
                                      renewEmployeeCertificate(emp.id, c.id, nextYr);
                                    }}
                                    className="inline-flex items-center gap-0.5 rounded-md bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FE]"
                                  >
                                    <RefreshCw className="h-2.5 w-2.5" />
                                    续期
                                  </button>
                                </div>
                              ) : (
                                <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium text-slate-400 tabular-nums">
                                  <CheckCircle2 className="h-3 w-3 text-[#0F8A5F]" />
                                  {c.expireDate ? `有效至 ${c.expireDate}` : '长期有效'}
                                </span>
                              )}
                            </div>
                            <HrOriginalFiles originals={originals} editable={canUpload} certificateId={c.id} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  )}
                </DrawerSection>
              )}

              {tab === 'growth' && (
                <DrawerSection
                  title={canSeeEmpSalary ? '历年绩效、调薪与荣誉' : '历年绩效与荣誉'}
                  icon={<Award className="h-3.5 w-3.5" />}
                  tone="amber"
                  extra={
                    canSeeEmpSalary ? (
                      salaryGrowthMeta.totalDelta > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F8A5F] tabular-nums ring-1 ring-inset ring-emerald-200/80">
                          <TrendingUp className="h-3 w-3" />
                          在司月薪累计 +¥{salaryGrowthMeta.totalDelta.toLocaleString()} (+
                          {salaryGrowthMeta.totalPct}%)
                        </span>
                      )
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#F3F6FA] px-2.5 py-0.5 text-[11px] font-medium text-slate-500 ring-1 ring-inset ring-[#E2E8F0]">
                        <Lock className="h-3 w-3" />
                        薪资已隐藏
                      </span>
                    )
                  }
                >
                  {canViewAllSalaries && emp.annualRecords.some((r) => r.hasSalaryChange !== false && r.hasPerformance !== false) && <EmployeeGrowthDualChart records={emp.annualRecords.filter((r) => r.hasSalaryChange !== false && r.hasPerformance !== false)} />}
                  <div className="space-y-3">
                    {[...emp.annualRecords]
                      .sort((a, b) => b.year - a.year)
                      .map((r, idx) => (
                        <div
                          key={r.year}
                          className={`rounded-xl border p-4 transition ${
                            idx === 0
                              ? 'border-[#C7D8FE] bg-[#F8FAFF]'
                              : 'border-[#E2E8F0] bg-white'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span
                                className={`inline-flex h-7 items-center rounded-lg px-2.5 font-mono text-xs font-bold tabular-nums ${
                                  idx === 0
                                    ? 'bg-[#2356D8] text-white'
                                    : 'bg-[#F1F5F9] text-slate-700'
                                }`}
                              >
                                {r.year} 年
                              </span>
                              {r.hasPerformance !== false && <StatusBadge value={r.perfGrade} />}
                              <span className="text-xs font-bold text-slate-900 tabular-nums">
                                {r.hasPerformance === false ? '未核定绩效' : `考核 ${r.perfScore.toFixed(1)} 分`}
                              </span>
                            </div>

                            {canViewAllSalaries ? r.hasSalaryChange === false ? null : (
                              <div className="flex flex-wrap items-center gap-2">
                                <AmountCell value={r.salaryMonthlyBefore} tone="muted" className="text-xs" />
                                <ArrowRight className="h-3.5 w-3.5 text-slate-300" />
                                <AmountCell value={r.salaryMonthlyAfter} className="text-xs" />
                                {r.raisePercent > 0 && (
                                  <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-[#0F8A5F] tabular-nums ring-1 ring-inset ring-emerald-200/80">
                                    +{r.raisePercent}%
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                                <Lock className="h-3 w-3" />
                                薪资保密
                              </span>
                            )}
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5 text-xs">
                            <span className="text-slate-600">{r.summary}</span>
                            {r.honors.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {r.honors.map((h) => (
                                  <span
                                    key={h}
                                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80"
                                  >
                                    <Award className="h-3 w-3 shrink-0" />
                                    {h}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                </DrawerSection>
              )}

              {tab === 'competency' && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <DrawerSection
                    title="五维能力与标杆画像对比"
                    icon={<Sparkles className="h-3.5 w-3.5" />}
                    extra={
                      <button
                        type="button"
                        onClick={() => {
                          closeEmployee360();
                          navigate('/application/hr/competency');
                        }}
                        className="text-[11.5px] font-semibold text-[#2356D8] hover:underline"
                      >
                        测评打分 →
                      </button>
                    }
                    className="lg:col-span-5"
                  >
                    <DualPortraitRadar
                      axes={radarAxes}
                      primaryLabel={emp.name}
                      secondaryLabel="岗位标杆"
                      height={216}
                    />
                    <div className="mt-3 space-y-2.5 border-t border-[#EDF2F7] pt-3">
                      {radarAxes.map((ax) => {
                        const delta = ax.primary - ax.secondary;
                        return (
                          <div key={ax.label} className="space-y-1">
                            <div className="flex items-center justify-between text-[11.5px]">
                              <span className="font-medium text-slate-700">{ax.label}</span>
                              <div className="flex items-center gap-1.5 tabular-nums">
                                <span className="font-bold text-slate-900">{ax.primary}</span>
                                <span
                                  className={`text-[10.5px] font-semibold ${
                                    delta >= 0 ? 'text-[#0F8A5F]' : 'text-[#B45309]'
                                  }`}
                                >
                                  ({delta >= 0 ? '+' : ''}
                                  {delta})
                                </span>
                              </div>
                            </div>
                            <BulletBar
                              value={ax.primary}
                              target={ax.secondary}
                              color={delta >= 0 ? '#0F8A5F' : '#2356D8'}
                              height={6}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </DrawerSection>

                  <div className="space-y-4 lg:col-span-7">
                    <DrawerSection
                      title="OA 业务实绩（8 维汇总）"
                      icon={<TrendingUp className="h-3.5 w-3.5" />}
                      tone="cyan"
                      noPadding
                    >
                      <div className="-ml-px -mt-px grid grid-cols-2 sm:grid-cols-4">
                        {[
                          { label: '关联客户', value: `${metrics.clientCount}`, unit: '家', cls: 'text-slate-900' },
                          { label: '负责渠道', value: `${metrics.channelCount}`, unit: '家', cls: 'text-slate-900' },
                          { label: '商机项目', value: `${metrics.projectCount}`, unit: '个', cls: 'text-[#2356D8]' },
                          {
                            label: '签约产值',
                            value: canUnmaskAmount ? `¥${metrics.signedWan.toFixed(1)}` : '—',
                            unit: canUnmaskAmount ? '万' : undefined,
                            cls: canUnmaskAmount ? 'text-[#0F8A5F]' : 'text-slate-400',
                          },
                          { label: '售前支撑', value: `${metrics.presalesProjects}`, unit: '项', cls: 'text-[#4338CA]' },
                          { label: '项目交付', value: `${metrics.deliveryCount}`, unit: '项', cls: 'text-[#0E7490]' },
                          { label: '服务工单', value: `${metrics.ticketCount}`, unit: '单', cls: 'text-[#0F8A5F]' },
                          { label: '现场外勤', value: `${metrics.onsiteDays}`, unit: '天', cls: 'text-[#B45309]' },
                        ].map((cell) => (
                          <div
                            key={cell.label}
                            className="min-w-0 border-l border-t border-[#EDF2F7] px-3.5 py-3"
                          >
                            <div className="truncate text-[11px] font-medium text-slate-400">
                              {cell.label}
                            </div>
                            <div className="mt-1 flex items-baseline gap-1 tabular-nums">
                              <span className={`text-[15.5px] font-bold leading-none ${cell.cls}`}>
                                {cell.value}
                              </span>
                              {cell.unit && (
                                <span className="text-[11px] font-medium text-slate-400">
                                  {cell.unit}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </DrawerSection>

                    {emp.status !== '已离职' && (
                      <DrawerSection
                        title="个人培养与导师带教方案（IDP）"
                        icon={<Compass className="h-3.5 w-3.5" />}
                        tone="brand"
                        extra={
                          <ActionPill className={HR_PILL_INLINE_CLS} onClick={() => setIdpOpen(true)}>
                            <Sparkles className="h-3 w-3 shrink-0" />
                            {emp.idpPlan ? '调整培养方案' : '生成培养方案'}
                          </ActionPill>
                        }
                      >
                        {emp.idpPlan ? (
                          <div className="space-y-2.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EDF2F7] bg-[#FAFBFD] px-3 py-2">
                              <div className="flex items-center gap-2">
                                <span className="text-slate-500">带教导师：</span>
                                <AvatarChip name={emp.idpPlan.mentorName} size="sm" showName />
                              </div>
                              <div className="flex items-center gap-1.5">
                                {emp.idpPlan.targetVendor &&
                                  isKnownVendor(emp.idpPlan.targetVendor) && (
                                    <VendorLogo
                                      brand={emp.idpPlan.targetVendor}
                                      size="xs"
                                      variant="pill"
                                    />
                                  )}
                                <span className="font-medium text-slate-700">
                                  目标：{emp.idpPlan.targetCert}
                                </span>
                              </div>
                            </div>
                            <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3">
                              <div className="border-t-2 border-[#2356D8] pt-2">
                                <span className="inline-flex rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10px] font-bold text-[#1D46B8]">
                                  30 天行动
                                </span>
                                <div className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                                  {emp.idpPlan.milestones.day30}
                                </div>
                              </div>
                              <div className="border-t-2 border-[#0E7490] pt-2">
                                <span className="inline-flex rounded-full bg-cyan-50 px-2 py-0.5 font-mono text-[10px] font-bold text-[#0E7490]">
                                  60 天攻坚
                                </span>
                                <div className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                                  {emp.idpPlan.milestones.day60}
                                </div>
                              </div>
                              <div className="border-t-2 border-[#0F8A5F] pt-2">
                                <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-bold text-[#0F8A5F]">
                                  90 天沉淀
                                </span>
                                <div className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                                  {emp.idpPlan.milestones.day90}
                                </div>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="py-1 text-xs text-slate-400">
                            尚未制定 30-60-90 天培养路线，点击右上角即可生成
                          </div>
                        )}
                      </DrawerSection>
                    )}

                    <DrawerSection title="年度突出能力与价值贡献记录" tone="emerald">
                      {emp.contributions.length === 0 ? (
                        <div className="py-6 text-center text-xs text-slate-400">
                          暂无专项贡献记录
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {emp.contributions.map((ct) => (
                            <div
                              key={ct.id}
                              className="rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] p-3"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-2">
                                  <span className="shrink-0 whitespace-nowrap rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
                                    {ct.dimension}
                                  </span>
                                  <span className="truncate text-xs font-semibold text-slate-900">
                                    {ct.title}
                                  </span>
                                </div>
                                <span className="shrink-0 whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-[#0F8A5F] tabular-nums ring-1 ring-inset ring-emerald-200/80">
                                  +{ct.points} 贡献值
                                </span>
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[11.5px] text-slate-500">
                                <span className="min-w-0">成效：{ct.metricText}</span>
                                <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap tabular-nums">
                                  <AvatarChip name={ct.verifiedBy} size="sm" />
                                  {ct.verifiedBy} · {ct.date}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </DrawerSection>
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </Drawer>

      {/* 新增证书弹窗（成套商务表达组件） */}
      <Modal
        open={certModalOpen}
        onClose={() => !savingCert && setCertModalOpen(false)}
        title={`为 ${emp.name} 归档专业证书`}
        icon={<FileBadge2 className="h-4 w-4" />}
        tone="brand"
        maxWidthClass="max-w-xl"
        footerLeft="归档后即时展示于员工 360° 数字证书卡包"
        footer={
          <>
            <button
              type="button"
              disabled={savingCert}
              onClick={() => setCertModalOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={savingCert || invalidCertDate || !certName.trim()}
              onClick={handleSaveCert}
              className="oa-btn-brand text-xs"
            >
              {savingCert ? '归档中…' : '归档入库'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="overflow-hidden rounded-xl border border-[#D8E2F3] bg-white text-xs shadow-[0_1px_2px_rgba(35,86,216,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6EEF9] bg-gradient-to-r from-[#F4F7FF] via-[#F8FAFF] to-white px-3.5 py-2">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-800">
                <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/80">
                  <Sparkles className="h-3 w-3" />
                </span>
                证书文本快速提取
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {CERT_QUICK_SAMPLES.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => {
                      setCertRawText(s.text);
                      const parsed = parseCertificateText(s.text);
                      setCertName(parsed.name);
                      setCertCat(parsed.category);
                      if (parsed.vendor !== '无（通用/学历）') setCertVendor([parsed.vendor]);
                      setCertLevel(parsed.level);
                      setCertNo(parsed.certNo);
                      setCertExpire(parsed.expireDate);
                      setCertParsedLabel(`${parsed.name} · ${parsed.level}`);
                    }}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition active:scale-[0.97] ${
                      certRawText === s.text
                        ? 'bg-[#2356D8] text-white'
                        : 'border border-[#D8E0EB] bg-white text-slate-600 hover:border-[#2356D8] hover:text-[#2356D8]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
                {certRawText && (
                  <button
                    type="button"
                    onClick={() => {
                      setCertRawText('');
                      setCertParsedLabel(null);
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
                <input
                  aria-label="证书文字"
                  value={certRawText}
                  onChange={(e) => setCertRawText(e.target.value)}
                  placeholder="粘贴证书名称、编号与有效期文字..."
                  className="oa-input flex-1 text-xs"
                />
                <button
                  type="button"
                  disabled={!certRawText.trim()}
                  onClick={() => {
                    const parsed = parseCertificateText(certRawText);
                    setCertName(parsed.name);
                    setCertCat(parsed.category);
                    if (parsed.vendor !== '无（通用/学历）') setCertVendor([parsed.vendor]);
                    setCertLevel(parsed.level);
                    setCertNo(parsed.certNo);
                    setCertExpire(parsed.expireDate);
                    setCertParsedLabel(`${parsed.name} · ${parsed.level}`);
                  }}
                  className="oa-btn-brand h-9 shrink-0 justify-center px-3 text-xs disabled:opacity-45 sm:h-8"
                >
                  <FileText className="h-3.5 w-3.5 shrink-0" />
                  提取填入
                </button>
              </div>
              <AnimatePresence>
                {certParsedLabel && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    className="mt-2 flex items-center gap-1.5 rounded-lg bg-emerald-50/70 px-2.5 py-1.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/75"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">已识别填入：{certParsedLabel}</span>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          <FormField label="证书类别" required>
            <ChoiceCardGroup
              cols={3}
              value={certCat}
              onChange={(v) => setCertCat(v)}
              options={[
                { value: '原厂认证', label: '原厂认证', hint: '华为/深信服等', icon: <ShieldCheck className="h-3.5 w-3.5" />, accent: 'brand' },
                { value: '行业资质', label: '行业资质', hint: 'PMP/CISP/软考', icon: <Award className="h-3.5 w-3.5" />, accent: 'cyan' },
                { value: '学历学位', label: '学历学位', hint: '本科/硕士学位', icon: <GraduationCap className="h-3.5 w-3.5" />, accent: 'indigo' },
              ]}
            />
          </FormField>

          {certCat === '原厂认证' && (
            <FormField label="认证原厂">
              <VendorPickerGrid
                vendors={VENDOR_CHOICES}
                selected={certVendor}
                onChange={setCertVendor}
                multiple={false}
              />
            </FormField>
          )}

          <FormField label="证书全称" required>
            <input aria-label="证书全称"
              value={certName}
              onChange={(e) => setCertName(e.target.value)}
              placeholder="如：深信服 SCSP 安全架构专家认证 / PMP 项目管理认证"
              className="oa-input w-full"
            />
          </FormField>

          <FormField label="认证等级">
            <div className="space-y-2">
              <input
                value={certLevel}
                onChange={(e) => setCertLevel(e.target.value)}
                className="oa-input w-full"
              />
              <QuickPresetChips
                options={CERT_LEVEL_PRESETS}
                activeValue={certLevel}
                onSelect={setCertLevel}
              />
            </div>
          </FormField>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="证书编号">
              <input aria-label="证书编号"
                value={certNo}
                onChange={(e) => setCertNo(e.target.value)}
                placeholder="如 HCIE-SEC-20912"
                className="oa-input w-full font-mono"
              />
            </FormField>
            <FormField label="发证日期">
              <input aria-label="发证日期" type="date" value={certIssue} onChange={(e) => setCertIssue(e.target.value)} className="oa-input w-full" />
            </FormField>
            {certCat !== '学历学位' && (
              <FormField label="有效期至">
                <input aria-label="有效期至"
                  min={certIssue || undefined}
                  aria-invalid={invalidCertDate}
                  type="date"
                  value={certExpire}
                  onChange={(e) => setCertExpire(e.target.value)}
                  className="oa-input w-full tabular-nums"
                />
              {invalidCertDate && <p role="alert" className="mt-1 text-xs text-rose-700">有效期不能早于发证日期</p>}
              </FormField>
            )}
          </div>
        </div>
      </Modal>

      {/* 转正 / 晋升 / 离职留底弹窗 */}
      <Modal
        open={Boolean(lifeModal)}
        onClose={() => {
          if (submittingLifecycle) return;
          setOffboardReceipt(null);
          setOffboardConfirmed(false);
          setLifeModal(null);
        }}
        title={
          offboardReceipt
            ? `${offboardReceipt.empName} · 离职交接完成`
            : lifeModal
            ? `${emp.name} · ${lifeModal}`
            : ''
        }
        icon={
          offboardReceipt ? (
            <CheckCircle2 className="h-4 w-4" />
          ) : lifeModal === '离职归档' ? (
            <UserMinus className="h-4 w-4" />
          ) : lifeModal === '试用转正' ? (
            <UserCheck className="h-4 w-4" />
          ) : (
            <TrendingUp className="h-4 w-4" />
          )
        }
        tone={
          offboardReceipt
            ? 'emerald'
            : lifeModal === '离职归档'
            ? 'rose'
            : lifeModal === '试用转正'
            ? 'emerald'
            : 'brand'
        }
        maxWidthClass={lifeModal === '离职归档' ? 'max-w-2xl' : 'max-w-lg'}
        footer={
          offboardReceipt ? (
            <button
              type="button"
              onClick={() => {
                setOffboardReceipt(null);
                setLifeDetail('');
                setLifeNextTitle('');
                setTaskSuccessorId('');
                setLifeModal(null);
              }}
              className="oa-btn-brand text-xs active:scale-[0.98]"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              完成并关闭
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={submittingLifecycle}
                onClick={() => setLifeModal(null)}
                className="oa-btn-ghost text-xs active:scale-[0.98]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={
                  !canConfirmLifecycle ||
                  (lifeModal === '离职归档' && !offboardConfirmed)
                }
                onClick={handleConfirmLifecycle}
                className={
                  lifeModal === '离职归档'
                    ? 'inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#DC2626] px-3.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#B91C1C] active:scale-[0.98] disabled:opacity-45'
                    : 'oa-btn-brand text-xs active:scale-[0.98] disabled:opacity-45'
                }
              >
                {submittingLifecycle && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {submittingLifecycle
                  ? '提交中...'
                  : lifeModal === '离职归档'
                  ? '确认移交并离职归档'
                  : lifeModal === '试用转正'
                  ? '提交转正办理'
                  : '确认归档'}
              </button>
            </>
          )
        }
      >
        <AnimatePresence mode="wait">
          {offboardReceipt ? (
            <motion.div
              key="offboard-done"
              initial={{ opacity: 0, scale: 0.98, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-4 text-xs"
            >
              <div className="flex items-center gap-3 rounded-xl border border-emerald-200/90 bg-gradient-to-r from-[#ECFDF5] via-[#F4FDF9] to-white p-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0F8A5F] text-white shadow-[0_4px_12px_rgba(15,138,95,0.25)]">
                  <CheckCircle2 className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900">
                    离职清算与资产移交已完成
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600">{offboardReceipt.summary}</div>
                </div>
              </div>

              <div className="divide-y divide-[#EDF2F7] rounded-xl border border-[#E2E8F0] bg-white px-4">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <span className="text-slate-400">离职封存员工</span>
                  <span className="font-semibold text-slate-900">{offboardReceipt.empName}</span>
                </div>
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <span className="text-slate-400">业务资产接手人</span>
                  <span className="font-semibold text-[#1D46B8]">
                    {offboardReceipt.successorName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <span className="text-slate-400">交接生效时间</span>
                  <span className="font-mono text-slate-700 tabular-nums">
                    {offboardReceipt.transferredAt}
                  </span>
                </div>
                <div className="py-2.5">
                  <div className="mb-1.5 text-slate-400">已移交资产范围</div>
                  {offboardReceipt.scopeLabels.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {offboardReceipt.scopeLabels.map((label) => (
                        <span
                          key={label}
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80"
                        >
                          <Check className="h-3 w-3" />
                          {label}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-slate-500">无待移交业务资产</span>
                  )}
                </div>
              </div>
            </motion.div>
          ) : lifeModal ? (
          <motion.div
            key={`life-form-${lifeModal}`}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-4"
          >
            <LivePreviewStrip
              tone={lifeModal === '离职归档' ? 'rose' : lifeModal === '试用转正' ? 'emerald' : 'brand'}
              icon={<AvatarChip name={emp.name} size="sm" />}
              title={`${emp.name} · ${emp.dept}`}
              detail={
                <span className="inline-flex items-center gap-1.5">
                  <span>当前：{emp.status}（{emp.title}）</span>
                  <ArrowRight className="h-3 w-3" />
                  <span className="font-semibold">
                    {lifeModal === '试用转正'
                      ? '正式在职'
                      : lifeModal === '离职归档'
                      ? '已离职（完整留底）'
                      : lifeNextTitle || emp.title}
                  </span>
                </span>
              }
            />

            {lifeModal === '试用转正' && (
              <>
                {probationReport && (
                  <div className="overflow-hidden rounded-xl border border-[#DCE3EE] bg-white text-xs">
                    <div className="flex items-center justify-between gap-3 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <RingGauge
                          value={probationReport.readyPct}
                          size={36}
                          strokeWidth={3.8}
                          color={probationReport.readyPct >= 75 ? '#0F8A5F' : '#D97706'}
                          label={`${probationReport.readyPct}%`}
                        />
                        <div>
                          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                            <span>转正条件达标核验</span>
                            <span className="rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                              辅助建议
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            已达成 {probationReport.checks.filter((c) => c.passed).length}/
                            {probationReport.checks.length} 项 · 确认提交后生效
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLifeDetail(probationReport.draftOpinion)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/80 transition hover:bg-[#DCE7FE] active:scale-[0.98]"
                      >
                        <Sparkles className="h-3 w-3 shrink-0" />
                        生成转正评语
                      </button>
                    </div>
                    <div className="divide-y divide-[#EDF2F7] px-3.5">
                      {probationReport.checks.map((ck) => (
                        <div
                          key={ck.label}
                          className="flex items-center justify-between gap-2 py-2"
                        >
                          <div className="flex items-center gap-2">
                            {ck.passed ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
                            ) : (
                              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                            )}
                            <span className="font-medium text-slate-800">{ck.label}</span>
                          </div>
                          <span className="text-[11px] text-slate-500 tabular-nums">{ck.detail}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <FormField label="转正生效日期" required>
                  <input aria-label="转正生效日期"
                    type="date"
                    value={probationEffectiveDate}
                    onChange={(e) => setProbationEffectiveDate(e.target.value)}
                    className="oa-input h-9 w-full font-mono text-xs tabular-nums sm:w-48"
                  />
                </FormField>
              </>
            )}

            {lifeModal === '晋升调级' && (
              <FormField label="调整后岗位名称" required>
                <div className="flex gap-2">
                  <input
                    aria-label="调整后岗位名称"
                    value={lifeNextTitle}
                    onChange={(e) => setLifeNextTitle(e.target.value)}
                    className="oa-input flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const promo = generatePromotionDraft(emp, metrics);
                      setLifeNextTitle(promo.nextTitle);
                      setLifeDetail(promo.draftDetail);
                    }}
                    className="oa-btn-ghost h-9 shrink-0 px-2.5 text-xs"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
                    辅助建议起草
                  </button>
                </div>
              </FormField>
            )}

            {lifeModal === '离职归档' && (
              <div className="overflow-hidden rounded-xl border border-[#DCE3EE] bg-white text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#DC2626]" />
                    7 维在岗资产全量清算
                  </span>
                  {loadingHandoverPreview ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      正在汇总待交接资产...
                    </span>
                  ) : (
                    <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8] tabular-nums">
                      共 {totalSevenDimAssets} 项待清算
                    </span>
                  )}
                </div>

                {/* 重点风险 3 项高亮带：未收尾款合同 / 在途续费单 / 待办审批 */}
                {loadingHandoverPreview ? (
                  <div className="grid grid-cols-3 gap-3 border-b border-[#EDF2F7] p-3.5" aria-busy="true">
                    {[0, 1, 2].map((idx) => (
                      <div key={idx} className="space-y-1.5">
                        <div className="h-3 w-20 animate-pulse rounded bg-slate-100" />
                        <div className="h-5 w-14 animate-pulse rounded bg-slate-200/80" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 divide-y divide-[#EDF2F7] border-b border-[#EDF2F7] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                    <div
                      className={`px-3.5 py-2.5 ${
                        effectivePreview.unpaidContractCount > 0 ? 'bg-rose-50/60' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                        <CreditCard className="h-3.5 w-3.5 text-[#DC2626]" />
                        未收尾款合同
                      </div>
                      <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
                        <span
                          className={`text-[15px] font-bold ${
                            effectivePreview.unpaidContractCount > 0 ? 'text-[#DC2626]' : 'text-slate-800'
                          }`}
                        >
                          {effectivePreview.unpaidContractCount} 笔
                        </span>
                        <span className="text-[11px] font-semibold text-[#BE123C]">
                          待催 ¥{(effectivePreview.unpaidContractAmount / 10000).toFixed(1)}万
                        </span>
                      </div>
                    </div>

                    <div
                      className={`px-3.5 py-2.5 ${
                        effectivePreview.renewalCount > 0 ? 'bg-amber-50/55' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                        <Repeat className="h-3.5 w-3.5 text-[#D97706]" />
                        在途续费单
                      </div>
                      <div className="mt-1 flex items-baseline gap-1 tabular-nums">
                        <span
                          className={`text-[15px] font-bold ${
                            effectivePreview.renewalCount > 0 ? 'text-[#B45309]' : 'text-slate-800'
                          }`}
                        >
                          {effectivePreview.renewalCount} 单
                        </span>
                        <span className="text-[11px] text-slate-400">续保承接</span>
                      </div>
                    </div>

                    <div
                      className={`px-3.5 py-2.5 ${
                        effectivePreview.pendingTaskCount > 0 ? 'bg-[#EEF3FF]/60' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                        <ClipboardList className="h-3.5 w-3.5 text-[#2356D8]" />
                        待办审批
                      </div>
                      <div className="mt-1 flex items-baseline gap-1 tabular-nums">
                        <span
                          className={`text-[15px] font-bold ${
                            effectivePreview.pendingTaskCount > 0 ? 'text-[#1D46B8]' : 'text-slate-800'
                          }`}
                        >
                          {effectivePreview.pendingTaskCount} 项
                        </span>
                        <span className="text-[11px] text-slate-400">自动转办</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* 其余 4 维常规资产 */}
                <div className="grid grid-cols-2 divide-y divide-[#EDF2F7] border-b border-[#EDF2F7] text-[11.5px] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                  {[
                    { label: '客户档案', value: `${effectivePreview.customerCount} 家` },
                    { label: '在跟商机', value: `${effectivePreview.projectCount} 个` },
                    { label: '负责渠道', value: `${effectivePreview.channelCount} 家` },
                    { label: '企微外部群', value: `${effectivePreview.wecomGroupCount} 个` },
                  ].map((dim) => (
                    <div key={dim.label} className="flex items-center justify-between px-3.5 py-2 sm:block">
                      <div className="text-[10.5px] text-slate-400">{dim.label}</div>
                      <div className="font-bold text-slate-800 tabular-nums sm:mt-0.5">{dim.value}</div>
                    </div>
                  ))}
                </div>

                {/* 接棒人与移交范围选择 */}
                <div className="space-y-3 p-3.5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        业务资产主接棒人 *
                      </label>
                      <select
                        aria-label="业务资产主接棒人"
                        value={leaveSuccessor || offboardSuccessors[0]?.name || activeSalesPeers[0]?.name || staffOptions[0]?.name || ''}
                        onChange={(e) => {
                          const picked = e.target.value;
                          setLeaveSuccessor(picked);
                          setLifeDetail(
                            `离职归档留底，名下 ${effectivePreview.customerCount} 家客户、${effectivePreview.unpaidContractCount} 笔未收尾款合同及 ${effectivePreview.renewalCount} 单续费移交至 ${picked}`
                          );
                        }}
                        className="oa-input h-8 w-full text-xs"
                      >
                        {(staffOptions.length > 0
                          ? staffOptions.map((s) => ({ id: s.id, name: s.name, sub: s.deptName }))
                          : activeSalesPeers.map((p) => ({ id: p.id, name: p.name, sub: p.dept }))
                        ).map((peer) => (
                          <option key={peer.id} value={peer.name}>
                            {peer.name} · {peer.sub.replace(/（.*?）/, '')}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        待办审批转办人（选填，默认同主接棒人）
                      </label>
                      <select
                        aria-label="待办审批转办人"
                        value={taskSuccessorId}
                        onChange={(e) => setTaskSuccessorId(e.target.value)}
                        className="oa-input h-8 w-full text-xs"
                      >
                        <option value="">同主接棒人</option>
                        {(staffOptions.length > 0
                          ? staffOptions.map((s) => ({ id: s.id, name: s.name, sub: s.deptName }))
                          : employees
                              .filter((p) => p.status !== '已离职' && p.id !== emp.id)
                              .map((p) => ({ id: p.id, name: p.name, sub: p.dept }))
                        ).map((peer) => (
                          <option key={peer.id} value={peer.id}>
                            {peer.name} · {peer.sub.replace(/（.*?）/, '')}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {offboardSuccessors.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">推荐接棒：</span>
                      {offboardSuccessors.slice(0, 3).map((rec) => {
                        const active = (leaveSuccessor || offboardSuccessors[0].name) === rec.name;
                        return (
                          <button
                            key={rec.empId}
                            type="button"
                            onClick={() => {
                              setLeaveSuccessor(rec.name);
                              setLifeDetail(
                                `离职归档留底，名下 ${effectivePreview.customerCount} 家客户、${effectivePreview.unpaidContractCount} 笔未收尾款合同及 ${effectivePreview.renewalCount} 单续费移交至 ${rec.name}`
                              );
                            }}
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                              active
                                ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#2356D8]'
                                : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E7EEF8]'
                            }`}
                          >
                            {rec.name}
                            {active && <Check className="h-3 w-3" />}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-[11px]">
                      <span className="font-medium text-slate-500">勾选本次一并移交的资产范围</span>
                      <button
                        type="button"
                        aria-pressed={syncHandoverOnLeave}
                        onClick={() => setSyncHandoverOnLeave((v) => !v)}
                        className="font-semibold text-[#2356D8] hover:underline"
                      >
                        {syncHandoverOnLeave ? '已开启一键移交' : '已关闭同步移交'}
                      </button>
                    </div>
                    {syncHandoverOnLeave && (
                      <div className="flex flex-wrap gap-1.5">
                        {OFFBOARD_SYNC_SCOPES.map((sc) => {
                          const checked = syncScopes.includes(sc.key);
                          return (
                            <button
                              key={sc.key}
                              type="button"
                              aria-pressed={checked}
                              onClick={() =>
                                setSyncScopes((prev) =>
                                  prev.includes(sc.key)
                                    ? prev.filter((k) => k !== sc.key)
                                    : [...prev, sc.key]
                                )
                              }
                              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                                checked
                                  ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                                  : 'bg-[#F8FAFC] text-slate-400 ring-1 ring-inset ring-[#E2E8F0]'
                              }`}
                            >
                              {checked && <Check className="h-3 w-3" />}
                              {sc.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            <FormField label="留底说明" required>
              <div className="space-y-2">
                <textarea
                  aria-label="留底说明"
                  rows={3}
                  value={lifeDetail}
                  onChange={(e) => setLifeDetail(e.target.value)}
                  className="oa-input w-full py-2"
                />
                <QuickPresetChips
                  options={LIFECYCLE_PRESETS[lifeModal]}
                  activeValue={lifeDetail}
                  onSelect={setLifeDetail}
                />
              </div>
            </FormField>

            {lifeModal === '离职归档' && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/55 px-3.5 py-2.5 text-xs text-slate-700 transition hover:bg-rose-50">
                <input
                  type="checkbox"
                  checked={offboardConfirmed}
                  onChange={(e) => setOffboardConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-rose-300 accent-[#DC2626]"
                />
                <span className="leading-relaxed">
                  我已核对 <strong className="text-slate-900">{emp.name}</strong> 名下{' '}
                  <strong className="text-[#DC2626] tabular-nums">{totalSevenDimAssets}</strong> 项待清算资产，确认
                  {syncHandoverOnLeave && resolvedLeaveSuccessor
                    ? `移交已选 ${syncScopes.length} 类资产至「${resolvedLeaveSuccessor}」并`
                    : ''}
                  封存离职档案。
                </span>
              </label>
            )}
          </motion.div>
          ) : null}
        </AnimatePresence>
      </Modal>

      <EmployeeIdpDrawer
        employee={idpOpen ? emp : null}
        onClose={() => setIdpOpen(false)}
      />
    </>
  );
};
