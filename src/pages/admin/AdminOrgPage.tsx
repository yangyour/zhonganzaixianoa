import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Input, InputNumber, Select, Switch } from 'antd';
import { ChevronDown, ChevronRight, Layers, Loader2 } from 'lucide-react';
import {
  ApartmentOutlined,
  CheckOutlined,
  ExclamationCircleOutlined,
  KeyOutlined,
  SafetyCertificateOutlined,
  SwapOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { BRAND_CONFIG } from '@/config/brand';
import { IS_DMP } from '@/config/productLine';
import { AdminSidebar } from '@/components/layout/AdminSidebar';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  DeptTreeSelect,
  EmployeeSelect,
  matchPinyinQuery,
} from '@/components/ui/OrgEnterprisePickers';
import { AvatarChip } from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import { EnterprisePeoplePickerPanel } from '@/components/admin/EnterprisePeoplePickerModal';
import { OrgMembersWorkspace } from '@/components/admin/OrgMembersWorkspace';
import { OrgRoleGovernanceStudio } from '@/components/admin/OrgRoleGovernanceStudio';
import { OrgSharingPolicyModal } from '@/components/admin/OrgSharingPolicyModal';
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
  getOrgSharingPolicy,
  handoverOrgUser,
  listOrgDepts,
  listOrgRoles,
  listOrgUsers,
  listUserPostings,
  moveOrgDeptOrder,
  reorderOrgDept,
  resetOrgUserPassword,
  saveUserPostings,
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
import { listAdminPosts } from '@/services/api/adminFoundation.api';
import { AdminPostManagePage } from '@/pages/admin/AdminPostManagePage';
import { useOAStore } from '@/store/OAStoreContext';
import type { DataScopeMode, OrgMode, OrgSharingPolicy, PermissionCode } from '@/types/oa';
import {
  DEFAULT_ORG_SHARING_POLICY,
  ORG_MODE_CHANGED_EVENT,
  getActiveOrgMode,
} from '@/utils/orgModeStore';

const USER_OVERRIDE_PERMS: { code: PermissionCode; label: string }[] = [
  { code: 'data:export', label: '导出 Excel / CSV' },
  { code: 'data:download', label: '下载附件 / 导出 PDF' },
  { code: 'data:batchDelete', label: '批量删除单据' },
  { code: 'field:unmaskPhone', label: '查看客户手机明文' },
  { code: 'field:unmaskAmount', label: '查看合同金额明文' },
];

const DEFAULT_ROLE_GROUPS: OrgRoleGroup[] = ['企业核心角色', '系统角色'];

function normalizeBrandLabel(label?: string | null): string {
  return (label || '').replace(/龙讯智数/g, '龙讯智算').trim();
}

function getUserStatusLabel(status: OrgUserStatus): string {
  if (status === 'active') return '在职';
  if (status === 'disabled') return '已停用';
  return '已离职';
}

