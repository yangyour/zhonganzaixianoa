import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Smartphone,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { useOAStore } from '@/store/OAStoreContext';
import { Modal } from '@/components/common/Modal';
import { authApi, isRemoteApiMode } from '@/services/api/auth.api';
import type { RolePersonaId } from '@/types/oa';

type AuthTab = 'password' | 'sms' | 'sso';

const remote = isRemoteApiMode();
const REMEMBER_ACCOUNT_KEY = 'zhonganoa_remembered_username';

const SCOPE_LABELS: Record<string, string> = {
  ALL: '全局管理',
  DEPT_AND_SUB: '部门统筹',
  SELF_ONLY: '个人负责',
  BUSINESS_RELATED: '项目协同',
};

export const LoginPage: React.FC = () => {
  const { login, loginWithSSO, pushToast } = useOAStore();
  const navigate = useNavigate();

  const [authTab, setAuthTab] = useState<AuthTab>('password');
  const [username, setUsername] = useState(() => {
    try {
      return localStorage.getItem(REMEMBER_ACCOUNT_KEY) || (remote ? '' : 'admin');
    } catch {
      return remote ? '' : 'admin';
    }
  });
  const [password, setPassword] = useState(remote ? '' : '123');
  const [phone, setPhone] = useState('13800138000');
  const [smsCode, setSmsCode] = useState('');
  const [smsCooldown, setSmsCooldown] = useState(0);
  const [issuedSms, setIssuedSms] = useState<{ phone: string; code: string } | null>(null);
  const issuedSmsRef = useRef<{ phone: string; code: string } | null>(null);
  const [selectedPersona, setSelectedPersona] = useState<RolePersonaId>(() => {
    try {
      const saved = localStorage.getItem(REMEMBER_ACCOUNT_KEY);
      const matched = BRAND_CONFIG.demoPersonas.find((p) => p.username === saved);
      return matched?.id || 'admin';
    } catch {
      return 'admin';
    }
  });
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [ssoLoadingMethod, setSsoLoadingMethod] = useState<string | null>(null);
  const [showPwd, setShowPwd] = useState(false);
  const [remember, setRemember] = useState(true);
  const [forgotOpen, setForgotOpen] = useState(false);

  useEffect(() => {
    if (smsCooldown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setSmsCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [smsCooldown]);

  const activePersona = useMemo(
    () =>
      BRAND_CONFIG.demoPersonas.find((p) => p.id === selectedPersona) ||
      BRAND_CONFIG.demoPersonas[0],
    [selectedPersona]
  );

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg('');

    const trimmedUser = username.trim();
    if (!trimmedUser || !password.trim()) {
      setErrorMsg('请输入企业账号和登录密码');
      return;
    }

    setSubmitting(true);
    try {
      const res = await authApi.login(trimmedUser, password);
      try {
        if (remember) localStorage.setItem(REMEMBER_ACCOUNT_KEY, trimmedUser);
        else localStorage.removeItem(REMEMBER_ACCOUNT_KEY);
      } catch {
        // ignore storage error
      }

      if (res.data.source === 'remote') {
        loginWithSSO('账号密码', res.data.user.personaId || 'sales');
      } else {
        login(trimmedUser, password);
      }
      navigate('/application/synergy/enterprisePortal');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '账号或密码错误，请核对后重新输入';
      setErrorMsg(msg);
      pushToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSmsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg('');
    const trimmedPhone = phone.trim();
    const trimmedCode = smsCode.trim();
    if (!/^1\d{10}$/.test(trimmedPhone)) {
      setErrorMsg('请输入有效的 11 位手机号');
      return;
    }

    const phoneMatched = BRAND_CONFIG.demoPersonas.find((p) => p.phone === trimmedPhone);
    if (!phoneMatched) {
      const msg = '该手机号未绑定企业账号';
      setErrorMsg(msg);
      pushToast(msg, 'error');
      return;
    }

    const activeChallenge = issuedSmsRef.current || issuedSms;
    if (!trimmedCode) {
      setErrorMsg(
        activeChallenge && activeChallenge.phone === trimmedPhone
          ? '请输入短信验证码'
          : '请先点击获取验证码'
      );
      return;
    }
    if (
      !activeChallenge ||
      activeChallenge.phone !== trimmedPhone ||
      trimmedCode !== activeChallenge.code
    ) {
      setErrorMsg('验证码错误，请重新输入');
      return;
    }

    setSubmitting(true);
    try {
      const res = await authApi.login(phoneMatched.username, '123');
      try {
        if (remember) localStorage.setItem(REMEMBER_ACCOUNT_KEY, phoneMatched.username);
      } catch {
        // ignore storage error
      }
      issuedSmsRef.current = null;
      setIssuedSms(null);
      loginWithSSO('手机验证码', res.data.user.personaId || phoneMatched.id);
      navigate('/application/synergy/enterprisePortal');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '验证码登录失败，请稍后重试';
      setErrorMsg(msg);
      pushToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendSms = () => {
    if (smsCooldown > 0) return;
    const trimmedPhone = phone.trim();
    if (!/^1\d{10}$/.test(trimmedPhone)) {
      setErrorMsg('请先输入有效的 11 位手机号');
      return;
    }
    const phoneMatched = BRAND_CONFIG.demoPersonas.find((p) => p.phone === trimmedPhone);
    if (!phoneMatched) {
      const msg = '该手机号未绑定企业账号';
      setErrorMsg(msg);
      pushToast(msg, 'error');
      return;
    }
    const generatedCode = String(Math.floor(100000 + Math.random() * 900000));
    const nextChallenge = { phone: trimmedPhone, code: generatedCode };
    issuedSmsRef.current = nextChallenge;
    setIssuedSms(nextChallenge);
    setErrorMsg('');
    setSmsCooldown(60);
    pushToast(`验证码 ${generatedCode} 已发送至绑定手机`, 'info');
  };

  const handleSsoClick = async (method: '企业微信 SSO' | '钉钉统一认证' | 'LDAP 域控') => {
    if (submitting) return;
    setErrorMsg('');
    setSubmitting(true);
    setSsoLoadingMethod(method);
    try {
      const res = await authApi.login(activePersona.username, '123');
      try {
        if (remember) localStorage.setItem(REMEMBER_ACCOUNT_KEY, activePersona.username);
      } catch {
        // ignore storage error
      }
      loginWithSSO(method, res.data.user.personaId || activePersona.id);
      navigate('/application/synergy/enterprisePortal');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '单点登录失败，请稍后重试';
      setErrorMsg(msg);
      pushToast(msg, 'error');
    } finally {
      setSubmitting(false);
      setSsoLoadingMethod(null);
    }
  };

  const applyPersonaQuickFill = (personaId: RolePersonaId) => {
    const p = BRAND_CONFIG.demoPersonas.find((item) => item.id === personaId);
    if (!p) return;
    setSelectedPersona(personaId);
    setUsername(p.username);
    setPassword('123');
    setPhone(p.phone);
    setSmsCode('');
    setSmsCooldown(0);
    issuedSmsRef.current = null;
    setIssuedSms(null);
    setErrorMsg('');
  };

  const previewCapabilities = [
    { label: '系统与组织管理', ok: activePersona.isAdmin },
    {
      label: '流程审批协同',
      ok: activePersona.isAdmin || activePersona.permissions.includes('workflow:batchApprove'),
    },
    {
      label: '业务报表导出',
      ok:
        activePersona.id !== 'sales_peer' &&
        (activePersona.isAdmin || activePersona.permissions.includes('data:export')),
    },
    {
      label: '完整客户与财务视图',
      ok:
        activePersona.isAdmin ||
        (activePersona.permissions.includes('field:unmaskPhone') &&
          activePersona.permissions.includes('field:unmaskAmount')),
    },
  ];

  const platformDisplayName = BRAND_CONFIG.platformName.split('（')[0];

  return (
    <div className="flex min-h-screen bg-white text-slate-900">
      {/* 左侧：商务蓝铂视觉区 + 左下角体验角色快捷选择 */}
      <div className="relative hidden flex-col justify-between overflow-hidden border-r border-[#E2E8F0] bg-[#F3F6FA] px-10 py-9 lg:flex lg:w-[52%] xl:px-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.65]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(35,86,216,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(35,86,216,0.06) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
            maskImage: 'radial-gradient(ellipse 78% 74% at 50% 45%, black 26%, transparent 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[44%] h-[380px] w-[380px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-40 blur-3xl"
          style={{ background: 'radial-gradient(circle, rgba(35,86,216,0.16), transparent 70%)' }}
        />

        {/* 顶部品牌标识 */}
        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2356D8] text-white shadow-[0_2px_10px_rgba(35,86,216,0.28)]">
              <svg viewBox="0 0 24 24" fill="none" className="h-[17px] w-[17px]" aria-hidden="true">
                <rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2" fill="currentColor" fillOpacity="0.95" />
                <rect x="13" y="3.5" width="7.5" height="7.5" rx="2" fill="currentColor" fillOpacity="0.45" />
                <rect x="3.5" y="13" width="7.5" height="7.5" rx="2" fill="currentColor" fillOpacity="0.45" />
                <path
                  d="M14.2 16.75L16.3 18.85L20.1 14.65"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <span className="text-[15px] font-bold tracking-tight text-slate-900">
              {BRAND_CONFIG.shortName}
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-[#2356D8]" />
            企业独立部署
          </span>
        </div>

        {/* 中部：当前选中角色概览单层平面浮卡 */}
        {remote && (
          <div className="relative z-10 flex flex-col items-center gap-5">
            <ShieldCheck className="h-24 w-24 text-[#2356D8]" strokeWidth={1.25} />
            <span className="text-2xl font-semibold tracking-wide text-slate-900">{platformDisplayName}</span>
          </div>
        )}
        {!remote && <motion.div
          key={activePersona.id}
          initial={{ opacity: 0.85, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.24, 1, 0.4, 1] }}
          className="relative z-10 mx-auto my-6 w-full max-w-[468px]"
        >
          <div className="overflow-hidden rounded-2xl border border-[#DCE3EE] bg-white/95 shadow-[0_14px_38px_rgba(15,23,42,0.06)] backdrop-blur-md">
            <div className="flex items-center justify-between border-b border-[#EDF2F7] px-6 py-5">
              <div className="flex items-center gap-3.5">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#2356D8] text-[13px] font-bold text-white shadow-sm">
                  {activePersona.avatarText}
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-bold text-slate-900">
                      {activePersona.name}
                    </span>
                    <span className="text-xs font-medium text-[#2356D8]">
                      {activePersona.role.split('（')[0]}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-slate-400">
                    {activePersona.department}
                  </div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#0F8A5F]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#0F8A5F]" />
                {SCOPE_LABELS[activePersona.dataScope] || '标准工作台'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-x-6 gap-y-3.5 px-6 py-5 text-xs">
              {previewCapabilities.map((item) => (
                <div key={item.label} className="flex items-center justify-between gap-2">
                  <span
                    className={`truncate font-medium ${
                      item.ok ? 'text-slate-700' : 'text-slate-400'
                    }`}
                  >
                    {item.label}
                  </span>
                  {item.ok ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#0F8A5F]">
                      <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                      已开通
                    </span>
                  ) : (
                    <span className="shrink-0 text-[11px] font-medium text-slate-400">受限</span>
                  )}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-3 divide-x divide-[#EDF2F7] border-t border-[#EDF2F7] bg-[#FAFBFD]/85 py-4 text-xs">
              <div className="px-5">
                <div className="text-[11px] text-slate-400">年度目标达成</div>
                <div className="mt-1 text-[15px] font-bold tabular-nums text-slate-900">111.7%</div>
              </div>
              <div className="px-5">
                <div className="text-[11px] text-slate-400">年度直签总额</div>
                <div className="mt-1 text-[15px] font-bold tabular-nums text-[#2356D8]">¥13,175万</div>
              </div>
              <div className="px-5">
                <div className="text-[11px] text-slate-400">集成核心系统</div>
                <div className="mt-1 text-[15px] font-bold tabular-nums text-[#0F8A5F]">5 套</div>
              </div>
            </div>
          </div>
        </motion.div>}

        {/* 左下角：扁平单层体验角色快捷选择 + 极简版权 */}
        <div className="relative z-10 space-y-4">
          {!remote && <div className="border-t border-[#DCE3EE]/80 pt-4">
            <div className="mb-2.5 flex items-center justify-between text-[11.5px]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <UserCheck className="h-3.5 w-3.5 text-[#2356D8]" />
                体验角色快捷选择
              </span>
              <span className="text-[11px] text-slate-400">点击自动填充登录信息</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {BRAND_CONFIG.demoPersonas.map((p) => {
                const active = selectedPersona === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPersonaQuickFill(p.id)}
                    className={`rounded-lg px-3 py-2 text-left transition ${
                      active
                        ? 'bg-white text-[#1D46B8] shadow-[0_2px_8px_rgba(35,86,216,0.10)] ring-1 ring-[#2356D8]'
                        : 'bg-white/60 text-slate-700 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[12px] font-semibold">
                      <span className="truncate">{p.name}</span>
                      <span className="font-mono text-[10px] font-normal text-slate-400">
                        {p.username}
                      </span>
                    </div>
                    <div
                      className={`mt-0.5 truncate text-[10.5px] ${
                        active ? 'text-[#2356D8]/85' : 'text-slate-500'
                      }`}
                    >
                      {p.role.split('（')[0]}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>}

          <div className="flex items-center justify-between border-t border-[#DCE3EE]/70 pt-3 text-[11px] text-slate-500">
            <span>{BRAND_CONFIG.copyright}</span>
            {!remote && <span>支持 AD/LDAP · 企业微信 · 钉钉单点登录</span>}
          </div>
        </div>
      </div>

      {/* 右侧：纯净聚焦的企业登录表单区（顶部固定锚定，切换认证方式 0px 垂直跳动） */}
      <div className="flex flex-1 flex-col px-6 py-8 sm:px-12 sm:py-10">
        <div className="flex shrink-0 items-center justify-between lg:justify-end">
          <div className="flex items-center gap-2 lg:hidden">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2356D8] text-xs font-semibold text-white">
              智
            </div>
            <span className="text-sm font-bold text-slate-900">{BRAND_CONFIG.shortName}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#D8E0EB] bg-[#F8FAFC] px-3 py-1 text-xs font-medium text-slate-600">
            <Building2 className="h-3.5 w-3.5 text-[#2356D8]" />
            <span>企业统一身份认证</span>
          </div>
        </div>

        <div className="flex-1 pt-12 sm:pt-16 lg:pt-20">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="mx-auto min-h-[340px] w-full max-w-[384px]"
        >
          <h1 className="text-[24px] font-bold tracking-tight text-slate-900">统一门户登录</h1>

          {/* 弹性滑块认证方式切换 */}
          {!remote && <div className="mt-6 grid grid-cols-3 gap-1 rounded-[11px] bg-[#EEF2F7] p-1 text-xs font-medium">
            {[
              { id: 'password' as const, label: '账号密码', icon: KeyRound },
              { id: 'sms' as const, label: '手机验证码', icon: Smartphone },
              { id: 'sso' as const, label: '企业 SSO', icon: ShieldCheck },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = authTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setAuthTab(tab.id);
                    setErrorMsg('');
                  }}
                  className={`relative flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                    active ? 'font-semibold text-[#1D46B8]' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="login-auth-tab-pill"
                      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                      className="absolute inset-0 rounded-lg bg-white shadow-[0_1px_3px_rgba(15,23,42,0.08)]"
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5" />
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>}

          {authTab === 'password' && (
            <form onSubmit={(e) => void handlePasswordSubmit(e)} className="mt-6 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-600">企业账号</label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={username}
                    onChange={(e) => {
                      const val = e.target.value;
                      setUsername(val);
                      setErrorMsg('');
                      const matched = BRAND_CONFIG.demoPersonas.find(
                        (p) => p.username === val.trim().toLowerCase()
                      );
                      if (matched) setSelectedPersona(matched.id);
                    }}
                    placeholder="请输入企业账号"
                    autoComplete="username"
                    className="oa-input h-[42px] pl-9 pr-8"
                  />
                  {username && (
                    <button
                      type="button"
                      onClick={() => {
                        setUsername('');
                        setErrorMsg('');
                      }}
                      aria-label="清空账号"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 transition hover:text-slate-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-600">登录密码</label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type={showPwd ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setErrorMsg('');
                    }}
                    placeholder="请输入登录密码"
                    autoComplete="current-password"
                    className="oa-input h-[42px] pl-9 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    aria-label={showPwd ? '隐藏密码' : '显示密码'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition hover:text-slate-700"
                  >
                    {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-0.5 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-2 text-slate-500">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="rounded border-[#CBD5E1]"
                  />
                  记住登录账号
                </label>
                <button
                  type="button"
                  onClick={() => setForgotOpen(true)}
                  className="font-medium text-slate-500 transition hover:text-[#2356D8]"
                >
                  忘记密码
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="oa-btn-primary mt-2 h-[42px] w-full justify-center text-[13.5px] font-semibold"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>验证登录中...</span>
                  </>
                ) : (
                  <>
                    <span>进入工作台</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {authTab === 'sms' && (
            <form onSubmit={(e) => void handleSmsSubmit(e)} className="mt-6 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-600">
                  企业绑定手机号
                </label>
                <input
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    issuedSmsRef.current = null;
                    setIssuedSms(null);
                    setErrorMsg('');
                  }}
                  placeholder="请输入 11 位手机号"
                  className="oa-input h-[42px] tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-600">
                  短信验证码
                </label>
                <div className="flex gap-2">
                  <input
                    value={smsCode}
                    onChange={(e) => {
                      setSmsCode(e.target.value);
                      setErrorMsg('');
                    }}
                    placeholder="6 位验证码"
                    className="oa-input h-[42px] flex-1 tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={smsCooldown > 0 || submitting}
                    onClick={handleSendSms}
                    className="oa-btn-ghost h-[42px] shrink-0 px-3.5 text-xs tabular-nums"
                  >
                    {smsCooldown > 0 ? `${smsCooldown}s 后重发` : '获取验证码'}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="oa-btn-primary mt-2 h-[42px] w-full justify-center text-[13.5px] font-semibold"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>验证登录中...</span>
                  </>
                ) : (
                  <>
                    <span>验证并进入工作台</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {authTab === 'sso' && (
            <div className="mt-6 space-y-2.5">
              {BRAND_CONFIG.ssoProviders.map((prov) => {
                const isProviderLoading = submitting && ssoLoadingMethod === prov.authMethod;
                return (
                  <button
                    key={prov.id}
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSsoClick(prov.authMethod)}
                    className="group flex h-12 w-full items-center justify-between rounded-xl border border-[#D8E0EB] bg-white px-4 text-xs font-semibold text-slate-800 transition hover:border-[#2356D8] hover:bg-[#F5F8FF] hover:text-[#1D46B8] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EEF3FF] text-[#2356D8] transition group-hover:bg-[#2356D8] group-hover:text-white">
                        {isProviderLoading ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <ShieldCheck className="h-4 w-4" />
                        )}
                      </span>
                      <span>
                        {isProviderLoading ? `正在通过 ${prov.label} 登录...` : `使用 ${prov.label} 单点登录`}
                      </span>
                    </span>
                    <ArrowRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-[#2356D8]" />
                  </button>
                );
              })}
            </div>
          )}

          <AnimatePresence>
            {errorMsg && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="mt-4 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-[#DC2626]"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 窄屏兜底：扁平体验角色快捷选择 */}
          {!remote && <div className="mt-6 border-t border-[#EDF2F7] pt-4 lg:hidden">
            <div className="mb-2.5 flex items-center justify-between text-[11px] font-semibold text-slate-600">
              <span>体验角色快捷选择</span>
              <span className="font-normal text-slate-400">点击自动填充</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {BRAND_CONFIG.demoPersonas.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPersonaQuickFill(p.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-left text-[11px] transition ${
                    selectedPersona === p.id
                      ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                      : 'bg-[#F3F6FA] text-slate-700 hover:bg-[#E8EEF6]'
                  }`}
                >
                  <div className="truncate">{p.name}</div>
                  <div className="truncate text-[10px] opacity-70">{p.role.split('（')[0]}</div>
                </button>
              ))}
            </div>
          </div>}
        </motion.div>
        </div>

        <div className="mt-auto pt-6 text-center text-[11px] text-slate-400 lg:text-right">
          {platformDisplayName}
        </div>
      </div>

      <Modal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title="找回密码"
        footer={
          <button
            type="button"
            onClick={() => {
              setForgotOpen(false);
              if (!remote) pushToast('已提交密码重置申请给系统管理员', 'info');
            }}
            className="oa-btn-primary text-xs"
          >
            {remote ? '知道了' : '提交重置申请'}
          </button>
        }
      >
        <p className="text-xs leading-relaxed text-slate-600">
          {remote ? '请联系系统管理员重置登录密码。' : '支持通过企业域控自助修改密码，或点击下方按钮通知系统管理员协助重置。'}
        </p>
      </Modal>
    </div>
  );
};
