import React, { useEffect, useMemo, useState } from 'react';
import {
  Dropdown,
  Empty,
  Input,
  Select,
  Spin,
  Tooltip,
  Transfer,
  Tree,
  TreeSelect,
} from 'antd';
import type { MenuProps, TransferProps, TreeDataNode, TreeProps } from 'antd';
import {
  ApartmentOutlined,
  ArrowDownOutlined,
  ArrowUpOutlined,
  ClusterOutlined,
  DeleteOutlined,
  EditOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  MoreOutlined,
  PlusOutlined,
  SearchOutlined,
  SwapOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { getAvatarTone } from '@/components/ui/StripeKit';
import {
  collectDescendantDeptIds,
  flattenDeptTree,
  type OrgDeptNode,
  type OrgUserItem,
} from '@/services/api/org.api';

// ============================================================================
// 零依赖中文拼音 / 首字母实时匹配与高亮引擎
// ============================================================================

const PINYIN_COLLATOR = new Intl.Collator('zh-Hans-CN-u-co-pinyin');

const PINYIN_BOUNDARIES: [string, string][] = [
  ['a', '阿'],
  ['b', '芭'],
  ['c', '擦'],
  ['d', '搭'],
  ['e', '蛾'],
  ['f', '发'],
  ['g', '噶'],
  ['h', '哈'],
  ['j', '讥'],
  ['k', '喀'],
  ['l', '垃'],
  ['m', '妈'],
  ['n', '拿'],
  ['o', '哦'],
  ['p', '啪'],
  ['q', '期'],
  ['r', '然'],
  ['s', '撒'],
  ['t', '塌'],
  ['w', '挖'],
  ['x', '昔'],
  ['y', '压'],
  ['z', '匝'],
];

const CHAR_PINYIN_OVERRIDES: Record<string, string> = {
  长: 'chang',
  重: 'zhong',
  调: 'diao',
  行: 'hang',
  厦: 'sha',
  曾: 'zeng',
  解: 'jie',
  单: 'shan',
  查: 'zha',
  区: 'qu',
  乐: 'le',
  沈: 'shen',
  陆: 'lu',
  赖: 'lai',
  向: 'xiang',
  销: 'xiao',
  售: 'shou',
  前: 'qian',
  后: 'hou',
  商: 'shang',
  务: 'wu',
  财: 'cai',
  采: 'cai',
  购: 'gou',
  交: 'jiao',
  付: 'fu',
  总: 'zong',
  经: 'jing',
  办: 'ban',
  技: 'ji',
  术: 'shu',
  研: 'yan',
  发: 'fa',
  政: 'zheng',
  企: 'qi',
  制: 'zhi',
  造: 'zao',
  金: 'jin',
  融: 'rong',
  客: 'ke',
  户: 'hu',
  运: 'yun',
  维: 'wei',
  供: 'gong',
  应: 'ying',
  链: 'lian',
  续: 'xu',
  费: 'fei',
  出: 'chu',
  纳: 'na',
  管: 'guan',
  理: 'li',
  部: 'bu',
  组: 'zu',
  中: 'zhong',
  心: 'xin',
  安: 'an',
  全: 'quan',
  架: 'jia',
  构: 'gou',
  方: 'fang',
  案: 'an',
  软: 'ruan',
  件: 'jian',
  数: 'shu',
  字: 'zi',
  化: 'hua',
  服: 'fu',
  工: 'gong',
  程: 'cheng',
  智: 'zhi',
  能: 'neng',
  一: 'yi',
  二: 'er',
  三: 'san',
  四: 'si',
  陈: 'chen',
  王: 'wang',
  李: 'li',
  周: 'zhou',
  林: 'lin',
  张: 'zhang',
  赵: 'zhao',
  何: 'he',
  吴: 'wu',
  孙: 'sun',
  唐: 'tang',
  刘: 'liu',
  许: 'xu',
};

const initialCache = new Map<string, string>();

function getCharInitial(ch: string): string {
  const override = CHAR_PINYIN_OVERRIDES[ch];
  if (override) return override[0];

  const cached = initialCache.get(ch);
  if (cached !== undefined) return cached;

  if (/[a-zA-Z0-9]/.test(ch)) {
    const lower = ch.toLowerCase();
    initialCache.set(ch, lower);
    return lower;
  }

  if (!/[\u4e00-\u9fa5]/.test(ch)) {
    initialCache.set(ch, '');
    return '';
  }

  let matched = '';
  for (let i = PINYIN_BOUNDARIES.length - 1; i >= 0; i -= 1) {
    if (PINYIN_COLLATOR.compare(ch, PINYIN_BOUNDARIES[i][1]) >= 0) {
      matched = PINYIN_BOUNDARIES[i][0];
      break;
    }
  }
  initialCache.set(ch, matched);
  return matched;
}

export interface PinyinMatchResult {
  matched: boolean;
  highlightRange: [number, number] | null;
}

export function matchPinyinQuery(
  text: string,
  rawQuery: string,
  extraTokens: string[] = []
): PinyinMatchResult {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return { matched: true, highlightRange: null };

  const lowerText = text.toLowerCase();
  const directIdx = lowerText.indexOf(query);
  if (directIdx !== -1) {
    return { matched: true, highlightRange: [directIdx, directIdx + query.length] };
  }

  // 1. 首字母匹配（支持高亮对应中文字符区间）
  const chars = Array.from(text);
  const initialChars: { initial: string; charIndex: number }[] = [];
  chars.forEach((ch, idx) => {
    const ini = getCharInitial(ch);
    if (ini) initialChars.push({ initial: ini, charIndex: idx });
  });
  const initialStr = initialChars.map((item) => item.initial).join('');
  const compactQuery = query.replace(/\s+/g, '');
  const iniIdx = initialStr.indexOf(compactQuery);
  if (iniIdx !== -1 && compactQuery.length > 0) {
    const startChar = initialChars[iniIdx].charIndex;
    const endChar = initialChars[iniIdx + compactQuery.length - 1].charIndex + 1;
    return { matched: true, highlightRange: [startChar, endChar] };
  }

  // 2. 全拼片段匹配（常见组织词/姓名）
  const fullParts: { text: string; charIndex: number }[] = [];
  chars.forEach((ch, idx) => {
    const full = CHAR_PINYIN_OVERRIDES[ch] || getCharInitial(ch);
    if (full) fullParts.push({ text: full, charIndex: idx });
  });
  let fullJoined = '';
  const charOffsets: { start: number; end: number; charIndex: number }[] = [];
  for (const part of fullParts) {
    const start = fullJoined.length;
    fullJoined += part.text;
    charOffsets.push({ start, end: fullJoined.length, charIndex: part.charIndex });
  }
  const fullIdx = fullJoined.indexOf(compactQuery);
  if (fullIdx !== -1 && compactQuery.length > 0) {
    const fullEnd = fullIdx + compactQuery.length;
    const hitNodes = charOffsets.filter((o) => o.end > fullIdx && o.start < fullEnd);
    if (hitNodes.length > 0) {
      return {
        matched: true,
        highlightRange: [hitNodes[0].charIndex, hitNodes[hitNodes.length - 1].charIndex + 1],
      };
    }
    return { matched: true, highlightRange: null };
  }

  // 3. 附加字段匹配（账号、部门编码、手机号、岗位等）
  for (const token of extraTokens) {
    if (token && token.toLowerCase().includes(query)) {
      return { matched: true, highlightRange: null };
    }
  }

  return { matched: false, highlightRange: null };
}

export const HighlightMatchText: React.FC<{
  text: string;
  query: string;
  className?: string;
}> = ({ text, query, className = '' }) => {
  const match = useMemo(() => matchPinyinQuery(text, query), [text, query]);
  if (!query.trim() || !match.highlightRange) {
    return <span className={className}>{text}</span>;
  }
  const [start, end] = match.highlightRange;
  const chars = Array.from(text);
  const before = chars.slice(0, start).join('');
  const middle = chars.slice(start, end).join('');
  const after = chars.slice(end).join('');
  return (
    <span className={className}>
      {before}
      <mark className="rounded bg-[#EEF3FF] px-0.5 font-semibold text-[#1D46B8]">{middle}</mark>
      {after}
    </span>
  );
};

// ============================================================================
// 1A. <DeptTreePanel> — 企业部门树侧栏面板（搜索高亮/展开收起/人数徽标/右键快捷编辑/拖拽排序）
// ============================================================================

export interface DeptTreePanelProps {
  depts: OrgDeptNode[];
  selectedDeptId: string | null;
  onSelect: (deptId: string | null, dept?: OrgDeptNode) => void;
  totalMemberCount?: number;
  loading?: boolean;
  editable?: boolean;
  onAddDept?: (parentDept: OrgDeptNode | null) => void;
  onEditDept?: (dept: OrgDeptNode) => void;
  onDeleteDept?: (dept: OrgDeptNode) => void;
  onMoveSort?: (dept: OrgDeptNode, direction: 'up' | 'down') => void;
  onDropDept?: (info: {
    dragId: string;
    targetId: string;
    position: 'inside' | 'before' | 'after';
  }) => void;
  className?: string;
}

export const DeptTreePanel: React.FC<DeptTreePanelProps> = ({
  depts,
  selectedDeptId,
  onSelect,
  totalMemberCount,
  loading = false,
  editable = true,
  onAddDept,
  onEditDept,
  onDeleteDept,
  onMoveSort,
  onDropDept,
  className = '',
}) => {
  const [keyword, setKeyword] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<React.Key[]>([]);
  const [autoExpandParent, setAutoExpandParent] = useState(true);

  const flatDepts = useMemo(() => flattenDeptTree(depts), [depts]);
  const deptMap = useMemo(() => new Map(flatDepts.map((d) => [d.id, d])), [flatDepts]);
  const allExpandableKeys = useMemo(
    () => flatDepts.filter((d) => d.children && d.children.length > 0).map((d) => d.id),
    [flatDepts]
  );

  // 首次载入默认展开全部层级
  useEffect(() => {
    if (allExpandableKeys.length > 0 && expandedKeys.length === 0) {
      setExpandedKeys(allExpandableKeys);
    }
  }, [allExpandableKeys, expandedKeys.length]);

  const isAllExpanded =
    allExpandableKeys.length > 0 &&
    allExpandableKeys.every((key) => expandedKeys.includes(key));

  const toggleExpandAll = () => {
    if (isAllExpanded) {
      setExpandedKeys([]);
      setAutoExpandParent(false);
    } else {
      setExpandedKeys(allExpandableKeys);
      setAutoExpandParent(false);
    }
  };

  // 搜索时过滤树并自动展开命中节点的全部祖先
  const { visibleDepts, searchExpandedKeys } = useMemo(() => {
    const q = keyword.trim();
    if (!q) {
      return { visibleDepts: depts, searchExpandedKeys: null as React.Key[] | null };
    }
    const expandSet = new Set<React.Key>();

    const filterNodes = (nodes: OrgDeptNode[]): OrgDeptNode[] => {
      const next: OrgDeptNode[] = [];
      for (const node of nodes) {
        const selfMatch = matchPinyinQuery(node.name, q, [node.code, node.leaderName]).matched;
        const matchedChildren = node.children?.length ? filterNodes(node.children) : [];
        if (selfMatch || matchedChildren.length > 0) {
          if (matchedChildren.length > 0) {
            expandSet.add(node.id);
          }
          next.push({
            ...node,
            children: matchedChildren.length > 0 ? matchedChildren : undefined,
          });
        }
      }
      return next;
    };

    return {
      visibleDepts: filterNodes(depts),
      searchExpandedKeys: Array.from(expandSet),
    };
  }, [depts, keyword]);

  const computedTotalCount = useMemo(() => {
    if (totalMemberCount !== undefined) return totalMemberCount;
    return depts.reduce((sum, root) => sum + root.memberCount, 0);
  }, [depts, totalMemberCount]);

  const buildNodeMenu = (dept: OrgDeptNode): MenuProps => {
    const siblings = flatDepts
      .filter((d) => (d.parentId || null) === (dept.parentId || null))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-CN'));
    const idx = siblings.findIndex((s) => s.id === dept.id);
    const canDelete = !dept.children?.length && dept.directMemberCount === 0 && dept.parentId !== null;

    const items: MenuProps['items'] = [
      {
        key: 'add-child',
        icon: <PlusOutlined />,
        label: '新增下级部门',
        onClick: ({ domEvent }) => {
          domEvent.stopPropagation();
          onAddDept?.(dept);
        },
      },
      {
        key: 'edit',
        icon: <EditOutlined />,
        label: '编辑部门与排序',
        onClick: ({ domEvent }) => {
          domEvent.stopPropagation();
          onEditDept?.(dept);
        },
      },
      { type: 'divider' },
      {
        key: 'move-up',
        icon: <ArrowUpOutlined />,
        label: '上移一位',
        disabled: idx <= 0,
        onClick: ({ domEvent }) => {
          domEvent.stopPropagation();
          onMoveSort?.(dept, 'up');
        },
      },
      {
        key: 'move-down',
        icon: <ArrowDownOutlined />,
        label: '下移一位',
        disabled: idx === -1 || idx >= siblings.length - 1,
        onClick: ({ domEvent }) => {
          domEvent.stopPropagation();
          onMoveSort?.(dept, 'down');
        },
      },
      { type: 'divider' },
      {
        key: 'delete',
        icon: <DeleteOutlined />,
        label: canDelete ? '删除部门' : '删除部门（需先清空）',
        danger: true,
        disabled: !canDelete,
        onClick: ({ domEvent }) => {
          domEvent.stopPropagation();
          onDeleteDept?.(dept);
        },
      },
    ];
    return { items };
  };

  const treeData: TreeDataNode[] = useMemo(() => {
    const convert = (nodes: OrgDeptNode[], depth: number): TreeDataNode[] =>
      nodes.map((dept) => {
        const isSelected = selectedDeptId === dept.id;
        const menu = buildNodeMenu(dept);

        const nodeContent = (
          <div className="group/dept flex w-full min-w-0 items-center justify-between gap-1.5 pr-0.5">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <span
                className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded text-[11px] ${
                  isSelected
                    ? 'bg-[#2356D8] text-white'
                    : depth === 0
                    ? 'bg-[#EEF3FF] text-[#2356D8]'
                    : 'text-slate-400 group-hover/dept:text-[#2356D8]'
                }`}
              >
                {depth === 0 ? (
                  <ApartmentOutlined />
                ) : dept.children?.length ? (
                  <ClusterOutlined />
                ) : (
                  <TeamOutlined />
                )}
              </span>
              <Tooltip
                title={
                  dept.leaderName
                    ? `${dept.name} · 负责人：${dept.leaderName}`
                    : dept.name
                }
                mouseEnterDelay={0.6}
              >
                <span
                  className={`truncate text-[12.5px] leading-snug ${
                    isSelected ? 'font-semibold text-[#1D46B8]' : 'font-medium text-slate-700'
                  }`}
                >
                  <HighlightMatchText text={dept.name} query={keyword} />
                </span>
              </Tooltip>
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              {editable && (
                <div
                  className="hidden items-center gap-0.5 group-hover/dept:flex"
                  onClick={(e) => e.stopPropagation()}
                >
                  {onAddDept && (
                    <Tooltip title="新增下级部门">
                      <button
                        type="button"
                        onClick={() => onAddDept(dept)}
                        className="flex h-5 w-5 items-center justify-center rounded text-slate-400 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                        aria-label={`为${dept.name}新增下级部门`}
                      >
                        <PlusOutlined className="text-[11px]" />
                      </button>
                    </Tooltip>
                  )}
                  <Dropdown menu={menu} trigger={['click']} placement="bottomRight">
                    <button
                      type="button"
                      className="flex h-5 w-5 items-center justify-center rounded text-slate-400 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                      aria-label={`${dept.name}更多操作`}
                    >
                      <MoreOutlined className="text-[12px]" />
                    </button>
                  </Dropdown>
                </div>
              )}
              <span
                className={`inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full px-1.5 text-[10.5px] font-medium leading-none tabular-nums ${
                  isSelected
                    ? 'bg-[#2356D8]/12 font-semibold text-[#1D46B8]'
                    : 'bg-[#F1F5F9] text-slate-500 group-hover/dept:hidden'
                } ${editable ? '' : 'group-hover/dept:inline-flex'}`}
              >
                {dept.memberCount}
              </span>
            </div>
          </div>
        );

        return {
          key: dept.id,
          title: editable ? (
            <Dropdown menu={menu} trigger={['contextMenu']}>
              <div className="min-w-0 w-full overflow-hidden">{nodeContent}</div>
            </Dropdown>
          ) : (
            <div className="min-w-0 w-full overflow-hidden">{nodeContent}</div>
          ),
          children: dept.children?.length ? convert(dept.children, depth + 1) : undefined,
        };
      });

    return convert(visibleDepts, 0);
  }, [visibleDepts, selectedDeptId, keyword, editable, flatDepts]);

  const handleDrop: TreeProps['onDrop'] = (info) => {
    if (!onDropDept) return;
    const dragId = String(info.dragNode.key);
    const targetId = String(info.node.key);
    if (dragId === targetId) return;

    if (!info.dropToGap) {
      onDropDept({ dragId, targetId, position: 'inside' });
      return;
    }

    const dropPos = info.node.pos.split('-');
    const relativePos = info.dropPosition - Number(dropPos[dropPos.length - 1]);
    onDropDept({
      dragId,
      targetId,
      position: relativePos < 0 ? 'before' : 'after',
    });
  };

  const allSelected = !selectedDeptId;

  return (
    <div className={`flex h-full flex-col overflow-hidden bg-white ${className}`}>
      {/* 顶部搜索与一键展开/新增控制条 */}
      <div className="flex shrink-0 items-center gap-1.5 border-b border-[#EDF2F7] px-3 py-2.5">
        <Input
          size="small"
          allowClear
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          prefix={<SearchOutlined className="text-slate-400" />}
          placeholder="搜索部门 / 拼音"
          className="flex-1 rounded-lg text-xs"
        />
        <Tooltip title={isAllExpanded ? '一键收起' : '一键展开'}>
          <button
            type="button"
            onClick={toggleExpandAll}
            className="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-slate-500 transition hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#2356D8]"
            aria-label={isAllExpanded ? '一键收起' : '一键展开'}
          >
            {isAllExpanded ? (
              <MenuFoldOutlined className="text-xs" />
            ) : (
              <MenuUnfoldOutlined className="text-xs" />
            )}
          </button>
        </Tooltip>
        {editable && onAddDept && (
          <Tooltip title="新增根部门">
            <button
              type="button"
              onClick={() => onAddDept(null)}
              className="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-lg bg-[#2356D8] text-white shadow-sm transition hover:bg-[#1B44B0]"
              aria-label="新增根部门"
            >
              <PlusOutlined className="text-xs" />
            </button>
          </Tooltip>
        )}
      </div>

      {/* 全部部门快捷入口 */}
      <div className="shrink-0 border-b border-[#EDF2F7] px-2.5 py-2">
        <button
          type="button"
          onClick={() => onSelect(null)}
          className={`relative flex w-full items-center justify-between rounded-lg py-1.5 pl-2.5 pr-2 text-left text-[12.5px] transition ${
            allSelected
              ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
              : 'font-medium text-slate-700 hover:bg-[#F8FAFC] hover:text-slate-900'
          }`}
        >
          {allSelected && (
            <span className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-[#2356D8]" />
          )}
          <span className="flex items-center gap-2 truncate">
            <ApartmentOutlined className={allSelected ? 'text-[#2356D8]' : 'text-slate-400'} />
            <span className="truncate">全部部门</span>
          </span>
          <span
            className={`inline-flex h-[18px] min-w-[22px] items-center justify-center rounded-full px-1.5 text-[10.5px] tabular-nums ${
              allSelected
                ? 'bg-white font-semibold text-[#1D46B8] shadow-xs'
                : 'bg-[#F1F5F9] text-slate-500'
            }`}
          >
            {computedTotalCount}
          </span>
        </button>
      </div>

      {/* 部门树主体 */}
      <div className="sidebar-scroll flex-1 overflow-y-auto px-2 py-2">
        {loading ? (
          <div className="flex h-40 items-center justify-center">
            <Spin size="small" />
          </div>
        ) : treeData.length === 0 ? (
          <div className="py-10">
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={<span className="text-xs text-slate-400">无匹配部门</span>}
            />
          </div>
        ) : (
          <Tree
            blockNode
            className="w-full [&_.ant-tree-treenode]:w-full [&_.ant-tree-node-content-wrapper]:min-w-0 [&_.ant-tree-node-content-wrapper]:flex-1 [&_.ant-tree-node-content-wrapper]:overflow-hidden [&_.ant-tree-title]:block [&_.ant-tree-title]:min-w-0 [&_.ant-tree-title]:overflow-hidden"
            showLine={{ showLeafIcon: false }}
            treeData={treeData}
            selectedKeys={selectedDeptId ? [selectedDeptId] : []}
            expandedKeys={searchExpandedKeys ?? expandedKeys}
            autoExpandParent={searchExpandedKeys ? true : autoExpandParent}
            draggable={
              editable && Boolean(onDropDept) && !keyword.trim()
                ? { icon: false }
                : false
            }
            onExpand={(keys) => {
              setExpandedKeys(keys);
              setAutoExpandParent(false);
            }}
            onSelect={(keys) => {
              const nextId = keys[0] ? String(keys[0]) : null;
              onSelect(nextId, nextId ? deptMap.get(nextId) : undefined);
            }}
            onDrop={handleDrop}
          />
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 1B. <DeptTreeSelect> — 全站复用树形部门选择器（支持拼音过滤、防循环引用）
// ============================================================================

export interface DeptTreeSelectProps {
  depts: OrgDeptNode[];
  value?: string | string[] | null;
  onChange?: (value: string | string[] | null) => void;
  multiple?: boolean;
  treeCheckable?: boolean;
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
  excludeDeptId?: string | null;
  includeRootOption?: boolean;
  rootOptionLabel?: string;
  showMemberCount?: boolean;
  size?: 'small' | 'middle' | 'large';
  className?: string;
  style?: React.CSSProperties;
}

const ROOT_SENTINEL = '__ROOT__';

export const DeptTreeSelect: React.FC<DeptTreeSelectProps> = ({
  depts,
  value,
  onChange,
  multiple = false,
  treeCheckable = false,
  allowClear = true,
  disabled = false,
  placeholder = '选择部门',
  excludeDeptId = null,
  includeRootOption = false,
  rootOptionLabel = '顶级部门（无上级）',
  showMemberCount = true,
  size = 'middle',
  className = '',
  style,
}) => {
  const excludedIds = useMemo(() => {
    if (!excludeDeptId) return new Set<string>();
    return collectDescendantDeptIds(depts, excludeDeptId);
  }, [depts, excludeDeptId]);

  const treeData = useMemo(() => {
    type SelectNode = {
      value: string;
      title: React.ReactNode;
      labelText: string;
      code: string;
      disabled?: boolean;
      children?: SelectNode[];
    };

    const convert = (nodes: OrgDeptNode[]): SelectNode[] =>
      nodes.map((node) => {
        const isDisabled = excludedIds.has(node.id);
        return {
          value: node.id,
          labelText: node.name,
          code: node.code,
          disabled: isDisabled,
          title: (
            <span className="inline-flex w-full items-center justify-between gap-2">
              <span className="truncate">{node.name}</span>
              {showMemberCount && (
                <span className="shrink-0 rounded-full bg-[#F1F5F9] px-1.5 py-0 text-[10.5px] tabular-nums text-slate-500">
                  {node.memberCount}
                </span>
              )}
            </span>
          ),
          children: node.children?.length ? convert(node.children) : undefined,
        };
      });

    const converted = convert(depts);
    if (includeRootOption) {
      return [
        {
          value: ROOT_SENTINEL,
          labelText: rootOptionLabel,
          code: 'ROOT',
          title: <span className="font-medium text-slate-600">{rootOptionLabel}</span>,
        },
        ...converted,
      ];
    }
    return converted;
  }, [depts, excludedIds, includeRootOption, rootOptionLabel, showMemberCount]);

  const normalizedValue =
    includeRootOption && (value === null || value === '')
      ? ROOT_SENTINEL
      : value ?? undefined;

  return (
    <TreeSelect
      className={className}
      style={{ width: '100%', ...style }}
      size={size}
      value={normalizedValue}
      onChange={(nextVal) => {
        if (!onChange) return;
        if (includeRootOption && nextVal === ROOT_SENTINEL) {
          onChange(null);
          return;
        }
        onChange((nextVal as string | string[] | undefined) ?? null);
      }}
      treeData={treeData}
      multiple={multiple}
      treeCheckable={treeCheckable}
      allowClear={allowClear}
      disabled={disabled}
      placeholder={placeholder}
      treeDefaultExpandAll
      treeNodeLabelProp="labelText"
      showSearch={{
        filterTreeNode: (input, node) => {
          const record = node as unknown as { labelText?: string; code?: string };
          return matchPinyinQuery(record.labelText || '', input, [record.code || '']).matched;
        },
      }}
      styles={{ popup: { root: { maxHeight: 360, overflow: 'auto' } } }}
    />
  );
};

// ============================================================================
// 2. <EmployeeSelect> — 全站复用企业选人组件（单选/多选 + 头像首字 + 部门岗位标签）
// ============================================================================

export interface EmployeeSelectProps {
  users: OrgUserItem[];
  value?: string | string[] | null;
  onChange?: (value: string | string[] | null, selected?: OrgUserItem | OrgUserItem[]) => void;
  mode?: 'multiple';
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
  excludeUserIds?: string[];
  onlyActive?: boolean;
  size?: 'small' | 'middle' | 'large';
  maxTagCount?: number | 'responsive';
  className?: string;
  style?: React.CSSProperties;
}

export const EmployeeSelect: React.FC<EmployeeSelectProps> = ({
  users,
  value,
  onChange,
  mode,
  allowClear = true,
  disabled = false,
  placeholder = '选择成员（支持姓名 / 拼音 / 账号 / 部门）',
  excludeUserIds = [],
  onlyActive = true,
  size = 'middle',
  maxTagCount = 'responsive',
  className = '',
  style,
}) => {
  const excludeSet = useMemo(() => new Set(excludeUserIds), [excludeUserIds]);

  const eligibleUsers = useMemo(
    () =>
      users.filter((u) => {
        if (excludeSet.has(u.id)) return false;
        if (onlyActive && u.status === 'resigned') return false;
        return true;
      }),
    [users, excludeSet, onlyActive]
  );

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const options = useMemo(
    () =>
      eligibleUsers.map((u) => ({
        value: u.id,
        label: u.name,
        user: u,
      })),
    [eligibleUsers]
  );

  return (
    <Select
      className={className}
      style={{ width: '100%', ...style }}
      size={size}
      mode={mode}
      value={value ?? undefined}
      onChange={(nextVal) => {
        if (!onChange) return;
        if (Array.isArray(nextVal)) {
          const ids = nextVal.map(String);
          const matched = ids
            .map((id) => userMap.get(id))
            .filter((item): item is OrgUserItem => Boolean(item));
          onChange(ids, matched);
        } else if (nextVal) {
          const id = String(nextVal);
          onChange(id, userMap.get(id));
        } else {
          onChange(null, undefined);
        }
      }}
      allowClear={allowClear}
      disabled={disabled}
      placeholder={placeholder}
      maxTagCount={mode === 'multiple' ? maxTagCount : undefined}
      options={options}
      showSearch={{
        filterOption: (input, option) => {
          const u = (option as { user?: OrgUserItem } | undefined)?.user;
          if (!u) return false;
          return matchPinyinQuery(u.name, input, [
            u.username,
            u.deptName,
            u.title,
            u.phone,
            u.primaryRole,
          ]).matched;
        },
      }}
      optionRender={(oriOption) => {
        const u = (oriOption.data as { user?: OrgUserItem }).user;
        if (!u) return oriOption.label;
        return (
          <div className="flex items-center justify-between gap-2.5 py-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${getAvatarTone(
                  u.name
                )}`}
              >
                {u.name.slice(0, 1)}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[12.5px] font-semibold text-slate-900">
                    {u.name}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">{u.username}</span>
                </div>
                <div className="truncate text-[11px] text-slate-500">{u.deptName}</div>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200/80">
              {u.title || u.primaryRole}
            </span>
          </div>
        );
      }}
      labelRender={(props) => {
        const u = userMap.get(String(props.value));
        if (!u) return props.label;
        return (
          <span className="inline-flex items-center gap-1.5">
            <span
              className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${getAvatarTone(
                u.name
              )}`}
            >
              {u.name.slice(0, 1)}
            </span>
            <span className="font-medium text-slate-900">{u.name}</span>
            <span className="text-[11px] text-slate-400">{u.title}</span>
          </span>
        );
      }}
      notFoundContent={
        <div className="py-4 text-center text-xs text-slate-400">
          <UserOutlined className="mr-1" />
          无匹配成员
        </div>
      }
      styles={{ popup: { root: { minWidth: 300 } } }}
    />
  );
};

// ============================================================================
// 3. <UserRoleTransfer> — 按部门筛选的批量穿梭框（支持角色成员分配 & 工作交接）
// ============================================================================

interface TransferUserRecord {
  key: string;
  user: OrgUserItem;
  disabled?: boolean;
}

export interface UserRoleTransferProps {
  users: OrgUserItem[];
  depts: OrgDeptNode[];
  targetKeys: string[];
  onChange: (
    nextTargetKeys: string[],
    direction: 'left' | 'right',
    moveKeys: string[]
  ) => void;
  disabledIds?: string[];
  onlyActive?: boolean;
  mode?: 'role' | 'handover';
  titles?: [React.ReactNode, React.ReactNode];
  actions?: [string, string];
  height?: number;
  className?: string;
}

export const UserRoleTransfer: React.FC<UserRoleTransferProps> = ({
  users,
  depts,
  targetKeys,
  onChange,
  disabledIds = [],
  onlyActive = true,
  mode = 'role',
  titles,
  actions,
  height = 360,
  className = '',
}) => {
  const [filterDeptId, setFilterDeptId] = useState<string | null>(null);

  const disabledSet = useMemo(() => new Set(disabledIds), [disabledIds]);
  const targetSet = useMemo(() => new Set(targetKeys), [targetKeys]);

  const scopedDeptIds = useMemo(() => {
    if (!filterDeptId) return null;
    return collectDescendantDeptIds(depts, filterDeptId);
  }, [depts, filterDeptId]);

  const dataSource: TransferUserRecord[] = useMemo(() => {
    return users
      .filter((u) => {
        // 已分配在右侧的成员始终保留，防止切换左侧部门筛选时丢失右侧展示
        if (targetSet.has(u.id)) return true;
        if (onlyActive && u.status === 'resigned') return false;
        if (scopedDeptIds && !scopedDeptIds.has(u.deptId)) return false;
        return true;
      })
      .map((u) => ({
        key: u.id,
        user: u,
        disabled: disabledSet.has(u.id),
      }));
  }, [users, targetSet, onlyActive, scopedDeptIds, disabledSet]);

  const sourceCandidateCount = useMemo(
    () => dataSource.filter((item) => !targetSet.has(item.key)).length,
    [dataSource, targetSet]
  );

  const resolvedTitles: [React.ReactNode, React.ReactNode] = titles || [
    <span key="left" className="text-xs font-semibold text-slate-700">
      {mode === 'handover' ? '可选成员' : '待选成员'}
    </span>,
    <span key="right" className="text-xs font-semibold text-[#1D46B8]">
      {mode === 'handover' ? '待交接成员' : '已分配成员'}
    </span>,
  ];

  const resolvedActions = actions || (mode === 'handover' ? ['加入交接', '移出'] : ['分配', '移除']);

  const handleTransferChange: TransferProps<TransferUserRecord>['onChange'] = (
    nextKeys,
    direction,
    moveKeys
  ) => {
    onChange(
      nextKeys.map(String),
      direction,
      moveKeys.map(String)
    );
  };

  return (
    <div className={`space-y-3 ${className}`}>
      {/* 顶部按部门筛选条 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="shrink-0 text-xs font-medium text-slate-500">按部门筛选</span>
          <div className="w-60 max-w-full">
            <DeptTreeSelect
              depts={depts}
              value={filterDeptId}
              onChange={(val) => setFilterDeptId(typeof val === 'string' ? val : null)}
              placeholder="全部部门（含下级）"
              size="small"
            />
          </div>
          {filterDeptId && (
            <button
              type="button"
              onClick={() => setFilterDeptId(null)}
              className="text-xs font-medium text-[#2356D8] hover:underline"
            >
              重置
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs tabular-nums text-slate-500">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F5F9] px-2.5 py-0.5 font-medium text-slate-600">
            <SwapOutlined className="text-[11px] text-slate-400" />
            待选 {sourceCandidateCount}
          </span>
          <span className="inline-flex items-center rounded-full bg-[#EEF3FF] px-2.5 py-0.5 font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
            已选 {targetKeys.length}
          </span>
        </div>
      </div>

      {/* Antd Transfer 穿梭主体 */}
      <Transfer<TransferUserRecord>
        className="w-full"
        dataSource={dataSource}
        targetKeys={targetKeys}
        onChange={handleTransferChange}
        titles={resolvedTitles}
        actions={resolvedActions}
        showSearch
        locale={{
          searchPlaceholder: '搜索姓名 / 拼音 / 账号 / 部门',
          itemUnit: '人',
          itemsUnit: '人',
          notFoundContent: '暂无匹配成员',
        }}
        filterOption={(inputValue, item) =>
          matchPinyinQuery(item.user.name, inputValue, [
            item.user.username,
            item.user.deptName,
            item.user.title,
            item.user.phone,
          ]).matched
        }
        render={(item) => (
          <div className="flex w-full min-w-0 items-center justify-between gap-2 py-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${getAvatarTone(
                  item.user.name
                )}`}
              >
                {item.user.name.slice(0, 1)}
              </span>
              <div className="min-w-0 leading-tight">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[12.5px] font-medium text-slate-900">
                    {item.user.name}
                  </span>
                  <span className="truncate font-mono text-[10.5px] text-slate-400">
                    {item.user.username}
                  </span>
                </div>
                <div className="truncate text-[11px] text-slate-400">{item.user.deptName}</div>
              </div>
            </div>
            <span className="shrink-0 rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10.5px] text-slate-600">
              {item.user.title || item.user.primaryRole}
            </span>
          </div>
        )}
        styles={{
          root: { display: 'flex', alignItems: 'stretch', width: '100%' },
          section: {
            flex: 1,
            minWidth: 240,
            height,
            borderRadius: 10,
            borderColor: '#E2E8F0',
          },
          header: {
            backgroundColor: '#F8FAFC',
            borderBottomColor: '#EDF2F7',
          },
          actions: {
            marginInline: 12,
          },
        }}
      />
    </div>
  );
};
