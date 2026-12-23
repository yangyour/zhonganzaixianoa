import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BRAND_CONFIG } from '@/config/brand';
import {
  INITIAL_CUSTOMERS,
  INITIAL_DAILY_REPORTS,
  INITIAL_INFO_ARTICLES,
  INITIAL_PROJECTS,
  type DailyReportRow,
} from '@/mock/businessData';
import { INITIAL_CHANNELS } from '@/mock/channelData';
import { MODULE_SCHEMAS } from '@/mock/schemas';
import {
  INITIAL_DELEGATIONS,
  INITIAL_WORKFLOW_TASKS,
  WORKFLOW_TEMPLATES,
} from '@/mock/workflows';
import { getNowMinuteStr, getTodayStr } from '@/utils/date';
import type {
  ChannelPartnerRecord,
  CustomerRecord,
  GenericRow,
  InfoArticle,
  PermissionCode,
  ProjectRecord,
  RolePersonaId,
  UserProfile,
  WorkflowDelegation,
  WorkflowTaskItem,
  WorkflowTemplate,
} from '@/types/oa';

export interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'warning' | 'error';
  text: string;
}

export interface TargetRatioState {
  q1: number;
  q2: number;
  q3: number;
  q4: number;
}

interface PersistedState {
  schemaVersion?: number;
  user: UserProfile | null;
  watermarkEnabled: boolean;
  tasks: WorkflowTaskItem[];
  delegations: WorkflowDelegation[];
  customers: CustomerRecord[];
  channels: ChannelPartnerRecord[];
  projects: ProjectRecord[];
  articles: InfoArticle[];
  dailyReports: DailyReportRow[];
  genericData: Record<string, GenericRow[]>;
  targetRatios: TargetRatioState;
}

const STORAGE_KEY = 'zhonganoa_refined_state_v3';
const SCHEMA_VERSION = 3;

const DEFAULT_PERSONA = BRAND_CONFIG.demoPersonas[0];

function buildUserFromPersona(
  personaId: RolePersonaId,
  authMethod: UserProfile['authMethod'] = '账号密码'
): UserProfile {
  const persona = BRAND_CONFIG.demoPersonas.find((p) => p.id === personaId) || DEFAULT_PERSONA;
  return {
    id: `u-${persona.id}`,
    username: persona.username,
    name: persona.name,
    phone: persona.phone,
    email: persona.email,
    department: persona.department,
    role: persona.role,
    avatarText: persona.avatarText,
    isAdmin: persona.isAdmin,
    personaId: persona.id,
    authMethod,
    permissions: [...persona.permissions],
  };
}

function buildInitialGenericData(): Record<string, GenericRow[]> {
  const map: Record<string, GenericRow[]> = {};
  for (const [key, schema] of Object.entries(MODULE_SCHEMAS)) {
    map[key] = schema.rows;
  }
  return map;
}

function getDefaultState(): PersistedState {
  return {
    schemaVersion: SCHEMA_VERSION,
    user: null,
    watermarkEnabled: BRAND_CONFIG.defaultWatermarkEnabled,
    tasks: INITIAL_WORKFLOW_TASKS,
    delegations: INITIAL_DELEGATIONS,
    customers: INITIAL_CUSTOMERS,
    channels: INITIAL_CHANNELS,
    projects: INITIAL_PROJECTS,
    articles: INITIAL_INFO_ARTICLES,
    dailyReports: INITIAL_DAILY_REPORTS,
    genericData: buildInitialGenericData(),
    targetRatios: { q1: 15, q2: 15, q3: 30, q4: 40 },
  };
}

function loadState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultState();
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const defaults = getDefaultState();
    return {
      ...defaults,
      ...parsed,
      schemaVersion: SCHEMA_VERSION,
      channels: parsed.channels && parsed.channels.length ? parsed.channels : defaults.channels,
      genericData: {
        ...defaults.genericData,
        ...(parsed.genericData || {}),
      },
    };
  } catch {
    return getDefaultState();
  }
}

