import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FileSignature,
  GitPullRequestArrow,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  PackageCheck,
  ShieldCheck,
  Smartphone,
  Sparkles,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import {
  BRAND_CONFIG,
  PERSONA_DIMENSION_ORDER,
  type DemoPersona,
  type PersonaDimensionGroup,
} from '@/config/brand';
import { EDITION_PACKAGES } from '@/config/editions';
import { filterModulesByFeatures } from '@/config/navigation';
import { IS_DMP } from '@/config/productLine';
import { DEFAULT_ROLE_DENIED_MENUS } from '@/store/helpers/storePersistence';
import { useOAStore } from '@/store/OAStoreContext';
import { BrandCrestSvg, BrandGemPlaque, BrandLogoLockup } from '@/components/common/BrandCrest';
import { Modal } from '@/components/common/Modal';
import { DuoStatusErrIcon } from '@/components/common/ArtisanIcons';
import { VendorLogo } from '@/components/common/VendorLogo';
import { authApi, isRemoteApiMode } from '@/services/api/auth.api';
import { tenantApi } from '@/services/api/tenant.api';
import type { RolePersonaId } from '@/types/oa';

type AuthTab = 'password' | 'sms' | 'sso';
type ShowcaseMode = 'pillars' | 'persona';

const AUTH_TAB_ORDER: AuthTab[] = ['password', 'sms', 'sso'];
const LOGIN_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const PILLAR_AUTO_MS = 4600;

const remote = isRemoteApiMode();
const REMEMBER_ACCOUNT_KEY = 'zhonganoa_remembered_username';

const DIMENSION_AVATAR_CLS: Record<PersonaDimensionGroup, string> = {
  管理与统筹: 'bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-white',
  销售同级对照: 'bg-gradient-to-br from-[#10B981] to-[#0F8A5F] text-white',
  售前与交付售后: 'bg-gradient-to-br from-[#06B6D4] to-[#0E7490] text-white',
  '商务、经营与人事': 'bg-gradient-to-br from-[#6366F1] to-[#4338CA] text-white',
};

const DIMENSION_TAG_CLS: Record<PersonaDimensionGroup, string> = {
  管理与统筹: 'border-[#C7D8FE] bg-[#EEF3FF] text-[#1D46B8]',
  销售同级对照: 'border-emerald-200 bg-emerald-50 text-[#0F8A5F]',
  售前与交付售后: 'border-cyan-200 bg-cyan-50 text-[#0E7490]',
  '商务、经营与人事': 'border-indigo-200 bg-indigo-50 text-[#4338CA]',
};

const PERSONA_WORKBENCH_FOCUS: Record<
  RolePersonaId,
  {
    deskTitle: string;
  }
> = {
  admin: { deskTitle: '全局经营与组织治理工作台' },
  director: { deskTitle: '部门商机统筹与团队批复台' },
  sales: { deskTitle: '个人客户跟进与商机推进台' },
  sales_peer: { deskTitle: '同级隔离与受控下载对照台' },
  presales: { deskTitle: '售前方案与技术协同工作台' },
  delivery: { deskTitle: '交付统筹与售后团队管理台' },
  aftersales: { deskTitle: '400 与 MSP 一线工单处置台' },
  finance: { deskTitle: '合同履约与财务核销工作台' },
  operation: { deskTitle: '存量客户续费与原厂经营台' },
  hr: { deskTitle: '员工档案、招聘与薪酬管理台' },
};

function resolveInitialDemoPersona(): DemoPersona {
  try {
    const saved = (localStorage.getItem(REMEMBER_ACCOUNT_KEY) || '').trim().toLowerCase();
    if (saved) {
      const matched = BRAND_CONFIG.demoPersonas.find((p) => p.username === saved);
      if (matched) return matched;
    }
  } catch {
    // ignore storage error
  }
  return BRAND_CONFIG.demoPersonas[0];
}

const WORKSPACE_PILLARS = [
  {
    id: 'synergy',
    title: '协同与审批',
    meta: '企业门户 · 流程中心',
    barCls: 'from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]',
    progressCls: 'bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]',
    Icon: GitPullRequestArrow,
    chipCls:
      'border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] to-[#DBEAFE] text-[#1D4ED8]',
    activeRing:
      'border-[#93B4FD] bg-white shadow-[0_10px_24px_-10px_rgba(35,86,216,0.22),inset_0_1px_0_#FFFFFF]',
    dotCls: 'bg-[#2356D8]',
    badgeText: '流程流转',
    badgeCls: 'oa-gb oa-gb-sky !h-[22px] !px-2 !text-[10.5px]',
  },
  {
    id: 'crm',
    title: IS_DMP ? '渠道与商机' : '客户与商机',
    meta: IS_DMP ? '渠道伙伴 · 终端商机' : '客户档案 · 项目推进',
    barCls: 'from-[#10B981] to-[#0D9488]',
    progressCls: 'bg-gradient-to-r from-[#10B981] to-[#0D9488]',
    Icon: Building2,
    chipCls:
      'border-[#96E0C3] bg-gradient-to-br from-[#F0FDF9] to-[#D1FAE5] text-[#047857]',
    activeRing:
      'border-[#6EE7B7] bg-white shadow-[0_10px_24px_-10px_rgba(15,138,95,0.20),inset_0_1px_0_#FFFFFF]',
    dotCls: 'bg-[#0F8A5F]',
    badgeText: IS_DMP ? '渠道分销' : '商机推进',
    badgeCls: 'oa-gb oa-gb-emerald !h-[22px] !px-2 !text-[10.5px]',
  },
  {
    id: 'commerce',
    title: IS_DMP ? '合同与借测' : '合同与财务',
    meta: IS_DMP ? '渠道订单 · 借测履约' : '签章履约 · 回款核销',
    barCls: 'from-[#F59E0B] to-[#EA580C]',
    progressCls: 'bg-gradient-to-r from-[#F59E0B] to-[#EA580C]',
    Icon: FileSignature,
    chipCls:
      'border-[#FBC882] bg-gradient-to-br from-[#FFFDF5] to-[#FEF3C7] text-[#B45309]',
    activeRing:
      'border-[#FCD34D] bg-white shadow-[0_10px_24px_-10px_rgba(217,119,6,0.20),inset_0_1px_0_#FFFFFF]',
    dotCls: 'bg-[#D97706]',
    badgeText: '电子签章',
    badgeCls: 'oa-gb oa-gb-amber !h-[22px] !px-2 !text-[10.5px]',
  },
  {
    id: 'delivery',
    title: IS_DMP ? '交付与服务营销' : '交付与经营',
    meta: IS_DMP ? '项目交付 · 续费经营' : '实施验收 · 续费分析',
    barCls: 'from-[#06B6D4] to-[#0284C7]',
    progressCls: 'bg-gradient-to-r from-[#06B6D4] to-[#0284C7]',
    Icon: PackageCheck,
    chipCls:
      'border-[#96DFF2] bg-gradient-to-br from-[#ECFEFF] to-[#CFFAFE] text-[#0E7490]',
    activeRing:
      'border-[#67E8F9] bg-white shadow-[0_10px_24px_-10px_rgba(14,116,144,0.20),inset_0_1px_0_#FFFFFF]',
    dotCls: 'bg-[#0E7490]',
    badgeText: '实施闭环',
    badgeCls: 'oa-gb oa-gb-cyan !h-[22px] !px-2 !text-[10.5px]',
  },
] as const;

