import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Copy, Eye, EyeOff, Plus } from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import {
  INITIAL_ADMINS,
  INITIAL_AUDIT_LOGS,
  INITIAL_DICT_ITEMS,
  INITIAL_LOGIN_LOGS,
  INITIAL_OAUTH_CLIENTS,
  type AdminAuditLog,
  type AdminDictItem,
} from '@/mock/adminData';
import { StatusBadge } from '@/components/common/StatusBadge';
import { AdminSidebar } from '@/components/layout/AdminSidebar';
import { Drawer, DrawerKvGrid, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterPillGroup,
  FilterToolbar,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { CodeChip, TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { useOAStore } from '@/store/OAStoreContext';
import { UnifiedAuthCenterPage } from '@/pages/admin/UnifiedAuthCenterPage';
import { MethodologyConfigPanel } from '@/components/crm/MethodologyConfigPanel';
import { AiAgentConfigPanel } from '@/components/ai/AiAgentConfigPanel';

const CONNECT_SIDEBAR = [
  { id: 'integration-setting', label: '通知与存储', icon: 'Cable' },
  { id: 'apiConfiguration', label: '开放接口', icon: 'KeyRound' },
];

const SYSTEM_SIDEBAR = [
  { id: 'common-setting', label: '常规设置', icon: 'Settings' },
  { id: 'manager-setting', label: '管理员设置', icon: 'UserCog' },
  { id: 'log', label: '审计日志', icon: 'ScrollText' },
  { id: 'license', label: '系统信息', icon: 'Info' },
];

export const AdminSystemPage: React.FC = () => {
  const { sub = 'common-setting' } = useParams();
  const navigate = useNavigate();
  const { watermarkEnabled, toggleWatermark, pushToast } = useOAStore();

  const [orgMode, setOrgMode] = useState('自主维护并同步至钉钉');
  const [corpName, setCorpName] = useState<string>(BRAND_CONFIG.shortName);
  const [corpId, setCorpId] = useState('ding8f9a10c2e4b67890');
  const [showSecrets, setShowSecrets] = useState(false);

  const [adminTab, setAdminTab] = useState<'sys' | 'sub'>('sys');
  const [admins, setAdmins] = useState(INITIAL_ADMINS);
  const [addAdminOpen, setAddAdminOpen] = useState(false);
  const [naName, setNaName] = useState('');
  const [naAccount, setNaAccount] = useState('');
  const [naModules, setNaModules] = useState('销售管理、基础档案');

  const [intTab, setIntTab] = useState<'storage' | 'preview' | 'mail' | 'notify'>('storage');
  const [notifyState, setNotifyState] = useState({ dingtalk: true, wecom: true, email: true, sms: false, smsUrge: true });

  const [dicts, setDicts] = useState<AdminDictItem[]>(INITIAL_DICT_ITEMS);
  const [dictCat, setDictCat] = useState('全部');
  const [dictKw, setDictKw] = useState('');
  const [activeDict, setActiveDict] = useState<AdminDictItem | null>(null);
  const [newEntryCode, setNewEntryCode] = useState('');
  const [newEntryLabel, setNewEntryLabel] = useState('');

  const [oauthClients, setOauthClients] = useState(INITIAL_OAUTH_CLIENTS);
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [ncId, setNcId] = useState('');
  const [ncRedirect, setNcRedirect] = useState('https://');

  const [logTab, setLogTab] = useState<'login' | 'audit'>('login');
  const [auditDetail, setAuditDetail] = useState<AdminAuditLog | null>(null);

  const dictCategories = useMemo(
    () => ['全部', ...Array.from(new Set(dicts.map((d) => d.category)))],
    [dicts]
  );

  const visibleDicts = useMemo(
    () =>
      dicts.filter((d) => {
        if (dictCat !== '全部' && d.category !== dictCat) return false;
        if (dictKw.trim()) {
          const kw = dictKw.trim().toLowerCase();
          return d.name.toLowerCase().includes(kw) || d.code.toLowerCase().includes(kw);
        }
        return true;
      }),
    [dicts, dictCat, dictKw]
  );

  const isDictDomain = sub === 'dataDictionary';
  const isAuthDomain = sub === 'portal-auth';
  const isMethodologyDomain = sub === 'sales-methodology';
  const isAiAgentsDomain = sub === 'ai-agents';
  const isConnectDomain = sub === 'integration-setting' || sub === 'apiConfiguration';

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#F7F9FC]">
      {!isDictDomain && !isAuthDomain && !isMethodologyDomain && !isAiAgentsDomain && (
        <AdminSidebar
          title={isConnectDomain ? '通知与接口' : '系统与审计'}
          icon={isConnectDomain ? 'Plug' : 'SlidersHorizontal'}
          accentGradient="from-[#2356D8] to-[#1B44B0]"
          layoutId={isConnectDomain ? 'admin-connect-nav' : 'admin-sys-nav'}
          activeId={sub}
          onSelect={(id) => navigate(`/admin/system/${id}`)}
          items={isConnectDomain ? CONNECT_SIDEBAR : SYSTEM_SIDEBAR}
        />
      )}

      <div className="flex-1 overflow-y-auto bg-[#F7F9FC]">
        {/* 0. 统一门户鉴权与角色脱敏中心 */}
        {sub === 'portal-auth' && <UnifiedAuthCenterPage />}

        {/* 0.5 销售方法论与流程自定义配置中心 */}
        {sub === 'sales-methodology' && <MethodologyConfigPanel initialTab="stages" />}

        {/* 0.6 AI 数字助理与部门智能体配置中心 */}
        {sub === 'ai-agents' && <AiAgentConfigPanel />}

        {/* 1. 常规设置 */}
        {sub === 'common-setting' && (
          <div>
            <FilterToolbar className="flex items-center justify-between gap-2.5">
              <StatusBadge value="生效中" />
              <button type="button" onClick={() => pushToast('设置已保存', 'success')} className="oa-btn-brand h-8 px-4 text-xs">
                保存设置
              </button>
            </FilterToolbar>
            <div className="max-w-3xl space-y-5 p-6 text-xs">
              <SurfaceCard title="企业与组织同步配置">
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-600">主组织维护方式</label>
                    <select value={orgMode} onChange={(e) => setOrgMode(e.target.value)} className="oa-input">
                      <option>自主维护并同步至钉钉</option>
                      <option>钉钉 / 企微组织单向拉取</option>
                      <option>LDAP / AD 域同步</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-600">企业名称 *</label>
                    <input value={corpName} onChange={(e) => setCorpName(e.target.value)} className="oa-input" />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-600">CorpId</label>
                    <input value={corpId} onChange={(e) => setCorpId(e.target.value)} className="oa-input font-mono" />
                  </div>
                  <div>
                    <label className="mb-1.5 flex items-center justify-between font-medium text-slate-600">
                      <span>AppSecret</span>
                      <button type="button" onClick={() => setShowSecrets((v) => !v)} className="text-slate-400 hover:text-slate-800">
                        {showSecrets ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </label>
                    <input type={showSecrets ? 'text' : 'password'} defaultValue="sec_9b8c7d6e5f4a3b2c" className="oa-input font-mono" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1.5 block font-medium text-slate-600">组织同步回调地址</label>
                    <input defaultValue="https://oa.company.com/api/v1/sync/callback" className="oa-input font-mono" />
                  </div>
                </div>
              </SurfaceCard>

              <SurfaceCard title="安全防护">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[13px] font-semibold text-slate-900">防泄密暗水印</div>
                    <div className="mt-0.5 text-xs text-slate-400">全站页面叠加员工姓名与日期暗水印</div>
                  </div>
                  <button
                    type="button"
                    onClick={toggleWatermark}
                    className={`relative h-5 w-9 rounded-full transition ${watermarkEnabled ? 'bg-[#2356D8]' : 'bg-slate-300'}`}
                  >
                    <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition ${watermarkEnabled ? 'left-[18px]' : 'left-0.5'}`} />
                  </button>
                </div>
              </SurfaceCard>
            </div>
          </div>
        )}

        {/* 2. 管理员设置 */}
        {sub === 'manager-setting' && (
          <div>
            <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
              <SegmentedTabs
                layoutId="admin-mgr-tab"
                value={adminTab}
                onChange={(v) => setAdminTab(v as 'sys' | 'sub')}
                options={[
                  { value: 'sys', label: '系统管理员', count: admins.filter((a) => a.isSystem).length },
                  { value: 'sub', label: '分管管理员', count: admins.filter((a) => !a.isSystem).length },
                ]}
              />
              <button type="button" onClick={() => setAddAdminOpen(true)} className="oa-btn-brand h-8 px-3.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                新增管理员
              </button>
            </FilterToolbar>

            <DataTableCard>
              <div className="overflow-x-auto">
                <table className="oa-table text-[13px]">
                  <thead>
                    <tr>
                      <th className="whitespace-nowrap pl-5 pr-3 py-2.5">序号</th>
                      <th className="whitespace-nowrap px-3 py-2.5">账号</th>
                      <th className="whitespace-nowrap px-3 py-2.5">姓名</th>
                      <th className="whitespace-nowrap px-3 py-2.5">所属部门</th>
                      {adminTab === 'sub' && (
                        <>
                          <th className="whitespace-nowrap px-3 py-2.5">负责模块</th>
                          <th className="whitespace-nowrap px-3 py-2.5">管辖范围</th>
                        </>
                      )}
                      <th className="whitespace-nowrap pl-3 pr-5 py-2.5 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {admins
                      .filter((a) => (adminTab === 'sys' ? a.isSystem : !a.isSystem))
                      .map((a, idx) => (
                        <tr key={a.id} className="oa-row group">
                          <td className="whitespace-nowrap pl-5 pr-3 py-3 text-xs tabular-nums text-slate-400">{idx + 1}</td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <CodeChip value={a.username} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-3"><AvatarChip name={a.name} showName /></td>
                          <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">{a.org}</td>
                          {adminTab === 'sub' && (
                            <>
                              <td className="px-3 py-3 text-xs text-slate-600">{a.modules}</td>
                              <td className="px-3 py-3 text-xs text-slate-500">{a.orgScope}</td>
                            </>
                          )}
                          <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right text-xs">
                            <ActionPill variant="danger" onClick={() => setAdmins((prev) => prev.filter((item) => item.id !== a.id))}>
                              移除
                            </ActionPill>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <TableFooter total={admins.filter((a) => (adminTab === 'sys' ? a.isSystem : !a.isSystem)).length} />
            </DataTableCard>
          </div>
        )}

        {/* 3. 通知与存储 */}
        {sub === 'integration-setting' && (
          <div>
            <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
              <SegmentedTabs
                layoutId="sys-int-tab"
                value={intTab}
                onChange={(v) => setIntTab(v as typeof intTab)}
                options={[
                  { value: 'storage', label: '文件存储' },
                  { value: 'preview', label: '附件预览' },
                  { value: 'mail', label: '邮件服务器' },
                  { value: 'notify', label: '消息与短信' },
                ]}
              />
              <button type="button" onClick={() => pushToast('连接测试通过', 'success')} className="oa-btn-brand h-8 px-3.5 text-xs">
                测试连接
              </button>
            </FilterToolbar>

            <div className="max-w-3xl p-6 text-xs">
              <SurfaceCard>
                {intTab === 'storage' && (
                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">存储协议</label>
                      <select className="oa-input">
                        <option>MinIO / S3</option>
                        <option>阿里云 OSS</option>
                        <option>SFTP</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">存储节点</label>
                      <input defaultValue="10.0.12.22" className="oa-input font-mono" />
                    </div>
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">端口</label>
                      <input defaultValue="9000" className="oa-input font-mono" />
                    </div>
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">存储桶 / 目录</label>
                      <input defaultValue="oa-attachments" className="oa-input font-mono" />
                    </div>
                  </div>
                )}
                {intTab === 'preview' && (
                  <div className="space-y-4">
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">在线预览服务地址</label>
                      <input defaultValue="https://preview.company.com/onlinePreview" className="oa-input font-mono" />
                    </div>
                  </div>
                )}
                {intTab === 'mail' && (
                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">SMTP 服务器</label>
                      <input defaultValue="smtp.exmail.qq.com" className="oa-input font-mono" />
                    </div>
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">端口（SSL）</label>
                      <input defaultValue="465" className="oa-input font-mono" />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1.5 block font-medium text-slate-600">系统发件人</label>
                      <input defaultValue="oa-noreply@company.com" className="oa-input font-mono" />
                    </div>
                  </div>
                )}
                {intTab === 'notify' && (
                  <div className="divide-y divide-[#EDF2F7]">
                    {[
                      { key: 'dingtalk', title: '钉钉待办通知' },
                      { key: 'wecom', title: '企业微信通知' },
                      { key: 'email', title: '邮件提醒通知' },
                      { key: 'sms', title: '短信提醒通知' },
                      { key: 'smsUrge', title: '紧急催办发送短信' },
                    ].map((item) => {
                      const checked = notifyState[item.key as keyof typeof notifyState];
                      return (
                        <div key={item.key} className="flex items-center justify-between py-3.5 first:pt-0 last:pb-0">
                          <span className="text-[13px] font-medium text-slate-800">{item.title}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setNotifyState((prev) => ({
                                ...prev,
                                [item.key]: !prev[item.key as keyof typeof prev],
                              }))
                            }
                            className={`relative h-5 w-9 rounded-full transition ${checked ? 'bg-[#2356D8]' : 'bg-slate-300'}`}
                          >
                            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition ${checked ? 'left-[18px]' : 'left-0.5'}`} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </SurfaceCard>
            </div>
          </div>
        )}

        {/* 4. 数据字典 */}
        {sub === 'dataDictionary' && (
          <div>
            <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
              <FilterPillGroup
                layoutId="admin-dict-cat"
                value={dictCat}
                onChange={setDictCat}
                options={dictCategories.map((c) => ({ value: c, label: c }))}
              />
              <div className="flex items-center gap-2">
                <SearchPillInput
                  value={dictKw}
                  onChange={setDictKw}
                  placeholder="搜索字典编码或名称"
                  widthClass="w-52"
                />
                <button
                  type="button"
                  onClick={() => {
                    const next: AdminDictItem = {
                      id: `dict-${Date.now()}`,
                      code: `custom_dict_${dicts.length + 1}`,
                      name: `业务字典 ${dicts.length + 1}`,
                      type: '简单键值',
                      category: '交付列表',
                      status: '有效',
                      creator: '向望俊',
                      createdAt: '2026-12-22',
                      updatedAt: '2026-12-22',
                      entries: [{ code: 'OPT_1', label: '默认项', sort: 1 }],
                    };
                    setDicts((prev) => [next, ...prev]);
                    setActiveDict(next);
                  }}
                  className="oa-btn-brand h-8 px-3.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  新建字典
                </button>
              </div>
            </FilterToolbar>

            <DataTableCard>
              <div className="overflow-x-auto">
                <table className="oa-table text-[13px]">
                  <thead>
                    <tr>
                      <th className="whitespace-nowrap pl-5 pr-3 py-2.5">序号</th>
                      <th className="px-3 py-2.5">字典编码</th>
                      <th className="px-3 py-2.5">字典名称</th>
                      <th className="px-3 py-2.5">业务分类</th>
                      <th className="px-3 py-2.5 text-right">选项数</th>
                      <th className="px-3 py-2.5">状态</th>
                      <th className="px-3 py-2.5">更新时间</th>
                      <th className="pl-3 pr-5 py-2.5 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleDicts.length === 0 ? (
                      <TableEmptyState
                        colSpan={8}
                        title="暂无匹配字典"
                        onReset={
                          dictKw || dictCat !== '全部'
                            ? () => {
                                setDictKw('');
                                setDictCat('全部');
                              }
                            : undefined
                        }
                      />
                    ) : (
                      visibleDicts.map((d, idx) => (
                        <tr key={d.id} onClick={() => setActiveDict(d)} className="oa-row group cursor-pointer">
                          <td className="pl-5 pr-3 py-3 text-xs tabular-nums text-slate-400">{idx + 1}</td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <CodeChip value={d.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                          </td>
                          <td className="px-3 py-3 font-semibold text-slate-900 group-hover:text-[#2356D8]">{d.name}</td>
                          <td className="px-3 py-3 text-xs text-slate-500">{d.category}</td>
                          <td className="px-3 py-3 text-right text-xs font-semibold tabular-nums text-slate-700">{d.entries.length}</td>
                          <td className="px-3 py-3"><StatusBadge value={d.status === '有效' ? '生效中' : '已停用'} /></td>
                          <td className="px-3 py-3 text-xs tabular-nums text-slate-400">{d.updatedAt}</td>
                          <td className="pl-3 pr-5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                            <ActionPill onClick={() => setActiveDict(d)}>维护选项</ActionPill>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <TableFooter total={dicts.length} filteredTotal={visibleDicts.length} />
            </DataTableCard>
          </div>
        )}

        {/* 5. 开放接口 */}
        {sub === 'apiConfiguration' && (
          <div>
            <FilterToolbar className="flex items-center justify-between gap-2.5">
              <span className="text-xs font-medium tabular-nums text-slate-500">共 {oauthClients.length} 个授权客户端</span>
              <button type="button" onClick={() => setNewClientOpen(true)} className="oa-btn-brand h-8 px-3.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                新增客户端
              </button>
            </FilterToolbar>
            <DataTableCard>
              <div className="overflow-x-auto">
                <table className="oa-table text-[13px]">
                  <thead>
                    <tr>
                      <th className="whitespace-nowrap pl-5 pr-3 py-2.5">Client ID</th>
                      <th className="whitespace-nowrap px-3 py-2.5">密钥</th>
                      <th className="whitespace-nowrap px-3 py-2.5">授权模式</th>
                      <th className="px-3 py-2.5">回调地址</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-right">有效期</th>
                      <th className="whitespace-nowrap pl-3 pr-5 py-2.5 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {oauthClients.map((c) => (
                      <tr key={c.id} className="oa-row">
                        <td className="whitespace-nowrap pl-5 pr-3 py-3">
                          <CodeChip value={c.clientId} onCopied={() => pushToast('已复制 Client ID', 'info')} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-slate-400">{c.clientSecret.slice(0, 12)}••••</td>
                        <td className="max-w-[180px] truncate px-3 py-3 font-mono text-xs text-slate-600" title={c.grantTypes}>{c.grantTypes}</td>
                        <td className="max-w-[220px] truncate px-3 py-3 font-mono text-xs text-slate-500" title={c.redirectUri}>{c.redirectUri}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right text-xs tabular-nums text-slate-500">
                          {c.accessTokenValidity}s
                        </td>
                        <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right">
                          <ActionPill
                            onClick={() => {
                              navigator.clipboard?.writeText(c.clientId).catch(() => {});
                              pushToast('已复制 Client ID', 'info');
                            }}
                          >
                            <Copy className="h-3 w-3" /> 复制
                          </ActionPill>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TableFooter total={oauthClients.length} />
            </DataTableCard>
          </div>
        )}

        {/* 6. 审计日志 */}
        {sub === 'log' && (
          <div>
            <FilterToolbar>
              <SegmentedTabs
                layoutId="admin-log-tab"
                value={logTab}
                onChange={(v) => setLogTab(v as 'login' | 'audit')}
                options={[
                  { value: 'login', label: '登录日志', count: INITIAL_LOGIN_LOGS.length },
                  { value: 'audit', label: '操作日志', count: INITIAL_AUDIT_LOGS.length },
                ]}
              />
            </FilterToolbar>

            <DataTableCard>
              <div className="overflow-x-auto">
                {logTab === 'login' && (
                  <table className="oa-table min-w-[720px] text-[13px]">
                    <thead>
                      <tr>
                        <th className="whitespace-nowrap pl-5 pr-3 py-2.5">姓名</th>
                        <th className="whitespace-nowrap px-3 py-2.5">账号</th>
                        <th className="whitespace-nowrap px-3 py-2.5">入口</th>
                        <th className="whitespace-nowrap px-3 py-2.5">时间</th>
                        <th className="px-3 py-2.5">终端</th>
                        <th className="whitespace-nowrap pl-3 pr-5 py-2.5">IP</th>
                      </tr>
                    </thead>
                    <tbody>
                      {INITIAL_LOGIN_LOGS.map((l) => (
                        <tr key={l.id} className="oa-row">
                          <td className="whitespace-nowrap pl-5 pr-3 py-3"><AvatarChip name={l.name} showName /></td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <CodeChip value={l.username} copyable={false} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">{l.source}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-xs tabular-nums text-slate-500">{l.time}</td>
                          <td className="px-3 py-3 text-xs text-slate-500">{l.browser}</td>
                          <td className="whitespace-nowrap pl-3 pr-5 py-3">
                            <CodeChip value={l.ip} onCopied={(v) => pushToast(`已复制 IP ${v}`, 'info')} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {logTab === 'audit' && (
                  <table className="oa-table min-w-[780px] text-[13px]">
                    <thead>
                      <tr>
                        <th className="whitespace-nowrap pl-5 pr-3 py-2.5">操作人</th>
                        <th className="whitespace-nowrap px-3 py-2.5">模块</th>
                        <th className="whitespace-nowrap px-3 py-2.5">动作</th>
                        <th className="px-3 py-2.5">对象</th>
                        <th className="whitespace-nowrap px-3 py-2.5">时间</th>
                        <th className="whitespace-nowrap pl-3 pr-5 py-2.5 text-right">详情</th>
                      </tr>
                    </thead>
                    <tbody>
                      {INITIAL_AUDIT_LOGS.map((l) => (
                        <tr key={l.id} onClick={() => setAuditDetail(l)} className="oa-row cursor-pointer">
                          <td className="whitespace-nowrap pl-5 pr-3 py-3"><AvatarChip name={l.operator} showName /></td>
                          <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">{l.module}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-xs font-semibold text-slate-800">{l.action}</td>
                          <td className="max-w-[260px] truncate px-3 py-3 text-xs text-slate-600" title={l.target}>{l.target}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-xs tabular-nums text-slate-500">{l.time}</td>
                          <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                            <ActionPill onClick={() => setAuditDetail(l)}>查看</ActionPill>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              <TableFooter total={logTab === 'login' ? INITIAL_LOGIN_LOGS.length : INITIAL_AUDIT_LOGS.length} />
            </DataTableCard>
          </div>
        )}

        {/* 7. 系统信息 */}
        {sub === 'license' && (
          <div className="max-w-3xl p-6 text-xs">
            <SurfaceCard title="运行许可详情" badge={BRAND_CONFIG.version} extra={<StatusBadge value="生效中" />}>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                {[
                  ['系统版本', BRAND_CONFIG.version],
                  ['运行环境', '生产环境'],
                  ['授权人数', '2,000 人'],
                  ['组织部门', '15 个部门'],
                  ['暗水印保护', watermarkEnabled ? '已开启' : '已关闭'],
                  ['有效期', '长期有效'],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                    <div className="text-slate-400">{k}</div>
                    <div className="mt-1 text-sm font-bold tabular-nums text-slate-900">{v}</div>
                  </div>
                ))}
              </div>
            </SurfaceCard>
          </div>
        )}
      </div>

      <Drawer
        open={Boolean(activeDict)}
        onClose={() => setActiveDict(null)}
        title={activeDict ? `${activeDict.name} (${activeDict.code})` : ''}
        subtitle={activeDict ? `共 ${activeDict.entries.length} 个枚举值 · 最近更新 ${activeDict.updatedAt}` : ''}
        tone="indigo"
        widthClass="max-w-lg"
      >
        {activeDict && (
          <div className="space-y-4 text-xs">
            <DrawerSection title="新增字典枚举项" icon={<Plus className="h-3.5 w-3.5" />} tone="brand">
              <div className="flex gap-2">
                <input
                  value={newEntryCode}
                  onChange={(e) => setNewEntryCode(e.target.value)}
                  placeholder="选项编码"
                  className="oa-input font-mono"
                />
                <input
                  value={newEntryLabel}
                  onChange={(e) => setNewEntryLabel(e.target.value)}
                  placeholder="显示名称"
                  className="oa-input"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newEntryCode.trim() || !newEntryLabel.trim()) return;
                    const entry = {
                      code: newEntryCode.trim(),
                      label: newEntryLabel.trim(),
                      sort: activeDict.entries.length + 1,
                    };
                    const updated: AdminDictItem = {
                      ...activeDict,
                      updatedAt: '2026-12-22',
                      entries: [...activeDict.entries, entry],
                    };
                    setDicts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
                    setActiveDict(updated);
                    setNewEntryCode('');
                    setNewEntryLabel('');
                    pushToast('已添加字典项', 'success');
                  }}
                  className="oa-btn-brand shrink-0 px-3 text-xs"
                >
                  添加
                </button>
              </div>
            </DrawerSection>

            <DrawerSection title="已配置选项清单" tone="indigo" noPadding>
              <table className="oa-table text-xs">
                <thead>
                  <tr>
                    <th className="py-2 pl-4">排序</th>
                    <th className="py-2">编码</th>
                    <th className="py-2 pr-4">名称</th>
                  </tr>
                </thead>
                <tbody>
                  {activeDict.entries.map((e) => (
                    <tr key={e.code} className="oa-row">
                      <td className="py-2.5 pl-4 tabular-nums text-slate-400">{e.sort}</td>
                      <td className="py-2.5 font-mono text-[#2356D8]">{e.code}</td>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">{e.label}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DrawerSection>
          </div>
        )}
      </Drawer>

      <Drawer
        open={Boolean(auditDetail)}
        onClose={() => setAuditDetail(null)}
        title={auditDetail?.action || ''}
        subtitle={auditDetail ? `${auditDetail.module} · ${auditDetail.time}` : ''}
        badge={auditDetail ? <StatusBadge value={auditDetail.module} /> : undefined}
        tone="cyan"
        widthClass="max-w-lg"
      >
        {auditDetail && (
          <div className="space-y-4 text-xs">
            <DrawerSection title="审计上下文" tone="cyan">
              <DrawerKvGrid
                cols={2}
                items={[
                  { label: '操作人', value: `${auditDetail.operator} (${auditDetail.username})` },
                  { label: '操作时间', value: <span className="tabular-nums">{auditDetail.time}</span> },
                  { label: '所属模块', value: auditDetail.module },
                  { label: '来源 IP', value: <span className="font-mono">{auditDetail.ip}</span> },
                  { label: '操作对象', value: auditDetail.target, span2: true },
                ]}
              />
            </DrawerSection>
            <DrawerSection title="变更详情说明" tone="brand">
              <p className="leading-relaxed text-slate-700">{auditDetail.detail}</p>
            </DrawerSection>
          </div>
        )}
      </Drawer>

      <Modal
        open={addAdminOpen}
        onClose={() => setAddAdminOpen(false)}
        title="新增管理员"
        footer={
          <button
            type="button"
            onClick={() => {
              if (!naName.trim() || !naAccount.trim()) return;
              setAdmins((prev) => [
                {
                  id: `adm-${Date.now()}`,
                  username: naAccount.trim(),
                  name: naName.trim(),
                  org: '总经办',
                  isSystem: adminTab === 'sys',
                  modules: naModules,
                  orgScope: '本部门',
                },
                ...prev,
              ]);
              setNaName('');
              setNaAccount('');
              setAddAdminOpen(false);
              pushToast('管理员已添加', 'success');
            }}
            className="oa-btn-brand text-xs"
          >
            确定
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <input value={naName} onChange={(e) => setNaName(e.target.value)} placeholder="姓名" className="oa-input" />
          <input value={naAccount} onChange={(e) => setNaAccount(e.target.value)} placeholder="账号" className="oa-input font-mono" />
          {adminTab === 'sub' && (
            <input value={naModules} onChange={(e) => setNaModules(e.target.value)} placeholder="负责模块" className="oa-input" />
          )}
        </div>
      </Modal>

      <Modal
        open={newClientOpen}
        onClose={() => setNewClientOpen(false)}
        title="新增客户端"
        footer={
          <button
            type="button"
            onClick={() => {
              if (!ncId.trim()) return;
              setOauthClients((prev) => [
                ...prev,
                {
                  id: `oc-${Date.now()}`,
                  clientId: ncId.trim(),
                  clientSecret: `oa_demo_secret_${Math.random().toString(36).slice(2, 16)}`,
                  grantTypes: 'authorization_code',
                  redirectUri: ncRedirect,
                  accessTokenValidity: 7200,
                  refreshTokenValidity: 604800,
                  remark: '',
                },
              ]);
              setNcId('');
              setNewClientOpen(false);
              pushToast('客户端已创建', 'success');
            }}
            className="oa-btn-brand text-xs"
          >
            确定
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <input value={ncId} onChange={(e) => setNcId(e.target.value)} placeholder="Client ID" className="oa-input font-mono" />
          <input value={ncRedirect} onChange={(e) => setNcRedirect(e.target.value)} placeholder="回调地址" className="oa-input font-mono" />
        </div>
      </Modal>
    </div>
  );
};