export const AdminOrgPage: React.FC = () => {
  const { sub = 'orguser' } = useParams();
  const activeSub =
    sub === 'orgrole' ? 'orgrole' : sub === 'post' || sub === 'orgpost' ? 'post' : 'orguser';
  const navigate = useNavigate();

  const {
    user,
    userActionOverrides,
    setUserActionOverride,
    setRoleDataScope,
    pushToast,
  } = useOAStore();

  // 基础组织数据（支持总代 / 代理商双组织架构切换）
  const [orgMode, setOrgMode] = useState<OrgMode>(() => getActiveOrgMode());
  const postingReqSeqRef = useRef(0);

  useEffect(() => {
    const syncMode = () => {
      const next = getActiveOrgMode();
      setOrgMode((prev) => {
        if (prev !== next) setSelectedDeptId(null);
        return next;
      });
    };
    window.addEventListener(ORG_MODE_CHANGED_EVENT, syncMode);
    return () => window.removeEventListener(ORG_MODE_CHANGED_EVENT, syncMode);
  }, []);
  const [depts, setDepts] = useState<OrgDeptNode[]>([]);
  const [otherOrgDepts, setOtherOrgDepts] = useState<OrgDeptNode[]>([]);
  const [allUsers, setAllUsers] = useState<OrgUserItem[]>([]);
  const [companyUsers, setCompanyUsers] = useState<OrgUserItem[]>([]);
  const [roles, setRoles] = useState<OrgRoleItem[]>([]);
  const [sharingPolicy, setSharingPolicy] = useState<OrgSharingPolicy>(DEFAULT_ORG_SHARING_POLICY);
  const [sharingModalOpen, setSharingModalOpen] = useState(false);
  const [postCount, setPostCount] = useState<number | undefined>(undefined);
  const [loadingOrg, setLoadingOrg] = useState(false);

  // 部门与成员视图状态
  const [selectedDeptId, setSelectedDeptId] = useState<string | null>(null);
  const [includeSubDept, setIncludeSubDept] = useState(true);
  const [empTab, setEmpTab] = useState<'active' | 'resigned'>('active');
  const [empKeyword, setEmpKeyword] = useState('');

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

  // 成员新建 / 编辑抽屉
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
  const [postingSectionOpen, setPostingSectionOpen] = useState(false);
  const [dualPostingEnabled, setDualPostingEnabled] = useState(false);
  const [dualDeptId, setDualDeptId] = useState<string | null>(null);
  const [dualPostTitle, setDualPostTitle] = useState('');
  const [dualManagerId, setDualManagerId] = useState<string | null>(null);
  const [dualRoleIds, setDualRoleIds] = useState<string[]>([]);
  const [dualDataScope, setDualDataScope] = useState<DataScopeMode>('DEPT_AND_SUB');
  const [loadingPostings, setLoadingPostings] = useState(false);
  const [loadedPostingsPrimaryMode, setLoadedPostingsPrimaryMode] = useState<OrgMode | null>(null);
  const [savingUser, setSavingUser] = useState(false);

  // 重置密码弹窗
  const [resetTarget, setResetTarget] = useState<OrgUserItem | null>(null);
  const [resetCustomPwd, setResetCustomPwd] = useState('');
  const [resetResult, setResetResult] = useState<ResetPasswordResult | null>(null);
  const [resettingPwd, setResettingPwd] = useState(false);

  // 工作交接弹窗（采用飞书三段选人面板，彻底移除老式穿梭框）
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

  // 办理离职二次确认弹窗
  const [resignConfirmUser, setResignConfirmUser] = useState<OrgUserItem | null>(null);
  const [submittingResign, setSubmittingResign] = useState(false);

  // 个人权限微调弹窗
  const [overrideEmp, setOverrideEmp] = useState<OrgUserItem | null>(null);

  // 角色新建 / 编辑弹窗
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<OrgRoleItem | null>(null);
  const [rName, setRName] = useState('');
  const [rCode, setRCode] = useState('');
  const [rGroup, setRGroup] = useState<OrgRoleGroup>('企业核心角色');
  const [rScope, setRScope] = useState<DataScopeMode>('DEPT_AND_SUB');
  const [savingRole, setSavingRole] = useState(false);

  useEffect(() => {
    const label =
      activeSub === 'orgrole' ? '角色管理' : activeSub === 'post' ? '岗位管理' : '部门与成员';
    const targetTitle = `${label} · ${BRAND_CONFIG.shortName}`;
    document.title = targetTitle;
    const rafId = window.requestAnimationFrame(() => {
      document.title = targetTitle;
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activeSub]);

  const otherOrgMode: OrgMode = orgMode === 'distributor' ? 'reseller' : 'distributor';

  const loadAllOrgData = useCallback(async () => {
    setLoadingOrg(true);
    try {
      const [deptTree, otherTree, orgUserRes, companyUserRes, roleList, policy] = await Promise.all([
        listOrgDepts(orgMode),
        listOrgDepts(otherOrgMode),
        listOrgUsers({ status: 'all', orgMode }),
        listOrgUsers({ status: 'all' }),
        listOrgRoles(),
        getOrgSharingPolicy(),
      ]);
      setDepts(deptTree);
      setOtherOrgDepts(otherTree);
      setAllUsers(orgUserRes.items);
      setCompanyUsers(companyUserRes.items);
      setRoles(roleList);
      setSharingPolicy(policy);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '组织数据加载失败', 'error');
    } finally {
      setLoadingOrg(false);
    }
  }, [orgMode, otherOrgMode, pushToast]);

  useEffect(() => {
    void loadAllOrgData();
  }, [loadAllOrgData]);

  useEffect(() => {
    if (activeSub === 'post' || postCount !== undefined) return;
    let cancelled = false;
    void listAdminPosts()
      .then((list) => {
        if (!cancelled) setPostCount(list.length);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeSub, postCount]);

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
  const activeOnlyUsers = useMemo(
    () => companyUsers.filter((u) => u.status === 'active'),
    [companyUsers]
  );
  const combinedDepts = useMemo(() => [...depts, ...otherOrgDepts], [depts, otherOrgDepts]);

  const availableRoleGroups = useMemo(() => {
    const set = new Set<string>();
    roles.forEach((r) => {
      const g = normalizeBrandLabel(r.group);
      if (g) set.add(g);
    });
    DEFAULT_ROLE_GROUPS.forEach((g) => set.add(g));
    return Array.from(set);
  }, [roles]);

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

  const isProtectedAdminUser = useCallback(
    (target: OrgUserItem) =>
      target.username === 'admin' || target.username === user?.username,
    [user?.username]
  );

  // ===================== 部门 CRUD =====================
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
          orgMode,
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
      if (selectedDeptId === dept.id) setSelectedDeptId(null);
      await loadAllOrgData();
      pushToast(`已删除部门「${dept.name}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '无法删除部门', 'error');
    }
  };

  const handleMoveDeptSort = async (dept: OrgDeptNode, direction: 'up' | 'down') => {
    try {
      const nextTree = await moveOrgDeptOrder(dept.id, direction, orgMode);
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
      const nextTree = await reorderOrgDept(info.dragId, info.targetId, info.position, orgMode);
      setDepts(nextTree);
      pushToast('部门层级与排序已更新', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '拖拽调整失败', 'error');
    }
  };

  // ===================== 成员 CRUD 与批量操作 =====================
  const openUserDrawer = (target: OrgUserItem | null) => {
    const reqSeq = ++postingReqSeqRef.current;
    setEditingUser(target);
    const defaultOtherDeptId = flattenDeptTree(otherOrgDepts)[1]?.id || otherOrgDepts[0]?.id || null;
    if (target) {
      setUName(target.name);
      setUUsername(target.username);
      setUPhone(target.phone);
      setUEmail(target.email || '');
      setUDeptId(target.deptId);
      setUTitle(target.title);
      setUManagerId(target.managerId);
      setURoleIds(target.roleIds);
      setUStatus(target.status);
      setDualPostingEnabled(false);
      setPostingSectionOpen(false);
      setDualDeptId(defaultOtherDeptId);
      setDualPostTitle('');
      setDualManagerId(null);
      setDualRoleIds([]);
      setDualDataScope('DEPT_AND_SUB');
      setLoadingPostings(true);
      setLoadedPostingsPrimaryMode(null);
      void listUserPostings(target.id)
        .then((postings) => {
          if (reqSeq !== postingReqSeqRef.current) return;
          const primary = postings.find((p) => p.isPrimary && p.status === 'active');
          setLoadedPostingsPrimaryMode(primary?.orgMode || orgMode);
          const secondary = postings.find((p) => p.orgMode === otherOrgMode && p.status === 'active');
          if (secondary) {
            setDualPostingEnabled(true);
            setPostingSectionOpen(true);
            setDualDeptId(secondary.deptId);
            setDualPostTitle(secondary.postTitle);
            setDualManagerId(secondary.managerId || null);
            setDualRoleIds(secondary.roleIds);
            setDualDataScope(secondary.dataScope);
          }
        })
        .catch(() => {
          if (reqSeq !== postingReqSeqRef.current) return;
          setLoadedPostingsPrimaryMode(orgMode);
        })
        .finally(() => {
          if (reqSeq !== postingReqSeqRef.current) return;
          setLoadingPostings(false);
        });
    } else {
      setLoadingPostings(false);
      setLoadedPostingsPrimaryMode(orgMode);
      setUName('');
      setUUsername('');
      setUPhone('');
      setUEmail('');
      setUDeptId(selectedDeptId || flatDepts[1]?.id || flatDepts[0]?.id || null);
      setUTitle('');
      setUManagerId(selectedDept?.leaderId || allUsers[0]?.id || null);
      const defaultRole =
        roles.find(
          (r) => r.id === 'role:sales' || r.code === 'ROLE_SALES_STAFF' || r.name === '销售职员'
        ) || roles[0];
      setURoleIds(defaultRole ? [defaultRole.id] : []);
      setUStatus('active');
      setDualPostingEnabled(false);
      setPostingSectionOpen(false);
      setDualDeptId(defaultOtherDeptId);
      setDualPostTitle('');
      setDualManagerId(null);
      setDualRoleIds(defaultRole ? [defaultRole.id] : []);
      setDualDataScope('SELF_ONLY');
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
    if (dualPostingEnabled && !dualDeptId) {
      pushToast('请选择跨组织兼岗部门', 'warning');
      return;
    }
    if (loadingPostings) {
      pushToast('正在读取兼岗配置，请稍候保存', 'info');
      return;
    }
    setSavingUser(true);
    try {
      let savedUser: OrgUserItem;
      if (editingUser) {
        savedUser = await updateOrgUser(editingUser.id, {
          name: uName.trim(),
          phone: uPhone.trim(),
          email: uEmail.trim(),
          deptId: uDeptId,
          title: uTitle.trim() || '职员',
          managerId: uManagerId,
          roleIds: uRoleIds,
          status: uStatus,
          orgMode,
        });
      } else {
        savedUser = await createOrgUser({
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
      }

      const primaryDept = findDeptById(depts, uDeptId);
      const primaryRole = roles.find((r) => r.id === uRoleIds[0]);
      const primaryMode = loadedPostingsPrimaryMode || orgMode;
      const nextPostings: Array<{
        orgMode: OrgMode;
        deptId: string;
        deptName: string;
        postTitle: string;
        roleIds: string[];
        roleName: string;
        managerId: string | null;
        dataScope: DataScopeMode;
        isPrimary: boolean;
        status: 'active' | 'disabled';
      }> = [
        {
          orgMode,
          deptId: uDeptId,
          deptName: primaryDept?.name || savedUser.deptName,
          postTitle: uTitle.trim() || savedUser.title || '职员',
          roleIds: uRoleIds,
          roleName: primaryRole?.name || savedUser.primaryRole,
          managerId: uManagerId,
          dataScope: primaryRole?.dataScope || savedUser.dataScope,
          isPrimary: primaryMode === orgMode || !dualPostingEnabled,
          status: 'active',
        },
      ];
      if (dualPostingEnabled && dualDeptId) {
        const secondDept = findDeptById(otherOrgDepts, dualDeptId);
        const secondRole = roles.find((r) => r.id === dualRoleIds[0]);
        nextPostings.push({
          orgMode: otherOrgMode,
          deptId: dualDeptId,
          deptName: secondDept?.name || '',
          postTitle: dualPostTitle.trim() || uTitle.trim() || '兼岗成员',
          roleIds: dualRoleIds.length ? dualRoleIds : uRoleIds,
          roleName: secondRole?.name || primaryRole?.name || '普通成员',
          managerId: dualManagerId,
          dataScope: dualDataScope,
          isPrimary: primaryMode === otherOrgMode,
          status: 'active',
        });
      }
      await saveUserPostings(savedUser.id, nextPostings);
      pushToast(
        editingUser
          ? `已保存 ${uName.trim()} 的岗位与兼岗信息`
          : `成员 ${uName.trim()} 已创建`,
        'success'
      );
      await loadAllOrgData();
      setUserDrawerOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存成员失败', 'error');
    } finally {
      setSavingUser(false);
    }
  };

  const handleToggleUserStatus = async (targetUser: OrgUserItem, enabled: boolean) => {
    if (!enabled && isProtectedAdminUser(targetUser)) {
      pushToast('超级管理员不可停用', 'warning');
      return;
    }
    try {
      await updateOrgUser(targetUser.id, { status: enabled ? 'active' : 'disabled' });
      await loadAllOrgData();
      pushToast(enabled ? `已启用 ${targetUser.name}` : `已停用 ${targetUser.name}`, 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '状态切换失败', 'error');
    }
  };

  const handleQuickUpdateUserRoles = async (target: OrgUserItem, nextRoleIds: string[]) => {
    try {
      await updateOrgUser(target.id, { roleIds: nextRoleIds, orgMode });
      await loadAllOrgData();
      pushToast(`已更新 ${target.name} 的组织角色`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '更新角色失败', 'error');
    }
  };

  const handleBatchMoveDept = async (userIds: string[], targetDeptId: string) => {
    try {
      await Promise.all(userIds.map((id) => updateOrgUser(id, { deptId: targetDeptId, orgMode })));
      await loadAllOrgData();
      const targetDept = findDeptById(depts, targetDeptId);
      pushToast(`已将 ${userIds.length} 名成员调岗至「${targetDept?.name || '目标部门'}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '批量调部门失败', 'error');
    }
  };

  const handleBatchAssignRoles = async (userIds: string[], roleIds: string[]) => {
    try {
      await Promise.all(userIds.map((id) => updateOrgUser(id, { roleIds, orgMode })));
      await loadAllOrgData();
      pushToast(`已为 ${userIds.length} 名成员批量更新角色`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '批量改角色失败', 'error');
    }
  };

  const handleBatchDisable = async (userIds: string[]) => {
    const byId = new Map(allUsers.map((u) => [u.id, u]));
    const allowed = userIds.filter((id) => {
      const target = byId.get(id);
      return target && !isProtectedAdminUser(target);
    });
    if (allowed.length === 0) {
      pushToast('所选账号均受超管保护，无法停用', 'warning');
      return;
    }
    try {
      await Promise.all(allowed.map((id) => updateOrgUser(id, { status: 'disabled' })));
      await loadAllOrgData();
      pushToast(`已批量停用 ${allowed.length} 个账号`, 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '批量停用失败', 'error');
    }
  };

  const handleChangeEmploymentStatus = async (target: OrgUserItem, nextStatus: OrgUserStatus) => {
    try {
      await updateOrgUser(target.id, { status: nextStatus });
      await loadAllOrgData();
      pushToast(
        nextStatus === 'resigned'
          ? `已为 ${target.name} 办理离职`
          : `已恢复 ${target.name} 在职状态`,
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '操作失败', 'error');
    }
  };

  const handleConfirmResign = async () => {
    if (!resignConfirmUser) return;
    setSubmittingResign(true);
    try {
      await handleChangeEmploymentStatus(resignConfirmUser, 'resigned');
      setResignConfirmUser(null);
    } finally {
      setSubmittingResign(false);
    }
  };

  // ===================== 重置密码 & 工作交接 =====================
  const openResetPwdModal = (target: OrgUserItem) => {
    setResetTarget(target);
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

  const openHandoverModal = (
    preselectedUsers?: OrgUserItem[],
    opts?: { markResigned?: boolean }
  ) => {
    setHandoverSourceIds(preselectedUsers?.map((u) => u.id) || []);
    setHandoverTargetId(null);
    setHandoverScopes([
      'customers',
      'opportunities',
      'contracts',
      'pendingWorkflows',
      'workOrders',
    ]);
    setHandoverFreeze(true);
    setHandoverMarkResigned(Boolean(opts?.markResigned));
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
      pushToast('请先选择待交接成员', 'warning');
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

  // ===================== 角色治理 CRUD =====================
  const openRoleModal = (role: OrgRoleItem | null) => {
    setEditingRole(role);
    if (role) {
      setRName(role.name);
      setRCode(role.code);
      setRGroup(normalizeBrandLabel(role.group) || availableRoleGroups[0] || '龙讯智算');
      setRScope(role.dataScope);
    } else {
      setRName('');
      setRCode('');
      setRGroup(availableRoleGroups[0] || '企业核心角色');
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
      const normalizedGroup = normalizeBrandLabel(rGroup) || rGroup;
      if (editingRole) {
        await updateOrgRole(editingRole.id, {
          name: rName.trim(),
          code: rCode.trim() || undefined,
          group: normalizedGroup,
          dataScope: rScope,
        });
        pushToast('角色已更新', 'success');
      } else {
        await createOrgRole({
          name: rName.trim(),
          code: rCode.trim() || undefined,
          group: normalizedGroup,
          dataScope: rScope,
        });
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
      if (role.name.includes('交付总监') || role.name.includes('售后经理')) {
        setRoleDataScope('delivery', nextScope);
      } else if (role.name.includes('售后') || role.name.includes('交付')) {
        setRoleDataScope('aftersales', nextScope);
      } else if (role.name.includes('续费') || role.name.includes('经营')) {
        setRoleDataScope('operation', nextScope);
      } else if (role.name.includes('人事') || role.name.includes('HR')) {
        setRoleDataScope('hr', nextScope);
      } else if (role.name.includes('总监') || role.name.includes('经理')) {
        setRoleDataScope('director', nextScope);
      } else if (role.name.includes('售前')) {
        setRoleDataScope('presales', nextScope);
      } else if (role.name.includes('销售')) {
        setRoleDataScope('sales', nextScope);
        setRoleDataScope('sales_peer', nextScope);
      } else if (role.name.includes('商务') || role.name.includes('财务')) {
        setRoleDataScope('finance', nextScope);
      }
      pushToast(`「${role.name}」数据范围已切换为 ${DATA_SCOPE_META[nextScope].label}`, 'success');
      await loadAllOrgData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '更新数据范围失败', 'error');
    }
  };

  const handleAssignRoleMembers = async (role: OrgRoleItem, nextMemberIds: string[]) => {
    try {
      await assignOrgRoleMembers(role.id, nextMemberIds);
      await loadAllOrgData();
      pushToast(`已更新「${role.name}」成员分配（${nextMemberIds.length} 人）`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '更新角色成员失败', 'error');
    }
  };

  const orgNavItems = [
    { id: 'orguser', label: '部门与成员', icon: 'UsersRound', count: activeGroupCount },
    { id: 'orgrole', label: '角色管理', icon: 'Shield', count: roles.length },
    { id: 'post', label: '岗位管理', icon: 'Briefcase', count: postCount },
  ];

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#F7F9FC]">
      <AdminSidebar
        title="组织与岗位"
        icon="Users"
        accentGradient="from-[#2356D8] to-[#1B44B0]"
        layoutId="admin-org-nav"
        activeId={activeSub}
        onSelect={(id) => navigate(`/admin/organization/${id}`)}
        items={orgNavItems}
      />

      {/* ===================== 视图 1：部门与成员（方案 A · 现代通讯录工作台） ===================== */}
      {activeSub === 'orguser' && (
        <OrgMembersWorkspace
          orgMode={IS_DMP ? orgMode : undefined}
          distributorLabel={sharingPolicy.distributorLabel}
          resellerLabel={sharingPolicy.resellerLabel}
          onChangeOrgMode={
            IS_DMP && sharingPolicy.enableDualOrg
              ? (nextMode) => {
                  setOrgMode(nextMode);
                  setSelectedDeptId(null);
                }
              : undefined
          }
          onOpenSharingPolicy={IS_DMP ? () => setSharingModalOpen(true) : undefined}
          depts={depts}
          allUsers={allUsers}
          filteredUsers={filteredUsers}
          roles={roles}
          loading={loadingOrg}
          selectedDeptId={selectedDeptId}
          selectedDept={selectedDept}
          includeSubDept={includeSubDept}
          empTab={empTab}
          empKeyword={empKeyword}
          activeGroupCount={activeGroupCount}
          resignedCount={resignedCount}
          isProtectedAdminUser={isProtectedAdminUser}
          onSelectDept={setSelectedDeptId}
          onToggleIncludeSubDept={() => setIncludeSubDept((prev) => !prev)}
          onChangeEmpTab={setEmpTab}
          onChangeEmpKeyword={setEmpKeyword}
          onAddDept={(parent) => openDeptModal('create', parent)}
          onEditDept={(dept) => openDeptModal('edit', dept)}
          onDeleteDept={(dept) => void handleDeleteDept(dept)}
          onMoveDeptSort={(dept, dir) => void handleMoveDeptSort(dept, dir)}
          onDropDept={(info) => void handleDropDept(info)}
          onOpenUserDrawer={openUserDrawer}
          onOpenHandover={openHandoverModal}
          onOpenResetPwd={openResetPwdModal}
          onOpenOverride={setOverrideEmp}
          onOpenResignConfirm={setResignConfirmUser}
          onToggleUserStatus={handleToggleUserStatus}
          onRestoreResigned={(target) => handleChangeEmploymentStatus(target, 'active')}
          onQuickUpdateUserRoles={handleQuickUpdateUserRoles}
          onBatchMoveDept={handleBatchMoveDept}
          onBatchAssignRoles={handleBatchAssignRoles}
          onBatchDisable={handleBatchDisable}
          onNotify={pushToast}
        />
      )}

      {/* ===================== 视图 2：角色管理（R2 + R3 全景矩阵 × 拖拽棋盘 × 血缘图谱） ===================== */}
      {activeSub === 'orgrole' && (
        <OrgRoleGovernanceStudio
          roles={roles}
          allUsers={companyUsers.length ? companyUsers : allUsers}
          depts={combinedDepts.length ? combinedDepts : depts}
          loading={loadingOrg}
          userActionOverrides={userActionOverrides}
          isProtectedAdminUser={isProtectedAdminUser}
          onOpenRoleModal={openRoleModal}
          onSelectRoleScope={handleSelectRoleScope}
          onAssignRoleMembers={handleAssignRoleMembers}
          onOpenOverride={setOverrideEmp}
          onNavigateAuthCenter={() => navigate('/admin/system/portal-auth')}
          onNotify={pushToast}
        />
      )}

      {/* ===================== 视图 3：岗位管理 (post) ===================== */}
      {activeSub === 'post' && (
        <div className="min-w-0 flex-1 overflow-y-auto bg-[#F7F9FC]">
          <AdminPostManagePage onCountChange={setPostCount} />
        </div>
      )}

      {/* ===================== 弹窗 1：新增 / 编辑部门 ===================== */}
      <Modal
        open={deptModalOpen}
        onClose={() => !savingDept && setDeptModalOpen(false)}
        title={deptModalMode === 'create' ? '新增部门' : `编辑部门 · ${editingDept?.name || ''}`}
        badge={
          IS_DMP ? (
            <span className="rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-medium text-[#1D46B8]">
              {orgMode === 'distributor' ? sharingPolicy.distributorLabel : sharingPolicy.resellerLabel}
            </span>
          ) : undefined
        }
        icon={<ApartmentOutlined />}
        footer={
          <>
            <button
              type="button"
              disabled={savingDept}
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
              {savingDept && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{savingDept ? '保存中...' : '保存'}</span>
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
                users={companyUsers.length ? companyUsers : allUsers}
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

      {/* ===================== 抽屉：新建成员 / 完整编辑与调岗 ===================== */}
      <Drawer
        open={userDrawerOpen}
        onClose={() => !savingUser && setUserDrawerOpen(false)}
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
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-slate-400">
              {editingUser ? `入职日期：${editingUser.joinDate || '-'}` : '创建后可通过“重置密码”设置登录密码'}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                disabled={savingUser}
                onClick={() => setUserDrawerOpen(false)}
                className="oa-btn-ghost min-h-[36px] text-xs md:min-h-0"
              >
                取消
              </button>
              <button
                type="button"
                disabled={savingUser || loadingPostings}
                onClick={() => void handleSaveUser()}
                className="oa-btn-brand min-h-[36px] text-xs md:min-h-0"
              >
                {(savingUser || loadingPostings) && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{savingUser ? '保存中...' : loadingPostings ? '加载兼岗...' : '保存'}</span>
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
            tone="brand"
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
                  users={companyUsers.length ? companyUsers : allUsers}
                  value={uManagerId}
                  onChange={(val) => setUManagerId(typeof val === 'string' ? val : null)}
                  excludeUserIds={editingUser ? [editingUser.id] : []}
                  placeholder="选择直属上级"
                />
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-600">组织角色</label>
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
                  disabled={Boolean(editingUser && isProtectedAdminUser(editingUser))}
                  onChange={(val) => setUStatus(val)}
                  style={{ width: 140 }}
                  options={[
                    { value: 'active', label: '在职' },
                    { value: 'disabled', label: '已停用' },
                    { value: 'resigned', label: '已离职' },
                  ]}
                />
              </div>
            </div>
          </DrawerSection>

          {IS_DMP && sharingPolicy.enableDualOrg && (
          <div className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-3">
            <button
              type="button"
              onClick={() => setPostingSectionOpen((v) => !v)}
              className="flex w-full items-center justify-between rounded-lg py-0.5 text-left transition hover:text-[#1D46B8]"
            >
              <span className="flex items-center gap-2 font-semibold text-slate-800">
                {postingSectionOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                )}
                <Layers className="h-3.5 w-3.5 text-[#2356D8]" />
                <span>跨组织兼岗任职</span>
              </span>
              <span
                className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                  loadingPostings
                    ? 'bg-slate-100 text-slate-500'
                    : dualPostingEnabled
                    ? 'bg-[#EEF3FF] text-[#1D46B8]'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {loadingPostings
                  ? '读取中...'
                  : dualPostingEnabled
                  ? `已兼任 · ${otherOrgMode === 'distributor' ? sharingPolicy.distributorLabel : sharingPolicy.resellerLabel}`
                  : '未配置'}
              </span>
            </button>

            <AnimatePresence initial={false}>
              {postingSectionOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div className="space-y-3.5 pt-3">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-700">
                        兼任「{otherOrgMode === 'distributor' ? sharingPolicy.distributorLabel : sharingPolicy.resellerLabel}」岗位
                      </span>
                      <Switch
                        size="small"
                        checked={dualPostingEnabled}
                        onChange={(checked) => setDualPostingEnabled(checked)}
                      />
                    </div>

                    {dualPostingEnabled && (
                      <div className="space-y-3 border-t border-[#EDF2F7] pt-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="mb-1.5 block font-medium text-slate-600">兼岗部门 *</label>
                            <DeptTreeSelect
                              depts={otherOrgDepts}
                              value={dualDeptId}
                              onChange={(val) => setDualDeptId(typeof val === 'string' ? val : null)}
                              placeholder="选择第二组织部门"
                            />
                          </div>
                          <div>
                            <label className="mb-1.5 block font-medium text-slate-600">兼岗岗位名称</label>
                            <Input
                              value={dualPostTitle}
                              onChange={(e) => setDualPostTitle(e.target.value)}
                              placeholder="例如：华南核心渠道经理"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="mb-1.5 block font-medium text-slate-600">兼岗直属上级</label>
                            <EmployeeSelect
                              users={companyUsers.length ? companyUsers : allUsers}
                              value={dualManagerId}
                              onChange={(val) => setDualManagerId(typeof val === 'string' ? val : null)}
                              excludeUserIds={editingUser ? [editingUser.id] : []}
                              placeholder="选择直属上级"
                            />
                          </div>
                          <div>
                            <label className="mb-1.5 block font-medium text-slate-600">兼岗数据范围</label>
                            <Select
                              className="w-full"
                              value={dualDataScope}
                              onChange={(val) => setDualDataScope(val)}
                              options={DATA_SCOPE_OPTIONS.map((opt) => ({
                                value: opt.code,
                                label: opt.label,
                              }))}
                            />
                          </div>
                        </div>

                        <div>
                          <label className="mb-1.5 block font-medium text-slate-600">兼岗角色</label>
                          <Select
                            mode="multiple"
                            allowClear
                            className="w-full"
                            value={dualRoleIds}
                            onChange={(vals) => setDualRoleIds(vals)}
                            placeholder="分配第二组织角色"
                            options={roles.map((r) => ({
                              value: r.id,
                              label: `${r.name} · ${DATA_SCOPE_META[r.dataScope].label}`,
                            }))}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          )}
        </div>
      </Drawer>

      <OrgSharingPolicyModal
        open={sharingModalOpen}
        policy={sharingPolicy}
        onClose={() => setSharingModalOpen(false)}
        onSaved={(next) => {
          setSharingPolicy(next);
          if (!next.enableDualOrg) {
            setOrgMode(next.defaultOrgMode);
            setSelectedDeptId(null);
          }
          void loadAllOrgData();
        }}
        onNotify={pushToast}
      />

      {/* ===================== 弹窗 2：一键重置密码 ===================== */}
      <Modal
        open={Boolean(resetTarget)}
        onClose={() => !resettingPwd && setResetTarget(null)}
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
                disabled={resettingPwd}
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
                {resettingPwd && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{resettingPwd ? '处理中...' : '确认重置'}</span>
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
                新密码
              </label>
              <Input.Password
                value={resetCustomPwd}
                onChange={(e) => setResetCustomPwd(e.target.value)}
                placeholder="留空自动生成临时密码，自定义需至少 8 位字母与数字"
              />
            </div>
          </div>
        )}

        {resetResult && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
              <span className="font-medium text-[#0F8A5F]">
                {resetResult.temporaryPassword ? '临时密码已生效' : '新密码已生效'}
              </span>
              {resetResult.temporaryPassword && (
                <CodeChip
                  value={resetResult.temporaryPassword}
                  onCopied={() => pushToast('临时密码已复制', 'success')}
                />
              )}
            </div>
            {resetResult.mustChangeOnNextLogin && (
              <div className="text-[11.5px] text-slate-500">
                账号 <span className="font-mono text-slate-700">{resetResult.username}</span> 下次登录时需修改密码。
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* ===================== 弹窗 3：工作交接（飞书三段选人面板） ===================== */}
      <Modal
        open={handoverOpen}
        onClose={() => !submittingHandover && setHandoverOpen(false)}
        title="工作交接"
        icon={<SwapOutlined />}
        tone="brand"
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
              disabled={submittingHandover}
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
        <div className="space-y-4 pb-6 text-xs">
          <EnterprisePeoplePickerPanel
            users={companyUsers.length ? companyUsers : allUsers}
            depts={combinedDepts.length ? combinedDepts : depts}
            selectedIds={handoverSourceIds}
            onlyActive
            emptyRightText="点击中间同事加入待交接清单"
            heightClass="h-[268px] md:h-[296px]"
            onChange={(nextKeys) => {
              setHandoverSourceIds(nextKeys);
              if (handoverTargetId && nextKeys.includes(handoverTargetId)) {
                setHandoverTargetId(null);
              }
            }}
          />

          <div className="grid grid-cols-1 gap-4 border-t border-[#EDF2F7] pt-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">交接接收人 *</label>
              <EmployeeSelect
                users={activeOnlyUsers}
                value={handoverTargetId}
                onChange={(val) => setHandoverTargetId(typeof val === 'string' ? val : null)}
                excludeUserIds={handoverSourceIds}
                placeholder="选择在职接收同事"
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
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition md:min-h-0 ${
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
        onClose={() => !savingRole && setRoleModalOpen(false)}
        title={editingRole ? `编辑角色 · ${editingRole.name}` : '新建角色'}
        icon={<SafetyCertificateOutlined />}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              disabled={savingRole}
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
              {savingRole && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{savingRole ? '保存中...' : '保存'}</span>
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                options={availableRoleGroups.map((g) => ({ value: g, label: g }))}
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
                  className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <span className="font-medium text-slate-800">{perm.label}</span>
                  <div className="grid grid-cols-3 gap-1.5 sm:flex sm:items-center sm:gap-1">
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
                        className={`min-h-[36px] rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition sm:min-h-0 sm:text-[11px] ${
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

      {/* ===================== 弹窗 6：办理离职二次确认 ===================== */}
      <Modal
        open={Boolean(resignConfirmUser)}
        onClose={() => !submittingResign && setResignConfirmUser(null)}
        title="办理离职确认"
        icon={<ExclamationCircleOutlined />}
        tone="rose"
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              disabled={submittingResign}
              onClick={() => setResignConfirmUser(null)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={submittingResign}
              onClick={() => {
                if (!resignConfirmUser) return;
                const target = resignConfirmUser;
                setResignConfirmUser(null);
                openHandoverModal([target], { markResigned: true });
              }}
              className="oa-btn-subtle text-xs"
            >
              <SwapOutlined className="text-xs" />
              先去工作交接
            </button>
            <button
              type="button"
              disabled={submittingResign}
              onClick={() => void handleConfirmResign()}
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#DC2626] px-3.5 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-[#B91C1C] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {submittingResign ? '处理中...' : '确认离职'}
            </button>
          </>
        }
      >
        {resignConfirmUser && (
          <div className="space-y-3.5 text-xs">
            <div className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <AvatarChip name={resignConfirmUser.name} size="md" />
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold text-slate-900">
                    {resignConfirmUser.name}
                  </div>
                  <div className="mt-0.5 truncate text-[11.5px] text-slate-500">
                    {[
                      resignConfirmUser.deptName,
                      resignConfirmUser.title || resignConfirmUser.primaryRole,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
              </div>
              <CodeChip value={resignConfirmUser.username} copyable={false} />
            </div>
            <p className="leading-relaxed text-slate-600">
              办理离职后，该成员账号将立即停用并移入离职列表。若名下仍有在跟客户、商机或待办审批，建议先完成工作交接。
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
};
