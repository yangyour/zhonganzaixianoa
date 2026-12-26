import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Tree, type TreeDataNode } from 'antd';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  FolderOpen,
  Loader2,
  Megaphone,
  Pin,
  Plus,
  Users,
} from 'lucide-react';
import { getLeafChipStyle, getNavIcon } from '@/config/navIcons';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import {
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  PageShell,
  ProgressBar,
  SearchPillInput,
  SegmentedTabs,
} from '@/components/ui/StripeKit';
import {
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  type SortState,
} from '@/components/ui/TableKit';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { formatSafePercent, safeRate, synergyApi } from '@/services/api/synergy.api';
import { getTodayStr } from '@/utils/date';
import type { InfoArticle } from '@/types/oa';

type CatalogKey =
  | '全部'
  | 'group:notice'
  | 'group:knowledge'
  | 'group:culture'
  | InfoArticle['category'];

const ALL_CATEGORIES: InfoArticle['category'][] = [
  '公司公告',
  '公司制度',
  '行政服务',
  '知识库',
  '公司案例集',
  '业务流程',
  '公司文化与员工文采',
  '行业信息资讯',
];

const GROUP_CHILDREN: Record<'group:notice' | 'group:knowledge' | 'group:culture', InfoArticle['category'][]> = {
  'group:notice': ['公司公告', '公司制度', '行政服务'],
  'group:knowledge': ['知识库', '公司案例集', '业务流程'],
  'group:culture': ['公司文化与员工文采', '行业信息资讯'],
};

const GROUP_LABELS: Record<'group:notice' | 'group:knowledge' | 'group:culture', string> = {
  'group:notice': '公告与制度',
  'group:knowledge': '知识与案例',
  'group:culture': '文化与行业',
};

const CATEGORY_ICONS: Record<string, string> = {
  全部: 'Layers',
  'group:notice': 'Megaphone',
  'group:knowledge': 'BookOpen',
  'group:culture': 'Sparkles',
  公司公告: 'Megaphone',
  公司制度: 'BookMarked',
  业务流程: 'GitBranch',
  知识库: 'BookOpen',
  公司案例集: 'Briefcase',
  公司文化与员工文采: 'Sparkles',
  行业信息资讯: 'Newspaper',
  行政服务: 'Building2',
};

const QUICK_ANNOUNCEMENT_TEMPLATES: {
  label: string;
  category: InfoArticle['category'];
  audience: string;
  title: string;
  summary: string;
  content: string;
  pinned?: boolean;
}[] = [
  {
    label: '全员通知',
    category: '公司公告',
    audience: '全体员工',
    title: '关于本周五全员季度经营复盘会的通知',
    summary: '周五 14:30 于总部三楼多功能厅召开，请各部门负责人提前提交复盘材料。',
    content:
      '各位同事：\n\n公司定于本周五 14:30—16:30 召开季度经营复盘与下阶段重点客户协同会。\n1. 请销售、售前、商务与交付负责人于周四 18:00 前更新项目进度与回款计划；\n2. 驻外同事通过企微会议室同步接入。\n\n请阅读后确认回执。',
    pinned: true,
  },
  {
    label: '制度更新',
    category: '公司制度',
    audience: '销售/商务/财务',
    title: '《费用报销与差旅票据合规审核补充规定》',
    summary: '明确项目差旅电子发票归档周期与 5000 元以上招待费事前审批要求。',
    content:
      '一、差旅报销须在返程后 7 个工作日内提交电子发票与行程单；\n二、单笔超 5000 元的客户招待费须由部门主管前置审批；\n三、本规定自发布之日起执行。',
  },
  {
    label: '标杆案例',
    category: '公司案例集',
    audience: '全体员工',
    title: '【案例复盘】大型制造集团零信任与终端防泄密一体化落地',
    summary: '实现研发与生产双网隔离及文档加密全覆盖，项目交付周期缩短 30%。',
    content:
      '客户痛点：多厂区远程接入缺乏细粒度鉴权，核心图纸外发难追溯。\n落地效果：上线后终端密级管控覆盖率达 100%，获客户年度优秀供应商表彰。',
  },
];

