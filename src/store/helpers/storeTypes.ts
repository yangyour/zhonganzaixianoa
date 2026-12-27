import type { AiPlatformConfig } from '@/config/aiAgents';
import type { KpiMetricDefinition } from '@/config/kpiLibrary';
import type { SalesMethodologyConfig } from '@/config/salesMethodology';
import type { ProjectStageName } from '@/config/salesSevenSteps';
import type { DailyReportRow } from '@/mock/businessData';
import type {
  ChannelPartnerRecord,
  CustomerAssetItem,
  CustomerClaimRequest,
  CustomerRecord,
  CustomerTransferRecord,
  DataScopeMode,
  EditionStateConfig,
  GenericRow,
  HubRow,
  InfoArticle,
  KpiDispatchRecord,
  KpiTemplateConfig,
  LeadItem,
  LiveActivityEvent,
  MspSyncedTicket,
  OverviewHubType,
  ProjectRecord,
  SalesTargetRecord,
  UserActionOverride,
  UserProfile,
  WecomGroupBinding,
  WorkflowDelegation,
  WorkflowTaskItem,
} from '@/types/oa';

export interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'warning' | 'error';
  text: string;
}

export interface TargetRatioState {
  q1: number;
  q2: number;
  q3: number;
  q4: number;
}

export interface StageGateResult {
  ok: boolean;
  bypassedByEdition?: boolean;
  reason?:
    | 'NEED_STRATEGY'
    | 'NEED_CHECKPOINTS'
    | 'NEED_PRICE_APPROVAL'
    | 'STAGE_CLOSED'
    | 'NEED_POC_REPORT'
    | 'NEED_HANDOVER';
  message?: string;
}

export interface SalesFunnelStageMetric {
  stage: Exclude<ProjectStageName, '丢单/取消'>;
  winRate: number;
  count: number;
  amountWan: number;
  weightedAmountWan: number;
}

export interface PersistedState {
  schemaVersion?: number;
  user: UserProfile | null;
  watermarkEnabled: boolean;
  editionConfig: EditionStateConfig;
  userActionOverrides: UserActionOverride[];
  roleDeniedMenus: Record<string, string[]>;
  roleDataScopes: Record<string, DataScopeMode>;
  customKpiMetrics: KpiMetricDefinition[];
  kpiDispatches: KpiDispatchRecord[];
  wecomBindings: WecomGroupBinding[];
  tasks: WorkflowTaskItem[];
  delegations: WorkflowDelegation[];
  customers: CustomerRecord[];
  channels: ChannelPartnerRecord[];
  projects: ProjectRecord[];
  leads: LeadItem[];
  hubData: Record<OverviewHubType, HubRow[]>;
  mspTickets: MspSyncedTicket[];
  customerAssets: CustomerAssetItem[];
  salesTargets: SalesTargetRecord[];
  kpiTemplates: KpiTemplateConfig[];
  liveEvents: LiveActivityEvent[];
  articles: InfoArticle[];
  dailyReports: DailyReportRow[];
  genericData: Record<string, GenericRow[]>;
  targetRatios: TargetRatioState;
  methodologyConfig: SalesMethodologyConfig;
  aiPlatformConfig: AiPlatformConfig;
  customerClaimRequests: CustomerClaimRequest[];
  customerTransfers: CustomerTransferRecord[];
}
