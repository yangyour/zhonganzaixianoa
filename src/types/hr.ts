export type HrRoleTrack = '销售序列' | '售前方案' | '交付售后' | '技术开发' | '商务职能';

export type HrLifecycleStatus = '在职' | '试用期' | '已离职';

export type HrPerformanceGrade = 'S' | 'A' | 'B+' | 'B' | 'C';

export type HrCandidateStage =
  | '简历初筛'
  | 'HR沟通'
  | '业务一面'
  | '业务二面'
  | 'Offer待入职'
  | '已入职';

export interface EmployeeCertificate {
  id: string;
  name: string;
  category: '学历学位' | '原厂认证' | '行业资质';
  vendor?: string;
  level: string;
  certNo: string;
  issueDate: string;
  expireDate?: string;
}

export interface AnnualGrowthRecord {
  year: number;
  hasPerformance?: boolean;
  hasSalaryChange?: boolean;
  perfGrade: HrPerformanceGrade;
  perfScore: number;
  salaryMonthlyBefore: number;
  salaryMonthlyAfter: number;
  raisePercent: number;
  honors: string[];
  summary: string;
}

export interface LifecycleMilestone {
  id: string;
  date: string;
  event: '入职建档' | '试用转正' | '晋升调级' | '岗位调动' | '薪酬调整' | '年度表彰' | '离职归档';
  detail: string;
}

export interface ContributionRecord {
  id: string;
  year: number;
  dimension: string;
  title: string;
  metricText: string;
  points: number;
  verifiedBy: string;
  date: string;
}

export interface EmployeeIdpPlan {
  mentorName: string;
  mentorTitle: string;
  focusDimensions: string[];
  targetCert: string;
  targetVendor?: string;
  milestones: {
    day30: string;
    day60: string;
    day90: string;
  };
  updatedAt: string;
}

/**
 * 五维能力模型分值（0-100），具体维度名称随岗位序列（HrRoleTrack）动态映射
 */
export interface CompetencyFiveScores {
  d1: number;
  d2: number;
  d3: number;
  d4: number;
  d5: number;
}

export interface HrEmployeeArchive {
  id: string;
  empCode: string;
  name: string;
  username: string;
  dept: string;
  title: string;
  track: HrRoleTrack;
  level: string;
  status: HrLifecycleStatus;
  joinDate: string;
  regularDate?: string;
  leaveDate?: string;
  leaveReason?: string;
  phone: string;
  email: string;
  education: '硕士' | '本科' | '大专';
  school: string;
  major: string;
  workYears: number;
  resumeSummary: string;
  previousCompany: string;
  baseMonthlySalary: number;
  perfMonthlyTarget: number;
  hasPerformance?: boolean;
  hasCompetency?: boolean;
  requiresHandover?: boolean;
  currentPerfGrade: HrPerformanceGrade;
  currentPerfScore: number;
  competencyScores: CompetencyFiveScores;
  evaluatorNote: string;
  developmentAction: '晋升选拔' | '核心激励保留' | '高潜导师带教' | '专项能力辅导' | '离职人才库留底';
  certificates: EmployeeCertificate[];
  annualRecords: AnnualGrowthRecord[];
  milestones: LifecycleMilestone[];
  contributions: ContributionRecord[];
  idpPlan?: EmployeeIdpPlan;
}

export interface HrCandidateRecord {
  id: string;
  employeeId?: string;
  code: string;
  name: string;
  applyTitle: string;
  track: HrRoleTrack;
  dept: string;
  stage: HrCandidateStage;
  education: '硕士' | '本科' | '大专';
  school: string;
  workYears: number;
  lastCompany: string;
  expectedSalaryK: string;
  vendorCerts: string[];
  certSummary: string;
  candScores: CompetencyFiveScores;
  interviewer: string;
  interviewNote: string;
  updatedAt: string;
}

export interface HrAttendanceSummary {
  empId: string;
  empName: string;
  dept: string;
  track: HrRoleTrack;
  month: string;
  shouldDays: number;
  actualDays: number;
  lateCount: number;
  leaveDays: number;
  overtimeHours: number;
  annualLeaveLeft: number;
}

export interface HrLeaveRequest {
  id: string;
  code: string;
  empName: string;
  dept: string;
  type: '年假' | '事假' | '病假' | '调休' | '客户现场驻场' | '周末重保加班';
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  status: '待处理' | '已通过' | '驳回';
  approver: string;
}

export interface HrPayrollSlip {
  id: string;
  month: string;
  empId: string;
  empName: string;
  dept: string;
  title: string;
  basePay: number;
  perfBonus: number;
  contributionBonus: number;
  socialDeduction: number;
  netPay: number;
  status: '已发放' | '待发放';
}

export interface HrSalaryHonorLog {
  id: string;
  year: number;
  date: string;
  empId: string;
  empName: string;
  dept: string;
  changeType: '年度调薪' | '晋升调薪' | '荣誉表彰';
  beforeSalary?: number;
  afterSalary?: number;
  honorTitle?: string;
  reason: string;
}

export type PortraitTrackKey = '销售序列' | '售前方案' | '交付售后' | '技术开发';

export interface HrRolePortraitMold {
  track: PortraitTrackKey;
  moldName: string;
  dimensionLabels: [string, string, string, string, string];
  benchmarkScores: CompetencyFiveScores;
  educationReq: string;
  expReq: string;
  coreVendors: string[];
  requiredCerts: string[];
  contributionStandards: { label: string; target: string }[];
  hiringTraits: string[];
  updatedAt: string;
}
