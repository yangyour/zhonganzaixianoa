import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Clock, Flame, GitPullRequestArrow, Sparkles } from 'lucide-react';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import { getLeafChipStyle } from '@/config/navIcons';
import {
  FilterPillGroup,
  FilterToolbar,
  PageShell,
  SearchPillInput,
} from '@/components/ui/StripeKit';

export const StartWorkflowPage: React.FC = () => {
  const { openStartWorkflow, isFeatureEnabled } = useOAStore();
  const [query, setQuery] = useState('');
  const [activeCat, setActiveCat] = useState('全部');

  const visibleTemplates = useMemo(
    () =>
      WORKFLOW_TEMPLATES.filter(
        (t) => !t.hidden && (!t.featureKey || isFeatureEnabled(t.featureKey))
      ),
    [isFeatureEnabled]
  );

  const categories = useMemo(
    () => ['全部', ...Array.from(new Set(visibleTemplates.map((t) => t.category)))],
    [visibleTemplates]
  );

  const filtered = useMemo(() => {
    return visibleTemplates.filter((t) => {
      if (activeCat !== '全部' && t.category !== activeCat) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        return (
          t.name.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [visibleTemplates, query, activeCat]);

  const grouped = useMemo(() => {
    const map: Record<string, typeof WORKFLOW_TEMPLATES> = {};
    for (const tpl of filtered) {
      const key = tpl.subCategory ? `${tpl.category} · ${tpl.subCategory}` : tpl.category;
      if (!map[key]) map[key] = [];
      map[key].push(tpl);
    }
    return Object.entries(map);
  }, [filtered]);

  const frequentTemplates = useMemo(
    () => visibleTemplates.filter((t) => t.frequent),
    [visibleTemplates]
  );

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <FilterPillGroup
          layoutId="start-wf-cat"
          value={activeCat}
          onChange={setActiveCat}
          options={categories.map((cat) => ({ value: cat, label: cat }))}
        />
        <SearchPillInput
          value={query}
          onChange={setQuery}
          placeholder="搜索流程模板..."
          widthClass="w-56"
        />
      </FilterToolbar>

      <div className="space-y-6 p-6">
        {/* 常用直达 */}
        {!query && activeCat === '全部' && (
          <section className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-card">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-700">
              <span className="flex h-5 w-5 items-center justify-center rounded-md bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/70">
                <Flame className="h-3.5 w-3.5" />
              </span>
              高频常用流程
            </div>
            <div className="flex flex-wrap gap-2">
              {frequentTemplates.map((tpl) => (
                <button
                  key={tpl.id}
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

        {/* 分类目录 */}
        {grouped.map(([groupTitle, list]) => (
          <section key={groupTitle}>
            <div className="mb-3 flex items-center gap-2">
              <h2 className="text-[13.5px] font-semibold text-slate-900">{groupTitle}</h2>
              <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/70">
                {list.length}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => openStartWorkflow(tpl)}
                  className="group flex flex-col justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white p-4 text-left shadow-card transition hover:border-[#9BB8FD] hover:shadow-card-hover"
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
                        <div className="truncate text-[13px] font-semibold text-slate-900 group-hover:text-[#2356D8]">
                          {tpl.name}
                        </div>
                        <p className="mt-1 line-clamp-1 text-xs text-slate-500">{tpl.description}</p>
                      </div>
                    </div>
                    <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#2356D8]" />
                  </div>
                  <div className="flex items-center justify-between border-t border-[#F1F5F9] pt-2.5 text-[11px] text-slate-400">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="h-3 w-3 text-slate-400" />
                      预计耗时 {tpl.avgDays}
                    </span>
                    <span className="font-medium text-slate-400 transition group-hover:text-[#2356D8]">
                      立即发起
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </PageShell>
  );
};
