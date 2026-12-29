import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, Command, Menu, TrendingUp, X } from 'lucide-react';
import { BrandCrestSvg } from '@/components/common/BrandCrest';
import { useViewport } from '@/hooks/useViewport';

interface OnboardingModalProps {
  open: boolean;
  onClose: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({ open, onClose }) => {
  const { isMobile } = useViewport();
  const [stepIndex, setStepIndex] = useState(0);
  const [direction, setDirection] = useState(1);

  // 微缩交互沙盘状态：让用户在引导中直接体验真实反馈
  const [miniNav, setMiniNav] = useState<'portal' | 'todo' | 'sales'>('portal');
  const [miniQuery, setMiniQuery] = useState('销售合同');
  const [miniApproved, setMiniApproved] = useState(false);
  const [miniQuarter, setMiniQuarter] = useState<'Q1' | 'Q2' | 'Q3' | 'Q4'>('Q4');

  useEffect(() => {
    if (open) {
      setStepIndex(0);
      setDirection(1);
      setMiniNav('portal');
      setMiniQuery('销售合同');
      setMiniApproved(false);
      setMiniQuarter('Q4');
    }
  }, [open]);

  const totalSteps = 4;
  const isLast = stepIndex === totalSteps - 1;

  const go = (next: number) => {
    if (next < 0 || next >= totalSteps) return;
    setDirection(next > stepIndex ? 1 : -1);
    setStepIndex(next);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        if (stepIndex < totalSteps - 1) {
          setDirection(1);
          setStepIndex((s) => Math.min(totalSteps - 1, s + 1));
        }
      } else if (e.key === 'ArrowLeft') {
        if (stepIndex > 0) {
          setDirection(-1);
          setStepIndex((s) => Math.max(0, s - 1));
        }
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, stepIndex, onClose]);

