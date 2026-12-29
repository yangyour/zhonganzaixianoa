import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, Flame, GitPullRequestArrow, RotateCcw } from 'lucide-react';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import { BRAND_CONFIG } from '@/config/brand';
import { getLeafChipStyle } from '@/config/navIcons';
import { API_MODE } from '@/services/http';
import { sanitizeOfficialTemplates, workflowApi } from '@/services/api/workflow.api';
import type { WorkflowTemplate } from '@/types/oa';
import {
  EmptyState,
  FilterPillGroup,
  FilterToolbar,
  PageShell,
  PageSkeleton,
  SearchPillInput,
} from '@/components/ui/StripeKit';
import { DuoMiniClockIcon } from '@/components/common/ArtisanIcons';

const WF_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const DOMAIN_ORDER = [
  '协同办公',
  '客户档案',
  '销售管理',
  '商务管理',
  '经营管理',
  '交付服务',
  '目标分析',
  '人事人才',
];

const DOMAIN_PINYIN: Record<string, string> = {
  协同办公: 'xietongbangong xtbg synergy',
  客户档案: 'kehudangan khda crm basics',
  销售管理: 'xiaoshouguanli xsgl sales',
  商务管理: 'shangwuguanli swgl commerce finance',
  经营管理: 'jingyingguanli jygl operation',
  交付服务: 'jiaofufuwu jffw delivery service',
  目标分析: 'mubiaofenxi mbfx kpi target',
  人事人才: 'renshirencai rsrc hr',
};

const TEMPLATE_PINYIN: Record<string, string> = {
  wf_info_release: 'xinxifabu xxfb gonggao zhidu 公告 制度 知识库',
  wf_expense: 'feiyongbaoxiao fybx bx chailv 差旅 报销',
  wf_followup: 'yewugenjin ywgj gj 跟进',
  wf_work_report: 'gongzuobaogao gzbg ribao 日报',
  wf_training: 'yewupeixunliucheng ywpx px 培训',
  wf_task: 'gongdanrenwuliucheng gdrw rw 工单 任务',
  wf_weekly: 'zhoubaoliucheng zblc zb 周报',
  wf_asset: 'jiaofuzichandengji jfzcdj zc sn 资产 设备',
  wf_client_apply: 'kehuguishuyudiaoboshenqing khgs khsq db 客户 认领 调拨',
  wf_price_approval: 'xiangmujiageshenpi jgsp bj tejia maoli 报价 特价 毛利',
  wf_sales_contract: 'xiaoshouhetong xsht ht qianyue 签约 合同',
  wf_purchase_contract: 'caigouhetong cght cg 采购 订单',
  wf_sales_loan: 'xiaoshoujieceshenqing xsjc jc poc 借测',
  wf_purchase_loan: 'caigoujieceliucheng cgjc jc 样机 借调',
  wf_stock_in: 'rukudanyewuliucheng rkd rk 入库',
  wf_stock_out: 'chukuyewuliu ck fahuo 出库 发货',
  wf_sales_return: 'xiaoshoutuihuan xsth th 退货 退还',
  wf_sales_purchase_return: 'xiaoshoucaigoutuihuan xscgth th 退换',
  wf_receipt_flow: 'shoufukuanliushuidengji sfkls ls huikuan 流水 银行',
  wf_receipt_check: 'shoukuanhexiaoshenpi skhx hx 回款 核销',
  wf_pay_check: 'fukuanhexiaoliucheng fkhx hx 应付 核销',
  wf_pay_apply: 'duigongfukuanshenqing dgfksq fksq fk 付款 支付',
  wf_cheque: 'zhipiaoliuchengguanli zplc zp 支票',
  wf_renew: 'weibaoxufeilixiang wbxf xf xufei 续费 维保',
  wf_renew_change: 'xufeibiangengshenqing xfbg bg 续费变更',
  wf_project_merge: 'xiangmuhebingshenqing xmhb hb 合并',
  wf_client_op: 'cunliangkehujingyinglixiang clkhjy khjy 客户经营',
  wf_delivery: 'pmpxiangmujiaofuliucheng xmjflc jf pmp 交付 实施',
  wf_test: 'pocxiangmuceshiliucheng xmcs poc cs 测试',
  wf_400: '400shouhougongdanchuli shgd 400 guzhang 报修 售后',
  wf_inspection: 'kehujiankangxunjianliucheng khxj xj 巡检',
  wf_review: 'kehupingjia khpj pj 满意度 评价',
  wf_kpi: 'kpijixiaokaohequeren jxkh kpi 绩效 考核',
  wf_hr_onboard: 'yuangongruzhiyuzhuanzhengshenpi rzzz rz zz hr 入职 转正',
  wf_hr_promote: 'jinshengyuniandutiaoxinshenqing jstx js tx hr 晋升 调薪',
};

