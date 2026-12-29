import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle, ArrowUpCircle, Check, CheckCircle2, Circle, Clock, Copy, KeyRound, Loader2, ShieldAlert, ShieldCheck,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { normalizeEditionId } from '@/config/editions';
import {
  DEMO_LICENSE_PRESETS, LICENSE_EDITION_LABELS, activateLicense, completeMockLocalUpdate,
  getLicenseStatus, getLocalUpdateStatus, triggerLocalUpdate,
} from '@/services/api/licenseUpgrade.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import type { LicenseStatus, LocalUpdateStatus } from '@/types/oa';
import { copyTextToClipboard } from '@/utils/clipboard';
import {
  LICENSE_STATUS_CHANGED_EVENT, OPEN_LICENSE_ACTIVATE_MODAL_EVENT, OPEN_LOCAL_UPGRADE_MODAL_EVENT,
  openLicenseActivateModal, openLocalUpgradeModal,
} from '@/utils/orgModeStore';

const UPGRADE_STEPS = [
  { key: 'DOWNLOADING', label: '下载校验', desc: '拉取目标版本升级包并校验文件签名', pct: 22 },
  { key: 'BACKING_UP', label: '数据备份', desc: '自动备份全量业务数据库，保障数据零丢失', pct: 45 },
  { key: 'MIGRATING', label: '数据库平滑升级', desc: '执行增量结构升级，历史记录原样保留', pct: 70 },
  { key: 'SWITCHING', label: '服务切换', desc: '平滑切换新版本服务，短暂重连自动恢复', pct: 88 },
  { key: 'VERIFYING', label: '就绪核验', desc: '核验核心服务状态，准备恢复正常访问', pct: 100 },
] as const;