  const steps = [
    {
      id: 'workspace',
      title: '一切井然有序',
      desc: isMobile
        ? '底部直达高频业务，左上角展开当前模块全部菜单。'
        : '顶部切业务域，左侧聚焦当前工作，点一下试试。',
      visual: isMobile ? (
        <div className="mx-auto flex w-full max-w-[236px] flex-col overflow-hidden rounded-[18px] border border-[#CBD5E1] bg-[#F7F9FC] shadow-[0_8px_24px_-8px_rgba(15,23,42,0.14)]">
          {/* 移动顶栏微缩 */}
          <div className="flex h-8 items-center justify-between border-b border-[#E2E8F0] bg-[#F3F6FA] px-2.5">
            <div className="flex items-center gap-1.5">
              <span className="flex h-4 w-4 items-center justify-center rounded-[5px] border border-[#DCE3EE] bg-white text-slate-600">
                <Menu className="h-2.5 w-2.5" />
              </span>
              <span className="text-[10.5px] font-semibold text-slate-800">
                {miniNav === 'portal' ? '企业门户' : miniNav === 'todo' ? '我的待办' : '项目管理'}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <span className="h-3.5 w-3.5 rounded-full bg-[#EEF3FF] ring-1 ring-[#C7D8FE]" />
              <span className="h-3.5 w-3.5 rounded-full bg-[#2356D8]" />
            </div>
          </div>
          {/* 移动核心指标双列 + 业务卡片微缩 */}
          <div className="space-y-2 p-2.5">
            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5">
                <div className="text-[8.5px] text-slate-400">
                  {miniNav === 'portal' ? '年度目标' : miniNav === 'todo' ? '待我审批' : '加权商机'}
                </div>
                <div className="mt-0.5 text-[11px] font-bold tabular-nums text-[#1D46B8]">
                  {miniNav === 'portal' ? '111.7%' : miniNav === 'todo' ? '9 项' : '¥2,320万'}
                </div>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5">
                <div className="text-[8.5px] text-slate-400">
                  {miniNav === 'portal' ? '本月签约' : miniNav === 'todo' ? '超时预警' : '必签池'}
                </div>
                <div className="mt-0.5 text-[11px] font-bold tabular-nums text-[#0F8A5F]">
                  {miniNav === 'portal' ? '¥533万' : miniNav === 'todo' ? '2 项' : '6 单'}
                </div>
              </div>
            </div>
            <div className="space-y-1.5 rounded-lg border border-[#E2E8F0] bg-white p-2">
              {[1, 2].map((i) => (
                <div key={i} className="flex items-center justify-between border-b border-[#EDF2F7] pb-1 last:border-b-0 last:pb-0">
                  <div className="flex items-center gap-1.5">
                    <span className={`h-1.5 w-1.5 rounded-full ${i === 1 ? 'bg-[#2356D8]' : 'bg-[#0F8A5F]'}`} />
                    <span className="h-1.5 w-20 rounded bg-[#DCE3EE]" />
                  </div>
                  <span className="h-1.5 w-7 rounded bg-[#EDF2F7]" />
                </div>
              ))}
            </div>
          </div>
          {/* 底部 TabBar 交互微缩 */}
          <div className="grid grid-cols-3 gap-1 border-t border-[#E2E8F0] bg-white/95 px-2 py-1.5">
            {(
              [
                ['portal', '门户'],
                ['todo', '待办'],
                ['sales', '项目'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMiniNav(id)}
                className={`relative rounded-md py-1 text-[9.5px] transition-colors ${
                  miniNav === id
                    ? 'font-semibold text-[#1D46B8]'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {miniNav === id && (
                  <motion.span
                    layoutId="onboarding-mini-nav"
                    transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                    className="absolute inset-0 rounded-md bg-[#EEF3FF] ring-1 ring-[#C7D8FE]"
                  />
                )}
                <span className="relative z-10">{label}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-[332px] overflow-hidden rounded-xl border border-[#DCE3EE] bg-white shadow-sm">
          <div className="flex h-8 items-center justify-between border-b border-[#E2E8F0] bg-[#F3F6FA] px-3">
            <div className="flex items-center gap-2 text-[10px]">
              <BrandCrestSvg className="h-4 w-4 shrink-0" />
              {(
                [
                  ['portal', '协同办公'],
                  ['todo', '流程中心'],
                  ['sales', '销售管理'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMiniNav(id)}
                  className={`relative rounded-md px-1.5 py-0.5 transition-colors ${
                    miniNav === id
                      ? 'font-semibold text-[#1D46B8]'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {miniNav === id && (
                    <motion.span
                      layoutId="onboarding-mini-nav"
                      transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                      className="absolute inset-0 rounded-md bg-white shadow-sm ring-1 ring-[#C7D8FE]"
                    />
                  )}
                  <span className="relative z-10">{label}</span>
                </button>
              ))}
            </div>
            <span className="h-3.5 w-3.5 rounded-full bg-[#2356D8]" />
          </div>
          <div className="flex h-36">
            <div className="w-20 shrink-0 space-y-1 border-r border-[#E2E8F0] bg-[#F3F6FA] p-1.5 text-[10px] sm:w-24 sm:p-2">
              {(miniNav === 'portal'
                ? ['企业门户', '工作日报', '个人看板']
                : miniNav === 'todo'
                ? ['我的待办 (9)', '我的待阅', '发起流程']
                : ['项目管理', '线索管理', '价格审批']
              ).map((item, idx) => (
                <div
                  key={item}
                  className={`rounded-md px-2 py-1 ${
                    idx === 0
                      ? 'bg-white font-semibold text-[#1D46B8] shadow-sm ring-1 ring-[#C7D8FE]'
                      : 'text-slate-500'
                  }`}
                >
                  {item}
                </div>
              ))}
            </div>
            <div className="flex-1 space-y-2.5 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-900">
                  {miniNav === 'portal' ? '年度目标 111.7%' : miniNav === 'todo' ? '待办审批 9 项' : '加权商机 2,320 万'}
                </span>
                <span className="rounded-md bg-[#2356D8] px-1.5 py-0.5 text-[9px] font-medium text-white">新建</span>
              </div>
              <div className="space-y-1.5 pt-0.5">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center justify-between border-b border-[#EDF2F7] pb-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className={`h-1.5 w-1.5 rounded-full ${i === 1 ? 'bg-[#2356D8]' : 'bg-[#0F8A5F]'}`} />
                      <span className="h-1.5 w-24 rounded bg-[#DCE3EE]" />
                    </div>
                    <span className="h-1.5 w-8 rounded bg-[#EDF2F7]" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ),
    },
    {
      id: 'command',
      title: '随时直达任何页面',
      desc: '按 Ctrl + K，搜页面、查客户或发起流程。',
      visual: (
        <div className="flex flex-col items-center justify-center py-2">
          <div className="flex items-center gap-2">
            <kbd className="flex h-10 w-14 items-center justify-center rounded-xl border border-[#D8E0EB] bg-white text-xs font-semibold text-slate-800 shadow-[0_2px_0_#E2E8F0]">
              Ctrl
            </kbd>
            <span className="text-xs text-slate-300">+</span>
            <kbd className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#C7D8FE] bg-white text-sm font-semibold text-[#2356D8] shadow-[0_2px_0_#C7D8FE]">
              K
            </kbd>
          </div>
          <div className="mt-3.5 w-full max-w-[288px] overflow-hidden rounded-xl border border-[#DCE3EE] bg-white text-left shadow-sm">
            <div className="flex items-center gap-2 border-b border-[#EDF2F7] px-3 py-2 text-xs">
              <Command className="h-3.5 w-3.5 text-[#2356D8]" />
              <input
                value={miniQuery}
                onChange={(e) => setMiniQuery(e.target.value)}
                placeholder="试着输入关键词..."
                className="w-full bg-transparent text-xs text-slate-800 outline-none"
              />
            </div>
            <div className="p-1.5 text-[11px]">
              <div className="flex items-center justify-between rounded-md bg-[#EEF3FF] px-2 py-1.5 font-medium text-[#1D46B8]">
                <span className="truncate">{miniQuery || '企业门户'} · 立即前往</span>
                <span className="text-[10px] text-[#2356D8]">↵</span>
              </div>
            </div>
          </div>
        </div>
      ),
    },
    {
      id: 'workflow',
      title: '关键节点有确认感',
      desc: '点一下「同意」，实时查看流转反馈。',
      visual: (
        <div className="mx-auto w-full max-w-[332px] rounded-xl border border-[#DCE3EE] bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <motion.span
                animate={{ scale: miniApproved ? [1, 1.18, 1] : 1 }}
                className={`flex h-7 w-7 items-center justify-center rounded-full ${
                  miniApproved ? 'bg-[#0F8A5F] text-white' : 'bg-[#EEF3FF] text-[#2356D8]'
                }`}
              >
                <Check className="h-3.5 w-3.5 stroke-[2.5]" />
              </motion.span>
              <div className="text-left">
                <div className="text-xs font-semibold text-slate-900">华强智造销售合同</div>
                <div className="text-[11px] text-slate-400">
                  {miniApproved ? '已流转至用印归档' : '当前：主管复核 · ¥1,865,000'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMiniApproved((v) => !v)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                miniApproved
                  ? 'border border-[#D8E0EB] bg-[#F8FAFC] text-slate-600'
                  : 'bg-[#2356D8] text-white hover:bg-[#1B44B0]'
              }`}
            >
              {miniApproved ? '已通过' : '同意'}
            </button>
          </div>
          <div className="mt-4 flex items-center justify-between px-2">
            {['提交', '商务', '复核', '归档'].map((label, i) => {
              const done = miniApproved ? i <= 2 : i < 2;
              const active = miniApproved ? i === 3 : i === 2;
              return (
                <React.Fragment key={label}>
                  <div className="flex flex-col items-center gap-1">
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold transition-colors ${
                        done
                          ? 'bg-[#0F8A5F] text-white'
                          : active
                          ? 'bg-[#2356D8] text-white ring-4 ring-[#EEF3FF]'
                          : 'bg-[#E5EBF3] text-slate-500'
                      }`}
                    >
                      {done ? <Check className="h-3 w-3 stroke-[2.8]" /> : i + 1}
                    </span>
                    <span className="text-[10px] text-slate-500">{label}</span>
                  </div>
                  {i < 3 && (
                    <div className={`mb-3 h-px flex-1 transition-colors ${done ? 'bg-emerald-400' : 'bg-[#DCE3EE]'}`} />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      ),
    },
    {
      id: 'insight',
      title: '业绩与回款一眼看清',
      desc: '切换季度，实时查看签约与回款进度。',
      visual: (() => {
        const qStats = {
          Q1: { signed: '620 万', rate: 103, collection: '545 万' },
          Q2: { signed: '710 万', rate: 108, collection: '640 万' },
          Q3: { signed: '1,290 万', rate: 110, collection: '1,120 万' },
          Q4: { signed: '1,848 万', rate: 115, collection: '1,680 万' },
        }[miniQuarter];
        return (
          <div className="mx-auto w-full max-w-[332px] overflow-hidden rounded-xl border border-[#DCE3EE] bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-[#EDF2F7] px-3.5 py-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-900">
                <TrendingUp className="h-3.5 w-3.5 text-[#2356D8]" />
                季度经营达成
              </span>
              <div className="flex gap-1 text-[10px]">
                {(['Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setMiniQuarter(q)}
                    className={`relative rounded-md px-1.5 py-0.5 font-medium transition-colors ${
                      miniQuarter === q ? 'text-white' : 'text-slate-400 hover:text-slate-700'
                    }`}
                  >
                    {miniQuarter === q && (
                      <motion.span
                        layoutId="onboarding-mini-quarter"
                        transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                        className="absolute inset-0 rounded-md bg-gradient-to-br from-[#2B6CF6] to-[#1D4ED8] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{q}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2.5 bg-[#F7F9FC] p-3.5 text-left">
              <div className="grid grid-cols-3 gap-2 text-[10px]">
                <div className="rounded-lg border border-[#E2E8F0] bg-white p-2">
                  <div className="text-slate-400">签约总额</div>
                  <div className="mt-0.5 text-xs font-semibold tabular-nums text-slate-900">{qStats.signed}</div>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-white p-2">
                  <div className="text-slate-400">已回款</div>
                  <div className="mt-0.5 text-xs font-semibold tabular-nums text-[#2356D8]">{qStats.collection}</div>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-white p-2">
                  <div className="text-slate-400">目标达成</div>
                  <div className="mt-0.5 text-xs font-semibold tabular-nums text-[#0F8A5F]">{qStats.rate}%</div>
                </div>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5EBF3]">
                <motion.div
                  key={miniQuarter}
                  initial={{ width: '40%' }}
                  animate={{ width: `${Math.min(100, Math.round((qStats.rate / 125) * 100))}%` }}
                  transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                  className="h-full rounded-full bg-[#2356D8]"
                />
              </div>
            </div>
          </div>
        );
      })(),
    },
  ];

  const current = steps[stepIndex];

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[75] flex items-end justify-center p-0 sm:items-center sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[3px]"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="新手指引"
            initial={{ opacity: 0, scale: 0.96, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 16 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative z-10 flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-b-0 border-[#DCE3EE] bg-white shadow-[0_24px_80px_rgba(15,23,42,0.16)] sm:rounded-2xl sm:border-b"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 z-30 h-[2.5px] bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]"
            />
            <div className="flex shrink-0 justify-center bg-[#F3F6FA] pb-1 pt-2.5 sm:hidden" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-slate-300/85" />
            </div>
            <div className="absolute left-4 right-4 top-3.5 z-20 flex items-center justify-between">
              <span className="rounded-full border border-[#D4DFEE] bg-white/90 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600 shadow-[0_1px_3px_rgba(15,23,42,0.05),inset_0_1px_0_#FFFFFF] backdrop-blur">
                {stepIndex + 1} / {totalSteps}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="oa-close-key !h-8 !w-8 bg-white/85 backdrop-blur sm:!h-7 sm:!w-7"
                title="关闭"
                aria-label="关闭引导"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="relative flex min-h-[218px] shrink-0 items-center justify-center overflow-hidden border-b border-[#E2E8F0] bg-[#F3F6FA] px-3.5 pb-4 pt-12 sm:h-56 sm:min-h-0 sm:px-5 sm:pb-0 sm:pt-4">
              <div
                aria-hidden="true"
                className="oa-blueprint-grid pointer-events-none absolute inset-0 opacity-75"
              />
              <div
                aria-hidden="true"
                className="oa-halo-breathe pointer-events-none absolute left-1/2 top-1/2 h-44 w-44 -translate-x-1/2 -translate-y-1/2 rounded-full blur-2xl"
                style={{
                  background: 'radial-gradient(circle, rgba(35,86,216,0.14), transparent 72%)',
                }}
              />
              <AnimatePresence mode="wait" custom={direction}>
                <motion.div
                  key={current.id}
                  custom={direction}
                  initial={{ opacity: 0, x: direction * 36 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: direction * -36 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="relative z-10 w-full"
                >
                  {current.visual}
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="overflow-y-auto px-5 pb-[calc(1.35rem+env(safe-area-inset-bottom,0px))] pt-5 sm:px-7 sm:py-6">
              <AnimatePresence mode="wait" custom={direction}>
                <motion.div
                  key={current.id}
                  custom={direction}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.15 }}
                  className="text-center"
                >
                  <h3 className="text-lg font-semibold tracking-tight text-slate-900">{current.title}</h3>
                  <p className="mt-2 text-[13px] leading-relaxed text-slate-500">{current.desc}</p>
                </motion.div>
              </AnimatePresence>

              <div className="mt-5 flex items-center justify-center gap-2">
                {steps.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => go(idx)}
                    aria-label={`第 ${idx + 1} 步`}
                    className={`h-2 rounded-full transition-all duration-200 sm:h-1.5 ${
                      idx === stepIndex ? 'w-6 bg-[#2356D8]' : 'w-2 bg-[#D8E0EB] hover:bg-slate-300 sm:w-1.5'
                    }`}
                  />
                ))}
              </div>

              <div className="mt-6 flex items-center justify-between gap-3">
                {stepIndex > 0 ? (
                  <button
                    type="button"
                    onClick={() => go(stepIndex - 1)}
                    className="min-h-[38px] rounded-lg px-2 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                  >
                    上一步
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[38px] rounded-lg px-2 text-xs font-medium text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                  >
                    跳过
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => (isLast ? onClose() : go(stepIndex + 1))}
                  className="oa-btn-primary min-h-[38px] px-4 py-2 text-xs"
                >
                  <span>{isLast ? '开始使用' : '下一步'}</span>
                  {!isLast && <ArrowRight className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
