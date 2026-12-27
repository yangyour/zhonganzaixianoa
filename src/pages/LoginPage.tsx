import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  FileSignature,
  GitPullRequestArrow,
  KeyRound,
  Loader2,
  Lock,
  PackageCheck,
  ShieldCheck,
  Smartphone,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { useOAStore } from '@/store/OAStoreContext';
import { Modal } from '@/components/common/Modal';
import { DuoStatusErrIcon } from '@/components/common/ArtisanIcons';
import { FormattedMetricValue } from '@/components/ui/StripeKit';
import { authApi, isRemoteApiMode } from '@/services/api/auth.api';
import { tenantApi } from '@/services/api/tenant.api';
import type { RolePersonaId } from '@/types/oa';

type AuthTab = 'password' | 'sms' | 'sso';

const AUTH_TAB_ORDER: AuthTab[] = ['password', 'sms', 'sso'];
const LOGIN_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const remote = isRemoteApiMode();
const REMEMBER_ACCOUNT_KEY = 'zhonganoa_remembered_username';

const SCOPE_LABELS: Record<string, string> = {
  ALL: '全局管理',
  DEPT_AND_SUB: '部门统筹',
  SELF_ONLY: '个人负责',
  BUSINESS_RELATED: '项目协同',
};

const WORKSPACE_PILLARS = [
  {
    id: 'synergy',
    title: '协同与审批',
    meta: '企业门户 · 流程中心',
    detail: '待办审批流转 · 团队工作日报 · 企业公告与知识库',
    barCls: 'from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]',
    Icon: GitPullRequestArrow,
    chipCls:
      'border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] to-[#DBEAFE] text-[#1D4ED8]',
    activeRing: 'border-[#93B4FD] bg-white shadow-[0_8px_22px_-8px_rgba(35,86,216,0.20)]',
    dotCls: 'bg-[#2356D8]',
  },
  {
    id: 'crm',
    title: '客户与商机',
    meta: '客户档案 · 项目推进',
    detail: '客户 360° 档案 · 线索池转化 · 商机管道与报价审批',
    barCls: 'from-[#10B981] to-[#0D9488]',
    Icon: Building2,
    chipCls:
      'border-[#96E0C3] bg-gradient-to-br from-[#F0FDF9] to-[#D1FAE5] text-[#047857]',
    activeRing: 'border-[#6EE7B7] bg-white shadow-[0_8px_22px_-8px_rgba(15,138,95,0.18)]',
    dotCls: 'bg-[#0F8A5F]',
  },
  {
    id: 'commerce',
    title: '合同与财务',
    meta: '签章履约 · 回款核销',
    detail: '销售与采购合同 · 电子签章归档 · 收付款核销与开票',
    barCls: 'from-[#F59E0B] to-[#EA580C]',
    Icon: FileSignature,
    chipCls:
      'border-[#FBC882] bg-gradient-to-br from-[#FFFDF5] to-[#FEF3C7] text-[#B45309]',
    activeRing: 'border-[#FCD34D] bg-white shadow-[0_8px_22px_-8px_rgba(217,119,6,0.18)]',
    dotCls: 'bg-[#D97706]',
  },
  {
    id: 'delivery',
    title: '交付与经营',
    meta: '实施验收 · 续费分析',
    detail: 'PMP 项目交付 · 400 与 MSP 工单 · 维保续费与目标分析',
    barCls: 'from-[#06B6D4] to-[#0284C7]',
    Icon: PackageCheck,
    chipCls:
      'border-[#96DFF2] bg-gradient-to-br from-[#ECFEFF] to-[#CFFAFE] text-[#0E7490]',
    activeRing: 'border-[#67E8F9] bg-white shadow-[0_8px_22px_-8px_rgba(14,116,144,0.18)]',
    dotCls: 'bg-[#0E7490]',
  },
] as const;