interface OAStoreValue {
  user: UserProfile | null;
  watermarkEnabled: boolean;
  sidebarCollapsed: boolean;
  commandOpen: boolean;
  onboardingOpen: boolean;
  activeTaskModal: WorkflowTaskItem | null;
  startTemplateModal: WorkflowTemplate | null;
  toasts: ToastMessage[];
  tasks: WorkflowTaskItem[];
  delegations: WorkflowDelegation[];
  customers: CustomerRecord[];
  channels: ChannelPartnerRecord[];
  projects: ProjectRecord[];
  articles: InfoArticle[];
  dailyReports: DailyReportRow[];
  genericData: Record<string, GenericRow[]>;
  targetRatios: TargetRatioState;
  todoCount: number;
  unreadCount: number;

  login: (username: string, password: string) => boolean;
  loginWithSSO: (method: NonNullable<UserProfile['authMethod']>, personaId?: RolePersonaId) => void;
  switchPersona: (personaId: RolePersonaId) => void;
  hasPermission: (code: PermissionCode) => boolean;
  logout: () => void;
  toggleWatermark: () => void;
  setSidebarCollapsed: (v: boolean) => void;
  setCommandOpen: (v: boolean) => void;
  setOnboardingOpen: (v: boolean) => void;
  openTaskDetail: (task: WorkflowTaskItem | null) => void;
  openStartWorkflow: (template: WorkflowTemplate | null) => void;
  pushToast: (text: string, type?: ToastMessage['type']) => void;
  dismissToast: (id: string) => void;
  resetDemoData: () => void;

  // Workflow mutations
  handleTaskAction: (
    taskId: string,
    action: '同意' | '驳回' | '转办' | '暂存',
    comment: string,
    transferTo?: string,
    rejectNodeName?: string
  ) => void;
  batchApproveTasks: (taskIds: string[], action: '同意' | '转办', transferTo?: string) => void;
  addSignTask: (taskId: string, signer: string, comment: string) => void;
  urgeTask: (taskId: string) => void;
  withdrawTask: (taskId: string) => void;
  forwardReadTask: (taskId: string, targetUser: string, comment: string) => void;
  markUnreadAsRead: (taskIds: string[]) => void;
  startNewWorkflow: (payload: {
    template: WorkflowTemplate;
    title: string;
    customerName?: string;
    amount?: number;
    remark: string;
  }) => void;
  addDelegation: (item: Omit<WorkflowDelegation, 'id'>) => void;
  deleteDelegation: (id: string) => void;

  // Channel mutations
  addChannel: (channel: Omit<ChannelPartnerRecord, 'id' | 'code' | 'followLogs'>) => void;
  updateChannel: (id: string, patch: Partial<ChannelPartnerRecord>) => void;
  handoverChannels: (ids: string[], newOwner: string) => void;
  addChannelFollowUp: (id: string, content: string) => void;

  // Business mutations
  addCustomer: (customer: Omit<CustomerRecord, 'id'>) => void;
  updateCustomer: (id: string, patch: Partial<CustomerRecord>) => void;
  deleteCustomers: (ids: string[]) => void;
  addProject: (project: Omit<ProjectRecord, 'id' | 'code'>) => void;
  updateProject: (id: string, patch: Partial<ProjectRecord>) => void;
  updateProjectStrategy: (id: string, strategyPlan: string) => void;
  addArticle: (article: Omit<InfoArticle, 'id' | 'views'>) => void;
  markArticleRead: (id: string) => void;
  addDailyReport: (row: Omit<DailyReportRow, 'id' | 'code'>) => void;
  reviewDailyReport: (id: string) => void;
  toggleDailyReportStatus: (id: string) => void;
  addGenericRecord: (moduleCode: string, row: Record<string, unknown>) => void;
  updateGenericRecord: (moduleCode: string, id: string, patch: Record<string, unknown>) => void;
  deleteGenericRecords: (moduleCode: string, ids: string[]) => void;
  updateTargetRatios: (ratios: TargetRatioState) => void;
}

const OAStoreContext = createContext<OAStoreValue | null>(null);

