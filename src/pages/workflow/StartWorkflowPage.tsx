import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Clock, Flame, GitPullRequestArrow, RotateCcw, Sparkles } from 'lucide-react';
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
  SearchPillInput,
} from '@/components/ui/StripeKit';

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
        <EmptyState
          title={failed ? '流程加载失败' : '加载中…'}
          action={failed && (
            <button type="button" className="oa-btn-ghost" onClick={() => setRetry((n) => n + 1)}>
              重试
            </button>
          )}
        />
      </PageShell>
    );
  }

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="no-scrollbar max-w-full overflow-x-auto">
          <FilterPillGroup
            layoutId="start-wf-cat"
            value={activeCat}
            onChange={setActiveCat}
            options={['全部', ...orderedCategories].map((cat) => ({
              value: cat,
              label: cat,
              count: categoryCounts[cat] || 0,
            }))}
          />
        </div>
        <div className="flex items-center gap-2">
          <SearchPillInput
            value={query}
            onChange={setQuery}
            placeholder="搜索流程名称或拼音（如 xsht、fybx）"
            widthClass="w-72 sm:w-80"
          />
        </div>
      </FilterToolbar>

      <div className="space-y-6 p-4 lg:p-6">
        {/* 高频常用置顶区 */}
        {!query.trim() && activeCat === '全部' && frequentTemplates.length > 0 && (
          <section className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <span className="flex h-5 w-5 items-center justify-center rounded-md bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/70">
                  <Flame className="h-3.5 w-3.5" />
                </span>
                高频常用
              </div>
              <span className="text-[11px] tabular-nums text-slate-400">
                {orderedCategories.length} 个业务域 · {officialTemplates.length} 条流程
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {frequentTemplates.map((tpl) => (
                <button
                  key={tpl.id || tpl.code}
                  type="button"
                  onClick={() => openStartWorkflow(tpl)}
                  className="group inline-flex items-center gap-1.5 rounded-full border border-[#DCE3EE] bg-[#F8FAFC] px-3.5 py-1.5 text-xs font-medium text-slate-800 transition hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                >
                  <Sparkles className="h-3 w-3 text-[#2356D8]" />
                  <span>{tpl.name}</span>
                  <ArrowUpRight className="h-3 w-3 text-slate-400 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#2356D8]" />
                </button>
              ))}
            </div>
          </section>
        )}

        {/* 空搜索结果态 */}
        {grouped.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-[#E2E8F0] bg-white py-14 text-center">
            <p className="text-sm font-medium text-slate-700">未找到匹配的流程模板</p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setActiveCat('全部');
              }}
              className="oa-btn-ghost mt-3 h-8 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重置筛选
            </button>
          </div>
        ) : (
          /* 8 大业务域清晰分组目录 */
          grouped.map(([domainTitle, list]) => (
            <section key={domainTitle}>
              <div className="mb-3 flex items-center gap-2">
                <h2 className="text-[13.5px] font-semibold text-slate-900">{domainTitle}</h2>
                <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/70">
                  {list.length}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((tpl) => (
                  <button
                    key={tpl.id || tpl.code}
                    type="button"
                    onClick={() => openStartWorkflow(tpl)}
                    className="group flex flex-col justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white p-4 text-left shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition hover:border-[#9BB8FD] hover:shadow-[0_4px_14px_rgba(35,86,216,0.08)]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] transition-colors group-hover:bg-[#2356D8] group-hover:text-white ${getLeafChipStyle(
                            tpl.code
                          )}`}
                        >
                          <GitPullRequestArrow className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[13px] font-semibold text-slate-900 group-hover:text-[#2356D8]">
                              {tpl.name}
                            </span>
                            {tpl.subCategory && (
                              <span className="shrink-0 rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                                {tpl.subCategory}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 line-clamp-1 text-xs text-slate-500">{tpl.description}</p>
                        </div>
                      </div>
                      <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#2356D8]" />
                    </div>
                    <div className="flex items-center justify-between border-t border-[#F1F5F9] pt-2.5 text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="h-3 w-3 text-slate-400" />
                        平均 {tpl.avgDays || '1.0天'}
                      </span>
                      <span className="font-medium text-slate-400 transition group-hover:text-[#2356D8]">
                        发起
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </PageShell>
  );
};
