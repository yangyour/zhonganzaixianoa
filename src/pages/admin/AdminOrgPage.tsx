import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Download, Upload, UserPlus } from 'lucide-react';
import { ORG_EMPLOYEES, ORG_TREE_DATA } from '@/mock/businessData';
import { INITIAL_ADMIN_ROLES, type AdminRoleItem } from '@/mock/adminData';
import { AdminSidebar } from '@/components/layout/AdminSidebar';
import { Modal } from '@/components/common/Modal';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  SearchPillInput,
  SegmentedTabs,
} from '@/components/ui/StripeKit';
import {
  CodeChip,
  DensityToggle,
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  rowPadY,
  type SortState,
  type TableDensity,
} from '@/components/ui/TableKit';
import { useOAStore } from '@/store/OAStoreContext';
import type { DataScopeMode, PermissionCode } from '@/types/oa';

const SCOPE_OPTIONS = ['全公司', '全销售体系', '本部门及下级', '本部门', '本小组', '仅本人及协同'];
const USER_OVERRIDE_PERMS: { code: PermissionCode; label: string }[] = [
  { code: 'data:export', label: '导出 Excel / CSV' },
  { code: 'data:download', label: '下载附件 / 导出 PDF' },
  { code: 'data:batchDelete', label: '批量删除单据' },
  { code: 'field:unmaskPhone', label: '查看客户手机明文' },
  { code: 'field:unmaskAmount', label: '查看合同金额明文' },
];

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

  const [empTab, setEmpTab] = useState<'active' | 'resigned'>('active');
  const [selectedDept, setSelectedDept] = useState('全部部门');
  const [empKeyword, setEmpKeyword] = useState('');
  const [employees, setEmployees] = useState(ORG_EMPLOYEES);
  const [newEmpOpen, setNewEmpOpen] = useState(false);
  const [neName, setNeName] = useState('');
  const [neAccount, setNeAccount] = useState('');
  const [nePhone, setNePhone] = useState('');
  const [neDept, setNeDept] = useState(ORG_TREE_DATA[0].children[1].name);
  const [neRole, setNeRole] = useState('销售职员');
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [density, setDensity] = useState<TableDensity>('comfortable');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const resignedEmployees = [
    { id: 'res-1', name: '张晓明', username: 'zhangxiaoming', phone: '13800138219', dept: '销售一部（政企与制造）', title: '客户经理', role: '销售职员', status: '已离职' },
    { id: 'res-2', name: '李浩然', username: 'lihaoran', phone: '13922410982', dept: '交付工程与售后服务中心', title: '实施工程师', role: '售后职员', status: '已离职' },
  ];

  const [roles, setRoles] = useState<AdminRoleItem[]>(INITIAL_ADMIN_ROLES);
  const [selectedRoleId, setSelectedRoleId] = useState<string>(INITIAL_ADMIN_ROLES[0].id);
  const [newRoleOpen, setNewRoleOpen] = useState(false);
  const [nrName, setNrName] = useState('');
  const [scopeModalOpen, setScopeModalOpen] = useState(false);
  const [draftScope, setDraftScope] = useState('');
  const [overrideEmp, setOverrideEmp] = useState<{ id: string; name: string; role: string } | null>(null);

  const deptList = useMemo(
    () => [
      { id: 'all', name: '全部部门', count: employees.length },
      ...ORG_TREE_DATA[0].children.map((d) => ({ id: d.id, name: d.name, count: d.count })),
    ],
    [employees.length]
  );

  const visibleEmployees = useMemo(() => {
    const source = empTab === 'active' ? employees : resignedEmployees;
    const list = source.filter((e) => {
      if (selectedDept !== '全部部门' && e.dept !== selectedDept) return false;
      if (empKeyword.trim()) {
        const kw = empKeyword.trim().toLowerCase();
        return e.name.toLowerCase().includes(kw) || e.username.toLowerCase().includes(kw) || e.phone.includes(kw);
      }
      return true;
    });
    if (!sortState) return list;
    const { key, dir } = sortState;
    return [...list].sort((a, b) =>
      dir === 'asc'
        ? String(a[key as keyof typeof a] ?? '').localeCompare(String(b[key as keyof typeof b] ?? ''), 'zh-CN')
        : String(b[key as keyof typeof b] ?? '').localeCompare(String(a[key as keyof typeof a] ?? ''), 'zh-CN')
    );
  }, [empTab, employees, selectedDept, empKeyword, sortState]);

  const empTotalPages = Math.max(1, Math.ceil(visibleEmployees.length / pageSize));
  const safeEmpPage = Math.min(page, empTotalPages);
  const pagedEmployees = useMemo(
    () => visibleEmployees.slice((safeEmpPage - 1) * pageSize, safeEmpPage * pageSize),
    [visibleEmployees, safeEmpPage, pageSize]
  );
  const cellPy = rowPadY(density);

  const activeRole = roles.find((r) => r.id === selectedRoleId) || roles[0];

  const roleMembers = useMemo(() => {
    const targetCount = Math.min(activeRole.memberCount, employees.length);
    if (targetCount <= 0) return [];
    const exact = employees.filter((e) => e.role === activeRole.name);
    if (exact.length >= targetCount) return exact.slice(0, targetCount);
    const rest = employees.filter((e) => e.role !== activeRole.name);
    return [...exact, ...rest].slice(0, targetCount);
  }, [activeRole, employees]);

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
          { id: 'orguser', label: '部门与成员', icon: 'UsersRound', count: employees.length },
          { id: 'orgrole', label: '组织角色', icon: 'Shield', count: roles.length },
        ]}
      />

      <div className="flex min-w-0 flex-1 overflow-hidden">
        {activeSub === 'orguser' && (
          <>
            <div className="hidden w-56 shrink-0 flex-col border-r border-[#E2E8F0] bg-[#F3F6FA]/70 p-3 lg:flex">
              <div className="mb-2 flex items-center justify-between px-2">
                <span className="text-[11px] font-semibold text-slate-400">部门架构</span>
                <div className="flex gap-1">
                  <button type="button" onClick={() => pushToast('已导入部门', 'info')} className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-[#2356D8]" title="导入">
                    <Upload className="h-3 w-3" />
                  </button>
                  <button type="button" onClick={() => pushToast('已导出部门', 'success')} className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-[#2356D8]" title="导出">
                    <Download className="h-3 w-3" />
                  </button>
                </div>
              </div>
              <div className="space-y-0.5 overflow-y-auto">
                {deptList.map((d) => {
                  const active = selectedDept === d.name;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setSelectedDept(d.name)}
                      className={`relative flex w-full items-center justify-between rounded-[8px] py-1.5 pl-2.5 pr-2 text-left text-xs transition ${
                        active
                          ? 'bg-white font-semibold text-[#1D46B8] shadow-sm ring-1 ring-[#C7D8FE]'
                          : 'text-slate-600 hover:bg-white/80 hover:text-slate-900'
                      }`}
                    >
                      {active && (
                        <span className="absolute left-0 top-1/2 h-3.5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#2356D8]" />
                      )}
                      <span className="truncate">{d.name}</span>
                      <span className={`ml-2 shrink-0 rounded-full px-1.5 py-0.5 tabular-nums text-[10.5px] ${active ? 'bg-[#EEF3FF] text-[#1D46B8]' : 'text-slate-400'}`}>{d.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-[#F7F9FC]">
              <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
                <SegmentedTabs
                  layoutId="admin-emp-tab"
                  value={empTab}
                  onChange={(v) => setEmpTab(v as 'active' | 'resigned')}
                  options={[
                    { value: 'active', label: '在职', count: employees.length },
                    { value: 'resigned', label: '离职', count: resignedEmployees.length },
                  ]}
                />

                <div className="flex items-center gap-2">
                  <SearchPillInput
                    value={empKeyword}
                    onChange={(v) => {
                      setEmpKeyword(v);
                      setPage(1);
                    }}
                    placeholder="搜索姓名、账号或手机"
                    widthClass="w-52"
                  />
                  <DensityToggle value={density} onChange={setDensity} />
                  <button type="button" onClick={() => setNewEmpOpen(true)} className="oa-btn-brand h-8 px-3.5 text-xs">
                    <UserPlus className="h-3.5 w-3.5" />
                    新建成员
                  </button>
                </div>
              </FilterToolbar>

              <DataTableCard>
                <div className="overflow-x-auto">
                  <table className="oa-table text-[13px]">
                    <thead>
                      <tr>
                        <th className="whitespace-nowrap pl-5 pr-2 py-2.5">序号</th>
                        <SortableTh
                          label="姓名"
                          sortKey="name"
                          sortState={sortState}
                          onSort={(k) => setSortState((p) => cycleSort(p, k))}
                          className="px-2.5"
                        />
                        <th className="whitespace-nowrap px-2.5 py-2.5">账号</th>
                        <SortableTh
                          label="部门"
                          sortKey="dept"
                          sortState={sortState}
                          onSort={(k) => setSortState((p) => cycleSort(p, k))}
                          className="px-2.5"
                        />
                        <SortableTh
                          label="角色"
                          sortKey="role"
                          sortState={sortState}
                          onSort={(k) => setSortState((p) => cycleSort(p, k))}
                          className="px-2.5"
                        />
                        <th className="whitespace-nowrap px-2.5 py-2.5">手机</th>
                        <th className="whitespace-nowrap pl-2.5 pr-5 py-2.5 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedEmployees.length === 0 ? (
                        <TableEmptyState
                          colSpan={7}
                          title="暂无匹配成员"
                          onReset={
                            empKeyword || selectedDept !== '全部部门'
                              ? () => {
                                  setEmpKeyword('');
                                  setSelectedDept('全部部门');
                                }
                              : undefined
                          }
                        />
                      ) : (
                        pagedEmployees.map((emp, idx) => (
                          <tr key={emp.id} className="oa-row group">
                            <td className={`pl-5 pr-2 ${cellPy} text-xs tabular-nums text-slate-400`}>
                              {(safeEmpPage - 1) * pageSize + idx + 1}
                            </td>
                            <td className={`whitespace-nowrap px-2.5 ${cellPy}`}><AvatarChip name={emp.name} showName /></td>
                            <td className={`whitespace-nowrap px-2.5 ${cellPy}`}>
                              <CodeChip value={emp.username} onCopied={(v) => pushToast(`已复制账号 ${v}`, 'info')} />
                            </td>
                            <td className={`max-w-[165px] truncate px-2.5 ${cellPy} text-xs text-slate-600`} title={emp.dept}>{emp.dept}</td>
                            <td className={`whitespace-nowrap px-2.5 ${cellPy} text-xs`}>
                              <span className="rounded-full bg-[#F1F5F9] px-2.5 py-0.5 font-medium text-slate-700 ring-1 ring-inset ring-slate-200/80">
                                {emp.role}
                              </span>
                            </td>
                            <td className={`whitespace-nowrap px-2.5 ${cellPy} text-xs tabular-nums text-slate-500`}>{emp.phone}</td>
                            <td className={`whitespace-nowrap pl-2.5 pr-5 ${cellPy} text-right text-xs`}>
                              <div className="inline-flex items-center gap-1.5">
                                <ActionPill
                                  onClick={() =>
                                    setOverrideEmp({ id: emp.id, name: emp.name, role: emp.role })
                                  }
                                >
                                  权限微调
                                </ActionPill>
                                <ActionPill variant="neutral" onClick={() => pushToast(`已重置 ${emp.name} 初始密码`, 'info')}>
                                  重置密码
                                </ActionPill>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <TableFooter
                  total={empTab === 'active' ? employees.length : resignedEmployees.length}
                  filteredTotal={visibleEmployees.length}
                  page={safeEmpPage}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  onPageSizeChange={(sz) => {
                    setPageSize(sz);
                    setPage(1);
                  }}
                />
              </DataTableCard>
            </div>
          </>
        )}

        {activeSub === 'orgrole' && (
          <>
            <div className="flex w-60 shrink-0 flex-col border-r border-[#E2E8F0] bg-[#F3F6FA]/70 p-3">
              <div className="mb-2 flex items-center justify-between px-2">
                <span className="text-[11px] font-semibold text-slate-400">角色列表 ({roles.length})</span>
                <button type="button" onClick={() => setNewRoleOpen(true)} className="text-xs font-semibold text-[#2356D8] hover:underline">
                  + 新建
                </button>
              </div>
              <div className="flex-1 space-y-0.5 overflow-y-auto">
                {roles.map((r) => {
                  const active = selectedRoleId === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setSelectedRoleId(r.id)}
                      className={`relative flex w-full items-center justify-between rounded-[8px] py-1.5 pl-2.5 pr-2 text-left text-xs transition ${
                        active
                          ? 'bg-white font-semibold text-[#1D46B8] shadow-sm ring-1 ring-[#C7D8FE]'
                          : 'text-slate-600 hover:bg-white/80 hover:text-slate-900'
                      }`}
                    >
                      {active && (
                        <span className="absolute left-0 top-1/2 h-3.5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#2356D8]" />
                      )}
                      <span className="truncate">{r.name}</span>
                      <span className={`rounded-full px-1.5 py-0.5 text-[10.5px] tabular-nums ${active ? 'bg-[#EEF3FF] text-[#1D46B8]' : 'text-slate-400'}`}>{r.memberCount}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto bg-[#F7F9FC]">
              <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-900">{activeRole.name}</span>
                  <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[11px] text-slate-500">{activeRole.code}</span>
                  <span className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                    {activeRole.scope}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDraftScope(activeRole.scope);
                    setScopeModalOpen(true);
                  }}
                  className="oa-btn-brand h-8 text-xs"
                >
                  配置数据范围
                </button>
              </FilterToolbar>
              <DataTableCard>
                <div className="overflow-x-auto">
                  <table className="oa-table text-[13px]">
                    <thead>
                      <tr>
                        <th className="whitespace-nowrap pl-5 pr-3 py-2.5">序号</th>
                        <th className="px-3 py-2.5">成员</th>
                        <th className="px-3 py-2.5">账号</th>
                        <th className="px-3 py-2.5">部门</th>
                        <th className="pl-3 pr-5 py-2.5">数据范围</th>
                      </tr>
                    </thead>
                    <tbody>
                      {roleMembers.length === 0 ? (
                        <TableEmptyState colSpan={5} title="该角色暂无绑定成员" />
                      ) : (
                        roleMembers.map((emp, idx) => (
                          <tr key={emp.id} className="oa-row">
                            <td className="pl-5 pr-3 py-3 text-xs tabular-nums text-slate-400">{idx + 1}</td>
                            <td className="whitespace-nowrap px-3 py-3"><AvatarChip name={emp.name} showName /></td>
                            <td className="whitespace-nowrap px-3 py-3">
                              <CodeChip value={emp.username} onCopied={(v) => pushToast(`已复制账号 ${v}`, 'info')} />
                            </td>
                            <td className="px-3 py-3 text-xs text-slate-600">{emp.dept}</td>
                            <td className="whitespace-nowrap pl-3 pr-5 py-3 text-xs">
                              <span className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                                {activeRole.scope}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <TableFooter total={roleMembers.length} />
              </DataTableCard>
            </div>
          </>
        )}
      </div>

      <Modal
        open={newEmpOpen}
        onClose={() => setNewEmpOpen(false)}
        title="新建成员"
        footer={
          <button
            type="button"
            onClick={() => {
              if (!neName.trim() || !neAccount.trim()) return;
              setEmployees((prev) => [
                { id: `u-${Date.now()}`, name: neName.trim(), username: neAccount.trim(), phone: nePhone || '13800138000', dept: neDept, title: neRole, role: neRole, manager: '陈志远', dataScope: '仅本人（同级互不可见）', status: '在职' },
                ...prev,
              ]);
              setNeName('');
              setNeAccount('');
              setNePhone('');
              setNewEmpOpen(false);
              pushToast('成员已创建', 'success');
            }}
            className="oa-btn-brand text-xs"
          >
            确定
          </button>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">姓名 *</label>
              <input value={neName} onChange={(e) => setNeName(e.target.value)} className="oa-input" />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">账号 *</label>
              <input value={neAccount} onChange={(e) => setNeAccount(e.target.value)} className="oa-input" />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">手机号</label>
            <input value={nePhone} onChange={(e) => setNePhone(e.target.value)} className="oa-input" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">部门</label>
              <select value={neDept} onChange={(e) => setNeDept(e.target.value)} className="oa-input">
                {ORG_TREE_DATA[0].children.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">角色</label>
              <input value={neRole} onChange={(e) => setNeRole(e.target.value)} className="oa-input" />
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={newRoleOpen}
        onClose={() => setNewRoleOpen(false)}
        title="新建角色"
        footer={
          <button
            type="button"
            onClick={() => {
              if (!nrName.trim()) return;
              setRoles((prev) => [
                ...prev,
                { id: `r-${Date.now()}`, code: `ROLE_${Date.now().toString().slice(-4)}`, name: nrName.trim(), group: '企业核心角色', memberCount: 0, scope: '本部门' },
              ]);
              setNrName('');
              setNewRoleOpen(false);
              pushToast('角色已创建', 'success');
            }}
            className="oa-btn-brand text-xs"
          >
            确定
          </button>
        }
      >
        <input value={nrName} onChange={(e) => setNrName(e.target.value)} placeholder="角色名称" className="oa-input" />
      </Modal>

      <Modal
        open={scopeModalOpen}
        onClose={() => setScopeModalOpen(false)}
        title={`${activeRole.name} · 数据范围`}
        footer={
          <button
            type="button"
            onClick={() => {
              setRoles((prev) => prev.map((r) => (r.id === activeRole.id ? { ...r, scope: draftScope } : r)));
              const mappedScope: DataScopeMode =
                draftScope === '全公司' || draftScope === '全销售体系'
                  ? 'ALL'
                  : draftScope.includes('部门')
                  ? 'DEPT_AND_SUB'
                  : draftScope.includes('协同')
                  ? 'BUSINESS_RELATED'
                  : 'SELF_ONLY';
              if (activeRole.name.includes('总监') || activeRole.name.includes('主管')) {
                setRoleDataScope('director', mappedScope);
              } else if (activeRole.name.includes('售前')) {
                setRoleDataScope('presales', mappedScope);
              } else if (activeRole.name.includes('销售')) {
                setRoleDataScope('sales', mappedScope);
                setRoleDataScope('sales_peer', mappedScope);
              } else if (activeRole.name.includes('商务') || activeRole.name.includes('财务')) {
                setRoleDataScope('finance', mappedScope);
              } else {
                pushToast('角色数据范围已更新', 'success');
              }
              setScopeModalOpen(false);
            }}
            className="oa-btn-brand text-xs"
          >
            保存
          </button>
        }
      >
        <div className="space-y-2 text-xs">
          {SCOPE_OPTIONS.map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setDraftScope(opt)}
              className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition ${
                draftScope === opt
                  ? 'border-[#2356D8] bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                  : 'border-[#E2E8F0] text-slate-700 hover:bg-[#F8FAFC]'
              }`}
            >
              <span>{opt}</span>
              {draftScope === opt && <span className="h-2 w-2 rounded-full bg-[#2356D8]" />}
            </button>
          ))}
        </div>
      </Modal>

      <Modal
        open={Boolean(overrideEmp)}
        onClose={() => setOverrideEmp(null)}
        title={overrideEmp ? `${overrideEmp.name} · 个人级动作权限微调（Override）` : ''}
        subtitle={overrideEmp ? `当前角色：${overrideEmp.role} · 个人覆盖规则优先级高于角色默认权限` : ''}
        maxWidthClass="max-w-lg"
      >
        {overrideEmp && (
          <div className="space-y-2.5 text-xs">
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
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3.5 py-2.5"
                >
                  <span className="font-semibold text-slate-800">{perm.label}</span>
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
                            '组织人员页个人微调'
                          )
                        }
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                          cur === eff
                            ? eff === 'DENY'
                              ? 'bg-[#DC2626] text-white'
                              : eff === 'ALLOW'
                              ? 'bg-[#0F8A5F] text-white'
                              : 'bg-[#2356D8] text-white'
                            : 'bg-white text-slate-500 ring-1 ring-[#DCE3EE] hover:text-slate-900'
                        }`}
                      >
                        {eff === 'DEFAULT' ? '跟随角色' : eff === 'ALLOW' ? '强制允许' : '强制禁止'}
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
