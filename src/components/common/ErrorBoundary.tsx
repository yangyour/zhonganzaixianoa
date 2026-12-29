import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  Home,
  Lock,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { BrandGemPlaque } from '@/components/common/BrandCrest';
import { withRouterBase } from '@/config/productLine';
import { isChunkLoadError } from '@/utils/lazyRetry';

const STATUS_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

type StatusTone = 'brand' | 'amber' | 'rose';

const STATUS_TONE_STYLE: Record<
  StatusTone,
  {
    topBar: string;
    aura: string;
    orbit: string;
    orbitDot: string;
    plinth: string;
    eyebrow: string;
  }
> = {
  brand: {
    topBar: 'from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]',
    aura: 'radial-gradient(circle, rgba(35,86,216,0.16) 0%, rgba(14,165,233,0.06) 55%, transparent 74%)',
    orbit: 'border-[#2356D8]/20',
    orbitDot: 'bg-[#2356D8]',
    plinth:
      'border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] via-[#E5EEFF] to-[#DBEAFE] text-[#1D4ED8] shadow-[0_8px_20px_-6px_rgba(37,99,235,0.28),inset_0_1px_0_#FFFFFF]',
    eyebrow: 'border-[#C7D8FE] bg-[#EEF3FF] text-[#1D46B8]',
  },
  amber: {
    topBar: 'from-[#F59E0B] via-[#EA580C] to-[#D97706]',
    aura: 'radial-gradient(circle, rgba(217,119,6,0.16) 0%, rgba(245,158,11,0.06) 55%, transparent 74%)',
    orbit: 'border-[#D97706]/22',
    orbitDot: 'bg-[#D97706]',
    plinth:
      'border-[#FBC882] bg-gradient-to-br from-[#FFFDF5] via-[#FEF3C7] to-[#FDE68A]/85 text-[#B45309] shadow-[0_8px_20px_-6px_rgba(217,119,6,0.24),inset_0_1px_0_#FFFFFF]',
    eyebrow: 'border-[#FBC882] bg-[#FFFBEB] text-[#B45309]',
  },
  rose: {
    topBar: 'from-[#F43F5E] via-[#E11D48] to-[#BE123C]',
    aura: 'radial-gradient(circle, rgba(225,29,72,0.15) 0%, rgba(244,63,94,0.06) 55%, transparent 74%)',
    orbit: 'border-[#E11D48]/20',
    orbitDot: 'bg-[#E11D48]',
    plinth:
      'border-[#F9B5C4] bg-gradient-to-br from-[#FFF5F7] via-[#FFE4E6] to-[#FECDD3]/80 text-[#BE123C] shadow-[0_8px_20px_-6px_rgba(190,18,60,0.22),inset_0_1px_0_#FFFFFF]',
    eyebrow: 'border-[#F9B5C4] bg-[#FFF5F7] text-[#BE123C]',
  },
};

const PublicStatusStage: React.FC<{
  tone: StatusTone;
  eyebrow?: string;
  title: string;
  description: React.ReactNode;
  icon: React.ReactNode;
  actions?: React.ReactNode;
  extra?: React.ReactNode;
  fullScreen?: boolean;
  role?: 'alert' | 'status';
}> = ({
  tone,
  eyebrow,
  title,
  description,
  icon,
  actions,
  extra,
  fullScreen = false,
  role,
}) => {
  const palette = STATUS_TONE_STYLE[tone];
  return (
    <div
      role={role}
      className={`relative flex w-full items-center justify-center overflow-hidden bg-[#F7F9FC] p-4 sm:p-6 ${
        fullScreen ? 'oa-min-dvh-screen' : 'min-h-[calc(100vh-48px)] min-h-[calc(100dvh-48px)]'
      }`}
    >
      <div
        aria-hidden="true"
        className="oa-blueprint-grid pointer-events-none absolute inset-0 opacity-75"
      />
      <div
        aria-hidden="true"
        className="oa-ambient-a pointer-events-none absolute left-1/2 top-1/2 h-[380px] w-[380px] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl"
        style={{ background: palette.aura }}
      />

      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.32, ease: STATUS_EASE }}
        className="relative z-10 w-full max-w-[468px] overflow-hidden rounded-2xl border border-[#DCE4F0] bg-white/95 p-6 text-center shadow-[0_18px_46px_-14px_rgba(15,23,42,0.10),0_2px_6px_rgba(35,86,216,0.04),inset_0_1px_0_#FFFFFF] backdrop-blur-md sm:p-8"
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r ${palette.topBar}`}
        />

        {/* 光学同心徽章底座 */}
        <motion.div
          initial={{ opacity: 0, scale: 0.88 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.36, delay: 0.05, ease: STATUS_EASE }}
          className="relative mx-auto flex h-[86px] w-[86px] items-center justify-center"
        >
          <span
            aria-hidden="true"
            className="oa-halo-breathe pointer-events-none absolute inset-0 rounded-full"
            style={{ background: palette.aura }}
          />
          <span
            aria-hidden="true"
            className={`cockpit-orbit-cw pointer-events-none absolute inset-1 rounded-full border border-dashed ${palette.orbit}`}
          >
            <span
              className={`absolute -top-0.5 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full ${palette.orbitDot}`}
            />
          </span>
          <span
            className={`relative z-10 flex h-14 w-14 items-center justify-center rounded-[16px] border ${palette.plinth}`}
          >
            {icon}
          </span>
        </motion.div>

        {eyebrow && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, delay: 0.09, ease: STATUS_EASE }}
            className="mt-4"
          >
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-semibold tracking-[0.1em] ${palette.eyebrow}`}
            >
              {eyebrow}
            </span>
          </motion.div>
        )}

        <motion.h2
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, delay: 0.12, ease: STATUS_EASE }}
          className="mt-3 text-[18px] font-bold tracking-tight text-slate-900"
        >
          {title}
        </motion.h2>

        <motion.p
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, delay: 0.15, ease: STATUS_EASE }}
          className="mx-auto mt-2 max-w-sm text-xs leading-relaxed text-slate-500"
        >
          {description}
        </motion.p>

        {extra && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.26, delay: 0.18, ease: STATUS_EASE }}
            className="mt-4"
          >
            {extra}
          </motion.div>
        )}

        {actions && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, delay: 0.2, ease: STATUS_EASE }}
            className="mt-6 flex flex-wrap items-center justify-center gap-2.5"
          >
            {actions}
          </motion.div>
        )}
      </motion.div>
    </div>
  );
};

