/**
 * M08 可配置销售方法论（C631S）、七步门禁、三环赢单分析与 KA 铁三角服务层（双模 mock | remote）
 * 职责：
 * - 统一收口方法论配置读写、检查点勾选、阶段推进门禁、三环分析保存、日报同步、报价同步、阶段开关、结项复盘与附件上传；
 * - 所有前后端契约与纯诊断计算均沉淀在此，防止 ProjectLifecycleDrawer 膨胀。
 */
import {
  C631S_PRESET_CONFIG,
  METHODOLOGY_PRESETS,
  classifyProjectRisk,
  cloneMethodologyConfig,
  computeAnalysisWinScore,
  enforceLockedSigningStage,
  formatStageLabel,
  type AnalysisWinScoreResult,
  type MethodologyPresetId,
  type ProjectRiskClassification,
  type SalesMethodologyConfig,
} from '@/config/salesMethodology';
import { ACTIVE_PROJECT_STAGES, type ProjectStageName } from '@/config/salesSevenSteps';
import { listSalesContracts } from '@/services/api/commerce.api';
import { API_MODE, downloadBlob, request } from '@/services/http';
import {
  getLatestProjectQuotation,
  type LatestProjectQuotation,
} from '@/services/api/pricing.api';
import type { ApiCallResult } from '@/services/api/synergy.api';
import type {
  HubRow,
  ProjectAnalysisEntry,
  ProjectAttachmentItem,
  ProjectClosingSummary,
  ProjectFollowLog,
  ProjectProductLine,
  ProjectRecord,
} from '@/types/oa';
import { getTodayStr } from '@/utils/date';

const METHODOLOGY_STORAGE_KEY = 'zhonganoa_sales_methodology_v1';

export const METHODOLOGY_API_ENDPOINTS = {
  config: '/sales/methodology/config',
  checkpoints: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/checkpoints`,
  advanceStage: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/advance-stage`,
  analysis: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/analysis`,
  syncDailyReport: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/sync-daily-report`,
  syncQuotation: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/sync-quotation`,
  stageSwitch: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/stage-switch`,
  closingSummary: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/closing-summary`,
  attachments: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/attachments`,
} as const;

export interface ToggleCheckpointPayload {
  checkpointId: string;
  passed: boolean;
  note?: string;
  selectedTags?: string[];
}

export interface ToggleCheckpointResult {
  projectId: string;
  checkpointId: string;
  passed: boolean;
  note: string;
  selectedTags: string[];
  updatedAt: string;
}

export type StageAdvanceBlockReason =
  | 'STAGE_CLOSED'
  | 'NEED_CHECKPOINTS'
  | 'NEED_STRATEGY'
  | 'NEED_POC_REPORT'
  | 'NEED_PRICE_APPROVAL'
  | 'NEED_HANDOVER';

export interface AdvanceProjectStagePayload {
  targetStage: ProjectStageName;
  currentStage?: ProjectStageName;
  /** 可选本地校验上下文（mock/fallback 下执行确定性门禁守卫） */
  project?: ProjectRecord;
  methodologyConfig?: SalesMethodologyConfig;
  ironTriangleEnabled?: boolean;
  priceApprovalEnabled?: boolean;
  priceApproved?: boolean;
}

export interface AdvanceProjectStageResult {
  ok: boolean;
  projectId: string;
  stage: ProjectStageName;
  reason?: StageAdvanceBlockReason;
  message?: string;
  bypassedByEdition?: boolean;
  updatedAt: string;
}

export interface SaveProjectAnalysisPayload {
  entries: Record<string, ProjectAnalysisEntry>;
  methodologyConfig?: SalesMethodologyConfig;
  riskType?: string;
  projectStatus?: string;
}

export interface SaveProjectAnalysisResult {
  projectId: string;
  entries: Record<string, ProjectAnalysisEntry>;
  score: AnalysisWinScoreResult;
  risk: ProjectRiskClassification;
  updatedAt: string;
}

export interface SyncNextPlanPayload {
  planText: string;
  date?: string;
  projectName?: string;
  customerShort?: string;
  stage?: ProjectStageName;
  owner?: string;
  dept?: string;
}

export interface SyncNextPlanResult {
  projectId: string;
  reportCode: string;
  date: string;
  planText: string;
  syncedAt: string;
}

