import React, { useState } from 'react';
import { Building2, Plus, SearchCheck, Trash2, UploadCloud, Users } from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { useOAStore } from '@/store/OAStoreContext';

interface CustomerFormDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const CustomerFormDrawer: React.FC<CustomerFormDrawerProps> = ({ open, onClose }) => {
  const { addCustomer, methodologyConfig, pushToast } = useOAStore();
  const sourceOptions = methodologyConfig.options.customerSources;
  const tierLabels = methodologyConfig.tierLabels;
  const [name, setName] = useState('');
  const [isListed, setIsListed] = useState<'是' | '否'>('是');
  const [source, setSource] = useState(sourceOptions[0] || '原厂生态协同');
  const [tier, setTier] = useState<'明星客户' | '金牛客户' | '潜力客户' | '常规客户'>('潜力客户');
  const [scale, setScale] = useState('2000-5000人');
  const [industry1, setIndustry1] = useState('先进制造');
  const [industry2, setIndustry2] = useState('智能装备与电子');
  const [salesOwner, setSalesOwner] = useState('向望俊');
  const [preSalesOwner, setPreSalesOwner] = useState('李嘉豪');
  const [afterSalesOwner, setAfterSalesOwner] = useState('何志伟');
  const [operationOwner, setOperationOwner] = useState('吴思琪');
  const [address, setAddress] = useState('');
  const [contacts, setContacts] = useState([
    { id: 'nc-1', name: '', gender: '男', dept: '信息中心', title: 'IT经理', tendency: '支持合作', authority: '技术决策人', phone: '', email: '' },
  ]);

  const lookupQixin = () => {
    if (!name.trim()) {
      pushToast('请先输入客户名称', 'warning');
      return;
    }
    setAddress('深圳市南山区高新技术产业园区科技中二路 A 栋 18F');
    setScale('5000人以上');
    setIsListed('是');
    pushToast('已自动补全工商信息', 'success');
  };