export const RouteFallback: React.FC = () => (
  <motion.div
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    transition={{ duration: 0.16 }}
    className="relative flex min-h-[calc(100dvh-56px)] w-full flex-col items-center justify-center overflow-hidden bg-[#F7F9FC] p-8"
    aria-busy="true"
  >
    {/* 顶部纤细钴蓝加载光带 */}
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 h-[2px] overflow-hidden bg-[#E6EDF7]"
    >
      <div className="oa-route-bar h-full w-1/2 rounded-full bg-gradient-to-r from-transparent via-[#2356D8] to-[#0EA5E9]" />
    </div>

    <div className="relative flex flex-col items-center gap-4">
      <div className="inline-flex items-center gap-3 rounded-full border border-[#D4DFEE] bg-white/95 py-2 pl-2.5 pr-4 text-xs font-medium text-slate-700 shadow-[0_8px_24px_-8px_rgba(35,86,216,0.16),inset_0_1px_0_#FFFFFF] backdrop-blur-sm">
        <BrandGemPlaque size="xs" />
        <span>正在加载页面...</span>
        <span className="relative flex h-3.5 w-3.5 items-center justify-center">
          <span className="absolute inset-0 animate-spin rounded-full border-[1.75px] border-[#DCE5F4] border-t-[#2356D8]" />
        </span>
      </div>

      <div className="flex items-center gap-2 opacity-70">
        <span className="oa-skeleton h-1.5 w-16 rounded-full" />
        <span className="oa-skeleton h-1.5 w-10 rounded-full" />
        <span className="oa-skeleton h-1.5 w-12 rounded-full" />
      </div>
    </div>
  </motion.div>
);

interface ErrorBoundaryProps {
  resetKey?: string;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
  retryCount: number;
  message: string;
  showDiag: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    isChunkError: false,
    retryCount: 0,
    message: '',
    showDiag: false,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    const chunkErr = isChunkLoadError(error);
    return {
      hasError: true,
      isChunkError: chunkErr,
      message: error?.message || '页面数据渲染异常',
      showDiag: false,
    };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({
        hasError: false,
        isChunkError: false,
        retryCount: 0,
        message: '',
        showDiag: false,
      });
    }
  }

  private handleReload = () => {
    if (this.state.isChunkError || this.state.retryCount >= 1) {
      window.location.reload();
      return;
    }
    this.setState((prev) => ({
      hasError: false,
      isChunkError: false,
      retryCount: prev.retryCount + 1,
      message: '',
      showDiag: false,
    }));
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    const { isChunkError, message, showDiag } = this.state;
    return (
      <PublicStatusStage
        tone={isChunkError ? 'brand' : 'rose'}
        eyebrow={isChunkError ? '版本已更新' : undefined}
        title={isChunkError ? '页面资源已更新，请刷新加载' : '当前页面加载异常'}
        description={
          isChunkError
            ? '系统刚刚发布了新版本或网络连接中断，刷新后即可恢复正常访问。'
            : '异常仅影响当前视图，其他业务菜单不受影响。'
        }
        icon={
          isChunkError ? (
            <RefreshCw className="h-6 w-6" />
          ) : (
            <AlertTriangle className="h-6 w-6" />
          )
        }
        extra={
          message && !isChunkError ? (
            <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-left">
              <button
                type="button"
                onClick={() => this.setState((prev) => ({ showDiag: !prev.showDiag }))}
                className="flex w-full items-center justify-between px-3.5 py-2 text-[11.5px] font-medium text-slate-600 transition hover:bg-slate-100/70"
              >
                <span>查看诊断信息</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-200 ${
                    showDiag ? 'rotate-180' : ''
                  }`}
                />
              </button>
              <AnimatePresence initial={false}>
                {showDiag && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.18, ease: STATUS_EASE }}
                    className="overflow-hidden"
                  >
                    <div className="border-t border-[#E2E8F0] px-3.5 py-2.5 break-all font-mono text-[10.5px] leading-relaxed text-slate-500">
                      {message}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : undefined
        }
        actions={
          <>
            <button type="button" onClick={this.handleReload} className="oa-btn-primary text-xs">
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{isChunkError ? '刷新页面' : '重新加载当前页'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.href = withRouterBase('/application/synergy/enterprisePortal');
              }}
              className="oa-btn-ghost text-xs"
            >
              <Home className="h-3.5 w-3.5" />
              <span>返回企业门户</span>
            </button>
          </>
        }
      />
    );
  }
}

export const ForbiddenPage: React.FC<{
  requiredRole?: string;
  title?: string;
  description?: string;
  fullScreen?: boolean;
  roleAttr?: 'alert' | 'status';
}> = ({
  requiredRole = '系统管理员',
  title = '暂无访问权限',
  description,
  fullScreen = true,
  roleAttr,
}) => {
  const navigate = useNavigate();
  const isDefaultAdmin = !requiredRole || requiredRole === '系统管理员' || requiredRole === '管理员';
  const hintText =
    description ||
    (isDefaultAdmin
      ? '当前账号未开通管理员权限，请联系系统管理员授权。'
      : `当前账号未开通「${requiredRole}」权限，请联系系统管理员授权。`);

  return (
    <PublicStatusStage
      tone="brand"
      eyebrow="403"
      title={title}
      description={hintText}
      icon={<Lock className="h-6 w-6" />}
      fullScreen={fullScreen}
      role={roleAttr}
      actions={
        <>
          <button
            type="button"
            onClick={() => window.history.state?.idx > 0 ? navigate(-1) : navigate('/application/synergy/enterprisePortal', { replace: true })}
            className="oa-btn-ghost text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>返回上一页</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/application/synergy/enterprisePortal')}
            className="oa-btn-primary text-xs"
          >
            <Home className="h-3.5 w-3.5" />
            <span>返回工作台</span>
          </button>
        </>
      }
    />
  );
};

export const NotFoundPage: React.FC = () => {
  const navigate = useNavigate();
  return (
    <PublicStatusStage
      tone="amber"
      eyebrow="404"
      title="找不到这个页面"
      description="链接可能已失效，或页面已移至其他位置。"
      icon={<ShieldAlert className="h-6 w-6" />}
      actions={
        <>
          <button
            type="button"
            onClick={() => window.history.state?.idx > 0 ? navigate(-1) : navigate('/application/synergy/enterprisePortal', { replace: true })}
            className="oa-btn-ghost text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>返回上一页</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/application/synergy/enterprisePortal')}
            className="oa-btn-primary text-xs"
          >
            <Home className="h-3.5 w-3.5" />
            <span>返回工作台</span>
          </button>
        </>
      }
    />
  );
};

export const FeatureLockedPage: React.FC<{
  featureLabel?: string;
  editionName: string;
  isAdmin?: boolean;
}> = ({ featureLabel = '该功能模块', editionName, isAdmin = false }) => {
  const navigate = useNavigate();
  return (
    <PublicStatusStage
      tone="brand"
      title={`${featureLabel}在当前版本未启用`}
      description={
        <>
          当前运行版本：<strong className="font-semibold text-slate-800">{editionName}</strong>
          。如需使用该模块，请联系系统管理员开启。
        </>
      }
      icon={<Lock className="h-6 w-6" />}
      actions={
        <>
          <button
            type="button"
            onClick={() => navigate('/application/synergy/enterprisePortal')}
            className="oa-btn-ghost text-xs"
          >
            <Home className="h-3.5 w-3.5" />
            <span>返回企业门户</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => navigate('/admin/system/portal-auth')}
              className="oa-btn-brand text-xs"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>管理功能权限</span>
            </button>
          )}
        </>
      }
    />
  );
};