const BrandCrestSvg: React.FC<{ className?: string }> = ({ className = 'h-[18px] w-[18px]' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2" fill="currentColor" fillOpacity="0.96" />
    <rect x="13" y="3.5" width="7.5" height="7.5" rx="2" fill="currentColor" fillOpacity="0.48" />
    <rect x="3.5" y="13" width="7.5" height="7.5" rx="2" fill="currentColor" fillOpacity="0.48" />
    <path
      d="M14.2 16.75L16.3 18.85L20.1 14.65"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const LoginPage: React.FC = () => {
  const { login, loginWithSSO, pushToast } = useOAStore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const initialUrlTenant = (searchParams.get('tenant') || '').trim().toLowerCase();
  const [tenantCode, setTenantCode] = useState(
    initialUrlTenant && initialUrlTenant !== 'default' ? initialUrlTenant : ''
  );
  const [tenantPanelOpen, setTenantPanelOpen] = useState(
    Boolean(initialUrlTenant && initialUrlTenant !== 'default')
  );
  const [authTab, setAuthTab] = useState<AuthTab>('password');
  const [tabDirection, setTabDirection] = useState<1 | -1>(1);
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
  const [fieldError, setFieldError] = useState<'username' | 'password' | 'phone' | 'smsCode' | null>(null);
  const [errorSeq, setErrorSeq] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [ssoLoadingMethod, setSsoLoadingMethod] = useState<string | null>(null);
  const [showPwd, setShowPwd] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [loginSuccess, setLoginSuccess] = useState(false);
  const [remember, setRemember] = useState(true);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [activePillarIdx, setActivePillarIdx] = useState(0);
  const [pillarHovered, setPillarHovered] = useState(false);
  const showcaseRef = useRef<HTMLDivElement | null>(null);
  const usernameInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);
  const smsCodeInputRef = useRef<HTMLInputElement | null>(null);
  const redirectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
    };
  }, []);

  const handleShowcaseMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = showcaseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--lx', `${e.clientX - rect.left}px`);
    el.style.setProperty('--ly', `${e.clientY - rect.top}px`);
  };

  const triggerError = (
    msg: string,
    field: 'username' | 'password' | 'phone' | 'smsCode' | null = null
  ) => {
    setErrorMsg(msg);
    setFieldError(field);
    setErrorSeq((n) => n + 1);
    if (field === 'username') usernameInputRef.current?.focus();
    else if (field === 'password') passwordInputRef.current?.focus();
    else if (field === 'phone') phoneInputRef.current?.focus();
    else if (field === 'smsCode') smsCodeInputRef.current?.focus();
  };

  useEffect(() => {
    if (smsCooldown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setSmsCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [smsCooldown]);

  useEffect(() => {
    if (!remote || pillarHovered) return undefined;
    const timer = window.setInterval(() => {
      setActivePillarIdx((prev) => (prev + 1) % WORKSPACE_PILLARS.length);
    }, 3400);
    return () => window.clearInterval(timer);
  }, [pillarHovered]);

  const activePersona = useMemo(
    () =>
      BRAND_CONFIG.demoPersonas.find((p) => p.id === selectedPersona) ||
      BRAND_CONFIG.demoPersonas[0],
    [selectedPersona]
  );

  const switchAuthTab = (next: AuthTab) => {
    if (next === authTab) return;
    const prevIdx = AUTH_TAB_ORDER.indexOf(authTab);
    const nextIdx = AUTH_TAB_ORDER.indexOf(next);
    setTabDirection(nextIdx >= prevIdx ? 1 : -1);
    setAuthTab(next);
    setErrorMsg('');
    setFieldError(null);
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg('');
    setFieldError(null);

    const trimmedUser = username.trim();
    if (!trimmedUser) {
      triggerError('请输入企业账号', 'username');
      return;
    }
    if (!password.trim()) {
      triggerError('请输入登录密码', 'password');
      return;
    }

    setSubmitting(true);
    try {
      const normalizedTenant = tenantCode.trim().toLowerCase();
      const res = await tenantApi.loginWithTenantCode(
        trimmedUser,
        password,
        normalizedTenant || undefined
      );
      try {
        if (remember) localStorage.setItem(REMEMBER_ACCOUNT_KEY, trimmedUser);
        else localStorage.removeItem(REMEMBER_ACCOUNT_KEY);
      } catch {
        // ignore storage error
      }

      if (res.data.source === 'remote' || (normalizedTenant && normalizedTenant !== 'default')) {
        loginWithSSO('账号密码', res.data.user);
      } else {
        login(trimmedUser, password);
      }
      setLoginSuccess(true);
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
      redirectTimerRef.current = window.setTimeout(() => {
        redirectTimerRef.current = null;
        navigate('/application/synergy/enterprisePortal', { replace: true });
      }, 160);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '账号或密码错误，请核对后重新输入';
      triggerError(msg);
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
      triggerError('请输入有效的 11 位手机号', 'phone');
      return;
    }

    const phoneMatched = BRAND_CONFIG.demoPersonas.find((p) => p.phone === trimmedPhone);
    if (!phoneMatched) {
      const msg = '该手机号未绑定企业账号';
      triggerError(msg, 'phone');
      pushToast(msg, 'error');
      return;
    }

    const activeChallenge = issuedSmsRef.current || issuedSms;
    if (!trimmedCode) {
      triggerError(
        activeChallenge && activeChallenge.phone === trimmedPhone
          ? '请输入短信验证码'
          : '请先点击获取验证码',
        'smsCode'
      );
      return;
    }
    if (
      !activeChallenge ||
      activeChallenge.phone !== trimmedPhone ||
      trimmedCode !== activeChallenge.code
    ) {
      triggerError('验证码错误，请重新输入', 'smsCode');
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
      setLoginSuccess(true);
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
      redirectTimerRef.current = window.setTimeout(() => {
        redirectTimerRef.current = null;
        navigate('/application/synergy/enterprisePortal', { replace: true });
      }, 160);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '验证码登录失败，请稍后重试';
      triggerError(msg);
      pushToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendSms = () => {
    if (smsCooldown > 0) return;
    const trimmedPhone = phone.trim();
    if (!/^1\d{10}$/.test(trimmedPhone)) {
      triggerError('请先输入有效的 11 位手机号', 'phone');
      return;
    }
    const phoneMatched = BRAND_CONFIG.demoPersonas.find((p) => p.phone === trimmedPhone);
    if (!phoneMatched) {
      const msg = '该手机号未绑定企业账号';
      triggerError(msg, 'phone');
      pushToast(msg, 'error');
      return;
    }
    const generatedCode = String(Math.floor(100000 + Math.random() * 900000));
    const nextChallenge = { phone: trimmedPhone, code: generatedCode };
    issuedSmsRef.current = nextChallenge;
    setIssuedSms(nextChallenge);
    setErrorMsg('');
    setFieldError(null);
    setSmsCooldown(60);
    smsCodeInputRef.current?.focus();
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
      triggerError(msg);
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
    <div className="flex oa-min-dvh-screen bg-white text-slate-900 md:bg-[#F3F6FA] lg:bg-white">
      {/* 左侧：商务蓝铂视觉展台（独立部署光学徽章矩阵 / 演示角色工作台预览） */}
      <div
        ref={showcaseRef}
        onPointerMove={handleShowcaseMove}
        className="group/showcase relative hidden flex-col justify-between overflow-hidden border-r border-[#DCE4F0] bg-gradient-to-br from-[#F4F7FC] via-[#F2F6FB] to-[#EAF0FA] px-10 py-9 lg:flex lg:w-[53%] xl:px-14"
      >
        {/* 指针跟随柔和光学环境光 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover/showcase:opacity-100"
          style={{
            background:
              'radial-gradient(460px circle at var(--lx, 50%) var(--ly, 45%), rgba(35,86,216,0.09), transparent 72%)',
          }}
        />
        {/* 精密蓝铂工程网格 + 双层呼吸环境光场 */}
        <div
          aria-hidden="true"
          className="oa-blueprint-grid pointer-events-none absolute inset-0 opacity-90"
        />
        <div
          aria-hidden="true"
          className="oa-ambient-a pointer-events-none absolute -left-24 top-[14%] h-[420px] w-[420px] rounded-full blur-3xl"
          style={{
            background:
              'radial-gradient(circle, rgba(35,86,216,0.16) 0%, rgba(14,165,233,0.08) 48%, transparent 74%)',
          }}
        />
        <div
          aria-hidden="true"
          className="oa-ambient-b pointer-events-none absolute -bottom-24 right-[-10%] h-[380px] w-[380px] rounded-full blur-3xl"
          style={{
            background:
              'radial-gradient(circle, rgba(67,56,202,0.13) 0%, rgba(14,116,144,0.06) 52%, transparent 74%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-px bg-gradient-to-b from-transparent via-white/90 to-transparent"
        />

        {/* 顶部品牌标识 */}
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, ease: LOGIN_EASE }}
          className="relative z-10 flex items-center justify-between"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-[#1D4ED8] bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-white shadow-[0_4px_12px_-2px_rgba(37,99,235,0.44),inset_0_1px_0_rgba(255,255,255,0.38)]">
              <BrandCrestSvg className="h-[18px] w-[18px]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-[15.5px] font-bold tracking-tight text-slate-900">
                {BRAND_CONFIG.shortName}
              </span>
              <span className="rounded-[5px] border border-[#D4DFEE] bg-white/80 px-1.5 py-[1px] font-mono text-[10px] font-semibold text-slate-500 shadow-[inset_0_1px_0_#FFFFFF]">
                v{BRAND_CONFIG.version}
              </span>
            </div>
          </div>

          <span className="inline-flex items-center gap-2 rounded-full border border-[#D5DFEE] bg-white/85 px-3 py-1 text-[11.5px] font-medium text-slate-600 shadow-[0_1px_3px_rgba(15,23,42,0.04),inset_0_1px_0_#FFFFFF] backdrop-blur-sm">
            <span className="oa-live-beacon" />
            <span>企业独立部署</span>
          </span>
        </motion.div>

        {/* 中部核心视觉区 */}
        {remote ? (
          <motion.div
            initial={{ opacity: 0.72, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, ease: LOGIN_EASE }}
            className="relative z-10 mx-auto my-auto flex w-full max-w-[460px] flex-col items-center py-6"
          >
            {/* 精密光学同心轨道徽章 */}
            <div className="relative flex h-44 w-44 items-center justify-center">
              <span
                aria-hidden="true"
                className="oa-halo-breathe pointer-events-none absolute h-32 w-32 rounded-full"
                style={{
                  background:
                    'radial-gradient(circle, rgba(35,86,216,0.20) 0%, rgba(14,165,233,0.08) 55%, transparent 72%)',
                }}
              />
              {/* 外层缓旋虚线轨道 */}
              <div
                aria-hidden="true"
                className="cockpit-orbit-cw pointer-events-none absolute inset-0 rounded-full border border-dashed border-[#2356D8]/22"
              >
                <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-gradient-to-br from-[#38BDF8] to-[#2356D8] shadow-[0_0_8px_rgba(35,86,216,0.55)]" />
                <span className="absolute -bottom-1 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-[#4338CA]/70" />
              </div>
              {/* 中层反向精工轨道 */}
              <div
                aria-hidden="true"
                className="cockpit-orbit-ccw pointer-events-none absolute inset-[22px] rounded-full border border-[#93B4FD]/38"
              >
                <span className="absolute right-[-3.5px] top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[#0F8A5F] shadow-[0_0_6px_rgba(15,138,95,0.5)]" />
              </div>

              {/* 中心瓷白浮雕盾徽托盘 */}
              <motion.div
                whileHover={{ scale: 1.045, y: -2 }}
                transition={{ type: 'spring', stiffness: 360, damping: 24 }}
                className="relative z-10 flex h-[86px] w-[86px] items-center justify-center rounded-[24px] border border-white/95 bg-gradient-to-b from-white via-[#FAFBFD] to-[#EEF3FB] shadow-[0_18px_40px_-10px_rgba(35,86,216,0.24),0_2px_6px_rgba(15,23,42,0.06),inset_0_1px_0_#FFFFFF]"
              >
                <div className="flex h-[58px] w-[58px] items-center justify-center rounded-[16px] border border-[#1D4ED8] bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4338CA] text-white shadow-[0_6px_16px_-3px_rgba(37,99,235,0.48),inset_0_1px_0_rgba(255,255,255,0.42)]">
                  <BrandCrestSvg className="h-7 w-7" />
                </div>
              </motion.div>
            </div>

            {/* 平台主标识 */}
            <div className="mt-5 text-center">
              <h2 className="text-[22px] font-bold tracking-tight text-slate-900">
                {platformDisplayName}
              </h2>
              <div
                aria-hidden="true"
                className="mx-auto mt-3 h-[2px] w-12 rounded-full bg-gradient-to-r from-transparent via-[#2356D8]/65 to-transparent"
              />
            </div>

            {/* 四大业务域精雕矩阵（无虚假数字、无口号、单层透白瓷卡） */}
            <div
              onMouseEnter={() => setPillarHovered(true)}
              onMouseLeave={() => setPillarHovered(false)}
              className="mt-7 grid w-full grid-cols-2 gap-2.5"
            >
              {WORKSPACE_PILLARS.map((pillar, idx) => {
                const Icon = pillar.Icon;
                const active = activePillarIdx === idx;
                return (
                  <motion.div
                    key={pillar.id}
                    initial={{ opacity: 0.45, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.22,
                      delay: idx * 0.025,
                      ease: LOGIN_EASE,
                    }}
                    onMouseEnter={() => setActivePillarIdx(idx)}
                    onClick={() => setActivePillarIdx(idx)}
                    className={`group relative cursor-pointer overflow-hidden rounded-[13px] border px-3.5 py-3 transition-all duration-300 ${
                      active
                        ? pillar.activeRing
                        : 'border-[#DCE4F0]/90 bg-white/70 hover:bg-white/95'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="login-pillar-top-bar"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${pillar.barCls}`}
                      />
                    )}
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border shadow-[inset_0_1px_0_#FFFFFF] transition-transform duration-200 ${
                          pillar.chipCls
                        } ${active ? 'scale-105' : 'group-hover:scale-105'}`}
                      >
                        <Icon className="h-4 w-4" strokeWidth={2} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-[13px] font-semibold text-slate-900">
                            {pillar.title}
                          </span>
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full transition-all duration-300 ${
                              pillar.dotCls
                            } ${active ? 'scale-110 opacity-100' : 'scale-75 opacity-25'}`}
                          />
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-400">
                          {pillar.meta}
                        </div>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>

            {/* 当前高亮业务域精炼说明条 */}
            <div className="mt-3.5 flex h-7 w-full items-center justify-center">
              <AnimatePresence mode="wait">
                <motion.div
                  key={WORKSPACE_PILLARS[activePillarIdx].id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: LOGIN_EASE }}
                  className="inline-flex items-center gap-2 rounded-full border border-[#DCE4F0]/90 bg-white/80 px-3.5 py-1 text-[11px] font-medium text-slate-500 shadow-[inset_0_1px_0_#FFFFFF] backdrop-blur-sm"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${WORKSPACE_PILLARS[activePillarIdx].dotCls}`}
                  />
                  <span>{WORKSPACE_PILLARS[activePillarIdx].detail}</span>
                </motion.div>
              </AnimatePresence>
            </div>
          </motion.div>
        ) : (
          <div className="relative z-10 mx-auto my-6 w-full max-w-[468px]">
            <AnimatePresence mode="wait">
              <motion.div
                key={activePersona.id}
                initial={{ opacity: 0, y: 10, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.985 }}
                transition={{ duration: 0.24, ease: LOGIN_EASE }}
                className="relative overflow-hidden rounded-2xl border border-[#D8E2F0] bg-white/95 shadow-[0_18px_42px_-12px_rgba(15,23,42,0.09),0_2px_6px_rgba(35,86,216,0.04),inset_0_1px_0_#FFFFFF] backdrop-blur-md"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]"
                />
                <div className="flex items-center justify-between border-b border-[#EDF2F7] px-6 py-5">
                  <div className="flex items-center gap-3.5">
                    <span className="flex h-11 w-11 items-center justify-center rounded-[12px] border border-[#1D4ED8] bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-[14px] font-bold text-white shadow-[0_4px_12px_-2px_rgba(37,99,235,0.40),inset_0_1px_0_rgba(255,255,255,0.38)]">
                      {activePersona.avatarText}
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[14.5px] font-bold text-slate-900">
                          {activePersona.name}
                        </span>
                        <span className="rounded-[6px] border border-[#C7D8FE] bg-[#EEF3FF] px-1.5 py-[1.5px] text-[11px] font-semibold text-[#1D46B8]">
                          {activePersona.role.split('（')[0]}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-slate-400">
                        {activePersona.department}
                      </div>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/90 px-2.5 py-1 text-[11px] font-semibold text-[#0F8A5F]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#0F8A5F]" />
                    {SCOPE_LABELS[activePersona.dataScope] || '标准工作台'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-x-6 gap-y-3.5 px-6 py-5 text-xs">
                  {previewCapabilities.map((item, idx) => (
                    <motion.div
                      key={item.label}
                      initial={{ opacity: 0, x: -4 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.2, delay: idx * 0.04, ease: LOGIN_EASE }}
                      className="flex items-center justify-between gap-2"
                    >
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
                    </motion.div>
                  ))}
                </div>

                <div className="grid grid-cols-3 divide-x divide-[#EDF2F7] border-t border-[#EDF2F7] bg-[#FAFBFD]/90 py-4 text-xs">
                  <div className="px-5">
                    <div className="text-[11px] text-slate-400">年度目标达成</div>
                    <div className="mt-1 text-[15.5px] font-bold tabular-nums text-slate-900">
                      <FormattedMetricValue value="111.7%" />
                    </div>
                  </div>
                  <div className="px-5">
                    <div className="text-[11px] text-slate-400">年度直签总额</div>
                    <div className="mt-1 text-[15.5px] font-bold tabular-nums text-[#2356D8]">
                      ¥13,175万
                    </div>
                  </div>
                  <div className="px-5">
                    <div className="text-[11px] text-slate-400">集成核心系统</div>
                    <div className="mt-1 text-[15.5px] font-bold tabular-nums text-[#0F8A5F]">
                      5 套
                    </div>
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        )}

        {/* 底部：体验角色快捷选择（仅非远端模式）+ 版权信息 */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, delay: 0.14, ease: LOGIN_EASE }}
          className="relative z-10 space-y-4"
        >
          {!remote && (
            <div className="border-t border-[#DCE3EE]/80 pt-4">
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
                      className={`relative rounded-[10px] px-3 py-2 text-left transition-colors ${
                        active
                          ? 'text-[#1D46B8]'
                          : 'bg-white/60 text-slate-700 hover:bg-white/95 hover:text-slate-900'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="login-persona-active-card"
                          transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                          className="absolute inset-0 rounded-[10px] border border-[#93B4FD] bg-white shadow-[0_3px_10px_-2px_rgba(35,86,216,0.16),inset_0_1px_0_#FFFFFF]"
                        />
                      )}
                      <div className="relative z-10 flex items-center justify-between gap-1 text-[12px] font-semibold">
                        <span className="truncate">{p.name}</span>
                        <span className="font-mono text-[10px] font-normal text-slate-400">
                          {p.username}
                        </span>
                      </div>
                      <div
                        className={`relative z-10 mt-0.5 truncate text-[10.5px] ${
                          active ? 'text-[#2356D8]/85' : 'text-slate-500'
                        }`}
                      >
                        {p.role.split('（')[0]}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-[#DCE3EE]/70 pt-3 text-[11px] text-slate-500">
            <span>{BRAND_CONFIG.copyright}</span>
            {remote ? (
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-[#2356D8]" />
                <span>加密会话保护</span>
              </span>
            ) : (
              <span>支持 AD/LDAP · 企业微信 · 钉钉单点登录</span>
            )}
          </div>
        </motion.div>
      </div>

      {/* 右侧：纯净聚焦的企业登录表单区 */}
      <div className="oa-safe-top oa-safe-bottom relative flex flex-1 flex-col overflow-x-clip bg-gradient-to-b from-[#F4F7FC]/75 via-white to-white px-4 py-5 sm:px-8 sm:py-8 md:bg-transparent lg:bg-white lg:bg-none lg:px-12 lg:py-10">
        {/* 平板竖屏精密网格光场（768px - 1023px） */}
        <div
          aria-hidden="true"
          className="oa-blueprint-grid pointer-events-none absolute inset-0 hidden opacity-70 md:block lg:hidden"
        />
        {/* 极克制右上柔和光晕 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full opacity-35 blur-3xl"
          style={{
            background:
              'radial-gradient(circle, rgba(35,86,216,0.12) 0%, rgba(14,165,233,0.05) 55%, transparent 75%)',
          }}
        />

        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, ease: LOGIN_EASE }}
          className="relative z-10 flex shrink-0 items-center justify-between gap-2 lg:justify-end"
        >
          <div className="flex min-w-0 items-center gap-2 lg:hidden">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-[#1D4ED8] bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-white shadow-[0_3px_10px_-2px_rgba(37,99,235,0.40),inset_0_1px_0_rgba(255,255,255,0.34)]">
              <BrandCrestSvg className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <span className="block truncate text-sm font-bold leading-tight text-slate-900">
                {BRAND_CONFIG.shortName}
              </span>
              <span className="hidden font-mono text-[10px] font-medium text-slate-400 sm:block">
                v{BRAND_CONFIG.version}
              </span>
            </div>
          </div>
          <div className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[9px] border border-[#D4DFEE] bg-gradient-to-b from-white to-[#F4F7FB] px-2.5 py-1 text-[11px] font-medium text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.03),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,23,42,0.04)] sm:px-3 sm:py-1.5 sm:text-xs">
            <Building2 className="h-3.5 w-3.5 text-[#2356D8]" />
            <span>企业统一身份认证</span>
          </div>
        </motion.div>

        <div className="relative z-10 flex flex-1 items-start justify-center py-6 sm:items-center sm:py-8">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, delay: 0.06, ease: LOGIN_EASE }}
            className="mx-auto w-full max-w-[400px] md:max-w-[464px] md:rounded-2xl md:border md:border-[#DCE4F0] md:bg-white/95 md:p-8 md:shadow-[0_18px_46px_-14px_rgba(15,23,42,0.10),inset_0_1px_0_#FFFFFF] md:backdrop-blur-md lg:max-w-[392px] lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none lg:backdrop-blur-none"
          >
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-6 w-1 rounded-full bg-gradient-to-b from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]"
              />
              <h1 className="text-[22px] font-bold tracking-tight text-slate-900 sm:text-[24px]">统一门户登录</h1>
            </div>

            {/* 弹性滑块认证方式切换（仅非远端模式） */}
            {!remote && (
              <div className="ax-segmented mt-5 grid w-full grid-cols-3 gap-1 !rounded-[11px] !p-1 text-[11.5px] font-medium sm:mt-6 sm:text-xs">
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
                      onClick={() => switchAuthTab(tab.id)}
                      className={`relative flex items-center justify-center gap-1 whitespace-nowrap rounded-[8px] px-1.5 py-2.5 transition-colors sm:gap-1.5 sm:py-2 ${
                        active
                          ? 'font-semibold text-[#1D46B8]'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="login-auth-tab-pill"
                          transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                          className="absolute inset-0 rounded-[8px] border border-[#D4DFEE] bg-gradient-to-b from-white to-[#FAFBFD] shadow-[0_1px_3px_rgba(15,23,42,0.09),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,23,42,0.06)]"
                        />
                      )}
                      <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" />
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* 具备方向连续性的表单切换区 */}
            <div className="mt-6 min-h-[268px] overflow-x-clip">
              <AnimatePresence mode="wait" custom={tabDirection} initial={false}>
                {authTab === 'password' && (
                  <motion.form
                    key="tab-password"
                    custom={tabDirection}
                    initial={{ opacity: 0, x: tabDirection * 22 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: tabDirection * -18 }}
                    transition={{ duration: 0.22, ease: LOGIN_EASE }}
                    onSubmit={(e) => void handlePasswordSubmit(e)}
                    className="space-y-4"
                  >
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-600">
                        企业账号
                      </label>
                      <div className="group relative">
                        <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition-all duration-150 group-focus-within:scale-105 group-focus-within:text-[#2356D8]" />
                        <input
                          ref={usernameInputRef}
                          value={username}
                          onChange={(e) => {
                            const val = e.target.value;
                            setUsername(val);
                            setErrorMsg('');
                            if (fieldError === 'username') setFieldError(null);
                            const matched = BRAND_CONFIG.demoPersonas.find(
                              (p) => p.username === val.trim().toLowerCase()
                            );
                            if (matched) setSelectedPersona(matched.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && username.trim() && !password.trim()) {
                              e.preventDefault();
                              passwordInputRef.current?.focus();
                            }
                          }}
                          placeholder="请输入企业账号"
                          autoComplete="username"
                          className={`oa-input h-[44px] pl-9 pr-9 ${
                            fieldError === 'username' ? 'oa-input-error' : ''
                          }`}
                        />
                        <span className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center">
                          <AnimatePresence>
                            {username && (
                              <motion.button
                                type="button"
                                initial={{ opacity: 0, scale: 0.8 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.8 }}
                                transition={{ duration: 0.14 }}
                                onClick={() => {
                                  setUsername('');
                                  setErrorMsg('');
                                }}
                                aria-label="清空账号"
                                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                              >
                                <X className="h-3.5 w-3.5" />
                              </motion.button>
                            )}
                          </AnimatePresence>
                        </span>
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label className="block text-xs font-medium text-slate-600">
                          登录密码
                        </label>
                        <AnimatePresence>
                          {capsLockOn && (
                            <motion.span
                              initial={{ opacity: 0, x: 4 }}
                              animate={{ opacity: 1, x: 0 }}
                              exit={{ opacity: 0, x: 4 }}
                              transition={{ duration: 0.14 }}
                              className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80"
                            >
                              大写锁定已开启
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </div>
                      <div className="group relative">
                        <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition-all duration-150 group-focus-within:scale-105 group-focus-within:text-[#2356D8]" />
                        <input
                          ref={passwordInputRef}
                          type={showPwd ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            setErrorMsg('');
                            if (fieldError === 'password') setFieldError(null);
                          }}
                          onKeyUp={(e) => setCapsLockOn(e.getModifierState('CapsLock'))}
                          onKeyDown={(e) => setCapsLockOn(e.getModifierState('CapsLock'))}
                          onBlur={() => setCapsLockOn(false)}
                          placeholder="请输入登录密码"
                          autoComplete="current-password"
                          className={`oa-input h-[44px] pl-9 pr-10 ${
                            fieldError === 'password' ? 'oa-input-error' : ''
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPwd((v) => !v)}
                          aria-label={showPwd ? '隐藏密码' : '显示密码'}
                          className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                        >
                          <AnimatePresence mode="wait" initial={false}>
                            <motion.span
                              key={showPwd ? 'hide' : 'show'}
                              initial={{ opacity: 0, scale: 0.82 }}
                              animate={{ opacity: 1, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.82 }}
                              transition={{ duration: 0.12 }}
                              className="flex items-center justify-center"
                            >
                              {showPwd ? (
                                <EyeOff className="h-4 w-4" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </motion.span>
                          </AnimatePresence>
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-0.5 text-xs">
                      <label className="group inline-flex cursor-pointer select-none items-center gap-2 text-slate-500 transition hover:text-slate-700">
                        <span className="relative flex h-4 w-4 items-center justify-center">
                          <input
                            type="checkbox"
                            checked={remember}
                            onChange={(e) => setRemember(e.target.checked)}
                            className="peer sr-only"
                          />
                          <span
                            className={`flex h-4 w-4 items-center justify-center rounded-[5px] border transition-all duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-[#2356D8]/30 ${
                              remember
                                ? 'border-[#1D4ED8] bg-gradient-to-br from-[#2B6CF6] to-[#1D4ED8] text-white shadow-[0_1px_4px_rgba(37,99,235,0.34)]'
                                : 'border-[#CBD5E1] bg-white group-hover:border-[#94A3B8]'
                            }`}
                          >
                            <AnimatePresence initial={false}>
                              {remember && (
                                <motion.span
                                  initial={{ scale: 0.5, opacity: 0 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  exit={{ scale: 0.5, opacity: 0 }}
                                  transition={{ type: 'spring', stiffness: 560, damping: 32 }}
                                >
                                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                                </motion.span>
                              )}
                            </AnimatePresence>
                          </span>
                        </span>
                        <span>记住登录账号</span>
                      </label>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setTenantPanelOpen((v) => !v)}
                          className={`inline-flex items-center gap-1 font-medium transition ${
                            tenantCode.trim()
                              ? 'text-[#2356D8]'
                              : 'text-slate-500 hover:text-[#2356D8]'
                          }`}
                        >
                          <span>{tenantCode.trim() ? `空间 · ${tenantCode.trim()}` : '切换企业空间'}</span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform duration-200 ${
                              tenantPanelOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => setForgotOpen(true)}
                          className="font-medium text-slate-500 transition hover:text-[#2356D8]"
                        >
                          忘记密码
                        </button>
                      </div>
                    </div>

                    <AnimatePresence initial={false}>
                      {tenantPanelOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2, ease: LOGIN_EASE }}
                          className="overflow-hidden"
                        >
                          <div className="pt-0.5">
                            <label className="mb-1.5 block text-xs font-medium text-slate-600">
                              企业空间编码
                            </label>
                            <div className="group relative">
                              <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-[#2356D8]" />
                              <input
                                value={tenantCode}
                                onChange={(e) => {
                                  setTenantCode(e.target.value.replace(/\s+/g, ''));
                                  setErrorMsg('');
                                }}
                                placeholder="留空进入默认空间，如 huadong-sec"
                                className="oa-input h-[40px] pl-9 pr-9 font-mono text-xs"
                              />
                              {tenantCode && (
                                <button
                                  type="button"
                                  onClick={() => setTenantCode('')}
                                  aria-label="清空企业空间编码"
                                  className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <button
                      type="submit"
                      disabled={submitting || loginSuccess}
                      className={`group mt-2 h-[44px] w-full justify-center text-[13.5px] font-semibold ${
                        loginSuccess ? 'oa-btn-approve' : 'oa-btn-primary'
                      }`}
                    >
                      {loginSuccess ? (
                        <>
                          <Check className="h-4 w-4 stroke-[2.6]" />
                          <span>验证通过</span>
                        </>
                      ) : submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>验证登录中...</span>
                        </>
                      ) : (
                        <>
                          <span>进入工作台</span>
                          <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                        </>
                      )}
                    </button>
                  </motion.form>
                )}

                {authTab === 'sms' && (
                  <motion.form
                    key="tab-sms"
                    custom={tabDirection}
                    initial={{ opacity: 0, x: tabDirection * 22 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: tabDirection * -18 }}
                    transition={{ duration: 0.22, ease: LOGIN_EASE }}
                    onSubmit={(e) => void handleSmsSubmit(e)}
                    className="space-y-4"
                  >
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-600">
                        企业绑定手机号
                      </label>
                      <div className="group relative">
                        <Smartphone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition-all duration-150 group-focus-within:scale-105 group-focus-within:text-[#2356D8]" />
                        <input
                          ref={phoneInputRef}
                          value={phone}
                          inputMode="numeric"
                          maxLength={11}
                          onChange={(e) => {
                            setPhone(e.target.value);
                            issuedSmsRef.current = null;
                            setIssuedSms(null);
                            setErrorMsg('');
                            if (fieldError === 'phone') setFieldError(null);
                          }}
                          placeholder="请输入 11 位手机号"
                          className={`oa-input h-[44px] pl-9 tabular-nums ${
                            fieldError === 'phone' ? 'oa-input-error' : ''
                          }`}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-600">
                        短信验证码
                      </label>
                      <div className="flex gap-2">
                        <input
                          ref={smsCodeInputRef}
                          value={smsCode}
                          inputMode="numeric"
                          maxLength={6}
                          autoComplete="one-time-code"
                          onChange={(e) => {
                            setSmsCode(e.target.value);
                            setErrorMsg('');
                            if (fieldError === 'smsCode') setFieldError(null);
                          }}
                          placeholder="6 位验证码"
                          className={`oa-input h-[44px] flex-1 tabular-nums ${
                            fieldError === 'smsCode' ? 'oa-input-error' : ''
                          }`}
                        />
                        <button
                          type="button"
                          disabled={smsCooldown > 0 || submitting}
                          onClick={handleSendSms}
                          className="oa-btn-ghost h-[44px] shrink-0 px-3.5 text-xs tabular-nums"
                        >
                          {smsCooldown > 0 ? `${smsCooldown}s 后重发` : '获取验证码'}
                        </button>
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={submitting || loginSuccess}
                      className={`group mt-2 h-[44px] w-full justify-center text-[13.5px] font-semibold ${
                        loginSuccess ? 'oa-btn-approve' : 'oa-btn-primary'
                      }`}
                    >
                      {loginSuccess ? (
                        <>
                          <Check className="h-4 w-4 stroke-[2.6]" />
                          <span>验证通过</span>
                        </>
                      ) : submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>验证登录中...</span>
                        </>
                      ) : (
                        <>
                          <span>验证并进入工作台</span>
                          <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                        </>
                      )}
                    </button>
                  </motion.form>
                )}

                {authTab === 'sso' && (
                  <motion.div
                    key="tab-sso"
                    custom={tabDirection}
                    initial={{ opacity: 0, x: tabDirection * 22 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: tabDirection * -18 }}
                    transition={{ duration: 0.22, ease: LOGIN_EASE }}
                    className="space-y-2.5"
                  >
                    {BRAND_CONFIG.ssoProviders.map((prov, idx) => {
                      const isProviderLoading = submitting && ssoLoadingMethod === prov.authMethod;
                      return (
                        <motion.button
                          key={prov.id}
                          type="button"
                          disabled={submitting}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: 0.22,
                            delay: idx * 0.045,
                            ease: LOGIN_EASE,
                          }}
                          onClick={() => void handleSsoClick(prov.authMethod)}
                          className="group flex h-[50px] w-full items-center justify-between rounded-[11px] border border-[#D4DFEE] bg-gradient-to-b from-white to-[#F8FAFD] px-4 text-xs font-semibold text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,23,42,0.05)] transition hover:-translate-y-[1px] hover:border-[#8BB0FD] hover:from-white hover:to-[#F0F7FF] hover:text-[#1D46B8] hover:shadow-[0_6px_16px_-4px_rgba(37,99,235,0.18)] active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <span className="flex items-center gap-2.5">
                            <span className="flex h-7 w-7 items-center justify-center rounded-[8px] border border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] to-[#DBEAFE] text-[#1D4ED8] shadow-[inset_0_1px_0_#FFFFFF] transition group-hover:border-[#1D4ED8] group-hover:from-[#0EA5E9] group-hover:via-[#2563EB] group-hover:to-[#4F46E5] group-hover:text-white">
                              {isProviderLoading ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <ShieldCheck className="h-4 w-4" />
                              )}
                            </span>
                            <span>
                              {isProviderLoading
                                ? `正在通过 ${prov.label} 登录...`
                                : `使用 ${prov.label} 单点登录`}
                            </span>
                          </span>
                          <ArrowRight className="h-4 w-4 text-slate-400 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[#2356D8]" />
                        </motion.button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <AnimatePresence mode="wait">
              {errorMsg && (
                <motion.div
                  key={`err-${errorSeq}`}
                  initial={{ opacity: 0, y: -6, x: 0 }}
                  animate={{ opacity: 1, y: 0, x: [0, -5, 5, -3, 3, 0] }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{
                    opacity: { duration: 0.16 },
                    y: { duration: 0.18, ease: LOGIN_EASE },
                    x: { duration: 0.32 },
                  }}
                  className="mt-3 flex items-center gap-2 rounded-[10px] border border-[#F9B5C4] bg-gradient-to-r from-[#FFF5F7] to-[#FFF9FA] px-3.5 py-2.5 text-xs font-medium text-[#BE123C] shadow-[0_2px_8px_-2px_rgba(225,29,72,0.12),inset_0_1px_0_#FFFFFF]"
                >
                  <DuoStatusErrIcon className="h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* 手机与平板体验角色快捷体验胶囊（宽敞双/三列卡片，零截断） */}
            {!remote && (
              <div className="mt-5 border-t border-[#EDF2F7] pt-4 lg:hidden">
                <div className="mb-2.5 flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                    <UserCheck className="h-3.5 w-3.5 text-[#2356D8]" />
                    体验角色快捷选择
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/75">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#0F8A5F]" />
                    {SCOPE_LABELS[activePersona.dataScope] || '标准工作台'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {BRAND_CONFIG.demoPersonas.map((p) => {
                    const active = selectedPersona === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyPersonaQuickFill(p.id)}
                        className={`flex min-h-[48px] items-center gap-2 rounded-[10px] border px-2.5 py-2 text-left transition active:scale-[0.98] ${
                          active
                            ? 'border-[#93B4FD] bg-[#EEF3FF]/85 text-[#1D46B8] shadow-[0_2px_8px_-2px_rgba(37,99,235,0.16)]'
                            : 'border-[#E6ECF5] bg-[#F8FAFC] text-slate-700 hover:bg-white'
                        }`}
                      >
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ${
                            active
                              ? 'bg-[#2356D8] text-white'
                              : 'bg-white text-slate-600 ring-1 ring-[#DCE4F0]'
                          }`}
                        >
                          {p.avatarText}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12px] font-semibold leading-tight">
                            {p.name}
                          </span>
                          <span
                            className={`mt-0.5 block truncate text-[10.5px] leading-tight ${
                              active ? 'text-[#2356D8]/80' : 'text-slate-500'
                            }`}
                          >
                            {p.role.split('（')[0]}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </motion.div>
        </div>

        <div className="relative z-10 mt-auto pt-4 text-center text-[11px] text-slate-400 lg:text-right">
          {platformDisplayName}
        </div>
      </div>

      <Modal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title="找回密码"
        icon={<KeyRound className="h-4 w-4" />}
        tone="brand"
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
          {remote
            ? '请联系系统管理员重置登录密码。'
            : '支持通过企业域控自助修改密码，或点击下方按钮通知系统管理员协助重置。'}
        </p>
      </Modal>
    </div>
  );
};