export const LicenseAndUpdateBanner: React.FC<{ slot: 'header' | 'banner' }> = ({ slot }) => {
  const { user, switchEdition, refreshEditionConfig, pushToast } = useOAStore();
  const [license, setLicense] = useState<LicenseStatus | null>(null);
  const [updateStatus, setUpdateStatus] = useState<LocalUpdateStatus | null>(null);
  const [activateOpen, setActivateOpen] = useState(false);
  const [licenseInput, setLicenseInput] = useState('');
  const [activating, setActivating] = useState(false);
  const [copiedFp, setCopiedFp] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgrading, setUpgrading] = useState(false);
  const [stepIdx, setStepIdx] = useState(-1);
  const [upgradeDone, setUpgradeDone] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const [lic, upd] = await Promise.all([
        getLicenseStatus(),
        user?.isAdmin ? getLocalUpdateStatus().catch(() => null) : Promise.resolve(null),
      ]);
      if (!mountedRef.current) return;
      setLicense(lic);
      if (upd) setUpdateStatus(upd);
    } catch { /* ignore */ }
  }, [user?.isAdmin]);

  useEffect(() => {
    void refreshStatus();
    const onChanged = () => void refreshStatus();
    window.addEventListener(LICENSE_STATUS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(LICENSE_STATUS_CHANGED_EVENT, onChanged);
  }, [refreshStatus]);

  useEffect(() => {
    if (slot !== 'header') return;
    const onUpgrade = () => {
      void refreshStatus();
      if (!upgrading) {
        setUpgradeDone(false);
        setStepIdx(-1);
        setReconnecting(false);
      }
      setUpgradeOpen(true);
    };
    const onActivate = () => {
      setLicenseInput('');
      setCopiedFp(false);
      setActivateOpen(true);
    };
    window.addEventListener(OPEN_LOCAL_UPGRADE_MODAL_EVENT, onUpgrade);
    window.addEventListener(OPEN_LICENSE_ACTIVATE_MODAL_EVENT, onActivate);
    return () => {
      window.removeEventListener(OPEN_LOCAL_UPGRADE_MODAL_EVENT, onUpgrade);
      window.removeEventListener(OPEN_LICENSE_ACTIVATE_MODAL_EVENT, onActivate);
    };
  }, [slot, refreshStatus, upgrading]);

  const handleCopyFingerprint = async () => {
    if (!license?.instanceFingerprint) return;
    const ok = await copyTextToClipboard(license.instanceFingerprint);
    if (ok) {
      setCopiedFp(true);
      pushToast('本机实例识别码已复制', 'success');
      window.setTimeout(() => {
        if (mountedRef.current) setCopiedFp(false);
      }, 1800);
    } else {
      pushToast('复制失败，请手动选中识别码复制', 'warning');
    }
  };

  const handleActivate = async () => {
    if (!licenseInput.trim() || activating) return;
    setActivating(true);
    try {
      const res = await activateLicense(licenseInput);
      if (!mountedRef.current) return;
      setLicense(res.status);
      if (API_MODE === 'remote') {
        void refreshEditionConfig();
      } else {
        switchEdition(normalizeEditionId(res.status.editionId));
      }
      pushToast(res.message, 'success');
      setActivateOpen(false);
      setLicenseInput('');
      if (res.upgradedPackageAvailable) {
        try {
          const latestUpd = await getLocalUpdateStatus();
          if (mountedRef.current) setUpdateStatus(latestUpd);
        } catch {
          // 忽略升级包探测失败，不影响已完成的授权激活
        }
        if (mountedRef.current) {
          setUpgradeDone(false);
          setStepIdx(-1);
          setReconnecting(false);
          setUpgradeOpen(true);
        }
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '授权激活失败', 'error');
    } finally {
      if (mountedRef.current) setActivating(false);
    }
  };

  const handleStartUpgrade = async () => {
    if (upgrading) return;
    setUpgrading(true);
    setUpgradeDone(false);
    setReconnecting(false);
    setStepIdx(0);
    try {
      const started = await triggerLocalUpdate(license?.editionId);
      if (!mountedRef.current) return;
      setUpdateStatus(started);
      if (API_MODE !== 'remote') {
        for (let i = 0; i < UPGRADE_STEPS.length; i += 1) {
          if (!mountedRef.current) return;
          setStepIdx(i);
          await new Promise((r) => window.setTimeout(r, 620));
        }
        if (!mountedRef.current) return;
        const done = completeMockLocalUpdate(started.activeJobId, started.latestVersion, started.targetEdition);
        setUpdateStatus(done);
        setStepIdx(UPGRADE_STEPS.length);
        setUpgradeDone(true);
        pushToast(`已无损升级至 ${done.currentVersion}，历史数据完整保留`, 'success');
      } else {
        let finished = false;
        for (let attempt = 0; attempt < 40; attempt += 1) {
          await new Promise((r) => window.setTimeout(r, 3000));
          if (!mountedRef.current) return;
          let latest: LocalUpdateStatus;
          try {
            latest = await getLocalUpdateStatus();
            setReconnecting(false);
          } catch {
            // 服务切换重启期间短暂 502/503，静默自动重连
            setReconnecting(true);
            continue;
          }
          if (!mountedRef.current) return;
          setUpdateStatus(latest);
          const idx = UPGRADE_STEPS.findIndex((s) => s.key === latest.state);
          if (idx >= 0) setStepIdx(idx);
          if (latest.state === 'COMPLETED') {
            finished = true;
            setStepIdx(UPGRADE_STEPS.length);
            setUpgradeDone(true);
            void refreshEditionConfig();
            pushToast(`已无损升级至 ${latest.currentVersion}`, 'success');
            break;
          }
          if (latest.state === 'FAILED' || latest.state === 'ROLLED_BACK') {
            throw new Error(latest.errorDetail || '升级未完成，系统已自动回滚至原版本');
          }
        }
        if (!finished && mountedRef.current) {
          throw new Error('升级耗时较长，请稍后在「授权与版本升级」页查看最新状态');
        }
      }
    } catch (err) {
      if (mountedRef.current) {
        pushToast(err instanceof Error ? err.message : '升级启动失败', 'error');
        setStepIdx(-1);
      }
    } finally {
      if (mountedRef.current) {
        setReconnecting(false);
        setUpgrading(false);
      }
    }
  };

  if (slot === 'banner') {
    if (!license || (license.degradationStage <= 1 && !license.clockRollbackDetected)) return null;
    const isCritical = license.degradationStage === 4 || Boolean(license.clockRollbackDetected);
    const copy = license.clockRollbackDetected
      ? '检测到服务器系统时间异常回拨，系统已切换至降速保护状态，请校准系统时间或更新授权码。'
      : license.degradationStage === 2
      ? '当前年度授权已逾期，系统正以轻度降速模式运行，业务数据完好可用。'
      : license.degradationStage === 3
      ? '当前年度授权已逾期超过 15 天，已进入慢速保护并暂缓批量导出，输入新授权码立即恢复全速。'
      : '当前年度授权已逾期超过 60 天，已进入保底查阅模式，历史数据与在途审批不受影响。';
    return (
      <div className={`flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2 text-xs ${isCritical ? 'border-rose-200 bg-rose-50/90 text-rose-900' : 'border-amber-200 bg-amber-50/90 text-amber-950'}`}>
        <div className="flex min-w-0 items-center gap-2">
          {isCritical ? <ShieldAlert className="h-4 w-4 shrink-0 text-[#DC2626]" /> : <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" />}
          <span className="font-medium">{copy}</span>
        </div>
        {user?.isAdmin ? (
          <button type="button" onClick={() => openLicenseActivateModal()} className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[#2356D8] px-3 text-[11.5px] font-semibold text-white transition hover:bg-[#1B44B0]">
            <KeyRound className="h-3 w-3" /><span>立即激活</span>
          </button>
        ) : (
          <span className="shrink-0 whitespace-nowrap text-[11.5px] font-medium opacity-80">请联系管理员更新授权码</span>
        )}
      </div>
    );
  }

  const showExpiringPill = Boolean(user?.isAdmin && license && license.degradationStage === 1);
  const showUpdatePill = Boolean(user?.isAdmin && updateStatus?.hasUpdate && (!license || license.degradationStage <= 1));
  const progressPct = upgradeDone ? 100 : stepIdx >= 0 ? UPGRADE_STEPS[Math.min(stepIdx, UPGRADE_STEPS.length - 1)].pct : 0;

  return (
    <>
      {showExpiringPill && license && (
        <button type="button" onClick={() => openLicenseActivateModal()} title={`授权剩余 ${Math.max(1, license.remainingDays)} 天，点击续期`} className="inline-flex h-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded-[8px] border border-amber-300 bg-amber-50 px-2 text-[11.5px] font-semibold text-amber-800 transition hover:bg-amber-100 md:px-2.5">
          <Clock className="h-3.5 w-3.5 text-[#D97706]" />
          <span className="tabular-nums">剩余 {Math.max(1, license.remainingDays)} 天</span>
        </button>
      )}
      {showUpdatePill && updateStatus && (
        <button type="button" onClick={() => openLocalUpgradeModal()} title={`发现新版本 ${updateStatus.latestVersion}，点击无损升级`} className="inline-flex h-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded-[8px] border border-[#C7D8FE] bg-[#EEF3FF] px-2 text-[11.5px] font-semibold text-[#1D46B8] transition hover:bg-[#E1EBFF] md:px-2.5">
          <ArrowUpCircle className="h-3.5 w-3.5 text-[#2356D8]" />
          <span className="hidden sm:inline">发现新版本</span>
        </button>
      )}

      <Modal open={activateOpen} onClose={() => !activating && setActivateOpen(false)} title="激活年度授权码" icon={<KeyRound className="h-4 w-4" />} maxWidthClass="max-w-lg"
        footer={<><button type="button" disabled={activating} onClick={() => setActivateOpen(false)} className="oa-btn-ghost text-xs">取消</button><button type="button" disabled={activating || !licenseInput.trim()} onClick={() => void handleActivate()} className="oa-btn-brand text-xs">{activating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}<span>验证并激活</span></button></>}
      >
        <div className="space-y-3.5 text-xs">
          {license && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
              <span className="whitespace-nowrap text-slate-500">本机实例识别码</span>
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="break-all font-mono font-semibold text-slate-900">{license.instanceFingerprint}</span>
                <button
                  type="button"
                  onClick={() => void handleCopyFingerprint()}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium text-[#2356D8] transition hover:bg-[#EEF3FF]"
                  title="复制本机实例识别码"
                >
                  {copiedFp ? <Check className="h-3 w-3 text-[#0F8A5F]" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedFp ? '已复制' : '复制'}</span>
                </button>
              </div>
            </div>
          )}
          <div>
            <label className="mb-1.5 block font-medium text-slate-700">粘贴授权码</label>
            <textarea
              rows={3}
              value={licenseInput}
              onChange={(e) => setLicenseInput(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && licenseInput.trim()) {
                  e.preventDefault();
                  void handleActivate();
                }
              }}
              placeholder="例如：ZAOA-DISTRIBUTOR-2027"
              className="oa-input w-full font-mono text-xs"
            />
          </div>
          {API_MODE !== 'remote' && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-slate-500">快捷填入示例授权码</div>
              <div className="flex flex-wrap gap-1.5">
                {DEMO_LICENSE_PRESETS.map((p) => (
                  <button key={p.code} type="button" onClick={() => setLicenseInput(p.code)} className="rounded-md border border-[#DCE3EE] bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:border-[#93B4FD] hover:bg-[#EEF3FF] hover:text-[#1D46B8]">
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>

      <Modal open={upgradeOpen} onClose={() => !upgrading && setUpgradeOpen(false)} title="云端无损覆盖升级" icon={<ArrowUpCircle className="h-4 w-4" />} maxWidthClass="max-w-lg"
        footer={upgradeDone ? <button type="button" onClick={() => setUpgradeOpen(false)} className="oa-btn-brand text-xs">完成</button> : <><button type="button" disabled={upgrading} onClick={() => setUpgradeOpen(false)} className="oa-btn-ghost text-xs">稍后升级</button><button type="button" disabled={upgrading || !updateStatus?.hasUpdate} title={!updateStatus?.hasUpdate ? '当前已是最新版本' : undefined} onClick={() => void handleStartUpgrade()} className="oa-btn-brand text-xs disabled:cursor-not-allowed disabled:opacity-50">{upgrading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}<span>{upgrading ? '升级执行中...' : updateStatus?.hasUpdate ? '立即无损升级' : '当前已是最新'}</span></button></>}
      >
        <div className="space-y-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF]/60 px-3.5 py-2.5">
            <div className="flex items-center gap-2 font-semibold text-[#1D46B8]"><ShieldCheck className="h-4 w-4 shrink-0" /><span>历史业务数据全程保留，升级前自动备份全库</span></div>
            {updateStatus && <span className="whitespace-nowrap font-mono text-[11px] font-semibold tabular-nums text-[#2356D8]">{updateStatus.currentVersion} → {updateStatus.latestVersion}</span>}
          </div>
          {updateStatus && stepIdx === -1 && (
            <div className="space-y-1.5 border-t border-[#EDF2F7] pt-2.5">
              <div className="flex items-center justify-between text-slate-500"><span>目标规格：{LICENSE_EDITION_LABELS[updateStatus.targetEdition]}</span><span className="tabular-nums">约 {updateStatus.packageSizeMb} MB</span></div>
              {(updateStatus.releaseNotes || []).map((line) => (
                <div key={line} className="flex items-start gap-2 text-slate-700"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#2356D8]" /><span>{line}</span></div>
              ))}
            </div>
          )}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600"><span>升级进度</span><span className="tabular-nums text-[#2356D8]">{progressPct}%</span></div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E8EEF6]">
              <motion.div className="h-full rounded-full bg-[#2356D8]" animate={{ width: `${progressPct}%` }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} />
            </div>
            <div className="divide-y divide-[#EDF2F7] rounded-lg border border-[#E2E8F0] bg-white">
              {UPGRADE_STEPS.map((s, idx) => {
                const done = upgradeDone || stepIdx > idx;
                const active = !upgradeDone && stepIdx === idx;
                return (
                  <div key={s.key} className="flex items-center justify-between gap-3 px-3.5 py-2">
                    <div className="flex items-center gap-2.5">
                      {done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0F8A5F]" /> : active ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#2356D8]" /> : <Circle className="h-4 w-4 shrink-0 text-slate-300" />}
                      <div><div className={`font-semibold ${done || active ? 'text-slate-900' : 'text-slate-400'}`}>{s.label}</div><div className="text-[11px] text-slate-500">{s.desc}</div></div>
                    </div>
                    <span className={`text-[11px] font-medium ${done ? 'text-[#0F8A5F]' : active ? 'text-[#2356D8]' : 'text-slate-400'}`}>{done ? '已完成' : active ? '进行中' : '等待中'}</span>
                  </div>
                );
              })}
            </div>
          </div>
          {reconnecting && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-amber-800">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              <span>服务正在重启切换，每 3 秒自动重连核验中...</span>
            </div>
          )}
          {upgradeDone && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 font-medium text-[#0F8A5F]">
              <CheckCircle2 className="h-4 w-4 shrink-0" /><span>已完成版本升级，所有历史业务数据完整保留。</span>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
};
