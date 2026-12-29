import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Input, Switch } from 'antd';
import { BookOpen, Building2, Layers, Loader2, Package, Share2, Truck } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { updateOrgSharingPolicy } from '@/services/api/org.api';
import type { OrgMode, OrgSharingPolicy } from '@/types/oa';
import { setActiveOrgMode } from '@/utils/orgModeStore';

interface OrgSharingPolicyModalProps {
  open: boolean;
  policy: OrgSharingPolicy;
  onClose: () => void;
  onSaved: (next: OrgSharingPolicy) => void;
  onNotify?: (msg: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
}

export const OrgSharingPolicyModal: React.FC<OrgSharingPolicyModalProps> = ({
  open,
  policy,
  onClose,
  onSaved,
  onNotify,
}) => {
  const nameId = React.useId();
  const [draft, setDraft] = useState<OrgSharingPolicy>(policy);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setDraft(policy);
  }, [open, policy]);

  const handleSave = async () => {
    if (saving) return;
    if (draft.enableDualOrg && (!draft.distributorLabel.trim() || !draft.resellerLabel.trim())) {
      document.getElementById(nameId + (!draft.distributorLabel.trim() ? '-dist' : '-reseller'))?.focus();
      onNotify?.('请填写两套组织的显示名称', 'warning');
      return;
    }
    setSaving(true);
    try {
      const saved = await updateOrgSharingPolicy({
        ...draft,
        distributorLabel: draft.distributorLabel.trim() || policy.distributorLabel || '总代业务体系',
        resellerLabel: draft.resellerLabel.trim() || policy.resellerLabel || '代理商业务体系',
      });
      if (!saved.enableDualOrg) {
        setActiveOrgMode(saved.defaultOrgMode);
      }
      onSaved(saved);
      onNotify?.('双组织与数据共享配置已保存', 'success');
      onClose();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '保存共享配置失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const sharingItems: {
    key: 'shareProducts' | 'shareCustomers' | 'shareSuppliers' | 'shareKnowledgeBase';
    label: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      key: 'shareProducts',
      label: '跨组织共享产品库',
      desc: '两套业务体系共用同一份产品型号、报价目录与原厂分类',
      icon: Package,
    },
    {
      key: 'shareCustomers',
      label: '跨组织共享客户主档案',
      desc: '共用客户基础档案与联系人，商机与合同仍按所属组织隔离',
      icon: Building2,
    },
    {
      key: 'shareSuppliers',
      label: '跨组织共享供应商库',
      desc: '共用上游厂家与供应商档案，便于统一采购对账',
      icon: Truck,
    },
    {
      key: 'shareKnowledgeBase',
      label: '跨组织共享知识库',
      desc: '公告制度、方案文档与培训资料在双组织内同步可见',
      icon: BookOpen,
    },
  ];

  const defaultModeOptions: { value: OrgMode; label: string }[] = [
    { value: 'distributor', label: draft.distributorLabel || '总代业务体系' },
    { value: 'reseller', label: draft.resellerLabel || '代理商业务体系' },
  ];

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title="双组织与主数据共享配置"
      icon={<Share2 className="h-4 w-4" />}
      maxWidthClass="max-w-xl"
      footer={
        <>
          <button type="button" disabled={saving} onClick={onClose} className="oa-btn-ghost text-xs">
            取消
          </button>
          <button type="button" disabled={saving} onClick={() => void handleSave()} className="oa-btn-brand text-xs">
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{saving ? '保存中...' : '保存配置'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="flex items-center justify-between border-b border-[#EDF2F7] pb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF3FF] text-[#2356D8]">
              <Layers className="h-4 w-4" />
            </span>
            <div>
              <div className="text-[13px] font-semibold text-slate-900">启用双组织切换</div>
              <div className="text-[11.5px] text-slate-500">
                开启后，拥有双组织兼岗的成员可在顶栏一键切换业务体系
              </div>
            </div>
          </div>
          <Switch
            aria-label="启用双组织"
            disabled={saving}
            checked={draft.enableDualOrg}
            onChange={(checked) => setDraft((prev) => ({ ...prev, enableDualOrg: checked }))}
          />
        </div>

        <div className={`space-y-4 transition-opacity duration-150 ${draft.enableDualOrg ? 'opacity-100' : 'pointer-events-none opacity-45'}`}>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label htmlFor={nameId + '-dist'} className="mb-1.5 block font-medium text-slate-600">总代组织显示名称</label>
              <Input
                id={nameId + '-dist'}
                disabled={saving || !draft.enableDualOrg}
                maxLength={20}
                value={draft.distributorLabel}
                onChange={(e) => setDraft((prev) => ({ ...prev, distributorLabel: e.target.value }))}
                onPressEnter={(event) => { if (!event.nativeEvent.isComposing) void handleSave(); }}
                placeholder="总代业务体系"
              />
            </div>
            <div>
              <label htmlFor={nameId + '-reseller'} className="mb-1.5 block font-medium text-slate-600">代理商组织显示名称</label>
              <Input
                id={nameId + '-reseller'}
                disabled={saving || !draft.enableDualOrg}
                maxLength={20}
                value={draft.resellerLabel}
                onChange={(e) => setDraft((prev) => ({ ...prev, resellerLabel: e.target.value }))}
                onPressEnter={(event) => { if (!event.nativeEvent.isComposing) void handleSave(); }}
                placeholder="代理商业务体系"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3.5">
            <span className="font-medium text-slate-600">默认进入业务体系</span>
            <div role="group" aria-label="默认进入业务体系" className="inline-flex min-w-0 max-w-full rounded-lg border border-[#DCE3EE] bg-[#F3F6FA] p-0.5">
              {defaultModeOptions.map((opt) => {
                const active = draft.defaultOrgMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    aria-pressed={active}
                    title={opt.label}
                    type="button"
                    disabled={saving || !draft.enableDualOrg}
                    onClick={() => setDraft((prev) => ({ ...prev, defaultOrgMode: opt.value }))}
                    className={`relative min-w-0 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                      active ? 'font-semibold text-[#1D46B8]' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="org-sharing-default-mode"
                        transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                        className="absolute inset-0 rounded-md bg-white shadow-xs"
                      />
                    )}
                    <span className="relative z-10 block truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-2 text-[11.5px] font-semibold text-slate-500">主数据跨组织共享范围</div>
            <div className="divide-y divide-[#EDF2F7] rounded-xl border border-[#E2E8F0] bg-white">
              {sharingItems.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.key} className="flex items-center justify-between gap-3 px-3.5 py-3">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#2356D8]" />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900">{item.label}</div>
                        <div className="mt-0.5 text-[11.5px] text-slate-500">{item.desc}</div>
                      </div>
                    </div>
                    <Switch
                      size="small"
                      aria-label={item.label}
                      disabled={saving || !draft.enableDualOrg}
                      checked={draft[item.key]}
                      onChange={(checked) => setDraft((prev) => ({ ...prev, [item.key]: checked }))}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-2.5 text-[11px] text-slate-400">
              商机、合同、收付款与交付单据始终按所属组织隔离。
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
};
