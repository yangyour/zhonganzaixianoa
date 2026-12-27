import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowRightLeft, FileSearch } from 'lucide-react';
import { EDITION_PACKAGES, FEATURE_META_LIST, type FeatureKey } from '@/config/editions';
import { FeatureLockedPage, ForbiddenPage } from '@/components/common/ErrorBoundary';
import { EmptyState, PageShell } from '@/components/ui/StripeKit';
import { MODULE_SCHEMAS, type ModuleSchema } from '@/mock/schemas';
import { useOAStore } from '@/store/OAStoreContext';
import { API_MODE } from '@/services/http';
import { remoteJsonRequest, synergyApi } from '@/services/api/synergy.api';
import { dailyReportApi } from '@/services/api/dailyReport.api';
import { generateIdempotencyKey, notifyWorkflowMutated } from '@/services/api/workflow.api';
import {
  ASSET_CHANNEL_ENDPOINTS,
  canonicalBrandName,
  type ProductMasterRecord,
  type SupplierMasterRecord,
} from '@/services/api/assetChannel.api';
import { COMMERCE_API_ENDPOINTS, commerceApi } from '@/services/api/commerce.api';
import { getTodayStr } from '@/utils/date';
import type { GenericRow } from '@/types/oa';
import { SmartDataPage } from '@/components/data/SmartDataPage';
import { CustomerFormDrawer } from '@/components/forms/CustomerFormDrawer';
import { ProjectFormDrawer } from '@/components/forms/ProjectFormDrawer';
import { InfoReleasePage } from '@/pages/synergy/InfoReleasePage';
import { TargetRatioPage } from '@/pages/analytics/TargetRatioPage';
import { KpiManagePage } from '@/pages/analytics/KpiManagePage';
import { SalesTargetBoardPage } from '@/pages/analytics/SalesTargetBoardPage';
import { KaClientTargetPage } from '@/pages/analytics/KaClientTargetPage';
import { SalesContractBoardPage } from '@/pages/commerce/SalesContractBoardPage';
import { PurchaseContractBoardPage } from '@/pages/commerce/PurchaseContractBoardPage';
import { FinanceWorkspacePage, type FinanceWorkspaceTab } from '@/pages/commerce/FinanceWorkspacePage';
import { CustomerAssetLedgerPage } from '@/pages/crm/CustomerAssetLedgerPage';
import { ExternalConfigPage } from '@/pages/admin/ExternalConfigPage';

const CUSTOMER_SCHEMA: ModuleSchema = {
  code: 'lx_client_info',
  title: '客户档案',
  subtitle: '',
  apiEndpoint: '/api/v1/customers',
  statusTabs: ['全部', '明星客户', '金牛客户', '潜力客户', '常规客户'],
  statusKey: 'tier',
  columns: [
    { key: 'name', label: '客户名称' },
    { key: 'tier', label: '客户等级', type: 'badge' },
    { key: 'industry1', label: '一级行业' },
    { key: 'industry2', label: '二级行业' },
    { key: 'salesOwner', label: '销售负责人' },
    { key: 'projectOwner', label: '项目负责人' },
    { key: 'preSalesOwner', label: '售前负责人' },
    { key: 'afterSalesOwner', label: '售后负责人' },
    { key: 'operationOwner', label: '经营负责人' },
    { key: 'operationStatus', label: '经营状态', type: 'badge' },
    { key: 'coopCount', label: '合作次数' },
    { key: 'visitCount', label: '拜访次数' },
    { key: 'deliveryCount', label: '交付次数' },
    { key: 'isListed', label: '上市' },
    { key: 'projectCount', label: '项目数' },
    { key: 'lastVisitAt', label: '最近拜访', type: 'date' },
  ],
  filters: [
    { key: 'name', label: '客户名称', type: 'text' },
    { key: 'salesOwner', label: '销售负责人', type: 'text' },
    { key: 'operationStatus', label: '经营状态', type: 'select', options: ['待经营', '经营中', '运行中'] },
    { key: 'industry1', label: '一级行业', type: 'select', options: ['先进制造', '医疗健康', '新能源与汽车', '金融证券', '能源电力', '现代物流'] },
  ],
  formFields: [],
  rows: [],
};

