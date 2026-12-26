import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Dropdown,
  Empty,
  Input,
  InputNumber,
  Select,
  Switch,
  Table,
  Tooltip,
} from 'antd';
import type { MenuProps, TableColumnsType } from 'antd';
import {
  ApartmentOutlined,
  CheckCircleFilled,
  CheckOutlined,
  EditOutlined,
  GlobalOutlined,
  KeyOutlined,
  MoreOutlined,
  PlusOutlined,
  PoweroffOutlined,
  RollbackOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  ShareAltOutlined,
  SwapOutlined,
  TeamOutlined,
  UserAddOutlined,
  UserDeleteOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { AdminSidebar } from '@/components/layout/AdminSidebar';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  DeptTreePanel,
  DeptTreeSelect,
  EmployeeSelect,
  HighlightMatchText,
  UserRoleTransfer,
  matchPinyinQuery,
} from '@/components/ui/OrgEnterprisePickers';
import {
  ActionPill,
  AvatarChip,
  FilterToolbar,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import {
  DATA_SCOPE_META,
  DATA_SCOPE_OPTIONS,
  HANDOVER_SCOPE_OPTIONS,
  assignOrgRoleMembers,
  collectDescendantDeptIds,
  createOrgDept,
  createOrgRole,
  createOrgUser,
  deleteOrgDept,
  findDeptById,
  flattenDeptTree,
  handoverOrgUser,
  listOrgDepts,
  listOrgRoles,
  listOrgUsers,
  moveOrgDeptOrder,
  reorderOrgDept,
  resetOrgUserPassword,
  updateOrgDept,
  updateOrgRole,
  updateOrgUser,
  type HandoverScopeKey,
  type OrgDeptNode,
  type OrgRoleGroup,
  type OrgRoleItem,
  type OrgUserItem,
  type OrgUserStatus,
  type ResetPasswordResult,
} from '@/services/api/org.api';
import { useOAStore } from '@/store/OAStoreContext';
import type { DataScopeMode, PermissionCode } from '@/types/oa';

const USER_OVERRIDE_PERMS: { code: PermissionCode; label: string }[] = [
  { code: 'data:export', label: '导出 Excel / CSV' },
  { code: 'data:download', label: '下载附件 / 导出 PDF' },
  { code: 'data:batchDelete', label: '批量删除单据' },
  { code: 'field:unmaskPhone', label: '查看客户手机明文' },
  { code: 'field:unmaskAmount', label: '查看合同金额明文' },
];

const DATA_SCOPE_ICON: Record<DataScopeMode, React.ReactNode> = {
  ALL: <GlobalOutlined />,
  DEPT_AND_SUB: <ApartmentOutlined />,
  BUSINESS_RELATED: <ShareAltOutlined />,
  SELF_ONLY: <UserOutlined />,
};

const DATA_SCOPE_TAG_CLASS: Record<DataScopeMode, string> = {
  ALL: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
  DEPT_AND_SUB: 'bg-indigo-50 text-[#3730A3] ring-indigo-200/80',
  BUSINESS_RELATED: 'bg-cyan-50 text-[#0E7490] ring-cyan-200/80',
  SELF_ONLY: 'bg-[#F1F5F9] text-slate-600 ring-slate-200/80',
};

const ROLE_GROUPS: OrgRoleGroup[] = ['企业核心角色', '系统角色'];

function getUserStatusLabel(status: OrgUserStatus): string {
  if (status === 'active') return '在职';
  if (status === 'disabled') return '已停用';
  return '已离职';
}

export const AdminOrgPage: React.FC = () => {
  const { sub = 'orguser' } = useParams();
  const activeSub = sub === 'orgrole' ? 'orgrole' : 'orguser';
  const navigate = useNavigate();

  const {
    userActionOverrides,
    setUserActionOverride,
    setRoleDataScope,
    pushToast,
  } = useOAStore();

  // 基础组织数据
  const [depts, setDepts] = useState<OrgDeptNode[]>([]);
  const [allUsers, setAllUsers] = useState<OrgUserItem[]>([]);
  const [roles, setRoles] = useState<OrgRoleItem[]>([]);
  const [loadingOrg, setLoadingOrg] = useState(false);

  // 部门与成员视图状态
  const [selectedDeptId, setSelectedDeptId] = useState<string | null>(null);
  const [includeSubDept, setIncludeSubDept] = useState(true);
  const [empTab, setEmpTab] = useState<'active' | 'resigned'>('active');
  const [empKeyword, setEmpKeyword] = useState('');
  const [tablePage, setTablePage] = useState(1);
  const [tablePageSize, setTablePageSize] = useState(10);

  // 部门弹窗
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [deptModalMode, setDeptModalMode] = useState<'create' | 'edit'>('create');
  const [editingDept, setEditingDept] = useState<OrgDeptNode | null>(null);
  const [deptFormParentId, setDeptFormParentId] = useState<string | null>(null);
  const [deptFormName, setDeptFormName] = useState('');
  const [deptFormCode, setDeptFormCode] = useState('');
  const [deptFormLeaderId, setDeptFormLeaderId] = useState<string | null>(null);
  const [deptFormSortOrder, setDeptFormSortOrder] = useState<number>(10);
  const [savingDept, setSavingDept] = useState(false);

  // 成员新建 / 编辑（调岗、改直属上级、改角色）抽屉
  const [userDrawerOpen, setUserDrawerOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<OrgUserItem | null>(null);
  const [uName, setUName] = useState('');
  const [uUsername, setUUsername] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uDeptId, setUDeptId] = useState<string | null>(null);
  const [uTitle, setUTitle] = useState('');
  const [uManagerId, setUManagerId] = useState<string | null>(null);
  const [uRoleIds, setURoleIds] = useState<string[]>([]);
  const [uStatus, setUStatus] = useState<OrgUserStatus>('active');
  const [savingUser, setSavingUser] = useState(false);

  // 重置密码弹窗
  const [resetTarget, setResetTarget] = useState<OrgUserItem | null>(null);
  const [resetCustomPwd, setResetCustomPwd] = useState('');
  const [resetResult, setResetResult] = useState<ResetPasswordResult | null>(null);
  const [resettingPwd, setResettingPwd] = useState(false);

  // 工作交接穿梭弹窗
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [handoverSourceIds, setHandoverSourceIds] = useState<string[]>([]);
  const [handoverTargetId, setHandoverTargetId] = useState<string | null>(null);
  const [handoverScopes, setHandoverScopes] = useState<HandoverScopeKey[]>([
    'customers',
    'opportunities',
    'contracts',
    'pendingWorkflows',
    'workOrders',
  ]);
  const [handoverFreeze, setHandoverFreeze] = useState(true);
  const [handoverMarkResigned, setHandoverMarkResigned] = useState(false);
  const [handoverRemark, setHandoverRemark] = useState('');
  const [submittingHandover, setSubmittingHandover] = useState(false);

  // 个人权限微调弹窗
  const [overrideEmp, setOverrideEmp] = useState<OrgUserItem | null>(null);

  // 组织角色视图状态
  const [roleKeyword, setRoleKeyword] = useState('');
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [draftRoleMemberIds, setDraftRoleMemberIds] = useState<string[]>([]);
  const [savingRoleMembers, setSavingRoleMembers] = useState(false);

  // 角色新建 / 编辑弹窗
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<OrgRoleItem | null>(null);
  const [rName, setRName] = useState('');
  const [rCode, setRCode] = useState('');
  const [rGroup, setRGroup] = useState<OrgRoleGroup>('企业核心角色');
  const [rScope, setRScope] = useState<DataScopeMode>('DEPT_AND_SUB');
  const [savingRole, setSavingRole] = useState(false);

  const loadAllOrgData = useCallback(async () => {
    setLoadingOrg(true);
    try {
      const [deptTree, userRes, roleList] = await Promise.all([
        listOrgDepts(),
        listOrgUsers({ status: 'all' }),
        listOrgRoles(),
      ]);
      setDepts(deptTree);
      setAllUsers(userRes.items);
      setRoles(roleList);
      setSelectedRoleId((prev) =>
        prev && roleList.some((r) => r.id === prev) ? prev : roleList[0]?.id || ''
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '组织数据加载失败', 'error');
    } finally {
      setLoadingOrg(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadAllOrgData();
  }, [loadAllOrgData]);

  const activeRole = useMemo(
    () => roles.find((r) => r.id === selectedRoleId) || roles[0] || null,
    [roles, selectedRoleId]
  );

  // 切换角色时同步穿梭框右侧已分配成员
  useEffect(() => {
    if (activeRole) {
      setDraftRoleMemberIds(activeRole.memberIds);
    } else {
      setDraftRoleMemberIds([]);
    }
  }, [activeRole?.id, activeRole?.memberIds]);

  const flatDepts = useMemo(() => flattenDeptTree(depts), [depts]);
  const selectedDept = useMemo(
    () => findDeptById(depts, selectedDeptId) || null,
    [depts, selectedDeptId]
  );

  const activeGroupCount = useMemo(
    () => allUsers.filter((u) => u.status !== 'resigned').length,
    [allUsers]
  );
  const resignedCount = useMemo(
    () => allUsers.filter((u) => u.status === 'resigned').length,
    [allUsers]
  );

  // 当前可见成员列表（支持含子部门、在职/离职、中文/拼音/账号/手机搜索）
  const filteredUsers = useMemo(() => {
    const allowedDeptIds =
      selectedDeptId && includeSubDept
        ? collectDescendantDeptIds(depts, selectedDeptId)
        : selectedDeptId
        ? new Set([selectedDeptId])
        : null;

    const q = empKeyword.trim();
    return allUsers.filter((u) => {
      if (empTab === 'active' && u.status === 'resigned') return false;
      if (empTab === 'resigned' && u.status !== 'resigned') return false;
      if (allowedDeptIds && !allowedDeptIds.has(u.deptId)) return false;
      if (q) {
        return matchPinyinQuery(u.name, q, [
          u.username,
          u.phone,
          u.deptName,
          u.title,
          ...u.roleNames,
        ]).matched;
      }
      return true;
    });
  }, [allUsers, empTab, selectedDeptId, includeSubDept, depts, empKeyword]);

  // 部门 CRUD 处理
  const openDeptModal = (mode: 'create' | 'edit', refDept: OrgDeptNode | null) => {
    setDeptModalMode(mode);
    if (mode === 'create') {
      setEditingDept(null);
      setDeptFormParentId(refDept ? refDept.id : depts[0]?.id || null);
      setDeptFormName('');
      setDeptFormCode('');
      setDeptFormLeaderId(null);
      setDeptFormSortOrder(10);
    } else if (refDept) {
      setEditingDept(refDept);
      setDeptFormParentId(refDept.parentId);
      setDeptFormName(refDept.name);
      setDeptFormCode(refDept.code);
      setDeptFormLeaderId(refDept.leaderId);
      setDeptFormSortOrder(refDept.sortOrder);
    }
    setDeptModalOpen(true);
  };

  const handleSaveDept = async () => {
    if (!deptFormName.trim()) {
      pushToast('请输入部门名称', 'warning');
      return;
    }
    setSavingDept(true);
    try {
      if (deptModalMode === 'create') {
        const created = await createOrgDept({
          parentId: deptFormParentId,
          name: deptFormName.trim(),
          code: deptFormCode.trim() || undefined,
          leaderId: deptFormLeaderId,
          sortOrder: deptFormSortOrder,
        });
        await loadAllOrgData();
        setSelectedDeptId(created.id);
        pushToast('部门已创建', 'success');
      } else if (editingDept) {
        await updateOrgDept(editingDept.id, {
          parentId: deptFormParentId,
          name: deptFormName.trim(),
          code: deptFormCode.trim() || undefined,
          leaderId: deptFormLeaderId,
          sortOrder: deptFormSortOrder,
        });
        await loadAllOrgData();
        pushToast('部门已更新', 'success');
      }
      setDeptModalOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存部门失败', 'error');
    } finally {
      setSavingDept(false);
    }
  };

  const handleDeleteDept = async (dept: OrgDeptNode) => {
    try {
      await deleteOrgDept(dept.id);
      if (selectedDeptId === dept.id) {
        setSelectedDeptId(null);
      }
      await loadAllOrgData();
      pushToast(`已删除部门「${dept.name}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '无法删除部门', 'error');
    }
  };

  const handleMoveDeptSort = async (dept: OrgDeptNode, direction: 'up' | 'down') => {
    try {
      const nextTree = await moveOrgDeptOrder(dept.id, direction);
      setDepts(nextTree);
      pushToast('部门排序已更新', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '排序调整失败', 'error');
    }
  };

  const handleDropDept = async (info: {
    dragId: string;
    targetId: string;
    position: 'inside' | 'before' | 'after';
  }) => {
    try {
      const nextTree = await reorderOrgDept(info.dragId, info.targetId, info.position);
      setDepts(nextTree);
      pushToast('部门层级与排序已更新', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '拖拽调整失败', 'error');
    }
  };

  // 成员新建 / 编辑抽屉
  const openUserDrawer = (user: OrgUserItem | null) => {
    setEditingUser(user);
    if (user) {
      setUName(user.name);
      setUUsername(user.username);
      setUPhone(user.phone);
      setUEmail(user.email || '');
      setUDeptId(user.deptId);
      setUTitle(user.title);
      setUManagerId(user.managerId);
      setURoleIds(user.roleIds);
      setUStatus(user.status);
    } else {
      setUName('');
      setUUsername('');
      setUPhone('');
      setUEmail('');
      setUDeptId(selectedDeptId || flatDepts[1]?.id || flatDepts[0]?.id || null);
      setUTitle('');
      setUManagerId(selectedDept?.leaderId || allUsers[0]?.id || null);
      setURoleIds(roles.find((r) => r.code === 'ROLE_SALES_STAFF') ? ['r5'] : roles[0] ? [roles[0].id] : []);
      setUStatus('active');
    }
    setUserDrawerOpen(true);
  };

  const handleSaveUser = async () => {
    if (!uName.trim()) {
      pushToast('请输入成员姓名', 'warning');
      return;
    }
    if (!editingUser && !uUsername.trim()) {
      pushToast('请输入登录账号', 'warning');
      return;
    }
    if (!uDeptId) {
      pushToast('请选择所属部门', 'warning');
      return;
    }
    setSavingUser(true);
    try {
      if (editingUser) {
        await updateOrgUser(editingUser.id, {
          name: uName.trim(),
          phone: uPhone.trim(),
          email: uEmail.trim(),
          deptId: uDeptId,
          title: uTitle.trim() || '职员',
          managerId: uManagerId,
          roleIds: uRoleIds,
          status: uStatus,
        });
        pushToast(`已保存 ${uName.trim()} 的岗位与汇报信息`, 'success');
      } else {
        await createOrgUser({
          name: uName.trim(),
          username: uUsername.trim(),
          phone: uPhone.trim(),
          email: uEmail.trim(),
          deptId: uDeptId,
          title: uTitle.trim() || '职员',
          managerId: uManagerId,
          roleIds: uRoleIds,
          status: uStatus,
        });
        pushToast(`成员 ${uName.trim()} 已创建`, 'success');
      }
      await loadAllOrgData();
      setUserDrawerOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存成员失败', 'error');
    } finally {
      setSavingUser(false);
    }
  };

  const handleToggleUserStatus = async (user: OrgUserItem, enabled: boolean) => {
    try {
      await updateOrgUser(user.id, { status: enabled ? 'active' : 'disabled' });
      await loadAllOrgData();
      pushToast(enabled ? `已启用 ${user.name}` : `已停用 ${user.name}`, 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '状态切换失败', 'error');
    }
  };

  const handleChangeEmploymentStatus = async (user: OrgUserItem, nextStatus: OrgUserStatus) => {
    try {
      await updateOrgUser(user.id, { status: nextStatus });
      await loadAllOrgData();
      pushToast(
        nextStatus === 'resigned'
          ? `已为 ${user.name} 办理离职`
          : `已恢复 ${user.name} 在职状态`,
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '操作失败', 'error');
    }
  };

  // 重置密码
  const openResetPwdModal = (user: OrgUserItem) => {
    setResetTarget(user);
    setResetCustomPwd('');
    setResetResult(null);
  };

  const handleConfirmResetPwd = async () => {
    if (!resetTarget) return;
    setResettingPwd(true);
    try {
      const res = await resetOrgUserPassword(resetTarget.id, resetCustomPwd.trim() || undefined);
      setResetResult(res);
      pushToast(`已重置 ${resetTarget.name} 登录密码`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '重置密码失败', 'error');
    } finally {
      setResettingPwd(false);
    }
  };

  // 工作交接弹窗
  const openHandoverModal = (preselectedUser?: OrgUserItem) => {
    setHandoverSourceIds(preselectedUser ? [preselectedUser.id] : []);
    setHandoverTargetId(null);
    setHandoverScopes([
      'customers',
      'opportunities',
      'contracts',
      'pendingWorkflows',
      'workOrders',
    ]);
    setHandoverFreeze(true);
    setHandoverMarkResigned(false);
    setHandoverRemark('');
    setHandoverOpen(true);
  };

  const toggleHandoverScope = (key: HandoverScopeKey) => {
    setHandoverScopes((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const handleSubmitHandover = async () => {
    if (handoverSourceIds.length === 0) {
      pushToast('请先在右侧加入待交接成员', 'warning');
      return;
    }
    if (!handoverTargetId) {
      pushToast('请选择交接接收人', 'warning');
      return;
    }
    if (handoverScopes.length === 0) {
      pushToast('请至少选择一项交接范围', 'warning');
      return;
    }
    setSubmittingHandover(true);
    try {
      let totalRecords = 0;
      for (const sourceId of handoverSourceIds) {
        const result = await handoverOrgUser(sourceId, {
          targetUserId: handoverTargetId,
          scopes: handoverScopes,
          freezeSourceAccount: handoverFreeze,
          markResigned: handoverMarkResigned,
          remark: handoverRemark.trim() || undefined,
        });
        totalRecords += result.totalTransferred;
      }
      await loadAllOrgData();
      setHandoverOpen(false);
      pushToast(
        `已完成 ${handoverSourceIds.length} 名成员的工作交接（共移交 ${totalRecords} 项业务）`,
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '工作交接失败', 'error');
    } finally {
      setSubmittingHandover(false);
    }
  };

  // 角色维护与数据范围切换
  const openRoleModal = (role: OrgRoleItem | null) => {
    setEditingRole(role);
    if (role) {
      setRName(role.name);
      setRCode(role.code);
      setRGroup(role.group);
      setRScope(role.dataScope);
    } else {
      setRName('');
      setRCode('');
      setRGroup('企业核心角色');
      setRScope('DEPT_AND_SUB');
    }
    setRoleModalOpen(true);
  };

  const handleSaveRole = async () => {
    if (!rName.trim()) {
      pushToast('请输入角色名称', 'warning');
      return;
    }
    setSavingRole(true);
    try {
      if (editingRole) {
        await updateOrgRole(editingRole.id, {
          name: rName.trim(),
          code: rCode.trim() || undefined,
          group: rGroup,
          dataScope: rScope,
        });
        pushToast('角色已更新', 'success');
      } else {
        const created = await createOrgRole({
          name: rName.trim(),
          code: rCode.trim() || undefined,
          group: rGroup,
          dataScope: rScope,
        });
        setSelectedRoleId(created.id);
        pushToast('角色已创建', 'success');
      }
      await loadAllOrgData();
      setRoleModalOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存角色失败', 'error');
    } finally {
      setSavingRole(false);
    }
  };

  const handleSelectRoleScope = async (role: OrgRoleItem, nextScope: DataScopeMode) => {
    if (role.dataScope === nextScope) return;
    try {
      await updateOrgRole(role.id, { dataScope: nextScope });
      // 同步关联演示视角的数据范围
      if (role.name.includes('总监') || role.name.includes('经理')) {
        setRoleDataScope('director', nextScope);
      } else if (role.name.includes('售前')) {
        setRoleDataScope('presales', nextScope);
      } else if (role.name.includes('销售')) {
        setRoleDataScope('sales', nextScope);
        setRoleDataScope('sales_peer', nextScope);
      } else if (role.name.includes('商务') || role.name.includes('财务')) {
        setRoleDataScope('finance', nextScope);
      } else {
        pushToast(`已切换为「${DATA_SCOPE_META[nextScope].label}」`, 'success');
      }
      await loadAllOrgData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '更新数据范围失败', 'error');
    }
  };

  const roleMembersDiff = useMemo(() => {
    if (!activeRole) return { dirty: false, added: 0, removed: 0 };
    const savedSet = new Set(activeRole.memberIds);
    const draftSet = new Set(draftRoleMemberIds);
    let added = 0;
    let removed = 0;
    draftSet.forEach((id) => {
      if (!savedSet.has(id)) added += 1;
    });
    savedSet.forEach((id) => {
      if (!draftSet.has(id)) removed += 1;
    });
    return { dirty: added > 0 || removed > 0, added, removed };
  }, [activeRole, draftRoleMemberIds]);

  const handleSaveRoleMembers = async () => {
    if (!activeRole) return;
    setSavingRoleMembers(true);
    try {
      await assignOrgRoleMembers(activeRole.id, draftRoleMemberIds);
      await loadAllOrgData();
      pushToast(`已保存「${activeRole.name}」成员分配（${draftRoleMemberIds.length} 人）`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存角色成员失败', 'error');
    } finally {
      setSavingRoleMembers(false);
    }
  };

  // 左侧分组角色过滤
  const groupedRoles = useMemo(() => {
    const q = roleKeyword.trim();
    return ROLE_GROUPS.map((groupName) => ({
      group: groupName,
      items: roles.filter(
        (r) =>
          r.group === groupName &&
          (!q || matchPinyinQuery(r.name, q, [r.code, r.scopeLabel]).matched)
      ),
    })).filter((section) => section.items.length > 0);
  }, [roles, roleKeyword]);

  // 成员表列定义（基于 antd Table，支持排序与右侧固定操作列）
  const userColumns: TableColumnsType<OrgUserItem> = useMemo(
    () => [
      {
        title: '成员',
        dataIndex: 'name',
        key: 'name',
        width: 210,
        fixed: 'left',
        sorter: (a, b) => a.name.localeCompare(b.name, 'zh-CN'),
        render: (_, record) => (
          <div className="flex items-center gap-2.5">
            <AvatarChip name={record.name} size="md" />
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold text-slate-900">
                <HighlightMatchText text={record.name} query={empKeyword} />
              </div>
              <div className="mt-0.5">
                <CodeChip
                  value={record.username}
                  onCopied={(v) => pushToast(`已复制账号 ${v}`, 'info')}
                />
              </div>
            </div>
          </div>
        ),
      },
      {
        title: '部门与岗位',
        dataIndex: 'deptName',
        key: 'deptName',
        width: 215,
        sorter: (a, b) => a.deptName.localeCompare(b.deptName, 'zh-CN'),
        render: (_, record) => (
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => {
                setSelectedDeptId(record.deptId);
                setTablePage(1);
              }}
              className="block max-w-full truncate text-left text-[12.5px] font-medium text-slate-800 transition hover:text-[#2356D8]"
              title={record.deptName}
            >
              {record.deptName}
            </button>
            <div className="mt-0.5 truncate text-[11.5px] text-slate-400">{record.title || '-'}</div>
          </div>
        ),
      },
      {
        title: '直属上级',
        dataIndex: 'managerName',
        key: 'managerName',
        width: 124,
        sorter: (a, b) => (a.managerName || '').localeCompare(b.managerName || '', 'zh-CN'),
        render: (managerName: string) =>
          managerName ? (
            <AvatarChip name={managerName} size="sm" showName />
          ) : (
            <span className="text-xs text-slate-300">-</span>
          ),
      },
      {
        title: '组织角色',
        dataIndex: 'roleNames',
        key: 'roleNames',
        width: 185,
        sorter: (a, b) => a.primaryRole.localeCompare(b.primaryRole, 'zh-CN'),
        render: (roleNames: string[]) => {
          if (!roleNames || roleNames.length === 0) {
            return <span className="text-xs text-slate-300">未分配</span>;
          }
          const shown = roleNames.slice(0, 2);
          const rest = roleNames.slice(2);
          return (
            <div className="flex flex-wrap items-center gap-1">
              {shown.map((name) => (
                <span
                  key={name}
                  className="inline-flex items-center rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-inset ring-slate-200/80"
                >
                  {name}
                </span>
              ))}
              {rest.length > 0 && (
                <Tooltip title={rest.join('、')}>
                  <span className="inline-flex items-center rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                    +{rest.length}
                  </span>
                </Tooltip>
              )}
            </div>
          );
        },
      },
      {
        title: '手机',
        dataIndex: 'phone',
        key: 'phone',
        width: 132,
        render: (phone: string) => (
          <span className="font-mono text-xs tabular-nums text-slate-600">{phone || '-'}</span>
        ),
      },
      {
        title: '状态',
        dataIndex: 'status',
        key: 'status',
        width: 136,
        sorter: (a, b) => a.status.localeCompare(b.status),
        render: (status: OrgUserStatus, record) => {
          if (status === 'resigned') {
            return (
              <div>
                <StatusBadge value="已离职" />
                {record.resignDate && (
                  <div className="mt-1 font-mono text-[10.5px] tabular-nums text-slate-400">
                    {record.resignDate}
                  </div>
                )}
              </div>
            );
          }
          return (
            <div className="flex items-center gap-2">
              <Switch
                size="small"
                checked={status === 'active'}
                onChange={(checked) => void handleToggleUserStatus(record, checked)}
                aria-label={`${record.name}账号启停`}
              />
              <StatusBadge value={getUserStatusLabel(status)} />
            </div>
          );
        },
      },
      {
        title: '操作',
        key: 'actions',
        fixed: 'right',
        width: 186,
        align: 'right',
        render: (_, record) => {
          if (record.status === 'resigned') {
            return (
              <div className="inline-flex items-center justify-end gap-1.5">
                <ActionPill onClick={() => void handleChangeEmploymentStatus(record, 'active')}>
                  恢复在职
                </ActionPill>
                <ActionPill variant="neutral" onClick={() => openHandoverModal(record)}>
                  交接
                </ActionPill>
              </div>
            );
          }

          const moreMenu: MenuProps = {
            items: [
              {
                key: 'reset-pwd',
                icon: <KeyOutlined />,
                label: '重置密码',
                onClick: () => openResetPwdModal(record),
              },
              {
                key: 'override',
                icon: <SafetyCertificateOutlined />,
                label: '权限微调',
                onClick: () => setOverrideEmp(record),
              },
              { type: 'divider' },
              {
                key: 'toggle-status',
                icon: <PoweroffOutlined />,
                label: record.status === 'active' ? '停用账号' : '启用账号',
                onClick: () => void handleToggleUserStatus(record, record.status !== 'active'),
              },
              {
                key: 'resign',
                icon: <UserDeleteOutlined />,
                label: '办理离职',
                danger: true,
                onClick: () => void handleChangeEmploymentStatus(record, 'resigned'),
              },
            ],
          };

          return (
            <div className="inline-flex items-center justify-end gap-1.5">
              <ActionPill onClick={() => openUserDrawer(record)}>调岗/编辑</ActionPill>
              <ActionPill variant="neutral" onClick={() => openHandoverModal(record)}>
                交接
              </ActionPill>
              <Dropdown menu={moreMenu} trigger={['click']} placement="bottomRight">
                <button
                  type="button"
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-[#F3F6FA] text-slate-600 ring-1 ring-inset ring-[#D8E0EB] transition hover:bg-[#EEF3FF] hover:text-[#1D46B8] hover:ring-[#C7D8FE]"
                  aria-label="更多操作"
                >
                  <MoreOutlined className="text-xs" />
                </button>
              </Dropdown>
            </div>
          );
        },
      },
    ],
    [empKeyword, pushToast]
  );

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#F7F9FC]">
      <AdminSidebar
        title="组织与角色"
        icon="Users"
        accentGradient="from-[#2356D8] to-[#1B44B0]"
        layoutId="admin-org-nav"
        activeId={activeSub}
        onSelect={(id) => navigate(`/admin/organization/${id}`)}
        items={[
          { id: 'orguser', label: '部门与成员', icon: 'UsersRound', count: activeGroupCount },
          { id: 'orgrole', label: '组织角色', icon: 'Shield', count: roles.length },
        ]}
      />

      {/* ===================== 视图 1：部门与成员 (orguser) ===================== */}
      {activeSub === 'orguser' && (
        <div className="flex min-w-0 flex-1 gap-4 overflow-hidden p-4">
          {/* 左侧 268px 独立白卡：企业部门树 */}
          <div className="hidden w-[268px] shrink-0 flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] lg:flex">
            <DeptTreePanel
              depts={depts}
              selectedDeptId={selectedDeptId}
              onSelect={(id) => {
                setSelectedDeptId(id);
                setTablePage(1);
              }}
              totalMemberCount={activeGroupCount}
              loading={loadingOrg && depts.length === 0}
              editable
              onAddDept={(parent) => openDeptModal('create', parent)}
              onEditDept={(dept) => openDeptModal('edit', dept)}
              onDeleteDept={(dept) => void handleDeleteDept(dept)}
              onMoveSort={(dept, dir) => void handleMoveDeptSort(dept, dir)}
              onDropDept={(info) => void handleDropDept(info)}
            />
          </div>

          {/* 右侧单行工具条 + 高质感 Antd Table */}
          <div className="flex min-w-0 flex-1 flex-col gap-3.5 overflow-hidden">
            <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E2E8F0] !px-4 !py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <SegmentedTabs
                  layoutId="admin-org-emp-tab"
                  value={empTab}
                  onChange={(v) => {
                    setEmpTab(v as 'active' | 'resigned');
                    setTablePage(1);
                  }}
                  options={[
                    { value: 'active', label: '在职', count: activeGroupCount },
                    { value: 'resigned', label: '离职', count: resignedCount },
                  ]}
                />

                {/* 窄屏部门选择器 */}
                <div className="w-44 lg:hidden">
                  <DeptTreeSelect
                    depts={depts}
                    value={selectedDeptId}
                    onChange={(val) => {
                      setSelectedDeptId(typeof val === 'string' ? val : null);
                      setTablePage(1);
                    }}
                    placeholder="全部部门"
                    size="small"
                  />
                </div>

                {/* 当前已选部门胶囊 + 含下级切换 */}
                {selectedDept && (
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FF] py-0.5 pl-2.5 pr-1.5 text-xs font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                    <ApartmentOutlined className="text-[11px]" />
                    <span className="max-w-[160px] truncate">{selectedDept.name}</span>
                    <button
                      type="button"
                      onClick={() => setIncludeSubDept((prev) => !prev)}
                      className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold transition ${
                        includeSubDept
                          ? 'bg-[#2356D8] text-white'
                          : 'bg-white text-slate-500 hover:text-slate-800'
                      }`}
                      title="切换是否包含下级部门成员"
                    >
                      {includeSubDept ? '含下级' : '仅本级'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDeptId(null);
                        setTablePage(1);
                      }}
                      className="ml-0.5 rounded-full px-1 text-[11px] text-[#1D46B8]/70 hover:bg-white hover:text-[#1D46B8]"
                      aria-label="清除部门筛选"
                    >
                      清空
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <SearchPillInput
                  value={empKeyword}
                  onChange={(v) => {
                    setEmpKeyword(v);
                    setTablePage(1);
                  }}
                  placeholder="搜索姓名、拼音、账号或手机"
                  widthClass="w-56"
                />
                <button
                  type="button"
                  onClick={() => openHandoverModal()}
                  className="oa-btn-ghost h-8 px-3 text-xs"
                >
                  <SwapOutlined className="text-xs" />
                  工作交接
                </button>
                <button
                  type="button"
                  onClick={() => openUserDrawer(null)}
                  className="oa-btn-brand h-8 px-3.5 text-xs"
                >
                  <UserAddOutlined className="text-xs" />
                  新建成员
                </button>
              </div>
            </FilterToolbar>

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
              <div className="flex-1 overflow-auto">
                <Table<OrgUserItem>
                  rowKey="id"
                  size="middle"
                  loading={loadingOrg}
                  columns={userColumns}
                  dataSource={filteredUsers}
                  scroll={{ x: 1080 }}
                  locale={{
                    emptyText: (
                      <div className="py-10">
                        <Empty
                          image={Empty.PRESENTED_IMAGE_SIMPLE}
                          description={
                            <div className="space-y-2">
                              <div className="text-xs text-slate-500">暂无匹配成员</div>
                              {(empKeyword || selectedDeptId) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEmpKeyword('');
                                    setSelectedDeptId(null);
                                  }}
                                  className="oa-btn-subtle h-7 px-3 text-xs"
                                >
                                  清空筛选
                                </button>
                              )}
                            </div>
                          }
                        />
                      </div>
                    ),
                  }}
                  pagination={{
                    current: tablePage,
                    pageSize: tablePageSize,
                    total: filteredUsers.length,
                    showSizeChanger: true,
                    pageSizeOptions: ['10', '20', '50'],
                    showTotal: (total, range) => (
                      <span className="text-xs tabular-nums text-slate-500">
                        第 {range[0]}-{range[1]} 条 / 共{' '}
                        <strong className="font-semibold text-slate-900">{total}</strong> 人
                      </span>
                    ),
                    onChange: (nextPage, nextSize) => {
                      setTablePage(nextPage);
                      setTablePageSize(nextSize);
                    },
                    style: { padding: '12px 16px', margin: 0, borderTop: '1px solid #EDF2F7' },
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================== 视图 2：组织角色 (orgrole) ===================== */}
      {activeSub === 'orgrole' && (
        <div className="flex min-w-0 flex-1 gap-4 overflow-hidden p-4">
          {/* 左侧 268px 独立白卡：可搜索分组角色列表 */}
          <div className="flex w-[268px] shrink-0 flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex shrink-0 items-center gap-1.5 border-b border-[#EDF2F7] px-3 py-2.5">
              <Input
                size="small"
                allowClear
                value={roleKeyword}
                onChange={(e) => setRoleKeyword(e.target.value)}
                prefix={<SearchOutlined className="text-slate-400" />}
                placeholder="搜索角色 / 拼音"
                className="flex-1 rounded-lg text-xs"
              />
              <Tooltip title="新建角色">
                <button
                  type="button"
                  onClick={() => openRoleModal(null)}
                  className="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-lg bg-[#2356D8] text-white shadow-sm transition hover:bg-[#1B44B0]"
                  aria-label="新建角色"
                >
                  <PlusOutlined className="text-xs" />
                </button>
              </Tooltip>
            </div>

            <div className="sidebar-scroll flex-1 overflow-y-auto px-2.5 py-2.5">
              {groupedRoles.length === 0 ? (
                <div className="py-10">
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={<span className="text-xs text-slate-400">无匹配角色</span>}
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  {groupedRoles.map((section) => (
                    <div key={section.group}>
                      <div className="mb-1 flex items-center justify-between px-2 text-[11px] font-semibold text-slate-400">
                        <span>{section.group}</span>
                        <span className="tabular-nums">{section.items.length}</span>
                      </div>
                      <div className="space-y-0.5">
                        {section.items.map((role) => {
                          const isActive = activeRole?.id === role.id;
                          return (
                            <div
                              key={role.id}
                              onClick={() => setSelectedRoleId(role.id)}
                              className={`group/role relative flex cursor-pointer items-center justify-between gap-1.5 rounded-lg py-1.5 pl-2.5 pr-2 text-xs transition ${
                                isActive
                                  ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                                  : 'font-medium text-slate-700 hover:bg-[#F8FAFC] hover:text-slate-900'
                              }`}
                            >
                              {isActive && (
                                <span className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-[#2356D8]" />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[12.5px]">
                                  <HighlightMatchText text={role.name} query={roleKeyword} />
                                </div>
                                <div className="mt-0.5 truncate text-[10.5px] font-normal text-slate-400">
                                  {DATA_SCOPE_META[role.dataScope].label}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openRoleModal(role);
                                  }}
                                  className="hidden h-5 w-5 items-center justify-center rounded text-slate-400 transition hover:bg-white hover:text-[#2356D8] group-hover/role:flex"
                                  title="编辑角色"
                                  aria-label={`编辑${role.name}`}
                                >
                                  <EditOutlined className="text-[11px]" />
                                </button>
                                <span
                                  className={`inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full px-1.5 text-[10.5px] tabular-nums ${
                                    isActive
                                      ? 'bg-white font-semibold text-[#1D46B8]'
                                      : 'bg-[#F1F5F9] text-slate-500'
                                  }`}
                                >
                                  {role.memberCount}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 右侧：数据范围策略 + 成员批量穿梭分配 */}
          {activeRole && (
            <div className="flex min-w-0 flex-1 flex-col gap-3.5 overflow-y-auto">
              <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E2E8F0] !px-4 !py-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[13.5px] font-semibold text-slate-900">
                    {activeRole.name}
                  </span>
                  <CodeChip
                    value={activeRole.code}
                    onCopied={(v) => pushToast(`已复制角色编码 ${v}`, 'info')}
                  />
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                      DATA_SCOPE_TAG_CLASS[activeRole.dataScope]
                    }`}
                  >
                    {DATA_SCOPE_ICON[activeRole.dataScope]}
                    {DATA_SCOPE_META[activeRole.dataScope].label}
                  </span>
                  <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                    {activeRole.memberCount} 人
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openRoleModal(activeRole)}
                    className="oa-btn-ghost h-8 px-3 text-xs"
                  >
                    <EditOutlined className="text-xs" />
                    编辑角色
                  </button>
                  <button
                    type="button"
                    disabled={!roleMembersDiff.dirty || savingRoleMembers}
                    onClick={() => void handleSaveRoleMembers()}
                    className="oa-btn-brand h-8 px-3.5 text-xs"
                  >
                    <CheckOutlined className="text-xs" />
                    {savingRoleMembers
                      ? '保存中...'
                      : roleMembersDiff.dirty
                      ? `保存成员变更 (+${roleMembersDiff.added} / -${roleMembersDiff.removed})`
                      : '成员已同步'}
                  </button>
                </div>
              </FilterToolbar>

              {/* 数据范围策略卡 */}
              <SurfaceCard
                title="数据范围策略"
                icon={<SafetyCertificateOutlined className="text-xs" />}
                badge={DATA_SCOPE_META[activeRole.dataScope].label}
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {DATA_SCOPE_OPTIONS.map((opt) => {
                    const selected = activeRole.dataScope === opt.code;
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        onClick={() => void handleSelectRoleScope(activeRole, opt.code)}
                        className={`relative flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-3 text-left transition ${
                          selected
                            ? 'border-[#2356D8] bg-[#EEF3FF]/75 text-[#1D46B8] shadow-[0_1px_4px_rgba(35,86,216,0.12)]'
                            : 'border-[#E2E8F0] bg-white text-slate-700 hover:border-[#9BB8FD] hover:bg-[#FAFBFD]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm ${
                              selected
                                ? 'bg-[#2356D8] text-white'
                                : 'bg-[#F3F6FA] text-slate-500'
                            }`}
                          >
                            {DATA_SCOPE_ICON[opt.code]}
                          </span>
                          <span className="text-[13px] font-semibold">{opt.label}</span>
                        </div>
                        {selected && (
                          <CheckCircleFilled className="shrink-0 text-sm text-[#2356D8]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </SurfaceCard>

              {/* 角色成员批量穿梭分配卡 */}
              <SurfaceCard
                title="成员批量分配"
                icon={<TeamOutlined className="text-xs" />}
                badge={`${draftRoleMemberIds.length} 人`}
                extra={
                  roleMembersDiff.dirty ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setDraftRoleMemberIds(activeRole.memberIds)}
                        className="oa-btn-ghost h-7 px-2.5 text-xs"
                      >
                        <RollbackOutlined className="text-[11px]" />
                        还原
                      </button>
                      <button
                        type="button"
                        disabled={savingRoleMembers}
                        onClick={() => void handleSaveRoleMembers()}
                        className="oa-btn-brand h-7 px-3 text-xs"
                      >
                        保存分配
                      </button>
                    </div>
                  ) : null
                }
              >
                <UserRoleTransfer
                  mode="role"
                  users={allUsers}
                  depts={depts}
                  targetKeys={draftRoleMemberIds}
                  onChange={(nextKeys) => setDraftRoleMemberIds(nextKeys)}
                  height={356}
                />
              </SurfaceCard>
            </div>
          )}
        </div>
      )}

      {/* ===================== 弹窗 1：新增 / 编辑部门 ===================== */}
      <Modal
        open={deptModalOpen}
        onClose={() => setDeptModalOpen(false)}
        title={deptModalMode === 'create' ? '新增部门' : `编辑部门 · ${editingDept?.name || ''}`}
        icon={<ApartmentOutlined />}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeptModalOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={savingDept}
              onClick={() => void handleSaveDept()}
              className="oa-btn-brand text-xs"
            >
              {savingDept ? '保存中...' : '保存'}
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">上级部门</label>
            <DeptTreeSelect
              depts={depts}
              value={deptFormParentId}
              onChange={(val) => setDeptFormParentId(typeof val === 'string' ? val : null)}
              includeRootOption
              excludeDeptId={editingDept?.id || null}
              placeholder="选择上级部门"
            />
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">部门名称 *</label>
              <Input
                value={deptFormName}
                onChange={(e) => setDeptFormName(e.target.value)}
                placeholder="例如：华南政企销售部"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">部门编码</label>
              <Input
                value={deptFormCode}
                onChange={(e) => setDeptFormCode(e.target.value)}
                placeholder="留空自动生成"
                className="font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">部门负责人</label>
              <EmployeeSelect
                users={allUsers}
                value={deptFormLeaderId}
                onChange={(val) => setDeptFormLeaderId(typeof val === 'string' ? val : null)}
                placeholder="选择负责人"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">同级排序号</label>
              <InputNumber
                min={0}
                max={9999}
                value={deptFormSortOrder}
                onChange={(v) => setDeptFormSortOrder(Number(v ?? 0))}
                className="w-full tabular-nums"
              />
            </div>
          </div>
        </div>
      </Modal>

      {/* ===================== 抽屉：新建成员 / 调岗与直属上级调整 ===================== */}
      <Drawer
        open={userDrawerOpen}
        onClose={() => setUserDrawerOpen(false)}
        title={editingUser ? `成员编辑 · ${editingUser.name}` : '新建成员'}
        badge={
          editingUser ? (
            <>
              <CodeChip value={editingUser.username} copyable={false} />
              <StatusBadge value={getUserStatusLabel(editingUser.status)} />
            </>
          ) : undefined
        }
        widthClass="max-w-xl"
        allowFullscreen={false}
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <div className="text-xs text-slate-400">
              {editingUser ? `入职日期：${editingUser.joinDate || '-'}` : '默认初始密码将在创建后生效'}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setUserDrawerOpen(false)}
                className="oa-btn-ghost text-xs"
              >
                取消
              </button>
              <button
                type="button"
                disabled={savingUser}
                onClick={() => void handleSaveUser()}
                className="oa-btn-brand text-xs"
              >
                {savingUser ? '保存中...' : '保存'}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          <DrawerSection title="基本信息" icon={<UserOutlined className="text-xs" />}>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">姓名 *</label>
                <Input
                  value={uName}
                  onChange={(e) => setUName(e.target.value)}
                  placeholder="请输入姓名"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">登录账号 *</label>
                <Input
                  value={uUsername}
                  disabled={Boolean(editingUser)}
                  onChange={(e) => setUUsername(e.target.value)}
                  placeholder="例如：zhangsan"
                  className="font-mono"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">手机号</label>
                <Input
                  value={uPhone}
                  onChange={(e) => setUPhone(e.target.value)}
                  placeholder="11位手机号"
                  className="font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">企业邮箱</label>
                <Input
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  placeholder="name@zhonganoa.cn"
                />
              </div>
            </div>
          </DrawerSection>

          <DrawerSection
            title="组织归属与汇报关系"
            icon={<ApartmentOutlined className="text-xs" />}
            tone="indigo"
          >
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">所属部门 *</label>
                  <DeptTreeSelect
                    depts={depts}
                    value={uDeptId}
                    onChange={(val) => setUDeptId(typeof val === 'string' ? val : null)}
                    placeholder="选择所属部门"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">岗位名称</label>
                  <Input
                    value={uTitle}
                    onChange={(e) => setUTitle(e.target.value)}
                    placeholder="例如：高级客户经理"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-600">直属上级</label>
                <EmployeeSelect
                  users={allUsers}
                  value={uManagerId}
                  onChange={(val) => setUManagerId(typeof val === 'string' ? val : null)}
                  excludeUserIds={editingUser ? [editingUser.id] : []}
                  placeholder="选择直属上级"
                />
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-600">组织角色（可多选）</label>
                <Select
                  mode="multiple"
                  allowClear
                  className="w-full"
                  value={uRoleIds}
                  onChange={(vals) => setURoleIds(vals)}
                  placeholder="分配组织角色"
                  options={roles.map((r) => ({
                    value: r.id,
                    label: `${r.name} · ${DATA_SCOPE_META[r.dataScope].label}`,
                  }))}
                />
              </div>

              <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-3">
                <span className="font-medium text-slate-600">账号状态</span>
                <Select
                  value={uStatus}
                  onChange={(val) => setUStatus(val)}
                  style={{ width: 140 }}
                  options={[
                    { value: 'active', label: '在职（正常）' },
                    { value: 'disabled', label: '已停用' },
                    { value: 'resigned', label: '已离职' },
                  ]}
                />
              </div>
            </div>
          </DrawerSection>
        </div>
      </Drawer>

      {/* ===================== 弹窗 2：一键重置密码 ===================== */}
      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={resetTarget ? `重置密码 · ${resetTarget.name}` : '重置密码'}
        icon={<KeyOutlined />}
        tone="amber"
        maxWidthClass="max-w-md"
        footer={
          resetResult ? (
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="oa-btn-brand text-xs"
            >
              完成
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="oa-btn-ghost text-xs"
              >
                取消
              </button>
              <button
                type="button"
                disabled={resettingPwd}
                onClick={() => void handleConfirmResetPwd()}
                className="oa-btn-brand text-xs"
              >
                {resettingPwd ? '处理中...' : '确认重置'}
              </button>
            </>
          )
        }
      >
        {resetTarget && !resetResult && (
          <div className="space-y-3.5 text-xs">
            <div className="flex items-center justify-between rounded-lg bg-[#F8FAFC] px-3.5 py-2.5">
              <AvatarChip name={resetTarget.name} showName />
              <CodeChip value={resetTarget.username} copyable={false} />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">
                自定义新密码（留空则自动生成临时密码）
              </label>
              <Input.Password
                value={resetCustomPwd}
                onChange={(e) => setResetCustomPwd(e.target.value)}
                placeholder="至少 8 位字母与数字组合"
              />
            </div>
          </div>
        )}

        {resetResult && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
              <span className="font-medium text-[#0F8A5F]">新临时密码已生效</span>
              <CodeChip
                value={resetResult.temporaryPassword}
                onCopied={() => pushToast('临时密码已复制', 'success')}
              />
            </div>
            <div className="text-[11.5px] text-slate-500">
              账号 <span className="font-mono text-slate-700">{resetResult.username}</span> 下次登录时需修改密码。
            </div>
          </div>
        )}
      </Modal>

      {/* ===================== 弹窗 3：工作交接穿梭弹窗 ===================== */}
      <Modal
        open={handoverOpen}
        onClose={() => setHandoverOpen(false)}
        title="工作交接"
        icon={<SwapOutlined />}
        tone="indigo"
        maxWidthClass="max-w-3xl"
        footerLeft={
          <span className="tabular-nums">
            已选待交接 {handoverSourceIds.length} 人 · 移交范围 {handoverScopes.length} 项
          </span>
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => setHandoverOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={submittingHandover}
              onClick={() => void handleSubmitHandover()}
              className="oa-btn-brand text-xs"
            >
              {submittingHandover ? '交接处理中...' : '确认执行交接'}
            </button>
          </>
        }
      >
        <div className="space-y-5 text-xs">
          {/* 1. 穿梭选择待交接成员 */}
          <UserRoleTransfer
            mode="handover"
            users={allUsers}
            depts={depts}
            targetKeys={handoverSourceIds}
            onlyActive={false}
            onChange={(nextKeys) => {
              setHandoverSourceIds(nextKeys);
              if (handoverTargetId && nextKeys.includes(handoverTargetId)) {
                setHandoverTargetId(null);
              }
            }}
            height={252}
          />

          {/* 2. 接收人与移交范围 */}
          <div className="grid grid-cols-1 gap-4 border-t border-[#EDF2F7] pt-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">交接接收人 *</label>
              <EmployeeSelect
                users={allUsers}
                value={handoverTargetId}
                onChange={(val) => setHandoverTargetId(typeof val === 'string' ? val : null)}
                excludeUserIds={handoverSourceIds}
                placeholder="选择接收同事"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">交接备注</label>
              <Input
                value={handoverRemark}
                onChange={(e) => setHandoverRemark(e.target.value)}
                placeholder="例如：调岗至华东区 / 离职交接"
              />
            </div>
          </div>

          <div>
            <label className="mb-2 block font-medium text-slate-600">移交业务范围</label>
            <div className="flex flex-wrap gap-2">
              {HANDOVER_SCOPE_OPTIONS.map((item) => {
                const active = handoverScopes.includes(item.key);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggleHandoverScope(item.key)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                        : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-[#CBD5E1]'
                    }`}
                  >
                    {active && <CheckOutlined className="text-[11px]" />}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 border-t border-[#EDF2F7] pt-3.5">
            <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
              <Switch
                size="small"
                checked={handoverFreeze}
                onChange={(checked) => setHandoverFreeze(checked)}
              />
              <span>交接后停用原账号</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
              <Switch
                size="small"
                checked={handoverMarkResigned}
                onChange={(checked) => {
                  setHandoverMarkResigned(checked);
                  if (checked) setHandoverFreeze(true);
                }}
              />
              <span>同步办理离职</span>
            </label>
          </div>
        </div>
      </Modal>

      {/* ===================== 弹窗 4：新建 / 编辑角色 ===================== */}
      <Modal
        open={roleModalOpen}
        onClose={() => setRoleModalOpen(false)}
        title={editingRole ? `编辑角色 · ${editingRole.name}` : '新建角色'}
        icon={<SafetyCertificateOutlined />}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRoleModalOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={savingRole}
              onClick={() => void handleSaveRole()}
              className="oa-btn-brand text-xs"
            >
              {savingRole ? '保存中...' : '保存'}
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">角色名称 *</label>
            <Input
              value={rName}
              onChange={(e) => setRName(e.target.value)}
              placeholder="例如：大区销售总监"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">角色编码</label>
              <Input
                value={rCode}
                onChange={(e) => setRCode(e.target.value)}
                placeholder="留空自动生成"
                className="font-mono"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">所属分组</label>
              <Select
                className="w-full"
                value={rGroup}
                onChange={(val) => setRGroup(val)}
                options={ROLE_GROUPS.map((g) => ({ value: g, label: g }))}
              />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">默认数据范围</label>
            <Select
              className="w-full"
              value={rScope}
              onChange={(val) => setRScope(val)}
              options={DATA_SCOPE_OPTIONS.map((opt) => ({
                value: opt.code,
                label: opt.label,
              }))}
            />
          </div>
        </div>
      </Modal>

      {/* ===================== 弹窗 5：成员个人权限微调 ===================== */}
      <Modal
        open={Boolean(overrideEmp)}
        onClose={() => setOverrideEmp(null)}
        title={overrideEmp ? `权限微调 · ${overrideEmp.name}` : '权限微调'}
        icon={<SafetyCertificateOutlined />}
        badge={
          overrideEmp ? (
            <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-medium text-[#1D46B8]">
              {overrideEmp.primaryRole}
            </span>
          ) : undefined
        }
        maxWidthClass="max-w-lg"
      >
        {overrideEmp && (
          <div className="divide-y divide-[#EDF2F7] text-xs">
            {USER_OVERRIDE_PERMS.map((perm) => {
              const found = userActionOverrides.find(
                (o) =>
                  (o.userId === overrideEmp.id || o.userName === overrideEmp.name) &&
                  o.permission === perm.code
              );
              const cur = found ? found.effect : 'DEFAULT';
              return (
                <div
                  key={perm.code}
                  className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                >
                  <span className="font-medium text-slate-800">{perm.label}</span>
                  <div className="flex items-center gap-1">
                    {(['DEFAULT', 'ALLOW', 'DENY'] as const).map((eff) => (
                      <button
                        key={eff}
                        type="button"
                        onClick={() =>
                          setUserActionOverride(
                            overrideEmp.id,
                            overrideEmp.name,
                            perm.code,
                            eff === 'DEFAULT' ? 'CLEAR' : eff,
                            '组织成员权限微调'
                          )
                        }
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                          cur === eff
                            ? eff === 'DENY'
                              ? 'bg-[#DC2626] text-white'
                              : eff === 'ALLOW'
                              ? 'bg-[#0F8A5F] text-white'
                              : 'bg-[#2356D8] text-white'
                            : 'bg-[#F8FAFC] text-slate-500 ring-1 ring-[#DCE3EE] hover:text-slate-900'
                        }`}
                      >
                        {eff === 'DEFAULT' ? '跟随角色' : eff === 'ALLOW' ? '允许' : '禁止'}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Modal>
    </div>
  );
};