function buildSearchIndex(tpl: WorkflowTemplate): string {
  return [
    tpl.name,
    tpl.category,
    tpl.subCategory || '',
    tpl.description,
    tpl.code,
    DOMAIN_PINYIN[tpl.category] || '',
    TEMPLATE_PINYIN[tpl.code] || '',
  ]
    .join(' ')
    .toLowerCase();
}

export const StartWorkflowPage: React.FC = () => {
  const { user, openStartWorkflow, isFeatureEnabled } = useOAStore();
  const [query, setQuery] = useState('');
  const [activeCat, setActiveCat] = useState('全部');
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [remoteTemplates, setRemoteTemplates] = useState<WorkflowTemplate[] | null>(null);

  useEffect(() => {
    const title = `发起流程 · ${BRAND_CONFIG.shortName}`;
    document.title = title;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) document.title = title;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    setFailed(false);
    setRemoteTemplates(null);
    let active = true;
    // 套餐在登录后异步返回。目录按账号读取一次，开关变化只重新筛选已经读取的模板。
    workflowApi
      .listTemplates()
      .then((list) => {
        if (active) setRemoteTemplates(list);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [user?.id, retry]);

  const officialTemplates = useMemo(() => {
    const source = API_MODE === 'remote' ? remoteTemplates ?? [] : WORKFLOW_TEMPLATES;
    return sanitizeOfficialTemplates(source, isFeatureEnabled);
  }, [remoteTemplates, isFeatureEnabled]);

  const orderedCategories = useMemo(() => {
    const present = new Set(officialTemplates.map((t) => t.category));
    const ordered = DOMAIN_ORDER.filter((cat) => present.has(cat));
    for (const cat of present) {
      if (!ordered.includes(cat)) ordered.push(cat);
    }
    return ordered;
  }, [officialTemplates]);

  useEffect(() => {
    if (activeCat !== '全部' && !orderedCategories.includes(activeCat)) setActiveCat('全部');
  }, [activeCat, orderedCategories]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { 全部: officialTemplates.length };
    for (const tpl of officialTemplates) {
      counts[tpl.category] = (counts[tpl.category] || 0) + 1;
    }
    return counts;
  }, [officialTemplates]);

  const indexedTemplates = useMemo(
    () =>
      officialTemplates.map((tpl) => ({
        tpl,
        searchText: buildSearchIndex(tpl),
      })),
    [officialTemplates]
  );

  const filtered = useMemo(() => {
    const tokens = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return indexedTemplates
      .filter(({ tpl, searchText }) => {
        if (activeCat !== '全部' && tpl.category !== activeCat) return false;
        if (tokens.length > 0) {
          return tokens.every((tk) => searchText.includes(tk));
        }
        return true;
      })
      .map(({ tpl }) => tpl);
  }, [indexedTemplates, query, activeCat]);

  const grouped = useMemo(() => {
    const bucket = new Map<string, WorkflowTemplate[]>();
    for (const cat of orderedCategories) {
      const list = filtered.filter((t) => t.category === cat);
      if (list.length > 0) {
        bucket.set(cat, list);
      }
    }
    return Array.from(bucket.entries());
  }, [filtered, orderedCategories]);

  const frequentTemplates = useMemo(
    () => officialTemplates.filter((t) => t.frequent),
    [officialTemplates]
  );

  if (API_MODE === 'remote' && !remoteTemplates) {
    return (
      <PageShell>
        {failed ? (
          <EmptyState
            icon={<GitPullRequestArrow className="h-5 w-5" />}
            title="流程加载失败"
            action={
              <button type="button" className="oa-btn-ghost" onClick={() => setRetry((n) => n + 1)}>
                重试
              </button>
            }
          />
        ) : (
          <PageSkeleton variant="cards" />
        )}
      </PageShell>
    );
  }

  return (
    <PageShell>
      {/* 黄金双行工具条：手机端顶行直达搜索 + 二行带柔边淡出横滑锚点；平板分类全显零裁切；桌面单行 */}
      <FilterToolbar className="space-y-2 xl:space-y-0">
        {/* 手机端双行黄金法则 */}
        <div className="flex flex-col gap-2 md:hidden">
          <div className="flex items-center gap-2">
            <SearchPillInput
              value={query}
              onChange={setQuery}
              placeholder="搜索流程名称或拼音"
              widthClass="w-full h-9"
              className="min-w-0 flex-1"
            />
            <span role="status" className="inline-flex h-9 shrink-0 items-center rounded-[9px] border border-[#DCE4F0] bg-[#F8FAFC] px-2.5 text-xs font-semibold tabular-nums text-slate-600">
              {filtered.length} 项
            </span>
          </div>
          <div className="relative -mx-1" onClick={(event) => {
            if (event.target instanceof Element) {
              event.target.closest('button')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
          }}>
            <div className="no-scrollbar overflow-x-auto px-1 pr-7">
              <FilterPillGroup
                layoutId="start-wf-cat-mobile"
                value={activeCat}
                onChange={setActiveCat}
                className="!flex-nowrap w-max py-0.5"
                options={['全部', ...orderedCategories].map((cat) => ({
                  value: cat,
                  label: cat,
                  count: categoryCounts[cat] || 0,
                }))}
              />
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-white via-white/80 to-transparent"
            />
          </div>
        </div>

        {/* 平板与桌面端：分类胶囊与搜索框同层自然换排，768/1024 搜索框紧贴末行右侧绝不孤立第三行，1440 单行 */}
        <div className="hidden flex-wrap items-center gap-1.5 md:flex">
          <FilterPillGroup
            layoutId="start-wf-cat"
            value={activeCat}
            onChange={setActiveCat}
            className="!contents"
            options={['全部', ...orderedCategories].map((cat) => ({
              value: cat,
              label: cat,
              count: categoryCounts[cat] || 0,
            }))}
          />
          <div className="ml-auto flex shrink-0 items-center gap-3 pl-2">
            {query.trim() && <span role="status" className="text-xs tabular-nums text-slate-500">{filtered.length} 项</span>}
            <SearchPillInput
              value={query}
              onChange={setQuery}
              placeholder="搜索流程名称或拼音"
              widthClass="w-56 lg:w-64 xl:w-72"
            />
          </div>
        </div>
      </FilterToolbar>

      <div className="space-y-5 p-3 sm:p-4 lg:space-y-6 lg:p-6">
        {/* 高频常用置顶区（手机端单行横滑带柔边淡出，大屏自动换排） */}
        <AnimatePresence initial={false}>
          {!query.trim() && activeCat === '全部' && frequentTemplates.length > 0 && (
            <motion.section
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22, ease: WF_EASE }}
              className="overflow-hidden"
            >
              <div className="rounded-xl border border-[#DCE4F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_14px_-6px_rgba(15,23,42,0.05),inset_0_1px_0_#FFFFFF] sm:p-4">
                <div className="mb-2.5 flex items-center justify-between gap-2 sm:mb-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                    <span className="flex h-[22px] w-[22px] items-center justify-center rounded-[7px] border border-[#FBC882] bg-gradient-to-br from-[#FFFDF5] to-[#FEF3C7] text-[#B45309] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(217,119,6,0.12)]">
                      <Flame className="h-3.5 w-3.5" />
                    </span>
                    常用流程
                  </div>
                  <span className="text-[11px] tabular-nums text-slate-400">
                    {officialTemplates.length} 个流程
                  </span>
                </div>
                <div className="relative -mx-1 sm:mx-0">
                  <div className="flex flex-wrap gap-2 px-1 py-0.5 sm:px-0">
                    {frequentTemplates.map((tpl) => (
                      <button
                        key={tpl.id || tpl.code}
                        type="button"
                        onClick={() => openStartWorkflow(tpl)}
                        className="oa-btn-ghost group min-h-10 min-w-0 max-w-full sm:min-h-9 px-3 text-xs !font-medium text-slate-700 hover:!border-[#93B4FD] hover:!text-[#1D4ED8] sm:h-8 sm:min-h-0"
                      >
                        <Flame className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                        <span className="truncate">{tpl.name}</span>
                        <ArrowUpRight className="h-3 w-3 text-slate-400 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#1D4ED8]" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </motion.section>
          )}
        </AnimatePresence>

        {/* 空搜索结果态 / 8 大业务域清晰分组目录 */}
        <AnimatePresence mode="wait">
          {grouped.length === 0 ? (
            <motion.div
              key="wf-empty"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: WF_EASE }}
              className="rounded-xl border border-[#DCE4F0] bg-white shadow-xs"
            >
              <EmptyState
                icon={<GitPullRequestArrow className="h-5 w-5" />}
                title={officialTemplates.length ? '未找到匹配的流程模板' : '暂无可发起的流程'}
                action={officialTemplates.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setActiveCat('全部');
                    }}
                    className="oa-btn-ghost min-h-[36px] text-xs sm:h-8 sm:min-h-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    重置筛选
                  </button>
                )}
              />
            </motion.div>
          ) : (
            <motion.div
              key={`wf-grid-${activeCat}-${query.trim() ? 'search' : 'browse'}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: WF_EASE }}
              className="space-y-5 lg:space-y-6"
            >
              {grouped.map(([domainTitle, list], grpIdx) => (
                <section key={domainTitle}>
                  <div className="mb-2.5 flex items-center gap-2 sm:mb-3">
                    <h2 className="text-[13.5px] font-semibold text-slate-900">{domainTitle}</h2>
                    <span className="oa-gb oa-gb-sky !h-[20px] !px-2 !text-[10.5px] tabular-nums">
                      {list.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-3">
                    {list.map((tpl, cardIdx) => (
                      <motion.button
                        key={tpl.id || tpl.code}
                        type="button"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.22,
                          delay: query.trim() ? 0 : Math.min(grpIdx * 0.025 + cardIdx * 0.015, 0.12),
                          ease: WF_EASE,
                        }}
                        whileTap={{ scale: 0.985 }}
                        onClick={() => openStartWorkflow(tpl)}
                        className="group relative flex min-w-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2356D8] flex-col justify-between gap-2 rounded-[12px] border border-[#DCE4F0] bg-gradient-to-b from-white to-[#FCFDFE] p-2.5 text-left shadow-[0_1px_3px_rgba(15,23,42,0.04),inset_0_1px_0_#FFFFFF] transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-[2px] hover:border-[#93B4FD] hover:shadow-[0_10px_24px_-8px_rgba(37,99,235,0.18)] sm:gap-3 sm:p-4"
                      >
                        {/* 手机端：顶部微图标芯片 + 右上角高频/子分类角标 + 清晰模板名 */}
                        <div className="flex flex-col gap-1.5 sm:hidden">
                          <div className="flex items-center justify-between gap-1.5">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] transition-all group-hover:bg-gradient-to-br group-hover:from-[#0EA5E9] group-hover:via-[#2563EB] group-hover:to-[#4F46E5] group-hover:text-white ${getLeafChipStyle(
                                tpl.code
                              )}`}
                            >
                              <GitPullRequestArrow className="h-3.5 w-3.5" />
                            </span>
                            {tpl.frequent ? (
                              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[#FBC882] bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">
                                <Flame className="h-2.5 w-2.5" />
                                高频
                              </span>
                            ) : tpl.subCategory ? (
                              <span className="min-w-0 truncate rounded-[5px] border border-[#DCE3EE] bg-[#F4F7FB] px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                                {tpl.subCategory}
                              </span>
                            ) : null}
                          </div>
                          <div className="[overflow-wrap:anywhere] text-[13px] font-semibold leading-snug text-slate-900 group-hover:text-[#1D4ED8]">
                            {tpl.name}
                          </div>
                        </div>

                        {/* 平板与桌面端：横向图标 + 模板名 + 一行说明 */}
                        <div className="hidden items-start justify-between gap-3 sm:flex">
                          <div className="flex min-w-0 items-start gap-3">
                            <span
                              className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8.5px] shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] transition-all duration-200 group-hover:scale-105 group-hover:bg-gradient-to-br group-hover:from-[#0EA5E9] group-hover:via-[#2563EB] group-hover:to-[#4F46E5] group-hover:text-white group-hover:shadow-[0_4px_10px_rgba(37,99,235,0.34)] ${getLeafChipStyle(
                                tpl.code
                              )}`}
                            >
                              <GitPullRequestArrow className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="[overflow-wrap:anywhere] text-[13px] font-semibold text-slate-900 group-hover:text-[#1D4ED8]">
                                  {tpl.name}
                                </span>
                                {tpl.frequent && (
                                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-[5px] border border-[#FBC882] bg-[#FFFBEB] px-1.5 py-[1.5px] text-[10px] font-semibold text-[#B45309]">
                                    <Flame className="h-2.5 w-2.5" />
                                    高频
                                  </span>
                                )}
                                {tpl.subCategory && (
                                  <span className="min-w-0 max-w-full truncate rounded-[5px] border border-[#DCE3EE] bg-[#F4F7FB] px-1.5 py-[1.5px] text-[10px] font-medium text-slate-500">
                                    {tpl.subCategory}
                                  </span>
                                )}
                              </div>
                              {tpl.description && tpl.description !== tpl.name && (
                                <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500 [overflow-wrap:anywhere]" title={tpl.description}>{tpl.description}</p>
                              )}
                            </div>
                          </div>
                          <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#1D4ED8]" />
                        </div>

                        <div className="flex flex-wrap items-center gap-1 justify-between border-t border-[#EDF2F7] pt-2 text-[10.5px] text-slate-400 sm:pt-2.5 sm:text-[11px]">
                          {tpl.avgDays && <span className="inline-flex items-center gap-1 tabular-nums">
                            <DuoMiniClockIcon className="h-3 w-3" />
                            <span className="sm:hidden">{tpl.avgDays}</span>
                            <span className="hidden sm:inline">平均 {tpl.avgDays}</span>
                          </span>}
                          <span className="ml-auto rounded-[5.5px] px-1.5 py-0.5 font-semibold text-[#2356D8] transition group-hover:bg-[#EEF3FF] group-hover:text-[#1D4ED8]">
                            <span className="sm:hidden">发起</span>
                            <span className="hidden sm:inline">立即发起</span>
                          </span>
                        </div>
                      </motion.button>
                    ))}
                  </div>
                </section>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </PageShell>
  );
};