const ACTIVE_EMPLOYEES = ORG_EMPLOYEES.filter((emp) => emp.status === '在职');

function getAudienceMembers(audience: string) {
  if (!audience || audience.includes('全员') || audience.includes('全体')) {
    return ACTIVE_EMPLOYEES;
  }
  const matched = ACTIVE_EMPLOYEES.filter((emp) => {
    const text = `${emp.dept}${emp.role}${emp.title}`;
    return (
      (audience.includes('销售') && text.includes('销售')) ||
      (audience.includes('售前') && text.includes('售前')) ||
      (audience.includes('商务') && text.includes('商务')) ||
      (audience.includes('财务') && text.includes('财务')) ||
      (audience.includes('交付') && text.includes('交付')) ||
      (audience.includes('管理') && (text.includes('总监') || text.includes('经理') || text.includes('管理')))
    );
  });
  return matched.length > 0 ? matched : ACTIVE_EMPLOYEES;
}

function hashSeed(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) % 997;
  }
  return Math.abs(h);
}

export const InfoReleasePage: React.FC = () => {
  const { articles, addArticle, markArticleRead, user, pushToast } = useOAStore();
  const isRemote = API_MODE === 'remote';
  const [remoteArticles, setRemoteArticles] = useState<InfoArticle[]>([]);
  const [loadingRemote, setLoadingRemote] = useState<boolean>(isRemote);
  const [remoteLoadError, setRemoteLoadError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<CatalogKey>('全部');
  const [readFilter, setReadFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [keyword, setKeyword] = useState('');
  const [readingId, setReadingId] = useState<string | null>(null);
  const [showReceiptDetail, setShowReceiptDetail] = useState(false);
  const [receiptTab, setReceiptTab] = useState<'read' | 'unread'>('read');
  const [createOpen, setCreateOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [localReadByMe, setLocalReadByMe] = useState<Record<string, boolean>>({});

  const [newTitle, setNewTitle] = useState('');
  const [newCat, setNewCat] = useState<InfoArticle['category']>('公司公告');
  const [newAudience, setNewAudience] = useState('全体员工');
  const [newPinned, setNewPinned] = useState(false);
  const [newSummary, setNewSummary] = useState('');
  const [newContent, setNewContent] = useState('');

  const loadRemoteArticles = useCallback(
    async (signal?: AbortSignal, options?: { silent?: boolean }) => {
      if (!isRemote) return;
      if (!options?.silent) setLoadingRemote(true);
      try {
        const res = await synergyApi.listArticles({}, [], signal);
        if (signal?.aborted) return;
        setRemoteArticles(res.data);
        setRemoteLoadError(null);
      } catch (err) {
        if (signal?.aborted) {
          return;
        }
        const message = err instanceof Error ? err.message : '加载资讯列表失败';
        setRemoteLoadError(message);
        if (!options?.silent) {
          pushToast(`加载资讯失败：${message}`, 'error');
        }
      } finally {
        if (!signal?.aborted && !options?.silent) {
          setLoadingRemote(false);
        }
      }
    },
    [isRemote, pushToast]
  );

  // remote 模式直接加载并消费真实数据库文章列表
  useEffect(() => {
    if (!isRemote) return;
    const controller = new AbortController();
    void loadRemoteArticles(controller.signal);
    return () => controller.abort();
  }, [isRemote, loadRemoteArticles, user?.id]);

  const displayArticles = isRemote ? remoteArticles : articles;

  const computeReceiptStats = useCallback(
    (art: InfoArticle) => {
      const targetMembers = getAudienceMembers(art.targetAudience);
      const total = targetMembers.length;
      const seed = hashSeed(art.id);
      const meName = user?.name || '';
      const selfHasRead = !art.unread || Boolean(localReadByMe[art.id]);

      const readMembers: typeof targetMembers = [];
      const unreadMembers: typeof targetMembers = [];

      targetMembers.forEach((emp, idx) => {
        if (emp.name === meName) {
          if (selfHasRead) readMembers.push(emp);
          else unreadMembers.push(emp);
          return;
        }
        // 新发未阅文章默认仅作者已读，历史文章按阅读量映射稳定回执名单
        const isAuthor = art.author.includes(emp.name);
        const ratio = art.views <= 2 ? 0.12 : Math.min(0.92, Math.max(0.45, art.views / 360));
        const threshold = Math.round(ratio * 100);
        const slot = (seed + idx * 37) % 100;
        if (isAuthor || slot < threshold) {
          readMembers.push(emp);
        } else {
          unreadMembers.push(emp);
        }
      });

      const readRate = safeRate(readMembers.length, total, 1);
      return {
        total,
        readCount: readMembers.length,
        unreadCount: unreadMembers.length,
        readRate,
        readMembers,
        unreadMembers,
        selfHasRead,
      };
    },
    [localReadByMe, user?.name]
  );

  // 构建 antd Tree 二级分类目录树
  const catalogTreeData: TreeDataNode[] = useMemo(() => {
    const countByCat = (cats: InfoArticle['category'][]) =>
      displayArticles.filter((a) => cats.includes(a.category)).length;
    const unreadByCat = (cats: InfoArticle['category'][]) =>
      displayArticles.filter((a) => cats.includes(a.category) && a.unread).length;

    const renderNodeTitle = (
      key: CatalogKey,
      label: string,
      count: number,
      unreadCnt: number,
      isGroup = false
    ) => {
      const active = selectedKey === key;
      const NodeIcon = getNavIcon(CATEGORY_ICONS[key] || 'Folder');
      return (
        <div className="flex w-full items-center justify-between gap-2 py-0.5 pr-1 text-xs">
          <span className="flex min-w-0 items-center gap-2">
            {isGroup ? (
              <FolderOpen
                className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#2356D8]' : 'text-slate-400'}`}
              />
            ) : (
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] ${
                  active ? 'bg-[#2356D8] text-white' : getLeafChipStyle(label)
                }`}
              >
                <NodeIcon className="h-3 w-3" />
              </span>
            )}
            <span
              className={`truncate ${
                active
                  ? 'font-semibold text-[#1D46B8]'
                  : isGroup
                  ? 'font-semibold text-slate-700'
                  : 'font-medium text-slate-600'
              }`}
            >
              {label}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {unreadCnt > 0 && <span className="h-1.5 w-1.5 rounded-full bg-[#2356D8]" />}
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold leading-none tabular-nums ${
                active ? 'bg-[#EEF3FF] text-[#1D46B8]' : 'bg-[#E5EBF3] text-slate-500'
              }`}
            >
              {count}
            </span>
          </span>
        </div>
      );
    };

    const groups: ('group:notice' | 'group:knowledge' | 'group:culture')[] = [
      'group:notice',
      'group:knowledge',
      'group:culture',
    ];

    return [
      {
        key: '全部',
        title: renderNodeTitle(
          '全部',
          '全部资讯',
          displayArticles.length,
          displayArticles.filter((a) => a.unread).length
        ),
      },
      ...groups.map((gKey) => {
        const childrenCats = GROUP_CHILDREN[gKey];
        return {
          key: gKey,
          title: renderNodeTitle(
            gKey,
            GROUP_LABELS[gKey],
            countByCat(childrenCats),
            unreadByCat(childrenCats),
            true
          ),
          children: childrenCats.map((cat) => ({
            key: cat,
            title: renderNodeTitle(cat, cat, countByCat([cat]), unreadByCat([cat])),
          })),
        };
      }),
    ];
  }, [displayArticles, selectedKey]);

  const activeCategoryLabel = useMemo(() => {
    if (selectedKey === '全部') return '全部资讯';
    if (selectedKey in GROUP_LABELS) {
      return GROUP_LABELS[selectedKey as keyof typeof GROUP_LABELS];
    }
    return selectedKey;
  }, [selectedKey]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const base = displayArticles.filter((a) => {
      if (selectedKey !== '全部') {
        if (selectedKey in GROUP_CHILDREN) {
          const cats = GROUP_CHILDREN[selectedKey as keyof typeof GROUP_CHILDREN];
          if (!cats.includes(a.category)) return false;
        } else if (a.category !== selectedKey) {
          return false;
        }
      }
      if (readFilter === 'unread' && !a.unread) return false;
      if (readFilter === 'read' && a.unread) return false;
      if (
        kw &&
        !a.title.toLowerCase().includes(kw) &&
        !a.summary.toLowerCase().includes(kw) &&
        !a.author.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });

    const sorted = [...base].sort((a, b) => {
      if (sortState) {
        const { key, dir } = sortState;
        if (key === 'views') return dir === 'asc' ? a.views - b.views : b.views - a.views;
        return dir === 'asc'
          ? String(a[key as keyof InfoArticle] ?? '').localeCompare(
              String(b[key as keyof InfoArticle] ?? ''),
              'zh-CN'
            )
          : String(b[key as keyof InfoArticle] ?? '').localeCompare(
              String(a[key as keyof InfoArticle] ?? ''),
              'zh-CN'
            );
      }
      // 默认置顶优先，其次按日期降序
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return b.date.localeCompare(a.date);
    });

    return sorted;
  }, [displayArticles, selectedKey, readFilter, keyword, sortState]);

  const avgReadRate = useMemo(() => {
    if (isRemote || filtered.length === 0) return 0;
    const sum = filtered.reduce((acc, art) => acc + computeReceiptStats(art).readRate, 0);
    return Number((sum / filtered.length).toFixed(1));
  }, [filtered, computeReceiptStats]);

  const readingArticle = useMemo(
    () => displayArticles.find((a) => a.id === readingId) || null,
    [displayArticles, readingId]
  );

  const [readingOrder, setReadingOrder] = useState<string[]>([]);
  const readingFilteredIdx = readingArticle ? readingOrder.indexOf(readingArticle.id) : -1;
  const prevFilteredArt = displayArticles.find((a) => a.id === readingOrder[readingFilteredIdx - 1]);
  const nextFilteredArt = displayArticles.find((a) => a.id === readingOrder[readingFilteredIdx + 1]);

  const readingReceipt = useMemo(
    () => (!isRemote && readingArticle ? computeReceiptStats(readingArticle) : null),
    [readingArticle, computeReceiptStats]
  );

  const openArticle = useCallback(
    async (art: InfoArticle) => {
      if (!readingId) setReadingOrder(filtered.map((item) => item.id));
      setReadingId(art.id);
      setShowReceiptDetail(false);
      if (!isRemote) {
        markArticleRead(art.id);
        setLocalReadByMe((prev) => ({ ...prev, [art.id]: true }));
        return;
      }
      if (!art.unread) return;
      const res = await synergyApi.markArticleRead(art.id);
      if (res.ok === false || res.source === 'fallback') {
        pushToast(res.error || res.fallbackReason || '记录已读回执失败', 'error');
        return;
      }
      setLocalReadByMe((prev) => ({ ...prev, [art.id]: true }));
      setRemoteArticles((prev) =>
        prev.map((item) =>
          item.id === art.id
            ? {
                ...item,
                unread: false,
                views:
                  typeof res.data.views === 'number'
                    ? res.data.views
                    : item.unread
                    ? item.views + 1
                    : item.views,
              }
            : item
        )
      );
    },
    [isRemote, markArticleRead, pushToast, filtered, readingId]
  );

  const handlePublish = async () => {
    if (!newTitle.trim() || !newContent.trim()) {
      pushToast('请填写标题和正文', 'warning');
      return;
    }
    setPublishing(true);
    const today = getTodayStr();
    const draftPayload = {
      category: newCat,
      title: newTitle.trim(),
      author: user?.name || '向望俊',
      targetAudience: newAudience.trim() || '全体员工',
      version: 'V1.0',
      date: today,
      pinned: newPinned,
      unread: true,
      summary: newSummary.trim() || newContent.trim().slice(0, 60),
      content: newContent.trim(),
    };

    try {
      const res = await synergyApi.createArticle(draftPayload);
      if (isRemote) {
        const saved = res.data;
        setRemoteArticles((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
        pushToast(`已发布资讯「${saved.title}」`, 'success');
        setNewTitle('');
        setNewSummary('');
        setNewContent('');
        setNewPinned(false);
        setCreateOpen(false);
        void loadRemoteArticles(undefined, { silent: true });
      } else {
        addArticle({
          category: res.data.category,
          title: res.data.title,
          author: res.data.author,
          targetAudience: res.data.targetAudience,
          version: res.data.version,
          date: res.data.date,
          pinned: res.data.pinned,
          unread: true,
          summary: res.data.summary,
          content: res.data.content,
        });
        setNewTitle('');
        setNewSummary('');
        setNewContent('');
        setNewPinned(false);
        setCreateOpen(false);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '发布失败，请稍后重试', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const applyTemplate = (tpl: (typeof QUICK_ANNOUNCEMENT_TEMPLATES)[number]) => {
    setNewCat(tpl.category);
    setNewAudience(tpl.audience);
    setNewTitle(tpl.title);
    setNewSummary(tpl.summary);
    setNewContent(tpl.content);
    setNewPinned(Boolean(tpl.pinned));
  };

  return (
    <PageShell className="flex min-h-full min-w-0 w-full overflow-x-hidden">
      <div className="flex min-h-0 min-w-0 w-full flex-1">
        {/* 左侧成熟 antd Tree 资讯目录树 */}
        <aside className="hidden w-52 shrink-0 border-r border-[#E2E8F0] bg-[#F3F6FA] p-3 md:flex md:flex-col lg:w-56">
          <div className="mb-2.5 flex items-center justify-between px-2">
            <span className="text-[11.5px] font-semibold tracking-wide text-slate-500">
              资讯目录树
            </span>
            <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8]">
              未读 {displayArticles.filter((a) => a.unread).length}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto pr-0.5">
            <Tree
              blockNode
              defaultExpandAll
              selectedKeys={[selectedKey]}
              treeData={catalogTreeData}
              onSelect={(keys) => {
                if (keys.length > 0) {
                  setSelectedKey(String(keys[0]) as CatalogKey);
                }
              }}
              className="[&_.ant-tree-node-content-wrapper]:min-w-0 [&_.ant-tree-title]:block [&_.ant-tree-title]:w-full"
              style={{ background: 'transparent' }}
            />
          </div>
        </aside>

        <div className="min-w-0 flex-1 overflow-x-hidden">
          <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* 窄屏目录快选 */}
              <select
                value={selectedKey}
                onChange={(e) => setSelectedKey(e.target.value as CatalogKey)}
                className="oa-input h-8 w-auto py-1 text-xs md:hidden"
              >
                <option value="全部">全部资讯</option>
                {ALL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <span className="hidden text-xs font-medium tabular-nums text-slate-500 md:inline">
                <span className="font-semibold text-slate-900">{activeCategoryLabel}</span> ·{' '}
                {filtered.length} 篇
              </span>

              <SegmentedTabs
                layoutId="info-release-read-filter"
                value={readFilter}
                onChange={(v) => setReadFilter(v as 'all' | 'unread' | 'read')}
                options={[
                  { value: 'all', label: '全部' },
                  {
                    value: 'unread',
                    label: '未读',
                    count: displayArticles.filter((a) => a.unread).length,
                  },
                  { value: 'read', label: '已读' },
                ]}
              />
            </div>

            <div className="flex items-center gap-2">
              <SearchPillInput
                value={keyword}
                onChange={setKeyword}
                placeholder="搜索标题、摘要或发布人..."
                widthClass="w-48 lg:w-52"
              />
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="oa-btn-brand h-8 shrink-0 px-3.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                发布公告
              </button>
            </div>
          </FilterToolbar>

          <DataTableCard>
            <div className="overflow-x-auto">
              <table className="oa-table w-full text-[13px]">
                <thead>
                  <tr>
                    <SortableTh
                      label="日期"
                      sortKey="date"
                      sortState={sortState}
                      onSort={(k) => setSortState((p) => cycleSort(p, k))}
                      className="pl-4 pr-2.5"
                    />
                    <th className="max-w-[300px] px-2.5 py-2.5">标题与摘要</th>
                    <SortableTh
                      label="栏目"
                      sortKey="category"
                      sortState={sortState}
                      onSort={(k) => setSortState((p) => cycleSort(p, k))}
                      className="px-2.5"
                    />
                    <th className="whitespace-nowrap px-2.5 py-2.5">发布人</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5">已读回执</th>
                    <SortableTh
                      label="阅读 / 版本"
                      sortKey="views"
                      sortState={sortState}
                      onSort={(k) => setSortState((p) => cycleSort(p, k))}
                      align="right"
                      className="pl-2.5 pr-4"
                    />
                  </tr>
                </thead>
                <tbody>
                  {isRemote && loadingRemote && displayArticles.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-xs text-slate-400">
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin text-[#2356D8]" />
                          正在加载资讯列表...
                        </span>
                      </td>
                    </tr>
                  ) : isRemote && remoteLoadError && displayArticles.length === 0 ? (
                    <TableEmptyState
                      colSpan={6}
                      title={`加载失败：${remoteLoadError}`}
                      onReset={() => void loadRemoteArticles()}
                    />
                  ) : filtered.length === 0 ? (
                    <TableEmptyState
                      colSpan={6}
                      title="暂无匹配资讯"
                      onReset={
                        keyword || selectedKey !== '全部' || readFilter !== 'all'
                          ? () => {
                              setKeyword('');
                              setSelectedKey('全部');
                              setReadFilter('all');
                            }
                          : undefined
                      }
                    />
                  ) : (
                    filtered.map((art) => {
                      const receipt = isRemote ? null : computeReceiptStats(art);
                      return (
                        <tr
                          key={art.id}
                          onClick={() => void openArticle(art)}
                          className={`oa-row group cursor-pointer ${
                            art.unread ? 'bg-[#F8FAFF]/60 shadow-[inset_3px_0_0_#2356D8]' : ''
                          }`}
                        >
                          <td className="whitespace-nowrap pl-4 pr-2.5 py-3 text-xs tabular-nums text-slate-400">
                            {art.date}
                          </td>
                          <td className="max-w-[300px] px-2.5 py-3">
                            <div className="w-full max-w-[260px] overflow-hidden xl:max-w-[300px]">
                              <div
                                className="flex items-center gap-1.5 font-semibold text-slate-900 group-hover:text-[#2356D8]"
                                title={art.title}
                              >
                                {art.unread && (
                                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2356D8]" />
                                )}
                                {art.pinned && (
                                  <Pin className="h-3 w-3 shrink-0 text-[#2356D8]" aria-label="置顶" />
                                )}
                                <span className="truncate">{art.title}</span>
                              </div>
                              {art.summary && (
                                <div
                                  className="mt-0.5 truncate text-[11px] text-slate-400"
                                  title={art.summary}
                                >
                                  {art.summary}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3">
                            <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200/80">
                              {art.category}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3">
                            <AvatarChip name={art.author} showName />
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3">
                            {receipt ? <div className="w-24">
                              <div className="mb-1 flex items-center justify-between text-[11px] tabular-nums">
                                <span className="font-semibold text-slate-700">
                                  {receipt.readCount}/{receipt.total} 人
                                </span>
                                <span
                                  className={`font-semibold ${
                                    receipt.readRate >= 80 ? 'text-[#0F8A5F]' : 'text-[#2356D8]'
                                  }`}
                                >
                                  {formatSafePercent(receipt.readRate, 0)}
                                </span>
                              </div>
                              <ProgressBar
                                value={receipt.readRate}
                                tone={receipt.readRate >= 80 ? 'emerald' : 'brand'}
                                showLabel={false}
                              />
                            </div> : art.unread ? '未读' : '已读'}
                          </td>
                          <td className="whitespace-nowrap pl-2.5 pr-4 py-3 text-right text-xs tabular-nums">
                            <span className="font-medium text-slate-600">{art.views} 阅读</span>
                            <span className="ml-1.5 rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10.5px] text-slate-400">
                              {art.version}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <TableFooter
              total={displayArticles.length}
              filteredTotal={filtered.length}
              summaryMetrics={[
                {
                  label: '未读资讯',
                  value: `${filtered.filter((a) => a.unread).length} 篇`,
                  tone: 'brand',
                },
                {
                  label: isRemote ? '已读资讯' : '平均已读率',
                  value: isRemote ? String(filtered.filter((a) => !a.unread).length) + ' 篇' : formatSafePercent(avgReadRate, 1),
                  tone: 'emerald',
                },
              ]}
            />
          </DataTableCard>
        </div>
      </div>

      {/* 阅读与已读回执抽屉 */}
      <Drawer
        open={Boolean(readingArticle)}
        onClose={() => setReadingId(null)}
        title={readingArticle?.title || ''}
        subtitle={
          readingArticle
            ? `${readingArticle.author} · ${readingArticle.date} · 范围：${readingArticle.targetAudience}`
            : ''
        }
        badge={
          readingArticle ? (
            <div className="flex items-center gap-1.5">
              <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
                {readingArticle.category}
              </span>
              {(!readingArticle.unread || Boolean(localReadByMe[readingArticle.id])) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                  <CheckCircle2 className="h-3 w-3" />
                  已确认阅读
                </span>
              )}
            </div>
          ) : undefined
        }
        tone="brand"
        widthClass="max-w-2xl"
        footer={
          readingArticle ? (
            <div className="flex w-full items-center justify-between gap-2 text-xs">
              <button
                type="button"
                disabled={!prevFilteredArt}
                onClick={() => prevFilteredArt && void openArticle(prevFilteredArt)}
                className="oa-btn-ghost h-8 max-w-[42%] text-xs disabled:opacity-40"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {prevFilteredArt ? prevFilteredArt.title : '已是第一篇'}
                </span>
              </button>
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                {readingFilteredIdx >= 0 ? `${readingFilteredIdx + 1} / ${readingOrder.length}` : ''}
              </span>
              <button
                type="button"
                disabled={!nextFilteredArt}
                onClick={() => nextFilteredArt && void openArticle(nextFilteredArt)}
                className="oa-btn-ghost h-8 max-w-[42%] text-xs disabled:opacity-40"
              >
                <span className="truncate">
                  {nextFilteredArt ? nextFilteredArt.title : '已是最后一篇'}
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            </div>
          ) : null
        }
      >
        {readingArticle && (
          <div className="space-y-4">
            {readingArticle.summary && (
              <div className="rounded-xl border border-[#C7D8FE] bg-[#EEF3FF]/60 px-4 py-3 text-xs leading-relaxed text-slate-700">
                {readingArticle.summary}
              </div>
            )}

            {/* 已读回执统计区（按需展开名单） */}
            {readingReceipt && <DrawerSection
              title="已读回执统计"
              icon={<Users className="h-3.5 w-3.5" />}
              tone="emerald"
              extra={
                <button
                  type="button"
                  onClick={() => setShowReceiptDetail((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#2356D8] hover:underline"
                >
                  <span>{showReceiptDetail ? '收起名单' : '查看人员名单'}</span>
                  {showReceiptDetail ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              }
            >
              <div className="space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                  <div className="flex items-center gap-4 text-slate-600">
                    <span>
                      已读 <strong className="font-bold text-[#0F8A5F]">{readingReceipt.readCount}</strong> 人
                    </span>
                    <span>
                      未读 <strong className="font-bold text-slate-800">{readingReceipt.unreadCount}</strong> 人
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-400">
                      <Eye className="h-3 w-3" />
                      累计阅读 {readingArticle.views} 次
                    </span>
                  </div>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                    已读率 {formatSafePercent(readingReceipt.readRate, 1)}
                  </span>
                </div>
                <ProgressBar
                  value={readingReceipt.readRate}
                  tone={readingReceipt.readRate >= 80 ? 'emerald' : 'brand'}
                  showLabel={false}
                />
                {showReceiptDetail && (
                  <div className="border-t border-[#EDF2F7] pt-3">
                    <div className="mb-2.5 flex items-center justify-between">
                      <SegmentedTabs
                        layoutId="info-receipt-tab"
                        value={receiptTab}
                        onChange={(v) => setReceiptTab(v as 'read' | 'unread')}
                        options={[
                          { value: 'read', label: '已读人员', count: readingReceipt.readCount },
                          { value: 'unread', label: '待阅人员', count: readingReceipt.unreadCount },
                        ]}
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(receiptTab === 'read'
                        ? readingReceipt.readMembers
                        : readingReceipt.unreadMembers
                      ).map((emp) => (
                        <span
                          key={emp.id}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-[#FAFBFD] py-1 pl-1.5 pr-2.5 text-[11.5px] text-slate-700"
                        >
                          <AvatarChip name={emp.name} size="sm" />
                          <span>{emp.name}</span>
                        </span>
                      ))}
                      {(receiptTab === 'read'
                        ? readingReceipt.readMembers
                        : readingReceipt.unreadMembers
                      ).length === 0 && (
                        <span className="text-slate-400">暂无人员记录</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </DrawerSection>}

            <DrawerSection title="正文" icon={<BookOpen className="h-3.5 w-3.5" />} tone="brand">
              <div className="whitespace-pre-line text-sm leading-7 text-slate-800">
                {readingArticle.content}
              </div>
            </DrawerSection>
          </div>
        )}
      </Drawer>

      {/* 一键发布公告抽屉 */}
      <Drawer
        open={createOpen}
        onClose={() => !publishing && setCreateOpen(false)}
        title="发布公告与资讯"
        tone="brand"
        widthClass="max-w-lg"
        footer={
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              disabled={publishing}
              onClick={() => setCreateOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={publishing}
              onClick={() => void handlePublish()}
              className="oa-btn-brand text-xs disabled:opacity-60"
            >
              {publishing ? '发布中...' : '立即发布'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          {/* 常用公告一键套用 */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="inline-flex items-center gap-1 font-medium text-slate-500">
              <Megaphone className="h-3.5 w-3.5 text-[#2356D8]" />
              快速套用：
            </span>
            {QUICK_ANNOUNCEMENT_TEMPLATES.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => applyTemplate(tpl)}
                className="rounded-full bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#DCE7FF]"
              >
                {tpl.label}
              </button>
            ))}
          </div>

          <DrawerSection title="内容编辑" icon={<Plus className="h-3.5 w-3.5" />} tone="brand">
            <div className="space-y-4 text-xs">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">标题 *</label>
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="输入公告或资讯标题"
                  className="oa-input"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">栏目</label>
                  <select
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value as InfoArticle['category'])}
                    className="oa-input"
                  >
                    {ALL_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">阅读范围</label>
                  <select
                    value={newAudience}
                    onChange={(e) => setNewAudience(e.target.value)}
                    className="oa-input"
                  >
                    <option value="全体员工">全体员工</option>
                    <option value="销售/商务/财务">销售/商务/财务</option>
                    <option value="售前/交付/销售">售前/交付/销售</option>
                    <option value="管理层">管理层</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">摘要</label>
                <input
                  value={newSummary}
                  onChange={(e) => setNewSummary(e.target.value)}
                  placeholder="选填，未填时自动截取正文前 60 字"
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">正文 *</label>
                <textarea
                  rows={6}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="输入公告或知识库正文内容"
                  className="oa-input"
                />
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-slate-600">
                <input
                  type="checkbox"
                  checked={newPinned}
                  onChange={(e) => setNewPinned(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#2356D8] focus:ring-[#2356D8]"
                />
                <span>置顶展示在列表首位</span>
              </label>
            </div>
          </DrawerSection>
        </div>
      </Drawer>
    </PageShell>
  );
};
