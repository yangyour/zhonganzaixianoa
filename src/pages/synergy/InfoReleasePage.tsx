import React, { useMemo, useState } from 'react';
import { BookOpen, Plus } from 'lucide-react';
import { getLeafChipStyle, getNavIcon } from '@/config/navIcons';
import { useOAStore } from '@/store/OAStoreContext';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import {
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  PageShell,
  SearchPillInput,
} from '@/components/ui/StripeKit';
import {
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  type SortState,
} from '@/components/ui/TableKit';
import type { InfoArticle } from '@/types/oa';

const CATEGORIES: ('全部' | InfoArticle['category'])[] = [
  '全部',
  '公司公告',
  '公司制度',
  '业务流程',
  '知识库',
  '公司案例集',
  '公司文化与员工文采',
  '行业信息资讯',
  '行政服务',
];

const CATEGORY_ICONS: Record<'全部' | InfoArticle['category'], string> = {
  全部: 'Layers',
  公司公告: 'Megaphone',
  公司制度: 'BookMarked',
  业务流程: 'GitBranch',
  知识库: 'BookOpen',
  公司案例集: 'Briefcase',
  公司文化与员工文采: 'Sparkles',
  行业信息资讯: 'Newspaper',
  行政服务: 'Building2',
};

export const InfoReleasePage: React.FC = () => {
  const { articles, addArticle, markArticleRead, user } = useOAStore();
  const [selectedCat, setSelectedCat] = useState<'全部' | InfoArticle['category']>('全部');
  const [keyword, setKeyword] = useState('');
  const [reading, setReading] = useState<InfoArticle | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [sortState, setSortState] = useState<SortState | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [newCat, setNewCat] = useState<InfoArticle['category']>('公司公告');
  const [newAudience, setNewAudience] = useState('全体员工');
  const [newSummary, setNewSummary] = useState('');
  const [newContent, setNewContent] = useState('');

  const filtered = useMemo(() => {
    const base = articles.filter((a) => {
      if (selectedCat !== '全部' && a.category !== selectedCat) return false;
      if (keyword.trim() && !a.title.toLowerCase().includes(keyword.trim().toLowerCase())) return false;
      return true;
    });
    if (!sortState) return base;
    const { key, dir } = sortState;
    return [...base].sort((a, b) => {
      if (key === 'views') return dir === 'asc' ? a.views - b.views : b.views - a.views;
      return dir === 'asc'
        ? String(a[key as keyof InfoArticle] ?? '').localeCompare(String(b[key as keyof InfoArticle] ?? ''), 'zh-CN')
        : String(b[key as keyof InfoArticle] ?? '').localeCompare(String(a[key as keyof InfoArticle] ?? ''), 'zh-CN');
    });
  }, [articles, selectedCat, keyword, sortState]);

  return (
    <PageShell className="flex min-h-full">
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-56 shrink-0 border-r border-[#E2E8F0] bg-[#F3F6FA] p-3 md:block">
          <div className="mb-2 px-2.5 text-[11px] font-semibold tracking-wide text-slate-400">资讯栏目</div>
          <div className="space-y-1">
            {CATEGORIES.map((cat) => {
              const count =
                cat === '全部' ? articles.length : articles.filter((a) => a.category === cat).length;
              const active = selectedCat === cat;
              const CatIcon = getNavIcon(CATEGORY_ICONS[cat]);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCat(cat)}
                  className={`group relative flex w-full items-center justify-between gap-2 rounded-[8px] py-2 pl-2.5 pr-2 text-xs transition ${
                    active
                      ? 'bg-white font-semibold text-[#1D46B8] shadow-[0_1px_3px_rgba(15,23,42,0.06)] ring-1 ring-[#C7D8FE]'
                      : 'font-medium text-slate-600 hover:bg-white/80 hover:text-slate-900'
                  }`}
                >
                  {active && (
                    <span className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-[#2356D8]" />
                  )}
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] ${
                        active ? 'bg-[#2356D8] text-white' : getLeafChipStyle(cat)
                      }`}
                    >
                      <CatIcon className="h-3 w-3" />
                    </span>
                    <span className="truncate">{cat}</span>
                  </span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums ${
                      active ? 'bg-[#EEF3FF] text-[#1D46B8]' : 'bg-[#E5EBF3] text-slate-500'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="text-xs font-medium text-slate-500 tabular-nums">
              <span className="font-semibold text-slate-900">{selectedCat}</span> · 共 {filtered.length} 篇
            </div>
            <div className="flex items-center gap-2">
              <SearchPillInput
                value={keyword}
                onChange={setKeyword}
                placeholder="搜索资讯标题..."
                widthClass="w-56"
              />
              <button type="button" onClick={() => setCreateOpen(true)} className="oa-btn-brand h-8 px-3.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                发布资讯
              </button>
            </div>
          </FilterToolbar>

          <DataTableCard>
            <div className="overflow-x-auto">
              <table className="oa-table text-[13px]">
                <thead>
                  <tr>
                    <SortableTh
                      label="日期"
                      sortKey="date"
                      sortState={sortState}
                      onSort={(k) => setSortState((p) => cycleSort(p, k))}
                      className="pl-5 pr-3"
                    />
                    <th className="px-3 py-2.5">标题与摘要</th>
                    <SortableTh
                      label="栏目"
                      sortKey="category"
                      sortState={sortState}
                      onSort={(k) => setSortState((p) => cycleSort(p, k))}
                      className="px-3"
                    />
                    <th className="whitespace-nowrap px-3 py-2.5">发布人</th>
                    <SortableTh
                      label="阅读 / 版本"
                      sortKey="views"
                      sortState={sortState}
                      onSort={(k) => setSortState((p) => cycleSort(p, k))}
                      align="right"
                      className="pl-3 pr-5"
                    />
                  </tr>
                </thead>
                <tbody>
                  {filtered.length === 0 ? (
                    <TableEmptyState
                      colSpan={5}
                      title="暂无匹配资讯"
                      onReset={
                        keyword || selectedCat !== '全部'
                          ? () => {
                              setKeyword('');
                              setSelectedCat('全部');
                            }
                          : undefined
                      }
                    />
                  ) : (
                    filtered.map((art) => (
                      <tr
                        key={art.id}
                        onClick={() => {
                          markArticleRead(art.id);
                          setReading(art);
                        }}
                        className={`oa-row group cursor-pointer ${
                          art.unread ? 'bg-[#F8FAFF]/60 shadow-[inset_3px_0_0_#2356D8]' : ''
                        }`}
                      >
                        <td className="whitespace-nowrap pl-5 pr-3 py-3 text-xs tabular-nums text-slate-400">
                          {art.date}
                        </td>
                        <td className="max-w-[380px] px-3 py-3">
                          <div className="flex items-center gap-2 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                            {art.unread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2356D8]" />}
                            <span className="truncate">{art.title}</span>
                          </div>
                          {art.summary && (
                            <div className="mt-0.5 truncate text-[11px] text-slate-400">{art.summary}</div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span className="rounded-full bg-[#F1F5F9] px-2.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200/80">
                            {art.category}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <AvatarChip name={art.author} showName />
                        </td>
                        <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right text-xs tabular-nums">
                          <span className="font-medium text-slate-600">{art.views} 阅读</span>
                          <span className="ml-2 rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10.5px] text-slate-400">
                            {art.version}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TableFooter
              total={articles.length}
              filteredTotal={filtered.length}
              summaryMetrics={[
                {
                  label: '未读资讯',
                  value: `${filtered.filter((a) => a.unread).length} 篇`,
                  tone: 'brand',
                },
              ]}
            />
          </DataTableCard>
        </div>
      </div>

      <Drawer
        open={Boolean(reading)}
        onClose={() => setReading(null)}
        title={reading?.title || ''}
        subtitle={reading ? `${reading.category} · ${reading.author} · ${reading.date}` : ''}
        badge={
          reading ? (
            <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
              {reading.category}
            </span>
          ) : undefined
        }
        tone="brand"
        widthClass="max-w-2xl"
      >
        {reading && (
          <div className="space-y-4">
            {reading.summary && (
              <div className="rounded-xl border border-[#C7D8FE] bg-[#EEF3FF]/60 px-4 py-3 text-xs leading-relaxed text-slate-700">
                {reading.summary}
              </div>
            )}
            <DrawerSection title="资讯正文" icon={<BookOpen className="h-3.5 w-3.5" />} tone="brand">
              <div className="whitespace-pre-line text-sm leading-7 text-slate-800">{reading.content}</div>
            </DrawerSection>
          </div>
        )}
      </Drawer>

      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="发布资讯"
        subtitle="发布企业公告、业务制度与知识库案例，自动推送至企业门户"
        tone="brand"
        widthClass="max-w-lg"
        footer={
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                if (!newTitle.trim() || !newContent.trim()) return;
                addArticle({
                  category: newCat,
                  title: newTitle.trim(),
                  author: user?.name || '向望俊',
                  targetAudience: newAudience,
                  version: 'V1.0',
                  date: '2026-12-22',
                  unread: true,
                  summary: newSummary.trim() || newContent.slice(0, 60),
                  content: newContent.trim(),
                });
                setNewTitle('');
                setNewSummary('');
                setNewContent('');
                setCreateOpen(false);
              }}
              className="oa-btn-brand text-xs"
            >
              立即发布
            </button>
          </div>
        }
      >
        <DrawerSection title="资讯内容编辑" icon={<Plus className="h-3.5 w-3.5" />} tone="brand">
          <div className="space-y-4 text-xs">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">标题 *</label>
              <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} className="oa-input" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">栏目</label>
                <select
                  value={newCat}
                  onChange={(e) => setNewCat(e.target.value as InfoArticle['category'])}
                  className="oa-input"
                >
                  {CATEGORIES.filter((c) => c !== '全部').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">可见范围</label>
                <input value={newAudience} onChange={(e) => setNewAudience(e.target.value)} className="oa-input" />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">摘要</label>
              <input value={newSummary} onChange={(e) => setNewSummary(e.target.value)} className="oa-input" />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">正文 *</label>
              <textarea rows={6} value={newContent} onChange={(e) => setNewContent(e.target.value)} className="oa-input" />
            </div>
          </div>
        </DrawerSection>
      </Drawer>
    </PageShell>
  );
};