  const handleSave = () => {
    if (!name.trim()) {
      pushToast('请输入客户名称', 'warning');
      return;
    }
    addCustomer({
      name: name.trim(),
      tier,
      industry1,
      industry2,
      salesOwner,
      projectOwner: '赵建国',
      preSalesOwner,
      afterSalesOwner,
      operationOwner,
      coopCount: 0,
      visitCount: 1,
      deliveryCount: 0,
      operationStatus: '待经营',
      satisfaction: 5.0,
      isListed,
      lastVisitAt: '2026-12-22',
      projectCount: 0,
      source,
      scale,
      address: address || '深圳市南山区科技园',
      activeStatus: '高活跃',
      totalAmount: 0,
      contacts: contacts.filter((c) => c.name.trim()),
    });
    setName('');
    setAddress('');
    onClose();
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="新建客户"
      subtitle="支持工商信息一键补全 · 自动建立销/售前/售后铁三角归属"
      badge={
        <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
          {tier}
        </span>
      }
      tone="brand"
      widthClass="max-w-3xl"
      footer={
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={onClose} className="oa-btn-ghost text-xs">
            取消
          </button>
          <button type="button" onClick={handleSave} className="oa-btn-brand text-xs">
            保存客户档案
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <DrawerSection title="企业基础档案与归属" icon={<Building2 className="h-3.5 w-3.5" />} tone="brand">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-600">客户名称 *</label>
              <div className="flex gap-2">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="企业工商全称"
                  className="oa-input flex-1"
                />
                <button type="button" onClick={lookupQixin} className="oa-btn-subtle shrink-0 text-xs">
                  <SearchCheck className="h-3.5 w-3.5" />
                  工商补全
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">客户等级 *</label>
              <select value={tier} onChange={(e) => setTier(e.target.value as typeof tier)} className="oa-input">
                <option value="明星客户">{tierLabels?.明星客户 || '明星客户'}</option>
                <option value="金牛客户">{tierLabels?.金牛客户 || '金牛客户'}</option>
                <option value="潜力客户">{tierLabels?.潜力客户 || '潜力客户'}</option>
                <option value="常规客户">{tierLabels?.常规客户 || '常规客户'}</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">上市情况</label>
              <select value={isListed} onChange={(e) => setIsListed(e.target.value as '是' | '否')} className="oa-input">
                <option value="是">是</option>
                <option value="否">否</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">客户来源</label>
              <select value={source} onChange={(e) => setSource(e.target.value)} className="oa-input">
                {sourceOptions.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">企业规模</label>
              <select value={scale} onChange={(e) => setScale(e.target.value)} className="oa-input">
                <option>500人以下</option>
                <option>500-2000人</option>
                <option>2000-5000人</option>
                <option>5000人以上</option>
                <option>10000人以上</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">一级行业</label>
              <select value={industry1} onChange={(e) => setIndustry1(e.target.value)} className="oa-input">
                <option>先进制造</option>
                <option>医疗健康</option>
                <option>新能源与汽车</option>
                <option>金融证券</option>
                <option>能源电力</option>
                <option>现代物流</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">二级行业</label>
              <input value={industry2} onChange={(e) => setIndustry2(e.target.value)} className="oa-input" />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">销售负责人 *</label>
              <input value={salesOwner} onChange={(e) => setSalesOwner(e.target.value)} className="oa-input" />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">售前负责人</label>
              <input value={preSalesOwner} onChange={(e) => setPreSalesOwner(e.target.value)} className="oa-input" />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">售后负责人</label>
              <input value={afterSalesOwner} onChange={(e) => setAfterSalesOwner(e.target.value)} className="oa-input" />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">经营负责人</label>
              <input value={operationOwner} onChange={(e) => setOperationOwner(e.target.value)} className="oa-input" />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="mb-1.5 block text-xs font-medium text-slate-600">办公地址</label>
              <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="详细地址" className="oa-input" />
            </div>
          </div>
        </DrawerSection>

        <DrawerSection
          title="决策链与关键联系人"
          icon={<Users className="h-3.5 w-3.5" />}
          tone="indigo"
          noPadding
          badge={
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#3730A3]">
              {contacts.length} 位
            </span>
          }
          extra={
            <button
              type="button"
              onClick={() =>
                setContacts((prev) => [
                  ...prev,
                  { id: `nc-${Date.now()}`, name: '', gender: '男', dept: '', title: '', tendency: '中立偏积极', authority: '经办执行人', phone: '', email: '' },
                ])
              }
              className="oa-btn-subtle h-7 px-2.5 text-[11px]"
            >
              <Plus className="h-3.5 w-3.5" />
              添加联系人
            </button>
          }
        >
          <div className="overflow-x-auto">
            <table className="oa-table min-w-[600px] text-xs">
              <thead>
                <tr>
                  <th className="w-8 py-2 pl-2.5 text-center">#</th>
                  <th className="py-2 px-2">姓名</th>
                  <th className="px-2 py-2">部门</th>
                  <th className="px-2 py-2">职务</th>
                  <th className="px-2 py-2">职权</th>
                  <th className="px-2 py-2">电话</th>
                  <th className="w-8 py-2" />
                </tr>
              </thead>
              <tbody>
                {contacts.map((row, idx) => (
                  <tr key={row.id} className="oa-row">
                    <td className="py-2 pl-2.5 text-center tabular-nums text-slate-400">{idx + 1}</td>
                    <td className="py-2 px-2">
                      <input
                        value={row.name}
                        onChange={(e) => setContacts((prev) => prev.map((c) => (c.id === row.id ? { ...c, name: e.target.value } : c)))}
                        placeholder="姓名"
                        className="oa-input h-8 py-1 text-xs"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        value={row.dept}
                        onChange={(e) => setContacts((prev) => prev.map((c) => (c.id === row.id ? { ...c, dept: e.target.value } : c)))}
                        className="oa-input h-8 py-1 text-xs"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        value={row.title}
                        onChange={(e) => setContacts((prev) => prev.map((c) => (c.id === row.id ? { ...c, title: e.target.value } : c)))}
                        className="oa-input h-8 py-1 text-xs"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <select
                        value={row.authority}
                        onChange={(e) => setContacts((prev) => prev.map((c) => (c.id === row.id ? { ...c, authority: e.target.value } : c)))}
                        className="oa-input h-8 py-1 text-xs"
                      >
                        <option>最终决策人</option>
                        <option>技术决策人</option>
                        <option>商务议价人</option>
                        <option>经办执行人</option>
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <input
                        value={row.phone}
                        onChange={(e) => setContacts((prev) => prev.map((c) => (c.id === row.id ? { ...c, phone: e.target.value } : c)))}
                        placeholder="手机号"
                        className="oa-input h-8 py-1 text-xs"
                      />
                    </td>
                    <td className="py-2 pr-2 text-right">
                      <button
                        type="button"
                        onClick={() => setContacts((prev) => prev.filter((c) => c.id !== row.id))}
                        className="text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DrawerSection>

        <DrawerSection title="网络架构与拓扑附件" icon={<UploadCloud className="h-3.5 w-3.5" />} tone="cyan">
          <div className="flex items-center gap-3 rounded-xl border border-dashed border-[#CBD5E1] bg-[#FAFBFD] px-4 py-4 text-xs text-slate-500 transition hover:border-[#2356D8] hover:bg-[#F5F8FF]">
            <UploadCloud className="h-5 w-5 text-[#2356D8]" />
            <span>上传客户现网拓扑图或安全架构资料（支持 PNG / PDF / Visio）</span>
          </div>
        </DrawerSection>
      </div>
    </Drawer>
  );
};
