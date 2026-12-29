import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { InputNumber, Popconfirm, Select, Switch, Tooltip } from 'antd';
import {
  Activity,
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  EyeOff,
  FileCode2,
  FileSpreadsheet,
  GitBranch,
  Layers,
  Loader2,
  Mail,
  Play,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  SkipForward,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  cloneAdminWorkflowTemplate,
  createAdminWorkflowTemplate,
  deleteAdminWorkflowTemplate,
  listAdminWorkflowTemplates,
  previewWorkflowRoute,
  updateAdminWorkflowTemplate,
  type PreviewWorkflowRouteResult,
  type WorkflowFormFieldConfig,
  type WorkflowNodeConfig,
  type WorkflowTemplateAdminDTO,
  type WorkflowTimeoutAction,
} from '@/services/api/workflowConfig.api';
import { useStaffDirectory } from '@/services/api/staffDirectory.api';
import { listOrgRoles, type OrgRoleItem } from '@/services/api/org.api';
import { listAdminPosts, type SysPostItem } from '@/services/api/adminFoundation.api';
import { API_MODE } from '@/services/http';
import { notifyWorkflowMutated } from '@/services/api/workflow.api';
import { useViewport } from '@/hooks/useViewport';
import { useOAStore } from '@/store/OAStoreContext';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { DuoOrbitRefreshIcon, DuoPlusStarIcon } from '@/components/common/ArtisanIcons';
import {
  AvatarChip,
  EmptyState,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  PageSkeleton,
  SearchPillInput,
  SegmentedTabs,
} from '@/components/ui/StripeKit';
import { WorkflowNodeEditor } from '@/components/workflow/WorkflowNodeEditor';

const DEFAULT_CATEGORIES = [
  '协同办公',
  '客户档案',
  '销售管理',
  '商务管理',
  '经营管理',
  '交付服务',
  '目标分析',
  '人事人才',
];

const TIMEOUT_ACTION_OPTIONS: Array<{ value: WorkflowTimeoutAction; label: string }> = [
  { value: 'remind', label: '超时提醒' },
  { value: 'auto_escalate', label: '自动升级上级' },
  { value: 'none', label: '无动作' },
];

const FIELD_TYPE_OPTIONS: Array<{
  value: WorkflowFormFieldConfig['type'];
  label: string;
}> = [
  { value: 'text', label: '单行文本' },
  { value: 'textarea', label: '多行文本' },
  { value: 'number', label: '数字' },
  { value: 'select', label: '下拉选择' },
  { value: 'date', label: '日期' },
  { value: 'switch', label: '开关' },
];

interface DraftTemplateState {
  code: string;
  name: string;
  category: string;
  description: string;
  slaHours: number;
  sortOrder: number;
  isHot: boolean;
  enabled: boolean;
  hidden: boolean;
  allowSelfSelectCc: boolean;
  timeoutAction: WorkflowTimeoutAction;
  nodes: WorkflowNodeConfig[];
  formSchema: (WorkflowFormFieldConfig & { editorId: string })[];
}

function toDraft(tpl: WorkflowTemplateAdminDTO): DraftTemplateState {
  return {
    code: tpl.code,
    name: tpl.name,
    category: tpl.category,
    description: tpl.description,
    slaHours: tpl.slaHours,
    sortOrder: tpl.sortOrder,
    isHot: tpl.isHot,
    enabled: tpl.enabled,
    hidden: tpl.hidden,
    allowSelfSelectCc: tpl.allowSelfSelectCc,
    timeoutAction: tpl.timeoutAction,
    nodes: tpl.nodes.map((n) => ({
      ...n,
      assignees: n.assignees ? n.assignees.map((a) => ({ ...a })) : [],
      roleIds: n.roleIds ? [...n.roleIds] : [],
      postNames: n.postNames ? [...n.postNames] : [],
      condition: n.condition ? { ...n.condition } : null,
    })),
    formSchema: tpl.formSchema.map((f, index) => ({
      ...f,
      editorId: `${tpl.code}-${index}`,
      options: f.options ? [...f.options] : [],
    })),
  };
}

function defaultNewNodes(): WorkflowNodeConfig[] {
  return [
    { id: 'n-start', label: '开始', role: '系统触发', type: 'START' },
    { id: 'n-submit', label: '提交申请', role: '发起人', type: 'SUBMIT' },
    {
      id: 'n-approve-1',
      label: '部门负责人审批',
      role: '部门主管',
      type: 'APPROVE',
      assigneeType: 'DEPT_LEAD',
      signMode: 'OR',
      slaHours: 24,
    },
    { id: 'n-end', label: '归档结束', role: '系统归档', type: 'END' },
  ];
}

function createFieldItem(type: WorkflowFormFieldConfig['type'], count: number): WorkflowFormFieldConfig {
  const idx = count + 1;
  return {
    key: `field_${idx}`,
    label:
      type === 'text'
        ? `文本项 ${idx}`
        : type === 'textarea'
        ? `说明项 ${idx}`
        : type === 'number'
        ? `数值项 ${idx}`
        : type === 'select'
        ? `选项 ${idx}`
        : type === 'date'
        ? `日期项 ${idx}`
        : `开关项 ${idx}`,
    type,
    required: false,
    placeholder: '',
    options: type === 'select' ? ['选项一', '选项二'] : undefined,
    unit: type === 'number' ? '' : undefined,
  };
}