const SYNERGY_FLOW_STEPS = ['发起申请', '部门复核', '商务会签', '归档生效'] as const;
const COMMERCE_RAIL_STEPS = ['合同签署', '备货出库', '到货签收', '开票核销'] as const;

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
  const initialDemoPersona = useMemo(() => resolveInitialDemoPersona(), []);
  const [authTab, setAuthTab] = useState<AuthTab>('password');
  const [tabDirection, setTabDirection] = useState<1 | -1>(1);
  const [username, setUsername] = useState(() => {
    if (!remote) return initialDemoPersona.username;
    try {
      return localStorage.getItem(REMEMBER_ACCOUNT_KEY) || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState(remote ? '' : '123');
  const [phone, setPhone] = useState(initialDemoPersona.phone);
  const [smsCode, setSmsCode] = useState('');
  const [smsFocused, setSmsFocused] = useState(false);
  const [smsCooldown, setSmsCooldown] = useState(0);
  const [issuedSms, setIssuedSms] = useState<{ phone: string; code: string } | null>(null);
  const issuedSmsRef = useRef<{ phone: string; code: string } | null>(null);
  const [selectedPersona, setSelectedPersona] = useState<RolePersonaId>(initialDemoPersona.id);
  const [personaMenuOpen, setPersonaMenuOpen] = useState(false);
  const personaDropdownRef = useRef<HTMLDivElement | null>(null);
  const [showcaseMode, setShowcaseMode] = useState<ShowcaseMode>(remote ? 'pillars' : 'persona');
  const [errorMsg, setErrorMsg] = useState('');
  const [fieldError, setFieldError] = useState<'username' | 'password' | 'phone' | 'smsCode' | null>(
    null
  );
  const [errorSeq, setErrorSeq] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [ssoLoadingMethod, setSsoLoadingMethod] = useState<string | null>(null);
  const [showPwd, setShowPwd] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [loginSuccess, setLoginSuccess] = useState(false);
  const [remember, setRemember] = useState(true);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [copiedAccount, setCopiedAccount] = useState(false);

  const [activePillarIdx, setActivePillarIdx] = useState(0);
  const [pillarDirection, setPillarDirection] = useState<1 | -1>(1);
  const [pillarCycleKey, setPillarCycleKey] = useState(0);
  const [pillarHovered, setPillarHovered] = useState(false);
  const [previewApprovalStep, setPreviewApprovalStep] = useState(2);

  const showcaseRef = useRef<HTMLDivElement | null>(null);
  const usernameInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);
  const smsCodeInputRef = useRef<HTMLInputElement | null>(null);
  const tenantInputRef = useRef<HTMLInputElement | null>(null);
  const redirectTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.title = `统一门户登录 · ${BRAND_CONFIG.shortName}`;
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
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

  const selectPillar = (nextIdx: number) => {
    if (nextIdx === activePillarIdx) return;
    setPillarDirection(nextIdx > activePillarIdx ? 1 : -1);
    setActivePillarIdx(nextIdx);
    setPillarCycleKey((k) => k + 1);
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

  const isPillarShowcaseVisible = remote || showcaseMode === 'pillars';

  useEffect(() => {
    if (!isPillarShowcaseVisible || pillarHovered) return undefined;
    const timer = window.setInterval(() => {
      setPillarDirection(1);
      setActivePillarIdx((prev) => (prev + 1) % WORKSPACE_PILLARS.length);
      setPillarCycleKey((k) => k + 1);
    }, PILLAR_AUTO_MS);
    return () => window.clearInterval(timer);
  }, [isPillarShowcaseVisible, pillarHovered, pillarCycleKey]);

  useEffect(() => {
    if (!personaMenuOpen) return undefined;
    const onPointerDown = (e: MouseEvent) => {
      if (
        personaDropdownRef.current &&
        !personaDropdownRef.current.contains(e.target as Node)
      ) {
        setPersonaMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPersonaMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [personaMenuOpen]);

  const activePersona = useMemo(
    () =>
      BRAND_CONFIG.demoPersonas.find((p) => p.id === selectedPersona) ||
      BRAND_CONFIG.demoPersonas[0],
    [selectedPersona]
  );

  const groupedDemoPersonas = useMemo(
    () =>
      PERSONA_DIMENSION_ORDER.map((group) => ({
        group,
        items: BRAND_CONFIG.demoPersonas.filter((p) => p.dimensionGroup === group),
      })).filter((entry) => entry.items.length > 0),
    []
  );

  const activePersonaIdx = useMemo(
    () => Math.max(0, BRAND_CONFIG.demoPersonas.findIndex((p) => p.id === activePersona.id)),
    [activePersona.id]
  );

  const visiblePersonaModules = useMemo(() => {
    const denied = DEFAULT_ROLE_DENIED_MENUS[activePersona.id] || [];
    const list = filterModulesByFeatures(EDITION_PACKAGES.enterprise.features, denied).map(
      (m) => m.name
    );
    if (activePersona.isAdmin) list.push('管理后台');
    return list;
  }, [activePersona.id, activePersona.isAdmin]);

  const matchedTypedPersona = useMemo(() => {
    if (remote) return null;
    const lower = username.trim().toLowerCase();
    if (!lower) return null;
    return BRAND_CONFIG.demoPersonas.find((p) => p.username === lower) || null;
  }, [username]);

  const matchedPhonePersona = useMemo(() => {
    if (remote) return null;
    const trimmed = phone.trim();
    if (!/^1\d{10}$/.test(trimmed)) return null;
    return BRAND_CONFIG.demoPersonas.find((p) => p.phone === trimmed) || null;
  }, [phone]);

  const switchAuthTab = (next: AuthTab) => {
    if (next === authTab) return;
    const prevIdx = AUTH_TAB_ORDER.indexOf(authTab);
    const nextIdx = AUTH_TAB_ORDER.indexOf(next);
    setTabDirection(nextIdx >= prevIdx ? 1 : -1);
    setAuthTab(next);
    setErrorMsg('');
    setFieldError(null);
  };

  const schedulePortalEntry = () => {
    setLoginSuccess(true);
    if (redirectTimerRef.current !== null) {
      window.clearTimeout(redirectTimerRef.current);
    }
    redirectTimerRef.current = window.setTimeout(() => {
      redirectTimerRef.current = null;
      navigate('/application/synergy/enterprisePortal', { replace: true });
    }, 170);
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || loginSuccess) return;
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
      schedulePortalEntry();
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
    if (submitting || loginSuccess) return;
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
      schedulePortalEntry();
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
    if (submitting || loginSuccess) return;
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
      schedulePortalEntry();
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
    setShowcaseMode('persona');
    setUsername(p.username);
    setPassword('123');
    setPhone(p.phone);
    setSmsCode('');
    setSmsCooldown(0);
    issuedSmsRef.current = null;
    setIssuedSms(null);
    setErrorMsg('');
    setFieldError(null);
    setPersonaMenuOpen(false);
  };

  const stepPersona = (delta: 1 | -1) => {
    const total = BRAND_CONFIG.demoPersonas.length;
    const next = BRAND_CONFIG.demoPersonas[(activePersonaIdx + delta + total) % total];
    if (next) applyPersonaQuickFill(next.id);
  };

  const handleCopyAccountForReset = () => {
    const val = username.trim();
    if (!val) return;
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedAccount(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedAccount(false);
      copyTimerRef.current = null;
    }, 1800);
  };

  const previewCapabilities = [
    { label: '管理后台权限', ok: activePersona.isAdmin },
    {
      label: '流程审批协同',
      ok: activePersona.isAdmin || activePersona.permissions.includes('workflow:batchApprove'),
    },
    {
      label: '报表导出与下载',
      ok:
        activePersona.id !== 'sales_peer' &&
        (activePersona.isAdmin ||
          activePersona.permissions.includes('data:export') ||
          activePersona.permissions.includes('data:download')),
    },
    {
      label: '金额与薪酬明文',
      ok:
        activePersona.isAdmin ||
        activePersona.id === 'hr' ||
        activePersona.permissions.includes('field:unmaskAmount'),
    },
  ];

  const personaFocus = PERSONA_WORKBENCH_FOCUS[activePersona.id] || PERSONA_WORKBENCH_FOCUS.admin;
  const activePillar = WORKSPACE_PILLARS[activePillarIdx];
  const platformDisplayName = BRAND_CONFIG.platformName.split('（')[0];
  const activeSmsSlotIndex = Math.min(smsCode.length, 5);

  const renderSubmitContent = (idleLabel: string) => (
    <AnimatePresence mode="wait" initial={false}>
      {loginSuccess ? (
        <motion.span
          key="ok"
          initial={{ opacity: 0, y: 8, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.16, ease: LOGIN_EASE }}
          className="inline-flex items-center gap-1.5"
        >
          <Check className="h-4 w-4 stroke-[2.7]" />
          <span>验证通过</span>
        </motion.span>
      ) : submitting ? (
        <motion.span
          key="loading"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.15, ease: LOGIN_EASE }}
          className="inline-flex items-center gap-1.5"
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>验证登录中...</span>
        </motion.span>
      ) : (
        <motion.span
          key="idle"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.15, ease: LOGIN_EASE }}
          className="inline-flex items-center gap-1.5"
        >
          <span>{idleLabel}</span>
          <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
        </motion.span>
      )}
    </AnimatePresence>
  );

  const renderPillarLiveStage = () => (
    <div
      onMouseEnter={() => setPillarHovered(true)}
      onMouseLeave={() => setPillarHovered(false)}
      className="relative z-10 mx-auto my-auto flex w-full max-w-[476px] flex-col py-4"
    >
      {/* 顶部双轨光学品牌锚点 */}
      <div className="flex items-center gap-4 px-1">
        <div className="relative flex h-[68px] w-[68px] shrink-0 items-center justify-center">
          <span
            aria-hidden="true"
            className="oa-halo-breathe pointer-events-none absolute inset-0 rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(35,86,216,0.20) 0%, rgba(14,165,233,0.06) 58%, transparent 74%)',
            }}
          />
          <div
            aria-hidden="true"
            className="cockpit-orbit-cw pointer-events-none absolute inset-0 rounded-full border border-dashed border-[#2356D8]/24"
          >
            <span className="absolute -top-0.5 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-[#2356D8]" />
          </div>
          <motion.div
            whileHover={{ scale: 1.05, y: -1 }}
            transition={{ type: 'spring', stiffness: 380, damping: 24 }}
            className="relative z-10 flex h-12 w-12 items-center justify-center rounded-[15px] border border-white bg-gradient-to-b from-white to-[#EEF3FB] shadow-[0_10px_24px_-6px_rgba(35,86,216,0.24),inset_0_1px_0_#FFFFFF]"
          >
            <BrandGemPlaque size="md" />
          </motion.div>
        </div>

        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[20px] font-bold tracking-tight text-slate-900">
            {platformDisplayName}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-slate-500">
            {BRAND_CONFIG.showcaseTags.map((tag, idx) => (
              <React.Fragment key={tag}>
                {idx > 0 && <span className="text-slate-300">·</span>}
                <span>{tag}</span>
              </React.Fragment>
            ))}
          </div>
        </div>
      </div>

      {/* 动态业务域微缩交互视窗（单层纯白瓷卡，具备空间连续性与真实点按反馈） */}
      <div className="relative mt-5 overflow-hidden rounded-2xl border border-[#D8E2F0] bg-white/95 shadow-[0_18px_42px_-14px_rgba(15,23,42,0.09),0_2px_6px_rgba(35,86,216,0.04),inset_0_1px_0_#FFFFFF] backdrop-blur-md">
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r transition-all duration-300 ${activePillar.barCls}`}
        />

        <div className="flex items-center justify-between border-b border-[#EDF2F7] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border shadow-[inset_0_1px_0_#FFFFFF] ${activePillar.chipCls}`}
            >
              <activePillar.Icon className="h-3.5 w-3.5" strokeWidth={2} />
            </span>
            <div className="min-w-0">
              <span className="block truncate text-[13px] font-bold text-slate-900">
                {activePillar.title}
              </span>
              <span className="block truncate text-[11px] text-slate-400">{activePillar.meta}</span>
            </div>
          </div>
          <span className={activePillar.badgeCls}>{activePillar.badgeText}</span>
        </div>

        <div className="min-h-[168px] overflow-hidden px-5 py-4">
          <AnimatePresence mode="wait" custom={pillarDirection} initial={false}>
            {activePillar.id === 'synergy' && (
              <motion.div
                key="stage-synergy"
                custom={pillarDirection}
                initial={{ opacity: 0, x: pillarDirection * 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: pillarDirection * -16 }}
                transition={{ duration: 0.22, ease: LOGIN_EASE }}
                className="space-y-3.5"
              >
                {/* 可点按切换的 4 节点审批轨 */}
                <div className="relative flex items-center justify-between pt-0.5">
                  {SYNERGY_FLOW_STEPS.map((step, idx) => {
                    const isDone = idx < previewApprovalStep;
                    const isCurrent = idx === previewApprovalStep;
                    return (
                      <React.Fragment key={step}>
                        <button
                          type="button"
                          onClick={() => setPreviewApprovalStep(idx)}
                          className="group/node flex flex-col items-center gap-1.5 focus-visible:outline-none"
                        >
                          <span
                            className={`flex h-6 w-6 items-center justify-center rounded-[7px] text-[10.5px] font-bold transition-all ${
                              isDone
                                ? 'bg-[#0F8A5F] text-white shadow-[0_2px_6px_rgba(15,138,95,0.28)]'
                                : isCurrent
                                ? 'bg-[#2356D8] text-white ring-4 ring-[#EEF3FF]'
                                : 'border border-[#D5DFEE] bg-[#F8FAFC] text-slate-400 group-hover/node:border-[#93B4FD]'
                            }`}
                          >
                            {isDone ? <Check className="h-3 w-3 stroke-[2.8]" /> : idx + 1}
                          </span>
                          <span
                            className={`text-[11px] ${
                              isCurrent
                                ? 'font-bold text-[#1D46B8]'
                                : isDone
                                ? 'font-medium text-slate-700'
                                : 'text-slate-400'
                            }`}
                          >
                            {step}
                          </span>
                        </button>
                        {idx < SYNERGY_FLOW_STEPS.length - 1 && (
                          <div className="mb-4 h-[2px] flex-1 mx-1.5 overflow-hidden rounded-full bg-[#E8EDF5]">
                            <motion.div
                              initial={false}
                              animate={{ width: idx < previewApprovalStep ? '100%' : '0%' }}
                              transition={{ duration: 0.25, ease: LOGIN_EASE }}
                              className="h-full bg-gradient-to-r from-[#0F8A5F] to-[#2356D8]"
                            />
                          </div>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>

                <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7] pt-1 text-xs">
                  <div className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-800">年度核心安全维保合同用印</span>
                      <span className="ml-2 text-[11px] text-slate-400">
                        {SYNERGY_FLOW_STEPS[previewApprovalStep]}
                      </span>
                    </div>
                    <span className="oa-gb oa-gb-sky !h-[21px] !px-2 !text-[10.5px]">
                      {previewApprovalStep === 3 ? '已归档' : '流转中'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2">
                    <div className="min-w-0">
                      <span className="font-medium text-slate-700">季度重点项目立项与预算会签</span>
                      <span className="ml-2 text-[11px] text-slate-400">总经办</span>
                    </div>
                    <span className="oa-gb oa-gb-emerald !h-[21px] !px-2 !text-[10.5px]">已办结</span>
                  </div>
                </div>
              </motion.div>
            )}

            {activePillar.id === 'crm' && (
              <motion.div
                key="stage-crm"
                custom={pillarDirection}
                initial={{ opacity: 0, x: pillarDirection * 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: pillarDirection * -16 }}
                transition={{ duration: 0.22, ease: LOGIN_EASE }}
                className="divide-y divide-[#EDF2F7]"
              >
                {[
                  {
                    name: '华东智造园区零信任网改项目',
                    vendor: '深信服',
                    stage: '方案验证',
                    pct: 75,
                    bar: 'bg-[#2356D8]',
                  },
                  {
                    name: '省属能源集团云原生安全底座',
                    vendor: '华为',
                    stage: '商务谈判',
                    pct: 90,
                    bar: 'bg-[#0F8A5F]',
                  },
                ].map((deal) => (
                  <div key={deal.name} className="space-y-2 py-2.5 first:pt-0.5 last:pb-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-slate-900">
                        {deal.name}
                      </span>
                      <VendorLogo brand={deal.vendor} size="xs" variant="pill" />
                    </div>
                    <div className="flex items-center gap-2.5">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#EDF2F7]">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${deal.pct}%` }}
                          transition={{ duration: 0.42, ease: LOGIN_EASE }}
                          className={`h-full rounded-full ${deal.bar}`}
                        />
                      </div>
                      <span className="shrink-0 text-[11px] font-semibold text-slate-600 tabular-nums">
                        {deal.stage} · {deal.pct}%
                      </span>
                    </div>
                  </div>
                ))}
              </motion.div>
            )}

            {activePillar.id === 'commerce' && (
              <motion.div
                key="stage-commerce"
                custom={pillarDirection}
                initial={{ opacity: 0, x: pillarDirection * 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: pillarDirection * -16 }}
                transition={{ duration: 0.22, ease: LOGIN_EASE }}
                className="space-y-3"
              >
                <div className="grid grid-cols-4 gap-1.5">
                  {COMMERCE_RAIL_STEPS.map((node, i) => (
                    <div
                      key={node}
                      className={`rounded-lg px-2 py-1.5 text-center text-[11px] font-semibold ${
                        i < 3
                          ? 'bg-emerald-50/90 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80'
                          : 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                      }`}
                    >
                      {node}
                    </div>
                  ))}
                </div>
                <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7] pt-1 text-xs">
                  <div className="flex items-center justify-between gap-2 py-2">
                    <span className="truncate font-semibold text-slate-800">
                      制式销售合同电子签章与归档
                    </span>
                    <span className="oa-gb oa-gb-emerald !h-[21px] !px-2 !text-[10.5px]">已签章</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2">
                    <span className="truncate font-medium text-slate-700">
                      采购拆分下单与首期回款核销
                    </span>
                    <span className="oa-gb oa-gb-amber !h-[21px] !px-2 !text-[10.5px]">核销中</span>
                  </div>
                </div>
              </motion.div>
            )}

            {activePillar.id === 'delivery' && (
              <motion.div
                key="stage-delivery"
                custom={pillarDirection}
                initial={{ opacity: 0, x: pillarDirection * 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: pillarDirection * -16 }}
                transition={{ duration: 0.22, ease: LOGIN_EASE }}
                className="divide-y divide-[#EDF2F7]"
              >
                <div className="flex items-center justify-between gap-2 pb-2.5 pt-0.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <VendorLogo brand="长亭" size="xs" variant="pill" />
                      <span className="truncate font-semibold text-slate-900">
                        WAF 集群部署与联调终验
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      实施方案 · 联调初验 · 客户电子签收
                    </div>
                  </div>
                  <span className="oa-gb oa-gb-emerald !h-[22px] !px-2 !text-[10.5px]">终验归档</span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <VendorLogo brand="天融信" size="xs" variant="pill" />
                      <span className="truncate font-semibold text-slate-900">
                        核心边界防火墙年度维保服务
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      400 工单响应 · 资产维保日历跟踪
                    </div>
                  </div>
                  <span className="oa-gb oa-gb-cyan !h-[22px] !px-2 !text-[10.5px]">在保正常</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* 四大业务域精雕切换矩阵（悬停暂停自动轮播，顶部带丝滑进度细线） */}
      <div className="mt-3.5 grid w-full grid-cols-2 gap-2.5">
        {WORKSPACE_PILLARS.map((pillar, idx) => {
          const Icon = pillar.Icon;
          const active = activePillarIdx === idx;
          return (
            <button
              key={pillar.id}
              type="button"
              onMouseEnter={() => selectPillar(idx)}
              onClick={() => selectPillar(idx)}
              className={`group relative overflow-hidden rounded-[13px] border px-3.5 py-2.5 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/35 ${
                active
                  ? pillar.activeRing
                  : 'border-[#DCE4F0]/90 bg-white/70 hover:border-[#C5D4EA] hover:bg-white/95'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-[#E8EEF7]"
                >
                  <span
                    key={`prog-${pillar.id}-${pillarCycleKey}`}
                    className={`oa-pillar-progress block h-full w-full ${pillar.progressCls} ${
                      pillarHovered ? 'oa-pillar-progress-paused' : ''
                    }`}
                  />
                </span>
              )}
              <div className="flex items-center gap-2.5">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border shadow-[inset_0_1px_0_#FFFFFF] transition-transform duration-200 ${
                    pillar.chipCls
                  } ${active ? 'scale-105' : 'group-hover:scale-105'}`}
                >
                  <Icon className="h-4 w-4" strokeWidth={2} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate text-[12.5px] font-semibold text-slate-900">
                      {pillar.title}
                    </span>
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full transition-all duration-300 ${
                        pillar.dotCls
                      } ${active ? 'scale-110 opacity-100' : 'scale-75 opacity-25'}`}
                    />
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-400">{pillar.meta}</div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="flex oa-min-dvh-screen bg-white text-slate-900 md:bg-[#F3F6FA] lg:bg-white">
      {/* 左侧：商务蓝铂视觉展台 */}
      <div
        ref={showcaseRef}
        onPointerMove={handleShowcaseMove}
        className="group/showcase relative hidden flex-col justify-between overflow-hidden border-r border-[#DCE4F0] bg-gradient-to-br from-[#F4F7FC] via-[#F2F6FB] to-[#EAF0FA] px-10 py-8 lg:flex lg:w-[53%] xl:px-14"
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
          transition={{ duration: 0.34, ease: LOGIN_EASE }}
          className="relative z-10 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5">
            <BrandLogoLockup size="lg" />
            <span className="rounded-[5px] border border-[#D4DFEE] bg-white/85 px-1.5 py-[1px] font-mono text-[10px] font-semibold text-slate-500 shadow-[inset_0_1px_0_#FFFFFF]">
              v{BRAND_CONFIG.version}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {!remote && (
              <div className="ax-segmented !rounded-full !p-[2.5px] text-[11px]">
                {(
                  [
                    ['persona', '角色视角'],
                    ['pillars', '业务视窗'],
                  ] as const
                ).map(([modeKey, modeLabel]) => {
                  const active = showcaseMode === modeKey;
                  return (
                    <button
                      key={modeKey}
                      type="button"
                      onClick={() => setShowcaseMode(modeKey)}
                      className={`relative rounded-full px-2.5 py-0.5 font-medium transition-colors ${
                        active ? 'font-semibold text-[#1D46B8]' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="login-showcase-mode-pill"
                          transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                          className="absolute inset-0 rounded-full border border-[#D4DFEE] bg-white shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{modeLabel}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <span className="inline-flex items-center gap-2 rounded-full border border-[#D5DFEE] bg-white/85 px-3 py-1 text-[11.5px] font-medium text-slate-600 shadow-[0_1px_3px_rgba(15,23,42,0.04),inset_0_1px_0_#FFFFFF] backdrop-blur-sm">
              <span className="oa-live-beacon" />
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={tenantCode.trim() ? `t-${tenantCode.trim()}` : 'default-deploy'}
                  initial={{ opacity: 0, y: 3 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3 }}
                  transition={{ duration: 0.15 }}
                  className="max-w-[150px] truncate"
                >
                  {tenantCode.trim() ? `空间 · ${tenantCode.trim()}` : '企业独立部署'}
                </motion.span>
              </AnimatePresence>
            </span>
          </div>
        </motion.div>

        {/* 中部核心视觉区 */}
        {isPillarShowcaseVisible ? (
          renderPillarLiveStage()
        ) : (
          <div className="relative z-10 mx-auto my-4 w-full max-w-[468px]">
            <AnimatePresence mode="wait">
              <motion.div
                key={activePersona.id}
                initial={{ opacity: 0, y: 10, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.985 }}
                transition={{ duration: 0.22, ease: LOGIN_EASE }}
                className="relative overflow-hidden rounded-2xl border border-[#D8E2F0] bg-white/95 shadow-[0_18px_42px_-12px_rgba(15,23,42,0.09),0_2px_6px_rgba(35,86,216,0.04),inset_0_1px_0_#FFFFFF] backdrop-blur-md"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]"
                />
                <div className="flex items-center justify-between border-b border-[#EDF2F7] px-6 py-4">
                  <div className="flex items-center gap-3.5">
                    <span
                      className={`flex h-11 w-11 items-center justify-center rounded-[12px] text-[14px] font-bold shadow-[0_4px_12px_-2px_rgba(37,99,235,0.34),inset_0_1px_0_rgba(255,255,255,0.34)] ${
                        activePersona.id === 'sales_peer'
                          ? 'bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white'
                          : DIMENSION_AVATAR_CLS[activePersona.dimensionGroup]
                      }`}
                    >
                      {activePersona.avatarText}
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[14.5px] font-bold text-slate-900">
                          {activePersona.name}
                        </span>
                        <span className="rounded-[6px] border border-[#C7D8FE] bg-[#EEF3FF] px-1.5 py-[1.5px] text-[11px] font-semibold text-[#1D46B8]">
                          {activePersona.role}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-slate-400">
                        {activePersona.department}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                      activePersona.id === 'sales_peer'
                        ? 'border-amber-200 bg-amber-50 text-[#B45309]'
                        : DIMENSION_TAG_CLS[activePersona.dimensionGroup]
                    }`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                    {activePersona.scopeTag}
                  </span>
                </div>

                <div className="border-b border-[#EDF2F7] bg-[#FAFBFD]/70 px-6 py-2.5 text-xs text-slate-600">
                  {activePersona.summary}
                </div>

                <div className="grid grid-cols-2 gap-x-6 gap-y-3 px-6 py-4 text-xs">
                  {previewCapabilities.map((item, idx) => (
                    <motion.div
                      key={item.label}
                      initial={{ opacity: 0, x: -4 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.18, delay: idx * 0.035, ease: LOGIN_EASE }}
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

                {/* 随当前角色动态联动的可见业务模块与切换控制 */}
                <div className="border-t border-[#EDF2F7] bg-[#FAFBFD]/90 px-6 py-3.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                      <Layers className="h-3.5 w-3.5 text-[#2356D8]" />
                      {personaFocus.deskTitle}
                    </span>
                    <span className="font-mono text-[10.5px] text-slate-400 tabular-nums">
                      可见 {visiblePersonaModules.length} 项模块
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {visiblePersonaModules.map((mod) => (
                      <span
                        key={mod}
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium ${
                          mod === '管理后台'
                            ? 'border-[#C7D8FE] bg-[#EEF3FF] text-[#1D46B8]'
                            : 'border-[#E2E8F0] bg-white text-slate-700 shadow-[inset_0_1px_0_#FFFFFF]'
                        }`}
                      >
                        {mod}
                      </span>
                    ))}
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-[#EDF2F7] pt-2.5 text-[11px] text-slate-500">
                    <span className="font-mono text-slate-400 tabular-nums">
                      {activePersona.dimensionGroup} · {activePersonaIdx + 1} / {BRAND_CONFIG.demoPersonas.length}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => stepPersona(-1)}
                        aria-label="上一个体验角色"
                        className="flex h-6 w-6 items-center justify-center rounded-md border border-[#DCE4F0] bg-white text-slate-500 transition hover:border-[#93B4FD] hover:text-[#2356D8]"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => stepPersona(1)}
                        aria-label="下一个体验角色"
                        className="flex h-6 w-6 items-center justify-center rounded-md border border-[#DCE4F0] bg-white text-slate-500 transition hover:border-[#93B4FD] hover:text-[#2356D8]"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        )}

        {/* 底部版权信息 */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, delay: 0.12, ease: LOGIN_EASE }}
          className="relative z-10"
        >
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
      <div className="oa-safe-top oa-safe-bottom relative flex flex-1 flex-col overflow-x-clip bg-gradient-to-b from-[#F4F7FC]/75 via-white to-white px-4 py-5 sm:px-8 sm:py-8 md:bg-transparent lg:bg-white lg:bg-none lg:px-12 lg:py-9">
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
            <BrandLogoLockup size="sm" />
            <span className="hidden rounded-[5px] border border-[#D4DFEE] bg-white/85 px-1.5 py-[1px] font-mono text-[10px] font-medium text-slate-400 sm:inline">
              v{BRAND_CONFIG.version}
            </span>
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
            transition={{ duration: 0.4, delay: 0.05, ease: LOGIN_EASE }}
            className="mx-auto w-full max-w-[400px] md:max-w-[464px] md:rounded-2xl md:border md:border-[#DCE4F0] md:bg-white/95 md:p-8 md:shadow-[0_18px_46px_-14px_rgba(15,23,42,0.10),inset_0_1px_0_#FFFFFF] md:backdrop-blur-md lg:max-w-[396px] lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none lg:backdrop-blur-none"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="h-6 w-1 rounded-full bg-gradient-to-b from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]"
                />
                <h1 className="text-[22px] font-bold tracking-tight text-slate-900 sm:text-[24px]">
                  统一门户登录
                </h1>
              </div>
              <AnimatePresence>
                {tenantCode.trim() && (
                  <motion.span
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    transition={{ duration: 0.15 }}
                    className="inline-flex max-w-[140px] items-center gap-1 rounded-full border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#1D46B8]"
                  >
                    <Building2 className="h-3 w-3 shrink-0" />
                    <span className="truncate">{tenantCode.trim()}</span>
                  </motion.span>
                )}
              </AnimatePresence>
            </div>

            {/* 体验角色下拉选择器（按权限与业务维度分组，选即自动填充账号密码） */}
            {!remote && (
              <div ref={personaDropdownRef} className="relative z-30 mt-5">
                <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
                    <UserCheck className="h-3.5 w-3.5 text-[#2356D8]" />
                    <span>切换体验角色</span>
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {activePersona.dimensionGroup} · {visiblePersonaModules.length} 项模块
                  </span>
                </div>

                <button
                  type="button"
                  role="combobox"
                  aria-expanded={personaMenuOpen}
                  aria-haspopup="listbox"
                  onClick={() => setPersonaMenuOpen((v) => !v)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      if (!personaMenuOpen) setPersonaMenuOpen(true);
                      else stepPersona(1);
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      if (!personaMenuOpen) setPersonaMenuOpen(true);
                      else stepPersona(-1);
                    }
                  }}
                  className={`flex w-full items-center justify-between gap-2.5 rounded-[11px] border bg-gradient-to-b from-white to-[#FAFBFD] px-3 py-2 text-left transition-all duration-150 focus-visible:outline-none ${
                    personaMenuOpen
                      ? 'border-[#2356D8] shadow-[0_0_0_3px_rgba(35,86,216,0.12),inset_0_1px_0_#FFFFFF]'
                      : 'border-[#D4DFEE] shadow-[0_1px_2px_rgba(15,23,42,0.04),inset_0_1px_0_#FFFFFF] hover:border-[#93B4FD]'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[12px] font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] ${
                        activePersona.id === 'sales_peer'
                          ? 'bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white'
                          : DIMENSION_AVATAR_CLS[activePersona.dimensionGroup]
                      }`}
                    >
                      {activePersona.avatarText}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-semibold text-slate-900">
                          {activePersona.name}
                        </span>
                        <span className="truncate text-[12px] font-medium text-slate-500">
                          {activePersona.role}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-400">
                        {activePersona.department}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span
                      className={`hidden rounded-full border px-2 py-0.5 text-[10.5px] font-semibold sm:inline-flex ${
                        activePersona.id === 'sales_peer'
                          ? 'border-amber-200 bg-amber-50 text-[#B45309]'
                          : DIMENSION_TAG_CLS[activePersona.dimensionGroup]
                      }`}
                    >
                      {activePersona.scopeTag}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-slate-400 transition-transform duration-200 ${
                        personaMenuOpen ? 'rotate-180 text-[#2356D8]' : ''
                      }`}
                    />
                  </div>
                </button>

                <AnimatePresence>
                  {personaMenuOpen && (
                    <motion.div
                      role="listbox"
                      aria-label="选择体验角色"
                      initial={{ opacity: 0, y: -6, scale: 0.985 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.985 }}
                      transition={{ duration: 0.16, ease: LOGIN_EASE }}
                      className="sidebar-scroll absolute left-0 right-0 top-[calc(100%+6px)] z-50 max-h-[340px] overflow-y-auto rounded-[12px] border border-[#CBD5E1] bg-white py-1 shadow-[0_22px_48px_-12px_rgba(15,23,42,0.20),0_4px_12px_-2px_rgba(35,86,216,0.08)]"
                    >
                      {groupedDemoPersonas.map(({ group, items }, gIdx) => (
                        <div key={group} className={gIdx > 0 ? 'mt-1 border-t border-[#EDF2F7]' : ''}>
                          <div className="sticky top-0 z-10 bg-[#F8FAFC]/95 px-3 py-1.5 text-[10.5px] font-semibold text-slate-400 backdrop-blur-sm">
                            {group}
                          </div>
                          <div className="px-1.5 py-0.5">
                            {items.map((p) => {
                              const active = selectedPersona === p.id;
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  role="option"
                                  aria-selected={active}
                                  onClick={() => applyPersonaQuickFill(p.id)}
                                  className={`flex w-full items-start gap-2.5 rounded-[9px] px-2.5 py-2 text-left transition-colors ${
                                    active
                                      ? 'bg-[#EEF3FF] text-[#1D46B8]'
                                      : 'text-slate-700 hover:bg-[#F3F6FA]'
                                  }`}
                                >
                                  <span
                                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[11px] font-bold ${
                                      p.id === 'sales_peer'
                                        ? 'bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white'
                                        : DIMENSION_AVATAR_CLS[p.dimensionGroup]
                                    }`}
                                  >
                                    {p.avatarText}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex min-w-0 items-center gap-1.5">
                                        <span className="truncate text-[12.5px] font-semibold text-slate-900">
                                          {p.name}
                                        </span>
                                        <span className="truncate text-[11.5px] text-slate-500">
                                          {p.role}
                                        </span>
                                      </div>
                                      <span
                                        className={`shrink-0 rounded-full border px-1.5 py-[1px] text-[10px] font-semibold ${
                                          p.id === 'sales_peer'
                                            ? 'border-amber-200 bg-amber-50 text-[#B45309]'
                                            : DIMENSION_TAG_CLS[p.dimensionGroup]
                                        }`}
                                      >
                                        {p.scopeTag}
                                      </span>
                                    </div>
                                    <div className="mt-0.5 flex items-center justify-between gap-2">
                                      <span className="truncate text-[11px] text-slate-500">
                                        {p.summary}
                                      </span>
                                      <span className="shrink-0 font-mono text-[10px] text-slate-400">
                                        {p.username}
                                      </span>
                                    </div>
                                  </div>
                                  <span className="mt-1 flex h-4 w-4 shrink-0 items-center justify-center">
                                    {active && <Check className="h-3.5 w-3.5 stroke-[2.6] text-[#2356D8]" />}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* 弹性滑块认证方式切换（仅非远端模式） */}
            {!remote && (
              <div className="ax-segmented mt-4 grid w-full grid-cols-3 gap-1 !rounded-[11px] !p-1 text-[11.5px] font-medium sm:text-xs">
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
            <div className={`mt-5 overflow-x-clip ${remote ? '' : 'min-h-[256px]'}`}>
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
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label className="block text-xs font-medium text-slate-600">
                          企业账号
                        </label>
                        <AnimatePresence>
                          {matchedTypedPersona && (
                            <motion.span
                              initial={{ opacity: 0, x: 4 }}
                              animate={{ opacity: 1, x: 0 }}
                              exit={{ opacity: 0, x: 4 }}
                              transition={{ duration: 0.14 }}
                              className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]"
                            >
                              <span className="h-1.5 w-1.5 rounded-full bg-[#2356D8]" />
                              {matchedTypedPersona.name} · {matchedTypedPersona.role.split('（')[0]}
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </div>
                      <div className="group relative">
                        <User className="oa-field-icon pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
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
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  setUsername('');
                                  setErrorMsg('');
                                  usernameInputRef.current?.focus();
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
                        <Lock className="oa-field-icon pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          ref={passwordInputRef}
                          type={showPwd ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            setErrorMsg('');
                            if (fieldError === 'password') setFieldError(null);
                          }}
                          onPointerDown={(e) => setCapsLockOn(e.getModifierState('CapsLock'))}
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
                          onMouseDown={(e) => e.preventDefault()}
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
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          aria-expanded={tenantPanelOpen}
                          onClick={() => {
                            setTenantPanelOpen((v) => {
                              const next = !v;
                              if (next) {
                                window.setTimeout(() => tenantInputRef.current?.focus(), 40);
                              }
                              return next;
                            });
                          }}
                          className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium transition ${
                            tenantCode.trim()
                              ? 'border border-[#C7D8FE] bg-[#EEF3FF] text-[#1D46B8]'
                              : 'text-slate-500 hover:bg-[#F3F6FA] hover:text-[#2356D8]'
                          }`}
                        >
                          <Building2 className="h-3 w-3 shrink-0" />
                          <span className="max-w-[128px] truncate">
                            {tenantCode.trim() ? tenantCode.trim() : '企业空间'}
                          </span>
                          <ChevronDown
                            className={`h-3 w-3 shrink-0 transition-transform duration-200 ${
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
                          <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-2.5">
                            <div className="mb-1.5 flex items-center justify-between text-[11px]">
                              <label className="font-medium text-slate-600">企业空间编码</label>
                              <span className="text-slate-400">
                                {tenantCode.trim() ? '将进入指定企业空间' : '留空进入默认空间'}
                              </span>
                            </div>
                            <div className="group relative">
                              <Building2 className="oa-field-icon pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                              <input
                                ref={tenantInputRef}
                                value={tenantCode}
                                onChange={(e) => {
                                  setTenantCode(e.target.value.replace(/\s+/g, '').toLowerCase());
                                  setErrorMsg('');
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    if (!username.trim()) usernameInputRef.current?.focus();
                                    else passwordInputRef.current?.focus();
                                  } else if (e.key === 'Escape' && !tenantCode.trim()) {
                                    setTenantPanelOpen(false);
                                  }
                                }}
                                placeholder="如 huadong-sec（默认留空）"
                                className="oa-input h-9 pl-8 pr-8 font-mono text-xs"
                              />
                              {tenantCode && (
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => {
                                    setTenantCode('');
                                    tenantInputRef.current?.focus();
                                  }}
                                  aria-label="清空企业空间编码"
                                  className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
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
                      {renderSubmitContent('进入工作台')}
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
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label className="block text-xs font-medium text-slate-600">
                          企业绑定手机号
                        </label>
                        <AnimatePresence>
                          {matchedPhonePersona && (
                            <motion.span
                              initial={{ opacity: 0, x: 4 }}
                              animate={{ opacity: 1, x: 0 }}
                              exit={{ opacity: 0, x: 4 }}
                              transition={{ duration: 0.14 }}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F8A5F]"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>{matchedPhonePersona.name}</span>
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </div>
                      <div className="group relative">
                        <Smartphone className="oa-field-icon pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          ref={phoneInputRef}
                          value={phone}
                          inputMode="numeric"
                          maxLength={11}
                          onChange={(e) => {
                            setPhone(e.target.value.replace(/\D/g, '').slice(0, 11));
                            issuedSmsRef.current = null;
                            setIssuedSms(null);
                            setErrorMsg('');
                            if (fieldError === 'phone') setFieldError(null);
                          }}
                          placeholder="请输入 11 位手机号"
                          className={`oa-input h-[44px] pl-9 pr-16 font-mono tabular-nums ${
                            fieldError === 'phone' ? 'oa-input-error' : ''
                          }`}
                        />
                        <button
                          type="button"
                          disabled={smsCooldown > 0 || submitting}
                          onClick={handleSendSms}
                          className="absolute right-1.5 top-1/2 inline-flex h-[32px] -translate-y-1/2 items-center rounded-[7px] border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-[11.5px] font-semibold text-[#1D46B8] tabular-nums transition hover:border-[#93B4FD] hover:bg-[#E1ECFF] disabled:cursor-not-allowed disabled:border-[#E2E8F0] disabled:bg-[#F8FAFC] disabled:text-slate-400"
                        >
                          {smsCooldown > 0 ? `${smsCooldown}s 后重发` : '获取验证码'}
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label className="block text-xs font-medium text-slate-600">
                          6 位短信验证码
                        </label>
                        {issuedSms && issuedSms.phone === phone.trim() && (
                          <button
                            type="button"
                            onClick={() => {
                              setSmsCode(issuedSms.code);
                              setErrorMsg('');
                              if (fieldError === 'smsCode') setFieldError(null);
                            }}
                            className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#2356D8] transition hover:bg-[#E0EBFF]"
                          >
                            <Sparkles className="h-2.5 w-2.5" />
                            <span>填入 {issuedSms.code}</span>
                          </button>
                        )}
                      </div>

                      {/* 精工 6 格光学验证码槽（底层保留单原生 input 兼容粘贴与自动填充） */}
                      <div className="relative">
                        <input
                          ref={smsCodeInputRef}
                          value={smsCode}
                          inputMode="numeric"
                          maxLength={6}
                          autoComplete="one-time-code"
                          aria-label="6 位短信验证码"
                          onFocus={() => setSmsFocused(true)}
                          onBlur={() => setSmsFocused(false)}
                          onChange={(e) => {
                            const next = e.target.value.replace(/\D/g, '').slice(0, 6);
                            setSmsCode(next);
                            setErrorMsg('');
                            if (fieldError === 'smsCode') setFieldError(null);
                          }}
                          className="absolute inset-0 z-20 h-full w-full cursor-text opacity-0"
                        />
                        <div className="grid grid-cols-6 gap-2" aria-hidden="true">
                          {[0, 1, 2, 3, 4, 5].map((slotIdx) => {
                            const digit = smsCode[slotIdx] || '';
                            const isCurrent = smsFocused && slotIdx === activeSmsSlotIndex;
                            const isErrored = fieldError === 'smsCode';
                            return (
                              <div
                                key={slotIdx}
                                className={`relative flex h-[44px] items-center justify-center rounded-[9px] border font-mono text-[16px] font-bold tabular-nums transition-all duration-150 ${
                                  isErrored
                                    ? 'border-[#DC2626] bg-[#FFFDFD] text-[#BE123C]'
                                    : isCurrent
                                    ? 'border-[#2356D8] bg-white text-slate-900 shadow-[0_0_0_3px_rgba(35,86,216,0.13)]'
                                    : digit
                                    ? 'border-[#93B4FD] bg-white text-[#1D46B8] shadow-[inset_0_1px_0_#FFFFFF]'
                                    : 'border-[#D2DCE9] bg-gradient-to-b from-[#FAFBFD] to-white text-slate-400'
                                }`}
                              >
                                {digit ? (
                                  <motion.span
                                    key={`d-${slotIdx}-${digit}`}
                                    initial={{ scale: 0.72, opacity: 0.4 }}
                                    animate={{ scale: 1, opacity: 1 }}
                                    transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                                  >
                                    {digit}
                                  </motion.span>
                                ) : isCurrent ? (
                                  <span className="oa-otp-caret h-4 w-[1.5px] rounded-full bg-[#2356D8]" />
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting || loginSuccess}
                      className={`group mt-2 h-[44px] w-full justify-center text-[13.5px] font-semibold ${
                        loginSuccess ? 'oa-btn-approve' : 'oa-btn-primary'
                      }`}
                    >
                      {renderSubmitContent('验证并进入工作台')}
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
                      const chipStyle =
                        prov.id === 'wecom'
                          ? 'border-[#96E0C3] bg-gradient-to-br from-[#F0FDF9] to-[#D1FAE5] text-[#047857] group-hover:border-[#0F8A5F] group-hover:from-[#10B981] group-hover:to-[#0D9488]'
                          : prov.id === 'dingtalk'
                          ? 'border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] to-[#DBEAFE] text-[#1D4ED8] group-hover:border-[#1D4ED8] group-hover:from-[#0EA5E9] group-hover:to-[#2563EB]'
                          : 'border-[#C7D2FE] bg-gradient-to-br from-[#EEF2FF] to-[#E0E7FF] text-[#4338CA] group-hover:border-[#4338CA] group-hover:from-[#4F46E5] group-hover:to-[#4338CA]';
                      return (
                        <motion.button
                          key={prov.id}
                          type="button"
                          disabled={submitting || loginSuccess}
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
                            <span
                              className={`flex h-7 w-7 items-center justify-center rounded-[8px] border shadow-[inset_0_1px_0_#FFFFFF] transition group-hover:text-white ${chipStyle}`}
                            >
                              {isProviderLoading ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : loginSuccess && ssoLoadingMethod === prov.authMethod ? (
                                <Check className="h-4 w-4" />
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
                  role="alert"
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

          </motion.div>
        </div>

        <div className="relative z-10 mt-auto flex items-center justify-center gap-2 pt-4 text-[11px] text-slate-400 lg:justify-end">
          <BrandCrestSvg className="h-4 w-4 shrink-0 opacity-90" />
          <span>{platformDisplayName}</span>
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
        <div className="space-y-3 text-xs leading-relaxed text-slate-600">
          <p>
            {remote
              ? '请联系系统管理员在「组织与成员」中为您重置登录密码。'
              : '支持通过企业域控自助修改密码，或点击下方按钮通知系统管理员协助重置。'}
          </p>
          {username.trim() && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2">
              <div className="min-w-0">
                <span className="text-[11px] text-slate-400">当前待重置账号</span>
                <div className="truncate font-mono text-xs font-semibold text-slate-800">
                  {username.trim()}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyAccountForReset}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#DCE4F0] bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-[#93B4FD] hover:text-[#2356D8]"
              >
                {copiedAccount ? (
                  <>
                    <Check className="h-3 w-3 text-[#0F8A5F]" />
                    <span className="text-[#0F8A5F]">已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>复制账号</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
