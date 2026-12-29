import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Calendar,
  Clock3,
  ExternalLink,
  Filter,
  Headphones,
  Layers,
  MapPin,
  PackageCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { VendorLogo } from '@/components/common/VendorLogo';
import { IronTriangleGlyph } from '@/components/common/VisualBadges';
import {
  useScreenDialog,
  ScreenButton,
  formatWan,
  tonePillClass,
  type DrilldownPayload,
  type ScreenTokens,
} from '../screenTheme';

// 旧版风险卡片仍可能携带早期菜单地址，跳往对应的现有业务页面。
const SCREEN_LINKS: Record<string, string> = {
  '/application/commerce/salesContract': '/application/commerce/contractsOverview',
  '/application/operation/productBrand': '/application/operation/productManagementOperations',
  '/application/crm/salesProjectBoard': '/application/sales/projectManage',
  '/application/analysis/salesTargetBoard': '/application/target/application-list/lx_sales_target',
  '/application/analysis/kaClientTarget': '/application/target/application-list/lx_client_target',
  '/application/consign/pmpDeliveryBoard': '/application/consign/projectDeliveryOverview',
  '/application/consign/serviceTicketHub': '/application/consign/serviceManagementOverview',
  '/application/channel/manage': '/application/basics/channelManage',
};

interface DrilldownDrawerProps {
  payload: DrilldownPayload | null;
  tokens: ScreenTokens;
  channelEnabled: boolean;
  onClose: () => void;
  onNavigate: (path: string) => void;
  onSelectRegion?: (region: string) => void;
}