const PROJECT_SCHEMA: ModuleSchema = {
  code: 'lx_project_list',
  title: '项目列表',
  subtitle: '',
  apiEndpoint: '/api/v1/sales/projects',
  statusTabs: ['全部', '必签', '可控', '参与'],
  statusKey: 'winStatus',
  columns: [
    { key: 'code', label: '项目编号' },
    { key: 'name', label: '项目名称' },
    { key: 'customerName', label: '客户名称' },
    { key: 'winStatus', label: '赢单状态', type: 'badge' },
    { key: 'projectStatus', label: '项目状态', type: 'badge' },
    { key: 'brand', label: '品牌', type: 'badge' },
    { key: 'riskType', label: '风险类型', type: 'badge' },
    { key: 'projectType', label: '项目类型', type: 'badge' },
    { key: 'followMode', label: '跟进方式' },
    { key: 'expectedSignDate', label: '预签日期', type: 'date' },
    { key: 'expectedAmount', label: '预签金额', type: 'currency' },
    { key: 'salesOwner', label: '销售负责人' },
    { key: 'preSalesOwner', label: '售前负责人' },
    { key: 'stage', label: '项目阶段', type: 'badge' },
    { key: 'loanStatus', label: '借测状态', type: 'badge' },
    { key: 'lastFollowAt', label: '最近跟进', type: 'date' },
  ],
  filters: [
    { key: 'customerName', label: '客户名称', type: 'text' },
    { key: 'salesOwner', label: '销售负责人', type: 'text' },
    { key: 'brand', label: '品牌', type: 'select', options: ['华为', '深信服', 'IPG', '文亭'] },
    { key: 'riskType', label: '风险类型', type: 'select', options: ['无风险', '客情风险', '商务风险', '技术风险'] },
  ],
  formFields: [],
  rows: [],
};

const GENERIC_FEATURE_MAP: Record<string, FeatureKey> = {
  lx_client_property: 'basics.asset',
  lx_sales_target: 'target.management',
  lx_client_target: 'target.management',
  lx_target_ratio: 'target.management',
  lx_performance_protocol: 'kpi.builder',
  lx_performance_model: 'kpi.builder',
  lx_expense_account: 'synergy.expense',
  lx_business_cultivate: 'synergy.expense',
  lx_receipt_list: 'commerce.finance',
  lx_receipt_check_list: 'commerce.finance',
  lx_pay_orders: 'commerce.finance',
  lx_invoice_list: 'commerce.finance',
  lx_supplier_info: 'commerce.purchase',
};

type RemoteLedgerCode =
  | 'lx_expense_account'
  | 'lx_business_cultivate'
  | 'lx_work_plan'
  | 'lx_supplier_info'
  | 'lx_product_info'
  | 'lx_receipt_list';

const REMOTE_LEDGER_CODES = new Set<RemoteLedgerCode>([
  'lx_expense_account',
  'lx_business_cultivate',
  'lx_work_plan',
  'lx_supplier_info',
  'lx_product_info',
  'lx_receipt_list',
]);

function isRemoteLedgerCode(code: string): code is RemoteLedgerCode {
  return REMOTE_LEDGER_CODES.has(code as RemoteLedgerCode);
}

const DEFAULT_PRODUCT_BRANDS = [
  '华为',
  '深信服',
  'IP-guard',
  '文亭',
  '天融信',
  '阿里云',
  '腾讯云',
  '长亭',
  '华三',
  '安恒',
];

function inferProductCategory(name: string, spec: string, brand: string): string {
  const text = `${name} ${spec} ${brand}`;
  if (/防火墙|WAF|雷池|网关|入侵|IDS|IPS|边界/i.test(text)) return '边界安全';
  if (/终端|加密|防泄密|DLP|IP-guard|IPG/i.test(text)) return '终端安全';
  if (/交换机|路由|Wi-?Fi|AP|无线|光模块|数通/i.test(text)) return '数通网络';
  if (/云|超融合|HCI|服务器|存储/i.test(text)) return '云与算力';
  return '网络安全';
}

function toTwoDecimalNumber(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Number(n.toFixed(2));
}

function mapRemoteSupplierRow(item: SupplierMasterRecord): GenericRow {
  return {
    id: String(item.id),
    code: String(item.code || ''),
    name: String(item.name || ''),
    tier: String(item.tier || '核心总代'),
    bank: String(item.bank || ''),
    account: String(item.account || ''),
    paymentTerm: String(item.paymentTerm || ''),
    contactName: String(item.contactName || ''),
    brandLines: Array.isArray(item.brandLines) ? item.brandLines : [],
    status: item.status || '启用',
    createdAt: String(item.createdAt || '').slice(0, 10) || getTodayStr(),
  };
}

