import { checkLeadCollision } from '@/services/api/salesUpgrade.api';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Input, Select, type InputRef } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  FileText,
  Loader2,
  Plus,
  SearchCheck,
  Send,
  Sparkles,
  Trash2,
  UploadCloud,
  Users,
  X,
} from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { AvatarChip } from '@/components/ui/StripeKit';
import { useOAStore } from '@/store/OAStoreContext';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { isRemoteApiMode } from '@/services/api/auth.api';
import {
  customerApi,
  directoryItemToCustomerRecord,
  findCustomerCollision,
  isValidCreditCode,
  maskCreditCode,
  normalizeCreditCode,
  registerCustomerCreditCode,
  type QixinBusinessInfo,
} from '@/services/api/customer.api';
import { parseLicenseText } from '@/services/api/financeWorkspace.api';
import { getTodayStr } from '@/utils/date';
import type { CustomerClaimRequest, CustomerRecord } from '@/types/oa';

interface CustomerFormDrawerProps {
  open: boolean;
  onClose: () => void;
  existingCustomers?: CustomerRecord[];
  onRequestTransfer?: (existingCustomer: CustomerRecord) => void;
  onCreated?: (customer: CustomerRecord) => void;
}

const INDUSTRY_OPTIONS = [
  '先进制造',
  '医疗健康',
  '新能源与汽车',
  '金融证券',
  '能源电力',
  '现代物流',
  '信息服务',
  '政企事业',
];

const SCALE_OPTIONS = [
  '500人以下',
  '500-2000人',
  '2000-5000人',
  '5000人以上',
  '10000人以上',
];

const AUTHORITY_OPTIONS = ['最终决策', '商务决策', '选型决策', '商务评估', '选型评估', '普通参与'];
const STANCE_OPTIONS = ['教练', '支持者', '中立者', '反对者'];

const CLAIM_REASON_OPTIONS: CustomerClaimRequest['reasonType'][] = [
  '已有关键人关系',
  '原负责人长期未跟进',
  '客户主动指定对接',
  '区域/行业协同划分',
];

