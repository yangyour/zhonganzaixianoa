import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Building2,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Smartphone,
  UserCheck,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { useOAStore } from '@/store/OAStoreContext';
import { Modal } from '@/components/common/Modal';
import type { RolePersonaId } from '@/types/oa';

type AuthTab = 'password' | 'sms' | 'sso';

export const LoginPage: React.FC = () => {
  const { login, loginWithSSO, pushToast } = useOAStore();
  const navigate = useNavigate();

  const [authTab, setAuthTab] = useState<AuthTab>('password');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('zazx@2026');
  const [phone, setPhone] = useState('13800138000');
  const [smsCode, setSmsCode] = useState('882610');
  const [selectedPersona, setSelectedPersona] = useState<RolePersonaId>('admin');
  const [errorMsg, setErrorMsg] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [remember, setRemember] = useState(true);
  const [forgotOpen, setForgotOpen] = useState(false);

  const activePersona = useMemo(
    () => BRAND_CONFIG.demoPersonas.find((p) => p.id === selectedPersona) || BRAND_CONFIG.demoPersonas[0],
    [selectedPersona]
  );

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!username.trim() || !password.trim()) {
      setErrorMsg('请输入账号和密码');
      pushToast('请输入账号和密码', 'warning');
      return;
    }
    const ok = login(username, password);
    if (!ok) {
      setErrorMsg('账号或密码错误，请核对后重新输入');
      return;
    }
    navigate('/application/synergy/enterprisePortal');
  };

  const handleSmsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!/^1\d{10}$/.test(phone.trim()) || smsCode.trim().length < 4) {
      setErrorMsg('请输入有效的 11 位手机号与验证码');
      return;
    }
    loginWithSSO('手机验证码', selectedPersona);
    navigate('/application/synergy/enterprisePortal');
  };

  const handleSsoClick = (method: '企业微信 SSO' | '钉钉统一认证' | 'LDAP 域控') => {
    loginWithSSO(method, selectedPersona);
    navigate('/application/synergy/enterprisePortal');
  };

  const applyPersonaQuickFill = (personaId: RolePersonaId) => {
    const p = BRAND_CONFIG.demoPersonas.find((item) => item.id === personaId);
    if (!p) return;
    setSelectedPersona(personaId);
    setUsername(p.username);
    setPassword('zazx@2026');
    setPhone(p.phone);
    setErrorMsg('');
  };

  const previewPermChecks = [
    { label: '系统管理后台', ok: activePersona.isAdmin },
    { label: '待办批量审批', ok: activePersona.isAdmin || activePersona.permissions.includes('workflow:batchApprove') },
    { label: '安全导出报表', ok: activePersona.isAdmin || activePersona.permissions.includes('data:export') },
    { label: '手机号/金额明文', ok: activePersona.isAdmin || (activePersona.permissions.includes('field:unmaskPhone') && activePersona.permissions.includes('field:unmaskAmount')) },
  ];

  return (
    <div className="flex min-h-screen bg-white text-slate-900">
      {/* 左侧：企业私有化统一门户鉴权蓝图展示（实时联动右侧角色选择） */}
      <div className="relative hidden flex-col justify-between overflow-hidden border-r border-[#E2E8F0] bg-[#F3F6FA] p-12 lg:flex lg:w-[54%]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.65]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(35,86,216,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(35,86,216,0.06) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
            maskImage: 'radial-gradient(ellipse 75% 75% at 50% 50%, black 26%, transparent 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-45 blur-3xl"
          style={{ background: 'radial-gradient(circle, rgba(35,86,216,0.16), transparent 70%)' }}
        />

        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2356D8] text-white shadow-[0_2px_10px_rgba(35,86,216,0.3)]">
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
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C7D8FE] bg-white/95 px-3 py-1 text-[11px] font-semibold text-[#1D46B8] shadow-sm">
            <ShieldCheck className="h-3.5 w-3.5 text-[#2356D8]" />
            {BRAND_CONFIG.deploymentMode}
          </span>
        </div>

        {/* 统一身份认证与实时权限预览浮卡 */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42, ease: [0.24, 1, 0.4, 1] }}
          className="relative z-10 mx-auto w-full max-w-[476px] space-y-4"
        >
          <div className="rounded-2xl border border-[#DCE3EE] bg-white/95 p-6 shadow-[0_14px_38px_rgba(15,23,42,0.08)] backdrop-blur-md">
            <div className="flex items-center justify-between border-b border-[#EDF2F7] pb-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#2356D8] text-xs font-bold text-white shadow-sm">
                  {activePersona.avatarText}
                </span>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-900">{activePersona.name}</span>
                    <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                      {activePersona.role}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{activePersona.department}</div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                <span className="h-1.5 w-1.5 rounded-full bg-[#0F8A5F]" />
                内网直连
              </span>
            </div>

            {/* 动态角色权限实时预览 */}
            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-slate-500">
                <span>当前所选角色实时鉴权预览</span>
                <span className="font-normal text-slate-400">登录后即时生效</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {previewPermChecks.map((item) => (
                  <div
                    key={item.label}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 transition-colors ${
                      item.ok
                        ? 'border-emerald-200/80 bg-emerald-50/40 text-slate-800'
                        : 'border-[#E8EDF5] bg-[#F8FAFC] text-slate-400'
                    }`}
                  >
                    <span className="truncate font-medium">{item.label}</span>
                    {item.ok ? (
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#0F8A5F] text-white">
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-slate-400">
                        <Lock className="h-2.5 w-2.5" />
                        受控
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-5 grid grid-cols-3 gap-4 border-t border-[#EDF2F7] pt-4 text-xs">
              <div>
                <div className="text-[11px] text-slate-400">年度目标达成</div>
                <div className="mt-0.5 font-bold tabular-nums text-slate-900">111.7%</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">渠道+直签双轨</div>
                <div className="mt-0.5 font-bold tabular-nums text-[#2356D8]">¥13,175万</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">统一门户接入</div>
                <div className="mt-0.5 font-bold tabular-nums text-[#0F8A5F]">5 大系统</div>
              </div>
            </div>
          </div>
        </motion.div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-500">
          <span>{BRAND_CONFIG.copyright}</span>
          <span>支持 AD/LDAP · 企业微信 · 钉钉统一鉴权</span>
        </div>
      </div>

      {/* 右侧：单机版统一门户登录表单 */}
      <div className="flex flex-1 flex-col justify-between p-8 sm:p-12">
        <div className="flex items-center justify-between lg:justify-end">
          <div className="flex items-center gap-2 lg:hidden">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2356D8] text-xs font-semibold text-white">
              智
            </div>
            <span className="text-sm font-bold text-slate-900">{BRAND_CONFIG.shortName}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#D8E0EB] bg-[#F8FAFC] px-3 py-1 text-xs font-medium text-slate-600">
            <Building2 className="h-3.5 w-3.5 text-[#2356D8]" />
            <span>统一身份认证中心 · 单机私有化版</span>
          </div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32 }}
          className="mx-auto w-full max-w-[392px]"
        >
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">统一门户登录</h1>

          {/* 弹性滑块认证方式切换 */}
          <div className="mt-5 grid grid-cols-3 gap-1 rounded-[11px] bg-[#EEF2F7] p-1 text-xs font-medium">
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
                  className={`relative flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition ${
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
          </div>

          {/* 演示角色权限视角快捷选择 */}
          <div className="mt-4 rounded-xl border border-[#DCE3EE] bg-[#F8FAFC] p-3">
            <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1">
                <UserCheck className="h-3.5 w-3.5 text-[#2356D8]" />
                切换演示角色视角
              </span>
              <span className="text-[10.5px] font-normal text-slate-400">自动填充账号与权限</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {BRAND_CONFIG.demoPersonas.map((p) => {
                const active = selectedPersona === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPersonaQuickFill(p.id)}
                    className={`rounded-lg border px-2.5 py-2 text-left transition ${
                      active
                        ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8] shadow-[0_1px_3px_rgba(35,86,216,0.12)]'
                        : 'border-[#E2E8F0] bg-white text-slate-700 hover:border-[#CBD5E1]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span>{p.role}</span>
                      <span className="text-[10px] font-normal opacity-75">{p.name}</span>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="mt-2 truncate px-0.5 text-[10.5px] text-slate-500">
              权限说明：{activePersona.summary}
            </div>
          </div>

          {authTab === 'password' && (
            <form onSubmit={handlePasswordSubmit} className="mt-5 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">企业账号</label>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="输入账号（如 admin / chenzy / wanghy）"
                  autoComplete="username"
                  className="oa-input h-10"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">登录密码</label>
                <div className="relative">
                  <input
                    type={showPwd ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="输入密码"
                    autoComplete="current-password"
                    className="oa-input h-10 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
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
                  保持登录会话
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
                className="oa-btn-primary mt-1 h-10 w-full justify-center text-[13px]"
              >
                <span>进入工作台</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </form>
          )}

          {authTab === 'sms' && (
            <form onSubmit={handleSmsSubmit} className="mt-5 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">企业绑定手机号</label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="请输入 11 位手机号"
                  className="oa-input h-10 tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">短信验证码</label>
                <div className="flex gap-2">
                  <input
                    value={smsCode}
                    onChange={(e) => setSmsCode(e.target.value)}
                    placeholder="6 位验证码"
                    className="oa-input h-10 flex-1 tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSmsCode('882610');
                      pushToast('演示验证码 882610 已发送至绑定手机', 'info');
                    }}
                    className="oa-btn-ghost h-10 shrink-0 text-xs"
                  >
                    获取验证码
                  </button>
                </div>
              </div>
              <button
                type="submit"
                className="oa-btn-primary mt-1 h-10 w-full justify-center text-[13px]"
              >
                <span>验证并进入工作台</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </form>
          )}

          {authTab === 'sso' && (
            <div className="mt-5 space-y-2.5">
              {BRAND_CONFIG.ssoProviders.map((prov) => (
                <button
                  key={prov.id}
                  type="button"
                  onClick={() => handleSsoClick(prov.authMethod)}
                  className="group flex h-11 w-full items-center justify-between rounded-xl border border-[#D8E0EB] bg-white px-4 text-xs font-semibold text-slate-800 transition hover:border-[#2356D8] hover:bg-[#F5F8FF] hover:text-[#1D46B8]"
                >
                  <span className="flex items-center gap-2.5">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] transition group-hover:bg-[#2356D8] group-hover:text-white">
                      <ShieldCheck className="h-3.5 w-3.5" />
                    </span>
                    <span>使用 {prov.label} 一键单点登录</span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-[#2356D8]" />
                </button>
              ))}
            </div>
          )}

          {errorMsg && (
            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-600">
              {errorMsg}
            </div>
          )}
        </motion.div>

        <div className="text-center text-[11px] text-slate-400 lg:text-right">
          {BRAND_CONFIG.platformName}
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
              pushToast('已提交密码重置工单给系统管理员', 'info');
            }}
            className="oa-btn-primary text-xs"
          >
            提交重置申请
          </button>
        }
      >
        <p className="text-xs leading-relaxed text-slate-600">
          私有化单机部署环境支持通过企业域控自助改密，或点击下方按钮通知系统管理员重置密码。
        </p>
      </Modal>
    </div>
  );
};
