import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Popconfirm, Tree, type TreeDataNode } from 'antd';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Eye,
  FolderOpen,
  Megaphone,
  Pencil,
  Pin,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import { getLeafChipStyle, getNavIcon } from '@/config/navIcons';
import { API_MODE, request } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { DuoPlusStarIcon } from '@/components/common/ArtisanIcons';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import {
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  type SortState,
} from '@/components/ui/TableKit';
import { useStaffDirectory, type StaffOptionItem } from '@/services/api/staffDirectory.api';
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

function getAudienceMembers(audience: string, staffList: StaffOptionItem[]): StaffOptionItem[] {
  if (!staffList.length) return [];
  if (!audience || audience.includes('全员') || audience.includes('全体')) {
    return staffList;
  }
  const matched = staffList.filter((emp) => {
    const text = `${emp.deptName}${emp.roleName}${emp.title}`;
    return (
      (audience.includes('销售') && text.includes('销售')) ||
      (audience.includes('售前') && text.includes('售前')) ||
      (audience.includes('商务') && text.includes('商务')) ||
      (audience.includes('财务') && text.includes('财务')) ||
      (audience.includes('交付') && text.includes('交付')) ||
      (audience.includes('管理') && (text.includes('总监') || text.includes('经理') || text.includes('管理')))
    );
  });
  return matched.length > 0 ? matched : staffList;
}

function hashSeed(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) % 997;
  }
  return Math.abs(h);
}