export const CustomerFormDrawer: React.FC<CustomerFormDrawerProps> = ({
  open,
  onClose,
  existingCustomers,
  onRequestTransfer,
  onCreated,
}) => {
  const {
    user,
    customers,
    addCustomer,
    requestCustomerClaim,
    methodologyConfig,
    pushToast,
  } = useOAStore();

  const sourceOptions = methodologyConfig.options.customerSources;
  const tierLabels = methodologyConfig.tierLabels;
  const meName = user?.name || '';

  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [creditCode, setCreditCode] = useState('');
  const [qixinMeta, setQixinMeta] = useState<Partial<QixinBusinessInfo> | null>(null);
  const [qixinFeedback, setQixinFeedback] = useState<{
    type: 'success' | 'warning';
    text: string;
  } | null>(null);
  const [qixinLoading, setQixinLoading] = useState(false);
  const [licensePasteOpen, setLicensePasteOpen] = useState(false);
  const [licenseRawText, setLicenseRawText] = useState('');
  const [licenseParsing, setLicenseParsing] = useState(false);
  const [highlightedFields, setHighlightedFields] = useState<string[]>([]);
  const nameInput = useRef<InputRef>(null);
  const creditInput = useRef<InputRef>(null);
  const [nameError, setNameError] = useState(false);
  const highlightTimerRef = useRef<number | null>(null);

  const flashRecognizedFields = (keys: string[]) => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    setHighlightedFields(keys);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedFields([]);
    }, 2800);
  };

  const isFieldHit = (key: string) => highlightedFields.includes(key);
  const hitFieldWrapCls = (key: string) =>
    isFieldHit(key)
      ? 'rounded-lg bg-emerald-50/55 ring-2 ring-emerald-400/50 transition-all duration-300'
      : 'transition-all duration-300';

  const [isListed, setIsListed] = useState<'是' | '否' | undefined>(isRemoteApiMode() ? undefined : '是');
  const [source, setSource] = useState(sourceOptions[0] || '原厂生态协同');
  const [tier, setTier] = useState<'明星客户' | '金牛客户' | '潜力客户' | '常规客户'>('潜力客户');
  const [scale, setScale] = useState(isRemoteApiMode() ? '' : '2000-5000人');
  const [industry1, setIndustry1] = useState(isRemoteApiMode() ? '' : '先进制造');
  const [industry2, setIndustry2] = useState(isRemoteApiMode() ? '' : '智能装备与电子');
  const [salesOwner, setSalesOwner] = useState(meName);
  const [preSalesOwner, setPreSalesOwner] = useState('');
  const [afterSalesOwner, setAfterSalesOwner] = useState('');
  const [operationOwner, setOperationOwner] = useState('');
  const [address, setAddress] = useState('');
  const [attachments, setAttachments] = useState<{ id: string; name: string; size: string }[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // 撞单后内联划转申请状态（当父组件未传 onRequestTransfer 时原地闭环）
  const [inlineClaimOpen, setInlineClaimOpen] = useState(false);
  const [inlineClaimReason, setInlineClaimReason] =
    useState<CustomerClaimRequest['reasonType']>('已有关键人关系');
  const [inlineClaimDesc, setInlineClaimDesc] = useState('');
  const [claimSubmitting, setClaimSubmitting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [contacts, setContacts] = useState<
    {
      id: string;
      name: string;
      gender: string;
      dept: string;
      title: string;
      tendency: string;
      stance: '教练' | '支持者' | '中立者' | '反对者';
      authority: string;
      decisionRole: '最终决策' | '商务决策' | '选型决策' | '商务评估' | '选型评估' | '普通参与';
      phone: string;
      email: string;
    }[]
  >([
    {
      id: 'nc-1',
      name: '',
      gender: '男',
      dept: '信息中心',
      title: 'IT经理',
      tendency: '支持者',
      stance: '支持者',
      authority: '选型决策',
      decisionRole: '选型决策',
      phone: '',
      email: '',
    },
  ]);

  const activeEmployees = useMemo(
    () => isRemoteApiMode() ? [] : ORG_EMPLOYEES.filter((e) => e.status === '在职'),
    []
  );

  const empMap = useMemo(() => {
    const map = new Map<string, (typeof ORG_EMPLOYEES)[number]>();
    if (!isRemoteApiMode()) ORG_EMPLOYEES.forEach((e) => map.set(e.name, e));
    return map;
  }, []);

  const [remoteDirectoryCustomers, setRemoteDirectoryCustomers] = useState<CustomerRecord[] | null>(
    null
  );

  useEffect(() => {
    setRemoteDirectoryCustomers(null);
    if (!open || !isRemoteApiMode() || existingCustomers) return;
    const controller = new AbortController();
    void customerApi
      .searchCustomerDirectory(
        { currentUserName: meName },
        { fallbackCustomers: customers, signal: controller.signal }
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source === 'remote') {
          setRemoteDirectoryCustomers(res.data.items.map(directoryItemToCustomerRecord));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [open, existingCustomers, user?.id, meName]);

  const collisionPool = existingCustomers ?? remoteDirectoryCustomers ?? (isRemoteApiMode() ? [] : customers);

  // 实时企业全称 & 统一社会信用代码防撞单检测
  const collision = useMemo(
    () => findCustomerCollision({ name, creditCode }, collisionPool),
    [name, creditCode, collisionPool]
  );

  const [similar, setSimilar] = useState<Awaited<ReturnType<typeof checkLeadCollision>>>([]);
  useEffect(() => {
    setSimilar([]);
    if (!open || !isRemoteApiMode() || name.trim().length < 2 || collision) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void checkLeadCollision(name.trim(), normalizeCreditCode(creditCode), controller.signal)
        .then(rows => { if (!controller.signal.aborted) setSimilar(rows); })
        .catch(() => { /* 没有线索查看权限时仍保留客户名录精确查重。 */ });
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [open, name, creditCode, Boolean(collision)]);

  const collisionOwnerEmp = !isRemoteApiMode() && collision ? empMap.get(collision.customer.salesOwner) : undefined;
  const collisionOwner = collision?.customer as (CustomerRecord & { ownerId?: string; ownerResigned?: boolean; followStatus?: string }) | undefined;
  const collisionIsMine = !!collisionOwner && (isRemoteApiMode()
    ? collisionOwner.ownerId === user?.id
    : collisionOwner.salesOwner === meName);
  const collisionOwnerResigned = collisionOwner?.ownerResigned || collisionOwnerEmp?.status === '已离职';
  const normalizedCredit = normalizeCreditCode(creditCode);
  const creditFormatValid = normalizedCredit.length === 18 && isValidCreditCode(normalizedCredit);

  const buildOwnerOptions = (preferredDeptKeyword?: string, currentVal?: string) => {
    const sorted = [...activeEmployees].sort((a, b) => {
      if (!preferredDeptKeyword) return 0;
      const aHit = a.dept.includes(preferredDeptKeyword) || a.role.includes(preferredDeptKeyword) ? 0 : 1;
      const bHit = b.dept.includes(preferredDeptKeyword) || b.role.includes(preferredDeptKeyword) ? 0 : 1;
      return aHit - bHit;
    });
    const list = sorted.map((e) => ({
      value: e.name,
      label: e.name,
      dept: e.dept.replace(/（.*?）/, ''),
      role: e.role,
    }));
    if (currentVal && !list.some((item) => item.value === currentVal)) {
      list.unshift({ value: currentVal, label: currentVal, dept: '', role: '' });
    }
    return list;
  };

  const renderEmployeeOption = (oriOption: { data: { label?: string; dept?: string; role?: string } }) => {
    const { label = '', dept = '', role = '' } = oriOption.data;
    return (
      <div className="flex items-center justify-between gap-2 py-0.5">
        <AvatarChip name={label} showName size="sm" />
        <span className="truncate text-[11px] text-slate-400">
          {[dept, role].filter(Boolean).join(' · ')}
        </span>
      </div>
    );
  };

  const resetForm = () => {
    setName('');
    setShortName('');
    setCreditCode('');
    setQixinMeta(null);
    setQixinFeedback(null);
    setLicensePasteOpen(false);
    setLicenseRawText('');
    setHighlightedFields([]);
    setNameError(false);
    setAddress('');
    if (isRemoteApiMode()) {
      setScale('');
      setIndustry1('');
      setIndustry2('');
      setIsListed(undefined);
    }
    setAttachments([]);
    setInlineClaimOpen(false);
    setInlineClaimDesc('');
    setContacts([
      {
        id: `nc-${Date.now()}`,
        name: '',
        gender: '男',
        dept: '信息中心',
        title: 'IT经理',
        tendency: '支持者',
        stance: '支持者',
        authority: '选型决策',
        decisionRole: '选型决策',
        phone: '',
        email: '',
      },
    ]);
  };

  const lookup = useRef<AbortController | null>(null);
  const clearLookup = () => {
    lookup.current?.abort();
    setQixinLoading(false);
    setQixinMeta(null);
    setQixinFeedback(null);
  };
  useEffect(() => {
    if (!open) {
      clearLookup();
      resetForm();
    }
    return () => {
      lookup.current?.abort();
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, [open]);

  const lookupQixin = async () => {
    const query = name.trim() || normalizedCredit;
    if (!query) {
      setQixinFeedback({ type: 'warning', text: '请先输入客户名称或统一社会信用代码' });
      return;
    }
    clearLookup();
    const controller = new AbortController();
    lookup.current = controller;
    setQixinLoading(true);
    try {
      const res = await customerApi.queryQixinBusinessInfo(query, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const info = res.data;
      const hitKeys: string[] = [];
      setQixinMeta(info);
      setName(info.name);
      setNameError(false);
      hitKeys.push('name');
      if (info.shortName) {
        setShortName(info.shortName);
        hitKeys.push('shortName');
      }
      if (info.creditCode) {
        setCreditCode(info.creditCode);
        hitKeys.push('creditCode');
      }
      if (info.address) {
        setAddress(info.address);
        hitKeys.push('address');
      }
      if (info.scale) {
        setScale(info.scale);
        hitKeys.push('scale');
      }
      if (info.isListed === '是' || info.isListed === '否') {
        setIsListed(info.isListed);
        hitKeys.push('isListed');
      }
      if (info.industry1) {
        setIndustry1(info.industry1);
        hitKeys.push('industry1');
      }
      if (info.industry2) {
        setIndustry2(info.industry2);
        hitKeys.push('industry2');
      }
      flashRecognizedFields(hitKeys);

      const hit = findCustomerCollision(
        { name: info.name, creditCode: info.creditCode },
        collisionPool
      );
      setQixinFeedback(
        hit ? null : { type: 'success', text: `已自动填入 ${hitKeys.length} 项工商资料` }
      );
    } catch (error) {
      if (!controller.signal.aborted) {
        setQixinFeedback({
          type: 'warning',
          text: error instanceof Error ? error.message : '工商查验暂未接通，请手动补全资料',
        });
      }
    } finally {
      if (!controller.signal.aborted) setQixinLoading(false);
    }
  };

  const handleParseLicenseText = async () => {
    if (!licenseRawText.trim()) {
      pushToast('请先粘贴企业工商或营业执照文本', 'warning');
      return;
    }
    setLicenseParsing(true);
    try {
      const res = await parseLicenseText(licenseRawText);
      const info = res.data;
      if (!info.name && !info.creditCode && !info.address) {
        pushToast('未提取到企业名称或信用代码，请核对粘贴内容', 'warning');
        return;
      }
      const hitKeys: string[] = [];
      if (info.name) {
        setName(info.name);
        setNameError(false);
        hitKeys.push('name');
      }
      if (info.shortName) {
        setShortName(info.shortName);
        hitKeys.push('shortName');
      }
      if (info.creditCode) {
        setCreditCode(normalizeCreditCode(info.creditCode));
        hitKeys.push('creditCode');
      }
      if (info.address) {
        setAddress(info.address);
        hitKeys.push('address');
      }
      if (info.industry1 && INDUSTRY_OPTIONS.includes(info.industry1)) {
        setIndustry1(info.industry1);
        hitKeys.push('industry1');
      }
      if (info.scale && SCALE_OPTIONS.includes(info.scale)) {
        setScale(info.scale);
        hitKeys.push('scale');
      }
      flashRecognizedFields(hitKeys);
      setQixinMeta({
        name: info.name,
        creditCode: info.creditCode,
        address: info.address,
        legalRepresentative: info.legalRep || undefined,
        registeredCapital: info.registeredCapital || undefined,
        establishedDate: info.establishedDate || undefined,
      });
      setQixinFeedback({ type: 'success', text: `已识别并填入 ${hitKeys.length} 项工商信息` });
      setLicensePasteOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '识别工商文本失败', 'error');
    } finally {
      setLicenseParsing(false);
    }
  };

  const handleSubmitInlineClaim = async () => {
    if (!collision) return;
    if (!inlineClaimDesc.trim()) {
      pushToast('请填写客户关系或跟进计划', 'warning');
      return;
    }
    const approverName =
      collisionOwnerEmp?.manager && collisionOwnerEmp.manager !== '-'
        ? collisionOwnerEmp.manager
        : '';
    setClaimSubmitting(true);
    try {
      const res = await customerApi.submitClaimOrTransferRequest({
        customerId: collision.customer.id,
        customerName: collision.customer.name,
        currentOwner: collision.customer.salesOwner,
        applicant: meName,
        applicantDept: user?.department,
        approver: approverName,
        reasonType: inlineClaimReason,
        relationDesc: inlineClaimDesc.trim(),
      });
      if (isRemoteApiMode()) {
        if (res.source !== 'remote') {
          pushToast(res.fallbackReason || '提交归属划转申请失败', 'warning');
          return;
        }
        pushToast(
          `已提交「${collision.customer.shortName || collision.customer.name}」归属划转申请`,
          'success'
        );
        resetForm();
        onClose();
        return;
      }
      requestCustomerClaim({
        customerId: collision.customer.id,
        reasonType: inlineClaimReason,
        relationDesc: inlineClaimDesc.trim(),
      });
      resetForm();
      onClose();
    } finally {
      setClaimSubmitting(false);
    }
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setNameError(true);
      nameInput.current?.focus();
      pushToast('请输入客户全称', 'warning');
      return;
    }
    setNameError(false);
    if (collision) {
      pushToast(
        collisionIsMine
          ? `「${collision.customer.name}」已在您名下`
          : `「${collision.customer.name}」已有归属人，请发起划转申请`,
        'warning'
      );
      return;
    }
    if (normalizedCredit && !isValidCreditCode(normalizedCredit)) {
      creditInput.current?.focus();
      pushToast('统一社会信用代码格式不正确，请核对 18 位代码', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const today = isRemoteApiMode() ? '' : getTodayStr();
      const baseCustomer: Omit<CustomerRecord, 'id'> = {
        name: name.trim(),
        shortName: shortName.trim() || undefined,
        tier,
        industry1,
        industry2,
        salesOwner,
        projectOwner: '',
        preSalesOwner,
        afterSalesOwner,
        operationOwner,
        coopCount: 0,
        visitCount: 0,
        deliveryCount: 0,
        operationStatus: '待经营',
        satisfaction: 0,
        isListed: isListed ?? '否',
        lastVisitAt: today,
        unfollowedDays: 0,
        profileCompleteness: 0,
        projectCount: 0,
        source,
        scale,
        address: address.trim(),
        activeStatus: isRemoteApiMode() ? '低活跃' : '高活跃',
        totalAmount: 0,
        contacts: contacts
          .filter((c) => c.name.trim())
          .map((c) => ({
            ...c,
            status: '在职' as const,
          })),
      };

      const res = await customerApi.createCustomer({
        ...baseCustomer,
        isListed,
        creditCode: normalizedCredit || undefined,
      });

      if (isRemoteApiMode()) {
        if (res.source !== 'remote') {
          pushToast(res.fallbackReason || '客户保存失败', 'warning');
          return;
        }
        const saved = await Promise.all((baseCustomer.contacts || []).map(({ id, ...contact }) =>
          customerApi.upsertContactNode(res.data.id, contact)
        ));
        const failed = saved.filter((item) => item.source !== 'remote').length;
        if (failed) {
          pushToast(`客户已创建，${failed} 位联系人未保存，请在客户档案补录`, 'warning');
        } else {
          pushToast(`已创建客户「${res.data.name}」`, 'success');
        }
      } else {
        if (normalizedCredit) registerCustomerCreditCode(baseCustomer.name, normalizedCredit);
        addCustomer({ ...baseCustomer, code: res.data.code });
      }
      onCreated?.(res.data);
      resetForm();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handlePickFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const next = files.map((f) => ({
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: f.name,
      size:
        f.size >= 1024 * 1024
          ? `${(f.size / (1024 * 1024)).toFixed(1)} MB`
          : `${Math.max(1, Math.round(f.size / 1024))} KB`,
    }));
    setAttachments((prev) => [...prev, ...next]);
    e.target.value = '';
  };

  return (
    <Drawer
      open={open}
      onClose={() => { if (!submitting && !claimSubmitting) onClose(); }}
      title="新建客户"
      badge={
        <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
          {tierLabels?.[tier] || tier}
        </span>
      }
      tone="brand"
      widthClass="max-w-3xl"
      bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5 [&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]"
      footer={
        <div className="flex w-full items-center justify-end gap-2 pb-[env(safe-area-inset-bottom)] sm:ml-auto sm:w-auto sm:pb-0">
          <button type="button" onClick={onClose} disabled={submitting || claimSubmitting} className="oa-btn-ghost h-9 flex-1 text-xs sm:h-8 sm:flex-none">
            取消
          </button>
          <button
            type="button"
            disabled={submitting || licenseParsing || qixinLoading || Boolean(collision)}
            onClick={handleSave}
            className="oa-btn-brand h-9 flex-1 text-xs disabled:cursor-not-allowed disabled:opacity-50 sm:h-8 sm:flex-none"
          >
            {submitting ? '保存中...' : '保存客户档案'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <DrawerSection
          title="企业档案与归属"
          icon={<Building2 className="h-3.5 w-3.5" />}
          tone="brand"
          extra={
            <button
              type="button"
              aria-expanded={licensePasteOpen}
              onClick={() => setLicensePasteOpen((v) => !v)}
              className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition active:scale-[0.98] ${
                licensePasteOpen
                  ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                  : 'text-slate-500 hover:bg-[#F3F6FA] hover:text-[#1D46B8]'
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              <span>粘贴工商文本</span>
              <ChevronDown
                className={`h-3 w-3 transition-transform ${licensePasteOpen ? 'rotate-180' : ''}`}
              />
            </button>
          }
        >
          {/* 轻量可折叠工商文本一键识别条 */}
          <AnimatePresence initial={false}>
            {licensePasteOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div className="mb-4 space-y-2 border-b border-[#EDF2F7] pb-3.5">
                  <Input.TextArea
                    rows={3}
                    aria-label="工商信息"
                    value={licenseRawText}
                    onChange={(e) => setLicenseRawText(e.target.value)}
                    onKeyDown={(e) => {
                      if (!e.nativeEvent.isComposing && (e.metaKey || e.ctrlKey) && e.key === 'Enter' && licenseRawText.trim() && !licenseParsing) {
                        e.preventDefault();
                        void handleParseLicenseText();
                      }
                    }}
                    placeholder="粘贴营业执照或工商信息，按 Ctrl + Enter 识别"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setLicenseRawText('')}
                      className="oa-btn-ghost h-7 px-2.5 text-[11px]"
                    >
                      清空
                    </button>
                    <button
                      type="button"
                      disabled={licenseParsing || !licenseRawText.trim()}
                      onClick={() => void handleParseLicenseText()}
                      className="oa-btn-brand h-7 px-3 text-[11px] active:scale-[0.98] disabled:opacity-45"
                    >
                      {licenseParsing ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Sparkles className="h-3 w-3" />
                      )}
                      <span>{licenseParsing ? '识别中...' : '识别并填入'}</span>
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-600">客户全称 *</label>
                {isFieldHit('name') ? (
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F]">
                    已识别
                  </span>
                ) : nameError ? (
                  <span className="text-[11px] font-medium text-[#DC2626]">请输入客户全称</span>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <div className={`min-w-0 flex-1 ${hitFieldWrapCls('name')}`}>
                  <Input
                    ref={nameInput} aria-label="客户全称" aria-required="true"
                    value={name}
                    onChange={(e) => {
                      clearLookup();
                      setName(e.target.value);
                      setNameError(false);
                      setInlineClaimOpen(false);
                    }}
                    placeholder="输入企业工商全称或简称"
                    status={nameError ? 'error' : collision ? 'warning' : undefined}
                    className="w-full"
                  />
                </div>
                <button
                  type="button"
                  disabled={qixinLoading}
                  onClick={lookupQixin}
                  className="oa-btn-subtle h-[34px] shrink-0 px-3 text-xs active:scale-[0.98] sm:h-8"
                >
                  {qixinLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <SearchCheck className="h-3.5 w-3.5 text-[#2356D8]" />
                  )}
                  <span>{qixinLoading ? '查验中' : '启信补全'}</span>
                </button>
              </div>
              {/* 启信工商查验内联反馈条 */}
              <AnimatePresence>
                {qixinMeta && !collision && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-emerald-200/80 bg-emerald-50/55 px-3 py-1.5 text-[11.5px] text-slate-600"
                  >
                    <span className="inline-flex items-center gap-1 font-semibold text-[#0F8A5F]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {qixinFeedback?.text || '已自动填入工商资料'}
                    </span>
                    {qixinMeta.legalRepresentative && (
                      <span>法定代表人：{qixinMeta.legalRepresentative}</span>
                    )}
                    {qixinMeta.registeredCapital && (
                      <span className="tabular-nums">注册资本：{qixinMeta.registeredCapital}</span>
                    )}
                    {qixinMeta.establishedDate && (
                      <span className="tabular-nums">成立：{qixinMeta.establishedDate}</span>
                    )}
                    {qixinMeta.regStatus && (
                      <span className="font-medium text-[#0F8A5F]">{qixinMeta.regStatus}</span>
                    )}
                  </motion.div>
                )}
                {!qixinMeta && qixinFeedback?.type === 'warning' && !collision && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/75 px-3 py-1.5 text-[11.5px] text-amber-800"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                      <span>{qixinFeedback.text}</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setLicensePasteOpen(true)}
                        className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] transition hover:bg-[#EEF3FF]"
                      >
                        粘贴文本识别
                      </button>
                      <button
                        type="button"
                        onClick={() => setQixinFeedback(null)}
                        aria-label="关闭提示"
                        className="shrink-0 text-amber-600 transition hover:text-amber-900"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">客户等级 *</label>
              <Select
                className="w-full"
                aria-label="客户等级"
                value={tier}
                onChange={(v) => setTier(v)}
                options={[
                  { value: '明星客户', label: tierLabels?.明星客户 || '明星客户' },
                  { value: '金牛客户', label: tierLabels?.金牛客户 || '金牛客户' },
                  { value: '潜力客户', label: tierLabels?.潜力客户 || '潜力客户' },
                  { value: '常规客户', label: tierLabels?.常规客户 || '常规客户' },
                ]}
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-600">客户简称</label>
                {isFieldHit('shortName') && (
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F]">
                    已识别
                  </span>
                )}
              </div>
              <div className={hitFieldWrapCls('shortName')}>
                <Input
                  aria-label="客户简称"
                  value={shortName}
                  onChange={(e) => setShortName(e.target.value)}
                  placeholder="便于列表速览"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span>统一社会信用代码</span>
                  {isFieldHit('creditCode') && (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F]">
                      已识别
                    </span>
                  )}
                </span>
                {normalizedCredit.length > 0 && (
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-medium tabular-nums ${
                      creditFormatValid ? 'text-[#0F8A5F]' : 'text-[#D97706]'
                    }`}
                  >
                    {creditFormatValid ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" />
                        格式有效
                      </>
                    ) : (
                      <>需 18 位代码（已输 {normalizedCredit.length} 位）</>
                    )}
                  </span>
                )}
              </label>
              <div className={hitFieldWrapCls('creditCode')}>
                <Input
                  ref={creditInput} aria-label="统一社会信用代码"
                  value={creditCode}
                  onChange={(e) => {
                    clearLookup();
                    setCreditCode(normalizeCreditCode(e.target.value));
                    setInlineClaimOpen(false);
                  }}
                  maxLength={18}
                  placeholder="18位统一社会信用代码，自动查重"
                  status={collision?.matchedBy === 'creditCode' ? 'warning' : undefined}
                  className="font-mono"
                />
              </div>
            </div>

            {!collision && similar.length > 0 && (
              <div className="space-y-1 rounded-lg border border-amber-200/80 bg-amber-50/55 px-3 py-2 text-xs text-amber-800 sm:col-span-2 lg:col-span-3">
                {similar.slice(0, 3).map((hit) => (
                  <div key={hit.type + hit.id} className="truncate">
                    可能重复 · {hit.companyName}
                    {hit.ownerName && ` · ${hit.ownerName}`}
                  </div>
                ))}
              </div>
            )}
            {/* 唯一信用代码 / 名称防撞单提示与划转引导 */}
            {collision && (
              <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs sm:col-span-2 lg:col-span-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
                    <div className="space-y-1">
                      <div className="font-semibold text-slate-900">
                        {collision.matchedBy === 'creditCode'
                          ? '该统一社会信用代码已建档'
                          : '客户库已存在同名企业'}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-slate-600">
                        <span>企业：{collision.customer.name}</span>
                        <span className="font-mono text-slate-500">
                          {maskCreditCode(collision.creditCode, collisionIsMine)}
                        </span>
                        <span>
                          归属人：
                          <strong className="text-slate-900">{collision.customer.salesOwner}</strong>
                          {collisionOwnerEmp?.dept
                            ? `（${collisionOwnerEmp.dept.replace(/（.*?）/, '')}）`
                            : ''}
                        </span>
                        <span>
                          状态：
                          {collisionOwnerResigned
                            ? '原负责人已离职'
                            : (collision.customer.unfollowedDays ?? 0) >= 30
                            ? `沉默 ${collision.customer.unfollowedDays} 天`
                            : collisionOwner?.followStatus || '—'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {!collisionIsMine && (
                    <button
                      type="button"
                      aria-expanded={onRequestTransfer ? undefined : inlineClaimOpen}
                      onClick={() => {
                        if (onRequestTransfer) {
                          const target = collision.customer;
                          resetForm();
                          onClose();
                          onRequestTransfer(target);
                        } else {
                          setInlineClaimReason(
                            collisionOwnerResigned ? '原负责人长期未跟进' : '已有关键人关系'
                          );
                          setInlineClaimOpen((v) => !v);
                        }
                      }}
                      className="oa-btn-brand h-8 shrink-0 px-3 text-xs"
                    >
                      <Send className="h-3.5 w-3.5" />
                      申请划转
                    </button>
                  )}
                </div>

                {collisionIsMine && (
                  <div className="text-[11.5px] font-medium text-[#1D46B8]">
                    该客户已归属您名下，无需重复建档。
                  </div>
                )}

                {!collisionIsMine && inlineClaimOpen && (
                  <div className="space-y-2.5 border-t border-amber-200/80 pt-3">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          申请类型
                        </label>
                        <Select
                          size="small"
                          className="w-full"
                          aria-label="划转原因"
                          value={inlineClaimReason}
                          onChange={(v) => setInlineClaimReason(v)}
                          options={CLAIM_REASON_OPTIONS.map((r) => ({ value: r, label: r }))}
                        />
                      </div>
                      <div className="flex items-end text-[11px] text-slate-500">
                        审批人：
                        <strong className="ml-1 text-[#1D46B8]">
                          {collisionOwnerEmp?.manager && collisionOwnerEmp.manager !== '-'
                            ? collisionOwnerEmp.manager
                            : '有审批权限的主管'}
                        </strong>
                      </div>
                    </div>
                    <Input.TextArea
                      rows={2}
                      aria-label="划转说明"
                      value={inlineClaimDesc}
                      onChange={(e) => setInlineClaimDesc(e.target.value)}
                      placeholder="填写客户关系、商机线索或接手原因"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={claimSubmitting}
                        onClick={() => setInlineClaimOpen(false)}
                        className="oa-btn-ghost h-7 px-2.5 text-[11px]"
                      >
                        收起
                      </button>
                      <button
                        type="button"
                        disabled={claimSubmitting}
                        onClick={handleSubmitInlineClaim}
                        className="oa-btn-brand h-7 px-3 text-[11px]"
                      >
                        {claimSubmitting ? '提交中...' : '提交划转申请'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-600">上市情况</label>
                {isFieldHit('isListed') && (
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F]">
                    已识别
                  </span>
                )}
              </div>
              <div className={hitFieldWrapCls('isListed')}>
                <Select
                  className="w-full"
                  aria-label="上市情况"
                  value={isListed}
                  onChange={(v) => setIsListed(v)}
                  options={[
                    { value: '是', label: '上市企业' },
                    { value: '否', label: '非上市' },
                  ]}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">客户来源</label>
              <Select
                className="w-full"
                aria-label="客户来源"
                value={source}
                onChange={(v) => setSource(v)}
                options={sourceOptions.map((s) => ({ value: s, label: s }))}
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-600">企业规模</label>
                {isFieldHit('scale') && (
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F]">
                    已识别
                  </span>
                )}
              </div>
              <div className={hitFieldWrapCls('scale')}>
                <Select
                  className="w-full"
                  aria-label="企业规模"
                  value={scale}
                  onChange={(v) => setScale(v)}
                  options={SCALE_OPTIONS.map((s) => ({ value: s, label: s }))}
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-600">一级行业</label>
                {isFieldHit('industry1') && (
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F]">
                    已识别
                  </span>
                )}
              </div>
              <div className={hitFieldWrapCls('industry1')}>
                <Select
                  className="w-full"
                  aria-label="一级行业"
                  value={industry1}
                  onChange={(v) => setIndustry1(v)}
                  options={INDUSTRY_OPTIONS.map((i) => ({ value: i, label: i }))}
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-600">二级行业</label>
                {isFieldHit('industry2') && (
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F]">
                    已识别
                  </span>
                )}
              </div>
              <div className={hitFieldWrapCls('industry2')}>
                <Input aria-label="二级行业" value={industry2} onChange={(e) => setIndustry2(e.target.value)} />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">销售负责人 *</label>
              <Select
                className="w-full"
                showSearch
                optionFilterProp="label"
                disabled={isRemoteApiMode()}
                aria-label="销售负责人"
                value={isRemoteApiMode() ? meName : salesOwner}
                onChange={(v) => setSalesOwner(v)}
                options={buildOwnerOptions('销售', salesOwner)}
                optionRender={renderEmployeeOption}
              />
            </div>

            {!isRemoteApiMode() && (
              <div className="grid grid-cols-1 gap-4 sm:col-span-2 sm:grid-cols-3 lg:col-span-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-600">售前负责人</label>
                  <Select
                    className="w-full"
                    showSearch
                    optionFilterProp="label"
                    aria-label="售前负责人"
                    value={preSalesOwner}
                    onChange={(v) => setPreSalesOwner(v)}
                    options={buildOwnerOptions('售前', preSalesOwner)}
                    optionRender={renderEmployeeOption}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-600">售后负责人</label>
                  <Select
                    className="w-full"
                    showSearch
                    optionFilterProp="label"
                    aria-label="售后负责人"
                    value={afterSalesOwner}
                    onChange={(v) => setAfterSalesOwner(v)}
                    options={buildOwnerOptions('交付', afterSalesOwner)}
                    optionRender={renderEmployeeOption}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-600">经营负责人</label>
                  <Select
                    className="w-full"
                    showSearch
                    optionFilterProp="label"
                    aria-label="经营负责人"
                    value={operationOwner}
                    onChange={(v) => setOperationOwner(v)}
                    options={buildOwnerOptions('经营', operationOwner)}
                    optionRender={renderEmployeeOption}
                  />
                </div>
              </div>
            )}
            <div className="sm:col-span-2 lg:col-span-3">
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-600">办公地址</label>
                {isFieldHit('address') && (
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F]">
                    已识别
                  </span>
                )}
              </div>
              <div className={hitFieldWrapCls('address')}>
                <Input
                  aria-label="办公地址"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="省市区及详细办公地址"
                />
              </div>
            </div>
          </div>
        </DrawerSection>

        <DrawerSection
          title="关键联系人"
          icon={<Users className="h-3.5 w-3.5" />}
          tone="indigo"
          noPadding
          badge={
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-[#3730A3]">
              {contacts.length} 位
            </span>
          }
          extra={
            <button
              type="button"
              onClick={() =>
                setContacts((prev) => [
                  ...prev,
                  {
                    id: `nc-${Date.now()}`,
                    name: '',
                    gender: '男',
                    dept: '',
                    title: '',
                    tendency: '中立者',
                    stance: '支持者',
                    authority: '普通参与',
                    decisionRole: '选型决策',
                    phone: '',
                    email: '',
                  },
                ])
              }
              className="oa-btn-subtle h-7 px-2.5 text-[11px]"
            >
              <Plus className="h-3.5 w-3.5" />
              添加联系人
            </button>
          }
        >
          {/* 手机与平板竖屏（<1024px）：联系人表单卡流，告别抽屉内挤压窄表 */}
          <div className="divide-y divide-[#EDF2F7] lg:hidden">
            {contacts.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-400">
                暂无联系人
              </div>
            ) : (
              contacts.map((row, idx) => (
                <div key={row.id} className="space-y-2.5 p-3.5 text-xs sm:px-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                      <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#EEF3FF] font-mono text-[10.5px] font-bold tabular-nums text-[#1D46B8]">
                        {idx + 1}
                      </span>
                      <span>联系人</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setContacts((prev) => prev.filter((c) => c.id !== row.id))}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                      aria-label="删除联系人"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-500">
                        姓名
                      </label>
                      <Input
                        aria-label={`联系人 ${idx + 1} 姓名`}
                        value={row.name}
                        onChange={(e) =>
                          setContacts((prev) =>
                            prev.map((c) => (c.id === row.id ? { ...c, name: e.target.value } : c))
                          )
                        }
                        placeholder="姓名"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-500">
                        电话
                      </label>
                      <Input
                        aria-label={`联系人 ${idx + 1} 手机号`}
                        value={row.phone}
                        onChange={(e) =>
                          setContacts((prev) =>
                            prev.map((c) => (c.id === row.id ? { ...c, phone: e.target.value } : c))
                          )
                        }
                        inputMode="tel"
                        placeholder="手机号"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-500">
                        部门
                      </label>
                      <Input
                        aria-label={`联系人 ${idx + 1} 部门`}
                        value={row.dept}
                        onChange={(e) =>
                          setContacts((prev) =>
                            prev.map((c) => (c.id === row.id ? { ...c, dept: e.target.value } : c))
                          )
                        }
                        placeholder="如：信息中心"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-500">
                        职务
                      </label>
                      <Input
                        aria-label={`联系人 ${idx + 1} 职务`}
                        value={row.title}
                        onChange={(e) =>
                          setContacts((prev) =>
                            prev.map((c) => (c.id === row.id ? { ...c, title: e.target.value } : c))
                          )
                        }
                        placeholder="如：IT经理"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-500">
                        决策角色
                      </label>
                      <Select
                        className="w-full"
                        aria-label={`联系人 ${idx + 1} 决策角色`}
                        value={row.decisionRole}
                        onChange={(v) =>
                          setContacts((prev) =>
                            prev.map((c) =>
                              c.id === row.id
                                ? {
                                    ...c,
                                    authority: v,
                                    decisionRole: v as typeof row.decisionRole,
                                  }
                                : c
                            )
                          )
                        }
                        options={AUTHORITY_OPTIONS.map((a) => ({ value: a, label: a }))}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-500">
                        立场倾向
                      </label>
                      <Select
                        className="w-full"
                        aria-label={`联系人 ${idx + 1} 立场`}
                        value={row.stance}
                        onChange={(v) =>
                          setContacts((prev) =>
                            prev.map((c) =>
                              c.id === row.id
                                ? { ...c, tendency: v, stance: v as typeof row.stance }
                                : c
                            )
                          )
                        }
                        options={STANCE_OPTIONS.map((s) => ({ value: s, label: s }))}
                      />
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* 平板横屏与桌面端（>=1024px）：内联编辑表 */}
          <div className="hidden overflow-x-auto lg:block">
            <table className="oa-table min-w-[660px] text-xs">
              <thead>
                <tr>
                  <th className="w-8 py-2 pl-2.5 text-center">#</th>
                  <th className="px-2 py-2">姓名</th>
                  <th className="px-2 py-2">部门</th>
                  <th className="px-2 py-2">职务</th>
                  <th className="px-2 py-2">决策角色</th>
                  <th className="px-2 py-2">立场</th>
                  <th className="px-2 py-2">电话</th>
                  <th className="w-8 py-2" />
                </tr>
              </thead>
              <tbody>
                {contacts.map((row, idx) => (
                  <tr key={row.id} className="oa-row">
                    <td className="py-2 pl-2.5 text-center tabular-nums text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="px-2 py-2">
                      <Input
                        size="small"
                        aria-label={`联系人 ${idx + 1} 姓名`}
                        value={row.name}
                        onChange={(e) =>
                          setContacts((prev) =>
                            prev.map((c) => (c.id === row.id ? { ...c, name: e.target.value } : c))
                          )
                        }
                        placeholder="姓名"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <Input
                        size="small"
                        aria-label={`联系人 ${idx + 1} 部门`}
                        value={row.dept}
                        onChange={(e) =>
                          setContacts((prev) =>
                            prev.map((c) => (c.id === row.id ? { ...c, dept: e.target.value } : c))
                          )
                        }
                      />
                    </td>
                    <td className="px-2 py-2">
                      <Input
                        size="small"
                        aria-label={`联系人 ${idx + 1} 职务`}
                        value={row.title}
                        onChange={(e) =>
                          setContacts((prev) =>
                            prev.map((c) => (c.id === row.id ? { ...c, title: e.target.value } : c))
                          )
                        }
                      />
                    </td>
                    <td className="px-2 py-2">
                      <Select
                        size="small"
                        className="w-24"
                        aria-label={`联系人 ${idx + 1} 决策角色`}
                        value={row.decisionRole}
                        onChange={(v) =>
                          setContacts((prev) =>
                            prev.map((c) =>
                              c.id === row.id
                                ? {
                                    ...c,
                                    authority: v,
                                    decisionRole: v as typeof row.decisionRole,
                                  }
                                : c
                            )
                          )
                        }
                        options={AUTHORITY_OPTIONS.map((a) => ({ value: a, label: a }))}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <Select
                        size="small"
                        className="w-20"
                        aria-label={`联系人 ${idx + 1} 立场`}
                        value={row.stance}
                        onChange={(v) =>
                          setContacts((prev) =>
                            prev.map((c) =>
                              c.id === row.id
                                ? { ...c, tendency: v, stance: v as typeof row.stance }
                                : c
                            )
                          )
                        }
                        options={STANCE_OPTIONS.map((s) => ({ value: s, label: s }))}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <Input
                        size="small"
                        aria-label={`联系人 ${idx + 1} 手机号`}
                        value={row.phone}
                        onChange={(e) =>
                          setContacts((prev) =>
                            prev.map((c) => (c.id === row.id ? { ...c, phone: e.target.value } : c))
                          )
                        }
                        inputMode="tel"
                        placeholder="手机号"
                      />
                    </td>
                    <td className="py-2 pr-2 text-right">
                      <button
                        type="button"
                        onClick={() => setContacts((prev) => prev.filter((c) => c.id !== row.id))}
                        className="text-slate-400 hover:text-[#DC2626]"
                        aria-label="删除联系人行"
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

        {!isRemoteApiMode() && <DrawerSection title="架构与拓扑附件" icon={<UploadCloud className="h-3.5 w-3.5" />} tone="cyan">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".png,.jpg,.jpeg,.pdf,.vsdx,.pptx,.docx"
            onChange={handlePickFiles}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-dashed border-[#CBD5E1] bg-[#FAFBFD] px-4 py-4 text-xs text-slate-600 transition hover:border-[#2356D8] hover:bg-[#F5F8FF] hover:text-[#1D46B8]"
          >
            <UploadCloud className="h-4 w-4 text-[#2356D8]" />
            <span>选择现网拓扑或架构文件（PNG / PDF / Visio）</span>
          </button>

          {attachments.length > 0 && (
            <div className="mt-2.5 divide-y divide-[#EDF2F7] rounded-lg border border-[#E2E8F0] bg-white">
              {attachments.map((att) => (
                <div key={att.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                    <span className="truncate font-medium text-slate-800">{att.name}</span>
                    <span className="shrink-0 tabular-nums text-[11px] text-slate-400">
                      {att.size}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                    className="text-slate-400 hover:text-[#DC2626]"
                    aria-label={`移除附件 ${att.name}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </DrawerSection>}
      </div>
    </Drawer>
  );
};