export interface SyncPriceFromQuotationResult {
  projectId: string;
  matched: boolean;
  quotationId?: string;
  quotation: LatestProjectQuotation | null;
  syncedAmountYuan: number;
  syncedAmountWan: number;
  updatedProductLines?: ProjectProductLine[];
  message: string;
}

export interface ToggleStageSwitchPayload {
  active: boolean;
  lossReason?: string;
  remark?: string;
}

export interface ToggleStageSwitchResult {
  projectId: string;
  active: boolean;
  stageSwitchOpen: boolean;
  lossReason?: string;
  updatedAt: string;
}

export interface SubmitClosingSummaryResult {
  ok: boolean;
  projectId: string;
  resultType?: string;
  summary: ProjectClosingSummary;
  message?: string;
}

export interface ProjectDiagnosisSuggestions {
  riskTxt: string;
  stratTxt: string;
  planTxt: string;
  missingCheckpoints: string[];
  riskClassification: ProjectRiskClassification;
}

export interface AnalysisAssistantSummary {
  missingElements: string[];
  missingForce: string[];
  missingStrategy: string[];
  suggestedRisk: string;
  suggestedStrategy: string;
  suggestedPlan: string;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function getErrMessage(err: unknown): string {
  return err instanceof Error ? err.message : '操作失败，请重试';
}

function readCachedConfig(): SalesMethodologyConfig | null {
  try {
    const raw = localStorage.getItem(METHODOLOGY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SalesMethodologyConfig;
    if (parsed && Array.isArray(parsed.stages) && Array.isArray(parsed.analysisItems)) {
      return enforceLockedSigningStage(parsed);
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedConfig(cfg: SalesMethodologyConfig) {
  try {
    localStorage.setItem(METHODOLOGY_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

/**
 * 纯函数：统一校验七步法阶段推进门禁（含自定义必填要点、KA 铁三角与价格审批 FeatureGate）
 */
export function validateStageAdvanceGate(params: {
  project: ProjectRecord;
  targetStage: ProjectStageName;
  methodologyConfig: SalesMethodologyConfig;
  ironTriangleEnabled: boolean;
  priceApprovalEnabled: boolean;
  priceApproved: boolean;
}): Omit<AdvanceProjectStageResult, 'projectId' | 'updatedAt'> {
  const {
    project,
    targetStage,
    methodologyConfig,
    ironTriangleEnabled,
    priceApprovalEnabled,
    priceApproved,
  } = params;

  if (project.stageSwitchOpen === false || project.stage === '丢单/取消') {
    return {
      ok: false,
      stage: project.stage,
      reason: 'STAGE_CLOSED',
      message: '阶段开关已关闭，请先恢复跟进再推进',
    };
  }

  if (targetStage === '丢单/取消') {
    return { ok: true, stage: '丢单/取消' };
  }

  const curIdx = ACTIVE_PROJECT_STAGES.indexOf(
    project.stage as Exclude<ProjectStageName, '丢单/取消'>
  );
  const nextIdx = ACTIVE_PROJECT_STAGES.indexOf(targetStage);
  if (nextIdx <= curIdx) {
    return { ok: true, stage: targetStage };
  }

  // 门禁 0：主导项目当前阶段必填要素校验（100% 读取企业自定义配置）
  if (project.followMode === '主导项目') {
    const stageCfg = methodologyConfig.stages.find((s) => s.stageKey === project.stage);
    const missingRequired = (stageCfg?.checkpoints || []).filter(
      (cp) => cp.required && !project.stageChecks?.[cp.id]?.passed
    );
    if (missingRequired.length > 0) {
      const stageLabel = formatStageLabel(methodologyConfig, project.stage);
      return {
        ok: false,
        stage: project.stage,
        reason: 'NEED_CHECKPOINTS',
        message: `请先在「${stageLabel}」确认必检要点「${missingRequired[0].title}」`,
      };
    }
  }

  // 门禁 1：进入第 3 步立项及之后须完善策略与预签金额
  if (nextIdx >= 2 && (!project.strategyPlan?.trim() || project.expectedAmount <= 0)) {
    return {
      ok: false,
      stage: project.stage,
      reason: 'NEED_STRATEGY',
      message: '请先完善赢单策略与预签金额',
    };
  }

  // 门禁 1B：仅当 sales.ironTriangle 开启且为铁三角项目时生效
  const isIronProject = ironTriangleEnabled && project.operationMode === 'ironTriangle';
  if (
    isIronProject &&
    nextIdx >= 2 &&
    !project.pocMeetings?.signedReportUploaded &&
    !project.techApproved
  ) {
    return {
      ok: false,
      stage: project.stage,
      reason: 'NEED_POC_REPORT',
      message: '请先完成 POC 客户签字确认',
    };
  }

  // 门禁 2：进入第 7 步「合同签约」；若关闭 sales.priceApproval 则平滑放行
  let bypassedByEdition = false;
  if (targetStage === '合同签约') {
    if (priceApprovalEnabled && !priceApproved) {
      return {
        ok: false,
        stage: project.stage,
        reason: 'NEED_PRICE_APPROVAL',
        message: '请先完成价格审批，再推进签约',
      };
    }
    if (isIronProject && !project.reviewGates?.handoverSigned) {
      return {
        ok: false,
        stage: project.stage,
        reason: 'NEED_HANDOVER',
        message: '请先完成三方交接确认，再推进签约',
      };
    }
    if (!priceApprovalEnabled) {
      bypassedByEdition = true;
    }
  }

  return { ok: true, stage: targetStage, bypassedByEdition };
}

/**
 * 纯函数：生成项目诊断助手建议（从 ProjectLifecycleDrawer 下沉）
 */
export function buildProjectDiagnosisSuggestions(
  project: ProjectRecord,
  methodologyConfig: SalesMethodologyConfig,
  activeStageKey: Exclude<ProjectStageName, '丢单/取消'>,
  nextStageKey: Exclude<ProjectStageName, '丢单/取消'> | null
): ProjectDiagnosisSuggestions {
  const stageCfg =
    methodologyConfig.stages.find((s) => s.stageKey === activeStageKey) ||
    methodologyConfig.stages[0];
  const nextLabel = nextStageKey ? formatStageLabel(methodologyConfig, nextStageKey) : '合同签约';
  const missingCheckpoints = stageCfg.checkpoints
    .filter((cp) => !project.stageChecks?.[cp.id]?.passed)
    .map((cp) => cp.title);

  const stageStay = project.stageStayDays ?? project.stagnantDays ?? 0;
  const riskClassification = classifyProjectRisk(project.riskType, project.projectStatus, {
    winStatus: project.winStatus,
  });

  const riskTxt =
    project.riskType !== '无风险'
      ? `识别为${riskClassification.shortLabel}（${project.riskType}），当前阶段已停留 ${stageStay} 天${
          missingCheckpoints.length
            ? `，待确认：${missingCheckpoints.join('、')}`
            : ''
        }。`
      : missingCheckpoints.length
      ? `当前阶段待补齐「${missingCheckpoints.join('、')}」，建议尽早落实关键依据。`
      : '阶段推进节奏正常，持续跟踪招采进度与毛利红线。';

  const stratTxt = `围绕「${project.driver || '核心业务痛点'}」，联合售前 ${project.preSalesOwner} 强化方案差异化，锁定关键决策人支持并守住目标毛利。`;
  const planTxt = `本周内落实「${missingCheckpoints[0] || nextLabel}」，形成客户书面确认纪要并同步团队。`;

  return {
    riskTxt,
    stratTxt,
    planTxt,
    missingCheckpoints,
    riskClassification,
  };
}

/**
 * 纯函数：生成三环赢单分析秘书建议（从 ProjectAnalysisView 下沉）
 */
export function buildAnalysisAssistantSummary(
  project: ProjectRecord,
  methodologyConfig: SalesMethodologyConfig
): AnalysisAssistantSummary {
  const enabled = methodologyConfig.analysisItems.filter((it) => it.enabled);
  const entries = project.analysisEntries || {};
  const achieved = (id: string) => Boolean(entries[id]?.achieved);

  const missingElements = enabled
    .filter((it) => it.section === 'elements' && !achieved(it.id))
    .map((it) => it.factorName);
  const missingForce = enabled
    .filter((it) => it.section === 'winForce' && !achieved(it.id))
    .map((it) => it.factorName);
  const missingStrategy = enabled
    .filter((it) => it.section === 'strategy' && !achieved(it.id))
    .map((it) => it.factorName);

  const score = computeAnalysisWinScore(methodologyConfig, entries);
  const riskClass = classifyProjectRisk(project.riskType, project.projectStatus, {
    winStatus: project.winStatus,
    wScore: score.wScore,
    fScore: score.fScore,
  });

  const suggestedRisk = missingElements.length
    ? `[${riskClass.shortLabel}] 待补齐要素：${missingElements.join('、')}；重点排查${
        missingForce.length ? missingForce.join('/') : '商务与交付边界'
      }短板。`
    : `[${riskClass.shortLabel}] 基础要素已齐备，紧盯招采节点与商务条款落地。`;

  const suggestedStrategy =
    score.wScore === 0
      ? '通过内部教练引荐高层决策人，放大方案差异化价值，避免陷入低价博弈。'
      : '最高决策人已认可，聚焦锁定评标核心指标与合理毛利条款，加速定标落章。';

  const suggestedPlan = `1）本周内补齐「${
    missingElements[0] || missingForce[0] || '商务条款确认'
  }」佐证；2）协同售前 ${project.preSalesOwner} 完成关键人汇报并留痕。`;

  return {
    missingElements,
    missingForce,
    missingStrategy,
    suggestedRisk,
    suggestedStrategy,
    suggestedPlan,
  };
}

function canonicalizeForCompare(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeForCompare);
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    Object.keys(obj)
      .sort()
      .forEach((key) => {
        if (obj[key] !== undefined) {
          sorted[key] = canonicalizeForCompare(obj[key]);
        }
      });
    return sorted;
  }
  return value;
}

/**
 * 规范化序列化销售方法论配置，用于可靠比对是否已修改（忽略 version / updatedAt 与 JSONB 键序差异）
 */
export function serializeMethodologyConfigForCompare(config: SalesMethodologyConfig): string {
  const sanitized = enforceLockedSigningStage(config);
  const { version: _version, updatedAt: _updatedAt, ...comparable } = sanitized as SalesMethodologyConfig & {
    resetToPreset?: string;
  };
  delete comparable.resetToPreset;
  return JSON.stringify(canonicalizeForCompare(comparable));
}

function mergeRemoteMethodologyConfig(
  remote: Partial<SalesMethodologyConfig> | null | undefined,
  fallback: SalesMethodologyConfig
): SalesMethodologyConfig {
  if (!remote || !Array.isArray(remote.stages) || !Array.isArray(remote.analysisItems)) {
    throw new Error('方法论配置不完整');
  }
  const merged: SalesMethodologyConfig = {
    ...cloneMethodologyConfig(fallback),
    ...remote,
    leftRingCenter: remote.leftRingCenter || fallback.leftRingCenter,
    midRingCenter: remote.midRingCenter || fallback.midRingCenter,
    rightRingCenter: remote.rightRingCenter || fallback.rightRingCenter,
    tierLabels: {
      ...(fallback.tierLabels || C631S_PRESET_CONFIG.tierLabels!),
      ...(remote.tierLabels || {}),
    },
    diagnosisPrompts: {
      ...fallback.diagnosisPrompts,
      ...(remote.diagnosisPrompts || {}),
    },
    options: {
      ...fallback.options,
      ...(remote.options || {}),
    },
    stages: remote.stages,
    analysisItems: remote.analysisItems,
    updatedAt: remote.updatedAt || fallback.updatedAt,
  };
  return enforceLockedSigningStage(merged);
}

/**
 * 获取企业自定义销售方法论配置
 * GET /api/v1/sales/methodology/config
 */
export async function getMethodologyConfig(
  fallbackConfig?: SalesMethodologyConfig,
  signal?: AbortSignal
): Promise<ApiCallResult<SalesMethodologyConfig>> {
  const localConfig = API_MODE === 'remote' ? cloneMethodologyConfig(C631S_PRESET_CONFIG) : enforceLockedSigningStage(
    fallbackConfig || readCachedConfig() || cloneMethodologyConfig(C631S_PRESET_CONFIG)
  );

  if (API_MODE !== 'remote') {
    return { data: localConfig, source: 'mock' };
  }

  try {
    const res = await request<SalesMethodologyConfig>(METHODOLOGY_API_ENDPOINTS.config, {
      method: 'GET',
      signal,
    });
    const sanitized = mergeRemoteMethodologyConfig(res.data, localConfig);
    writeCachedConfig(sanitized);
    return { data: sanitized, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: localConfig, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 保存企业自定义销售方法论配置（强制锁定第 7 步合同签约）
 * PUT /api/v1/sales/methodology/config
 */
export async function saveMethodologyConfig(
  config: SalesMethodologyConfig
): Promise<ApiCallResult<SalesMethodologyConfig>> {
  const sanitized = enforceLockedSigningStage({
    ...config,
    version: (config.version || 1) + 1,
    updatedAt: getTodayStr(),
  });
  if (API_MODE !== 'remote') {
    writeCachedConfig(sanitized);
    return { data: sanitized, source: 'mock' };
  }

  try {
    const res = await request<SalesMethodologyConfig>(METHODOLOGY_API_ENDPOINTS.config, {
      method: 'PUT',
      body: JSON.stringify(sanitized),
    });
    const finalCfg = mergeRemoteMethodologyConfig(res.data, sanitized);
    writeCachedConfig(finalCfg);
    return { data: finalCfg, source: 'remote' };
  } catch (err) {
    return { data: sanitized, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 重置/切换销售方法论预设（C631S / MEDDPICC / Agile）
 * PUT /api/v1/sales/methodology/config
 */
export async function resetMethodologyPreset(
  presetId: MethodologyPresetId = 'c631s'
): Promise<ApiCallResult<SalesMethodologyConfig>> {
  const preset = METHODOLOGY_PRESETS[presetId] || METHODOLOGY_PRESETS.c631s;
  const nextConfig = enforceLockedSigningStage({
    ...cloneMethodologyConfig(preset.config),
    updatedAt: getTodayStr(),
  });
  if (API_MODE !== 'remote') {
    writeCachedConfig(nextConfig);
    return { data: nextConfig, source: 'mock' };
  }

  try {
    const res = await request<SalesMethodologyConfig>(METHODOLOGY_API_ENDPOINTS.config, {
      method: 'PUT',
      body: JSON.stringify(nextConfig),
    });
    const finalCfg = mergeRemoteMethodologyConfig(res.data, nextConfig);
    writeCachedConfig(finalCfg);
    return { data: finalCfg, source: 'remote' };
  } catch (err) {
    return { data: nextConfig, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 勾选/更新项目阶段推进检查点
 * PUT /api/v1/sales/projects/:id/checkpoints
 */
export async function toggleCheckpoint(
  projectId: string,
  payload: ToggleCheckpointPayload
): Promise<ApiCallResult<ToggleCheckpointResult>> {
  const localResult: ToggleCheckpointResult = {
    projectId,
    checkpointId: payload.checkpointId,
    passed: payload.passed,
    note: payload.note ?? '',
    selectedTags: payload.selectedTags ?? [],
    updatedAt: getTodayStr(),
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<Partial<ToggleCheckpointResult>>(
      METHODOLOGY_API_ENDPOINTS.checkpoints(projectId),
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
    if (res.data?.projectId !== projectId || res.data.checkpointId !== payload.checkpointId || res.data.passed !== payload.passed) {
      throw new Error('未收到项目更新确认');
    }
    return {
      data: { ...localResult, ...(res.data || {}) },
      source: 'remote',
    };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 推进项目阶段（执行必填要素、铁三角与价格审批门禁校验）
 * POST /api/v1/sales/projects/:id/advance-stage
 */
export async function advanceProjectStage(
  projectId: string,
  payload: AdvanceProjectStagePayload
): Promise<ApiCallResult<AdvanceProjectStageResult>> {
  const today = getTodayStr();
  const localCheck: AdvanceProjectStageResult =
    payload.project && payload.methodologyConfig
      ? {
          projectId,
          updatedAt: today,
          ...validateStageAdvanceGate({
            project: payload.project,
            targetStage: payload.targetStage,
            methodologyConfig: payload.methodologyConfig,
            ironTriangleEnabled: payload.ironTriangleEnabled ?? false,
            priceApprovalEnabled: payload.priceApprovalEnabled ?? true,
            priceApproved: payload.priceApproved ?? false,
          }),
        }
      : {
          ok: true,
          projectId,
          stage: payload.targetStage,
          updatedAt: today,
        };

  if (API_MODE !== 'remote') {
    return { data: localCheck, source: 'mock' };
  }

  try {
    const res = await request<Partial<AdvanceProjectStageResult>>(
      METHODOLOGY_API_ENDPOINTS.advanceStage(projectId),
      {
        method: 'POST',
        body: JSON.stringify({
          targetStage: payload.targetStage,
          currentStage: payload.currentStage || payload.project?.stage,
        }),
      }
    );
    if (res.data?.projectId !== projectId || res.data.ok !== true) {
      throw new Error('未收到项目更新确认');
    }
    return {
      data: { ...localCheck, ...(res.data || {}) },
      source: 'remote',
    };
  } catch (err) {
    return { data: localCheck, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 保存项目 C-3F1W-S 三环分析表并实时回传量化得分
 * PUT /api/v1/sales/projects/:id/analysis
 */
export async function saveProjectAnalysis(
  projectId: string,
  payload: SaveProjectAnalysisPayload
): Promise<ApiCallResult<SaveProjectAnalysisResult>> {
  const cfg = payload.methodologyConfig || readCachedConfig() || C631S_PRESET_CONFIG;
  const score = computeAnalysisWinScore(cfg, payload.entries);
  const risk = classifyProjectRisk(payload.riskType || '无风险', payload.projectStatus, {
    wScore: score.wScore,
    fScore: score.fScore,
  });

  const localResult: SaveProjectAnalysisResult = {
    projectId,
    entries: payload.entries,
    score,
    risk,
    updatedAt: getTodayStr(),
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<Partial<SaveProjectAnalysisResult>>(
      METHODOLOGY_API_ENDPOINTS.analysis(projectId),
      {
        method: 'PUT',
        body: JSON.stringify({
          entries: payload.entries,
          wCount: score.wScore,
          fCount: score.fScore,
          winLevel: score.winLevel.label,
        }),
      }
    );
    if (res.data?.projectId !== projectId || !res.data.entries) {
      throw new Error('未收到项目更新确认');
    }
    return {
      data: { ...localResult, ...(res.data || {}) },
      source: 'remote',
    };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 项目「下一步计划」一键同步至今日工作日报
 * POST /api/v1/sales/projects/:id/sync-daily-report
 */
export async function syncNextPlanToDailyReport(
  projectId: string,
  payload: SyncNextPlanPayload
): Promise<ApiCallResult<SyncNextPlanResult>> {
  const date = payload.date || getTodayStr();
  const planText = payload.planText.trim();
  const localResult: SyncNextPlanResult = {
    projectId,
    reportCode: `RB-${date.replace(/-/g, '')}-${String(Math.floor(Math.random() * 89 + 10))}`,
    date,
    planText,
    syncedAt: date,
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<Partial<SyncNextPlanResult>>(
      METHODOLOGY_API_ENDPOINTS.syncDailyReport(projectId),
      {
        method: 'POST',
        body: JSON.stringify({ ...payload, planText, date }),
      }
    );
    if (res.data?.projectId !== projectId || !res.data.reportCode || res.data.planText !== planText) {
      throw new Error('未收到项目更新确认');
    }
    return {
      data: { ...localResult, ...(res.data || {}) },
      source: 'remote',
    };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 从 M09 最新报价审批单同步项目预签金额与产品线价格
 * POST /api/v1/sales/projects/:id/sync-quotation
 */
export async function syncPriceFromQuotation(
  projectId: string,
  options?: {
    project?: ProjectRecord;
    priceApprovals?: HubRow[];
    productLines?: ProjectProductLine[];
  }
): Promise<ApiCallResult<SyncPriceFromQuotationResult>> {
  const quoteRes = await getLatestProjectQuotation(projectId, {
    customerName: options?.project?.customerName,
    fallbackRows: options?.priceApprovals,
    fallbackItems: options?.project?.items,
  });

  const quotation = API_MODE === 'remote' && quoteRes.source !== 'remote' ? null : quoteRes.data;
  const itemsSum = (options?.project?.items || []).reduce(
    (s, it) => s + (it.isGift ? 0 : it.qty * it.unitPrice),
    0
  );
  const syncedAmountYuan =
    quotation?.salesAmount || itemsSum || options?.project?.expectedAmount || 0;
  const syncedAmountWan = Number((syncedAmountYuan / 10000).toFixed(2));

  let updatedProductLines = options?.productLines;
  if (updatedProductLines && updatedProductLines.length > 0 && syncedAmountWan > 0) {
    const otherTotal = updatedProductLines
      .slice(1)
      .reduce((sum, l) => sum + (Number(l.amountWan) || 0), 0);
    const firstAmt = Number(Math.max(0, syncedAmountWan - otherTotal).toFixed(2));
    updatedProductLines = updatedProductLines.map((line, idx) =>
      idx === 0 ? { ...line, amountWan: firstAmt } : line
    );
  }

  const localResult: SyncPriceFromQuotationResult = {
    projectId,
    matched: Boolean(quotation || itemsSum > 0),
    quotation,
    syncedAmountYuan,
    syncedAmountWan,
    updatedProductLines,
    message: quotation
      ? `已同步报价单 ${quotation.code}：¥${syncedAmountWan.toFixed(2)} 万`
      : `已同步设备清单报价：¥${syncedAmountWan.toFixed(2)} 万`,
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  if (quoteRes.source !== 'remote') {
    return { data: { ...localResult, matched: false }, source: 'fallback', fallbackReason: '报价单读取失败，请重试' };
  }
  if (!quotation?.approvalId || quotation.linkedProjectId !== projectId) {
    return { data: { ...localResult, matched: false }, source: 'fallback', fallbackReason: '暂无可同步的报价单' };
  }

  try {
    const res = await request<Partial<SyncPriceFromQuotationResult>>(
      METHODOLOGY_API_ENDPOINTS.syncQuotation(projectId),
      {
        method: 'POST',
        body: JSON.stringify({ quotationId: quotation?.approvalId }),
      }
    );
    if (res.data?.projectId !== projectId || !res.data.matched || res.data.quotationId !== quotation.approvalId || Number(res.data.syncedAmountYuan) !== Number(quotation.salesAmount)) {
      throw new Error('未收到项目更新确认');
    }
    return {
      data: { ...localResult, ...(res.data || {}) },
      source: 'remote',
    };
  } catch (err) {
    return { data: { ...localResult, matched: false }, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 暂停或恢复项目跟进，保留当前销售阶段
 * POST /api/v1/sales/projects/:id/stage-switch
 */
export async function toggleStageSwitch(
  projectId: string,
  active: boolean,
  options?: { lossReason?: string; remark?: string }
): Promise<ApiCallResult<ToggleStageSwitchResult>> {
  const localResult: ToggleStageSwitchResult = {
    projectId,
    active,
    stageSwitchOpen: active,
    lossReason: active ? undefined : options?.lossReason,
    updatedAt: getTodayStr(),
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<Partial<ToggleStageSwitchResult>>(
      METHODOLOGY_API_ENDPOINTS.stageSwitch(projectId),
      {
        method: 'POST',
        body: JSON.stringify({
          active,
          lossReason: options?.lossReason,
          remark: options?.remark,
        }),
      }
    );
    if (res.data?.projectId !== projectId || res.data.active !== active) {
      throw new Error('未收到项目更新确认');
    }
    return {
      data: { ...localResult, ...(res.data || {}) },
      source: 'remote',
    };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 提交赢单 / 丢单结项复盘总结（说明上限 1000 字）
 * POST /api/v1/sales/projects/:id/closing-summary
 */
export async function submitClosingSummary(
  projectId: string,
  payload: ProjectClosingSummary
): Promise<ApiCallResult<SubmitClosingSummaryResult>> {
  const normalized: ProjectClosingSummary = {
    ...payload,
    remark: (payload.remark || '').slice(0, 1000),
    updatedAt: getTodayStr(),
  };

  if (normalized.result === 'win') {
    delete normalized.lossReason;
    if (!normalized.actualSignAmountWan || normalized.actualSignAmountWan <= 0) {
      return {
        data: {
          ok: false,
          projectId,
          summary: normalized,
          message: '请填写实际签约金额（万元）',
        },
        source: 'mock',
      };
    }
    if (!normalized.actualSignDate) {
      return {
        data: {
          ok: false,
          projectId,
          summary: normalized,
          message: '请选择实际签约日期',
        },
        source: 'mock',
      };
    }
  } else if (!normalized.lossReason) {
    return {
      data: {
        ok: false,
        projectId,
        summary: normalized,
        message: '请选择丢单原因',
      },
      source: 'mock',
    };
  }

  if (normalized.result === 'loss') {
    delete normalized.actualSignDate;
    delete normalized.actualSignAmountWan;
  }
  const localResult: SubmitClosingSummaryResult = {
    ok: true,
    projectId,
    summary: normalized,
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<Partial<SubmitClosingSummaryResult>>(
      METHODOLOGY_API_ENDPOINTS.closingSummary(projectId),
      {
        method: 'POST',
        body: JSON.stringify(normalized),
      }
    );
    if (res.data?.projectId !== projectId || res.data.ok !== true || res.data.resultType !== (normalized.result === 'win' ? 'won' : 'lost')) {
      throw new Error('未收到项目更新确认');
    }
    return {
      data: { ...localResult, ...(res.data || {}) },
      source: 'remote',
    };
  } catch (err) {
    return { data: { ...localResult, ok: false }, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 上传项目分析附件（remote 模式直传 MinIO zhonganoa-files 桶）
 * POST /api/v1/sales/projects/:id/attachments
 */
export async function uploadProjectAttachment(
  projectId: string,
  file: File,
  uploader = '向望俊'
): Promise<ApiCallResult<ProjectAttachmentItem>> {
  const sizeLabel =
    file.size > 1024 * 1024
      ? `${(file.size / 1024 / 1024).toFixed(1)} MB`
      : `${Math.max(1, Math.round(file.size / 1024))} KB`;

  const localItem: ProjectAttachmentItem = {
    id: `att-${Date.now()}`,
    name: file.name,
    size: sizeLabel,
    uploadedAt: getTodayStr(),
    uploader,
  };

  if (API_MODE !== 'remote') {
    return { data: localItem, source: 'mock' };
  }

  try {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('uploader', uploader);
    const res = await request<Partial<ProjectAttachmentItem>>(
      METHODOLOGY_API_ENDPOINTS.attachments(projectId),
      {
        method: 'POST',
        body: formData,
      }
    );
    if (!res.data?.id) throw new Error('未收到附件编号');
    return {
      data: { ...localItem, ...res.data },
      source: 'remote',
    };
  } catch (err) {
    return { data: localItem, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function listAnalysisAttachments(id: string, signal: AbortSignal) {
  const res = await request<{ id: string; name: string; sizeBytes: number; uploadedAt: string }[]>(
    METHODOLOGY_API_ENDPOINTS.attachments(id), { signal }
  );
  return res.data;
}

export function downloadAnalysisAttachment(projectId: string, file: { id: string; name: string }) {
  return downloadBlob(METHODOLOGY_API_ENDPOINTS.attachments(projectId) + '/' + encodeURIComponent(file.id), file.name);
}

export async function listProjectReports(id: string, signal: AbortSignal) {
  const res = await request<{ id: string; date: string; owner: string; workType: string; plan: string; result: string }[]>(
    `/sales/projects/${encodeURIComponent(id)}/daily-reports`, { signal }
  );
  return res.data;
}

export async function saveProjectFollow(id: string, log: Pick<ProjectFollowLog, 'id' | 'strategy' | 'plan' | 'content' | 'syncDailyReport'>) {
  const res = await request<ProjectFollowLog>(`/sales/projects/${encodeURIComponent(id)}/follow-logs`, {
    method: 'POST', body: JSON.stringify(log),
  });
  if (res.data?.id !== log.id || !res.data.date) throw new Error('未收到跟踪记录');
  return res.data;
}

export async function projectContracts(project: ProjectRecord, signal: AbortSignal) {
  const rows: HubRow[] = [];
  for (let page = 1; ; page++) {
    const { data } = await listSalesContracts({ keyword: project.customerName, page, pageSize: 100 }, [], signal);
    rows.push(...data.items.filter((item) => item.linkedProjectId === project.id));
    if (!data.items.length || page * 100 >= (data.meta.total ?? 0)) return rows;
  }
}

export async function startProjectContract(project: ProjectRecord, title: string, days: number) {
  const { data } = await request<{ id: string; relatedBizType: string; relatedBizId: string }>(
    `/sales/projects/${encodeURIComponent(project.id)}/sales-contract`,
    {
      method: 'POST',
      body: JSON.stringify({
        title: title.trim(), amount: project.expectedAmount.toFixed(2),
        businessType: project.projectType, paymentTermDays: days,
      }),
    }
  );
  if (!data?.id || data.relatedBizType !== 'salesContract' || !data.relatedBizId) {
    throw new Error('未收到合同审批确认');
  }
  return data.relatedBizId;
}
