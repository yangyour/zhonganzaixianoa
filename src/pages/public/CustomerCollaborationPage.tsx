import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Eraser,
  FileCheck2,
  PackageCheck,
  PenTool,
  Phone,
  ShieldCheck,
  Star,
  Wrench,
} from 'lucide-react';
import { QrMatrixSvg } from '@/components/common/QrMatrixSvg';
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

const SCENE_META: Record<
  PublicPortalScene,
  {
    label: string;
    actionLabel: string;
    doneTitle: string;
    needSignature: boolean;
    badgeCls: string;
    icon: React.ReactNode;
  }
> = {
  outbound_sign: {
    label: '到货电子签收',
    actionLabel: '确认收货并签字',
    doneTitle: '到货电子签收已生效',
    needSignature: true,
    badgeCls: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
    icon: <PackageCheck className="h-3.5 w-3.5" />,
  },
  pmp_accept: {
    label: 'PMP 终验确认',
    actionLabel: '确认终验并签字',
    doneTitle: '项目终验确认已归档',
    needSignature: true,
    badgeCls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200',
    icon: <ClipboardCheck className="h-3.5 w-3.5" />,
  },
  csat_review: {
    label: '服务满意度评价',
    actionLabel: '提交评价',
    doneTitle: '感谢您的服务反馈',
    needSignature: false,
    badgeCls: 'bg-amber-50 text-[#B45309] ring-amber-200',
    icon: <Star className="h-3.5 w-3.5" />,
  },
  asset_repair: {
    label: '扫码一键报修',
    actionLabel: '立即提交 400 报修',
    doneTitle: '400 报修工单已受理',
    needSignature: false,
    badgeCls: 'bg-rose-50 text-[#DC2626] ring-rose-200',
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

const FAULT_TYPES = ['设备宕机', '网络中断', '策略异常', '硬件告警', '巡检协助'] as const;

const DEMO_SCENE_TOKENS: Array<{ token: string; label: string }> = [
  { token: 'demo-sign', label: '到货签收' },
  { token: 'demo-pmp', label: '终验确认' },
  { token: 'demo-csat', label: '五维评价' },
  { token: 'demo-repair', label: '扫码报修' },
];

export const CustomerCollaborationPage: React.FC<CustomerCollaborationPageProps> = ({
  token: propToken,
}) => {
  const params = useParams<{ token?: string }>();
  const routeToken = propToken || params.token || 'demo-sign';

  const [activeToken, setActiveToken] = useState(routeToken);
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
  const [faultType, setFaultType] = useState<string>(FAULT_TYPES[0]);
  const [urgency, setUrgency] = useState<'一般' | '紧急' | '特急'>('紧急');
  const [faultDesc, setFaultDesc] = useState('');
  const [contactPhone, setContactPhone] = useState('');

  const [hasStroke, setHasStroke] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setActiveToken(routeToken);
  }, [routeToken]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    setDetail(null);
    setRemark('');
    setPhoneTail('');
    setContactPhone('');
    setFaultDesc('');
    setFormError(null);
    setReceipt(null);
    setHasStroke(false);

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
  }, [activeToken]);

  // 初始化高清手写签字画布
  const initCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.4;
  };

  useEffect(() => {
    if (!detail || receipt) return;
    if (!SCENE_META[detail.scene].needSignature) return;
    const id = window.requestAnimationFrame(initCanvas);
    window.addEventListener('resize', initCanvas);
    return () => {
      window.cancelAnimationFrame(id);
      window.removeEventListener('resize', initCanvas);
    };
  }, [detail, receipt]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    drawingRef.current = true;
    lastPointRef.current = pt;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y);
      ctx.lineTo(pt.x + 0.2, pt.y + 0.2);
      ctx.stroke();
    }
    setHasStroke(true);
    setFormError(null);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const prev = lastPointRef.current;
    if (!canvas || !prev) return;
    const pt = getCanvasPoint(e);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const midX = (prev.x + pt.x) / 2;
      const midY = (prev.y + pt.y) / 2;
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
    }
    lastPointRef.current = pt;
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPointRef.current = null;
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
    setHasStroke(false);
  };

  const avgRating = useMemo(() => {
    const sum =
      ratings.responseSpeed +
      ratings.techSkill +
      ratings.serviceAttitude +
      ratings.deliveryQuality +
      ratings.overallValue;
    return (sum / 5).toFixed(1);
  }, [ratings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || submitting) return;
    const meta = SCENE_META[detail.scene];

    if (detail.requirePhoneTail && !/^\d{4}$/.test(phoneTail.trim())) {
      setFormError('请输入联系人手机后 4 位数字');
      return;
    }
    if (!signerName.trim()) {
      setFormError(detail.scene === 'asset_repair' ? '请填写报修联系人姓名' : '请填写确认人姓名');
      return;
    }
    if (meta.needSignature && !hasStroke) {
      setFormError('请在签字区内手写签名后再提交');
      return;
    }
    if (detail.scene === 'asset_repair' && !faultDesc.trim()) {
      setFormError('请简述设备故障现象，便于工程师携带备件响应');
      return;
    }

    const signatureDataUrl =
      meta.needSignature && canvasRef.current ? canvasRef.current.toDataURL('image/png') : undefined;

    setSubmitting(true);
    setFormError(null);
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
        contactPhone: detail.scene === 'asset_repair' ? contactPhone.trim() || undefined : undefined,
      });
      setReceipt(res.data);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '提交失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  const sceneMeta = detail ? SCENE_META[detail.scene] : null;
  const verifyQrUrl =
    typeof window !== 'undefined' && receipt
      ? `${window.location.origin}/p/${encodeURIComponent(activeToken)}?receipt=${encodeURIComponent(receipt.receiptNo)}`
      : `https://oa.local/p/${activeToken}`;

  return (
    <div className="min-h-dvh bg-[#F7F9FC] text-slate-900">
      {/* 极简顶部品牌条 */}
      <header className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-[#F3F6FA]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-12 max-w-lg items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2356D8] text-white shadow-sm">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <span className="text-[14px] font-bold tracking-tight text-slate-900">
              智企协同
            </span>
          </div>
          {sceneMeta && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${sceneMeta.badgeCls}`}
            >
              {sceneMeta.icon}
              {sceneMeta.label}
            </span>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-lg px-3.5 pb-10 pt-4 sm:px-4">
        {/* Mock 演示场景切换条（仅 demo-* 令牌可见） */}
        {API_MODE !== 'remote' && activeToken.startsWith('demo-') && (
          <div className="mb-3 flex items-center gap-1 rounded-xl border border-[#DCE3EE] bg-white p-1">
            {DEMO_SCENE_TOKENS.map((item) => {
              const active = activeToken === item.token;
              return (
                <button
                  key={item.token}
                  type="button"
                  onClick={() => setActiveToken(item.token)}
                  className={`flex-1 rounded-lg py-1.5 text-[11.5px] font-semibold transition ${
                    active
                      ? 'bg-[#2356D8] text-white shadow-sm'
                      : 'text-slate-600 hover:bg-[#F3F6FA]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        )}

        {loading ? (
          <div className="space-y-3 rounded-2xl border border-[#E2E8F0] bg-white p-5">
            <div className="h-5 w-2/3 animate-pulse rounded bg-slate-200/80" />
            <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100" />
            <div className="h-28 animate-pulse rounded-xl bg-slate-100" />
          </div>
        ) : loadError || !detail || !sceneMeta ? (
          <div className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-10 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-[#DC2626]">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div className="mt-3 text-sm font-bold text-slate-900">链接不可用</div>
            <div className="mt-1 text-xs text-slate-500">
              {loadError || '该协同凭证已失效，请联系专属客户经理重新生成二维码。'}
            </div>
          </div>
        ) : (
          <AnimatePresence mode="wait">
            {receipt ? (
              /* 防篡改电子回执卡片 */
              <motion.section
                key="receipt"
                initial={{ opacity: 0, scale: 0.98, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden rounded-2xl border border-emerald-200/90 bg-white shadow-[0_8px_28px_rgba(15,23,42,0.06)]"
              >
                <div className="border-b border-emerald-100 bg-gradient-to-r from-emerald-50 via-[#F0FDF9] to-white px-5 py-4">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0F8A5F] text-white">
                      <CheckCircle2 className="h-5 w-5" />
                    </span>
                    <div>
                      <div className="text-[15px] font-bold text-slate-900">
                        {sceneMeta.doneTitle}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] font-semibold text-[#0F8A5F] tabular-nums">
                        回执号 {receipt.receiptNo}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="divide-y divide-[#EDF2F7] px-5 py-2 text-xs">
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <span className="text-slate-400">客户名称</span>
                    <span className="text-right font-semibold text-slate-900">
                      {receipt.customerName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <span className="text-slate-400">业务单号</span>
                    <span className="font-mono font-semibold text-slate-800 tabular-nums">
                      {receipt.bizNo}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <span className="text-slate-400">确认人</span>
                    <span className="font-semibold text-slate-900">{receipt.signerName}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <span className="text-slate-400">生效时间</span>
                    <span className="font-mono text-slate-700 tabular-nums">{receipt.signedAt}</span>
                  </div>
                  {receipt.ticketNo && (
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <span className="text-slate-400">400 工单号</span>
                      <span className="font-mono font-bold text-[#2356D8] tabular-nums">
                        {receipt.ticketNo}
                      </span>
                    </div>
                  )}
                  {receipt.avgScore !== undefined && (
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <span className="text-slate-400">综合评分</span>
                      <span className="font-bold text-[#B45309] tabular-nums">
                        {receipt.avgScore.toFixed(1)} / 5.0
                      </span>
                    </div>
                  )}
                  <div className="py-2.5">
                    <div className="text-slate-400">回执摘要</div>
                    <div className="mt-1 font-medium text-slate-700">{receipt.summary}</div>
                  </div>
                  {receipt.signatureDataUrl && (
                    <div className="py-3">
                      <div className="mb-1.5 text-slate-400">手写签字存证</div>
                      <img
                        src={receipt.signatureDataUrl}
                        alt="客户手写签字"
                        className="h-24 w-full rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] object-contain p-2"
                      />
                    </div>
                  )}
                </div>

                {/* 防篡改核验指纹 + 真可扫回执二维码 */}
                <div className="flex items-center justify-between gap-4 border-t border-[#EDF2F7] bg-[#FAFBFD] px-5 py-3.5">
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                      <FileCheck2 className="h-3.5 w-3.5 text-[#0F8A5F]" />
                      电子存证核验码
                    </div>
                    <div className="mt-1 break-all font-mono text-[11px] font-bold text-[#1D46B8] tabular-nums">
                      {receipt.verifyHash}
                    </div>
                    <div className="mt-1 text-[10.5px] text-slate-400">
                      可截屏留存，扫码随时查验回执真伪
                    </div>
                  </div>
                  <div className="shrink-0 overflow-hidden rounded-lg border border-[#E2E8F0] bg-white p-1">
                    <QrMatrixSvg value={verifyQrUrl} size={74} eccLevel="M" title="电子回执核验码" />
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
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                onSubmit={handleSubmit}
                className="space-y-3.5"
              >
                {/* 业务单据主体单层白卡 */}
                <section className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                  <div className="border-b border-[#EDF2F7] px-4 py-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-[15px] font-bold leading-snug text-slate-900">
                        {detail.title}
                      </h2>
                      {detail.vendor && isKnownVendor(detail.vendor) && (
                        <VendorLogo brand={detail.vendor} size="xs" variant="pill" />
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-slate-500">
                      <span className="font-medium text-slate-700">{detail.customerName}</span>
                      <span className="font-mono tabular-nums">{detail.bizNo}</span>
                    </div>
                  </div>

                  {/* 场景 1: 到货设备清单 */}
                  {detail.scene === 'outbound_sign' && detail.items && detail.items.length > 0 && (
                    <div className="divide-y divide-[#EDF2F7] px-4">
                      {detail.items.map((item, idx) => (
                        <div key={`${item.name}-${idx}`} className="flex items-start justify-between gap-3 py-3 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900">{item.name}</div>
                            <div className="mt-0.5 flex flex-wrap gap-x-2.5 font-mono text-[11px] text-slate-500">
                              {item.model && <span>{item.model}</span>}
                              {item.snCode && <span>SN {item.snCode}</span>}
                            </div>
                          </div>
                          <span className="shrink-0 rounded-md bg-[#EEF3FF] px-2 py-0.5 font-semibold text-[#1D46B8] tabular-nums">
                            {item.qty} {item.unit || '套'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* 场景 2: PMP 交付里程碑核对 */}
                  {detail.scene === 'pmp_accept' && detail.milestones && (
                    <div className="divide-y divide-[#EDF2F7] px-4">
                      {detail.milestones.map((m, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                          <span className="flex items-center gap-2 font-medium text-slate-800">
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0F8A5F]" />
                            {m.label}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                            {m.completedAt || '已完成'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* 场景 3: 五维满意度打分 */}
                  {detail.scene === 'csat_review' && (
                    <div className="divide-y divide-[#EDF2F7] px-4 py-1">
                      <div className="flex items-center justify-between py-2.5 text-xs">
                        <span className="font-semibold text-slate-700">综合服务评分</span>
                        <span className="text-base font-bold text-[#B45309] tabular-nums">
                          {avgRating} / 5.0
                        </span>
                      </div>
                      {CSAT_DIMENSIONS.map((dim) => {
                        const score = ratings[dim.key];
                        return (
                          <div
                            key={dim.key}
                            className="flex items-center justify-between gap-2 py-2.5 text-xs"
                          >
                            <span className="font-medium text-slate-700">{dim.label}</span>
                            <div className="flex items-center gap-1">
                              {[1, 2, 3, 4, 5].map((starVal) => {
                                const filled = starVal <= score;
                                return (
                                  <button
                                    key={starVal}
                                    type="button"
                                    aria-label={`${dim.label} ${starVal} 分`}
                                    onClick={() =>
                                      setRatings((prev) => ({ ...prev, [dim.key]: starVal }))
                                    }
                                    className="p-1 transition active:scale-90"
                                  >
                                    <Star
                                      className={`h-5 w-5 ${
                                        filled
                                          ? 'fill-amber-400 text-amber-500'
                                          : 'text-slate-300'
                                      }`}
                                    />
                                  </button>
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
                    <div className="space-y-3 px-4 py-3.5 text-xs">
                      {detail.snCode && (
                        <div className="flex items-center justify-between border-b border-[#EDF2F7] pb-2.5">
                          <span className="text-slate-400">设备序列号 SN</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {detail.snCode}
                          </span>
                        </div>
                      )}
                      <div>
                        <div className="mb-1.5 font-medium text-slate-600">故障类型</div>
                        <div className="flex flex-wrap gap-1.5">
                          {FAULT_TYPES.map((ft) => (
                            <button
                              key={ft}
                              type="button"
                              onClick={() => setFaultType(ft)}
                              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                                faultType === ft
                                  ? 'bg-[#2356D8] text-white'
                                  : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E8EEF7]'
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
                              onClick={() => setUrgency(lvl)}
                              className={`h-9 rounded-lg border text-xs font-semibold transition ${
                                urgency === lvl
                                  ? lvl === '特急'
                                    ? 'border-rose-300 bg-rose-50 text-[#DC2626]'
                                    : lvl === '紧急'
                                    ? 'border-amber-300 bg-amber-50 text-[#B45309]'
                                    : 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8]'
                                  : 'border-[#E2E8F0] bg-white text-slate-600'
                              }`}
                            >
                              {lvl}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="mb-1.5 block font-medium text-slate-600">
                          故障现象描述 *
                        </label>
                        <textarea
                          rows={3}
                          value={faultDesc}
                          onChange={(e) => setFaultDesc(e.target.value)}
                          placeholder="如：主备切换告警、部分网段无法访问，附报错信息更佳"
                          className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/15"
                        />
                      </div>
                    </div>
                  )}
                </section>

                {/* 身份校验 + 手写签字板 */}
                <section className="space-y-3.5 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        {detail.scene === 'asset_repair' ? '报修人姓名 *' : '确认人姓名 *'}
                      </label>
                      <input
                        value={signerName}
                        onChange={(e) => setSignerName(e.target.value)}
                        placeholder="请输入真实姓名"
                        className="h-10 w-full rounded-xl border border-[#CBD5E1] px-3 text-sm text-slate-900 outline-none focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/15"
                      />
                    </div>

                    {detail.requirePhoneTail ? (
                      <div>
                        <label className="mb-1 flex items-center justify-between text-xs font-medium text-slate-600">
                          <span>手机后 4 位核验 *</span>
                          {detail.phoneTailHint && (
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {detail.phoneTailHint}
                            </span>
                          )}
                        </label>
                        <input
                          inputMode="numeric"
                          maxLength={4}
                          value={phoneTail}
                          onChange={(e) => setPhoneTail(e.target.value.replace(/\D/g, '').slice(0, 4))}
                          placeholder="输入 4 位尾号"
                          className="h-10 w-full rounded-xl border border-[#CBD5E1] px-3 font-mono text-sm tracking-widest text-slate-900 tabular-nums outline-none focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/15"
                        />
                      </div>
                    ) : detail.scene === 'asset_repair' ? (
                      <div>
                        <label className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-600">
                          <Phone className="h-3 w-3 text-slate-400" />
                          联系电话
                        </label>
                        <input
                          type="tel"
                          value={contactPhone}
                          onChange={(e) => setContactPhone(e.target.value)}
                          placeholder="便于工程师回电确认"
                          className="h-10 w-full rounded-xl border border-[#CBD5E1] px-3 font-mono text-sm text-slate-900 tabular-nums outline-none focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/15"
                        />
                      </div>
                    ) : null}
                  </div>

                  {sceneMeta.needSignature && (
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                          <PenTool className="h-3.5 w-3.5 text-[#2356D8]" />
                          手写签名区 *
                        </span>
                        <button
                          type="button"
                          onClick={clearSignature}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-500 transition hover:bg-[#F3F6FA] hover:text-slate-900"
                        >
                          <Eraser className="h-3 w-3" />
                          清除重写
                        </button>
                      </div>
                      <div className="relative overflow-hidden rounded-xl border border-dashed border-[#94A3B8] bg-[#FAFBFD]">
                        <canvas
                          ref={canvasRef}
                          onPointerDown={handlePointerDown}
                          onPointerMove={handlePointerMove}
                          onPointerUp={handlePointerUp}
                          onPointerCancel={handlePointerUp}
                          className="block h-40 w-full cursor-crosshair touch-none"
                        />
                        {!hasStroke && (
                          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                            请在此处手写签名
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {detail.scene !== 'asset_repair' && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        补充说明（选填）
                      </label>
                      <input
                        value={remark}
                        onChange={(e) => setRemark(e.target.value)}
                        placeholder={
                          detail.scene === 'csat_review'
                            ? '欢迎留下服务建议或表扬工程师'
                            : '如有外包装异常或补充意见请注明'
                        }
                        className="h-10 w-full rounded-xl border border-[#CBD5E1] px-3 text-xs text-slate-900 outline-none focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/15"
                      />
                    </div>
                  )}

                  {formError && (
                    <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-[#DC2626]">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#2356D8] text-sm font-semibold text-white shadow-[0_4px_12px_rgba(35,86,216,0.28)] transition hover:bg-[#1B44B0] active:scale-[0.99] disabled:opacity-55"
                  >
                    {submitting ? '正在提交...' : sceneMeta.actionLabel}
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