export const WorkflowConfigStudioPage: React.FC = () => {
  const { pushToast } = useOAStore();
  const [searchParams] = useSearchParams();
  const requestedCode = searchParams.get('code');
  const { width: viewportWidth } = useViewport();
  const isDesktopSplit = viewportWidth >= 1024;
  const { staff } = useStaffDirectory(true);

  const [templates, setTemplates] = useState<WorkflowTemplateAdminDTO[]>([]);
  const [roles, setRoles] = useState<OrgRoleItem[]>([]);
  const [posts, setPosts] = useState<SysPostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // 顶部筛选状态
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'enabled' | 'disabled'>('ALL');
  const [keyword, setKeyword] = useState('');

  // 选中与编辑状态
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [mobileEditorOpen, setMobileEditorOpen] = useState(false);
  const [editorTab, setEditorTab] = useState<'basic' | 'nodes' | 'form'>('nodes');
  const nextFieldId = useRef(0);
  const [draft, setDraft] = useState<DraftTemplateState | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const previewSeq = useRef(0);

  const confirmDraftChange = (next: () => void) => {
    if (saving) return;
    if (dirty) setPendingAction(() => next);
    else next();
  };
  const invalidatePreview = () => {
    ++previewSeq.current;
    setSimResult(null);
    setPreviewError('');
    setSimLoading(false);
  };
  const [saving, setSaving] = useState(false);
  const [busyCode, setBusyCode] = useState<string | null>(null);

  // 新建流程弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newCategory, setNewCategory] = useState('协同办公');
  const [newSlaHours, setNewSlaHours] = useState<number>(24);
  const [newTimeoutAction, setNewTimeoutAction] = useState<WorkflowTimeoutAction>('remind');

  // 审批预览抽屉
  const [simOpen, setSimOpen] = useState(false);
  const [simTargetCode, setSimTargetCode] = useState<string | null>(null);
  const [simInitiatorId, setSimInitiatorId] = useState<string>('');
  const [simAmount, setSimAmount] = useState<number>(120000);
  const [simMarginLow, setSimMarginLow] = useState(false);
  const [simIsAbnormal, setSimIsAbnormal] = useState(false);
  const [simUrgent, setSimUrgent] = useState(false);
  const [simLoading, setSimLoading] = useState(false);
  const [simResult, setSimResult] = useState<PreviewWorkflowRouteResult | null>(null);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const [tplList, roleList, postList] = await Promise.all([
          listAdminWorkflowTemplates(),
          listOrgRoles().catch(() => [] as OrgRoleItem[]),
          listAdminPosts().catch(() => [] as SysPostItem[]),
        ]);
        setTemplates(tplList);
        setLoadFailed(false);
        setRoles(roleList);
        setPosts(postList);
        setSelectedCode((prev) => {
          if (requestedCode && tplList.some((t) => t.code === requestedCode)) return requestedCode;
          if (prev && tplList.some((t) => t.code === prev)) return prev;
          return tplList[0]?.code ?? null;
        });
      } catch (err) {
        setLoadFailed(true);
        pushToast(err instanceof Error ? err.message : '加载流程配置失败', 'error');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [pushToast, requestedCode]
  );

  useEffect(() => {
    void loadData(true);
  }, [loadData]);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.code === selectedCode) ?? null,
    [templates, selectedCode]
  );

  useEffect(() => {
    if (!selectedTemplate) {
      setDraft(null);
      setDirty(false);
      return;
    }
    if (dirty && selectedTemplate.code === draft?.code) return;
    setDraft(toDraft(selectedTemplate));
    setDirty(false);
  }, [selectedTemplate?.code, selectedTemplate?.version]);

  useEffect(() => {
    if (!simInitiatorId && staff.length > 0) {
      setSimInitiatorId(staff[0].id);
    }
  }, [staff, simInitiatorId]);

  const categories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const t of templates) {
      if (t.category) set.add(t.category);
    }
    return Array.from(set);
  }, [templates]);

  const metrics = useMemo(() => {
    const total = templates.length;
    const enabledCount = templates.filter((t) => t.enabled).length;
    const disabledCount = total - enabledCount;
    const runningTotal = templates.reduce((sum, t) => sum + (t.runningCount || 0), 0);
    const instanceTotal = templates.reduce((sum, t) => sum + (t.instanceCount || 0), 0);
    const enabledPct = total > 0 ? Math.round((enabledCount / total) * 100) : 0;
    return { total, enabledCount, disabledCount, runningTotal, instanceTotal, enabledPct };
  }, [templates]);

  const filteredTemplates = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return templates.filter((t) => {
      if (categoryFilter !== 'ALL' && t.category !== categoryFilter) return false;
      if (statusFilter === 'enabled' && !t.enabled) return false;
      if (statusFilter === 'disabled' && t.enabled) return false;
      if (q) {
        return (
          t.name.toLowerCase().includes(q) ||
          t.code.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [templates, categoryFilter, statusFilter, keyword]);

  const updateDraft = (patch: Partial<DraftTemplateState>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    setDirty(true);
  };

  const handleSelectTemplate = (tpl: WorkflowTemplateAdminDTO, openDrawerIfNarrow = true) => {
    const openEditor = () => {
      if (!isDesktopSplit && openDrawerIfNarrow) setMobileEditorOpen(true);
    };
    if (draft?.code === tpl.code) {
      openEditor();
      return;
    }
    confirmDraftChange(() => {
      setSelectedCode(tpl.code);
      setDraft(toDraft(tpl));
      setDirty(false);
      openEditor();
    });
  };

  const handleQuickToggleEnabled = async (tpl: WorkflowTemplateAdminDTO, nextEnabled: boolean) => {
    if (busyCode) return;
    setBusyCode(tpl.code);
    try {
      const updated = await updateAdminWorkflowTemplate(tpl.code, { enabled: nextEnabled });
      setTemplates((prev) => prev.map((item) => (item.code === tpl.code ? updated : item)));
      if (draft?.code === tpl.code) {
        setDraft((prev) => (prev ? { ...prev, enabled: updated.enabled } : prev));
      }
      notifyWorkflowMutated();
      pushToast(nextEnabled ? `已启用「${tpl.name}」` : `已停用「${tpl.name}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '切换状态失败', 'error');
    } finally {
      setBusyCode(null);
    }
  };

  const handleSaveDraft = async () => {
    if (!draft || saving) return;
    if (!draft.name.trim()) {
      pushToast('请填写流程名称', 'warning');
      setEditorTab('basic');
      return;
    }
    const approveNodes = draft.nodes.filter((n) => n.type === 'APPROVE');
    if (approveNodes.length === 0) {
      pushToast('至少需要配置 1 个审批节点', 'warning');
      setEditorTab('nodes');
      return;
    }
    const seenKeys = new Set<string>();
    for (const f of draft.formSchema) {
      const k = f.key.trim();
      if (!k || !f.label.trim()) {
        pushToast('请完整填写表单字段名称与标识', 'warning');
        setEditorTab('form');
        return;
      }
      if (seenKeys.has(k)) {
        pushToast(`表单字段标识「${k}」重复`, 'warning');
        setEditorTab('form');
        return;
      }
      seenKeys.add(k);
    }

    setSaving(true);
    try {
      const updated = await updateAdminWorkflowTemplate(draft.code, {
        name: draft.name.trim(),
        category: draft.category.trim() || '协同办公',
        description: draft.description.trim(),
        slaHours: Math.max(0, draft.slaHours),
        sortOrder: Number(draft.sortOrder) || 100,
        isHot: draft.isHot,
        enabled: draft.enabled,
        hidden: draft.hidden,
        allowSelfSelectCc: draft.allowSelfSelectCc,
        timeoutAction: draft.timeoutAction,
        nodes: draft.nodes,
        formSchema: draft.formSchema.map(({ editorId: _editorId, ...f }) => ({
          ...f,
          key: f.key.trim(),
          label: f.label.trim(),
          placeholder: f.placeholder?.trim() || undefined,
          unit: f.unit?.trim() || undefined,
          options:
            f.type === 'select'
              ? (f.options || []).map((o) => o.trim()).filter(Boolean)
              : undefined,
        })),
      });
      setTemplates((prev) => prev.map((t) => (t.code === updated.code ? updated : t)));
      setDraft(toDraft(updated));
      setDirty(false);
      notifyWorkflowMutated();
      pushToast(`已保存「${updated.name}」v${updated.version}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenCreateModal = () => {
    setNewName('');
    setNewCode(`wf_custom_${Date.now().toString(36).slice(-4)}`);
    setNewCategory(categoryFilter !== 'ALL' ? categoryFilter : '协同办公');
    setNewSlaHours(24);
    setNewTimeoutAction('remind');
    setCreateOpen(true);
  };

  const handleCreateTemplate = async () => {
    if (creating) return;
    if (!newName.trim() || !newCode.trim()) {
      pushToast('请填写流程名称与编码', 'warning');
      return;
    }
    setCreating(true);
    try {
      const created = await createAdminWorkflowTemplate({
        code: newCode.trim(),
        name: newName.trim(),
        category: newCategory,
        slaHours: Math.max(0, newSlaHours),
        timeoutAction: newTimeoutAction,
        enabled: true,
        hidden: false,
        allowSelfSelectCc: true,
        nodes: defaultNewNodes(),
        formSchema: [],
      });
      setTemplates((prev) => [created, ...prev]);
      setSelectedCode(created.code);
      setDraft(toDraft(created));
      setDirty(false);
      setEditorTab('nodes');
      setCreateOpen(false);
      if (!isDesktopSplit) setMobileEditorOpen(true);
      notifyWorkflowMutated();
      pushToast(`已创建流程「${created.name}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '创建失败', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleCloneTemplate = async (tpl: WorkflowTemplateAdminDTO) => {
    if (busyCode) return;
    setBusyCode(tpl.code);
    try {
      const cloned = await cloneAdminWorkflowTemplate(tpl.code);
      setTemplates((prev) => [cloned, ...prev]);
      setSelectedCode(cloned.code);
      setDraft(toDraft(cloned));
      setDirty(false);
      if (!isDesktopSplit) setMobileEditorOpen(true);
      notifyWorkflowMutated();
      pushToast(`已复制为「${cloned.name}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '复制失败', 'error');
    } finally {
      setBusyCode(null);
    }
  };

  const handleDeleteTemplate = async (tpl: WorkflowTemplateAdminDTO) => {
    if (busyCode) return;
    setBusyCode(tpl.code);
    try {
      await deleteAdminWorkflowTemplate(tpl.code);
      const remaining = templates.filter((item) => item.code !== tpl.code);
      setTemplates(remaining);
      if (selectedCode === tpl.code) {
        setSelectedCode(remaining[0]?.code ?? null);
        setMobileEditorOpen(false);
      }
      notifyWorkflowMutated();
      pushToast(`已删除「${tpl.name}」`, 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '删除失败', 'error');
    } finally {
      setBusyCode(null);
    }
  };

  const runSimulation = useCallback(
    async (
      code: string,
      initiatorId: string,
      amount: number,
      marginBelowRedline: boolean,
      urgent: boolean,
      draftNodes?: WorkflowNodeConfig[],
      isAbnormal = false
    ) => {
      if (!code || !initiatorId) return;
      const request = ++previewSeq.current;
      setSimLoading(true);
      setPreviewError('');
      setSimResult(null);
      try {
        const res = await previewWorkflowRoute(
          code,
          { initiatorId, amount, marginBelowRedline, isAbnormal, urgent },
          draftNodes
        );
        if (request === previewSeq.current) setSimResult(res);
      } catch (err) {
        if (request !== previewSeq.current) return;
        setPreviewError(err instanceof Error ? err.message : '审批预览失败');
      } finally {
        if (request === previewSeq.current) setSimLoading(false);
      }
    },
    [pushToast]
  );

  const openSimulationDrawer = (tpl: WorkflowTemplateAdminDTO) => {
    setSimTargetCode(tpl.code);
    invalidatePreview();
    setSimOpen(true);
    const defaultInit = simInitiatorId || staff[0]?.id || 'user:admin';
    if (!simInitiatorId) setSimInitiatorId(defaultInit);
    const nodesForMock = draft?.code === tpl.code ? draft.nodes : tpl.nodes;
    void runSimulation(tpl.code, defaultInit, simAmount, simMarginLow, simUrgent, nodesForMock, simIsAbnormal);
  };

  const simTargetTemplate = useMemo(
    () => templates.find((t) => t.code === simTargetCode) ?? selectedTemplate,
    [templates, simTargetCode, selectedTemplate]
  );

  // 表单字段增删改排
  const handleAddField = (type: WorkflowFormFieldConfig['type']) => {
    if (!draft) return;
    updateDraft({
      formSchema: [
        ...draft.formSchema,
        { ...createFieldItem(type, draft.formSchema.length), editorId: `new:${++nextFieldId.current}` },
      ],
    });
  };

  const handleUpdateField = (idx: number, patch: Partial<WorkflowFormFieldConfig>) => {
    if (!draft) return;
    const next = draft.formSchema.map((f, i) => (i === idx ? { ...f, ...patch } : f));
    updateDraft({ formSchema: next });
  };

  const handleMoveField = (idx: number, delta: -1 | 1) => {
    if (!draft) return;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= draft.formSchema.length) return;
    const next = [...draft.formSchema];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    updateDraft({ formSchema: next });
  };

  const handleDeleteField = (idx: number) => {
    if (!draft) return;
    updateDraft({ formSchema: draft.formSchema.filter((_, i) => i !== idx) });
  };

  const staffSelectOptions = useMemo(
    () =>
      staff.map((emp) => ({
        value: emp.id,
        label: emp.name,
        dept: emp.deptName,
        title: emp.title,
        searchText: `${emp.name} ${emp.username} ${emp.deptName} ${emp.title}`,
      })),
    [staff]
  );

  const renderStudioEditor = () => {
    if (!selectedTemplate || !draft) {
      return (
        <div className="flex min-h-[420px] items-center justify-center rounded-xl border border-[#DCE4F0] bg-white">
          <EmptyState
            icon={<GitBranch className="h-5 w-5" />}
            title="选择左侧流程模板开始配置"
            action={
              <button type="button" onClick={() => confirmDraftChange(handleOpenCreateModal)} className="oa-btn-brand h-8 text-xs">
                <Plus className="h-3.5 w-3.5" />
                新建流程
              </button>
            }
          />
        </div>
      );
    }

    const canDelete = !selectedTemplate.isBuiltin && (selectedTemplate.runningCount || 0) === 0;

    return (
      <div className="overflow-hidden rounded-xl border border-[#DCE4F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:flex lg:h-full lg:flex-col">
        {/* 编辑器单行紧凑顶条 */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EDF2F7] bg-[#FAFBFD] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-bold text-slate-900">{draft.name || selectedTemplate.name}</span>
            <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#1D46B8]">
              v{selectedTemplate.version}
            </span>
            <span className="hidden shrink-0 font-mono text-[11px] text-slate-400 sm:inline">
              {selectedTemplate.code}
            </span>
            {dirty && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200">
                <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" />
                未保存
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => openSimulationDrawer(selectedTemplate)}
              className="oa-btn-ghost h-8 px-2.5 text-xs"
            >
              <Play className="h-3.5 w-3.5 text-[#2356D8]" />
              审批预览
            </button>
            <button
              type="button"
              disabled={busyCode === selectedTemplate.code}
              onClick={() => confirmDraftChange(() => void handleCloneTemplate(selectedTemplate))}
              className="oa-btn-ghost h-8 px-2.5 text-xs"
            >
              <Copy className="h-3.5 w-3.5" />
              复制
            </button>
            {!selectedTemplate.isBuiltin && (
              <Popconfirm
                title={`删除「${selectedTemplate.name}」？`}
                okText="删除"
                cancelText="取消"
                okButtonProps={{ danger: true }}
                disabled={!canDelete}
                onConfirm={() => void handleDeleteTemplate(selectedTemplate)}
              >
                <Tooltip title={canDelete ? '删除流程' : '存在运行中实例，无法删除'}>
                  <button
                    type="button"
                    disabled={!canDelete || busyCode === selectedTemplate.code}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 text-xs font-medium text-[#BE123C] transition hover:bg-rose-100/70 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除
                  </button>
                </Tooltip>
              </Popconfirm>
            )}
            {dirty && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setDraft(toDraft(selectedTemplate));
                  setDirty(false);
                }}
                className="oa-btn-ghost h-8 px-2.5 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                还原
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveDraft()}
              className="oa-btn-brand h-8 px-3.5 text-xs"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              保存配置
            </button>
          </div>
        </div>

        {/* 三分栏 SegmentedTabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] px-4 py-2.5 sm:px-5">
          <SegmentedTabs
            layoutId="wf-studio-editor-tab"
            value={editorTab}
            onChange={(val) => setEditorTab(val as 'basic' | 'nodes' | 'form')}
            options={[
              {
                value: 'basic',
                label: '基础与超时',
                icon: <Settings2 className="h-3.5 w-3.5" />,
              },
              {
                value: 'nodes',
                label: '审批节点',
                count: draft.nodes.filter((n) => n.type === 'APPROVE' || n.type === 'CC').length,
                icon: <GitBranch className="h-3.5 w-3.5" />,
              },
              {
                value: 'form',
                label: '表单字段',
                count: draft.formSchema.length,
                icon: <FileSpreadsheet className="h-3.5 w-3.5" />,
              },
            ]}
          />
          {selectedTemplate.updatedAt && (
            <span className="text-[11px] tabular-nums text-slate-400">
              更新于 {selectedTemplate.updatedAt}
              {selectedTemplate.updatedBy ? ` · ${selectedTemplate.updatedBy}` : ''}
            </span>
          )}
        </div>

        {/* Tab 内容区 */}
        <div className="p-4 sm:p-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <AnimatePresence mode="wait" initial={false}>
            {editorTab === 'basic' && (
              <motion.div
                key="tab-basic"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14 }}
                className="space-y-5 text-xs"
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-600">流程名称 *</label>
                    <input
                      aria-label="流程名称" aria-required="true"
                    value={draft.name}
                      onChange={(e) => updateDraft({ name: e.target.value })}
                      className="oa-input h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-600">业务分类</label>
                    <Select
                      className="w-full"
                      showSearch
                      value={draft.category}
                      onChange={(val) => updateDraft({ category: val })}
                      options={categories.map((c) => ({ value: c, label: c }))}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-600">审批时限（小时，0 沿用系统设置）</label>
                    <InputNumber
                      className="w-full"
                      min={0}
                      precision={0}
                      max={720}
                      value={draft.slaHours}
                      onChange={(val) => updateDraft({ slaHours: typeof val === 'number' ? val : 24 })}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-600">超时策略</label>
                    <Select
                      className="w-full"
                      value={draft.timeoutAction}
                      onChange={(val: WorkflowTimeoutAction) => updateDraft({ timeoutAction: val })}
                      options={TIMEOUT_ACTION_OPTIONS}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-600">展示排序</label>
                    <InputNumber
                      className="w-full"
                      min={1}
                      max={9999}
                      value={draft.sortOrder}
                      onChange={(val) => updateDraft({ sortOrder: typeof val === 'number' ? val : 100 })}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-600">流程编码</label>
                    <input
                      value={draft.code}
                      disabled
                      className="oa-input h-9 bg-[#F8FAFC] font-mono text-xs text-slate-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">适用说明</label>
                  <textarea
                    rows={2}
                    value={draft.description}
                    onChange={(e) => updateDraft({ description: e.target.value })}
                    placeholder="简短说明适用场景（选填）"
                    className="oa-input text-xs"
                  />
                </div>

                <div className="divide-y divide-[#EDF2F7] border-y border-[#EDF2F7]">
                  <div className="flex items-center justify-between gap-4 py-3">
                    <span className="font-medium text-slate-800">启用流程模板</span>
                    <Switch
                      checked={draft.enabled}
                      onChange={(checked) => updateDraft({ enabled: checked })}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 py-3">
                    <span className="font-medium text-slate-800">在发起流程页展示</span>
                    <Switch
                      checked={!draft.hidden}
                      onChange={(checked) => updateDraft({ hidden: !checked })}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 py-3">
                    <span className="font-medium text-slate-800">允许发起人自选抄送人</span>
                    <Switch
                      checked={draft.allowSelfSelectCc}
                      onChange={(checked) => updateDraft({ allowSelfSelectCc: checked })}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 py-3">
                    <span className="font-medium text-slate-800">标记为常用高频流程</span>
                    <Switch
                      checked={draft.isHot}
                      onChange={(checked) => updateDraft({ isHot: checked })}
                    />
                  </div>
                </div>
              </motion.div>
            )}

            {editorTab === 'nodes' && (
              <motion.div
                key="tab-nodes"
                className="xl:h-full"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14 }}
              >
                <WorkflowNodeEditor
                  key={draft.code}
                  nodes={draft.nodes}
                  onChange={(nextNodes) => updateDraft({ nodes: nextNodes })}
                  staff={staff}
                  roles={roles}
                  posts={posts}
                  onNotify={pushToast}
                />
              </motion.div>
            )}

            {editorTab === 'form' && (
              <motion.div
                key="tab-form"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14 }}
                className="space-y-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {FIELD_TYPE_OPTIONS.map((ft) => (
                      <button
                        key={ft.value}
                        type="button"
                        onClick={() => handleAddField(ft.value)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#D8E1EE] bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:border-[#93B4FD] hover:bg-[#F5F8FF] hover:text-[#1D46B8]"
                      >
                        <Plus className="h-3 w-3 text-[#2356D8]" />
                        {ft.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] tabular-nums text-slate-400">
                    共 {draft.formSchema.length} 个字段
                  </span>
                </div>

                {draft.formSchema.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] py-10">
                    <EmptyState
                      icon={<SlidersHorizontal className="h-5 w-5" />}
                      title="暂无自定义表单字段"
                      action={
                        <button
                          type="button"
                          onClick={() => handleAddField('text')}
                          className="oa-btn-brand h-8 text-xs"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          添加第一个字段
                        </button>
                      }
                    />
                  </div>
                ) : (
                  <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0]">
                    <AnimatePresence initial={false}>
                    {draft.formSchema.map((field, idx) => {
                      const trimmedKey = field.key.trim();
                      const keyDup =
                        Boolean(trimmedKey) &&
                        draft.formSchema.filter((f) => f.key.trim() === trimmedKey).length > 1;
                      const keyEmpty = !trimmedKey;
                      const labelEmpty = !field.label.trim();
                      return (
                      <motion.div
                        key={field.editorId}
                        layout="position"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        className="space-y-2.5 bg-white p-3.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-[#EEF3FF] font-mono text-[10.5px] font-bold tabular-nums text-[#1D46B8]">
                              {idx + 1}
                            </span>
                            <span className="font-semibold text-slate-900">
                              {field.label || '未命名字段'}
                            </span>
                            {field.required && (
                              <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#DC2626]">
                                必填
                              </span>
                            )}
                            {keyDup && (
                              <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200">
                                标识重复
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <label className="mr-1.5 inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600">
                              <span>必填</span>
                              <Switch
                                size="small"
                                checked={Boolean(field.required)}
                                onChange={(checked) => handleUpdateField(idx, { required: checked })}
                              />
                            </label>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMoveField(idx, -1)}
                              title="上移"
                              aria-label="上移字段"
                              className="rounded p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 active:scale-95 disabled:opacity-30"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === draft.formSchema.length - 1}
                              onClick={() => handleMoveField(idx, 1)}
                              title="下移"
                              aria-label="下移字段"
                              className="rounded p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 active:scale-95 disabled:opacity-30"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteField(idx)}
                              title="删除字段"
                              aria-label="删除字段"
                              className="rounded p-1 text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626] active:scale-95"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 2xl:grid-cols-4">
                          <div>
                            <span className="mb-1 block text-[11px] text-slate-400">字段标题 *</span>
                            <input
                              aria-label={`字段 ${idx + 1} 名称`}
                              value={field.label}
                              onChange={(e) => handleUpdateField(idx, { label: e.target.value })}
                              className={`oa-input h-8 text-xs ${labelEmpty ? 'oa-input-error' : ''}`}
                              placeholder="如：出差天数"
                            />
                          </div>
                          <div>
                            <span className="mb-1 block text-[11px] text-slate-400">字段标识 (key) *</span>
                            <input
                              aria-label={`字段 ${idx + 1} 标识`}
                              value={field.key}
                              onChange={(e) => handleUpdateField(idx, { key: e.target.value })}
                              className={`oa-input h-8 font-mono text-xs ${keyEmpty || keyDup ? 'oa-input-error' : ''}`}
                              placeholder="tripDays"
                            />
                          </div>
                          <div>
                            <span className="mb-1 block text-[11px] text-slate-400">控件类型</span>
                            <Select
                              size="middle"
                              className="w-full"
                              value={field.type}
                              onChange={(val: WorkflowFormFieldConfig['type']) =>
                                handleUpdateField(idx, {
                                  type: val,
                                  options:
                                    val === 'select'
                                      ? field.options && field.options.length > 0
                                        ? field.options
                                        : ['选项一', '选项二']
                                      : undefined,
                                })
                              }
                              options={FIELD_TYPE_OPTIONS}
                            />
                          </div>
                          <div>
                            <span className="mb-1 block text-[11px] text-slate-400">
                              {field.type === 'number' ? '单位 / 占位提示' : '占位提示'}
                            </span>
                            {field.type === 'number' ? (
                              <div className="grid grid-cols-2 gap-1.5">
                                <input
                                  value={field.unit || ''}
                                  onChange={(e) => handleUpdateField(idx, { unit: e.target.value })}
                                  className="oa-input h-8 text-xs"
                                  placeholder="单位"
                                />
                                <input
                                  value={field.placeholder || ''}
                                  onChange={(e) => handleUpdateField(idx, { placeholder: e.target.value })}
                                  className="oa-input h-8 text-xs"
                                  placeholder="提示"
                                />
                              </div>
                            ) : (
                              <input
                                value={field.placeholder || ''}
                                onChange={(e) => handleUpdateField(idx, { placeholder: e.target.value })}
                                className="oa-input h-8 text-xs"
                                placeholder="选填"
                              />
                            )}
                          </div>
                        </div>

                        {field.type === 'select' && (
                          <div>
                            <span className="mb-1 block text-[11px] text-slate-400">
                              下拉选项（回车添加）
                            </span>
                            <Select
                              mode="tags"
                              className="w-full"
                              placeholder="输入选项后按回车"
                              value={field.options || []}
                              onChange={(opts: string[]) => handleUpdateField(idx, { options: opts })}
                            />
                          </div>
                        )}
                      </motion.div>
                      );
                    })}
                    </AnimatePresence>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <PageShell>
        <PageSkeleton variant="table" />
      </PageShell>
    );
  }

  return (
    <PageShell className="h-full overflow-y-auto lg:flex lg:flex-col">
      {loadFailed && (
        <div role="alert" className="flex items-center justify-between gap-2 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          {templates.length ? '刷新失败，当前显示上次加载的流程' : '流程加载失败'}
          <button type="button" disabled={refreshing} onClick={() => void loadData(false)} className="oa-btn-ghost h-8 px-3">重试</button>
        </div>
      )}
      <MetricBand cols={4}>
        <MetricTile
          label="流程模板"
          value={metrics.total}
          unit="个"
          icon={<Layers className="h-3.5 w-3.5" />}
          tone="brand"
          active={statusFilter === 'ALL'}
          onClick={() => setStatusFilter('ALL')}
        />
        <MetricTile
          label="已启用"
          value={metrics.enabledCount}
          unit="个"
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={metrics.enabledPct}
          active={statusFilter === 'enabled'}
          onClick={() => setStatusFilter((prev) => (prev === 'enabled' ? 'ALL' : 'enabled'))}
        />
        <MetricTile
          label="已停用"
          value={metrics.disabledCount}
          unit="个"
          icon={<XCircle className="h-3.5 w-3.5" />}
          tone="slate"
          active={statusFilter === 'disabled'}
          onClick={() => setStatusFilter((prev) => (prev === 'disabled' ? 'ALL' : 'disabled'))}
        />
        <MetricTile
          label="运行中实例"
          value={metrics.runningTotal}
          unit="条"
          subLabel={`累计实例 ${metrics.instanceTotal} 条`}
          icon={<Activity className="h-3.5 w-3.5" />}
          tone="amber"
        />
      </MetricBand>

      {/* 单行筛选与操作工具条 */}
      <FilterToolbar>
        <div className="flex flex-wrap items-center justify-between gap-2.5 lg:flex-nowrap">
          <div className="flex min-w-0 flex-wrap items-center gap-2 lg:flex-nowrap">
            <Select
              size="middle"
              className="w-36 shrink-0"
              value={categoryFilter}
              onChange={setCategoryFilter}
              options={[
                { value: 'ALL', label: `全部分类 (${templates.length})` },
                ...categories.map((cat) => ({
                  value: cat,
                  label: `${cat} (${templates.filter((t) => t.category === cat).length})`,
                })),
              ]}
            />
            <SegmentedTabs
              layoutId="wf-studio-status-filter"
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as 'ALL' | 'enabled' | 'disabled')}
              options={[
                { value: 'ALL', label: '全部', count: templates.length },
                { value: 'enabled', label: '启用', count: metrics.enabledCount },
                { value: 'disabled', label: '停用', count: metrics.disabledCount },
              ]}
            />
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-nowrap">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜索流程名称或编码"
              widthClass="w-44 sm:w-52"
            />
            <button
              type="button"
              disabled={refreshing || saving}
              onClick={() => void loadData(false)}
              className="oa-btn-refresh h-8 w-8 p-0"
              title="刷新"
            >
              <DuoOrbitRefreshIcon spinning={refreshing} className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => confirmDraftChange(handleOpenCreateModal)}
              className="oa-btn-create h-8 text-xs"
            >
              <span className="oa-btn-orb">
                <DuoPlusStarIcon className="h-3 w-3" />
              </span>
              新建流程
            </button>
          </div>
        </div>
      </FilterToolbar>

      {/* 主工作区：桌面双栏（左目录 + 右配置画布），窄屏列表 + 抽屉编辑 */}
      <div className="grid grid-cols-1 gap-4 px-3 py-3 sm:px-4 sm:py-4 lg:min-h-[420px] lg:flex-1 lg:grid-cols-12 lg:grid-rows-1 lg:px-6">
        {/* 左侧模板目录 */}
        <div className="lg:col-span-4 xl:col-span-4">
          <div className="overflow-hidden rounded-xl border border-[#DCE4F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:flex lg:h-full lg:flex-col">
            <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-slate-800">流程目录</span>
              <span className="tabular-nums text-slate-400">
                {filteredTemplates.length} / {templates.length}
              </span>
            </div>

            {filteredTemplates.length === 0 ? (
              <EmptyState
                icon={<FileCode2 className="h-5 w-5" />}
                title="没有匹配的流程模板"
                action={
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryFilter('ALL');
                      setStatusFilter('ALL');
                      setKeyword('');
                    }}
                    className="oa-btn-ghost h-8 text-xs"
                  >
                    清空筛选
                  </button>
                }
              />
            ) : (
              <div className="min-h-0 divide-y divide-[#EDF2F7] overflow-y-auto">
                {filteredTemplates.map((tpl) => {
                  const active = tpl.code === selectedCode;
                  const approveNodeCount = tpl.nodes.filter((n) => n.type === 'APPROVE').length;
                  const ccNodeCount = tpl.nodes.filter((n) => n.type === 'CC').length;
                  const canDelete = !tpl.isBuiltin && (tpl.runningCount || 0) === 0;

                  return (
                    <div
                      key={tpl.code}
                    tabIndex={0}
                    aria-current={active ? 'true' : undefined}
                    onKeyDown={(event) => {
                      if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                        event.preventDefault();
                        handleSelectTemplate(tpl, true);
                      }
                    }}
                    onClick={() => handleSelectTemplate(tpl, true)}
                    className={`group relative cursor-pointer px-3.5 py-3 transition-colors ${
                        active ? 'bg-[#EEF3FF]/60' : 'bg-white hover:bg-[#F8FAFC]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="wf-studio-selected-bar"
                          transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                          aria-hidden="true"
                          className="absolute inset-y-0 left-0 w-[3px] bg-[#2356D8]"
                        />
                      )}

                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`truncate text-[13px] font-semibold ${
                                tpl.enabled ? 'text-slate-900' : 'text-slate-400 line-through'
                              }`}
                            >
                              {tpl.name}
                            </span>
                            <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                              v{tpl.version}
                            </span>
                            {!tpl.isBuiltin && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-[#4338CA]">
                                自定义
                              </span>
                            )}
                            {tpl.hidden && (
                              <Tooltip title="发起页已隐藏">
                                <span className="inline-flex items-center text-slate-400">
                                  <EyeOff className="h-3 w-3" />
                                </span>
                              </Tooltip>
                            )}
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums text-slate-500">
                            <span className="font-mono text-[10.5px] text-slate-400">{tpl.code}</span>
                            <span>·</span>
                            <span>{tpl.category}</span>
                            <span>·</span>
                            <span>
                              {approveNodeCount}审{ccNodeCount > 0 ? `/${ccNodeCount}抄` : ''}
                            </span>
                            <span>·</span>
                            <span>{tpl.slaHours > 0 ? tpl.slaHours + 'h' : '系统默认'}</span>
                            {(tpl.runningCount || 0) > 0 && (
                              <>
                                <span>·</span>
                                <span className="font-semibold text-[#D97706]">
                                  {tpl.runningCount} 在途
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div
                          className="flex shrink-0 items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Switch
                            size="small"
                            loading={busyCode === tpl.code}
                            aria-label={`启用${tpl.name}`}
                          disabled={Boolean(busyCode || saving)}
                          checked={tpl.enabled}
                            onChange={(checked) => void handleQuickToggleEnabled(tpl, checked)}
                          />
                        </div>
                      </div>

                      {/* 快捷操作行 */}
                      <div
                        className="mt-2 flex items-center justify-between gap-2 text-[11px]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-2">
                          {!isDesktopSplit && (
                            <button
                              type="button"
                              onClick={() => handleSelectTemplate(tpl, true)}
                              className="font-semibold text-[#2356D8] hover:underline"
                            >
                              编辑配置
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openSimulationDrawer(tpl)}
                            className="inline-flex items-center gap-1 text-slate-500 transition hover:text-[#2356D8]"
                          >
                            <Play className="h-3 w-3" />
                            预览
                          </button>
                          <button
                            type="button"
                            disabled={busyCode === tpl.code}
                            onClick={() => confirmDraftChange(() => void handleCloneTemplate(tpl))}
                            className="inline-flex items-center gap-1 text-slate-500 transition hover:text-[#2356D8]"
                          >
                            <Copy className="h-3 w-3" />
                            复制
                          </button>
                        </div>

                        {!tpl.isBuiltin && (
                          <Popconfirm
                            title={`删除「${tpl.name}」？`}
                            okText="删除"
                            cancelText="取消"
                            okButtonProps={{ danger: true }}
                            disabled={!canDelete}
                            onConfirm={() => void handleDeleteTemplate(tpl)}
                          >
                            <button
                              type="button"
                              disabled={!canDelete || busyCode === tpl.code}
                              className="inline-flex items-center gap-1 text-slate-400 transition hover:text-[#DC2626] disabled:opacity-35"
                            >
                              <Trash2 className="h-3 w-3" />
                              删除
                            </button>
                          </Popconfirm>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* 右侧桌面端内嵌配置画布 */}
        {isDesktopSplit && <div className="lg:col-span-8 xl:col-span-8">{renderStudioEditor()}</div>}
      </div>

      {/* 手机/平板端配置抽屉 */}
      {!isDesktopSplit && (
        <Drawer
          open={mobileEditorOpen && Boolean(selectedTemplate)}
          onClose={() => !saving && setMobileEditorOpen(false)}
          title={draft?.name || selectedTemplate?.name || '流程配置'}
          subtitle={selectedTemplate ? `${selectedTemplate.code} · v${selectedTemplate.version}` : ''}
          widthClass="max-w-3xl"
          bodyClassName="!p-3"
        >
          {renderStudioEditor()}
        </Drawer>
      )}

      {/* 新建流程弹窗 */}
      <Modal
        open={createOpen}
        onClose={() => !creating && setCreateOpen(false)}
        title="新建流程模板"
        icon={<GitBranch className="h-4 w-4" />}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              disabled={creating}
              onClick={() => setCreateOpen(false)}
              className="oa-btn-ghost h-8 text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={creating || !newName.trim() || !newCode.trim()}
              onClick={() => void handleCreateTemplate()}
              className="oa-btn-brand h-8 text-xs"
            >
              {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              创建并配置节点
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-700">流程名称 *</label>
            <input
              autoFocus
              aria-label="流程名称" aria-required="true"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newName.trim() && newCode.trim()) {
                  e.preventDefault();
                  void handleCreateTemplate();
                }
              }}
              placeholder="如：固定资产申购审批"
              className="oa-input h-9 text-xs"
            />
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-medium text-slate-700">流程编码 *</label>
              <input
                aria-label="流程编码" aria-required="true"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newName.trim() && newCode.trim()) {
                    e.preventDefault();
                    void handleCreateTemplate();
                  }
                }}
                placeholder="wf_asset_buy"
                className="oa-input h-9 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-700">业务分类</label>
              <Select
                className="w-full"
                showSearch
                value={newCategory}
                onChange={setNewCategory}
                options={categories.map((c) => ({ value: c, label: c }))}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-medium text-slate-700">审批时限（小时，0 沿用系统设置）</label>
              <InputNumber
                className="w-full"
                min={0}
                precision={0}
                max={720}
                value={newSlaHours}
                onChange={(val) => setNewSlaHours(typeof val === 'number' ? val : 24)}
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-700">超时策略</label>
              <Select
                className="w-full"
                value={newTimeoutAction}
                onChange={setNewTimeoutAction}
                options={TIMEOUT_ACTION_OPTIONS}
              />
            </div>
          </div>
        </div>
      </Modal>

      {/* 审批预览抽屉 */}
      <Drawer
        open={simOpen}
        onClose={() => { invalidatePreview(); setSimOpen(false); }}
        title={simTargetTemplate ? `审批预览 · ${simTargetTemplate.name}` : '审批预览'}
        subtitle={simTargetTemplate ? `${simTargetTemplate.code} · v${simTargetTemplate.version}` : ''}
        tone="brand"
        widthClass="max-w-xl"
      >
        <div className="space-y-4 text-xs">
          {API_MODE === 'remote' && dirty && simTargetTemplate?.code === draft?.code && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-[#B45309]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>预览使用已保存的版本。</span>
            </div>
          )}

          <DrawerSection title="申请条件" icon={<SlidersHorizontal className="h-3.5 w-3.5" />} tone="brand">
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-600">发起人</label>
                  <Select
                    showSearch
                    className="w-full"
                    placeholder="选择发起员工"
                    optionFilterProp="searchText"
                    value={simInitiatorId || undefined}
                    onChange={(next) => { setSimInitiatorId(next); invalidatePreview(); }}
                    options={staffSelectOptions}
                    optionRender={(ori) => {
                      const data = ori.data as (typeof staffSelectOptions)[number];
                      return (
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900">{data.label}</span>
                          <span className="text-[10.5px] text-slate-400">
                            {data.dept} · {data.title}
                          </span>
                        </div>
                      );
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">申请金额（元）</label>
                  <InputNumber
                    className="w-full"
                    min={0}
                    step={50000}
                    prefix="¥"
                    value={simAmount}
                    onChange={(val) => { setSimAmount(typeof val === 'number' ? val : 0); invalidatePreview(); }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
                    <Switch size="small" checked={simMarginLow} onChange={(next) => { setSimMarginLow(next); invalidatePreview(); }} />
                    <span>毛利低于红线</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
                    <Switch size="small" checked={simIsAbnormal} onChange={(next) => { setSimIsAbnormal(next); invalidatePreview(); }} />
                    <span>异常合同</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
                    <Switch size="small" checked={simUrgent} onChange={(next) => { setSimUrgent(next); invalidatePreview(); }} />
                    <span>紧急单</span>
                  </label>
                </div>

                <button
                  type="button"
                  disabled={simLoading || !simTargetTemplate || !simInitiatorId}
                  onClick={() =>
                    simTargetTemplate &&
                    void runSimulation(
                      simTargetTemplate.code,
                      simInitiatorId,
                      simAmount,
                      simMarginLow,
                      simUrgent,
                      draft?.code === simTargetTemplate.code ? draft.nodes : simTargetTemplate.nodes,
                      simIsAbnormal
                    )
                  }
                  className="oa-btn-brand h-8 px-3.5 text-xs"
                >
                  {simLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  预览审批流程
                </button>
              </div>
            </div>
          </DrawerSection>

          <DrawerSection
            title="命中路径"
            icon={<GitBranch className="h-3.5 w-3.5" />}
            tone="emerald"
            noPadding
            extra={
              simResult && (
                <div className="flex items-center gap-1.5 text-[11px] tabular-nums">
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                    <CheckCircle2 className="h-3 w-3" />
                    命中 {simResult.matchedNodes.filter((n) => !n.skipped && (n.type === 'APPROVE' || n.type === 'CC')).length}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-500">
                    <SkipForward className="h-3 w-3" />
                    跳过 {simResult.matchedNodes.filter((n) => n.skipped).length}
                  </span>
                </div>
              )
            }
          >
            {simLoading ? (
              <div className="divide-y divide-[#EDF2F7]">
                {[1, 2, 3].map((step) => (
                  <div key={step} className="flex items-start gap-3 px-4 py-3.5">
                    <span className="oa-skeleton mt-0.5 h-6 w-6 shrink-0 rounded-full" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="oa-skeleton h-3.5 w-32 rounded" />
                        <span className="oa-skeleton h-4 w-12 rounded-full" />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="oa-skeleton h-5 w-20 rounded-full" />
                        <span className="oa-skeleton h-5 w-16 rounded-full" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : !simResult || simResult.matchedNodes.length === 0 ? (
              <div className="px-4 py-10 text-center text-slate-400">
                <span role={previewError ? 'alert' : 'status'} className={previewError ? 'text-[#DC2626]' : 'text-slate-500'}>
                {previewError || (simResult ? '当前条件下没有匹配的节点' : '请预览审批流程')}
              </span>
              </div>
            ) : (
              <div className="divide-y divide-[#EDF2F7]">
                {simResult.matchedNodes.map((node, idx) => {
                  const isFixed = node.type === 'START' || node.type === 'SUBMIT' || node.type === 'END';
                  const isCc = node.type === 'CC';

                  return (
                    <motion.div
                      key={`${node.index}-${node.label}`}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.16, delay: idx * 0.025, ease: [0.22, 1, 0.36, 1] }}
                      className={`flex items-start gap-3 px-4 py-3 transition-colors ${
                        node.skipped
                          ? 'bg-[#FAFBFD] opacity-75'
                          : isFixed
                          ? 'bg-[#F8FAFC]/70'
                          : isCc
                          ? 'bg-white shadow-[inset_3px_0_0_#0E7490]'
                          : 'bg-white shadow-[inset_3px_0_0_#0F8A5F]'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10.5px] font-bold tabular-nums ${
                          node.skipped
                            ? 'border border-dashed border-slate-300 bg-white text-slate-400'
                            : isFixed
                            ? 'bg-[#EEF3FF] text-[#1D46B8]'
                            : isCc
                            ? 'bg-[#0E7490] text-white'
                            : 'bg-[#0F8A5F] text-white'
                        }`}
                      >
                        {node.skipped ? (
                          <X className="h-3 w-3" />
                        ) : isCc ? (
                          <Mail className="h-3 w-3" />
                        ) : isFixed ? (
                          idx + 1
                        ) : (
                          <UserCheck className="h-3 w-3" />
                        )}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-xs font-semibold ${
                                node.skipped ? 'text-slate-400 line-through' : 'text-slate-900'
                              }`}
                            >
                              {node.label}
                            </span>
                            {node.type === 'APPROVE' && node.signMode && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                {node.signMode === 'OR' ? '或签' : '会签'}
                              </span>
                            )}
                          </div>

                          {node.skipped ? (
                            <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-500">
                              <SkipForward className="h-2.5 w-2.5" />
                              已跳过
                            </span>
                          ) : !isFixed ? (
                            <span
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${
                                isCc
                                  ? 'bg-cyan-50 text-[#0E7490] ring-1 ring-inset ring-cyan-200/80'
                                  : 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80'
                              }`}
                            >
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              {isCc ? '命中抄送' : '命中审批'}
                            </span>
                          ) : null}
                        </div>

                        {node.skipped && node.skipReason && (
                          <div className="mt-1 text-[11px] text-[#B45309]">{node.skipReason}</div>
                        )}

                        {!node.skipped && node.resolvedAssignees.length > 0 && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {node.resolvedAssignees.map((person) => (
                              <span
                                key={`${person.id}-${person.name}`}
                                className="inline-flex items-center gap-1 rounded-full bg-[#F3F6FA] py-0.5 pl-1 pr-2 text-[11px] font-medium text-slate-700"
                              >
                                <AvatarChip name={person.name} size="sm" />
                                <span>{person.name}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </DrawerSection>
        </div>
      </Drawer>
      <Modal
        open={Boolean(pendingAction)}
        title="放弃未保存的修改？"
        tone="amber"
        maxWidthClass="max-w-md"
        onClose={() => setPendingAction(null)}
        footer={
          <>
            <button type="button" className="oa-btn-ghost text-xs" autoFocus onClick={() => setPendingAction(null)}>继续编辑</button>
            <button type="button" className="oa-btn-destroy text-xs" onClick={() => {
              setPendingAction(null);
              pendingAction?.();
            }}>放弃并继续</button>
          </>
        }
      >
        <p className="break-words text-sm text-slate-700">「{draft?.name}」有未保存的修改。</p>
      </Modal>
    </PageShell>
  );
};