export const InfoReleasePage: React.FC = () => {
  const { articles, addArticle, updateArticle, deleteArticle, markArticleRead, user, pushToast } =
    useOAStore();
  const isRemote = API_MODE === 'remote';
  const { staff } = useStaffDirectory(true);
  // 真实接口仅返回本人阅读状态和阅读量，不能据此推算同事的回执名单。
  const activeStaff = useMemo(() => (isRemote ? [] : staff), [isRemote, staff]);
  const [remoteArticles, setRemoteArticles] = useState<InfoArticle[]>([]);
  const [loadingRemote, setLoadingRemote] = useState<boolean>(isRemote);
  const [remoteLoadError, setRemoteLoadError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<CatalogKey>('全部');
  const [readFilter, setReadFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [keyword, setKeyword] = useState('');
  const [readingId, setReadingId] = useState<string | null>(null);
  const [articleDir, setArticleDir] = useState<1 | -1>(1);
  const [showReceiptDetail, setShowReceiptDetail] = useState(false);
  const [receiptTab, setReceiptTab] = useState<'read' | 'unread'>('read');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingArticle, setEditingArticle] = useState<InfoArticle | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmingReceipt, setConfirmingReceipt] = useState(false);
  const [pendingReads, setPendingReads] = useState<Set<string>>(new Set());
  const readingPending = !!readingId && pendingReads.has(readingId);
  const readingBodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (readingId) readingBodyRef.current?.parentElement?.scrollTo({ top: 0 });
  }, [readingId]);
  const titleRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [localReadByMe, setLocalReadByMe] = useState<Record<string, boolean>>({});

  const [newTitle, setNewTitle] = useState('');
  const [newCat, setNewCat] = useState<InfoArticle['category']>('公司公告');
  const [newAudience, setNewAudience] = useState('全体员工');
  const [newVersion, setNewVersion] = useState('V1.0');
  const [newPinned, setNewPinned] = useState(false);
  const [newSummary, setNewSummary] = useState('');
  const [newContent, setNewContent] = useState('');
  const [publishInvalid, setPublishInvalid] = useState<'title' | 'content' | null>(null);

  const canManageArticle = useCallback(
    (art: InfoArticle) => Boolean(user?.isAdmin || (user?.name && art.author === user.name)),
    [user?.isAdmin, user?.name]
  );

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
      const targetMembers = getAudienceMembers(art.targetAudience, activeStaff);
      const total = targetMembers.length;
      const seed = hashSeed(art.id);
      const meName = user?.name || '';
      const selfHasRead = !art.unread || Boolean(localReadByMe[art.id]);

      const readMembers: StaffOptionItem[] = [];
      const unreadMembers: StaffOptionItem[] = [];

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
    [activeStaff, localReadByMe, user?.name]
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
        <div className="flex w-full items-center justify-between gap-1.5 py-0.5 pr-0.5 text-xs">
          <span className="flex min-w-0 items-center gap-1.5">
            {isGroup ? (
              <FolderOpen
                className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#2356D8]' : 'text-slate-400'}`}
              />
            ) : (
              <span
                className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] ${
                  active ? 'bg-[#2356D8] text-white' : getLeafChipStyle(label)
                }`}
              >
                <NodeIcon className="h-2.5 w-2.5" />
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
              title={label}
            >
              {label}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1">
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
    if (activeStaff.length === 0 || filtered.length === 0) return 0;
    const sum = filtered.reduce((acc, art) => acc + computeReceiptStats(art).readRate, 0);
    return Number((sum / filtered.length).toFixed(1));
  }, [activeStaff.length, filtered, computeReceiptStats]);

  const readingArticle = useMemo(
    () => displayArticles.find((a) => a.id === readingId) || null,
    [displayArticles, readingId]
  );

  const [readingOrder, setReadingOrder] = useState<string[]>([]);
  const readingFilteredIdx = readingArticle ? readingOrder.indexOf(readingArticle.id) : -1;
  const prevFilteredArt = displayArticles.find((a) => a.id === readingOrder[readingFilteredIdx - 1]);
  const nextFilteredArt = displayArticles.find((a) => a.id === readingOrder[readingFilteredIdx + 1]);

  const readingReceipt = useMemo(
    () => (activeStaff.length > 0 && readingArticle ? computeReceiptStats(readingArticle) : null),
    [activeStaff.length, readingArticle, computeReceiptStats]
  );

  const openArticle = useCallback(
    async (art: InfoArticle, dir: 1 | -1 = 1) => {
      if (!readingId) setReadingOrder(filtered.map((item) => item.id));
      setArticleDir(dir);
      setReadingId(art.id);
      setShowReceiptDetail(false);
      if (!isRemote) {
        markArticleRead(art.id);
        setLocalReadByMe((prev) => ({ ...prev, [art.id]: true }));
        return;
      }
      if (!art.unread || pendingReads.has(art.id)) return;
      setPendingReads((prev) => new Set(prev).add(art.id));
      const res = await synergyApi.markArticleRead(art.id);
      setPendingReads((prev) => {
        const next = new Set(prev);
        next.delete(art.id);
        return next;
      });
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
    [isRemote, markArticleRead, pushToast, filtered, readingId, pendingReads]
  );

  const openCreateDrawer = useCallback(() => {
    setEditingArticle(null);
    setNewTitle('');
    setNewCat('公司公告');
    setNewAudience('全体员工');
    setNewVersion('V1.0');
    setNewPinned(false);
    setNewSummary('');
    setNewContent('');
    setPublishInvalid(null);
    setCreateOpen(true);
  }, []);

  const openEditDrawer = useCallback((art: InfoArticle) => {
    setEditingArticle(art);
    setNewTitle(art.title);
    setNewCat(art.category);
    setNewAudience(art.targetAudience || '全体员工');
    setNewVersion(art.version || 'V1.0');
    setNewPinned(Boolean(art.pinned));
    setNewSummary(art.summary || '');
    setNewContent(art.content || '');
    setPublishInvalid(null);
    setCreateOpen(true);
  }, []);

  const handleDeleteArticle = useCallback(
    async (art: InfoArticle) => {
      if (deletingId) return;
      setDeletingId(art.id);
      try {
        if (isRemote) {
          await request(`/synergy/articles/${encodeURIComponent(art.id)}`, {
            method: 'DELETE',
          });
          setRemoteArticles((prev) => prev.filter((item) => item.id !== art.id));
        } else {
          deleteArticle(art.id);
        }
        if (readingId === art.id) {
          setReadingId(null);
        }
        pushToast(`已删除资讯「${art.title}」`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '删除资讯失败', 'error');
      } finally {
        setDeletingId(null);
      }
    },
    [deleteArticle, deletingId, isRemote, pushToast, readingId]
  );

  const handlePublish = async () => {
    if (publishing) return;
    setPublishInvalid(null);
    if (!newTitle.trim()) {
      setPublishInvalid('title');
      titleRef.current?.focus();
      pushToast('请填写公告标题', 'warning');
      return;
    }
    if (!newContent.trim()) {
      setPublishInvalid('content');
      contentRef.current?.focus();
      pushToast('请填写公告正文', 'warning');
      return;
    }
    setPublishing(true);
    const today = getTodayStr();
    const summaryText = newSummary.trim() || newContent.trim().slice(0, 60);
    const versionText = newVersion.trim() || 'V1.0';

    try {
      if (editingArticle) {
        const updatePayload = {
          category: newCat,
          title: newTitle.trim(),
          targetAudience: newAudience.trim() || '全体员工',
          version: versionText,
          pinned: newPinned,
          summary: summaryText,
          content: newContent.trim(),
        };
        if (isRemote) {
          const res = await request<InfoArticle | InfoArticle[]>(
            `/synergy/articles/${encodeURIComponent(editingArticle.id)}`,
            {
              method: 'PUT',
              body: JSON.stringify(updatePayload),
            }
          );
          const updatedItem = Array.isArray(res.data) ? res.data[0] : res.data;
          setRemoteArticles((prev) =>
            prev.map((item) =>
              item.id === editingArticle.id
                ? {
                    ...item,
                    ...updatePayload,
                    ...(updatedItem && typeof updatedItem === 'object' ? updatedItem : {}),
                  }
                : item
            )
          );
          void loadRemoteArticles(undefined, { silent: true });
        } else {
          updateArticle(editingArticle.id, updatePayload);
        }
        pushToast(`已保存修改「${updatePayload.title}」`, 'success');
        setEditingArticle(null);
        setCreateOpen(false);
        return;
      }

      const draftPayload = {
        category: newCat,
        title: newTitle.trim(),
        author: user?.name || '向望俊',
        targetAudience: newAudience.trim() || '全体员工',
        version: versionText,
        date: today,
        pinned: newPinned,
        unread: true,
        summary: summaryText,
        content: newContent.trim(),
      };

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
      pushToast(
        err instanceof Error ? err.message : editingArticle ? '保存修改失败' : '发布失败，请稍后重试',
        'error'
      );
    } finally {
      setPublishing(false);
    }
  };

  const hasDraft = Boolean(newTitle.trim() || newSummary.trim() || newContent.trim());
  const applyTemplate = (tpl: (typeof QUICK_ANNOUNCEMENT_TEMPLATES)[number]) => {
    setNewCat(tpl.category);
    setNewAudience(tpl.audience);
    setNewTitle(tpl.title);
    setNewSummary(tpl.summary);
    setNewContent(tpl.content);
    setNewPinned(Boolean(tpl.pinned));
    setPublishInvalid(null);
    pushToast(`已套用「${tpl.label}」模板`, 'info');
  };

  const handleManualReadReceipt = useCallback(async () => {
    if (!readingArticle || confirmingReceipt || pendingReads.has(readingArticle.id)) return;
    const alreadyRead = !readingArticle.unread || Boolean(localReadByMe[readingArticle.id]);
    if (alreadyRead) {
      pushToast('已完成已读回执确认', 'success');
      return;
    }
    setConfirmingReceipt(true);
    try {
      if (!isRemote) {
        markArticleRead(readingArticle.id);
        setLocalReadByMe((prev) => ({ ...prev, [readingArticle.id]: true }));
        pushToast('已确认阅读回执', 'success');
        return;
      }
      const res = await synergyApi.markArticleRead(readingArticle.id);
      if (res.ok === false || res.source === 'fallback') {
        pushToast(res.error || res.fallbackReason || '记录已读回执失败', 'error');
        return;
      }
      setLocalReadByMe((prev) => ({ ...prev, [readingArticle.id]: true }));
      setRemoteArticles((prev) =>
        prev.map((item) =>
          item.id === readingArticle.id
            ? {
                ...item,
                unread: false,
                views: typeof res.data.views === 'number' ? res.data.views : item.views + 1,
              }
            : item
        )
      );
      pushToast('已确认阅读回执', 'success');
    } finally {
      setConfirmingReceipt(false);
    }
  }, [confirmingReceipt, isRemote, localReadByMe, markArticleRead, pushToast, readingArticle, pendingReads]);

  return (
    <PageShell className="flex min-h-full min-w-0 w-full overflow-x-hidden">
      <div className="flex min-h-0 min-w-0 w-full flex-1">
        {/* 左侧成熟 antd Tree 资讯目录树（宽屏桌面端常驻） */}
        <aside className="hidden w-[236px] shrink-0 border-r border-[#E2E8F0] bg-[#F3F6FA] p-2.5 xl:flex xl:flex-col">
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
              className="[&_.ant-tree-indent-unit]:!w-3 [&_.ant-tree-node-content-wrapper]:min-w-0 [&_.ant-tree-node-content-wrapper]:!px-1 [&_.ant-tree-switcher]:!w-4 [&_.ant-tree-title]:block [&_.ant-tree-title]:w-full"
              style={{ background: 'transparent' }}
            />
          </div>
        </aside>

        <div className="min-w-0 flex-1 overflow-x-hidden">
          <FilterToolbar className="flex flex-col gap-2 xl:flex-row xl:flex-wrap xl:items-center xl:justify-between">
            {/* 第一行：搜索框 + 发布公告；宽屏桌面端位于右侧 */}
            <div className="order-1 flex w-full items-center gap-2 xl:order-2 xl:w-auto">
              <SearchPillInput
                value={keyword}
                onChange={setKeyword}
                placeholder="搜索标题、摘要或发布人"
                widthClass="w-full xl:w-52"
                className="min-w-0 flex-1 xl:flex-none"
              />
              <button
                type="button"
                onClick={openCreateDrawer}
                className="oa-btn-create min-h-[36px] shrink-0 text-xs xl:h-8 xl:min-h-0"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                发布公告
              </button>
            </div>

            {/* 第二行（<xl）：紧凑单行整合已读筛选 + 丝滑横滑分类胶囊；宽屏桌面端显示目录计数 + 已读筛选 */}
            <div className="order-2 flex w-full min-w-0 items-center gap-2 xl:order-1 xl:w-auto xl:gap-2.5">
              <span className="hidden shrink-0 text-xs font-medium tabular-nums text-slate-500 xl:inline">
                <span className="font-semibold text-slate-900">{activeCategoryLabel}</span> ·{' '}
                {filtered.length} 篇
              </span>

              <div className="shrink-0">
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

              <select
                aria-label="资讯栏目"
                className="oa-input h-9 min-w-0 flex-1 sm:hidden"
                value={selectedKey}
                onChange={(event) => setSelectedKey(event.target.value as CatalogKey)}
              >
                <option value="全部">全部栏目</option>
                {Object.entries(GROUP_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
                {ALL_CATEGORIES.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
              <div className="relative hidden min-w-0 flex-1 sm:block xl:hidden">
                <div className="oa-scroll-fade-r no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pr-7">
                  {(['全部', ...ALL_CATEGORIES] as const).map((cat) => {
                    const active = selectedKey === cat;
                    const count =
                      cat === '全部'
                        ? displayArticles.length
                        : displayArticles.filter((a) => a.category === cat).length;
                    return (
                      <button
                        key={cat}
                        type="button"
                        aria-pressed={active}
                        onClick={(event) => {
                          setSelectedKey(cat);
                          event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                        }}
                        className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs transition active:scale-[0.98] ${
                          active
                            ? 'border border-[#BFD5FE] bg-[#EEF3FF] font-semibold text-[#1D46B8] shadow-[0_1px_2px_rgba(35,86,216,0.08)]'
                            : 'border border-[#E2E8F0] bg-[#FAFBFD] font-medium text-slate-600 hover:bg-white hover:text-slate-900'
                        }`}
                      >
                        <span>{cat === '全部' ? '全部栏目' : cat}</span>
                        <span
                          className={`rounded-full px-1.5 py-[1px] text-[10px] font-semibold leading-tight tabular-nums ${
                            active ? 'bg-white text-[#1D46B8]' : 'bg-[#EDF2F7] text-slate-500'
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </FilterToolbar>

          <DataTableCard className="mx-3.5 my-3 sm:mx-4 sm:my-4 lg:mx-6">
            {/* 手机端（<768px）精工商业资讯卡片流 */}
            <div className="divide-y divide-[#EDF2F7] md:hidden">
              {isRemote && loadingRemote && displayArticles.length === 0 ? (
                <div className="space-y-3 p-4">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="space-y-2 border-b border-[#EDF2F7] pb-3 last:border-b-0">
                      <span className="oa-skeleton block h-4 w-4/5 rounded" />
                      <span className="oa-skeleton block h-3 w-full rounded" />
                      <span className="oa-skeleton block h-7 w-full rounded-lg" />
                    </div>
                  ))}
                </div>
              ) : isRemote && remoteLoadError && displayArticles.length === 0 ? (
                <div className="flex flex-col items-center gap-2.5 px-4 py-10 text-center text-xs text-slate-500">
                  <span>加载失败：{remoteLoadError}</span>
                  <button
                    type="button"
                    onClick={() => void loadRemoteArticles()}
                    className="oa-btn-ghost min-h-[36px] text-xs"
                  >
                    重试加载
                  </button>
                </div>
              ) : filtered.length === 0 ? (
                <div className="flex flex-col items-center gap-2.5 px-4 py-10 text-center text-xs text-slate-400">
                  <span>暂无匹配资讯</span>
                  {(keyword || selectedKey !== '全部' || readFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setKeyword('');
                        setSelectedKey('全部');
                        setReadFilter('all');
                      }}
                      className="oa-btn-ghost min-h-[36px] text-xs"
                    >
                      重置筛选
                    </button>
                  )}
                </div>
              ) : (
                filtered.map((art) => {
                  const receipt = activeStaff.length > 0 ? computeReceiptStats(art) : null;
                  const editable = canManageArticle(art);
                  return (
                    <div
                      key={art.id}
                      onClick={() => void openArticle(art)}
                      className={`group block w-full cursor-pointer px-3.5 py-3.5 text-left transition active:bg-[#F5F8FF] ${
                        art.unread
                          ? 'bg-[#F8FAFF]/70 shadow-[inset_3px_0_0_#2356D8]'
                          : 'bg-white hover:bg-[#FAFBFD]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-start gap-1.5">
                          {art.pinned && (
                            <Pin
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2356D8]"
                              aria-label="置顶"
                            />
                          )}
                          <button type="button" aria-haspopup="dialog" className="line-clamp-2 min-w-0 text-left [overflow-wrap:anywhere] focus-visible:outline-[#2356D8] text-[14px] font-semibold leading-snug text-slate-900 group-hover:text-[#2356D8]">
                            {art.title}
                          </button>
                        </div>
                        <span className="shrink-0 rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200/80">
                          {art.category}
                        </span>
                      </div>

                      {art.summary && (
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">
                          {art.summary.replace(/\s*->\s*/g, ' → ')}
                        </p>
                      )}

                      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2 text-[11px] tabular-nums">
                        {receipt ? (
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-slate-600">
                              已读{' '}
                              <strong className="font-semibold text-slate-800">
                                {receipt.readCount}/{receipt.total}
                              </strong>
                            </span>
                            <div className="h-[5px] w-14 overflow-hidden rounded-full bg-[#E8EEF6]">
                              <div
                                className={`h-full rounded-full ${
                                  receipt.readRate >= 80 ? 'bg-[#0F8A5F]' : 'bg-[#2356D8]'
                                }`}
                                style={{ width: `${Math.min(100, Math.max(0, receipt.readRate))}%` }}
                              />
                            </div>
                            <span
                              className={`font-semibold ${
                                receipt.readRate >= 80 ? 'text-[#0F8A5F]' : 'text-[#2356D8]'
                              }`}
                            >
                              {formatSafePercent(receipt.readRate, 0)}
                            </span>
                          </div>
                        ) : (
                          <span
                            className={`font-semibold ${
                              art.unread ? 'text-[#2356D8]' : 'text-[#0F8A5F]'
                            }`}
                          >
                            {art.unread ? '未读' : '已读'}
                          </span>
                        )}
                        <div className="flex shrink-0 items-center gap-1.5 text-slate-500">
                          <span>{art.views} 阅读</span>
                          <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                            {art.version}
                          </span>
                        </div>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                        <AvatarChip name={art.author} showName size="sm" />
                        <div className="flex flex-wrap items-center gap-2 tabular-nums">
                          {editable && (
                            <div
                              className="flex items-center gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <ActionPill
                                className="!px-2 !py-0.5 !text-[11px]"
                                onClick={() => openEditDrawer(art)}
                              >
                                编辑
                              </ActionPill>
                              <Popconfirm
                                title={<span className="block max-w-[65vw] whitespace-normal [overflow-wrap:anywhere] sm:max-w-xs">确认删除「{art.title}」？</span>}
                                okText="删除"
                                cancelText="取消"
                                okButtonProps={{ danger: true, loading: !!deletingId }}
                                onConfirm={() => handleDeleteArticle(art)}
                              >
                                <span className="inline-flex">
                                  <ActionPill
                                    variant="danger"
                                    disabled={deletingId === art.id}
                                    className="!px-2 !py-0.5 !text-[11px]"
                                  >
                                    删除
                                  </ActionPill>
                                </span>
                              </Popconfirm>
                            </div>
                          )}
                          <span>{art.date}</span>
                          <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#2356D8]" />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* 平板与桌面端（>=768px）优先级列分层数据表 */}
            <div className="hidden overflow-x-auto md:block">
              <table className="oa-table w-full min-w-[760px] table-fixed text-[13px]">
                <thead>
                  <tr>
                    <SortableTh
                      label="日期"
                      sortKey="date"
                      sortState={sortState}
                      onSort={(k) => setSortState((p) => cycleSort(p, k))}
                      className="w-[96px] pl-4 pr-2"
                    />
                    <th className="whitespace-nowrap px-2.5 py-2.5">标题与摘要</th>
                    <SortableTh
                      label="栏目"
                      sortKey="category"
                      sortState={sortState}
                      onSort={(k) => setSortState((p) => cycleSort(p, k))}
                      className="w-[122px] lg:w-[140px] px-2"
                    />
                    <th className="hidden w-[152px] whitespace-nowrap px-2 py-2.5 xl:table-cell">发布人</th>
                    <th className="w-[122px] whitespace-nowrap px-2 py-2.5">已读回执</th>
                    <SortableTh
                      label="阅读 / 版本"
                      sortKey="views"
                      sortState={sortState}
                      onSort={(k) => setSortState((p) => cycleSort(p, k))}
                      align="right"
                      className="hidden w-[114px] px-2 lg:table-cell"
                    />
                    <th className="w-[104px] whitespace-nowrap pl-2 pr-4 py-2.5 text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {isRemote && loadingRemote && displayArticles.length === 0 ? (
                    <TableSkeletonRows cols={7} rows={6} />
                  ) : isRemote && remoteLoadError && displayArticles.length === 0 ? (
                    <TableEmptyState
                      colSpan={7}
                      title={`加载失败：${remoteLoadError}`}
                      onReset={() => void loadRemoteArticles()}
                    />
                  ) : filtered.length === 0 ? (
                    <TableEmptyState
                      colSpan={7}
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
                      const receipt = activeStaff.length > 0 ? computeReceiptStats(art) : null;
                      const editable = canManageArticle(art);
                      return (
                        <tr
                          key={art.id}
                          onClick={() => void openArticle(art)}
                          className={`oa-row group cursor-pointer ${
                            art.unread ? 'bg-[#F8FAFF]/60 shadow-[inset_3px_0_0_#2356D8]' : ''
                          }`}
                        >
                          <td className="whitespace-nowrap pl-4 pr-2 py-3 text-xs tabular-nums text-slate-400">
                            {art.date}
                          </td>
                          <td className="px-2.5 py-3">
                            <div className="min-w-0 overflow-hidden">
                              <div
                                className="flex min-w-0 items-center gap-1.5 font-semibold text-slate-900 group-hover:text-[#2356D8]"
                                title={art.title}
                              >
                                {art.unread && (
                                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2356D8]" />
                                )}
                                {art.pinned && (
                                  <Pin className="h-3 w-3 shrink-0 text-[#2356D8]" aria-label="置顶" />
                                )}
                                <button type="button" aria-haspopup="dialog" className="truncate rounded-sm text-left focus-visible:outline-[#2356D8]">{art.title}</button>
                              </div>
                              {art.summary && (
                                <div
                                  className="mt-0.5 truncate text-[11px] text-slate-400"
                                  title={art.summary.replace(/\s*->\s*/g, ' → ')}
                                >
                                  {art.summary.replace(/\s*->\s*/g, ' → ')}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-3">
                            <span
                              title={art.category}
                              className="inline-block max-w-full truncate rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200/80"
                            >
                              {art.category}
                            </span>
                          </td>
                          <td className="hidden px-2 py-3 align-middle xl:table-cell">
                            <div
                              title={art.author}
                              className="min-w-0 max-w-full [&>span]:flex [&>span]:min-w-0 [&>span]:max-w-full [&>span>span:last-child]:truncate"
                            >
                              <AvatarChip name={art.author} showName />
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2 py-3 align-middle">
                            {receipt ? (
                              <div className="w-[100px]">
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
                                <div className="h-[5px] w-full overflow-hidden rounded-full bg-[#E8EEF6]">
                                  <div
                                    className={`h-full rounded-full transition-all duration-300 ${
                                      receipt.readRate >= 80 ? 'bg-[#0F8A5F]' : 'bg-[#2356D8]'
                                    }`}
                                    style={{ width: `${Math.min(100, Math.max(0, receipt.readRate))}%` }}
                                  />
                                </div>
                              </div>
                            ) : art.unread ? (
                              '未读'
                            ) : (
                              '已读'
                            )}
                          </td>
                          <td className="hidden whitespace-nowrap px-2 py-3 align-middle text-right text-xs tabular-nums lg:table-cell">
                            <span className="font-medium text-slate-600">{art.views} 阅读</span>
                            <span className="ml-1.5 rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10.5px] text-slate-400">
                              {art.version}
                            </span>
                          </td>
                          <td
                            className="whitespace-nowrap pl-2 pr-4 py-3 align-middle text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {editable ? (
                              <div className="inline-flex items-center justify-end gap-1">
                                <ActionPill
                                  className="!px-2 !py-0.5 !text-[11px]"
                                  onClick={() => openEditDrawer(art)}
                                >
                                  编辑
                                </ActionPill>
                                <Popconfirm
                                  title={<span className="block max-w-[65vw] whitespace-normal [overflow-wrap:anywhere] sm:max-w-xs">确认删除「{art.title}」？</span>}
                                  okText="删除"
                                  cancelText="取消"
                                  okButtonProps={{ danger: true, loading: !!deletingId }}
                                  onConfirm={() => handleDeleteArticle(art)}
                                >
                                  <span className="inline-flex">
                                    <ActionPill
                                      variant="danger"
                                      disabled={deletingId === art.id}
                                      className="!px-2 !py-0.5 !text-[11px]"
                                    >
                                      删除
                                    </ActionPill>
                                  </span>
                                </Popconfirm>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-300">—</span>
                            )}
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
                  label: activeStaff.length > 0 ? '平均已读率' : '已读资讯',
                  value:
                    activeStaff.length > 0
                      ? formatSafePercent(avgReadRate, 1)
                      : `${filtered.filter((a) => !a.unread).length} 篇`,
                  tone: 'emerald',
                },
              ]}
            />
          </DataTableCard>
        </div>
      </div>

      {/* 阅读与已读回执抽屉 */}
      <div
        className="contents"
        onKeyDown={(event) => {
          if (createOpen || deletingId || event.nativeEvent.isComposing || event.repeat || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
          if (event.target instanceof Element && event.target.closest('.ant-popover')) return;
          if (window.getSelection()?.isCollapsed === false) return;
          const dir = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
          if (!dir) return;
          const target = dir === -1 ? prevFilteredArt : nextFilteredArt;
          if (target) {
            event.preventDefault();
            void openArticle(target, dir);
          }
        }}
      >
      <Drawer
        open={Boolean(readingArticle)}
        onClose={() => setReadingId(null)}
        title="资讯详情"
        subtitle={readingArticle?.category}

        badge={
          readingArticle ? (
            <div className="flex items-center gap-1.5">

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
        headerExtra={
          readingArticle && canManageArticle(readingArticle) ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="编辑"
                onClick={() => openEditDrawer(readingArticle)}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:border-[#BFD5FE] hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">编辑</span>
              </button>
              <Popconfirm
                title={<span className="block max-w-[65vw] whitespace-normal [overflow-wrap:anywhere] sm:max-w-xs">确认删除「{readingArticle.title}」？</span>}
                okText="删除"
                cancelText="取消"
                okButtonProps={{ danger: true, loading: !!deletingId }}
                onConfirm={() => handleDeleteArticle(readingArticle)}
              >
                <button
                  type="button"
                  aria-label="删除"
                  disabled={deletingId === readingArticle.id}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-xs font-medium text-[#BE123C] transition hover:bg-rose-50 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">删除</span>
                </button>
              </Popconfirm>
            </div>
          ) : undefined
        }
        footer={
          readingArticle && readingOrder.length > 1 ? (
            <div className="grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center justify-between gap-2 text-xs">
              <button
                type="button"
                title={prevFilteredArt?.title}
                aria-label="上一篇"
                disabled={!prevFilteredArt || !!deletingId}
                onClick={() => prevFilteredArt && void openArticle(prevFilteredArt, -1)}
                className="oa-btn-ghost min-h-[38px] min-w-0 px-3 text-xs disabled:opacity-40 sm:h-8 sm:min-h-0"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate sm:hidden">
                  {prevFilteredArt ? '上一篇' : '第一篇'}
                </span>
                <span className="hidden truncate sm:inline">
                  {prevFilteredArt ? prevFilteredArt.title : '已是第一篇'}
                </span>
              </button>
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                {readingFilteredIdx >= 0 ? `${readingFilteredIdx + 1} / ${readingOrder.length}` : ''}
              </span>
              <button
                type="button"
                title={nextFilteredArt?.title}
                aria-label="下一篇"
                disabled={!nextFilteredArt || !!deletingId}
                onClick={() => nextFilteredArt && void openArticle(nextFilteredArt, 1)}
                className="oa-btn-ghost min-h-[38px] min-w-0 px-3 text-xs disabled:opacity-40 sm:h-8 sm:min-h-0"
              >
                <span className="truncate sm:hidden">
                  {nextFilteredArt ? '下一篇' : '最后一篇'}
                </span>
                <span className="hidden truncate sm:inline">
                  {nextFilteredArt ? nextFilteredArt.title : '已是最后一篇'}
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            </div>
          ) : null
        }
      >
        <div ref={readingBodyRef} className="min-w-0">
          {readingArticle && (
            <motion.div
              key={readingArticle.id}
              custom={articleDir}
              initial={{ opacity: 0, x: articleDir * 24 }}
              animate={{ opacity: 1, x: 0 }}

              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-4 [overflow-wrap:anywhere]"
            >
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
                <h3 aria-live="polite" className="text-lg font-semibold leading-7 text-slate-900">
                  {readingArticle.title}
                </h3>
                <div className="mb-4 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                  <span>{readingArticle.author}</span>
                  <time>{readingArticle.date}</time>
                  <span>{readingArticle.targetAudience}</span>
                </div>
                {readingArticle.summary && !readingArticle.content.trimStart().startsWith(readingArticle.summary.trim()) && (
                  <div className="mb-4 rounded-r-lg border-l-[3px] border-[#2356D8] bg-[#F5F8FF] px-3.5 py-2.5 text-[13px] leading-relaxed text-slate-700 sm:text-xs">

                    {readingArticle.summary.replace(/\s*->\s*/g, ' → ')}
                  </div>
                )}

                <div className="space-y-3 text-[15px] leading-[1.85] text-slate-800 sm:text-sm sm:leading-7">
                  {readingArticle.content
                    .split(/\n+/)
                    .filter((p) => p.trim().length > 0)
                    .map((para, pIdx) => (
                      <p key={pIdx}>{para}</p>
                    ))}
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-3">
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                    <Eye className="h-3.5 w-3.5 text-slate-400" />
                    <span className="tabular-nums">累计阅读 {readingArticle.views} 次</span>
                  </span>
                  <AnimatePresence mode="wait" initial={false}>
                    {!readingArticle.unread || Boolean(localReadByMe[readingArticle.id]) ? (
                      <motion.span
                        key="receipt-confirmed"
                        initial={{ opacity: 0, scale: 0.94 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.94 }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        已确认阅读回执
                      </motion.span>
                    ) : (
                      <motion.button
                        key="receipt-action"
                        type="button"
                        initial={{ opacity: 0, scale: 0.94 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.94 }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        disabled={confirmingReceipt || readingPending}
                        onClick={() => void handleManualReadReceipt()}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#2356D8] px-3.5 text-xs font-semibold text-white shadow-[0_2px_8px_rgba(35,86,216,0.22)] transition hover:bg-[#1B44B0] active:scale-[0.98]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{confirmingReceipt || readingPending ? '确认中…' : '确认已读回执'}</span>
                      </motion.button>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              {/* 已读回执统计区（按需展开名单） */}
              {readingReceipt && (
                <DrawerSection
                  title="已读回执统计"
                  icon={<Users className="h-3.5 w-3.5" />}
                  tone="emerald"
                  extra={
                    <button
                      type="button"
                      aria-expanded={showReceiptDetail}
                      onClick={() => setShowReceiptDetail((v) => !v)}
                      className="inline-flex min-h-[32px] items-center gap-1 text-xs font-medium text-[#2356D8] hover:underline"
                    >
                      <span>{showReceiptDetail ? '收起名单' : '查看人员名单'}</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform duration-200 ${
                          showReceiptDetail ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  }
                >
                  <div className="space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                      <div className="flex flex-wrap items-center gap-3 text-slate-600 sm:gap-4">
                        <span>
                          已读 <strong className="font-bold text-[#0F8A5F]">{readingReceipt.readCount}</strong> 人
                        </span>
                        <span>
                          未读 <strong className="font-bold text-slate-800">{readingReceipt.unreadCount}</strong> 人
                        </span>
                      </div>
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                        已读率 {formatSafePercent(readingReceipt.readRate, 1)}
                      </span>
                    </div>
                    <div className="h-[6px] w-full overflow-hidden rounded-full bg-[#E8EEF6]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          readingReceipt.readRate >= 80 ? 'bg-[#0F8A5F]' : 'bg-[#2356D8]'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, readingReceipt.readRate))}%` }}
                      />
                    </div>
                    <AnimatePresence initial={false}>
                      {showReceiptDetail && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden"
                        >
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
                            <motion.div
                              key={receiptTab}
                              initial={{ opacity: 0, y: 4 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                              className="flex flex-wrap gap-1.5"
                            >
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
                            </motion.div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </DrawerSection>
              )}
            </motion.div>
          )}
        </div>
      </Drawer>
      </div>

      {/* 一键发布 / 编辑公告抽屉 */}
      <Drawer
        open={createOpen}
        onClose={() => {
          if (publishing) return;
          setCreateOpen(false);
          setEditingArticle(null);
        }}
        title={editingArticle ? '编辑公告与资讯' : '发布公告与资讯'}
        tone="brand"
        widthClass="max-w-lg"
        footer={
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              disabled={publishing}
              onClick={() => {
                setCreateOpen(false);
                setEditingArticle(null);
              }}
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
              {publishing
                ? editingArticle
                  ? '保存中...'
                  : '发布中...'
                : editingArticle
                  ? '保存修改'
                  : '立即发布'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          {/* 常用公告一键套用（仅新建时展示） */}
          {!editingArticle && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="inline-flex items-center gap-1 font-medium text-slate-500">
                <Megaphone className="h-3.5 w-3.5 text-[#2356D8]" />
                套用模板
              </span>
              {QUICK_ANNOUNCEMENT_TEMPLATES.map((tpl) => (
                <Popconfirm
                  key={tpl.label}
                  disabled={!hasDraft}
                  title="用模板替换当前内容？"
                  okText="替换"
                  cancelText="取消"
                  onConfirm={() => applyTemplate(tpl)}
                >
                  <button
                    disabled={publishing}
                    type="button"
                    onClick={() => !hasDraft && applyTemplate(tpl)}
                    className="rounded-full bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#DCE7FF] active:scale-[0.98]"
                  >
                    {tpl.label}
                  </button>
                </Popconfirm>
              ))}
            </div>
          )}

          <DrawerSection title="内容编辑" icon={<Plus className="h-3.5 w-3.5" />} tone="brand">
            <div className="space-y-4 text-xs">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="font-medium text-slate-600">标题 *</label>
                  <span className="font-mono text-[10.5px] tabular-nums text-slate-400">
                    {newTitle.length} 字
                  </span>
                </div>
                <input
                  ref={titleRef}
                  aria-label="公告标题"
                  required
                  aria-invalid={publishInvalid === 'title'}
                  value={newTitle}
                  onChange={(e) => {
                    setNewTitle(e.target.value);
                    if (publishInvalid === 'title') setPublishInvalid(null);
                  }}
                  placeholder="输入公告或资讯标题"
                  className={`oa-input ${publishInvalid === 'title' ? 'oa-input-error' : ''}`}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.4fr_1.3fr_0.8fr]">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">栏目</label>
                  <select
                    aria-label="栏目"
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value as InfoArticle['category'])}
                    className="oa-input h-9"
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
                    aria-label="阅读范围"
                    value={newAudience}
                    onChange={(e) => setNewAudience(e.target.value)}
                    className="oa-input h-9"
                  >
                    <option value="全体员工">全体员工</option>
                    <option value="销售/商务/财务">销售/商务/财务</option>
                    <option value="售前/交付/销售">售前/交付/销售</option>
                    <option value="管理层">管理层</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">版本号</label>
                  <input
                    aria-label="版本号"
                    value={newVersion}
                    onChange={(e) => setNewVersion(e.target.value)}
                    placeholder="V1.0"
                    className="oa-input h-9 font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">摘要</label>
                <input
                  aria-label="摘要"
                  value={newSummary}
                  onChange={(e) => setNewSummary(e.target.value)}
                  placeholder="选填，未填时自动截取正文前 60 字"
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">正文 *</label>
                <textarea
                  ref={contentRef}
                  aria-label="公告正文"
                  required
                  aria-invalid={publishInvalid === 'content'}
                  rows={7}
                  value={newContent}
                  onChange={(e) => {
                    setNewContent(e.target.value);
                    if (publishInvalid === 'content') setPublishInvalid(null);
                  }}
                  placeholder="输入公告或知识库正文内容"
                  className={`oa-input ${publishInvalid === 'content' ? 'oa-input-error' : ''}`}
                />
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-slate-600">
                <input
                  type="checkbox"
                  checked={newPinned}
                  onChange={(e) => setNewPinned(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#2356D8] focus:ring-[#2356D8]"
                />
                <span>置顶</span>
              </label>
            </div>
          </DrawerSection>
        </div>
      </Drawer>
    </PageShell>
  );
};
