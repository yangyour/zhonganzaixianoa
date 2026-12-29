import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSignature,
  Loader2,
  Lock,
  Maximize2,
  MoveHorizontal,
  Printer,
  ShieldCheck,
  Stamp,
  Undo2,
  Wrench,
  ZoomIn,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { VendorLogo } from '@/components/common/VendorLogo';
import { useViewport } from '@/hooks/useViewport';
import {
  DEFAULT_CONTRACT_TEMPLATES,
  listPublicContractTemplates,
  type ContractTemplateItem,
} from '@/services/api/businessRules.api';
import {
  clearPersistedSealSnapshot,
  downloadStandardContractPdf,
  formatContractDate,
  formatContractDateTime,
  getPersistedSealSnapshot,
  signStandardContract,
  getSalesContractFulfillment,
  type SalesContractFulfillmentAggregate,
  saleApproved,
  type ContractSealSnapshot,
  type NormalizedSalesContractRow,
} from '@/services/api/commerce.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import type { HubRow } from '@/types/oa';

interface StandardContractPreviewModalProps {
  open: boolean;
  onClose: () => void;
  contract: HubRow | null;
  onSigned?: (snapshot: ContractSealSnapshot) => void;
}

const A4_BASE_WIDTH = 740;

function toChineseRmb(amount: number): string {
  const digits = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
  const units = ['', '拾', '佰', '仟'];
  const bigUnits = ['', '万', '亿'];
  const cents = Math.round(Math.max(0, amount) * 100);
  const num = Math.floor(cents / 100);
  const jiao = Math.floor(cents / 10) % 10;
  const fen = cents % 10;
  let result = '';
  let str = String(num);
  let groupIndex = 0;
  while (str.length > 0) {
    const chunk = str.slice(-4);
    str = str.slice(0, -4);
    let chunkStr = '';
    let zeroFlag = false;
    for (let i = 0; i < chunk.length; i += 1) {
      const d = Number(chunk[i]);
      const pos = chunk.length - 1 - i;
      if (d === 0) {
        zeroFlag = true;
      } else {
        if (zeroFlag) {
          chunkStr += '零';
          zeroFlag = false;
        }
        chunkStr += digits[d] + units[pos];
      }
    }
    if (chunkStr) {
      result = chunkStr + bigUnits[groupIndex] + result;
    }
    groupIndex += 1;
  }
  const fraction = (jiao ? digits[jiao] + '角' : fen ? '零' : '') + (fen ? digits[fen] + '分' : '');
  return `${result || '零'}元${fraction || '整'}`;
}

function toChineseClauseNumber(n: number): string {
  const nums = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  if (n <= 0) return '一';
  if (n < 10) return nums[n];
  if (n === 10) return '十';
  if (n < 20) return `十${nums[n % 10]}`;
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return `${nums[tens]}十${ones ? nums[ones] : ''}`;
}

function resolveSealPurposeText(companyName: string, sealText: string): string {
  const raw = (sealText || '').trim();
  if (!raw) return '合同专用章';
  if (companyName && raw.startsWith(companyName)) {
    const stripped = raw.slice(companyName.length).trim();
    return stripped || '合同专用章';
  }
  return raw;
}

function getShortCompanyLabel(companyName: string): string {
  const cleaned = (companyName || '')
    .replace(/^(深圳市|广东省|北京市|上海市|广州市|杭州市|成都市)/, '')
    .replace(/(信息技术|网络科技|科技|有限|股份|责任|公司)+$/g, '')
    .trim();
  return (cleaned || companyName || '众安信息').slice(0, 5);
}

/**
 * 正式矢量电子合同专用章（SVG 弧形排版 + 矢量五角星，零 Unicode 符号）
 */
const ElectronicContractSealSvg: React.FC<{
  companyName: string;
  sealText: string;
  sealNo: string;
}> = ({ companyName, sealText, sealNo }) => {
  const uid = useId().replace(/:/g, '');
  const topArcId = `seal-top-arc-${uid}`;
  const bottomArcId = `seal-bottom-arc-${uid}`;
  const safeCompany = (companyName || '深圳市众安信息技术有限公司').trim();
  const purposeLabel = resolveSealPurposeText(safeCompany, sealText);
  const companyFontSize = safeCompany.length > 16 ? 12 : safeCompany.length > 13 ? 13.2 : 14.5;
  const companyLetterSpacing = safeCompany.length > 16 ? 1.4 : safeCompany.length > 13 ? 2 : 2.8;

  return (
    <svg
      viewBox="0 0 180 180"
      className="h-32 w-32 select-none text-[#C81E1E] drop-shadow-[0_1px_1px_rgba(200,30,30,0.18)]"
      aria-label="电子合同专用章"
    >
      <defs>
        <path id={topArcId} d="M 28,94 A 62,62 0 1,1 152,94" fill="none" />
        <path id={bottomArcId} d="M 38,118 A 58,58 0 0,0 142,118" fill="none" />
      </defs>
      {/* 外双环红框 */}
      <circle cx="90" cy="90" r="83" fill="rgba(220,38,38,0.03)" stroke="#C81E1E" strokeWidth="4.2" />
      <circle cx="90" cy="90" r="76" fill="none" stroke="#C81E1E" strokeWidth="1.2" strokeOpacity="0.72" />
      {/* 上弧公司全称 */}
      <text
        fill="#C81E1E"
        fontSize={companyFontSize}
        fontWeight="700"
        letterSpacing={companyLetterSpacing}
      >
        <textPath href={`#${topArcId}`} startOffset="50%" textAnchor="middle">
          {safeCompany}
        </textPath>
      </text>
      {/* 中心标准矢量五角星 */}
      <polygon
        points="90,56 96.5,75.5 117,75.5 100.3,87.4 106.7,107 90,94.8 73.3,107 79.7,87.4 63,75.5 83.5,75.5"
        fill="#C81E1E"
      />
      {/* 印章用途名称 */}
      <text
        x="90"
        y="129"
        textAnchor="middle"
        fill="#C81E1E"
        fontSize={purposeLabel.length > 6 ? '11.5' : '14.5'}
        fontWeight="800"
        letterSpacing={purposeLabel.length > 6 ? '1' : '2'}
      >
        {purposeLabel}
      </text>
      {/* 防伪编码 */}
      <text fill="#C81E1E" fontSize="8.8" fontWeight="600" letterSpacing="1.2" opacity="0.88">
        <textPath href={`#${bottomArcId}`} startOffset="50%" textAnchor="middle">
          {sealNo}
        </textPath>
      </text>
    </svg>
  );
};