type RawRemoteProduct = ProductMasterRecord & {
  vendorBrand?: string;
  category?: string;
  warrantyMonths?: number;
};

function mapRemoteProductRow(item: RawRemoteProduct): GenericRow {
  const brandRaw = String(item.vendorBrand || item.brand || '').trim();
  const brand = canonicalBrandName(brandRaw) || brandRaw;
  const category = String(item.category || '').trim();
  const specRaw = String(item.spec || '').trim();
  return {
    id: String(item.id),
    brand,
    code: String(item.code || ''),
    name: String(item.name || item.model || ''),
    model: String(item.model || ''),
    spec: specRaw || category,
    unit: String(item.unit || '台'),
    listPrice: Number(item.listPrice) || 0,
    createdAt: String(item.createdAt || '').slice(0, 10) || getTodayStr(),
    _category: category,
    _isStrategic: Boolean(item.isStrategic),
    _warrantyMonths: Number(item.warrantyMonths ?? 12),
    _status: String(item.status || '在售'),
  };
}

interface RemoteGenericLedgerPageProps {
  code: RemoteLedgerCode;
  schema: ModuleSchema;
}

const RemoteGenericLedgerPage: React.FC<RemoteGenericLedgerPageProps> = ({ code, schema }) => {
  const { user, pushToast } = useOAStore();
  const [rows, setRows] = useState<GenericRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const pendingExpense = useRef<{ payload: string; key: string } | null>(null);

  const fetchRows = useCallback(
    async (signal?: AbortSignal, options?: { silentError?: boolean }): Promise<boolean> => {
      setLoading(true);
      try {
        let nextRows: GenericRow[] = [];
        switch (code) {
          case 'lx_expense_account': {
            const res = await synergyApi.listExpenses({}, [], signal);
            nextRows = res.data.map((item) => ({
              id: item.id,
              docNo: item.docNo || item.id,
              date: String(item.date || '').slice(0, 10),
              applicant: item.applicant || '',
              customer: item.customer || '',
              category: item.category || '',
              amount: Number(item.amount) || 0,
              status: item.status || '审批中',
              remark: item.remark || '',
            }));
            break;
          }
          case 'lx_business_cultivate': {
            const res = await synergyApi.listTrainings({}, [], signal);
            nextRows = res.data.map((item) => ({
              id: item.id,
              date: String(item.date || '').slice(0, 10),
              type: item.type || '',
              topic: item.topic || '',
              lecturer: item.lecturer || '',
              assistant: item.assistant || '',
              attendees: item.attendees || '待统计',
            }));
            break;
          }
          case 'lx_work_plan': {
            const res = await dailyReportApi.listWorkPlans({}, [], signal);
            nextRows = res.data.map((item) => ({
              id: item.id,
              docNo: item.docNo || item.id,
              title: item.title || '',
              owner: item.owner || '',
              dept: item.dept || '',
              progress: Number(item.progress) || 0,
              status: item.status || (Number(item.progress) >= 100 ? '已完成' : '跟进中'),
              createdAt: String(item.createdAt || '').slice(0, 10) || getTodayStr(),
            }));
            break;
          }
          case 'lx_supplier_info': {
            const res = await remoteJsonRequest<
              SupplierMasterRecord[] | { items?: SupplierMasterRecord[] } | null
            >(ASSET_CHANNEL_ENDPOINTS.suppliers, { method: 'GET', signal });
            const list = Array.isArray(res.data)
              ? res.data
              : Array.isArray(res.data?.items)
              ? res.data.items
              : [];
            nextRows = list.map(mapRemoteSupplierRow);
            break;
          }
          case 'lx_product_info': {
            const res = await remoteJsonRequest<
              RawRemoteProduct[] | { items?: RawRemoteProduct[] } | null
            >(ASSET_CHANNEL_ENDPOINTS.products, { method: 'GET', signal });
            const list = Array.isArray(res.data)
              ? res.data
              : Array.isArray(res.data?.items)
              ? res.data.items
              : [];
            nextRows = list.map(mapRemoteProductRow);
            break;
          }
          case 'lx_receipt_list': {
            const res = await commerceApi.listCashFlows({}, [], signal);
            if (res.source === 'fallback') {
              throw new Error(res.fallbackReason || '加载收付款流水失败');
            }
            nextRows = res.data.map((item) => ({
              id: item.id,
              accountName: item.accountName || '',
              counterparty: item.counterparty || '',
              contractNo: item.contractNo || '',
              tradeDate: String(item.tradeDate || '').slice(0, 10),
              credit: Number(item.credit) || 0,
              debit: Number(item.debit) || 0,
              verifier: item.verifier || '',
              summary: item.summary || '',
            }));
            break;
          }
        }
        if (signal?.aborted) return false;
        setRows(nextRows);
        setLoadError(null);
        return true;
      } catch (err) {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return false;
        }
        const message = err instanceof Error ? err.message : '加载台账数据失败';
        setLoadError(message);
        if (!options?.silentError) {
          pushToast(`加载${schema.title}失败：${message}`, 'error');
        }
        return false;
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [code, pushToast, schema.title]
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchRows(controller.signal);
    return () => controller.abort();
  }, [fetchRows, user?.id]);

  const effectiveSchema = useMemo<ModuleSchema>(() => {
    switch (code) {
      case 'lx_work_plan':
        return {
          ...schema,
          formFields: [
            { key: 'title', label: '计划标题', type: 'text', required: true },
            { key: 'dept', label: '部门', type: 'text', required: true },
            { key: 'progress', label: '完成进度(%)', type: 'number', placeholder: '0 - 100，默认 0' },
            { key: 'date', label: '计划日期', type: 'date' },
            { key: 'content', label: '计划说明', type: 'textarea', placeholder: '选填' },
          ],
        };
      case 'lx_business_cultivate':
        return {
          ...schema,
          formFields: [
            { key: 'date', label: '培训日期', type: 'date', required: true },
            {
              key: 'type',
              label: '培训类型',
              type: 'select',
              required: true,
              options: [
                '原厂技术赋能',
                '销售实战复盘',
                '商务制度宣贯',
                '交付规范培训',
                '产品技术',
                '销售方法论',
                '行业方案',
                '商务风控',
              ],
            },
            { key: 'topic', label: '培训主题', type: 'text', required: true },
            { key: 'lecturer', label: '培训讲师', type: 'text', required: true },
            { key: 'assistant', label: '培训协助人', type: 'text', placeholder: '选填' },
            { key: 'attendees', label: '参训人数', type: 'text', placeholder: '如 28人（选填）' },
          ],
        };
      case 'lx_supplier_info':
        return {
          ...schema,
          formFields: [
            { key: 'code', label: '供应商编码', type: 'text', placeholder: '留空自动生成，如 GYS-801' },
            { key: 'name', label: '供应商名称', type: 'text', required: true },
            {
              key: 'tier',
              label: '合作类型',
              type: 'select',
              options: ['核心总代', '战略原厂', '区域分销', '云服务商', '服务供应商'],
            },
            { key: 'bank', label: '开户行', type: 'text', required: true },
            { key: 'account', label: '对公银行账号', type: 'text', required: true },
          ],
        };
      case 'lx_product_info': {
        const dynamicBrands = Array.from(
          new Set([
            ...DEFAULT_PRODUCT_BRANDS,
            ...rows.map((r) => String(r.brand || '').trim()).filter(Boolean),
          ])
        );
        return {
          ...schema,
          filters: [
            { key: 'brand', label: '品牌', type: 'select', options: dynamicBrands },
            { key: 'name', label: '产品名称', type: 'text' },
          ],
          formFields: [
            { key: 'brand', label: '品牌-系列', type: 'select', required: true, options: dynamicBrands },
            { key: 'code', label: '产品编码', type: 'text', required: true },
            { key: 'name', label: '产品名称', type: 'text', required: true },
            { key: 'model', label: '型号', type: 'text', required: true },
            { key: 'category', label: '产品类别', type: 'text', placeholder: '如 数通、边界安全、终端安全' },
            { key: 'spec', label: '规格参数', type: 'text', required: true },
            { key: 'unit', label: '单位', type: 'text', placeholder: '默认：台' },
            { key: 'listPrice', label: '标准参考价', type: 'number', required: true },
          ],
        };
      }
      case 'lx_receipt_list':
        return {
          ...schema,
          formFields: [
            { key: 'accountName', label: '本方户名', type: 'text', placeholder: '默认：招商银行基本户' },
            { key: 'counterparty', label: '对方户名', type: 'text', required: true },
            { key: 'contractNo', label: '关联销售合同号', type: 'text', required: true, placeholder: '如 ZA-XS-2026-106' },
            { key: 'tradeDate', label: '交易日期', type: 'date' },
            { key: 'credit', label: '贷方金额(收款)', type: 'number', placeholder: '收款填此项（与付款二选一）' },
            { key: 'debit', label: '借方金额(付款)', type: 'number', placeholder: '付款填此项（与收款二选一）' },
            { key: 'summary', label: '摘要/用途', type: 'text', required: true },
          ],
        };
      default:
        return schema;
    }
  }, [code, rows, schema]);

  const reloadAfterMutation = useCallback(
    async (successText: string) => {
      const reloaded = await fetchRows(undefined, { silentError: true });
      if (reloaded) {
        pushToast(successText, 'success');
      } else {
        pushToast(`${successText}，列表刷新失败请重试`, 'warning');
      }
    },
    [fetchRows, pushToast]
  );

  const handleAdd = useCallback(
    async (row: Record<string, unknown>) => {
      switch (code) {
        case 'lx_expense_account': {
          const amount = Number(row.amount);
          if (!Number.isFinite(amount) || amount <= 0) {
            throw new Error('报销金额须大于 0');
          }
          if (amount !== Number(amount.toFixed(2))) {
            throw new Error('报销金额最多保留两位小数');
          }
          const expense = {
            date: String(row.date || getTodayStr()).slice(0, 10),
            applicant: user?.name || '',
            customer: String(row.customer || '').trim(),
            category: String(row.category || '').trim(),
            amount,
            remark: String(row.remark || '').trim(),
          };
          // 提交后若响应丢失，原单重试沿用请求号，避免再次发起审批。
          const payload = JSON.stringify(expense);
          if (pendingExpense.current?.payload !== payload) {
            pendingExpense.current = { payload, key: generateIdempotencyKey('expense') };
          }
          await synergyApi.createExpense({ ...expense, idempotencyKey: pendingExpense.current.key });
          pendingExpense.current = null;
          notifyWorkflowMutated();
          await reloadAfterMutation('费用报销单已提交');
          return true;
        }
        case 'lx_business_cultivate': {
          await synergyApi.createTraining({
            date: String(row.date || getTodayStr()).slice(0, 10),
            type: String(row.type || '').trim(),
            topic: String(row.topic || '').trim(),
            lecturer: String(row.lecturer || user?.name || '').trim(),
            assistant: String(row.assistant || '').trim(),
            attendees: String(row.attendees || '').trim() || '待统计',
          });
          await reloadAfterMutation('培训记录已保存');
          return true;
        }
        case 'lx_work_plan': {
          const progressRaw = row.progress === undefined || row.progress === '' ? 0 : Number(row.progress);
          if (!Number.isFinite(progressRaw) || progressRaw < 0 || progressRaw > 100) {
            throw new Error('完成进度须在 0 到 100 之间');
          }
          await dailyReportApi.createWorkPlan({
            title: String(row.title || '').trim(),
            content: String(row.content || '').trim(),
            owner: user?.name || '',
            dept: String(row.dept || user?.department || '').trim(),
            progress: Math.round(progressRaw),
            date: String(row.date || '').trim().slice(0, 10) || getTodayStr(),
          });
          await reloadAfterMutation('工作计划已保存');
          return true;
        }
        case 'lx_supplier_info': {
          const name = String(row.name || '').trim();
          if (!name) throw new Error('请填写供应商名称');
          const rawCode = String(row.code || '').trim();
          const generatedCode =
            rawCode ||
            `GYS-${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;
          await remoteJsonRequest<SupplierMasterRecord>(ASSET_CHANNEL_ENDPOINTS.suppliers, {
            method: 'POST',
            body: JSON.stringify({
              code: generatedCode,
              name,
              tier: String(row.tier || '').trim() || '核心总代',
              brandLines: [],
              bank: String(row.bank || '').trim(),
              account: String(row.account || '').trim(),
              status: '启用',
            }),
          });
          await reloadAfterMutation('供应商档案已保存');
          return true;
        }
        case 'lx_product_info': {
          const brandInput = String(row.brand || '').trim();
          const vendorBrand = canonicalBrandName(brandInput) || brandInput;
          const model = String(row.model || '').trim();
          const name = String(row.name || model).trim();
          const spec = String(row.spec || '').trim();
          const listPrice = toTwoDecimalNumber(row.listPrice ?? 0);
          if (!vendorBrand || !model) {
            throw new Error('请填写品牌与型号');
          }
          if (listPrice === null || listPrice < 0) {
            throw new Error('标准参考价须为非负数字');
          }
          const category =
            String(row.category || '').trim() || inferProductCategory(name, spec, vendorBrand);
          await remoteJsonRequest<RawRemoteProduct>(ASSET_CHANNEL_ENDPOINTS.products, {
            method: 'POST',
            body: JSON.stringify({
              code: String(row.code || '').trim() || `${vendorBrand}-${model}`,
              name,
              vendorBrand,
              model,
              category,
              spec,
              unit: String(row.unit || '').trim() || '台',
              listPrice,
              isStrategic: true,
              status: '在售',
            }),
          });
          await reloadAfterMutation('产品档案已保存');
          return true;
        }
        case 'lx_receipt_list': {
          const credit = toTwoDecimalNumber(row.credit ?? 0) ?? 0;
          const debit = toTwoDecimalNumber(row.debit ?? 0) ?? 0;
          if (credit > 0 && debit > 0) {
            throw new Error('收款金额与付款金额只能填写其中一项');
          }
          if (credit <= 0 && debit <= 0) {
            throw new Error('请填写大于 0 的收款金额或付款金额');
          }
          const direction = credit > 0 ? '收款' : '付款';
          const amount = credit > 0 ? credit : debit;
          const contractNo = String(row.contractNo || '').trim();
          if (!contractNo) {
            throw new Error('请填写关联销售合同号');
          }
          const counterparty = String(row.counterparty || '').trim();
          if (!counterparty) {
            throw new Error('请填写对方户名');
          }
          await remoteJsonRequest<{ id: string; flowNo: string }>(COMMERCE_API_ENDPOINTS.cashFlows, {
            method: 'POST',
            body: JSON.stringify({
              contractNo,
              direction,
              accountName: String(row.accountName || '').trim() || '招商银行基本户',
              counterparty,
              amount: amount.toFixed(2),
              tradeDate: String(row.tradeDate || '').trim().slice(0, 10) || getTodayStr(),
              summary: String(row.summary || '').trim(),
            }),
          });
          await reloadAfterMutation('收付款流水已登记');
          return true;
        }
      }
    },
    [code, reloadAfterMutation, user?.department, user?.name]
  );

  const supportsUpdate = code === 'lx_supplier_info' || code === 'lx_product_info';

  const handleUpdate = useCallback(
    async (id: string, patch: Record<string, unknown>) => {
      const existing = rows.find((r) => r.id === id);
      if (code === 'lx_supplier_info') {
        const name = String(patch.name ?? existing?.name ?? '').trim();
        if (!name) throw new Error('供应商名称不能为空');
        const supplierCode =
          String(patch.code ?? existing?.code ?? '').trim() || `GYS-${id.slice(-6)}`;
        await remoteJsonRequest<SupplierMasterRecord>(
          `${ASSET_CHANNEL_ENDPOINTS.suppliers}/${encodeURIComponent(id)}`,
          {
            method: 'PUT',
            body: JSON.stringify({
              id,
              code: supplierCode,
              name,
              tier: String(patch.tier ?? existing?.tier ?? '核心总代').trim(),
              bank: String(patch.bank ?? existing?.bank ?? '').trim(),
              account: String(patch.account ?? existing?.account ?? '').trim(),
            }),
          }
        );
        await reloadAfterMutation('供应商档案已更新');
        return true;
      }
      if (code === 'lx_product_info') {
        const brandInput = String(patch.brand ?? existing?.brand ?? '').trim();
        const vendorBrand = canonicalBrandName(brandInput) || brandInput;
        const model = String(patch.model ?? existing?.model ?? '').trim();
        const name = String(patch.name ?? existing?.name ?? model).trim();
        const spec = String(patch.spec ?? existing?.spec ?? '').trim();
        const listPrice = toTwoDecimalNumber(patch.listPrice ?? existing?.listPrice ?? 0);
        if (!vendorBrand || !model) {
          throw new Error('品牌与型号不能为空');
        }
        if (listPrice === null || listPrice < 0) {
          throw new Error('标准参考价须为非负数字');
        }
        const category =
          String(patch.category ?? existing?._category ?? '').trim() ||
          inferProductCategory(name, spec, vendorBrand);
        await remoteJsonRequest<RawRemoteProduct>(
          `${ASSET_CHANNEL_ENDPOINTS.products}/${encodeURIComponent(id)}`,
          {
            method: 'PUT',
            body: JSON.stringify({
              id,
              code: String(patch.code ?? existing?.code ?? '').trim() || `${vendorBrand}-${model}`,
              name,
              vendorBrand,
              model,
              category,
              spec,
              unit: String(patch.unit ?? existing?.unit ?? '台').trim() || '台',
              listPrice,
            }),
          }
        );
        await reloadAfterMutation('产品档案已更新');
        return true;
      }
      return false;
    },
    [code, reloadAfterMutation, rows]
  );

  return (
    <SmartDataPage
      schema={effectiveSchema}
      rows={rows}
      loading={loading}
      loadError={loadError}
      onRetry={() => void fetchRows()}
      onAdd={handleAdd}
      onUpdate={supportsUpdate ? handleUpdate : undefined}
      readonlyEditKeys={supportsUpdate ? ['createdAt'] : undefined}
    />
  );
};

const FINANCE_WORKSPACE_TAB_MAP: Record<string, FinanceWorkspaceTab> = {
  lx_receipt_check_list: 'bank-pool',
  lx_pay_orders: 'ar-aging',
  lx_invoice_list: 'invoices',
};

function FinanceContracts({ code, onBackToWorkspace }: { code: string; onBackToWorkspace?: () => void }) {
  const { hasPermission, isFeatureEnabled } = useOAStore();
  const sales = isFeatureEnabled('commerce.salesContract');
  const purchase = isFeatureEnabled('commerce.purchase') && hasPermission('field:unmaskAmount');
  const invoice = code === 'lx_invoice_list';
  const [inputInvoice, setInputInvoice] = useState(!sales);
  const usePurchase = code === 'lx_pay_orders' || (invoice && inputInvoice);
  if (usePurchase ? !purchase : !sales) {
    return (
      <ForbiddenPage
        fullScreen={false}
        roleAttr="alert"
        title="当前账号无法查看该台账"
        description="您当前未获授该财务台账的查看权限，请联系系统管理员开通。"
      />
    );
  }
  const props = {
    financeTab: invoice ? 'invoice' as const : 'payment' as const,
    onSwitchInvoice: invoice && sales && purchase ? () => setInputInvoice(current => !current) : undefined,
  };
  return (
    <div className="min-h-full bg-[#F7F9FC]">
      {onBackToWorkspace && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#F3F6FA] px-3 py-2 text-xs sm:px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#2356D8]" aria-hidden="true" />
            <span className="truncate font-medium text-slate-700">
              {usePurchase ? '采购合同付款 / 进项看板' : '销售合同回款 / 销项看板'}
            </span>
          </div>
          <button
            type="button"
            onClick={onBackToWorkspace}
            className="oa-btn-subtle h-8 shrink-0 px-3 text-xs active:scale-[0.98]"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-[#2356D8]" />
            <span>返回财务工作台</span>
          </button>
        </div>
      )}
      {usePurchase ? <PurchaseContractBoardPage {...props} /> : <SalesContractBoardPage {...props} />}
    </div>
  );
}

function FinanceWorkspaceHost({ code }: { code: string }) {
  const { hasPermission, isFeatureEnabled } = useOAStore();
  const [showContracts, setShowContracts] = useState(false);
  const sales = isFeatureEnabled('commerce.salesContract');
  const purchase = isFeatureEnabled('commerce.purchase') && hasPermission('field:unmaskAmount');
  const canViewCurrent = code === 'lx_pay_orders' ? purchase || sales : sales || purchase;

  if (!canViewCurrent) {
    return (
      <ForbiddenPage
        fullScreen={false}
        roleAttr="alert"
        title="当前账号无法查看该财务工作台"
        description="您当前未获授该财务台账的查看权限，请联系系统管理员开通。"
      />
    );
  }

  const defaultTab = FINANCE_WORKSPACE_TAB_MAP[code] || 'bank-pool';
  const contractBoardLabel = code === 'lx_pay_orders' ? '采购合同看板' : '销售合同看板';
  const canOpenContracts = code === 'lx_pay_orders' ? purchase : sales || purchase;

  return (
    <AnimatePresence mode="wait" initial={false}>
      {showContracts ? (
        <motion.div
          key="finance-contracts"
          initial={{ opacity: 0, x: 10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -10 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          <FinanceContracts code={code} onBackToWorkspace={() => setShowContracts(false)} />
        </motion.div>
      ) : (
        <motion.div
          key="finance-workspace"
          initial={{ opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 10 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          <FinanceWorkspacePage
            defaultTab={defaultTab}
            contractBoardLabel={contractBoardLabel}
            onSwitchToContracts={canOpenContracts ? () => setShowContracts(true) : undefined}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export const GenericModulePage: React.FC = () => {
  const { code = '' } = useParams();
  const {
    user,
    editionConfig,
    isFeatureEnabled,
    canViewRecord,
    visibleCustomers,
    updateCustomer,
    deleteCustomers,
    visibleProjects,
    updateProject,
    genericData,
    addGenericRecord,
    updateGenericRecord,
    deleteGenericRecords,
    pushToast,
  } = useOAStore();

  const [customerDrawerOpen, setCustomerDrawerOpen] = useState(false);
  const [projectDrawerOpen, setProjectDrawerOpen] = useState(false);

  const requiredFeature = GENERIC_FEATURE_MAP[code];
  if (requiredFeature && !isFeatureEnabled(requiredFeature)) {
    const meta = FEATURE_META_LIST.find((f) => f.key === requiredFeature);
    const ed = EDITION_PACKAGES[editionConfig.editionId];
    return (
      <FeatureLockedPage
        featureLabel={meta?.label || '该业务台账'}
        editionName={ed.name}
        isAdmin={Boolean(user?.isAdmin)}
      />
    );
  }

  if (['lx_receipt_check_list', 'lx_pay_orders', 'lx_invoice_list'].includes(code)) {
    return <FinanceWorkspaceHost key={`${user?.id}:${code}`} code={code} />;
  }

  // 专属增强业务页分派
  if (code === 'lx_info_release') return <InfoReleasePage />;
  if (code === 'lx_client_property') return <CustomerAssetLedgerPage />;
  if (code === 'lx_sales_target') return <SalesTargetBoardPage />;
  if (code === 'lx_client_target') return <KaClientTargetPage />;
  if (code === 'lx_target_ratio') return <TargetRatioPage />;
  if (code === 'lx_performance_protocol') return <KpiManagePage defaultTab="execute" />;
  if (code === 'lx_performance_model') return <KpiManagePage defaultTab="builder" />;
  if (code === 'lx_configured') return <ExternalConfigPage />;

  if (code === 'lx_client_info') {
    return (
      <>
        <SmartDataPage
          schema={CUSTOMER_SCHEMA}
          rows={visibleCustomers}
          onUpdate={(id, patch) => updateCustomer(id, patch)}
          onDelete={deleteCustomers}
          customCreateAction={() => setCustomerDrawerOpen(true)}
          extraToolbarActions={
            <button
              type="button"
              onClick={() => {
                const target = visibleCustomers.find((c) => c.operationStatus === '待经营');
                if (!target) {
                  pushToast('全部可见客户已在经营中', 'info');
                  return;
                }
                updateCustomer(target.id, { operationStatus: '经营中' });
              }}
              className="oa-btn-ghost h-8 text-xs"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              转运营
            </button>
          }
        />
        <CustomerFormDrawer open={customerDrawerOpen} onClose={() => setCustomerDrawerOpen(false)} />
      </>
    );
  }

  if (code === 'lx_project_list') {
    return (
      <>
        <SmartDataPage
          schema={PROJECT_SCHEMA}
          rows={visibleProjects}
          onUpdate={(id, patch) => updateProject(id, patch)}
          customCreateAction={() => setProjectDrawerOpen(true)}
        />
        <ProjectFormDrawer open={projectDrawerOpen} onClose={() => setProjectDrawerOpen(false)} />
      </>
    );
  }

  const schema = MODULE_SCHEMAS[code];
  if (!schema) {
    return (
      <PageShell className="p-4 sm:p-6">
        <div className="rounded-xl border border-[#DCE4F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <EmptyState
            icon={<FileSearch className="h-5 w-5 text-[#2356D8]" />}
            title="未找到对应业务台账"
            description={`编码 ${code || '—'} 尚未配置，请从左侧菜单重新进入。`}
          />
        </div>
      </PageShell>
    );
  }

  if (API_MODE === 'remote' && isRemoteLedgerCode(code)) {
    return <RemoteGenericLedgerPage key={`${code}:${user?.id || ''}`} code={code} schema={schema} />;
  }

  const rawRows = genericData[code] || schema.rows;
  const scopedRows = rawRows.filter((row) => {
    const owner = String(row.owner || row.salesOwner || row.creator || row.applicant || '');
    if (!owner) return true;
    return canViewRecord({ owner });
  });

  return (
    <SmartDataPage
      schema={schema}
      rows={scopedRows}
      onAdd={(row) => addGenericRecord(code, row)}
      onUpdate={(id, patch) => updateGenericRecord(code, id, patch)}
      onDelete={(ids) => deleteGenericRecords(code, ids)}
    />
  );
};