export const DrilldownDrawer: React.FC<DrilldownDrawerProps> = ({
  payload,
  tokens,
  onClose,
  channelEnabled,
  onNavigate,
  onSelectRegion,
}) => {
  const { darkMode } = tokens;
const dialogRef = useScreenDialog<HTMLElement>(!!payload);

  const meta = React.useMemo(() => {
    if (!payload) return null;
    switch (payload.type) {
      case 'month':
        return {
          title: `${payload.month} 月签约与回款明细`,
          icon: <Calendar className="h-4 w-4 text-sky-400" />,
          targetPath: '/application/commerce/contractsOverview',
          targetLabel: '前往销售合同台账',
        };
      case 'region':
        return {
          title: `${payload.item.region} · 区域经营透视`,
          icon: <MapPin className="h-4 w-4 text-sky-400" />,
          targetPath: '/application/analysis/salesBoardQuarterlyStatistics',
          targetLabel: '前往经营分析中心',
        };
      case 'brand':
        return {
          title: `${payload.item.brand} · 厂家品牌战情`,
          icon: <Layers className="h-4 w-4 text-sky-400" />,
          targetPath: '/application/operation/productManagementOperations',
          targetLabel: '前往品牌运营看板',
        };
      case 'risk':
        return {
          title: payload.item.name,
          icon: <AlertTriangle className="h-4 w-4 text-rose-400" />,
          targetPath: payload.item.targetPath || '/application/analysis/realtimeProgress',
          targetLabel: '前往对应模块处置',
        };
      case 'funnel':
        return {
          title: `销售阶段 · ${payload.stage.label}`,
          icon: <Filter className="h-4 w-4 text-sky-400" />,
          targetPath: '/application/sales/projectManage',
          targetLabel: '前往销售项目看板',
        };
      case 'owner':
        return {
          title: `${payload.item.owner} · 目标达成透视`,
          icon: <UserCheck className="h-4 w-4 text-sky-400" />,
          targetPath: '/application/target/application-list/lx_sales_target',
          targetLabel: '前往销售目标沙盘',
        };
      case 'ka':
        return {
          title: payload.item.customerName,
          icon: <Building2 className="h-4 w-4 text-indigo-400" />,
          targetPath: '/application/target/application-list/lx_client_target',
          targetLabel: '前往 KA 大客户目标',
        };
      case 'deliveryStage':
        return {
          title: `PMP 交付阶段 · ${payload.stage}`,
          icon: <PackageCheck className="h-4 w-4 text-emerald-400" />,
          targetPath: '/application/consign/projectDeliveryOverview',
          targetLabel: '前往 PMP 交付看板',
        };
      case 'ticket':
        return {
          title: `工单 ${payload.item.ticketNo}`,
          icon: <Headphones className="h-4 w-4 text-sky-400" />,
          targetPath: '/application/consign/serviceManagementOverview',
          targetLabel: '前往 400 工单中心',
        };
    }
  }, [payload]);

  return (
    <AnimatePresence>
      {payload && meta && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[2px]"
          />
          <motion.aside
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={meta.title}
            tabIndex={-1}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.24, ease: [0.24, 1, 0.4, 1] }}
            className={`fixed inset-y-0 right-0 z-50 flex h-[100dvh] w-full flex-col border-l pt-[env(safe-area-inset-top)] shadow-2xl sm:max-w-[440px] ${
              darkMode
                ? 'border-white/[0.10] bg-[#050C1B]/95 text-slate-100 backdrop-blur-2xl'
                : 'border-[#DCE3EE] bg-white/95 text-slate-900 backdrop-blur-2xl'
            }`}
          >
            {/* 顶栏 */}
            <div className={`flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3 sm:px-5 sm:py-3.5 ${tokens.dividerClass}`}>
              <div className="flex min-w-0 items-center gap-2">
                {meta.icon}
                <h2 className="line-clamp-2 break-all text-sm font-bold" title={meta.title}>{meta.title}</h2>
              </div>
              <ScreenButton
                variant="glass"
                size="sm"
                iconOnly
                darkMode={darkMode}
                ariaLabel="关闭下钻抽屉"
                onClick={onClose}
              >
                <X className="h-4 w-4 transition-transform duration-200 group-hover/btn:rotate-90" />
              </ScreenButton>
            </div>

            {/* 内容区 */}
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
              {payload.type === 'month' && (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { lbl: '当月签约', val: `¥${formatWan(payload.signedWan)}万`, accent: darkMode ? 'text-sky-300' : 'text-[#1D46B8]' },
                      { lbl: '当月回款', val: `¥${formatWan(payload.collectedWan)}万`, accent: darkMode ? 'text-emerald-300' : 'text-[#0F8A5F]' },
                      { lbl: '月度目标', val: `¥${formatWan(payload.targetWan)}万`, accent: '' },
                    ].map((m) => (
                      <div key={m.lbl} className={`min-w-0 rounded-xl border p-2.5 sm:p-3 ${tokens.innerRowClass}`}>
                        <div className={`text-[10.5px] ${tokens.mutedTextClass}`}>{m.lbl}</div>
                        <div className={`mt-1 truncate text-[13.5px] font-bold tabular-nums sm:text-base ${m.accent}`}>{m.val}</div>
                      </div>
                    ))}
                  </div>
                  <div>
                    <div className={`mb-2 text-xs font-semibold ${tokens.subTextClass}`}>
                      当月已签约合同明细（{payload.contracts.length}）
                    </div>
                    {payload.contracts.length === 0 ? (
                      <div className={`rounded-xl border border-dashed py-8 text-center text-xs ${tokens.dividerClass} ${tokens.mutedTextClass}`}>
                        当月暂无签约合同明细
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {payload.contracts.map((c) => (
                          <div key={c.id} className={`rounded-xl border p-3 ${tokens.innerRowClass}`}>
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs font-semibold">{c.customerName}</span>
                              <span className={`shrink-0 text-xs font-bold tabular-nums ${darkMode ? 'text-sky-300' : 'text-[#1D46B8]'}`}>
                                ¥{formatWan(c.amountWan)}万
                              </span>
                            </div>
                            <div className={`mt-1 flex items-center justify-between text-[11px] ${tokens.mutedTextClass}`}>
                              <span>
                                {c.contractNo} · {c.brand} · {c.owner}
                              </span>
                              <span className={c.isOverdue ? 'font-semibold text-rose-400' : ''}>
                                已回 ¥{formatWan(c.receivedWan)}万
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {payload.type === 'region' && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    {[
                      { lbl: '区域总产出', val: `¥${formatWan(payload.item.amountWan)}万` },
                      { lbl: '目标达成率', val: `${payload.item.achieveRate.toFixed(1)}%` },
                      { lbl: '直签签约', val: `¥${formatWan(payload.item.directWan)}万` },
                      ...(channelEnabled ? [{ lbl: '渠道贡献', val: `¥${formatWan(payload.item.channelWan)}万` }] : []),
                    ].map((k) => (
                      <div key={k.lbl} className={`rounded-xl border p-3 ${tokens.innerRowClass}`}>
                        <div className={`text-[10.5px] ${tokens.mutedTextClass}`}>{k.lbl}</div>
                        <div className="mt-1 text-base font-bold tabular-nums">{k.val}</div>
                      </div>
                    ))}
                  </div>
                  {onSelectRegion && (
                    <ScreenButton
                      variant="primary"
                      size="md"
                      darkMode={darkMode}
                      onClick={() => {
                        onSelectRegion(payload.item.region);
                        onClose();
                      }}
                      className="w-full"
                    >
                      <span>切换全屏锁定「{payload.item.region}」</span>
                      <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover/btn:translate-x-0.5 group-hover/btn:-translate-y-0.5" />
                    </ScreenButton>
                  )}
                  <div className="space-y-2">
                    <div className={`text-xs font-semibold ${tokens.subTextClass}`}>
                      近期区域签约合同（{payload.contracts.length}）
                    </div>
                    {payload.contracts.slice(0, 8).map((c) => (
                      <div key={c.id} className={`rounded-xl border p-3 ${tokens.innerRowClass}`}>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-semibold">{c.customerName}</span>
                          <span className="shrink-0 font-bold tabular-nums">¥{formatWan(c.amountWan)}万</span>
                        </div>
                        <div className={`mt-1 text-[11px] ${tokens.mutedTextClass}`}>
                          {c.brand} · {c.owner} · {c.status}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {payload.type === 'brand' && (
                <>
                  <div className={`flex items-center gap-3 rounded-xl border p-3.5 ${tokens.innerRowClass}`}>
                    <VendorLogo brand={payload.item.brand} size="md" variant="tile" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold">{payload.item.brand}</span>
                        {payload.item.isStrategic && (
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${tonePillClass('indigo', darkMode)}`}>
                            战略产品线
                          </span>
                        )}
                      </div>
                      <div className={`mt-0.5 text-xs ${tokens.mutedTextClass}`}>
                        覆盖 {payload.item.clientCount} 家客户 · 目标达成 {payload.item.achieveRate.toFixed(1)}%
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {[
                      { lbl: '累计签约', val: `¥${formatWan(payload.item.signedWan)}万` },
                      { lbl: '在途商机管道', val: `¥${formatWan(payload.item.pipelineWan)}万` },
                      { lbl: '新购签约', val: `¥${formatWan(payload.item.newWan)}万` },
                      { lbl: '服务续费', val: `¥${formatWan(payload.item.renewWan)}万` },
                    ].map((m) => (
                      <div key={m.lbl} className={`rounded-xl border p-3 ${tokens.innerRowClass}`}>
                        <div className={`text-[10.5px] ${tokens.mutedTextClass}`}>{m.lbl}</div>
                        <div className="mt-1 text-base font-bold tabular-nums">{m.val}</div>
                      </div>
                    ))}
                  </div>
                  {payload.contracts.length > 0 && (
                    <div className="space-y-2">
                      <div className={`text-xs font-semibold ${tokens.subTextClass}`}>品牌近期合同</div>
                      {payload.contracts.slice(0, 8).map((c) => (
                        <div key={c.id} className={`rounded-xl border p-3 ${tokens.innerRowClass}`}>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate font-semibold">{c.customerName}</span>
                            <span className="shrink-0 font-bold tabular-nums">¥{formatWan(c.amountWan)}万</span>
                          </div>
                          <div className={`mt-1 text-[11px] ${tokens.mutedTextClass}`}>
                            {c.contractNo} · {c.owner} · {c.isRenewal ? '续费' : '新购'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {payload.type === 'risk' && (
                <div className="space-y-3">
                  <div className={`rounded-xl border p-4 ${tokens.innerRowClass}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tonePillClass(payload.item.tone, darkMode)}`}>
                        {payload.item.status}
                      </span>
                      <span className={`text-xs ${tokens.mutedTextClass}`}>
                        {payload.item.region || '全区'}
                      </span>
                    </div>
                    <p className={`mt-3 text-xs leading-relaxed ${tokens.subTextClass}`}>
                      {payload.item.detail || '请尽快安排责任人复核并跟进闭环。'}
                    </p>
                    <div className={`mt-3 grid grid-cols-2 gap-2 border-t pt-3 text-xs ${tokens.dividerClass}`}>
                      <div>
                        <span className={tokens.mutedTextClass}>责任人</span>
                        <div className="mt-0.5 font-semibold">{payload.item.owner || '待指派'}</div>
                      </div>
                      <div>
                        <span className={tokens.mutedTextClass}>紧急级别</span>
                        <div className="mt-0.5 font-semibold">
                          {payload.item.severity === 'high' ? '高优先' : payload.item.severity === 'medium' ? '中优先' : '常规'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {payload.type === 'funnel' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div className={`rounded-xl border p-3.5 ${tokens.innerRowClass}`}>
                    <div className={`text-[11px] ${tokens.mutedTextClass}`}>当前阶段项目数</div>
                    <div className="mt-1 text-xl font-bold tabular-nums">{payload.stage.count} 个</div>
                  </div>
                  <div className={`rounded-xl border p-3.5 ${tokens.innerRowClass}`}>
                    <div className={`text-[11px] ${tokens.mutedTextClass}`}>阶段预计金额</div>
                    <div className={`mt-1 text-xl font-bold tabular-nums ${darkMode ? 'text-sky-300' : 'text-[#1D46B8]'}`}>
                      ¥{formatWan(payload.stage.amountWan)}万
                    </div>
                  </div>
                  <div className={`col-span-2 rounded-xl border p-3.5 ${tokens.innerRowClass}`}>
                    <div className={`text-[11px] ${tokens.mutedTextClass}`}>其中必签金额</div>
                    <div className={`mt-1 text-lg font-bold tabular-nums ${darkMode ? 'text-amber-300' : 'text-[#B45309]'}`}>
                      ¥{formatWan(payload.stage.mustWinWan)}万
                    </div>
                  </div>
                </div>
              )}

              {payload.type === 'owner' && (
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    { lbl: '所属部门', val: payload.item.dept || '—' },
                    { lbl: '目标达成率', val: `${payload.item.achieveRate.toFixed(1)}%` },
                    { lbl: '周期目标', val: `¥${formatWan(payload.item.targetWan)}万` },
                    { lbl: '已完成签约', val: `¥${formatWan(payload.item.signedWan)}万` },
                    { lbl: '剩余缺口', val: `¥${formatWan(payload.item.gapWan)}万` },
                    { lbl: '必签覆盖倍数', val: `${payload.item.mustWinCoverage.toFixed(2)}x` },
                  ].map((m) => (
                    <div key={m.lbl} className={`rounded-xl border p-3 ${tokens.innerRowClass}`}>
                      <div className={`text-[10.5px] ${tokens.mutedTextClass}`}>{m.lbl}</div>
                      <div className="mt-1 text-base font-bold tabular-nums">{m.val}</div>
                    </div>
                  ))}
                </div>
              )}

              {payload.type === 'ka' && (
                <div className="space-y-3">
                  <div className={`flex items-center justify-between rounded-xl border p-3.5 ${tokens.innerRowClass}`}>
                    <div className="flex items-center gap-2">
                      {payload.item.isIronTriangle && <IronTriangleGlyph className="h-4 w-4 text-indigo-400" />}
                      <span className="text-xs font-semibold">
                        {payload.item.tier} · {payload.item.industry || '重点行业'}
                      </span>
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tonePillClass(payload.item.achieveRate >= 80 ? 'emerald' : 'sky', darkMode)}`}>
                      达成 {payload.item.achieveRate.toFixed(1)}%
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {[
                      { lbl: '目标额', val: `¥${formatWan(payload.item.annualTargetWan)}万` },
                      { lbl: '累计产出', val: `¥${formatWan(payload.item.signedWan)}万` },
                      { lbl: '在途商机', val: `¥${formatWan(payload.item.pipelineWan)}万` },
                      {
                        lbl: '铁三角配齐',
                        val: `${payload.item.hasPreSales ? '售前已配' : '待配售前'} / ${payload.item.hasDelivery ? '交付已配' : '待配交付'}`,
                      },
                    ].map((m) => (
                      <div key={m.lbl} className={`rounded-xl border p-3 ${tokens.innerRowClass}`}>
                        <div className={`text-[10.5px] ${tokens.mutedTextClass}`}>{m.lbl}</div>
                        <div className="mt-1 text-sm font-bold tabular-nums">{m.val}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {payload.type === 'deliveryStage' && (
                <div className="space-y-2">
                  {payload.items.length === 0 ? (
                    <div className={`rounded-xl border border-dashed py-8 text-center text-xs ${tokens.dividerClass} ${tokens.mutedTextClass}`}>
                      当前阶段暂无在途交付项目
                    </div>
                  ) : (
                    payload.items.map((it) => (
                      <div key={it.id} className={`rounded-xl border p-3.5 ${tokens.innerRowClass}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-bold">{it.customerName}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${tonePillClass(it.hasRisk ? 'amber' : 'emerald', darkMode)}`}>
                            验收件 {it.checklistDone}/{it.checklistTotal}
                          </span>
                        </div>
                        <div className={`mt-1.5 flex items-center justify-between text-[11px] ${tokens.mutedTextClass}`}>
                          <span>
                            {it.orderNo} · {it.gradeLevel}级 · 交付负责：{it.techLead || it.owner}
                          </span>
                          <span className="font-semibold tabular-nums">¥{formatWan(it.amountWan)}万</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {payload.type === 'ticket' && (
                <div className={`space-y-3 rounded-xl border p-4 ${tokens.innerRowClass}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold">{payload.item.title}</span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${tonePillClass(payload.item.isOverdue ? 'rose' : 'sky', darkMode)}`}>
                      {payload.item.isOverdue ? 'SLA 超时' : payload.item.status}
                    </span>
                  </div>
                  <div className={`grid grid-cols-2 gap-2.5 border-t pt-3 text-xs ${tokens.dividerClass}`}>
                    <div>
                      <span className={tokens.mutedTextClass}>客户名称</span>
                      <div className="mt-0.5 font-semibold">{payload.item.customerName}</div>
                    </div>
                    <div>
                      <span className={tokens.mutedTextClass}>处理工程师</span>
                      <div className="mt-0.5 font-semibold">{payload.item.assignee || '待指派'}</div>
                    </div>
                    <div>
                      <span className={tokens.mutedTextClass}>工单来源</span>
                      <div className="mt-0.5 font-semibold">{payload.item.source}</div>
                    </div>
                    <div>
                      <span className={tokens.mutedTextClass}>持续耗时</span>
                      <div className="mt-0.5 inline-flex items-center gap-1 font-semibold tabular-nums">
                        <Clock3 className="h-3.5 w-3.5" />
                        {payload.item.ageHours} 小时
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 底部跳转按钮 */}
            <div className={`flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 ${tokens.dividerClass}`}>
              <ScreenButton variant="glass" size="md" darkMode={darkMode} onClick={onClose} className="min-h-[36px]">
                关闭
              </ScreenButton>
              <ScreenButton
                variant="primary"
                size="md"
                darkMode={darkMode}
                onClick={() => onNavigate(SCREEN_LINKS[meta.targetPath] ?? meta.targetPath)}
                className="min-h-[36px]"
              >
                <span>{meta.targetLabel}</span>
                <ExternalLink className="h-3.5 w-3.5 transition-transform duration-150 group-hover/btn:translate-x-0.5 group-hover/btn:-translate-y-0.5" />
              </ScreenButton>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
};
