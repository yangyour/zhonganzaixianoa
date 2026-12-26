import React from 'react';
import { AlertTriangle, ArrowLeft, Lock, RefreshCw, ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { isChunkLoadError } from '@/utils/lazyRetry';

export const RouteFallback: React.FC = () => (
  <div className="flex min-h-[320px] w-full items-center justify-center bg-[#F7F9FC] p-8">
    <div className="flex items-center gap-2.5 rounded-full border border-[#DCE3EE] bg-white px-4 py-2 text-xs font-medium text-slate-600 shadow-sm">
      <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#2356D8]" />
      <span>正在加载页面...</span>
    </div>
  </div>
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
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, isChunkError: false, retryCount: 0, message: '' };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    const chunkErr = isChunkLoadError(error);
    return {
      hasError: true,
      isChunkError: chunkErr,
      message: error?.message || '页面数据渲染异常',
    };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, isChunkError: false, retryCount: 0, message: '' });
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
    }));
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    const { isChunkError, message } = this.state;
    return (
      <div className="flex min-h-[420px] w-full items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-[#DCE3EE] bg-white p-7 text-center shadow-[0_6px_24px_rgba(15,23,42,0.06)]">
          <div
            className={`mx-auto flex h-12 w-12 items-center justify-center rounded-xl ring-1 ${
              isChunkError
                ? 'bg-[#EEF3FF] text-[#2356D8] ring-[#C7D8FE]'
                : 'bg-rose-50 text-[#DC2626] ring-rose-200/80'
            }`}
          >
            {isChunkError ? <RefreshCw className="h-5 w-5" /> : <AlertTriangle className="h-6 w-6" />}
          </div>
          <h3 className="mt-4 text-[15px] font-semibold text-slate-900">
            {isChunkError ? '页面资源已更新，请刷新加载' : '当前页面加载异常'}
          </h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
            {isChunkError
              ? '系统刚刚发布了新版本或网络连接中断，刷新后即可恢复正常访问。'
              : '异常仅影响当前视图，其他业务菜单不受影响。'}
          </p>
          {message && !isChunkError && (
            <details className="mt-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-left text-[11px] text-slate-500">
              <summary className="cursor-pointer select-none font-medium text-slate-600">
                查看诊断信息
              </summary>
              <div className="mt-1.5 break-all font-mono text-[10px] text-slate-500">
                {message}
              </div>
            </details>
          )}
          <div className="mt-5 flex items-center justify-center gap-2.5">
            <button type="button" onClick={this.handleReload} className="oa-btn-primary text-xs">
              <RefreshCw className="h-3.5 w-3.5" />
              {isChunkError ? '刷新页面' : '重新加载当前页'}
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.href = '/application/synergy/enterprisePortal';
              }}
              className="oa-btn-ghost text-xs"
            >
              返回企业门户
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export const ForbiddenPage: React.FC<{ requiredRole?: string }> = ({ requiredRole = '系统管理员' }) => {
  const navigate = useNavigate();
  const isDefaultAdmin = !requiredRole || requiredRole === '系统管理员' || requiredRole === '管理员';
  const hintText = isDefaultAdmin
    ? '当前账号未开通管理员权限，请联系系统管理员授权。'
    : `当前账号未开通「${requiredRole}」权限，请联系系统管理员授权。`;
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#F7F9FC] p-6">
      <div className="w-full max-w-[468px] rounded-2xl border border-[#DCE3EE] bg-white p-8 text-center shadow-[0_10px_32px_rgba(15,23,42,0.06)]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#2356D8] ring-1 ring-[#C7D8FE]">
          <Lock className="h-5 w-5" />
        </div>
        <div className="mt-3.5 text-[11px] font-semibold tracking-[0.12em] text-[#2356D8]">
          403 ACCESS DENIED
        </div>
        <h2 className="mt-1.5 text-lg font-bold text-slate-900">暂无访问权限</h2>
        <p className="mt-2 text-xs leading-relaxed text-slate-500">
          {hintText}
        </p>
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={() => navigate('/application/synergy/enterprisePortal')}
            className="oa-btn-primary text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回工作台
          </button>
        </div>
      </div>
    </div>
  );
};

export const NotFoundPage: React.FC = () => {
  const navigate = useNavigate();
  return (
    <div className="flex min-h-[460px] w-full items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-[#DCE3EE] bg-white p-8 text-center shadow-[0_6px_24px_rgba(15,23,42,0.05)]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-[#D97706] ring-1 ring-amber-200/80">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <div className="mt-3 text-[11px] font-semibold tracking-[0.12em] text-slate-400">
          404 NOT FOUND
        </div>
        <h2 className="mt-1.5 text-base font-bold text-slate-900">未找到对应的业务页面</h2>
        <p className="mt-1.5 text-xs text-slate-500">
          该页面不存在或已调整，请返回工作台继续操作。
        </p>
        <div className="mt-5 flex justify-center">
          <button
            type="button"
            onClick={() => navigate('/application/synergy/enterprisePortal')}
            className="oa-btn-primary text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回工作台
          </button>
        </div>
      </div>
    </div>
  );
};