/**
 * 右侧页边电子骑缝章（半圆切边 SVG）
 */
const PerforationSealSvg: React.FC<{ companyName: string }> = ({ companyName }) => (
  <svg
    viewBox="0 0 52 120"
    className="h-28 w-12 select-none"
    aria-label="电子骑缝章"
  >
    <g transform="translate(52, 60)">
      <circle cx="0" cy="0" r="46" fill="rgba(220,38,38,0.04)" stroke="#C81E1E" strokeWidth="2.8" />
      <circle cx="0" cy="0" r="40" fill="none" stroke="#C81E1E" strokeWidth="1" strokeOpacity="0.65" />
      <text
        x="-15"
        y="0"
        fill="#C81E1E"
        fontSize="6.8"
        fontWeight="700"
        textAnchor="middle"
        dominantBaseline="central"
        transform="rotate(-90 -15 0)"
        letterSpacing="0.5"
      >
        骑缝章·{getShortCompanyLabel(companyName)}
      </text>
    </g>
  </svg>
);

export const StandardContractPreviewModal: React.FC<StandardContractPreviewModalProps> = ({
  open,
  onClose,
  contract: initialContract,
  onSigned,
}) => {
  const tplLayoutId = `std-tpl-${useId()}`;
  const zoomLayoutId = `std-zoom-${useId()}`;
  const { isMobile } = useViewport();
  const [detail, setDetail] = useState<SalesContractFulfillmentAggregate | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const remote = API_MODE === 'remote';
  const currentDetail = initialContract && detail?.contract?.id === initialContract.id ? detail : null;
  const contract = currentDetail?.contract ?? initialContract;
  const { user, projects, customers, hasPermission, pushToast } = useOAStore();
  const [templateState, setTemplateState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [templates, setTemplates] = useState<ContractTemplateItem[]>(DEFAULT_CONTRACT_TEMPLATES);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    DEFAULT_CONTRACT_TEMPLATES[0].id
  );
  const [templateType, setTemplateType] = useState<'sales' | 'service'>('sales');
  const [includePerforation, setIncludePerforation] = useState(true);
  const [sealSnapshot, setSealSnapshot] = useState<ContractSealSnapshot | null>(null);
  const [previewRetry, setPreviewRetry] = useState(0);
  const [signing, setSigning] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [zoomMode, setZoomMode] = useState<'fit' | 'actual'>('fit');
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.min(A4_BASE_WIDTH, Math.max(280, window.innerWidth - 32)) : A4_BASE_WIDTH
  );
  const [paperHeight, setPaperHeight] = useState<number>(0);

  const sealSectionRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);

  // 加载后台配置的制式合同模板（remote 走 /api/v1/commerce/contract-templates，mock 读取本地最新配置）
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setTemplateState('loading');
    void listPublicContractTemplates({ forceRefresh: true, signal: controller.signal })
      .then((list) => {
        if (controller.signal.aborted) return;
        const activeList = list.filter((t) => t.enabled !== false);
        setTemplates(activeList);
        setTemplateState('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setTemplateState('error');
      });
    return () => controller.abort();
  }, [open, previewRetry]);

  const pickPreferredTemplate = (
    list: ContractTemplateItem[],
    preferredType: 'sales' | 'service'
  ): ContractTemplateItem => {
    return (
      list.find((t) => t.templateType === preferredType && t.isDefault) ||
      list.find((t) => t.templateType === preferredType) ||
      list.find((t) => t.isDefault) ||
      list[0] ||
      DEFAULT_CONTRACT_TEMPLATES[0]
    );
  };

  useEffect(() => {
    if (!open || !contract) return;
    setZoomMode('fit');
    const saved = remote ? currentDetail?.sealedSnapshot : getPersistedSealSnapshot(contract.id);
    const preferredType: 'sales' | 'service' = saved
      ? saved.templateType || 'sales'
      : contract.title.includes('续保') || contract.title.includes('维保')
      ? 'service'
      : 'sales';
    if (saved) {
      setSealSnapshot(saved);
      setIncludePerforation(saved.includePerforationSeal !== false);
    } else {
      setSealSnapshot(null);
      setIncludePerforation(true);
    }
    setTemplateType(preferredType);
    const matched = pickPreferredTemplate(templates, preferredType);
    setSelectedTemplateId(matched.id);
  }, [open, contract, currentDetail, remote, templates]);

  useEffect(() => {
    setDetail(null);
    setLoadFailed(false);
    if (!open || !initialContract || !remote) return;
    const controller = new AbortController();
    void getSalesContractFulfillment(initialContract.id, {}, controller.signal)
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (data.contract?.id !== initialContract.id || !data.items?.length) {
          setLoadFailed(true);
          return;
        }
        setDetail(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadFailed(true);
      });
    return () => controller.abort();
  }, [open, initialContract?.id, remote, previewRetry]);

  // 动态测量容器可用宽度与 A4 纸张实际未缩放高度，驱动等比自适应缩放（零横向溢出、零底部留白）
  useLayoutEffect(() => {
    if (!open) return;
    const viewportEl = viewportRef.current;
    const paperEl = paperRef.current;
    if (!viewportEl) return;

    const measure = () => {
      const vw = Math.floor(viewportEl.clientWidth);
      if (vw > 0) setContainerWidth((prev) => (Math.abs(prev - vw) >= 1 ? vw : prev));
      if (paperEl && paperEl.offsetWidth >= A4_BASE_WIDTH - 4) {
        const ph = Math.ceil(paperEl.offsetHeight);
        if (ph > 0) setPaperHeight((prev) => (Math.abs(prev - ph) >= 1 ? ph : prev));
      }
    };

    measure();
    const rafId = window.requestAnimationFrame(measure);
    const timerId = window.setTimeout(measure, 120);
    const ro = new ResizeObserver(measure);
    ro.observe(viewportEl);
    if (paperEl) ro.observe(paperEl);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      ro.disconnect();
    };
  }, [open, contract?.id, selectedTemplateId, templateType, includePerforation, sealSnapshot, zoomMode, containerWidth, currentDetail]);

  if (!contract) return null;
  if (remote && !currentDetail?.sealedSnapshot && (!currentDetail || templateState !== 'ready' || !templates.length)) {
    const isErr = loadFailed || templateState === 'error';
    const isEmptyTpl = templateState === 'ready' && !templates.length;
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={`${contract.code} · 制式电子合同`}
        icon={<FileSignature className="h-4 w-4" />}
        canvas
        maxWidthClass="max-w-4xl"
      >
        {isErr || isEmptyTpl ? (
          <div role="status" className="flex flex-col items-center justify-center gap-2.5 py-14 text-center text-sm text-slate-600">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-50 text-[#DC2626] ring-1 ring-rose-200">
              <AlertCircle className="h-4 w-4" />
            </span>
            <span className="font-medium">
              {isErr ? '合同读取失败' : '暂无可用合同模板'}
            </span>
            <button type="button" onClick={() => setPreviewRetry((v) => v + 1)} className="oa-btn-subtle mt-2 min-h-9 text-xs">重新加载</button>
          </div>
        ) : (
          <div role="status" aria-busy="true" className="mx-auto max-w-[740px] rounded-lg border border-[#D8E0EB] bg-white px-8 py-9 shadow-sm sm:px-11">
            <span className="sr-only">正在读取合同…</span>
            <div className="flex items-center justify-between border-b border-[#EDF2F7] pb-3">
              <span className="oa-skeleton h-3 w-28 rounded" />
              <span className="oa-skeleton h-3 w-36 rounded" />
              <span className="oa-skeleton h-3 w-16 rounded" />
            </div>
            <div className="flex flex-col items-center gap-2.5 border-b-2 border-[#E2E8F0] py-6">
              <span className="oa-skeleton h-2.5 w-48 rounded" />
              <span className="oa-skeleton h-6 w-56 rounded-md" />
              <span className="oa-skeleton h-3 w-64 rounded" />
            </div>
            <div className="mt-5 grid grid-cols-2 gap-6 border-b border-[#EDF2F7] pb-5">
              {[0, 1].map((col) => (
                <div key={col} className="space-y-2">
                  <span className="oa-skeleton block h-3 w-24 rounded" />
                  <span className="oa-skeleton block h-4 w-40 rounded" />
                  <span className="oa-skeleton block h-3 w-full rounded" />
                  <span className="oa-skeleton block h-3 w-4/5 rounded" />
                </div>
              ))}
            </div>
            <div className="mt-5 space-y-2.5">
              <span className="oa-skeleton block h-4 w-44 rounded" />
              {[0, 1, 2].map((r) => (
                <span key={r} className="oa-skeleton block h-8 w-full rounded" />
              ))}
            </div>
            <div className="mt-6 space-y-2">
              <span className="oa-skeleton block h-3 w-full rounded" />
              <span className="oa-skeleton block h-3 w-11/12 rounded" />
              <span className="oa-skeleton block h-3 w-4/5 rounded" />
            </div>
          </div>
        )}
      </Modal>
    );
  }

  const activeTemplate =
    (sealSnapshot?.contractId === contract.id && sealSnapshot.templateSnapshot) || currentDetail?.sealedSnapshot?.templateSnapshot ||
    templates.find((t) => t.id === selectedTemplateId) ||
    pickPreferredTemplate(templates, templateType);
  const canDownload = hasPermission('data:download');
  const linkedProject = remote
    ? undefined
    : projects.find((p) => p.id === contract.linkedProjectId || p.customerName === contract.customer);
  const matchedCustomer = customers.find((c) => c.name === contract.customer);
  const amount = contract.amount || 0;
  const paymentTermDays = (contract as NormalizedSalesContractRow).paymentTermDays || 0;
  const effectiveMilestones = activeTemplate.paymentMilestones;
  const milestoneRatioTotal = effectiveMilestones.reduce((s, m) => s + (Number(m.ratio) || 0), 0);
  let allocatedMilestoneAmount = 0;
  const computedMilestones = effectiveMilestones.map((m, idx) => {
    const isLast = idx === effectiveMilestones.length - 1;
    const itemAmount =
      isLast && Math.round(milestoneRatioTotal) === 100
        ? Math.max(0, amount - allocatedMilestoneAmount)
        : Math.round((amount * (Number(m.ratio) || 0)) / 100);
    allocatedMilestoneAmount += itemAmount;
    return { ...m, amount: itemAmount };
  });
  const effectiveClauses = activeTemplate.clauses;
  const deliveryAddr =
    contract.deliveryAddress || matchedCustomer?.address || '按甲方指定收货地址交付';

  const lineItems = remote
    ? (currentDetail?.items || []).map((line, index) => ({
        no: index + 1,
        brand: contract?.brand || '',
        isService: false,
        name: line.productName,
        spec: '',
        unit: '件',
        qty: line.quantity,
        unitPrice: line.unitPrice,
        taxRate: null,
        subtotal: (Math.round(line.unitPrice * 100) * line.quantity) / 100,
      }))
    : linkedProject?.items && linkedProject.items.length > 0
    ? linkedProject.items.map((it, idx) => ({
        no: idx + 1,
        brand: it.brand,
        isService: false,
        name: `${it.productName}（${it.model}）`,
        spec: it.spec,
        qty: it.qty,
        unit: it.unit,
        taxRate: it.taxRate ?? 13,
        unitPrice: it.unitPrice,
        subtotal: it.qty * it.unitPrice,
      }))
    : [
        {
          no: 1,
          brand: contract.brand || '深信服',
          isService: false,
          name: `${contract.title.replace(/合同$/, '')} 主设备及软件授权`,
          spec: '原厂标准硬件及 3 年核心安全特征库升级服务',
          qty: 2,
          unit: '套',
          taxRate: 13,
          unitPrice: Math.round((amount * 0.75) / 2),
          subtotal: Math.round(amount * 0.75),
        },
        {
          no: 2,
          brand: '技术服务',
          isService: true,
          name: '现场安装部署、系统联调及 7×24 原厂维保',
          spec: '含项目交付验收文档及首年安全巡检服务',
          qty: 1,
          unit: '项',
          taxRate: 6,
          unitPrice: amount - Math.round(amount * 0.75),
          subtotal: amount - Math.round(amount * 0.75),
        },
      ];

  const isStamped = sealSnapshot?.contractId === contract.id;
  const isRemotelyArchived = remote && isStamped;
  const formattedDateIso = formatContractDate(contract.date, 'iso', '-');
  const formattedDateZh = formatContractDate(contract.date, 'zh', '-');
  const formattedSealDateZh = formatContractDate(
    sealSnapshot ? sealSnapshot.signedAt : contract.date,
    'zh',
    formattedDateZh
  );
  const formattedSealDateTime = sealSnapshot
    ? formatContractDateTime(sealSnapshot.signedAt, formattedDateIso)
    : '';

  const needsScaling = containerWidth > 0 && containerWidth < A4_BASE_WIDTH - 4;
  const fitScale = needsScaling ? Math.max(0.32, Math.min(1, containerWidth / A4_BASE_WIDTH)) : 1;
  const isFitScaled = needsScaling && zoomMode === 'fit';
  const fitPercent = Math.round(fitScale * 100);

  const handleToggleSign = async () => {
    if (isStamped) {
      if (isRemotelyArchived) {
        pushToast('本合同已完成电子签章归档，不可撤回', 'info');
        return;
      }
      clearPersistedSealSnapshot(contract.id);
      setSealSnapshot(null);
      pushToast('已撤回本合同电子用印', 'info');
      return;
    }
    if (contract.contractStageNode === '待审批' || contract.status === '待审批') {
      pushToast('请先完成合同审批，审批通过后可加盖电子合同章', 'warning');
      return;
    }
    setSigning(true);
    try {
      const res = await signStandardContract(contract.id, {
        contractCode: contract.code,
        templateType: activeTemplate.templateType === 'service' ? 'service' : 'sales',
        templateId: activeTemplate.id,
        templateCode: activeTemplate.code,
        templateUpdatedAt: activeTemplate.updatedAt,
        includePerforationSeal: includePerforation,
        signerName: user?.name || contract.owner,
        deliveryAddress: remote ? undefined : deliveryAddr,
      });
      setSealSnapshot(res.data);
      setTemplateType(res.data.templateType);
      setIncludePerforation(res.data.includePerforationSeal);
      onSigned?.(res.data);
      pushToast(
        res.data.includePerforationSeal ? '已加盖电子合同专用章及骑缝章' : '已加盖电子合同专用章',
        'success'
      );
      if (!isFitScaled) {
        window.requestAnimationFrame(() => {
          sealSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      }
    } catch (err) {
      pushToast(
        err instanceof Error && (('status' in err && Number(err.status) >= 500) || /\(5\d\d\)/.test(err.message))
          ? '签章失败，请检查文件服务后重试'
          : '未确认签章结果，请刷新核对',
        'error'
      );
    } finally {
      setSigning(false);
    }
  };

  const handlePrint = () => {
    if (!canDownload) {
      pushToast('当前账号无导出打印权限，仅支持在线阅览', 'warning');
      return;
    }
    window.print();
  };

  const handleDownloadPdf = async () => {
    if (!canDownload) {
      pushToast('当前账号无合同下载权限，仅支持在线阅览', 'warning');
      return;
    }
    setDownloading(true);
    try {
      const filename = `${contract.code}_${isStamped ? '电子签章版' : '制式预览版'}.pdf`;
      const result = await downloadStandardContractPdf(contract.id, filename);
      if (result.mode === 'blob') {
        pushToast(`已下载 ${filename}`, 'success');
      } else {
        window.print();
        pushToast('请在打印对话框中选择「另存为 PDF」完成导出', 'info');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'PDF 导出失败', 'error');
    } finally {
      setDownloading(false);
    }
  };

  const paperDocument = (
    <div
      ref={paperRef}
      style={
        isFitScaled
          ? {
              width: A4_BASE_WIDTH,
              transform: `scale(${fitScale})`,
              transformOrigin: 'top left',
            }
          : needsScaling
          ? { width: A4_BASE_WIDTH }
          : undefined
      }
      className={`relative overflow-hidden rounded-lg border border-[#D8E0EB] bg-white px-11 py-10 text-[12px] leading-relaxed text-slate-800 ${
        isFitScaled
          ? ''
          : 'mx-auto max-w-[740px] shadow-[0_14px_38px_-10px_rgba(15,23,42,0.11),0_2px_6px_rgba(15,23,42,0.05)] ring-1 ring-black/[0.03]'
      }`}
    >
      {/* 页眉编号栏 */}
      <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5 text-[10.5px] text-slate-400 tabular-nums">
        <span className="font-mono">NO. {contract.code}</span>
        <span>{activeTemplate.companyName} · 标准制式文本</span>
        <span>第 1 页 / 共 1 页</span>
      </div>

      {/* 右侧电子骑缝章 */}
      <AnimatePresence>
        {isStamped && includePerforation && (
          <motion.div
            initial={{ opacity: 0, x: 18, scale: 1.15 }}
            animate={{ opacity: 0.9, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 12 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            className="pointer-events-none absolute right-0 top-1/2 z-10 -translate-y-1/2 mix-blend-multiply"
          >
            <PerforationSealSvg companyName={activeTemplate.companyName} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* 正式合同居中标题 */}
      <div className="border-b-2 border-slate-900 py-5 text-center">
        <div className="text-[10px] font-semibold tracking-[0.3em] text-slate-400">
          {activeTemplate.templateType === 'service'
            ? 'STANDARD MAINTENANCE & TECHNICAL SERVICE AGREEMENT'
            : 'STANDARD COMMERCIAL SALES AGREEMENT'}
        </div>
        <h2 className="mt-1.5 font-serif text-[20px] font-bold tracking-[0.14em] text-slate-900">
          {activeTemplate.name}
        </h2>
        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-5 text-[11px] text-slate-500 tabular-nums">
          <span>合同编号：{contract.code}</span>
          <span>
            {remote ? '创建日期' : '签订日期'}：{formattedDateZh}
          </span>
          {paymentTermDays > 0 && <span>约定账期：{paymentTermDays} 天</span>}
        </div>
      </div>

      {/* 甲乙双方签约主体信息（remote 与 mock 双模一致展示配置好的签约主体与金融账户信息） */}
      <div className="mt-5 grid grid-cols-2 gap-4 border-b border-[#E2E8F0] pb-5">
        <div className="space-y-1">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
            甲方（采购方 / 需方）
          </div>
          <div className="text-[13.5px] font-bold text-slate-900">{contract.customer}</div>
          <div className="text-[11px] text-slate-600">合同标的：{contract.title}</div>
          <div className="text-[11px] text-slate-600">收货地址：{deliveryAddr}</div>
          <div className="text-[11px] text-slate-500">
            业务对接：{matchedCustomer?.contacts?.[0]?.name || '甲方授权联系人'}
          </div>
        </div>
        <div className="space-y-1 border-l border-[#EDF2F7] pl-4">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
            乙方（供应方 / 供方）
          </div>
          <div className="text-[13.5px] font-bold text-slate-900">
            {activeTemplate.companyName}
          </div>
          {activeTemplate.bankName && (
            <div className="text-[11px] text-slate-600">
              开户银行：{activeTemplate.bankName}
              {activeTemplate.bankAccount ? ` · ${activeTemplate.bankAccount}` : ''}
            </div>
          )}
          <div className="text-[11px] text-slate-500 tabular-nums">
            客户经理：{contract.owner}
            {activeTemplate.taxNo ? ` · 信用代码 ${activeTemplate.taxNo}` : ''}
          </div>
        </div>
      </div>

      {/* 第一条 产品配置及价款明细 */}
      <div className="mt-5">
        <div className="mb-2.5 text-[12.5px] font-bold text-slate-900">
          第一条 产品配置、服务内容及含税价款
        </div>
        <table className="w-full border-collapse border border-[#CBD5E1] text-[11.5px]">
          <thead>
            <tr className="bg-[#F6F8FB] text-slate-700">
              <th className="w-10 border border-[#CBD5E1] px-2 py-2 text-center font-semibold">
                序号
              </th>
              <th className="border border-[#CBD5E1] px-2.5 py-2 text-left font-semibold">
                品牌 / 产品及服务名称
              </th>
              <th className="w-16 border border-[#CBD5E1] px-2 py-2 text-right font-semibold">
                数量
              </th>
              <th className="w-14 border border-[#CBD5E1] px-2 py-2 text-center font-semibold">
                税率
              </th>
              <th className="w-24 border border-[#CBD5E1] px-2 py-2 text-right font-semibold">
                含税单价
              </th>
              <th className="w-28 border border-[#CBD5E1] px-2.5 py-2 text-right font-semibold">
                含税小计
              </th>
            </tr>
          </thead>
          <tbody>
            {lineItems.map((it) => (
              <tr key={it.no} className="align-top">
                <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono text-slate-500">
                  {it.no}
                </td>
                <td className="border border-[#CBD5E1] px-2.5 py-2">
                  <div className="flex items-start gap-1.5 font-semibold leading-snug text-slate-900">
                    {it.isService || it.brand === '众安在线' || it.brand === '技术服务' ? (
                      <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]">
                        <Wrench className="h-2.5 w-2.5" />
                      </span>
                    ) : (
                      <VendorLogo brand={it.brand} size="xs" className="mt-0.5 shrink-0" />
                    )}
                    <span>{it.name}</span>
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-slate-500">{it.spec}</div>
                </td>
                <td className="border border-[#CBD5E1] px-2 py-2 text-right tabular-nums">
                  {it.qty} {it.unit}
                </td>
                <td className="border border-[#CBD5E1] px-2 py-2 text-center tabular-nums text-slate-500">
                  {it.taxRate === null ? '—' : it.taxRate + '%'}
                </td>
                <td className="border border-[#CBD5E1] px-2 py-2 text-right tabular-nums">
                  ¥{it.unitPrice.toLocaleString('zh-CN')}
                </td>
                <td className="border border-[#CBD5E1] px-2.5 py-2 text-right font-semibold tabular-nums text-slate-900">
                  ¥{it.subtotal.toLocaleString('zh-CN')}
                </td>
              </tr>
            ))}
            <tr className="bg-[#F8FAFC]">
              <td
                colSpan={4}
                className="border border-[#CBD5E1] px-2.5 py-2.5 font-semibold text-slate-700"
              >
                含税总金额（大写）：<span className="text-slate-900">{toChineseRmb(amount)}</span>
              </td>
              <td className="border border-[#CBD5E1] px-2 py-2.5 text-right font-semibold text-slate-600">
                合计
              </td>
              <td className="border border-[#CBD5E1] px-2.5 py-2.5 text-right text-[13px] font-bold tabular-nums text-[#2356D8]">
                ¥{amount.toLocaleString('zh-CN')}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* 核心法务条款（消费合同模板中的付款节点比例与法务条款） */}
      <div className="mt-5 space-y-2.5 text-[11.5px] leading-[1.75] text-slate-700">
        {computedMilestones.length > 0 && <div>
          <strong className="text-slate-900">第二条 付款节点与结算方式：</strong>
          双方采用对公银行转账结算：
          {computedMilestones.map((m, idx) => (
            <React.Fragment key={`${m.name}-${idx}`}>
              （{idx + 1}）{m.trigger ? `${m.trigger}，` : ''}甲方支付合同总额{' '}
              <span className="font-semibold tabular-nums text-slate-900">{m.ratio}%</span>{' '}
              {m.name}，即人民币 ¥
              <span className="font-semibold tabular-nums text-slate-900">
                {m.amount.toLocaleString('zh-CN')}
              </span>
              {idx === computedMilestones.length - 1 ? '。' : '；'}
            </React.Fragment>
          ))}
        </div>}
        {effectiveClauses.map((clause, idx) => (
          <div key={`${clause.title}-${idx}`}>
            <strong className="text-slate-900">
              第{toChineseClauseNumber(idx + (computedMilestones.length ? 3 : 2))}条 {clause.title}：
            </strong>
            {clause.content}
          </div>
        ))}
      </div>

      {/* 落款与电子签章区 */}
      <div
        ref={sealSectionRef}
        className="relative mt-7 grid grid-cols-2 gap-6 border-t border-[#CBD5E1] pt-6"
      >
        <div className="space-y-2.5">
          <div className="text-[12.5px] font-bold text-slate-900">
            甲方（盖章）：{contract.customer}
          </div>
          <div className="text-slate-600">授权代表签字：_______________________</div>
          <div className="text-slate-500 tabular-nums">签章日期：______ 年 ____ 月 ____ 日</div>
        </div>

        <div className="relative space-y-2.5">
          <div className="text-[12.5px] font-bold text-slate-900">
            乙方（盖章）：{activeTemplate.companyName}
          </div>
          <div className="text-slate-600">
            授权代表签字：
            {remote ? sealSnapshot?.signerName || '_______________________' : contract.owner}
          </div>
          <div className="text-slate-500 tabular-nums">
            签章日期：{remote && !isStamped ? '______ 年 ____ 月 ____ 日' : formattedSealDateZh}
          </div>

          <AnimatePresence>
            {isStamped && sealSnapshot && (
              <motion.div
                initial={{ opacity: 0, scale: 1.35, rotate: -22 }}
                animate={{ opacity: 0.88, scale: 1, rotate: -10 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ type: 'spring', stiffness: 460, damping: 26 }}
                className="pointer-events-none absolute -top-2 right-2 mix-blend-multiply"
              >
                <ElectronicContractSealSvg
                  companyName={activeTemplate.companyName}
                  sealText={activeTemplate.sealText}
                  sealNo={sealSnapshot.sealNo || activeTemplate.sealCode}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* 电子签章验真页脚 */}
      {isStamped && sealSnapshot && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-[#CBD5E1] pt-3 text-[10.5px] text-slate-500 tabular-nums">
          <span className="inline-flex items-center gap-1 font-medium text-[#0F8A5F]">
            <ShieldCheck className="h-3.5 w-3.5" />
            电子签章已生效 · 印章编号 {sealSnapshot.sealNo}
          </span>
          <span className="font-mono text-slate-400">
            核验码 {sealSnapshot.verifyCode} · {formattedSealDateTime}
          </span>
        </div>
      )}
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!signing) onClose();
      }}
      title={isMobile ? contract.code : `${contract.code} · 制式电子合同`}
      subtitle={
        isMobile
          ? `${contract.customer} · ${formattedDateIso}`
          : `${contract.customer} · ${remote ? '创建日期' : '签订日期'} ${formattedDateIso}`
      }
      icon={<FileSignature className="h-4 w-4" />}
      badge={
        isStamped ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
            <ShieldCheck className="h-3 w-3" />
            已电子用印
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-amber-200/80">
            {remote && !saleApproved(contract) ? '待审批' : '待盖章'}
          </span>
        )
      }
      tone={isStamped ? 'emerald' : 'brand'}
      canvas
      maxWidthClass="max-w-4xl"
      footerLeft={
        isStamped && sealSnapshot ? (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 tabular-nums sm:gap-2 sm:text-[11.5px]">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
            <span>核验码 {sealSnapshot.verifyCode}</span>
            <span className="hidden text-slate-300 sm:inline">|</span>
            <span className="hidden sm:inline">
              {formattedSealDateTime} · {sealSnapshot.signerName}
            </span>
          </div>
        ) : (
          <span className="text-[11px] tabular-nums text-slate-500 sm:text-[11.5px]">
            共 {lineItems.length} 项 · 含税 ¥{amount.toLocaleString('zh-CN')}
          </span>
        )
      }
      footer={
        <div className="no-print flex w-full items-center gap-2 sm:w-auto sm:flex-wrap sm:justify-end">
          <button
            type="button"
            disabled={!canDownload}
            onClick={handlePrint}
            aria-label="打印合同"
            title="打印"
            className="oa-btn-ghost order-1 min-h-[38px] shrink-0 px-3 text-xs active:scale-[0.98] sm:order-2 sm:min-h-0"
          >
            <Printer className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">打印</span>
          </button>
          {isStamped && isRemotelyArchived ? (
            <span className="order-2 inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80 sm:order-1 sm:min-h-0 sm:flex-none">
              <ShieldCheck className="h-3.5 w-3.5" />
              电子用印已生效
            </span>
          ) : (
            <button
              type="button"
              disabled={signing || (remote && (!saleApproved(contract) || !lineItems.length))}
              aria-busy={signing}
              title={remote && contract.contractStageNode === '待审批' ? '合同审批通过后可用印' : undefined}
              onClick={handleToggleSign}
              className={`order-2 min-h-[38px] flex-1 justify-center whitespace-nowrap text-xs active:scale-[0.98] sm:order-1 sm:min-h-0 sm:flex-none ${
                isStamped
                  ? 'oa-btn-ghost border-rose-200 text-[#BE123C] hover:border-rose-300 hover:bg-rose-50/50'
                  : 'oa-btn-subtle'
              }`}
            >
              {signing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : isStamped ? (
                <Undo2 className="h-3.5 w-3.5" />
              ) : (
                <Stamp className="h-3.5 w-3.5" />
              )}
              {signing
                ? '用印中...'
                : isStamped
                ? isMobile
                  ? '撤回用印'
                  : '撤回电子用印'
                : isMobile
                ? '加盖电子章'
                : '加盖电子合同章'}
            </button>
          )}
          <button
            type="button"
            disabled={!canDownload || downloading || (remote && !isStamped)}
            aria-busy={downloading}
            title={remote && !isStamped && canDownload ? '完成用印后可下载' : undefined}
            onClick={handleDownloadPdf}
            className="oa-btn-brand order-3 min-h-[38px] flex-1 justify-center whitespace-nowrap text-xs active:scale-[0.98] sm:min-h-0 sm:flex-none"
          >
            {downloading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {!canDownload ? '无导出权限' : downloading ? '导出中...' : '下载 PDF'}
          </button>
        </div>
      }
    >
      {/* 顶部控制条（支持窄屏等比适应屏宽 / 原比例一键切换，打印时隐藏） */}
      <div className="no-print mb-2.5 flex flex-col gap-2 rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:mb-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2.5 sm:px-4 sm:py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="hidden shrink-0 font-medium text-slate-500 sm:inline">制式模板</span>
          {isRemotelyArchived ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#F3F6FA] px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-[#E2E8F0]">
              <Lock className="h-3 w-3 text-slate-400" />
              <span className="truncate">{activeTemplate.name}</span>
              <span className="text-[10.5px] font-normal text-slate-400">已锁定快照</span>
            </span>
          ) : (
            <div className="ax-segmented min-w-0 max-w-full flex w-full flex-nowrap overflow-x-auto sm:w-auto">
              {templates.map((tpl) => {
                const active = activeTemplate.id === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    disabled={signing}
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedTemplateId(tpl.id);
                      setTemplateType(tpl.templateType === 'service' ? 'service' : 'sales');
                    }}
                    className={`relative min-h-[30px] flex-1 whitespace-nowrap rounded-[6px] px-2.5 py-1 text-xs transition-colors sm:min-h-8 sm:flex-none ${
                      active ? 'font-semibold text-[#1D46B8]' : 'font-medium text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId={tplLayoutId}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="absolute inset-0 rounded-[6px] bg-white shadow-sm ring-1 ring-[#C7D8FE]"
                      />
                    )}
                    <span className="relative z-10">{tpl.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end sm:gap-3">
          <label className="inline-flex min-h-[30px] cursor-pointer select-none items-center gap-1.5 text-xs font-medium text-slate-600 sm:min-h-0">
            <input
              type="checkbox"
              disabled={signing || isRemotelyArchived}
              checked={includePerforation}
              onChange={(e) => {
                const checked = e.target.checked;
                setIncludePerforation(checked);
                if (sealSnapshot) {
                  const updated = { ...sealSnapshot, includePerforationSeal: checked };
                  setSealSnapshot(updated);
                  onSigned?.(updated);
                }
              }}
              className="h-3.5 w-3.5 rounded border-[#CBD5E1] text-[#2356D8] focus:ring-[#2356D8]"
            />
            <span>右侧骑缝章</span>
          </label>

          {needsScaling && (
            <div
              className="ax-segmented flex-nowrap"
              role="group"
              aria-label="纸面缩放比例"
            >
              {(
                [
                  { id: 'fit' as const, label: `适应屏宽 ${fitPercent}%`, Icon: Maximize2 },
                  { id: 'actual' as const, label: '原比例', Icon: ZoomIn },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = zoomMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setZoomMode(id)}
                    className={`relative inline-flex min-h-[30px] items-center gap-1 whitespace-nowrap rounded-[6px] px-2 py-1 text-[11px] transition-colors sm:min-h-8 sm:text-[11.5px] ${
                      active ? 'font-semibold text-[#1D46B8]' : 'font-medium text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId={zoomLayoutId}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="absolute inset-0 rounded-[6px] bg-white shadow-sm ring-1 ring-[#C7D8FE]"
                      />
                    )}
                    <Icon className="relative z-10 h-3 w-3 shrink-0" />
                    <span className="relative z-10 tabular-nums">{label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* A4 纸张自适应缩放 / 原比例平滑滚动预览容器 */}
      <div ref={viewportRef} className="w-full min-w-0">
        {needsScaling && zoomMode === 'actual' && (
          <div className="no-print mb-2 flex items-center justify-between gap-2 rounded-lg bg-[#EEF3FF] px-3 py-1.5 text-[11px] font-medium text-[#1D46B8]">
            <span className="inline-flex items-center gap-1.5">
              <MoveHorizontal className="h-3.5 w-3.5 shrink-0" />
              原比例 100% · 左右滑动查看
            </span>
            <button
              type="button"
              onClick={() => setZoomMode('fit')}
              className="shrink-0 font-semibold underline underline-offset-2"
            >
              回到全览
            </button>
          </div>
        )}

        <motion.div
          key={activeTemplate.id}
          initial={{ opacity: 0.85, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          {isFitScaled ? (
            <div
              data-a4-zoom-mode="fit"
              className="relative mx-auto overflow-hidden rounded-lg shadow-[0_14px_38px_-10px_rgba(15,23,42,0.11),0_2px_6px_rgba(15,23,42,0.05)]"
              style={{
                width: Math.floor(A4_BASE_WIDTH * fitScale),
                height: paperHeight > 0 ? Math.ceil(paperHeight * fitScale) : undefined,
              }}
            >
              {paperDocument}
            </div>
          ) : needsScaling ? (
            <div
              data-a4-zoom-mode="actual"
              tabIndex={0}
              role="region"
              aria-label="原比例合同预览"
              className="w-full overflow-x-auto overscroll-x-contain rounded-lg pb-1.5"
            >
              {paperDocument}
            </div>
          ) : (
            <div data-a4-zoom-mode="native">{paperDocument}</div>
          )}
        </motion.div>
      </div>
    </Modal>
  );
};