export const OAStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<PersistedState>(loadState);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [activeTaskModal, setActiveTaskModal] = useState<WorkflowTaskItem | null>(null);
  const [startTemplateModal, setStartTemplateModal] = useState<WorkflowTemplate | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  // 节流异步持久化，避免高频点击阻塞主线程，捕获存储配额异常
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // 配额满时静默降级至内存态，不中断当前会话
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [state]);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((handle) => window.clearTimeout(handle));
      timers.clear();
    };
  }, []);

  useEffect(() => {
    const onExpired = () => {
      setState((prev) => ({ ...prev, user: null }));
    };
    window.addEventListener('oa:auth-expired', onExpired);
    return () => window.removeEventListener('oa:auth-expired', onExpired);
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback((text: string, type: ToastMessage['type'] = 'success') => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    const handle = window.setTimeout(() => {
      toastTimersRef.current.delete(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3200);
    toastTimersRef.current.set(id, handle);
  }, []);

  const login = useCallback(
    (username: string, password: string): boolean => {
      const normalizedUser = username.trim().toLowerCase();
      const matchedPersona = BRAND_CONFIG.demoPersonas.find((p) => p.username === normalizedUser);
      const validDemoPwd = password === 'zazx@2026' || password === '123456';
      if (!matchedPersona || !validDemoPwd) {
        pushToast('账号或密码错误（演示可用 admin / zazx@2026）', 'error');
        return false;
      }
      const nextUser = buildUserFromPersona(matchedPersona.id, '账号密码');
      setState((prev) => ({ ...prev, user: nextUser }));
      if (!localStorage.getItem('zhonganoa_onboarding_seen')) {
        localStorage.setItem('zhonganoa_onboarding_seen', '1');
        setOnboardingOpen(true);
      }
      pushToast(`统一身份认证通过，欢迎 ${nextUser.name}（${nextUser.role}）`, 'success');
      return true;
    },
    [pushToast]
  );

  const loginWithSSO = useCallback(
    (method: NonNullable<UserProfile['authMethod']>, personaId: RolePersonaId = 'admin') => {
      const nextUser = buildUserFromPersona(personaId, method);
      setState((prev) => ({ ...prev, user: nextUser }));
      pushToast(`已通过「${method}」完成统一门户鉴权（${nextUser.name} · ${nextUser.role}）`, 'success');
    },
    [pushToast]
  );

  const switchPersona = useCallback(
    (personaId: RolePersonaId) => {
      setState((prev) => {
        const nextUser = buildUserFromPersona(personaId, prev.user?.authMethod || '账号密码');
        return { ...prev, user: nextUser };
      });
      const target = BRAND_CONFIG.demoPersonas.find((p) => p.id === personaId);
      if (target) {
        pushToast(`已切换权限视角：${target.name}（${target.role}）`, 'info');
      }
    },
    [pushToast]
  );

  const hasPermission = useCallback(
    (code: PermissionCode): boolean => {
      if (!state.user) return false;
      if (state.user.isAdmin) return true;
      return Boolean(state.user.permissions?.includes(code));
    },
    [state.user]
  );

  const logout = useCallback(() => {
    setState((prev) => ({ ...prev, user: null }));
    pushToast('已安全退出系统', 'info');
  }, [pushToast]);

  const toggleWatermark = useCallback(() => {
    setState((prev) => ({ ...prev, watermarkEnabled: !prev.watermarkEnabled }));
  }, []);

  const resetDemoData = useCallback(() => {
    const fresh = getDefaultState();
    setState(fresh);
    localStorage.removeItem(STORAGE_KEY);
    pushToast('已重置全部演示数据至初始状态', 'info');
  }, [pushToast]);

  const handleTaskAction = useCallback(
    (
      taskId: string,
      action: '同意' | '驳回' | '转办' | '暂存',
      comment: string,
      transferTo?: string,
      rejectNodeName?: string
    ) => {
      const ts = getNowMinuteStr();

      if (action === '暂存') {
        pushToast('审批意见已暂存草稿', 'info');
        return;
      }

      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((task) => {
          if (task.id !== taskId) return task;
          const nextLogs = [
            ...task.logs,
            {
              id: `log-${Date.now()}`,
              nodeName: task.currentNode,
              operator: prev.user?.name || '向望俊',
              department: prev.user?.department || '总经办',
              action,
              comment:
                comment.trim() ||
                (action === '同意'
                  ? '同意，按流程进入下一环节。'
                  : action === '驳回'
                  ? `已退回至「${rejectNodeName || '发起节点'}」，请核实后重新提报。`
                  : `转交 ${transferTo || '周明辉'} 继续处理。`),
              timestamp: ts,
            },
          ];

          if (action === '转办') {
            return {
              ...task,
              assignee: transferTo || '周明辉',
              source: '系统转办',
              logs: nextLogs,
            };
          }

          const nextNodes = task.nodes.map((node, idx, arr) => {
            if (action === '驳回' && rejectNodeName && node.label === rejectNodeName) {
              return { ...node, status: 'active' as const };
            }
            if (node.status === 'active') {
              return { ...node, status: action === '同意' ? ('done' as const) : ('error' as const), completedAt: ts };
            }
            if (action === '同意' && idx > 0 && arr[idx - 1].status === 'active') {
              return { ...node, status: 'active' as const };
            }
            return node;
          });

          return {
            ...task,
            currentNode: action === '驳回' && rejectNodeName ? rejectNodeName : task.currentNode,
            result: action,
            handledAt: ts,
            workflowStatus: action === '驳回' && !rejectNodeName ? '已作废' : '进行中',
            taskState: '已完成',
            nodes: nextNodes,
            logs: nextLogs,
          };
        }),
      }));

      setActiveTaskModal(null);
      pushToast(
        action === '同意'
          ? '审批已通过，已自动流转至下一节点'
          : action === '驳回'
          ? `已退回至「${rejectNodeName || '发起节点'}」并通知相关人员`
          : `已成功转办给 ${transferTo || '周明辉'}`,
        action === '驳回' ? 'warning' : 'success'
      );
    },
    [pushToast]
  );

  const batchApproveTasks = useCallback(
    (taskIds: string[], action: '同意' | '转办', transferTo?: string) => {
      if (!taskIds.length) return;
      const ts = getNowMinuteStr();
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((task) => {
          if (!taskIds.includes(task.id)) return task;
          const entry = {
            id: `log-batch-${Date.now()}-${task.id}`,
            nodeName: task.currentNode,
            operator: prev.user?.name || '向望俊',
            department: prev.user?.department || '总经办',
            action: action === '同意' ? ('批量同意' as const) : ('转办' as const),
            comment:
              action === '同意'
                ? '批量审批同意，按既定流程推进。'
                : `批量转办至 ${transferTo || '周明辉'} 办理。`,
            timestamp: ts,
          };
          if (action === '转办') {
            return { ...task, assignee: transferTo || '周明辉', source: '系统转办', logs: [...task.logs, entry] };
          }
          return {
            ...task,
            result: '同意',
            handledAt: ts,
            taskState: '已完成',
            logs: [...task.logs, entry],
          };
        }),
      }));
      pushToast(
        action === '同意'
          ? `已批量审批通过 ${taskIds.length} 条待办`
          : `已批量转办 ${taskIds.length} 条待办给 ${transferTo || '周明辉'}`,
        'success'
      );
    },
    [pushToast]
  );

  const addSignTask = useCallback(
    (taskId: string, signer: string, comment: string) => {
      const ts = getNowMinuteStr();
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                logs: [
                  ...t.logs,
                  {
                    id: `log-sign-${Date.now()}`,
                    nodeName: t.currentNode,
                    operator: prev.user?.name || '向望俊',
                    department: prev.user?.department || '总经办',
                    action: '加签',
                    comment: `已加签「${signer}」共同会签：${comment || '请协助复核本单据。'}`,
                    timestamp: ts,
                  },
                ],
              }
            : t
        ),
      }));
      pushToast(`已加签「${signer}」参与会签`, 'success');
    },
    [pushToast]
  );

  const urgeTask = useCallback(
    (taskId: string) => {
      const ts = getNowMinuteStr();
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                logs: [
                  ...t.logs,
                  {
                    id: `log-urge-${Date.now()}`,
                    nodeName: t.currentNode,
                    operator: prev.user?.name || '向望俊',
                    department: prev.user?.department || '总经办',
                    action: '催办',
                    comment: `已向当前处理人「${t.assignee}」发送站内与消息催办提醒。`,
                    timestamp: ts,
                  },
                ],
              }
            : t
        ),
      }));
      pushToast('已向当前节点处理人发送催办提醒', 'info');
    },
    [pushToast]
  );

  const withdrawTask = useCallback(
    (taskId: string) => {
      const ts = getNowMinuteStr();
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                workflowStatus: '已作废',
                result: '被取消',
                taskState: '被取消',
                handledAt: ts,
                logs: [
                  ...t.logs,
                  {
                    id: `log-wd-${Date.now()}`,
                    nodeName: t.currentNode,
                    operator: prev.user?.name || '向望俊',
                    department: prev.user?.department || '总经办',
                    action: '撤回',
                    comment: '发起人主动撤回流程实例。',
                    timestamp: ts,
                  },
                ],
              }
            : t
        ),
      }));
      setActiveTaskModal(null);
      pushToast('已撤回该流程实例', 'warning');
    },
    [pushToast]
  );

  const forwardReadTask = useCallback(
    (taskId: string, targetUser: string, comment: string) => {
      const ts = getNowMinuteStr();
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                logs: [
                  ...t.logs,
                  {
                    id: `log-fwd-${Date.now()}`,
                    nodeName: t.currentNode,
                    operator: prev.user?.name || '向望俊',
                    department: prev.user?.department || '总经办',
                    action: '传阅',
                    comment: `二次传阅给「${targetUser}」：${comment || '请查阅并同步跟进。'}`,
                    timestamp: ts,
                  },
                ],
              }
            : t
        ),
      }));
      pushToast(`已二次传阅给 ${targetUser}`, 'success');
    },
    [pushToast]
  );

  const markUnreadAsRead = useCallback(
    (taskIds: string[]) => {
      if (!taskIds.length) return;
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          taskIds.includes(t.id) ? { ...t, isUnread: false, isRead: true, taskState: '已完成' } : t
        ),
      }));
      pushToast(`已将 ${taskIds.length} 条待阅标记为已阅`, 'success');
    },
    [pushToast]
  );

  const startNewWorkflow = useCallback(
    (payload: {
      template: WorkflowTemplate;
      title: string;
      customerName?: string;
      amount?: number;
      remark: string;
    }) => {
      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
      const ts = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
        now.getDate()
      ).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}`;
      const seq = String(Math.floor(Math.random() * 900) + 100);
      const newTask: WorkflowTaskItem = {
        id: `wf-new-${Date.now()}`,
        instanceId: `INS-${stamp}-${seq}`,
        docNo: `${payload.template.code.slice(3, 7).toUpperCase()}-${stamp}-0${seq}`,
        title: payload.title,
        templateName: payload.template.name,
        category: payload.template.category,
        currentNode: '部门/商务审核',
        stayDuration: '刚刚发起',
        isOverdue: false,
        dueDate: '2026-12-25 18:00',
        initiator: state.user?.name || '向望俊',
        initiatorOrg: state.user?.department || '总经办',
        assignee: state.user?.name || '向望俊',
        source: '正常流转',
        receivedAt: ts,
        result: '待处理',
        workflowStatus: '进行中',
        taskState: '处理中',
        isMyInitiated: true,
        summaryAmount: payload.amount,
        customerName: payload.customerName,
        nodes: [
          { id: 'n-1', label: '开始', role: '系统', status: 'done', completedAt: ts },
          { id: 'n-2', label: '提交申请', role: '发起人', assignee: state.user?.name || '向望俊', status: 'done', completedAt: ts },
          { id: 'n-3', label: '部门/商务审核', role: '审批节点', assignee: '向望俊, 周明辉', status: 'active' },
          { id: 'n-4', label: '归档结束', role: '系统', status: 'pending' },
        ],
        logs: [
          {
            id: `log-${Date.now()}`,
            nodeName: '提交申请',
            operator: state.user?.name || '向望俊',
            department: state.user?.department || '总经办',
            action: '发起申请',
            comment: payload.remark || '新建业务流程审批单，请相关负责人及时处理。',
            timestamp: ts,
          },
        ],
      };

      setState((prev) => ({ ...prev, tasks: [newTask, ...prev.tasks] }));
      setStartTemplateModal(null);
      pushToast(`已成功发起「${payload.template.name}」，单据号 ${newTask.docNo}`, 'success');
    },
    [pushToast, state.user]
  );

  const addDelegation = useCallback(
    (item: Omit<WorkflowDelegation, 'id'>) => {
      setState((prev) => ({
        ...prev,
        delegations: [{ ...item, id: `del-${Date.now()}` }, ...prev.delegations],
      }));
      pushToast('已新增流程委托规则', 'success');
    },
    [pushToast]
  );

  const deleteDelegation = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        delegations: prev.delegations.filter((d) => d.id !== id),
      }));
      pushToast('已移除委托规则', 'info');
    },
    [pushToast]
  );

  const addCustomer = useCallback(
    (customer: Omit<CustomerRecord, 'id'>) => {
      setState((prev) => ({
        ...prev,
        customers: [{ ...customer, id: `cus-${Date.now()}` }, ...prev.customers],
      }));
      pushToast(`已创建客户「${customer.name}」`, 'success');
    },
    [pushToast]
  );

  const updateCustomer = useCallback(
    (id: string, patch: Partial<CustomerRecord>) => {
      setState((prev) => ({
        ...prev,
        customers: prev.customers.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      }));
      pushToast('客户信息已更新', 'success');
    },
    [pushToast]
  );

  const deleteCustomers = useCallback(
    (ids: string[]) => {
      setState((prev) => ({
        ...prev,
        customers: prev.customers.filter((c) => !ids.includes(c.id)),
      }));
      pushToast(`已删除 ${ids.length} 条客户记录`, 'info');
    },
    [pushToast]
  );

  const addProject = useCallback(
    (project: Omit<ProjectRecord, 'id' | 'code'>) => {
      const code = `PRJ-2026-0${Math.floor(Math.random() * 700 + 260)}`;
      setState((prev) => ({
        ...prev,
        projects: [{ ...project, id: `prj-${Date.now()}`, code }, ...prev.projects],
      }));
      pushToast(`已成功新建项目「${project.name}」(${code})`, 'success');
    },
    [pushToast]
  );

  const updateProject = useCallback(
    (id: string, patch: Partial<ProjectRecord>) => {
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      }));
      pushToast('项目已更新', 'success');
    },
    [pushToast]
  );

  const updateProjectStrategy = useCallback(
    (id: string, strategyPlan: string) => {
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => (p.id === id ? { ...p, strategyPlan } : p)),
      }));
      pushToast('项目策略计划已更新', 'success');
    },
    [pushToast]
  );

  const addArticle = useCallback(
    (article: Omit<InfoArticle, 'id' | 'views'>) => {
      setState((prev) => ({
        ...prev,
        articles: [{ ...article, id: `art-${Date.now()}`, views: 1 }, ...prev.articles],
      }));
      pushToast(`已发布资讯「${article.title}」`, 'success');
    },
    [pushToast]
  );

  const markArticleRead = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      articles: prev.articles.map((a) => (a.id === id ? { ...a, unread: false, views: a.views + 1 } : a)),
    }));
  }, []);

  const addDailyReport = useCallback(
    (row: Omit<DailyReportRow, 'id' | 'code'>) => {
      const code = `RB-${row.date.replace(/-/g, '')}-${String(Math.floor(Math.random() * 89 + 10))}`;
      setState((prev) => ({
        ...prev,
        dailyReports: [{ ...row, id: `dr-${Date.now()}`, code }, ...prev.dailyReports],
      }));
      pushToast('日报已提交', 'success');
    },
    [pushToast]
  );

  const reviewDailyReport = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        dailyReports: prev.dailyReports.map((r) => (r.id === id ? { ...r, reviewed: true } : r)),
      }));
      pushToast('已批阅', 'success');
    },
    [pushToast]
  );

  const toggleDailyReportStatus = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        dailyReports: prev.dailyReports.map((r) =>
          r.id === id ? { ...r, status: r.status === '已闭环' ? '存在未闭环' : '已闭环' } : r
        ),
      }));
      pushToast('跟进状态已更新', 'info');
    },
    [pushToast]
  );

  const addChannel = useCallback(
    (channel: Omit<ChannelPartnerRecord, 'id' | 'code' | 'followLogs'>) => {
      const seq = String(state.channels.length + 1).padStart(3, '0');
      const today = getTodayStr();
      const created: ChannelPartnerRecord = {
        ...channel,
        id: `ch-${Date.now()}`,
        code: `QD-${today.slice(0, 4)}-${seq}`,
        lastFollowAt: today,
        overdueFollowDays: 0,
        followLogs: [
          {
            id: `fl-${Date.now()}`,
            date: today,
            operator: state.user?.name || '向望俊',
            content: '完成新渠道伙伴建档与初步合作意向录入。',
          },
        ],
      };
      setState((prev) => ({ ...prev, channels: [created, ...prev.channels] }));
      pushToast(`已新增渠道伙伴「${channel.name}」`, 'success');
    },
    [pushToast, state.channels.length, state.user]
  );

  const updateChannel = useCallback(
    (id: string, patch: Partial<ChannelPartnerRecord>) => {
      setState((prev) => ({
        ...prev,
        channels: prev.channels.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      }));
      pushToast('渠道档案已更新', 'success');
    },
    [pushToast]
  );

  const handoverChannels = useCallback(
    (ids: string[], newOwner: string) => {
      if (!ids.length) return;
      const today = getTodayStr();
      setState((prev) => ({
        ...prev,
        channels: prev.channels.map((c) =>
          ids.includes(c.id)
            ? {
                ...c,
                owner: newOwner,
                followLogs: [
                  {
                    id: `fl-ho-${Date.now()}-${c.id}`,
                    date: today,
                    operator: prev.user?.name || '向望俊',
                    content: `渠道负责人工作交接：已由 ${c.owner} 移交至 ${newOwner}。`,
                  },
                  ...c.followLogs,
                ],
              }
            : c
        ),
      }));
      pushToast(`已将 ${ids.length} 家渠道伙伴交接给 ${newOwner}`, 'success');
    },
    [pushToast]
  );

  const addChannelFollowUp = useCallback(
    (id: string, content: string) => {
      if (!content.trim()) return;
      const today = getTodayStr();
      setState((prev) => ({
        ...prev,
        channels: prev.channels.map((c) =>
          c.id === id
            ? {
                ...c,
                lastFollowAt: today,
                overdueFollowDays: 0,
                status: c.status === '预警跟进' ? '合作中' : c.status,
                followLogs: [
                  {
                    id: `fl-${Date.now()}`,
                    date: today,
                    operator: prev.user?.name || '向望俊',
                    content: content.trim(),
                  },
                  ...c.followLogs,
                ],
              }
            : c
        ),
      }));
      pushToast('渠道跟进记录已保存，超期状态已自动更新', 'success');
    },
    [pushToast]
  );

  const addGenericRecord = useCallback(
    (moduleCode: string, row: Record<string, unknown>) => {
      const nowStr = getTodayStr();
      const newRow: GenericRow = {
        id: `${moduleCode}-${Date.now()}`,
        docNo: `DOC-${Date.now().toString().slice(-6)}`,
        code: `NO-${Date.now().toString().slice(-6)}`,
        creator: state.user?.name || '向望俊',
        createdAt: nowStr,
        status: '进行中',
        ...row,
      };
      setState((prev) => ({
        ...prev,
        genericData: {
          ...prev.genericData,
          [moduleCode]: [newRow, ...(prev.genericData[moduleCode] || [])],
        },
      }));
      pushToast('新记录已保存', 'success');
    },
    [pushToast, state.user]
  );

  const updateGenericRecord = useCallback(
    (moduleCode: string, id: string, patch: Record<string, unknown>) => {
      setState((prev) => ({
        ...prev,
        genericData: {
          ...prev.genericData,
          [moduleCode]: (prev.genericData[moduleCode] || []).map((r) =>
            r.id === id ? { ...r, ...patch } : r
          ),
        },
      }));
      pushToast('修改已保存', 'success');
    },
    [pushToast]
  );

  const deleteGenericRecords = useCallback(
    (moduleCode: string, ids: string[]) => {
      setState((prev) => ({
        ...prev,
        genericData: {
          ...prev.genericData,
          [moduleCode]: (prev.genericData[moduleCode] || []).filter((r) => !ids.includes(r.id)),
        },
      }));
      pushToast(`已删除 ${ids.length} 条记录`, 'info');
    },
    [pushToast]
  );

  const updateTargetRatios = useCallback(
    (ratios: TargetRatioState) => {
      setState((prev) => ({ ...prev, targetRatios: ratios }));
      pushToast('季度业绩分析比例已更新生效', 'success');
    },
    [pushToast]
  );

  const todoCount = useMemo(
    () => state.tasks.filter((t) => !t.isUnread && !t.isRead && t.result === '待处理').length,
    [state.tasks]
  );

  const unreadCount = useMemo(
    () => state.tasks.filter((t) => t.isUnread).length,
    [state.tasks]
  );

  const value: OAStoreValue = useMemo(
    () => ({
      user: state.user,
      watermarkEnabled: state.watermarkEnabled,
      sidebarCollapsed,
      commandOpen,
      onboardingOpen,
      activeTaskModal,
      startTemplateModal,
      toasts,
      tasks: state.tasks,
      delegations: state.delegations,
      customers: state.customers,
      channels: state.channels,
      projects: state.projects,
      articles: state.articles,
      dailyReports: state.dailyReports,
      genericData: state.genericData,
      targetRatios: state.targetRatios,
      todoCount,
      unreadCount,
      login,
      loginWithSSO,
      switchPersona,
      hasPermission,
      logout,
      toggleWatermark,
      setSidebarCollapsed,
      setCommandOpen,
      setOnboardingOpen,
      openTaskDetail: setActiveTaskModal,
      openStartWorkflow: setStartTemplateModal,
      pushToast,
      dismissToast,
      resetDemoData,
      handleTaskAction,
      batchApproveTasks,
      addSignTask,
      urgeTask,
      withdrawTask,
      forwardReadTask,
      markUnreadAsRead,
      startNewWorkflow,
      addDelegation,
      deleteDelegation,
      addChannel,
      updateChannel,
      handoverChannels,
      addChannelFollowUp,
      addCustomer,
      updateCustomer,
      deleteCustomers,
      addProject,
      updateProject,
      updateProjectStrategy,
      addArticle,
      markArticleRead,
      addDailyReport,
      reviewDailyReport,
      toggleDailyReportStatus,
      addGenericRecord,
      updateGenericRecord,
      deleteGenericRecords,
      updateTargetRatios,
    }),
    [
      state,
      sidebarCollapsed,
      commandOpen,
      onboardingOpen,
      activeTaskModal,
      startTemplateModal,
      toasts,
      todoCount,
      unreadCount,
      login,
      loginWithSSO,
      switchPersona,
      hasPermission,
      logout,
      toggleWatermark,
      pushToast,
      dismissToast,
      resetDemoData,
      handleTaskAction,
      batchApproveTasks,
      addSignTask,
      urgeTask,
      withdrawTask,
      forwardReadTask,
      markUnreadAsRead,
      startNewWorkflow,
      addDelegation,
      deleteDelegation,
      addChannel,
      updateChannel,
      handoverChannels,
      addChannelFollowUp,
      addCustomer,
      updateCustomer,
      deleteCustomers,
      addProject,
      updateProject,
      updateProjectStrategy,
      addArticle,
      markArticleRead,
      addDailyReport,
      reviewDailyReport,
      toggleDailyReportStatus,
      addGenericRecord,
      updateGenericRecord,
      deleteGenericRecords,
      updateTargetRatios,
    ]
  );

  return <OAStoreContext.Provider value={value}>{children}</OAStoreContext.Provider>;
};

export function useOAStore() {
  const ctx = useContext(OAStoreContext);
  if (!ctx) throw new Error('useOAStore must be used inside OAStoreProvider');
  return ctx;
}

export { WORKFLOW_TEMPLATES };
