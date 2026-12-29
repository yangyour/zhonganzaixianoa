import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Eraser,
  FileCheck2,
  Loader2,
  PackageCheck,
  PenTool,
  Phone,
  Printer,
  RefreshCw,
  Star,
  Undo2,
  Wrench,
} from 'lucide-react';
import { BrandLogoLockup } from '@/components/common/BrandCrest';
import { copyTextToClipboard } from '@/utils/clipboard';
import { BRAND_CONFIG } from '@/config/brand';
import { VendorLogo, isKnownVendor } from '@/components/common/VendorLogo';
import { API_MODE } from '@/services/http';
import {
  getPublicPortalDetail,
  submitPublicPortalAction,
  type PublicPortalDetail,
  type PublicPortalRatings,
  type PublicPortalReceipt,
  type PublicPortalScene,
} from '@/services/api/portalRenewUpgrade.api';

interface CustomerCollaborationPageProps {
  /** 可选外部直接传入 token（默认从路由 /p/:token 读取） */
  token?: string;
}

const PORTAL_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const SCENE_META: Record<
  PublicPortalScene,
  {
    label: string;
    actionLabel: string;
    doneTitle: string;
    needSignature: boolean;
    badgeCls: string;
    topBarCls: string;
    icon: React.ReactNode;
  }
> = {
  outbound_sign: {
    label: '到货电子签收',
    actionLabel: '确认收货并签字',
    doneTitle: '到货电子签收已生效',
    needSignature: true,
    badgeCls: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
    topBarCls: 'from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]',
    icon: <PackageCheck className="h-3.5 w-3.5" />,
  },
  pmp_accept: {
    label: 'PMP 终验确认',
    actionLabel: '确认终验并签字',
    doneTitle: '项目终验确认已归档',
    needSignature: true,
    badgeCls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200',
    topBarCls: 'from-[#10B981] to-[#0D9488]',
    icon: <ClipboardCheck className="h-3.5 w-3.5" />,
  },
  csat_review: {
    label: '服务满意度评价',
    actionLabel: '提交评价',
    doneTitle: '感谢您的服务反馈',
    needSignature: false,
    badgeCls: 'bg-amber-50 text-[#B45309] ring-amber-200',
    topBarCls: 'from-[#F59E0B] to-[#EA580C]',
    icon: <Star className="h-3.5 w-3.5" />,
  },
  asset_repair: {
    label: '扫码一键报修',
    actionLabel: '立即提交 400 报修',
    doneTitle: '400 报修工单已受理',
    needSignature: false,
    badgeCls: 'bg-rose-50 text-[#DC2626] ring-rose-200',
    topBarCls: 'from-[#F43F5E] to-[#BE123C]',
    icon: <Wrench className="h-3.5 w-3.5" />,
  },
};

const CSAT_DIMENSIONS: Array<{ key: keyof PublicPortalRatings; label: string }> = [
  { key: 'responseSpeed', label: '响应速度' },
  { key: 'techSkill', label: '技术专业度' },
  { key: 'serviceAttitude', label: '服务态度' },
  { key: 'deliveryQuality', label: '交付质量' },
  { key: 'overallValue', label: '综合价值' },
];

const CSAT_QUICK_TAGS = ['响应迅速', '技术专业', '交付规范', '沟通顺畅'] as const;

const FAULT_TYPES = ['设备宕机', '网络中断', '策略异常', '硬件告警', '巡检协助'] as const;

const DEMO_SCENE_TOKENS: Array<{ token: string; label: string }> = [
  { token: 'demo-sign', label: '到货签收' },
  { token: 'demo-pmp', label: '终验确认' },
  { token: 'demo-csat', label: '五维评价' },
  { token: 'demo-repair', label: '扫码报修' },
];

const SCORE_LABEL_MAP: Record<number, { text: string; cls: string }> = {
  1: { text: '待改进', cls: 'text-[#DC2626]' },
  2: { text: '偏低', cls: 'text-[#D97706]' },
  3: { text: '一般', cls: 'text-slate-500' },
  4: { text: '满意', cls: 'text-[#2356D8]' },
  5: { text: '非常满意', cls: 'text-[#0F8A5F]' },
};

interface StrokePoint {
  x: number;
  y: number;
  t: number;
}

function formatReceiptTime(raw: string): string {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleString('zh-CN', { hour12: false });
}

