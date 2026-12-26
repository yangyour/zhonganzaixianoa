import React, { useMemo, useState } from 'react';
import { Briefcase, Package, Plus, Sparkles, Trash2, Upload, Users } from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { VendorLogo, isKnownVendor } from '@/components/common/VendorLogo';
import { useHRStore } from '@/store/HRStoreContext';
import { useOAStore } from '@/store/OAStoreContext';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import type { EquipmentLineItem, IronTriangleAdmissionType } from '@/types/oa';
import { recommendIronTriangleTeam } from '@/utils/hrAiEngine';

interface ProjectFormDrawerProps {
  open: boolean;
  onClose: () => void;
}

const BRAND_CHOICES = ['深信服', '华为', 'IP-guard', '长亭', '安恒', '天融信', '青藤云', '腾讯云', '科士达', '文亭'];

export const ProjectFormDrawer: React.FC<ProjectFormDrawerProps> = ({ open, onClose }) => {
  const {
    customers,
    projects,
    getVisibleHubRows,
    addProject,
    updateCustomer,
    isFeatureEnabled,
    pushToast,
    user,
  } = useOAStore();
  const { employees, attendanceList } = useHRStore();
  const deliveries = useMemo(() => getVisibleHubRows('projectDelivery'), [getVisibleHubRows]);
  const firstCustomer = customers[0];

  const [customerName, setCustomerName] = useState(firstCustomer?.name || '');
  const [projectName, setProjectName] = useState('');
  const [operationMode, setOperationMode] = useState<'standard' | 'ironTriangle'>('standard');
  const [admissionType, setAdmissionType] = useState<IronTriangleAdmissionType>('KA客户主导');
  const [isKeyProject, setIsKeyProject] = useState(false);
  const [promoteKaPool, setPromoteKaPool] = useState(true);

  const [projectType, setProjectType] = useState<'自产' | '过单'>('自产');
  const [followMode, setFollowMode] = useState<'主导项目' | '选型报价' | '配合跟进'>('主导项目');
  const [winStatus, setWinStatus] = useState<'必签' | '可控' | '参与'>('可控');
  const [brand, setBrand] = useState<string>('深信服');
  const [expectedSignDate, setExpectedSignDate] = useState('2027-01-30');
  const [driver, setDriver] = useState('等保合规与核心扩容');
  const [salesOwner, setSalesOwner] = useState(firstCustomer?.salesOwner || user?.name || '向望俊');
  const [preSalesOwner, setPreSalesOwner] = useState(firstCustomer?.preSalesOwner || '李嘉豪');
  const [afterSalesOwner, setAfterSalesOwner] = useState(firstCustomer?.afterSalesOwner || '何志伟');
  const [proposalFileName, setProposalFileName] = useState('');
  const [keepAfterSubmit, setKeepAfterSubmit] = useState(false);

  const [items, setItems] = useState<EquipmentLineItem[]>([
    {
      id: 'item-1',
      brand: '深信服',
      productName: '下一代应用防火墙 AF-2000',
      invoiceName: '网络安全设备',
      model: 'AF-2000-FH2130B',
      spec: '双电源/万兆光口*8/含3年维保',
      unit: '台',
      qty: 2,
      costPrice: 112000,
      unitPrice: 168000,
      taxRate: 13,
      isStrategic: true,
    },
  ]);

  const totalAmount = useMemo(
    () => items.reduce((sum, it) => sum + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0), 0),
    [items]
  );

  const ironRec = useMemo(
    () =>
      recommendIronTriangleTeam({
        brand,
        employees,
        attendanceList,
        projects,
        deliveries,
      }),
    [brand, employees, attendanceList, projects, deliveries]
  );

  // 录屏 12:53~13:05：切换客户自动联动带出该客户归属销售/售前/售后，并智能生成项目名
  const handleCustomerChange = (nextCusName: string) => {
    setCustomerName(nextCusName);
    const matched = customers.find((c) => c.name === nextCusName);
    if (matched) {
      setSalesOwner(matched.salesOwner);
      setPreSalesOwner(matched.preSalesOwner);
      setAfterSalesOwner(matched.afterSalesOwner);
      const short = matched.shortName || matched.name.slice(0, 6);
      if (!projectName.trim() || projectName.includes('-')) {
        setProjectName(`${short}-${brand}安全建设项目`);
      }
      if (matched.isIronTriangle || matched.tier === '明星客户' || matched.tier === '金牛客户') {
        setOperationMode('ironTriangle');
        setAdmissionType('KA客户主导');
        setIsKeyProject(true);
      } else if (totalAmount >= 500000) {
        setAdmissionType('金额阈值准入');
      }
    }
  };

  const handleModeChange = (mode: 'standard' | 'ironTriangle') => {
    setOperationMode(mode);
    if (mode === 'ironTriangle') {
      setIsKeyProject(true);
    }
  };

  const addItemRow = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}`,
        brand,
        productName: '',
        invoiceName: '安全与网络设备',
        model: '',
        spec: '',
        unit: '套',
        qty: 1,
        unitPrice: 0,
        taxRate: 13,
        isStrategic: true,
      },
    ]);
  };

  const submit = (continueCreate: boolean, isDraft = false) => {
    const matchedCus = customers.find((c) => c.name === customerName);
    const autoName =
      projectName.trim() ||
      `${matchedCus?.shortName || customerName.slice(0, 6)}-${brand}项目`;

    if (!customerName) {
      pushToast('请选择关联客户', 'warning');
      return;
    }
    if (operationMode === 'ironTriangle' && (!salesOwner || !preSalesOwner || !afterSalesOwner)) {
      pushToast('KA 铁三角运营模式必须绑定完整的销售、售前与售后负责人', 'warning');
      return;
    }

    if (isDraft) {
      pushToast(`项目草稿「${autoName}」已暂存`, 'info');
      onClose();
      return;
    }

    const realCoachCount = (matchedCus?.contacts || []).filter(
      (ct) => ct.stance === '教练' || ct.tendency === '教练'
    ).length;
    const realBrandCount = new Set(items.map((i) => i.brand).filter(Boolean)).size || 1;
    const ironCode =
      operationMode === 'ironTriangle'
        ? `ZD-2026-${String(Math.floor(Math.random() * 800 + 110))}`
        : undefined;

    addProject({
      name: autoName,
      customerName,
      customerShortName: matchedCus?.shortName || customerName.slice(0, 6),
      winStatus,
      projectStatus: '跟单中',
      riskType: '无风险',
      projectType,
      followMode,
      driver,
      expectedSignDate,
      expectedAmount: totalAmount,
      salesOwner,
      preSalesOwner,
      afterSalesOwner,
      stage: '需求挖掘',
      source: '主动拓展',
      loanStatus: '无借测',
      followCount: 1,
      lastFollowAt: '2026-12-24',
      brand,
      stagnantDays: 0,
      stageStayDays: 0,
      stageEnteredAt: '2026-12-24',
      strategyPlan:
        operationMode === 'ironTriangle'
          ? `已按「${admissionType}」纳入铁三角重点项目池（${ironCode}），销/售前/交付联席推进 1-1 需求识别与现网勘查。`
          : '完成需求初调研，安排首次技术交流。',
      isKeyProject: isKeyProject || operationMode === 'ironTriangle',
      operationMode,
      ironTriangleCode: ironCode,
      admissionType: operationMode === 'ironTriangle' ? admissionType : undefined,
      stageSwitchOpen: true,
      hasProposalFile: Boolean(proposalFileName),
      items,
      pocMeetings:
        operationMode === 'ironTriangle'
          ? { kickoff: false, midterm: false, report: false, signedReportUploaded: false }
          : undefined,
      deliveryPreReviews:
        operationMode === 'ironTriangle'
          ? { siteSurvey: false, costCoverage: false, slaPreAudit: false }
          : undefined,
      reviewGates:
        operationMode === 'ironTriangle'
          ? { ati: '未触发', atb: '未触发', handoverSigned: false }
          : undefined,
      evidenceFiles: {},
      ironTriangleValue:
        operationMode === 'ironTriangle'
          ? {
              coachCount: realCoachCount,
              productLinesCovered: realBrandCount,
              techWinRateBoost: '待 POC 签字验证',
              annualOutputWan:
                matchedCus?.revenueHistory?.y2026 ?? Number((totalAmount / 10000).toFixed(1)),
              milestoneSummary: `已按「${admissionType}」建立一项目一档（${ironCode}），同步绑定销/售前/交付铁三角责任人。`,
            }
          : undefined,
    });

    if (operationMode === 'ironTriangle' && promoteKaPool && matchedCus && !matchedCus.isIronTriangle) {
      updateCustomer(matchedCus.id, {
        isIronTriangle: true,
        operationStatus: '经营中',
        salesOwner,
        preSalesOwner,
        afterSalesOwner,
      });
    }

    if (!continueCreate) {
      setProjectName('');
      onClose();
    } else if (!keepAfterSubmit) {
      setProjectName('');
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="新建项目"
      badge={
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            operationMode === 'ironTriangle'
              ? 'bg-indigo-50 text-[#3730A3] ring-1 ring-indigo-200'
              : 'bg-[#EEF3FF] text-[#1D46B8]'
          }`}
        >
          {operationMode === 'ironTriangle' ? '重点项目' : '普通项目'}
        </span>
      }
      tone={operationMode === 'ironTriangle' ? 'indigo' : 'brand'}
      widthClass="max-w-4xl"
      footer={
        <>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-500">
            <input
              type="checkbox"
              checked={keepAfterSubmit}
              onChange={(e) => setKeepAfterSubmit(e.target.checked)}
              className="rounded border-[#CBD5E1]"
            />
            继续创建时，保留本次提交内容
          </label>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => submit(false, true)} className="oa-btn-ghost text-xs">
              暂存草稿
            </button>
            <button type="button" onClick={() => submit(true)} className="oa-btn-ghost text-xs">
              提交并继续创建
            </button>
            <button type="button" onClick={() => submit(false)} className="oa-btn-brand text-xs">
              提交立项
            </button>
          </div>
        </>
      }
    >
      <div className="space-y-5 text-xs">
        {/* 普通项目 vs KA 客户铁三角运营双轨分流卡片 + 金额阈值智能准入提示 */}
        {isFeatureEnabled('sales.ironTriangle') && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleModeChange('standard')}
                className={`rounded-xl border p-3.5 text-left transition ${
                  operationMode === 'standard'
                    ? 'border-[#2356D8] bg-[#EEF3FF]/60 ring-1 ring-[#2356D8]'
                    : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD]'
                }`}
              >
                <div className="font-bold text-slate-900">普通项目</div>
                <div className="mt-1 text-[11px] text-slate-500">常规商机跟进</div>
              </button>

              <button
                type="button"
                onClick={() => handleModeChange('ironTriangle')}
                className={`rounded-xl border p-3.5 text-left transition ${
                  operationMode === 'ironTriangle'
                    ? 'border-[#4338CA] bg-indigo-50/75 ring-1 ring-[#4338CA]'
                    : 'border-[#E2E8F0] bg-white hover:border-indigo-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-bold text-[#3730A3]">
                    <Sparkles className="h-3.5 w-3.5" />
                    重点项目（铁三角）
                  </span>
                  <span className="rounded bg-[#4338CA] px-1.5 py-0.5 text-[10px] font-bold text-white">
                    三方协同
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-600">
                  销售、售前、交付全程协同与验收把关
                </div>
              </button>
            </div>
            {operationMode === 'standard' && totalAmount >= 500000 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/55 px-3.5 py-2 text-[11.5px] text-[#3730A3]">
                <span>
                  预签 <strong>¥{(totalAmount / 10000).toFixed(1)} 万</strong>（满 50 万），建议切换重点项目
                </span>
                <button
                  type="button"
                  onClick={() => {
                    handleModeChange('ironTriangle');
                    setAdmissionType('金额阈值准入');
                  }}
                  className="rounded-lg bg-[#4338CA] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#3730A3]"
                >
                  切换重点项目
                </button>
              </div>
            )}
          </div>
        )}

        {/* 主表基础信息 */}
        <DrawerSection title="基本信息" icon={<Briefcase className="h-3.5 w-3.5" />} tone="brand">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">客户名称 *</label>
              <select
                value={customerName}
                onChange={(e) => handleCustomerChange(e.target.value)}
                className="oa-input"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-600">项目名称 *</label>
              <input
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="留空自动生成"
                className="oa-input"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-600">项目类型</label>
              <select value={projectType} onChange={(e) => setProjectType(e.target.value as '自产' | '过单')} className="oa-input">
                <option value="自产">自产</option>
                <option value="过单">过单</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-600">跟进方式</label>
              <select value={followMode} onChange={(e) => setFollowMode(e.target.value as typeof followMode)} className="oa-input">
                <option value="主导项目">主导项目（逐级七步法）</option>
                <option value="选型报价">选型报价</option>
                <option value="配合跟进">配合跟进</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-600">把握度池</label>
              <select value={winStatus} onChange={(e) => setWinStatus(e.target.value as typeof winStatus)} className="oa-input">
                <option value="必签">必签项目</option>
                <option value="可控">可控项目</option>
                <option value="参与">参与项目</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-600">主品牌 / 产品线</label>
              <select value={brand} onChange={(e) => setBrand(e.target.value)} className="oa-input">
                {BRAND_CHOICES.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-600">预签日期 *</label>
              <input type="date" value={expectedSignDate} onChange={(e) => setExpectedSignDate(e.target.value)} className="oa-input" />
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-600">预签金额（设备清单自动汇总）</label>
              <div className="flex h-[38px] items-center rounded-[8px] border border-[#C7D8FE] bg-[#EEF3FF]/70 px-3 text-sm font-bold tabular-nums text-[#1D46B8]">
                ¥{totalAmount.toLocaleString('zh-CN')}
              </div>
            </div>
          </div>
        </DrawerSection>

        {/* 铁三角三角色绑定区块 */}
        <DrawerSection
          title={`项目协同责任人${operationMode === 'ironTriangle' ? '（KA 铁三角固定模板必填）' : ''}`}
          icon={<Users className="h-3.5 w-3.5" />}
          tone={operationMode === 'ironTriangle' ? 'indigo' : 'brand'}
          className={operationMode === 'ironTriangle' ? 'border-indigo-200' : ''}
          extra={
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={isKeyProject || operationMode === 'ironTriangle'}
                  onChange={(e) => setIsKeyProject(e.target.checked)}
                  className="rounded border-[#CBD5E1] text-[#2356D8]"
                />
                <span>标记重点项目</span>
              </label>
              {operationMode === 'ironTriangle' && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-[#3730A3]">
                  <input
                    type="checkbox"
                    checked={promoteKaPool}
                    onChange={(e) => setPromoteKaPool(e.target.checked)}
                    className="rounded border-indigo-300 text-[#4338CA]"
                  />
                  <span>转入 KA 铁三角池</span>
                </label>
              )}
            </div>
          }
        >
          {isFeatureEnabled('hr.core') && (ironRec.preSales || ironRec.delivery) && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE3EE] bg-[#FAFBFD] px-3 py-2.5 text-xs">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-800">
                  <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
                  <span>按主品牌资质与在途负荷推荐配阵</span>
                  {isKnownVendor(brand) && <VendorLogo brand={brand} size="xs" variant="pill" />}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                  {ironRec.preSales && (
                    <span>
                      售前：<strong className="text-slate-800">{ironRec.preSales.name}</strong>（
                      {ironRec.preSales.reason}）
                    </span>
                  )}
                  {ironRec.delivery && (
                    <span>
                      交付：<strong className="text-slate-800">{ironRec.delivery.name}</strong>（
                      {ironRec.delivery.reason}）
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (ironRec.preSales) setPreSalesOwner(ironRec.preSales.name);
                  if (ironRec.delivery) setAfterSalesOwner(ironRec.delivery.name);
                  pushToast(`已按 ${brand} 认证资质与负荷配齐售前/交付责任人`, 'success');
                }}
                className="rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#DCE7FE]"
              >
                一键配齐推荐组合
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">销售负责人 *</label>
              <input
                list="oa-sales-owners"
                value={salesOwner}
                onChange={(e) => setSalesOwner(e.target.value)}
                className="oa-input h-8 text-xs"
              />
              <datalist id="oa-sales-owners">
                {ORG_EMPLOYEES.filter((e) => e.dept.includes('销售') || e.role.includes('管理员')).map((e) => (
                  <option key={e.id} value={e.name} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                售前负责人 {operationMode === 'ironTriangle' ? '*' : ''}
              </label>
              <input
                list="oa-presales-owners"
                value={preSalesOwner}
                onChange={(e) => setPreSalesOwner(e.target.value)}
                className="oa-input h-8 text-xs"
              />
              <datalist id="oa-presales-owners">
                {ORG_EMPLOYEES.filter((e) => e.dept.includes('售前')).map((e) => (
                  <option key={e.id} value={e.name} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                交付 / 大客户服务经理 {operationMode === 'ironTriangle' ? '*' : ''}
              </label>
              <input
                list="oa-delivery-owners"
                value={afterSalesOwner}
                onChange={(e) => setAfterSalesOwner(e.target.value)}
                className="oa-input h-8 text-xs"
              />
              <datalist id="oa-delivery-owners">
                {Array.from(
                  new Set([
                    ...ORG_EMPLOYEES.filter((e) => e.dept.includes('交付')).map((e) => e.name),
                    '孙立峰',
                    '陈小龙',
                  ])
                ).map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>
          </div>
          {operationMode === 'ironTriangle' && (
            <>
              <div className="mt-3 rounded-xl border border-indigo-200/80 bg-indigo-50/45 p-3">
                <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-[#3730A3]">
                  <span>KA 铁三角固定职责协同预览（一项目一档自动生效）</span>
                  <span className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold ring-1 ring-indigo-200">
                    准入：{admissionType}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-3">
                  <div className="rounded-lg bg-white p-2 ring-1 ring-indigo-100">
                    <div className="font-semibold text-slate-800">AR 客户经理（{salesOwner || '待定'}）</div>
                    <div className="mt-0.5 text-slate-500">统筹客户关系、预算与商务谈判，把控价格与回款</div>
                  </div>
                  <div className="rounded-lg bg-white p-2 ring-1 ring-indigo-100">
                    <div className="font-semibold text-slate-800">SR 方案专家（{preSalesOwner || '待定'}）</div>
                    <div className="mt-0.5 text-slate-500">主导技术交流、POC 签字验证与 ATI/ATB 评审</div>
                  </div>
                  <div className="rounded-lg bg-white p-2 ring-1 ring-indigo-100">
                    <div className="font-semibold text-slate-800">FR 交付经理（{afterSalesOwner || '待定'}）</div>
                    <div className="mt-0.5 text-slate-500">前置勘查、三方交接签认与 PMP KCP1-4 闭环</div>
                  </div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-indigo-200/70 pt-2.5 text-[11px]">
                <span className="font-semibold text-[#3730A3]">准入方式：</span>
                {(['金额阈值准入', '战略标杆特批', 'KA客户主导'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setAdmissionType(t)}
                  className={`rounded-full px-2.5 py-0.5 font-medium transition ${
                    admissionType === t
                      ? 'bg-[#4338CA] text-white'
                      : 'bg-white text-slate-600 ring-1 ring-indigo-200 hover:bg-indigo-50'
                  }`}
                >
                  {t}
                </button>
              ))}
              </div>
            </>
          )}
        </DrawerSection>

        {/* 产品设备算价清单子表 */}
        <DrawerSection
          title="产品设备配置与算价清单"
          icon={<Package className="h-3.5 w-3.5" />}
          tone="emerald"
          noPadding
          extra={
            <button type="button" onClick={addItemRow} className="oa-btn-subtle h-7 px-2.5 text-[11px]">
              <Plus className="h-3 w-3" />
              新增设备行
            </button>
          }
        >
          <div className="overflow-x-auto">
            <table className="oa-table min-w-[640px] text-xs">
              <thead>
                <tr>
                  <th className="px-2 py-1.5">品牌</th>
                  <th className="px-2 py-1.5">产品名称</th>
                  <th className="px-2 py-1.5">规格型号</th>
                  <th className="w-20 px-2 py-1.5 text-right">数量</th>
                  <th className="w-28 px-2 py-1.5 text-right">含税单价(元)</th>
                  <th className="w-28 px-2 py-1.5 text-right">小计(元)</th>
                  <th className="w-10 px-2 py-1.5" />
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id} className="oa-row">
                    <td className="px-2 py-1.5">
                      <input
                        value={it.brand}
                        onChange={(e) =>
                          setItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, brand: e.target.value } : x)))
                        }
                        className="oa-input h-7 px-2 py-0 text-xs"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        value={it.productName}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((x) => (x.id === it.id ? { ...x, productName: e.target.value } : x))
                          )
                        }
                        placeholder="输入产品名称"
                        className="oa-input h-7 px-2 py-0 text-xs"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        value={it.model}
                        onChange={(e) =>
                          setItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, model: e.target.value } : x)))
                        }
                        placeholder="型号"
                        className="oa-input h-7 px-2 py-0 text-xs"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={1}
                        value={it.qty}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((x) => (x.id === it.id ? { ...x, qty: Number(e.target.value) || 1 } : x))
                          )
                        }
                        className="oa-input h-7 px-2 py-0 text-right text-xs tabular-nums"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        value={it.unitPrice}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((x) => (x.id === it.id ? { ...x, unitPrice: Number(e.target.value) || 0 } : x))
                          )
                        }
                        className="oa-input h-7 px-2 py-0 text-right text-xs tabular-nums"
                      />
                    </td>
                    <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-slate-900">
                      {(it.qty * it.unitPrice).toLocaleString('zh-CN')}
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((x) => x.id !== it.id))}
                        className="text-slate-400 hover:text-[#DC2626]"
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

        {/* 方案附件区 */}
        <DrawerSection title="驱动力与方案" icon={<Upload className="h-3.5 w-3.5" />} tone="cyan">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">项目驱动力</label>
              <input value={driver} onChange={(e) => setDriver(e.target.value)} className="oa-input" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">方案附件</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setProposalFileName(`${brand}_方案建议书_V1.pptx`)}
                  className="oa-btn-ghost h-[38px] flex-1 justify-center text-xs"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {proposalFileName || '上传方案 PPT / PDF'}
                </button>
              </div>
            </div>
          </div>
        </DrawerSection>
      </div>
    </Drawer>
  );
};
