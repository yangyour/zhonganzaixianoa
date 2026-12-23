import React from 'react';
import { AlertTriangle, ArrowLeft, Lock, RefreshCw, ShieldAlert, UserCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useOAStore } from '@/store/OAStoreContext';

interface ErrorBoundaryProps {
  resetKey?: string;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || '页面数据渲染异常' };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex min-h-[420px] w-full items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-[#DCE3EE] bg-white p-7 text-center shadow-[0_6px_24px_rgba(15,23,42,0.06)]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-[#DC2626] ring-1 ring-rose-200/80">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h3 className="mt-4 text-[15px] font-semibold text-slate-900">当前功能模块暂时加载异常</h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
            异常已安全隔离在当前视图内，其他业务菜单与审批功能不受影响。
          </p>
          {this.state.message && (
            <div className="mt-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-left font-mono text-[11px] text-slate-600">
              {this.state.message}
            </div>
          )}
          <div className="mt-5 flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="oa-btn-primary text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重新加载当前页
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
  const { switchPersona } = useOAStore();
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#F7F9FC] p-6">
      <div className="w-full max-w-md rounded-2xl border border-[#DCE3EE] bg-white p-8 text-center shadow-[0_10px_32px_rgba(15,23,42,0.07)]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#2356D8] ring-1 ring-[#C7D8FE]">
          <Lock className="h-6 w-6" />
        </div>
        <div className="mt-3 text-xs font-bold tracking-wider text-[#2356D8]">403 ACCESS DENIED</div>
        <h2 className="mt-1.5 text-lg font-bold text-slate-900">暂无访问管理后台权限</h2>
        <p className="mt-2 text-xs leading-relaxed text-slate-500">
          当前登录角色未授予「{requiredRole}」访问权限，系统已自动拦截越权进入管理后台。如需演示管理员功能，可一键切回管理员视角。
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('/application/synergy/enterprisePortal')}
            className="oa-btn-ghost text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回企业门户
          </button>
          <button
            type="button"
            onClick={() => switchPersona('admin')}
            className="oa-btn-primary text-xs"
          >
            <UserCheck className="h-3.5 w-3.5" />
            切回系统管理员视角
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
        <div className="mt-3 text-xs font-bold tracking-wider text-slate-400">404 NOT FOUND</div>
        <h2 className="mt-1.5 text-base font-bold text-slate-900">未找到对应的业务页面</h2>
        <p className="mt-1.5 text-xs text-slate-500">
          该访问地址不存在或已调整，请返回企业门户或通过左侧导航进入对应业务模块。
        </p>
        <div className="mt-5 flex justify-center">
          <button
            type="button"
            onClick={() => navigate('/application/synergy/enterprisePortal')}
            className="oa-btn-primary text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回企业门户
          </button>
        </div>
      </div>
    </div>
  );
};