export const CustomerCollaborationPage: React.FC<CustomerCollaborationPageProps> = ({
  token: propToken,
}) => {
  const params = useParams<{ token?: string }>();
  const routeToken = propToken || params.token || 'demo-sign';

  const [activeToken, setActiveToken] = useState(routeToken);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [detail, setDetail] = useState<PublicPortalDetail | null>(null);
  const [receipt, setReceipt] = useState<PublicPortalReceipt | null>(null);

  const [phoneTail, setPhoneTail] = useState('');
  const [signerName, setSignerName] = useState('');
  const [remark, setRemark] = useState('');
  const [ratings, setRatings] = useState<PublicPortalRatings>({
    responseSpeed: 5,
    techSkill: 5,
    serviceAttitude: 5,
    deliveryQuality: 5,
    overallValue: 5,
  });
  const [hoverRatings, setHoverRatings] = useState<
    Partial<Record<keyof PublicPortalRatings, number>>
  >({});
  const [faultType, setFaultType] = useState<string>(FAULT_TYPES[0]);
  const [urgency, setUrgency] = useState<'一般' | '紧急' | '特急'>('紧急');
  const [faultDesc, setFaultDesc] = useState('');
  const [contactPhone, setContactPhone] = useState('');

  const [strokeCount, setStrokeCount] = useState(0);
  const [isDrawing, setIsDrawing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formErrorSeq, setFormErrorSeq] = useState(0);
  const [invalidField, setInvalidField] = useState<
    'phoneTail' | 'signerName' | 'signature' | 'faultDesc' | null
  >(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const signerInputRef = useRef<HTMLInputElement | null>(null);
  const phoneTailInputRef = useRef<HTMLInputElement | null>(null);
  const faultDescRef = useRef<HTMLTextAreaElement | null>(null);
  const drawingRef = useRef(false);
  const activePointer = useRef<number | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const strokesRef = useRef<StrokePoint[][]>([]);
  const currentStrokeRef = useRef<StrokePoint[]>([]);
  const canvasSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const copyTimerRef = useRef<number | null>(null);

  const hasStroke = strokeCount > 0;
  const sceneMeta = detail ? SCENE_META[detail.scene] : null;

  useEffect(() => {
    document.title = sceneMeta
      ? `${sceneMeta.label} · ${BRAND_CONFIG.shortName}`
      : `客户协同 · ${BRAND_CONFIG.shortName}`;
  }, [sceneMeta]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const copyText = useCallback(async (key: string, value: string) => {
    if (!value) return;
    const trigger = document.activeElement;
    const copied = await copyTextToClipboard(value);
    if (trigger instanceof HTMLElement && document.activeElement === document.body) trigger.focus({ preventScroll: true });
    setCopyFailed(!copied);
    setCopiedKey(copied ? key : null);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopyFailed(false);
      setCopiedKey((cur) => (cur === key ? null : cur));
    }, 1800);
  }, []);

  useEffect(() => {
    setActiveToken(routeToken);
  }, [routeToken]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    setDetail(null);
    setCopyFailed(false);
    setCopiedKey(null);
    setHoverRatings({});
    drawingRef.current = false;
    activePointer.current = null;
    setRemark('');
    setPhoneTail('');
    setContactPhone('');
    setFaultDesc('');
    setFormError(null);
    setInvalidField(null);
    setReceipt(null);
    setIsDrawing(false);
    strokesRef.current = [];
    currentStrokeRef.current = [];
    setStrokeCount(0);

    getPublicPortalDetail(activeToken, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setDetail(res.data);
        setSignerName(res.data.contactName || '');
        if (res.data.status === 'completed' && res.data.receipt) {
          setReceipt(res.data.receipt);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setLoadError(err instanceof Error ? err.message : '协同链接无效或已过期');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [activeToken, reloadNonce]);

  const drawStrokeSegment = (
    ctx: CanvasRenderingContext2D,
    p0: StrokePoint,
    p1: StrokePoint,
    p2: StrokePoint
  ) => {
    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const dt = Math.max(1, p2.t - p1.t);
    const velocity = dist / dt;
    const width = Math.max(1.7, Math.min(2.9, 2.75 - velocity * 0.55));
    const mid1X = (p0.x + p1.x) / 2;
    const mid1Y = (p0.y + p1.y) / 2;
    const mid2X = (p1.x + p2.x) / 2;
    const mid2Y = (p1.y + p2.y) / 2;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(mid1X, mid1Y);
    ctx.quadraticCurveTo(p1.x, p1.y, mid2X, mid2Y);
    ctx.stroke();
  };

  const redrawAllStrokes = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0F172A';

    for (const stroke of strokesRef.current) {
      if (stroke.length === 0) continue;
      if (stroke.length === 1) {
        ctx.beginPath();
        ctx.arc(stroke[0].x, stroke[0].y, 1.3, 0, Math.PI * 2);
        ctx.fillStyle = '#0F172A';
        ctx.fill();
        continue;
      }
      if (stroke.length === 2) {
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.moveTo(stroke[0].x, stroke[0].y);
        ctx.lineTo(stroke[1].x, stroke[1].y);
        ctx.stroke();
        continue;
      }
      for (let i = 2; i < stroke.length; i++) {
        drawStrokeSegment(ctx, stroke[i - 2], stroke[i - 1], stroke[i]);
      }
    }
  }, []);

  const syncCanvasResolution = useCallback(
    (force = false) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nextW = Math.round(rect.width);
      const nextH = Math.round(rect.height);
      if (!force && canvasSizeRef.current.w === nextW && canvasSizeRef.current.h === nextH) {
        return;
      }
      const prevW = canvasSizeRef.current.w;
      const prevH = canvasSizeRef.current.h;
      if (
        prevW > 0 &&
        prevH > 0 &&
        (prevW !== nextW || prevH !== nextH) &&
        strokesRef.current.length > 0
      ) {
        const sx = nextW / prevW;
        const sy = nextH / prevH;
        strokesRef.current = strokesRef.current.map((s) =>
          s.map((pt) => ({ x: pt.x * sx, y: pt.y * sy, t: pt.t }))
        );
      }
      if (drawingRef.current) currentStrokeRef.current = strokesRef.current[strokesRef.current.length - 1] || [];
      canvasSizeRef.current = { w: nextW, h: nextH };
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.round(nextW * dpr);
      canvas.height = Math.round(nextH * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2.3;
      redrawAllStrokes();
    },
    [redrawAllStrokes]
  );

  useEffect(() => {
    if (!detail || receipt) return;
    if (!SCENE_META[detail.scene].needSignature) return;
    const id = window.requestAnimationFrame(() => syncCanvasResolution(true));
    const onResize = () => syncCanvasResolution(false);
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(id);
      window.removeEventListener('resize', onResize);
    };
  }, [detail, receipt, syncCanvasResolution]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      t: e.timeStamp || performance.now(),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (submitting || drawingRef.current || !e.isPrimary || (e.button !== 0 && e.pointerType === 'mouse')) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointer.current = e.pointerId;
    const pt = getCanvasPoint(e);
    drawingRef.current = true;
    setIsDrawing(true);
    currentStrokeRef.current = [pt];
    strokesRef.current.push(currentStrokeRef.current);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.3, 0, Math.PI * 2);
      ctx.fillStyle = '#0F172A';
      ctx.fill();
    }
    setStrokeCount(strokesRef.current.length);
    setFormError(null);
    if (invalidField === 'signature') setInvalidField(null);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || activePointer.current !== e.pointerId) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    e.preventDefault();
    const stroke = currentStrokeRef.current;
    const pt = getCanvasPoint(e);
    const last = stroke[stroke.length - 1];
    if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 1.2) return;
    stroke.push(pt);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      if (stroke.length === 2) {
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.moveTo(stroke[0].x, stroke[0].y);
        ctx.lineTo(stroke[1].x, stroke[1].y);
        ctx.stroke();
      } else if (stroke.length >= 3) {
        drawStrokeSegment(ctx, stroke[stroke.length - 3], stroke[stroke.length - 2], pt);
      }
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.pointerId !== activePointer.current) return;
    activePointer.current = null;
    drawingRef.current = false;
    setIsDrawing(false);
    currentStrokeRef.current = [];
  };

  const undoSignature = () => {
    if (strokesRef.current.length === 0) return;
    strokesRef.current.pop();
    setStrokeCount(strokesRef.current.length);
    redrawAllStrokes();
  };

  const clearSignature = () => {
    strokesRef.current = [];
    currentStrokeRef.current = [];
    setStrokeCount(0);
    redrawAllStrokes();
  };

  const avgRatingNum = useMemo(() => {
    const sum =
      ratings.responseSpeed +
      ratings.techSkill +
      ratings.serviceAttitude +
      ratings.deliveryQuality +
      ratings.overallValue;
    return sum / 5;
  }, [ratings]);

  const avgRating = avgRatingNum.toFixed(1);

  const outboundTotalQty = useMemo(
    () => (detail?.items || []).reduce((sum, item) => sum + (Number(item.qty) || 0), 0),
    [detail?.items]
  );

  const toggleQuickPraiseTag = (tag: string) => {
    setRemark((prev) => {
      const tokens = prev
        .split(/[，,、\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      if (tokens.includes(tag)) {
        return tokens.filter((t) => t !== tag).join('，');
      }
      return prev.trim() ? `${prev.trim()}，${tag}` : tag;
    });
  };

  const raiseValidationError = (
    field: 'phoneTail' | 'signerName' | 'signature' | 'faultDesc',
    msg: string
  ) => {
    setInvalidField(field);
    setFormError(msg);
    setFormErrorSeq((s) => s + 1);
    if (field === 'signerName') signerInputRef.current?.focus();
    else if (field === 'phoneTail') phoneTailInputRef.current?.focus();
    else if (field === 'faultDesc') faultDescRef.current?.focus();
    else if (field === 'signature') canvasRef.current?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || submitting || drawingRef.current) return;
    const meta = SCENE_META[detail.scene];

    if (detail.requirePhoneTail && !/^\d{4}$/.test(phoneTail.trim())) {
      raiseValidationError('phoneTail', '请输入联系人手机后 4 位数字');
      return;
    }
    if (!signerName.trim()) {
      raiseValidationError(
        'signerName',
        detail.scene === 'asset_repair' ? '请填写报修联系人姓名' : '请填写确认人姓名'
      );
      return;
    }
    if (meta.needSignature && !hasStroke) {
      raiseValidationError('signature', '请在签字区内手写签名后再提交');
      return;
    }
    if (detail.scene === 'asset_repair' && !faultDesc.trim()) {
      raiseValidationError('faultDesc', '请简述设备故障现象，便于工程师快速响应');
      return;
    }

    const signatureDataUrl =
      meta.needSignature && canvasRef.current ? canvasRef.current.toDataURL('image/png') : undefined;

    setSubmitting(true);
    setFormError(null);
    setInvalidField(null);
    try {
      const res = await submitPublicPortalAction(activeToken, {
        phoneTail: detail.requirePhoneTail ? phoneTail.trim() : undefined,
        signerName: signerName.trim(),
        signatureDataUrl,
        remark: remark.trim() || undefined,
        ratings: detail.scene === 'csat_review' ? ratings : undefined,
        faultType: detail.scene === 'asset_repair' ? faultType : undefined,
        faultDesc: detail.scene === 'asset_repair' ? faultDesc.trim() : undefined,
        urgency: detail.scene === 'asset_repair' ? urgency : undefined,
        contactPhone:
          detail.scene === 'asset_repair' ? contactPhone.trim() || undefined : undefined,
      });
      setReceipt(res.data);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '提交失败，请重试');
      setFormErrorSeq((s) => s + 1);
    } finally {
      setSubmitting(false);
    }
  };

  const phoneTailValid = /^\d{4}$/.test(phoneTail.trim());

  return (
    <div className="relative min-h-dvh overflow-x-clip bg-[#F7F9FC] text-slate-900 print:bg-white">
      <div
        aria-hidden="true"
        className="oa-blueprint-grid pointer-events-none absolute inset-x-0 top-0 h-60 opacity-65 print:hidden"
      />

      {copyFailed && (
        <div role="alert" className="fixed inset-x-0 top-14 z-30 mx-auto w-fit rounded-lg bg-slate-900 px-4 py-2 text-xs text-white print:hidden">
          复制失败，请手动复制
        </div>
      )}

      {/* 极简商务蓝铂顶部品牌栏 */}
      <header className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-[#F3F6FA]/95 backdrop-blur-md print:static print:border-slate-200 print:bg-white">
        <div className="mx-auto flex h-12 max-w-[560px] items-center justify-between gap-3 px-4 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandLogoLockup size="sm" />
            <span className="h-3.5 w-px shrink-0 bg-[#CBD5E1]" aria-hidden="true" />
            <span className="truncate text-xs font-medium text-slate-500">客户协同</span>
          </div>
          {sceneMeta && (
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${sceneMeta.badgeCls}`}
            >
              {sceneMeta.icon}
              {sceneMeta.label}
            </span>
          )}
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-[560px] px-3.5 pb-12 pt-4 sm:px-5 sm:pb-16 sm:pt-6 print:max-w-none print:p-4">
        {/* 非 remote 模式下的演示场景切换条（remote 模式绝对隐藏） */}
        {API_MODE !== 'remote' && activeToken.startsWith('demo-') && (
          <div className="ax-segmented mb-3.5 flex w-full items-center gap-1 !rounded-xl !p-1 print:hidden">
            {DEMO_SCENE_TOKENS.map((item) => {
              const active = activeToken === item.token;
              return (
                <button
                  key={item.token}
                  type="button"
                  disabled={submitting}
                  aria-pressed={item.token === activeToken}
                  onClick={() => setActiveToken(item.token)}
                  className={`relative flex-1 rounded-lg py-1.5 text-[11.5px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/35 ${
                    active ? 'text-[#1D46B8]' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="portal-demo-scene-pill"
                      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                      className="absolute inset-0 rounded-lg border border-[#D4DFEE] bg-white shadow-xs"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {loading ? (
          <div className="space-y-3.5" aria-busy="true" aria-label="正在加载单据">
            <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white">
              <div className="border-b border-[#EDF2F7] px-4 py-4 sm:px-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="oa-skeleton h-5 w-3/5 rounded-md" />
                  <div className="oa-skeleton h-5 w-16 rounded-full" />
                </div>
                <div className="mt-2.5 flex gap-3">
                  <div className="oa-skeleton h-3.5 w-32 rounded" />
                  <div className="oa-skeleton h-3.5 w-24 rounded" />
                </div>
              </div>
              <div className="divide-y divide-[#EDF2F7] px-4 sm:px-5">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="flex items-center justify-between gap-3 py-3.5">
                    <div className="flex-1 space-y-1.5">
                      <div className="oa-skeleton h-4 w-2/3 rounded" />
                      <div className="oa-skeleton h-3 w-1/3 rounded" />
                    </div>
                    <div className="oa-skeleton h-5 w-12 rounded-md" />
                  </div>
                ))}
              </div>
            </div>
            <div className="space-y-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="oa-skeleton h-10 rounded-xl" />
                <div className="oa-skeleton h-10 rounded-xl" />
              </div>
              <div className="oa-skeleton h-36 rounded-xl" />
              <div className="oa-skeleton h-11 rounded-xl" />
            </div>
          </div>
        ) : loadError || !detail || !sceneMeta ? (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: PORTAL_EASE }}
            className="relative overflow-hidden rounded-2xl border border-[#DCE4F0] bg-white px-5 py-12 text-center shadow-[0_8px_28px_-12px_rgba(15,23,42,0.08)]"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r from-[#F43F5E] via-[#E11D48] to-[#BE123C]"
            />
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-[#DC2626] ring-1 ring-inset ring-rose-200/80">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div className="mt-3.5 text-[15px] font-bold text-slate-900">链接不可用</div>
            <div className="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-slate-500">
              {loadError || '该协同凭证已失效，请联系专属客户经理重新获取二维码。'}
            </div>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="oa-btn-ghost mt-5 h-9 px-4 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>重新加载</span>
            </button>
          </motion.div>
        ) : (
          <AnimatePresence mode="wait">
            {receipt ? (
              /* 电子回执凭证卡片 */
              <motion.section
                key="receipt"
                role="region"
                aria-label="电子回执"
                aria-live="polite"
                tabIndex={-1}
                onAnimationComplete={() => {
                  const receiptPanel = document.getElementById('portal-receipt');
                  if (receiptPanel && document.activeElement === document.body) receiptPanel.focus();
                }}
                id="portal-receipt"
                initial={{ opacity: 0, scale: 0.98, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.26, ease: PORTAL_EASE }}
                className="relative overflow-hidden rounded-2xl border border-[#CBE4D8] bg-white shadow-[0_14px_38px_-12px_rgba(15,23,42,0.09),inset_0_1px_0_#FFFFFF] print:rounded-xl print:border-slate-300 print:shadow-none"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r from-[#10B981] via-[#0F8A5F] to-[#0D9488]"
                />
                <div className="border-b border-emerald-100/90 bg-gradient-to-r from-[#ECFDF5] via-[#F4FDF9] to-white px-4 py-4 sm:px-5 sm:py-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3.5">
                      <div className="relative flex h-11 w-11 shrink-0 items-center justify-center">
                        <span
                          aria-hidden="true"
                          className="oa-pulse-ring pointer-events-none absolute inset-0 rounded-full bg-emerald-400/30 print:hidden"
                        />
                        <motion.span
                          initial={{ scale: 0.65, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ type: 'spring', stiffness: 460, damping: 26 }}
                          className="relative z-10 flex h-10 w-10 items-center justify-center rounded-full bg-[#0F8A5F] text-white shadow-[0_4px_12px_rgba(15,138,95,0.28)]"
                        >
                          <CheckCircle2 className="h-5 w-5" />
                        </motion.span>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[15.5px] font-bold tracking-tight text-slate-900">
                          {sceneMeta.doneTitle}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11.5px] font-semibold text-[#0F8A5F] tabular-nums">
                            回执号 <span className="break-all">{receipt.receiptNo}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => copyText('receiptNo', receipt.receiptNo)}
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-200/90 bg-white px-1.5 py-0.5 text-[10.5px] font-medium text-[#0F8A5F] transition hover:bg-emerald-50 active:scale-[0.97] print:hidden"
                          >
                            {copiedKey === 'receiptNo' ? (
                              <>
                                <Check className="h-2.5 w-2.5" />
                                已复制
                              </>
                            ) : (
                              <>
                                <Copy className="h-2.5 w-2.5" />
                                复制
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="divide-y divide-[#EDF2F7] px-4 py-1 text-xs sm:px-5">
                  <div className="flex items-start justify-between gap-4 py-3">
                    <span className="shrink-0 text-slate-400">客户名称</span>
                    <span className="min-w-0 break-words text-right font-semibold text-slate-900">
                      {receipt.customerName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-3">
                    <span className="shrink-0 text-slate-400">业务单号</span>
                    <span className="min-w-0 break-all text-right font-mono font-semibold text-slate-800 tabular-nums">
                      {receipt.bizNo}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-3">
                    <span className="shrink-0 text-slate-400">确认人</span>
                    <span className="font-semibold text-slate-900">{receipt.signerName}</span>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-3">
                    <span className="shrink-0 text-slate-400">生效时间</span>
                    <span className="font-mono text-slate-700 tabular-nums">
                      {formatReceiptTime(receipt.signedAt)}
                    </span>
                  </div>
                  {receipt.ticketNo && (
                    <div className="flex items-center justify-between gap-4 py-3">
                      <span className="shrink-0 text-slate-400">400 工单号</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-[#2356D8] tabular-nums">
                          {receipt.ticketNo}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyText('ticketNo', receipt.ticketNo!)}
                          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-[#2356D8] hover:bg-[#EEF3FF] print:hidden"
                        >
                          {copiedKey === 'ticketNo' ? (
                            <Check className="h-3 w-3 text-[#0F8A5F]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                  {receipt.avgScore !== undefined && (
                    <div className="flex items-center justify-between gap-4 py-3">
                      <span className="shrink-0 text-slate-400">综合评分</span>
                      <span className="inline-flex items-center gap-1 font-bold text-[#B45309] tabular-nums">
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                        {receipt.avgScore.toFixed(1)} / 5.0
                      </span>
                    </div>
                  )}
                  <div className="py-3">
                    <div className="text-slate-400">回执摘要</div>
                    <div className="mt-1 break-words font-medium leading-relaxed text-slate-700">
                      {receipt.summary}
                    </div>
                  </div>
                  {receipt.signatureDataUrl && (
                    <div className="py-3.5">
                      <div className="mb-2 text-slate-400">手写签字存证</div>
                      <img
                        src={receipt.signatureDataUrl}
                        alt="客户手写签字"
                        className="h-24 w-full rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] object-contain p-2"
                      />
                    </div>
                  )}
                </div>

                <div className="border-t border-[#EDF2F7] bg-[#FAFBFD] px-4 py-3.5 sm:px-5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <FileCheck2 className="h-3.5 w-3.5 text-[#0F8A5F]" />
                      <span>回执校验码</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText('verifyHash', receipt.verifyHash)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#DCE4F0] bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-[#93B4FD] hover:text-[#2356D8] active:scale-[0.97] print:hidden"
                    >
                      {copiedKey === 'verifyHash' ? (
                        <>
                          <Check className="h-3 w-3 text-[#0F8A5F]" />
                          <span className="text-[#0F8A5F]">已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>复制校验码</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="mt-1.5 break-all font-mono text-[11px] leading-relaxed text-slate-600 tabular-nums">
                    {receipt.verifyHash}
                  </div>
                  <div className="mt-3.5 flex items-center justify-end border-t border-[#EDF2F7] pt-3 print:hidden">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="oa-btn-ghost h-9 px-3.5 text-xs"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>打印 / 保存电子凭证</span>
                    </button>
                  </div>
                </div>
              </motion.section>
            ) : (
              /* 待确认协同表单 */
              <motion.form
                key={`form-${detail.scene}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: PORTAL_EASE }}
                onSubmit={handleSubmit}
                className="space-y-3.5"
                noValidate
              >
                {/* 业务单据主体单层白卡 */}
                <section className="relative overflow-hidden rounded-2xl border border-[#DCE4F0] bg-white shadow-[0_2px_8px_-2px_rgba(15,23,42,0.05),inset_0_1px_0_#FFFFFF]">
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r ${sceneMeta.topBarCls}`}
                  />
                  <div className="border-b border-[#EDF2F7] px-4 py-3.5 sm:px-5 sm:py-4">
                    <div className="flex items-start justify-between gap-2.5">
                      <h2 className="min-w-0 break-words text-[15px] font-bold leading-snug text-slate-900 sm:text-[16px]">
                        {detail.title}
                      </h2>
                      {detail.vendor && isKnownVendor(detail.vendor) && (
                        <div className="shrink-0 pt-0.5">
                          <VendorLogo brand={detail.vendor} size="xs" variant="pill" />
                        </div>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-slate-500">
                      <span className="break-words font-medium text-slate-700">
                        {detail.customerName}
                      </span>
                      <span className="font-mono text-slate-400 tabular-nums">{detail.bizNo}</span>
                    </div>
                  </div>

                  {/* 场景 1: 到货设备清单 */}
                  {detail.scene === 'outbound_sign' && detail.items && detail.items.length > 0 && (
                    <>
                      <div className="divide-y divide-[#EDF2F7] px-4 sm:px-5">
                        {detail.items.map((item, idx) => (
                          <div
                            key={`${item.name}-${idx}`}
                            className="flex items-start justify-between gap-3 py-3 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="break-words font-semibold text-slate-900">
                                {item.name}
                              </div>
                              {(item.model || item.snCode) && (
                                <div className="mt-0.5 flex flex-wrap gap-x-2.5 gap-y-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                                  {item.model && <span className="break-all">{item.model}</span>}
                                  {item.snCode && (
                                    <span className="break-all">SN {item.snCode}</span>
                                  )}
                                </div>
                              )}
                            </div>
                            <span className="shrink-0 rounded-md bg-[#EEF3FF] px-2 py-0.5 font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/70 tabular-nums">
                              {item.qty} {item.unit || '套'}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="flex items-center justify-between border-t border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2.5 text-[11.5px] tabular-nums sm:px-5">
                        <span className="text-slate-500">共 {detail.items.length} 项到货明细</span>
                        <span className="font-semibold text-slate-800">
                          合计 {outboundTotalQty} 件
                        </span>
                      </div>
                    </>
                  )}

                  {/* 场景 2: PMP 交付里程碑核对 */}
                  {detail.scene === 'pmp_accept' && detail.milestones && (
                    <>
                      <div className="divide-y divide-[#EDF2F7] px-4 sm:px-5">
                        {detail.milestones.map((m, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between gap-3 py-3 text-xs"
                          >
                            <span className="flex min-w-0 items-center gap-2 font-medium text-slate-800">
                              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0F8A5F]" />
                              <span className="break-words">{m.label}</span>
                            </span>
                            <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                              {m.completedAt || '已完成'}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="flex items-center justify-between border-t border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2.5 text-[11.5px] tabular-nums sm:px-5">
                        <span className="text-slate-500">交付核对进度</span>
                        <span className="font-semibold text-[#0F8A5F]">
                          {detail.milestones.length} / {detail.milestones.length} 项已齐备
                        </span>
                      </div>
                    </>
                  )}

                  {/* 场景 3: 五维满意度打分 */}
                  {detail.scene === 'csat_review' && (
                    <div className="divide-y divide-[#EDF2F7] px-4 py-1 sm:px-5">
                      <div className="flex items-center justify-between gap-3 py-3 text-xs">
                        <div>
                          <div className="font-semibold text-slate-800">综合服务评分</div>
                          <div className="mt-1 h-1.5 w-28 overflow-hidden rounded-full bg-[#EDF2F7]">
                            <motion.div
                              className="h-full rounded-full bg-gradient-to-r from-[#D97706] to-[#F59E0B]"
                              initial={false}
                              animate={{ width: `${(avgRatingNum / 5) * 100}%` }}
                              transition={{ duration: 0.22, ease: PORTAL_EASE }}
                            />
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="text-xl font-bold tracking-tight text-[#B45309] tabular-nums">
                            {avgRating}
                          </span>
                          <span className="ml-1 text-xs font-medium text-slate-400 tabular-nums">
                            / 5.0
                          </span>
                        </div>
                      </div>
                      {CSAT_DIMENSIONS.map((dim) => {
                        const score = ratings[dim.key];
                        const previewScore = hoverRatings[dim.key] ?? score;
                        const labelMeta = SCORE_LABEL_MAP[previewScore] || SCORE_LABEL_MAP[5];
                        return (
                          <div
                            key={dim.key}
                            className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-medium text-slate-700">{dim.label}</span>
                              <span
                                className={`ml-2 text-[11px] font-semibold transition-colors ${labelMeta.cls}`}
                              >
                                {labelMeta.text}
                              </span>
                            </div>
                            <div
                              role="group" aria-label={dim.label}
                              className="flex shrink-0 items-center gap-0.5"
                              onMouseLeave={() =>
                                setHoverRatings((prev) => ({ ...prev, [dim.key]: undefined }))
                              }
                            >
                              {[1, 2, 3, 4, 5].map((starVal) => {
                                const filled = starVal <= previewScore;
                                return (
                                  <motion.button
                                    key={starVal}
                                    type="button"
                                    whileHover={{ scale: 1.14 }}
                                    whileTap={{ scale: 0.86 }}
                                    transition={{ duration: 0.14 }}
                                    aria-label={`${dim.label} ${starVal} 分`}
                                    disabled={submitting}
                                    aria-pressed={starVal === score}
                                    onKeyDown={(event) => {
                                      const values: Record<string, number> = {
                                        ArrowLeft: starVal - 1, ArrowRight: starVal + 1, Home: 1, End: 5,
                                      };
                                      const next = values[event.key];
                                      if (!next) return;
                                      event.preventDefault();
                                      if (next < 1 || next > 5) return;
                                      event.currentTarget.parentElement?.querySelectorAll('button')[next - 1]?.focus();
                                      setRatings((prev) => ({ ...prev, [dim.key]: next }));
                                      setHoverRatings((prev) => ({ ...prev, [dim.key]: undefined }));
                                    }}
                                    onMouseEnter={() =>
                                      setHoverRatings((prev) => ({ ...prev, [dim.key]: starVal }))
                                    }
                                    onClick={() =>
                                      setRatings((prev) => ({ ...prev, [dim.key]: starVal }))
                                    }
                                    className="flex h-9 w-9 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/35"
                                  >
                                    <Star
                                      className={`h-5 w-5 transition-colors duration-150 ${
                                        filled
                                          ? 'fill-amber-400 text-amber-500'
                                          : 'text-slate-300 hover:text-amber-300'
                                      }`}
                                    />
                                  </motion.button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* 场景 4: 设备扫码报修 */}
                  {detail.scene === 'asset_repair' && (
                    <div className="space-y-3.5 px-4 py-3.5 text-xs sm:px-5 sm:py-4">
                      {detail.snCode && (
                        <div className="flex items-center justify-between gap-3 border-b border-[#EDF2F7] pb-3">
                          <span className="shrink-0 text-slate-400">设备序列号 SN</span>
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate font-mono font-semibold text-slate-900 tabular-nums">
                              {detail.snCode}
                            </span>
                            <button
                              type="button"
                              onClick={() => copyText('snCode', detail.snCode!)}
                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
                              aria-label="复制设备序列号"
                            >
                              {copiedKey === 'snCode' ? (
                                <Check className="h-3.5 w-3.5 text-[#0F8A5F]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      )}
                      <div>
                        <div className="mb-1.5 font-medium text-slate-600">故障类型</div>
                        <div className="flex flex-wrap gap-1.5">
                          {FAULT_TYPES.map((ft) => (
                            <button
                              key={ft}
                              type="button"
                              disabled={submitting} aria-pressed={faultType === ft} onClick={() => setFaultType(ft)}
                              className={`h-8 rounded-full px-3 text-xs font-medium transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/35 ${
                                faultType === ft
                                  ? 'bg-[#2356D8] text-white shadow-[0_2px_6px_rgba(35,86,216,0.22)]'
                                  : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E8EEF7] hover:text-slate-900'
                              }`}
                            >
                              {ft}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="mb-1.5 font-medium text-slate-600">紧急程度</div>
                        <div className="grid grid-cols-3 gap-2">
                          {(['一般', '紧急', '特急'] as const).map((lvl) => (
                            <button
                              key={lvl}
                              type="button"
                              disabled={submitting} aria-pressed={urgency === lvl} onClick={() => setUrgency(lvl)}
                              className={`h-9 rounded-xl border text-xs font-semibold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/35 ${
                                urgency === lvl
                                  ? lvl === '特急'
                                    ? 'border-rose-300 bg-rose-50 text-[#DC2626]'
                                    : lvl === '紧急'
                                    ? 'border-amber-300 bg-amber-50 text-[#B45309]'
                                    : 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8]'
                                  : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-[#CBD5E1] hover:bg-[#FAFBFD]'
                              }`}
                            >
                              {lvl}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="mb-1.5 flex items-center justify-between">
                          <label htmlFor="portal-fault-desc" className="font-medium text-slate-600">
                            故障现象描述 *
                          </label>
                          <span className="font-mono text-[10.5px] text-slate-400 tabular-nums">
                            {faultDesc.length}/300
                          </span>
                        </div>
                        <textarea
                          ref={faultDescRef}
                          id="portal-fault-desc" disabled={submitting} aria-required="true" aria-invalid={invalidField === 'faultDesc'}
                          rows={3}
                          maxLength={300}
                          value={faultDesc}
                          onChange={(e) => {
                            setFaultDesc(e.target.value);
                            if (invalidField === 'faultDesc') {
                              setInvalidField(null);
                              setFormError(null);
                            }
                          }}
                          placeholder="如：主备切换告警、部分网段无法访问，附报错信息更佳"
                          className={`oa-input rounded-xl py-2.5 text-xs leading-relaxed ${
                            invalidField === 'faultDesc' ? 'oa-input-error' : ''
                          }`}
                        />
                      </div>
                    </div>
                  )}
                </section>

                {/* 身份校验 + 手写签字板 */}
                <section className="space-y-4 rounded-2xl border border-[#DCE4F0] bg-white p-4 shadow-[0_2px_8px_-2px_rgba(15,23,42,0.05),inset_0_1px_0_#FFFFFF] sm:p-5">
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="portal-signer-name"
                        className="mb-1.5 block text-xs font-medium text-slate-600"
                      >
                        {detail.scene === 'asset_repair' ? '报修人姓名 *' : '确认人姓名 *'}
                      </label>
                      <input
                        ref={signerInputRef}
                        id="portal-signer-name" disabled={submitting} aria-required="true" aria-invalid={invalidField === 'signerName'}
                        value={signerName}
                        onChange={(e) => {
                          setSignerName(e.target.value);
                          if (invalidField === 'signerName') {
                            setInvalidField(null);
                            setFormError(null);
                          }
                        }}
                        placeholder="请输入真实姓名"
                        className={`oa-input h-10 rounded-xl text-sm ${
                          invalidField === 'signerName' ? 'oa-input-error' : ''
                        }`}
                      />
                    </div>

                    {detail.requirePhoneTail ? (
                      <div>
                        <label
                          htmlFor="portal-phone-tail"
                          className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-slate-600"
                        >
                          <span>手机后 4 位核验 *</span>
                          {detail.phoneTailHint && (
                            <span className="truncate font-mono text-[11px] text-slate-400 tabular-nums">
                              {detail.phoneTailHint}
                            </span>
                          )}
                        </label>
                        <div className="relative">
                          <input
                            ref={phoneTailInputRef}
                            id="portal-phone-tail" disabled={submitting} aria-required="true" aria-invalid={invalidField === 'phoneTail'}
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={4}
                            value={phoneTail}
                            onChange={(e) => {
                              setPhoneTail(e.target.value.replace(/\D/g, '').slice(0, 4));
                              if (invalidField === 'phoneTail') {
                                setInvalidField(null);
                                setFormError(null);
                              }
                            }}
                            placeholder="输入 4 位尾号"
                            className={`oa-input h-10 rounded-xl pl-3 pr-9 font-mono text-sm tracking-[0.28em] tabular-nums placeholder:tracking-normal ${
                              invalidField === 'phoneTail'
                                ? 'oa-input-error'
                                : phoneTailValid
                                ? '!border-emerald-300 !bg-emerald-50/20'
                                : ''
                            }`}
                          />
                          <AnimatePresence>
                            {phoneTailValid && (
                              <motion.span
                                initial={{ opacity: 0, scale: 0.7 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.7 }}
                                transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                                aria-hidden="true"
                                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#0F8A5F]"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                              </motion.span>
                            )}
                          </AnimatePresence>
                        </div>
                      </div>
                    ) : detail.scene === 'asset_repair' ? (
                      <div>
                        <label
                          htmlFor="portal-contact-phone"
                          className="mb-1.5 flex items-center gap-1 text-xs font-medium text-slate-600"
                        >
                          <Phone className="h-3 w-3 text-slate-400" />
                          联系电话
                        </label>
                        <input
                          id="portal-contact-phone" disabled={submitting}
                          type="tel"
                          value={contactPhone}
                          onChange={(e) => setContactPhone(e.target.value)}
                          placeholder="便于工程师回电确认"
                          className="oa-input h-10 rounded-xl font-mono text-sm tabular-nums placeholder:font-sans"
                        />
                      </div>
                    ) : null}
                  </div>

                  {sceneMeta.needSignature && (
                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                          <PenTool className="h-3.5 w-3.5 text-[#2356D8]" />
                          <span>手写签名区 *</span>
                          <AnimatePresence>
                            {hasStroke && (
                              <motion.span
                                initial={{ opacity: 0, scale: 0.8 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.8 }}
                                transition={{ type: 'spring', stiffness: 500, damping: 28 }}
                                className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80"
                              >
                                已落笔
                              </motion.span>
                            )}
                          </AnimatePresence>
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={!hasStroke || submitting || isDrawing}
                            onClick={undoSignature}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-[#F3F6FA] hover:text-slate-900 disabled:opacity-35"
                          >
                            <Undo2 className="h-3 w-3" />
                            撤销
                          </button>
                          <button
                            type="button"
                            disabled={!hasStroke || submitting || isDrawing}
                            onClick={clearSignature}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-[#F3F6FA] hover:text-slate-900 disabled:opacity-35"
                          >
                            <Eraser className="h-3 w-3" />
                            重写
                          </button>
                        </div>
                      </div>
                      <div
                        className={`relative overflow-hidden rounded-xl border transition-all duration-150 ${
                          invalidField === 'signature'
                            ? 'border-dashed border-[#DC2626] bg-rose-50/25'
                            : isDrawing
                            ? 'border-[#2356D8] bg-white shadow-[0_0_0_3px_rgba(35,86,216,0.11)]'
                            : hasStroke
                            ? 'border-[#93B4FD] bg-white'
                            : 'border-dashed border-[#94A3B8] bg-[#FAFBFD]'
                        }`}
                      >
                        {/* 四角精工裁切标尺线 */}
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute left-2.5 top-2.5 h-2.5 w-2.5 border-l border-t border-slate-300/80"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute right-2.5 top-2.5 h-2.5 w-2.5 border-r border-t border-slate-300/80"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute bottom-2.5 left-2.5 h-2.5 w-2.5 border-b border-l border-slate-300/80"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute bottom-2.5 right-2.5 h-2.5 w-2.5 border-b border-r border-slate-300/80"
                        />
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-5 bottom-6 border-b border-dashed border-slate-200/90"
                        />
                        <canvas
                          ref={canvasRef}
                          aria-label="手写签名区"
                          aria-invalid={invalidField === 'signature'}
                          tabIndex={-1}
                          onLostPointerCapture={handlePointerUp}
                          onPointerDown={handlePointerDown}
                          onPointerMove={handlePointerMove}
                          onPointerUp={handlePointerUp}
                          onPointerCancel={handlePointerUp}
                          className="block h-44 w-full cursor-crosshair select-none touch-none sm:h-40"
                        />
                        <AnimatePresence>
                          {!hasStroke && (
                            <motion.div
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0, scale: 0.97 }}
                              transition={{ duration: 0.18, ease: PORTAL_EASE }}
                              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-slate-400"
                            >
                              <PenTool className="h-4 w-4 text-slate-300" />
                              <span className="text-xs">请在此区域手写签名</span>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>
                  )}

                  {detail.scene !== 'asset_repair' && (
                    <div>
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                        <label
                          htmlFor="portal-remark"
                          className="block text-xs font-medium text-slate-600"
                        >
                          补充说明（选填）
                        </label>
                        {detail.scene === 'csat_review' && (
                          <div className="flex flex-wrap items-center gap-1">
                            {CSAT_QUICK_TAGS.map((tag) => {
                              const active = remark.includes(tag);
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  disabled={submitting} aria-pressed={active} onClick={() => toggleQuickPraiseTag(tag)}
                                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium transition ${
                                    active
                                      ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#93B4FD]'
                                      : 'bg-[#F3F6FA] text-slate-500 hover:bg-[#E8EEF7] hover:text-slate-800'
                                  }`}
                                >
                                  {tag}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      <input
                        id="portal-remark" disabled={submitting}
                        value={remark}
                        onChange={(e) => setRemark(e.target.value)}
                        placeholder={
                          detail.scene === 'csat_review'
                            ? '欢迎留下服务建议或表扬工程师'
                            : '如有外包装异常或补充意见请注明'
                        }
                        className="oa-input h-10 rounded-xl text-xs"
                      />
                    </div>
                  )}

                  <AnimatePresence mode="wait">
                    {formError && (
                      <motion.div
                        key={`ferr-${formErrorSeq}`}
                        initial={{ opacity: 0, y: -4, x: 0 }}
                        animate={{ opacity: 1, y: 0, x: [0, -5, 5, -3, 3, 0] }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.28 }}
                        role="alert"
                        className="flex items-center gap-2 rounded-xl border border-[#F9B5C4] bg-gradient-to-r from-[#FFF5F7] to-[#FFF9FA] px-3 py-2.5 text-xs font-medium text-[#BE123C]"
                      >
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>{formError}</span>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <button
                    type="submit"
                    disabled={submitting || isDrawing}
                    className="oa-btn-primary h-11 w-full justify-center rounded-xl text-sm font-semibold"
                  >
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>{submitting ? '正在提交...' : sceneMeta.actionLabel}</span>
                  </button>
                </section>
              </motion.form>
            )}
          </AnimatePresence>
        )}
      </main>
    </div>
  );
};

export default CustomerCollaborationPage;
