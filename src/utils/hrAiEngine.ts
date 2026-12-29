import { TRACK_DIMENSION_LABELS, calcAvgCompetency, calcPortraitMatchScore } from '@/mock/hrSeedData';
import type { EmployeeLiveOaMetrics } from '@/store/HRStoreContext';
import type {
  CompetencyFiveScores,
  EmployeeCertificate,
  EmployeeIdpPlan,
  HrAttendanceSummary,
  HrCandidateRecord,
  HrEmployeeArchive,
  HrLeaveRequest,
  HrPayrollSlip,
  HrPerformanceGrade,
  HrRolePortraitMold,
  HrRoleTrack,
  HrSalaryHonorLog,
  PortraitTrackKey,
} from '@/types/hr';
import type { ChannelPartnerRecord, CustomerRecord, HubRow, ProjectRecord } from '@/types/oa';

const KNOWN_VENDORS = [
  { brand: '华为', patterns: [/华为/i, /hcie/i, /hcip/i, /hcsp/i, /hcsa/i, /datacom/i] },
  { brand: '深信服', patterns: [/深信服/i, /scsp/i, /scse/i, /scsa/i, /atrust/i] },
  { brand: 'IP-guard', patterns: [/ip-?guard/i, /\bipg\b/i, /溢信/i] },
  { brand: '腾讯云', patterns: [/腾讯云/i, /\btca\b/i, /\btcp\b/i] },
  { brand: '阿里云', patterns: [/阿里云/i, /\bacp\b/i, /\bace\b/i] },
  { brand: '安恒', patterns: [/安恒/i] },
  { brand: '天融信', patterns: [/天融信/i, /topsec/i] },
  { brand: '长亭', patterns: [/长亭/i, /雷池/i] },
  { brand: '华三', patterns: [/华三/i, /新华三/i, /h3c/i] },
];

export interface ResumeSampleTemplate {
  id: string;
  label: string;
  rawText: string;
}

export const RESUME_QUICK_SAMPLES: ResumeSampleTemplate[] = [
  {
    id: 'sample-presales',
    label: '示例：售前架构师简历',
    rawText:
      '姓名：沈知行 | 电话：13682419055 | 学历：硕士 · 华中科技大学 · 网络空间安全\n' +
      '工作年限：7年 | 上家公司：启明星辰信息技术集团股份有限公司 | 期望薪资：25K–28K\n' +
      '应聘岗位：资深售前解决方案架构师\n' +
      '持有认证：华为 HCIE-Security、深信服 SCSP 安全专家、IP-guard 架构师认证、CISP\n' +
      '核心履历：主导华南大型制造与医疗客户零信任、DLP防泄密整体方案设计与POC控场，累计输出8套行业标准方案模板并开展渠道赋能培训。',
  },
  {
    id: 'sample-sales',
    label: '示例：大客户销售简历',
    rawText:
      '姓名：许嘉树 | 电话：13825096631 | 学历：本科 · 暨南大学 · 市场营销\n' +
      '工作年限：5年 | 上家公司：神州数码集团华南政企事业部 | 期望薪资：17K–21K\n' +
      '应聘岗位：大客户与渠道销售经理\n' +
      '持有认证：华为 HCSP-Sales、深信服商业金牌销售认证\n' +
      '核心履历：深耕珠三角先进制造与金融客户，年均新开拓核心二级渠道4家、破局百万级安全集成首单6个，熟悉CXO决策链拆解与铁三角协同打单。',
  },
  {
    id: 'sample-delivery',
    label: '示例：PMP 交付专家简历',
    rawText:
      '姓名：郑书恒 | 电话：13926587412 | 学历：本科 · 桂林电子科技大学 · 网络工程\n' +
      '工作年限：6年 | 上家公司：绿盟科技华南工程交付中心 | 期望薪资：18K–21K\n' +
      '应聘岗位：PMP 高级交付与 MSP 技术专家\n' +
      '持有认证：PMP 项目管理认证、深信服 SCSE、天融信安全专家、CISP-PTE\n' +
      '核心履历：主导35+大型园区网与双活防火墙割接交付，一次终验通过率97%，重保零事故，擅长现场巡检挖掘二期扩容续保线索。',
  },
];

export const CERT_QUICK_SAMPLES = [
  {
    label: '华为 HCIE 示例',
    text: '华为 HCIE-Security 安全专家认证 | 编号：HCIE-SEC-26891 | 等级：专家级 HCIE | 有效期至：2029-06-30',
  },
  {
    label: '深信服 SCSP 示例',
    text: '深信服 SCSP 零信任与安全架构认证 | 编号：SF-SCSP-202611 | 等级：SCSP 高级 | 有效期至：2029-11-15',
  },
  {
    label: 'PMP 资质示例',
    text: 'PMP 项目管理专业人士资格认证 | 编号：PMP-3419022 | 等级：PMI 国际认证 | 有效期至：2029-10-20',
  },
];

export interface ParsedResumeResult {
  name: string;
  phone: string;
  education: '硕士' | '本科' | '大专';
  school: string;
  major: string;
  workYears: number;
  lastCompany: string;
  applyTitle: string;
  track: HrRoleTrack;
  dept: string;
  expectedSalaryK: string;
  baseMonthlySalary: number;
  vendorCerts: string[];
  certSummary: string;
  resumeSummary: string;
  candScores: CompetencyFiveScores;
  highlights: string[];
}

export function parseResumeText(
  rawText: string,
  portraitMolds: Record<PortraitTrackKey, HrRolePortraitMold>
): ParsedResumeResult {
  const text = rawText.trim();

  const nameMatch =
    text.match(/(?:姓名|候选人)[:：\s]*([\u4e00-\u9fa5]{2,4})/) ||
    text.match(/^([\u4e00-\u9fa5]{2,4})(?:\s|[|｜·，,])/);
  const name = nameMatch ? nameMatch[1] : '新候选人';

  const phoneMatch = text.match(/1[3-9]\d{9}/);
  const phone = phoneMatch ? phoneMatch[0] : '13823108866';

  const education: '硕士' | '本科' | '大专' = /博士|硕士|研究生/.test(text)
    ? '硕士'
    : /大专|专科/.test(text)
    ? '大专'
    : '本科';

  const schoolMatch = text.match(/([\u4e00-\u9fa5]{2,12}(?:大学|学院))/);
  const school = schoolMatch ? schoolMatch[1] : '华南理工大学';

  const majorMatch =
    text.match(/(?:专业)[:：\s]*([\u4e00-\u9fa5A-Za-z]{2,14})/) ||
    text.match(/(?:硕士|本科|大专)\s*[·|｜/]\s*[\u4e00-\u9fa5]+(?:大学|学院)\s*[·|｜/]\s*([\u4e00-\u9fa5A-Za-z]{2,14})/);
  const major = majorMatch ? majorMatch[1] : '网络空间安全';

  const yearsMatch = text.match(/(\d{1,2})\s*年/);
  const workYears = yearsMatch ? Math.min(25, Math.max(1, Number(yearsMatch[1]))) : 4;

  const coMatch =
    text.match(/(?:上家公司|任职公司|曾任|就职于|原单位)[:：\s]*([^\n|｜，,]{3,24})/) ||
    text.match(/([\u4e00-\u9fa5A-Za-z0-9]{2,18}(?:股份有限公司|有限公司|科技集团|技术集团|信息科技|网络技术))/);
  const lastCompany = coMatch ? coMatch[1].trim() : '行业安全集成服务企业';

  let track: HrRoleTrack = '销售序列';
  let dept = '销售一部（政企与制造）';
  let defaultTitle = '高级客户经理';

  if (/售前|解决方案|架构师|poc/i.test(text)) {
    track = '售前方案';
    dept = '技术售前与解决方案部';
    defaultTitle = '高级售前解决方案架构师';
  } else if (/交付|售后|运维|实施|pmp|msp|割接|重保|排障/i.test(text)) {
    track = '交付售后';
    dept = '交付工程与售后服务中心';
    defaultTitle = 'PMP 交付与 MSP 工程师';
  } else if (/开发|研发|全栈|golang|\bgo\b|react|前端|后端|软件工程/i.test(text) && !/销售|客户经理/.test(text)) {
    track = '技术开发';
    dept = '技术售前与解决方案部';
    defaultTitle = '平台与方案开发工程师';
  } else if (/商务|采购|供应链|核销|合同专员/.test(text)) {
    track = '商务职能';
    dept = '商务与供应链部';
    defaultTitle = '高级商务专员';
  } else if (/金融|券商|银行/.test(text)) {
    track = '销售序列';
    dept = '销售二部（金融与大客户）';
    defaultTitle = '大客户销售经理';
  }

  const titleMatch = text.match(/(?:应聘岗位|求职意向|目标岗位|职位)[:：\s]*([^\n|｜，,]{2,20})/);
  const applyTitle = titleMatch ? titleMatch[1].trim() : defaultTitle;

  const salRangeMatch = text.match(/(\d{1,2})\s*[kK]\s*[-~–—至]\s*(\d{1,2})\s*[kK]/);
  const salSingleMatch = text.match(/(\d{1,2})\s*[kK]/);
  const expectedSalaryK = salRangeMatch
    ? `${salRangeMatch[1]}K–${salRangeMatch[2]}K`
    : salSingleMatch
    ? `${salSingleMatch[1]}K–${Number(salSingleMatch[1]) + 3}K`
    : track === '售前方案' || track === '技术开发'
    ? '20K–24K'
    : '16K–20K';

  const baseMonthlySalary = salRangeMatch
    ? Math.round(((Number(salRangeMatch[1]) + Number(salRangeMatch[2])) / 2) * 1000)
    : salSingleMatch
    ? Number(salSingleMatch[1]) * 1000
    : 18000;

  const vendorCerts = KNOWN_VENDORS.filter((v) => v.patterns.some((p) => p.test(text))).map(
    (v) => v.brand
  );

  const certLineMatch = text.match(/(?:持有认证|资质|证书)[:：\s]*([^\n]+)/);
  const certSummary = certLineMatch
    ? certLineMatch[1].trim()
    : vendorCerts.length > 0
    ? `持有 ${vendorCerts.join(' / ')} 原厂认证资质`
    : `${workYears}年${track}相关从业履历`;

  const resumeLineMatch = text.match(/(?:核心履历|工作经历|个人总结|项目经验)[:：\s]*([^\n]+)/);
  const resumeSummary = resumeLineMatch ? resumeLineMatch[1].trim() : text.slice(0, 110);

  const moldKey: PortraitTrackKey = track === '商务职能' ? '销售序列' : track;
  const bench = portraitMolds[moldKey].benchmarkScores;

  const eduDelta = education === '硕士' ? 3 : education === '大专' ? -6 : 0;
  const expDelta = workYears >= 6 ? 3 : workYears >= 4 ? 1 : -5;
  const certDelta = vendorCerts.length >= 3 ? 4 : vendorCerts.length >= 2 ? 2 : vendorCerts.length === 1 ? -1 : -6;
  const channelSignal = /渠道|赋能|伙伴/.test(text) ? 3 : -2;
  const pocOrPmpSignal = /poc|白皮书|标准方案|一次终验|97%|重保|铁三角|破局/i.test(text) ? 3 : -1;

  const clampScore = (n: number) => Math.min(96, Math.max(62, Math.round(n)));
  const candScores: CompetencyFiveScores = {
    d1: clampScore(bench.d1 - 3 + eduDelta + expDelta + pocOrPmpSignal),
    d2: clampScore(bench.d2 - 4 + certDelta + channelSignal),
    d3: clampScore(bench.d3 - 3 + expDelta + pocOrPmpSignal),
    d4: clampScore(bench.d4 - 4 + certDelta + (workYears >= 5 ? 2 : -2)),
    d5: clampScore(bench.d5 - 3 + channelSignal + (/铁三角|协同|复用|带教|SOP/i.test(text) ? 3 : -1)),
  };

  const highlights: string[] = [
    `识别序列：${track}（经验 ${workYears} 年 · ${education}）`,
    vendorCerts.length > 0 ? `提取原厂资质：${vendorCerts.join('、')}` : '未检出明确原厂认证，建议面试重点核实',
    `画像初评契合度：${calcPortraitMatchScore(candScores, bench)}%`,
  ];

  return {
    name,
    phone,
    education,
    school,
    major,
    workYears,
    lastCompany,
    applyTitle,
    track,
    dept,
    expectedSalaryK,
    baseMonthlySalary,
    vendorCerts,
    certSummary,
    resumeSummary,
    candScores,
    highlights,
  };
}

export function parseCertificateText(rawText: string): {
  name: string;
  category: '原厂认证' | '行业资质' | '学历学位';
  vendor: string;
  level: string;
  certNo: string;
  expireDate: string;
} {
  const text = rawText.trim();
  const matchedVendor = KNOWN_VENDORS.find((v) => v.patterns.some((p) => p.test(text)));
  const isEdu = /学士|硕士|博士|毕业证|学位证/.test(text);
  const isIndustry = /PMP|CISP|软考|项目管理师|CISSP|等保/i.test(text) && !matchedVendor;

  const category: '原厂认证' | '行业资质' | '学历学位' = isEdu
    ? '学历学位'
    : isIndustry
    ? '行业资质'
    : '原厂认证';

  const vendor = matchedVendor ? matchedVendor.brand : '无（通用/学历）';
  const noMatch =
    text.match(/(?:编号|证号|No\.?)[:：\s]*([A-Za-z0-9-]{5,24})/i) ||
    text.match(/\b([A-Z]{2,6}-[A-Z0-9-]{4,18})\b/);
  const certNo = noMatch ? noMatch[1] : `CERT-${Date.now().toString().slice(-6)}`;

  const dateMatch = text.match(/(202\d-\d{2}-\d{2})/);
  const expireDate = dateMatch ? dateMatch[1] : '2029-06-30';

  const levelMatch = text.match(/(?:等级|级别)[:：\s]*([^\n|｜，,]{2,14})/);
  const level = levelMatch
    ? levelMatch[1].trim()
    : /HCIE|SCSE|架构师|专家/i.test(text)
    ? '专家级认证'
    : /HCIP|SCSP|高级/i.test(text)
    ? '高级认证'
    : '专业级认证';

  const firstSeg = text.split(/[|｜\n]/)[0]?.trim() || '原厂专业技术认证';

  return {
    name: firstSeg,
    category,
    vendor,
    level,
    certNo,
    expireDate,
  };
}

export interface StarQuestionItem {
  id: string;
  targetDimension: string;
  gapLabel: string;
  question: string;
  verifyPoints: string;
}

export interface CandidateInterviewCopilot {
  matchScore: number;
  strengths: { label: string; score: number; delta: number }[];
  gaps: { label: string; score: number; benchmark: number; delta: number }[];
  missingVendors: string[];
  salaryInsight: {
    trackMedianK: number;
    expectedMidK: number;
    tag: '性价比优' | '区间合理' | '高于团队中位';
    detail: string;
  };
  starQuestions: StarQuestionItem[];
}

const STAR_QUESTION_BANK: Record<
  HrRoleTrack,
  Record<number, { q: string; verify: string }>
> = {
  销售序列: {
    0: {
      q: '请复盘一个原本处于劣势、最终逆转签下的百万级政企/制造安全项目：当时关键决策人态度如何，你做了哪三步关键动作拿下订单？',
      verify: '核查真实签约金额、CXO教练关系建立深度与毛利守线意识',
    },
    1: {
      q: '在上家公司你如何从零激活一家沉默的二级渠道伙伴，并在首季度实现联合商机报备与赢单分成？',
      verify: '关注渠道赋能频次、利益分配规则设计与防撞单协同习惯',
    },
    2: {
      q: '面对已有友商长期驻场的制造业金牛客户，你通常切入哪个安全痛点（如防泄密或零信任）完成首次破局立项？',
      verify: '考察行业痛点敏锐度与非价格竞争破局思路',
    },
    3: {
      q: '请举例说明你是如何通过存量资产过保巡检或合规新规，在老客户处推动二期扩容立项的？',
      verify: '考察商机漏斗储备习惯与立项转化节奏',
    },
    4: {
      q: '当售前资源紧张或交付边界存在争议时，你如何拉通售前、交付组成铁三角并避免向客户过度承诺？',
      verify: '验证内部跨部门协同口碑与三方交接规范意识',
    },
  },
  售前方案: {
    0: {
      q: '请拆解一套你主导设计的“数据防泄密 + 零信任访问”整合架构：当时如何将技术参数转化为客户管理层听得懂的业务价值？',
      verify: '考察多品牌组合架构能力与业务语言转化水平',
    },
    1: {
      q: '在一次高难度 POC 测试中，若竞品提前设置了排他性测试指标，你在启动会和中期评审是如何引导并赢得技术认可签字的？',
      verify: '验证 POC 三会控场经验与差异化指标植入技巧',
    },
    2: {
      q: '面对客户 IT 总监与业务部门诉求冲突的汇报现场，你如何当场调整方案呈现重点并推动立项？',
      verify: '观察白板推演逻辑、临场控场与异议化解能力',
    },
    3: {
      q: '你过往是否将个案项目提炼为团队可复用的行业标准方案集或报价选型模板？带来了多少复用转化？',
      verify: '核实知识资产沉淀习惯而非单打独斗倾向',
    },
    4: {
      q: '在给渠道伙伴或新销售做技术赋能实训时，你如何把复杂安全产品浓缩成一线能直接拿去拓客的话术工具包？',
      verify: '考察技术布道意愿与渠道赋能实战经验',
    },
  },
  交付售后: {
    0: {
      q: '请分享一次多厂商设备混合割接的 PMP 项目经历：你在上线前如何界定实施边界、识别高风险点并确保一次终验通过？',
      verify: '核验 KCP 节点把控意识、变更签证习惯与割接回退预案',
    },
    1: {
      q: '遇到客户核心生产网突发断网或勒索病毒告警的紧急排障现场，你前 30 分钟的应急隔离与根因定位SOP是什么？',
      verify: '考察高压场景下的排障条理性与安全应急功底',
    },
    2: {
      q: '当客户在实施期提出超出合同范围的定制需求时，你如何在不伤害客户满意度的前提下守住交付边界？',
      verify: '考察客户期望管理与沟通分寸感',
    },
    3: {
      q: '在日常 400 工单与 MSP 托管巡检中，你如何兼顾 SLA 快速响应，同时顺带识别客户设备过保或性能扩容机会？',
      verify: '验证技服与续费商机反哺的经营意识',
    },
    4: {
      q: '处理完重大疑难故障后，你有哪些沉淀排障手册或带教初级工程师的具体案例？',
      verify: '考察团队知识库贡献度与工程规范性',
    },
  },
  技术开发: {
    0: {
      q: '请介绍一个你独立调研业务一线痛点并封装成通用数字化工具/安全联动插件的案例，上线后节省了多少人工工时？',
      verify: '验证业务理解深度与产品化抽象思维',
    },
    1: {
      q: '在设计高并发告警汇聚网关或多系统（ERP/企微/MSP）集成架构时，你如何保障幂等性、失败重试与接口高可用？',
      verify: '考察系统架构严谨度与异常处理工程质量',
    },
    2: {
      q: '面对交付周期极紧的客户定制大屏或联动接口需求，你如何拆解迭代里程碑并保障零阻塞按期交付？',
      verify: '考察工程排期掌控力与代码质量底线',
    },
    3: {
      q: '请复盘一次你攻克复杂性能瓶颈、内存泄漏或跨平台鉴权难题的过程与量化优化结果。',
      verify: '检验底层技术排障深度与实测数据意识',
    },
    4: {
      q: '在团队协作中，你推动过哪些公共业务组件抽离或自动化构建规范，让后续同类项目开发提速？',
      verify: '考察组件复用意识与工程化视野',
    },
  },
  商务职能: {
    0: {
      q: '在季度末冲刺合同扎堆会签时，你如何兼顾审单时效与收付款条款、维保期限的零差错核验？',
      verify: '考察合同九联履约细节把控能力',
    },
    1: {
      q: '面对跨期开票、分批到货与多笔回款核销的复杂订单，你如何确保业财台账 100% 对齐？',
      verify: '核验业财核算严谨度',
    },
    2: {
      q: '在原厂特价函申请或总代备货紧缺时，你曾通过哪些协调动作帮前线争取到更优折扣或交期？',
      verify: '考察上游原厂与总代供应链资源协调力',
    },
    3: {
      q: '遇到低于公司毛利红线或超长账期的特批单，你会重点核查哪些风控条件再放行用印？',
      verify: '考察商务合规底线与风险预判',
    },
    4: {
      q: '当销售催促紧急发货而流程凭证未齐备时，你如何高效协同各方补齐闭环而不激化内部矛盾？',
      verify: '考察跨部门沟通韧性与服务意识',
    },
  },
};

export function buildCandidateInterviewCopilot(
  cand: HrCandidateRecord,
  mold: HrRolePortraitMold,
  employees: HrEmployeeArchive[]
): CandidateInterviewCopilot {
  const labels = TRACK_DIMENSION_LABELS[cand.track];
  const keys: (keyof CompetencyFiveScores)[] = ['d1', 'd2', 'd3', 'd4', 'd5'];

  const diffs = keys.map((k, idx) => ({
    idx,
    label: labels[idx],
    score: cand.candScores[k],
    benchmark: mold.benchmarkScores[k],
    delta: cand.candScores[k] - mold.benchmarkScores[k],
  }));

  const sortedAsc = [...diffs].sort((a, b) => a.delta - b.delta);
  const sortedDesc = [...diffs].sort((a, b) => b.delta - a.delta);

  const strengths = sortedDesc.slice(0, 2).map((d) => ({
    label: d.label,
    score: d.score,
    delta: d.delta,
  }));

  const gaps = sortedAsc.slice(0, 2).map((d) => ({
    label: d.label,
    score: d.score,
    benchmark: d.benchmark,
    delta: d.delta,
  }));

  const missingVendors = mold.coreVendors.filter((v) => !cand.vendorCerts.includes(v));

  const starQuestions: StarQuestionItem[] = sortedAsc.slice(0, 3).map((d, i) => {
    const tpl = STAR_QUESTION_BANK[cand.track][d.idx] || STAR_QUESTION_BANK['销售序列'][0];
    return {
      id: `${cand.id}-q-${i}`,
      targetDimension: d.label,
      gapLabel: d.delta < 0 ? `低于标杆 ${Math.abs(d.delta)} 分` : '核心验真项',
      question: tpl.q,
      verifyPoints: tpl.verify,
    };
  });

  if (missingVendors.length > 0) {
    starQuestions[starQuestions.length - 1] = {
      id: `${cand.id}-q-vendor`,
      targetDimension: `${missingVendors.slice(0, 2).join('/')} 生态补齐`,
      gapLabel: '缺失目标原厂认证',
      question: `本岗位高频涉及 ${missingVendors.join('、')} 产品线项目，你过往是否有相关实施/选型接触？入职后预计多久可考取对应原厂认证？`,
      verifyPoints: '评估跨品牌快速迁移学习意愿与试用期考证承诺',
    };
  }

  const sameTrackOnJob = employees.filter(
    (e) => e.track === cand.track && e.status !== '已离职'
  );
  const sortedSalaries = sameTrackOnJob
    .map((e) => e.baseMonthlySalary)
    .sort((a, b) => a - b);
  const medianPay = sortedSalaries.length
    ? sortedSalaries[Math.floor(sortedSalaries.length / 2)]
    : 18000;
  const trackMedianK = Math.round(medianPay / 1000);

  const nums = cand.expectedSalaryK.match(/\d+/g)?.map(Number) || [18];
  const expectedMidK =
    nums.length >= 2 ? Math.round((nums[0] + nums[1]) / 2) : nums[0] || 18;

  const matchScore = calcPortraitMatchScore(cand.candScores, mold.benchmarkScores);
  let tag: '性价比优' | '区间合理' | '高于团队中位' = '区间合理';
  let detail = `期望中位约 ${expectedMidK}K，与当前${cand.track}在岗中位（${trackMedianK}K）基本匹配。`;

  if (expectedMidK > trackMedianK + 3) {
    tag = '高于团队中位';
    detail = `期望中位 ${expectedMidK}K 高于同序列中位（${trackMedianK}K），建议二面重点核验其高阶原厂资质或自带资源兑现度。`;
  } else if (matchScore >= 85 && expectedMidK <= trackMedianK) {
    tag = '性价比优';
    detail = `画像契合度 ${matchScore}% 且期望中位（${expectedMidK}K）不高于同序列中位（${trackMedianK}K），建议加快推进锁定 Offer。`;
  }

  return {
    matchScore,
    strengths,
    gaps,
    missingVendors,
    salaryInsight: {
      trackMedianK,
      expectedMidK,
      tag,
      detail,
    },
    starQuestions,
  };
}

export function polishInterviewNotes(
  rawInput: string,
  cand: HrCandidateRecord,
  matchScore: number
): string {
  const clean = rawInput.trim();
  const certPart =
    cand.vendorCerts.length > 0
      ? `持有 ${cand.vendorCerts.join('/')} 原厂资质`
      : '基础行业背景已核实';
  const decision =
    matchScore >= 85
      ? '高度契合标杆画像模具，建议优先推进下一轮/发放 Offer。'
      : matchScore >= 75
      ? '核心能力达标，建议复试重点考察短板维度实操案例。'
      : '与当前岗位标杆画像存在差距，建议谨慎评估或转储备库。';

  if (!clean) {
    return `【综合评估】${cand.workYears}年${cand.track}经验（${cand.lastCompany}），${certPart}，画像契合度 ${matchScore}%。${decision}`;
  }
  return `【面试纪要】${clean.replace(/[。；;]+$/, '')}。【画像结论】${certPart}（契合度 ${matchScore}%），${decision}`;
}

export interface ExpiringCertAlert {
  empId: string;
  empName: string;
  dept: string;
  track: HrRoleTrack;
  cert: EmployeeCertificate;
  daysLeft: number;
  urgency: 'expired' | 'critical' | 'warning';
}

export interface TrackCertGapSummary {
  track: PortraitTrackKey;
  requiredVendors: string[];
  coveredVendors: string[];
  missingVendors: string[];
  holderCount: number;
  teamCount: number;
  recommendAssignee: string;
}

export function auditOrgCredentials(
  employees: HrEmployeeArchive[],
  portraitMolds: Record<PortraitTrackKey, HrRolePortraitMold>,
  baseDateStr = '2026-12-25'
): {
  expiringCerts: ExpiringCertAlert[];
  trackGaps: TrackCertGapSummary[];
} {
  const baseMs = new Date(baseDateStr).getTime();
  const activeEmps = employees.filter((e) => e.status !== '已离职');
  const expiringCerts: ExpiringCertAlert[] = [];

  for (const emp of activeEmps) {
    for (const cert of emp.certificates) {
      if (!cert.expireDate) continue;
      const expMs = new Date(cert.expireDate).getTime();
      if (Number.isNaN(expMs)) continue;
      const daysLeft = Math.ceil((expMs - baseMs) / 86400000);
      if (daysLeft <= 120) {
        expiringCerts.push({
          empId: emp.id,
          empName: emp.name,
          dept: emp.dept,
          track: emp.track,
          cert,
          daysLeft,
          urgency: daysLeft < 0 ? 'expired' : daysLeft <= 30 ? 'critical' : 'warning',
        });
      }
    }
  }
  expiringCerts.sort((a, b) => a.daysLeft - b.daysLeft);

  const tracks: PortraitTrackKey[] = ['销售序列', '售前方案', '交付售后', '技术开发'];
  const trackGaps: TrackCertGapSummary[] = tracks.map((track) => {
    const mold = portraitMolds[track];
    const team = activeEmps.filter((e) => e.track === track);
    const heldVendors = new Set<string>();
    let holderCount = 0;

    for (const member of team) {
      const vCerts = member.certificates.filter((c) => c.category === '原厂认证' && c.vendor);
      if (vCerts.length > 0) holderCount += 1;
      vCerts.forEach((c) => {
        if (c.vendor) heldVendors.add(c.vendor);
      });
    }

    const coveredVendors = mold.coreVendors.filter((v) => heldVendors.has(v));
    const missingVendors = mold.coreVendors.filter((v) => !heldVendors.has(v));
    const leastCertMember =
      [...team].sort(
        (a, b) =>
          a.certificates.filter((c) => c.category === '原厂认证').length -
          b.certificates.filter((c) => c.category === '原厂认证').length
      )[0]?.name || '待指派';

    return {
      track,
      requiredVendors: mold.coreVendors,
      coveredVendors,
      missingVendors,
      holderCount,
      teamCount: team.length,
      recommendAssignee: leastCertMember,
    };
  });

  return { expiringCerts, trackGaps };
}

export interface DiscoveredContributionSuggestion {
  key: string;
  empId: string;
  empName: string;
  track: HrRoleTrack;
  dimension: string;
  title: string;
  metricText: string;
  points: number;
  sourceLabel: string;
}

export function discoverOaContributions(params: {
  employees: HrEmployeeArchive[];
  customers: CustomerRecord[];
  channels: ChannelPartnerRecord[];
  projects: ProjectRecord[];
  salesContracts: HubRow[];
  deliveries: HubRow[];
  getLiveOaMetrics: (emp: HrEmployeeArchive) => EmployeeLiveOaMetrics;
  dismissedKeys: string[];
}): DiscoveredContributionSuggestion[] {
  const {
    employees,
    customers,
    channels,
    projects,
    salesContracts,
    deliveries,
    getLiveOaMetrics,
    dismissedKeys,
  } = params;
  const dismissed = new Set(dismissedKeys);
  const suggestions: DiscoveredContributionSuggestion[] = [];

  for (const emp of employees) {
    if (emp.status === '已离职') continue;
    const live = getLiveOaMetrics(emp);
    const existingTitles = emp.contributions.map((c) => c.title);

    if (emp.track === '销售序列') {
      const starClients = customers.filter(
        (c) =>
          c.salesOwner === emp.name &&
          (c.tier === '明星客户' || c.tier === '金牛客户')
      );
      const empChannels = channels.filter((ch) => ch.owner === emp.name);
      if (starClients.length > 0 && emp.contributions.length < 3) {
        const key = `auto-sales-ka-${emp.id}`;
        const title = `深耕 ${starClients[0].shortName || starClients[0].name} 等 ${starClients.length} 家核心客户产值转化`;
        if (!dismissed.has(key) && !existingTitles.includes(title)) {
          suggestions.push({
            key,
            empId: emp.id,
            empName: emp.name,
            track: emp.track,
            dimension: '新开客户',
            title,
            metricText:
              live.signedWan > 0
                ? `关联签约 ¥${live.signedWan} 万 · 在跟项目 ${live.projectCount} 个`
                : `推进高价值商机立项 ${live.projectCount} 个`,
            points: 22,
            sourceLabel: '客户档案与销售合同实绩',
          });
        }
      }
      if (empChannels.length > 0 && !emp.contributions.some((c) => c.dimension === '新开渠道')) {
        const key = `auto-sales-ch-${emp.id}`;
        const title = `激活「${empChannels[0].name}」渠道协同报备与客户覆盖`;
        if (!dismissed.has(key) && !existingTitles.includes(title)) {
          suggestions.push({
            key,
            empId: emp.id,
            empName: emp.name,
            track: emp.track,
            dimension: '新开渠道',
            title,
            metricText: `活跃渠道 ${empChannels.length} 家 · 覆盖客户 ${empChannels[0].activeCustomers} 家`,
            points: 18,
            sourceLabel: '渠道经营台账',
          });
        }
      }
    } else if (emp.track === '售前方案') {
      const prePrjs = projects.filter((p) => p.preSalesOwner === emp.name);
      const approvedCnt = prePrjs.filter((p) => p.techApproved || p.projectStatus === '签约').length;
      if (prePrjs.length > 0 && emp.contributions.length < 3) {
        const key = `auto-pre-poc-${emp.id}`;
        const samplePrj = prePrjs[0];
        const title = `主导「${samplePrj.name}」等 ${prePrjs.length} 个重点项目技术方案与 POC 攻坚`;
        if (!dismissed.has(key) && !existingTitles.includes(title)) {
          suggestions.push({
            key,
            empId: emp.id,
            empName: emp.name,
            track: emp.track,
            dimension: 'POC攻坚突破',
            title,
            metricText: `支撑商机 ${prePrjs.length} 项（技术认可/赢单 ${Math.max(1, approvedCnt)} 项）`,
            points: 24,
            sourceLabel: '售前项目与 POC 记录',
          });
        }
      }
    } else if (emp.track === '交付售后') {
      const empDeliv = deliveries.filter(
        (d) => d.owner === emp.name || d.pmpTechOwner === emp.name
      );
      if ((empDeliv.length > 0 || live.ticketCount > 0) && emp.contributions.length < 3) {
        const key = `auto-deliv-pmp-${emp.id}`;
        const title =
          empDeliv.length > 0
            ? `高质量推进「${empDeliv[0].title}」等 ${empDeliv.length} 单 PMP 标准交付与驻场保障`
            : `高效闭环 400 与 MSP 技术服务工单 ${live.ticketCount} 单`;
        if (!dismissed.has(key) && !existingTitles.includes(title)) {
          suggestions.push({
            key,
            empId: emp.id,
            empName: emp.name,
            track: emp.track,
            dimension: 'PMP复杂交付攻坚',
            title,
            metricText: `PMP 交付 ${live.deliveryCount} 单 · 技服工单 ${live.ticketCount} 单 · 现场 ${live.onsiteDays} 人天`,
            points: 20,
            sourceLabel: '项目交付与 400/MSP 工单',
          });
        }
      }
    } else if (emp.track === '商务职能') {
      if (salesContracts.length > 0 && emp.contributions.length < 2) {
        const key = `auto-biz-contract-${emp.id}`;
        const title = `保障年末 ${salesContracts.length} 份销售合同制式审核、采购锁价与回款核销零差错`;
        if (!dismissed.has(key) && !existingTitles.includes(title)) {
          suggestions.push({
            key,
            empId: emp.id,
            empName: emp.name,
            track: emp.track,
            dimension: '合同风控零差错',
            title,
            metricText: `纳管销售合同 ${salesContracts.length} 份 · 履约风控闭环`,
            points: 18,
            sourceLabel: '商务合同履约台账',
          });
        }
      }
    }
  }

  return suggestions;
}

export interface PerfCalibrationAnalysis {
  recommendedScore: number;
  recommendedGrade: HrPerformanceGrade;
  evidenceSummary: string;
  draftNote: string;
  biasWarning: {
    tone: 'amber' | 'rose' | 'info';
    title: string;
    detail: string;
  } | null;
}

function scoreToGrade(score: number): HrPerformanceGrade {
  if (score >= 93) return 'S';
  if (score >= 87) return 'A';
  if (score >= 80) return 'B+';
  if (score >= 72) return 'B';
  return 'C';
}

export function analyzePerfCalibration(
  emp: HrEmployeeArchive,
  draftGrade: HrPerformanceGrade,
  draftScore: number,
  activeEmployees: HrEmployeeArchive[],
  live: EmployeeLiveOaMetrics
): PerfCalibrationAnalysis {
  let bizBonus = 0;
  let evidenceSummary = '';

  if (emp.track === '销售序列') {
    bizBonus = Math.min(8, Math.round(live.clientCount * 0.8 + live.channelCount * 1.5 + live.projectCount * 0.7));
    evidenceSummary = `管辖客户 ${live.clientCount} 家、渠道 ${live.channelCount} 家、推进项目 ${live.projectCount} 个` +
      (live.signedWan > 0 ? `，签约实绩 ¥${live.signedWan} 万` : '') +
      `，累计贡献值 +${live.contributionPoints}`;
  } else if (emp.track === '售前方案') {
    const cnt = live.presalesProjects || live.projectCount;
    bizBonus = Math.min(8, Math.round(cnt * 1.2 + emp.contributions.length * 2));
    evidenceSummary = `方案支撑项目 ${cnt} 个、专项方案/赋能沉淀 ${emp.contributions.length} 项，贡献值 +${live.contributionPoints}`;
  } else if (emp.track === '交付售后') {
    bizBonus = Math.min(8, Math.round((live.deliveryCount + live.ticketCount) * 0.9 + live.onsiteDays * 0.25));
    evidenceSummary = `PMP 交付 ${live.deliveryCount} 单、400/MSP 工单 ${live.ticketCount} 单、客户现场 ${live.onsiteDays} 人天，贡献值 +${live.contributionPoints}`;
  } else {
    bizBonus = Math.min(8, emp.contributions.length * 3);
    evidenceSummary = `年度专项贡献 ${emp.contributions.length} 项（+${live.contributionPoints} 贡献值），能力综合 ${live.competencyComposite} 分`;
  }

  const rawRef = Math.round((live.competencyComposite * 0.72 + 78 * 0.28 + bizBonus * 0.6) * 10) / 10;
  const recommendedScore = Math.min(97, Math.max(68, Number(rawRef.toFixed(1))));
  const recommendedGrade = scoreToGrade(recommendedScore);

  const topContrib = emp.contributions[0];
  const draftNote =
    `2026 年度${evidenceSummary}；五维能力综合 ${live.competencyComposite} 分` +
    (topContrib ? `，其中「${topContrib.title}」成效显著（${topContrib.metricText}）` : '') +
    `，核定年度绩效为 ${draftGrade} 级（${draftScore.toFixed(1)} 分）。`;

  let biasWarning: PerfCalibrationAnalysis['biasWarning'] = null;
  const gradeOrder: Record<HrPerformanceGrade, number> = { S: 5, A: 4, 'B+': 3, B: 2, C: 1 };
  const gradeGap = gradeOrder[draftGrade] - gradeOrder[recommendedGrade];

  const deptPeers = activeEmployees.filter((e) => e.dept === emp.dept);
  const deptHighCount = deptPeers.filter((e) => {
    const g = e.id === emp.id ? draftGrade : e.currentPerfGrade;
    return g === 'S' || g === 'A';
  }).length;
  const deptHighPct = Math.round((deptHighCount / Math.max(1, deptPeers.length)) * 100);

  if (draftScore - recommendedScore >= 6.5 || gradeGap >= 2) {
    biasWarning = {
      tone: 'amber',
      title: '高评背离提示',
      detail: `当前拟评 ${draftGrade}（${draftScore}分）明显高于业务实绩参考值（${recommendedGrade} · ${recommendedScore}分），建议补充关键破局事迹或下调校准。`,
    };
  } else if (recommendedScore - draftScore >= 6.5 || gradeGap <= -2) {
    biasWarning = {
      tone: 'rose',
      title: '低评压分提示',
      detail: `该员工实绩与能力参考达 ${recommendedGrade}（${recommendedScore}分），当前拟评偏低，请核实是否存在重大合规扣分项。`,
    };
  } else if (
    (draftGrade === 'S' && draftScore < 91) ||
    (draftGrade === 'A' && (draftScore < 85 || draftScore >= 94)) ||
    (draftGrade === 'B+' && (draftScore < 78 || draftScore >= 88))
  ) {
    biasWarning = {
      tone: 'amber',
      title: '等级与分数区间错位',
      detail: `拟评 ${draftGrade} 级与得分 ${draftScore} 分不匹配（建议 S≥93、A 87~92.5、B+ 80~86.5）。`,
    };
  } else if (deptPeers.length >= 2 && deptHighPct > 75 && (draftGrade === 'S' || draftGrade === 'A')) {
    biasWarning = {
      tone: 'info',
      title: '部门绩优比例偏宽',
      detail: `「${emp.dept}」当前 S/A 占比达 ${deptHighPct}%（公司建议 ≤50%），拉通校准时请留意跨部门公平性。`,
    };
  }

  return {
    recommendedScore,
    recommendedGrade,
    evidenceSummary,
    draftNote,
    biasWarning,
  };
}

export function recommendCompetencyAssessment(
  emp: HrEmployeeArchive,
  live: EmployeeLiveOaMetrics,
  moldBench: CompetencyFiveScores
): {
  suggestedScores: CompetencyFiveScores;
  suggestedAction: HrEmployeeArchive['developmentAction'];
  draftNote: string;
  anchorHints: string[];
} {
  const vCertCnt = emp.certificates.filter((c) => c.category === '原厂认证').length;
  const clamp = (n: number) => Math.min(97, Math.max(66, Math.round(n)));

  let s: CompetencyFiveScores;
  if (emp.track === '销售序列') {
    s = {
      d1: clamp(80 + Math.min(15, live.signedWan / 25 + live.projectCount * 1.4)),
      d2: clamp(74 + live.channelCount * 6 + (emp.contributions.some((c) => c.dimension.includes('渠道')) ? 5 : 0)),
      d3: clamp(78 + live.clientCount * 2.5 + (emp.contributions.some((c) => c.dimension.includes('客户')) ? 5 : 0)),
      d4: clamp(78 + live.projectCount * 2.2),
      d5: clamp(80 + vCertCnt * 3 + Math.min(8, live.onsiteDays * 0.4)),
    };
  } else if (emp.track === '售前方案') {
    const preCnt = live.presalesProjects || live.projectCount;
    s = {
      d1: clamp(82 + vCertCnt * 3.2 + emp.contributions.length * 2),
      d2: clamp(81 + preCnt * 2.2),
      d3: clamp(80 + Math.min(12, live.onsiteDays * 0.9 + preCnt * 1.2)),
      d4: clamp(78 + emp.contributions.length * 5),
      d5: clamp(77 + (emp.contributions.some((c) => c.dimension.includes('渠道') || c.title.includes('赋能')) ? 11 : 4)),
    };
  } else if (emp.track === '交付售后') {
    s = {
      d1: clamp(82 + live.deliveryCount * 2.8 + (emp.certificates.some((c) => /PMP/i.test(c.name)) ? 5 : 0)),
      d2: clamp(83 + vCertCnt * 3.5 + live.ticketCount * 1.2),
      d3: clamp(84 + Math.min(10, live.onsiteDays * 0.5)),
      d4: clamp(82 + live.ticketCount * 1.8),
      d5: clamp(76 + emp.contributions.length * 5.5),
    };
  } else {
    s = {
      d1: clamp(Math.max(emp.competencyScores.d1, moldBench.d1 - 2 + vCertCnt * 2)),
      d2: clamp(Math.max(emp.competencyScores.d2, moldBench.d2 - 2 + emp.contributions.length * 2)),
      d3: clamp(Math.max(emp.competencyScores.d3, 84 + emp.contributions.length * 3)),
      d4: clamp(Math.max(emp.competencyScores.d4, 84 + vCertCnt * 2.5)),
      d5: clamp(Math.max(emp.competencyScores.d5, 82 + emp.contributions.length * 3)),
    };
  }

  const avg = calcAvgCompetency(s);
  const labels = TRACK_DIMENSION_LABELS[emp.track];
  const keys: (keyof CompetencyFiveScores)[] = ['d1', 'd2', 'd3', 'd4', 'd5'];
  const bestIdx = keys.reduce((bi, k, i) => (s[k] > s[keys[bi]] ? i : bi), 0);
  const weakIdx = keys.reduce((wi, k, i) => (s[k] < s[keys[wi]] ? i : wi), 0);

  const suggestedAction: HrEmployeeArchive['developmentAction'] =
    avg >= 90 && (emp.currentPerfGrade === 'S' || emp.currentPerfGrade === 'A')
      ? '晋升选拔'
      : avg >= 86
      ? '核心激励保留'
      : avg >= 80
      ? '高潜导师带教'
      : '专项能力辅导';

  const draftNote =
    `基于 OA 实绩与在档 ${vCertCnt} 项原厂资质锚定：「${labels[bestIdx]}」表现突出（${s[keys[bestIdx]]}分），` +
    (s[keys[weakIdx]] < moldBench[keys[weakIdx]]
      ? `「${labels[weakIdx]}」距标杆尚有 ${moldBench[keys[weakIdx]] - s[keys[weakIdx]]} 分提升空间，建议纳入${suggestedAction}。`
      : `五维均达标杆要求，建议纳入${suggestedAction}。`);

  return {
    suggestedScores: s,
    suggestedAction,
    draftNote,
    anchorHints: [
      `优势锚点：${labels[bestIdx]} ${s[keys[bestIdx]]} 分`,
      `关注提升：${labels[weakIdx]}（标杆 ${moldBench[keys[weakIdx]]} 分）`,
      `原厂认证加成：在档 ${vCertCnt} 项 · 贡献 +${live.contributionPoints}`,
    ],
  };
}

export interface ProbationReadinessReport {
  readyPct: number;
  allPassed: boolean;
  checks: { label: string; detail: string; passed: boolean }[];
  draftOpinion: string;
}

export function evaluateProbationReadiness(
  emp: HrEmployeeArchive,
  attendance: HrAttendanceSummary | undefined,
  live: EmployeeLiveOaMetrics,
  portraitMolds: Record<PortraitTrackKey, HrRolePortraitMold>
): ProbationReadinessReport {
  const moldKey: PortraitTrackKey = emp.track === '商务职能' ? '销售序列' : emp.track;
  const matchPct = calcPortraitMatchScore(
    emp.competencyScores,
    portraitMolds[moldKey].benchmarkScores
  );
  const vCertCnt = emp.certificates.filter((c) => c.category !== '学历学位').length;

  const hasBizOutput =
    live.projectCount > 0 ||
    live.presalesProjects > 0 ||
    live.deliveryCount > 0 ||
    live.ticketCount > 0 ||
    emp.contributions.length > 0;

  const bizDetail =
    emp.track === '销售序列'
      ? `关联客户 ${live.clientCount} 家 · 立项 ${live.projectCount} 个`
      : emp.track === '售前方案'
      ? `支撑项目 ${live.presalesProjects || live.projectCount} 个 · 贡献 ${emp.contributions.length} 项`
      : emp.track === '交付售后'
      ? `承接交付/工单 ${live.deliveryCount + live.ticketCount} 单`
      : `完成岗位专项产出 ${Math.max(1, emp.contributions.length)} 项`;

  const attPassed = !attendance || attendance.lateCount <= 1;
  const attDetail = attendance
    ? `实出勤 ${attendance.actualDays}/${attendance.shouldDays} 天 · 迟到 ${attendance.lateCount} 次`
    : '考勤无异常 · 日报按期提交';

  const checks = [
    {
      label: '制度培训与专业资质核验',
      detail: vCertCnt > 0 ? `在档专业/原厂认证 ${vCertCnt} 项，保密测验达标` : '已完成入职培训与学历核验',
      passed: true,
    },
    {
      label: '《试用期目标任务书》业务实绩',
      detail: bizDetail,
      passed: hasBizOutput || emp.currentPerfScore >= 82,
    },
    {
      label: '考勤纪律与工作日报合规',
      detail: attDetail,
      passed: attPassed,
    },
    {
      label: '岗位人才画像胜任度评定',
      detail: `画像契合度 ${matchPct}% · 当前评定 ${emp.currentPerfGrade} 级`,
      passed: matchPct >= 78,
    },
  ];

  const passedCnt = checks.filter((c) => c.passed).length;
  const readyPct = Math.round((passedCnt / checks.length) * 100);
  const allPassed = passedCnt === checks.length;

  const draftOpinion =
    `${emp.name}自 ${emp.joinDate} 入职以来，快速融入铁三角协同节奏（${bizDetail}），` +
    `岗位标杆画像契合度达 ${matchPct}%，考勤与日报合规，综合评定达到正式岗位胜任标准，同意按期办理转正。`;

  return {
    readyPct,
    allPassed,
    checks,
    draftOpinion,
  };
}

export function generatePromotionDraft(
  emp: HrEmployeeArchive,
  live: EmployeeLiveOaMetrics
): { nextTitle: string; draftDetail: string } {
  let nextTitle = emp.title;
  if (!/首席|总监|专家/.test(emp.title)) {
    if (emp.title.startsWith('高级')) {
      nextTitle = emp.title.replace('高级', '资深');
    } else {
      nextTitle = `高级${emp.title}`;
    }
  }
  const draftDetail =
    `2026 年度绩效获评 ${emp.currentPerfGrade} 级（${emp.currentPerfScore.toFixed(1)}分），` +
    `综合能力与贡献达 ${live.competencyComposite} 分（累计贡献值 +${live.contributionPoints}），` +
    `符合更高职级能力模具要求，核准晋升为「${nextTitle}」。`;

  return { nextTitle, draftDetail };
}

export interface LeaveConflictHint {
  level: 'warn' | 'care' | 'ok';
  tag: string;
  detail: string;
}

export function evaluateLeaveConflictAndLoad(
  req: HrLeaveRequest,
  attendanceList: HrAttendanceSummary[],
  deliveries: HubRow[],
  projects: ProjectRecord[],
  onsiteDays: number
): LeaveConflictHint {
  const att = attendanceList.find((a) => a.empName === req.empName);
  const activeDeliv = deliveries.filter(
    (d) =>
      (d.owner === req.empName || d.pmpTechOwner === req.empName) &&
      d.status !== '已终验' &&
      d.status !== '已完成'
  );
  const keyPrjs = projects.filter(
    (p) =>
      (p.salesOwner === req.empName || p.preSalesOwner === req.empName) &&
      p.projectStatus === '跟单中' &&
      (p.winStatus === '必签' || p.isKeyProject)
  );

  if (req.type === '周末重保加班' || req.type === '客户现场驻场') {
    const ot = att?.overtimeHours || 0;
    if (ot >= 20 || onsiteDays >= 12) {
      return {
        level: 'care',
        tag: '高负荷预警 · 建议安排调休',
        detail: `本月已累计重保加班 ${ot}h、现场外勤 ${onsiteDays} 天，审批通过后建议协调下周错峰调休。`,
      };
    }
    return {
      level: 'ok',
      tag: '关联业务核验正常',
      detail:
        activeDeliv.length > 0
          ? `对应在途交付「${activeDeliv[0].title}」现场支撑`
          : '外勤与重保时段无排期冲突',
    };
  }

  if (activeDeliv.length > 0) {
    return {
      level: 'warn',
      tag: `在途交付排期提醒 (${activeDeliv.length}单)`,
      detail: `名下有进行中交付「${activeDeliv[0].title}」，批假前请确认现场备岗交接人。`,
    };
  }
  if (keyPrjs.length > 0 && req.days >= 2) {
    return {
      level: 'warn',
      tag: '必签项目跟进提醒',
      detail: `关联重点冲刺项目「${keyPrjs[0].name}」，请确认休假期间客户对接A/B角。`,
    };
  }

  return {
    level: 'ok',
    tag: '排期无冲突',
    detail: att ? `剩余年假 ${att.annualLeaveLeft} 天，当前无阻塞交付任务` : '排期核验正常',
  };
}

export interface MeritAndRetentionPlan {
  empId: string;
  empName: string;
  track: HrRoleTrack;
  currentSalary: number;
  trackMedianSalary: number;
  compaRatioPct: number;
  bandLabel: '偏低分位' | '中位区间' | '高位区间';
  retentionLevel: '重点保留' | '持续关注' | '状态稳健';
  riskReasons: string[];
  suggestedMinPct: number;
  suggestedMaxPct: number;
  suggestedSalary: number;
  suggestedHonor: string;
  draftReason: string;
}

export function computeRetentionAndMeritPlan(
  emp: HrEmployeeArchive,
  activeEmployees: HrEmployeeArchive[],
  salaryHonorLogs: HrSalaryHonorLog[],
  attendanceList: HrAttendanceSummary[],
  live: EmployeeLiveOaMetrics,
  changeType: '年度调薪' | '晋升调薪' | '荣誉表彰' = '年度调薪'
): MeritAndRetentionPlan {
  const peers = activeEmployees.filter((e) => e.track === emp.track);
  const sortedPay = peers.map((e) => e.baseMonthlySalary).sort((a, b) => a - b);
  const trackMedianSalary = sortedPay.length
    ? sortedPay[Math.floor(sortedPay.length / 2)]
    : emp.baseMonthlySalary;

  const compaRatioPct = Math.round(
    (emp.baseMonthlySalary / Math.max(1, trackMedianSalary)) * 100
  );
  const bandLabel: MeritAndRetentionPlan['bandLabel'] =
    compaRatioPct < 92 ? '偏低分位' : compaRatioPct > 110 ? '高位区间' : '中位区间';

  const att = attendanceList.find((a) => a.empId === emp.id || a.empName === emp.name);
  const hadRaiseInLog = salaryHonorLogs.some(
    (l) => l.empId === emp.id && l.changeType !== '荣誉表彰'
  );
  const isHighPerf = emp.currentPerfGrade === 'S' || emp.currentPerfGrade === 'A';
  const heavyLoad = (att?.overtimeHours || 0) >= 20 || live.onsiteDays >= 13;

  const riskReasons: string[] = [];
  if (isHighPerf && compaRatioPct < 96) {
    riskReasons.push(`绩效 ${emp.currentPerfGrade} 级但薪资处同序列 ${compaRatioPct}% 分位`);
  }
  if (heavyLoad) {
    riskReasons.push(`本月高强度驻场 ${live.onsiteDays} 天 / 重保加班 ${att?.overtimeHours || 0}h`);
  }
  if (isHighPerf && !hadRaiseInLog) {
    riskReasons.push('本周期尚未落地正式调薪激励');
  }
  if (emp.certificates.filter((c) => c.category === '原厂认证').length >= 2 && compaRatioPct < 100) {
    riskReasons.push('持有多项稀缺原厂认证，外部市场挖猎风险较高');
  }

  const retentionLevel: MeritAndRetentionPlan['retentionLevel'] =
    isHighPerf && (compaRatioPct < 96 || (!hadRaiseInLog && heavyLoad))
      ? '重点保留'
      : riskReasons.length >= 1
      ? '持续关注'
      : '状态稳健';

  let baseMin =
    emp.currentPerfGrade === 'S'
      ? 10
      : emp.currentPerfGrade === 'A'
      ? 7
      : emp.currentPerfGrade === 'B+'
      ? 4
      : 0;
  if (compaRatioPct < 92 && baseMin > 0) baseMin += 2;
  if (compaRatioPct > 112) baseMin = Math.max(3, baseMin - 2);
  if (changeType === '晋升调薪') baseMin += 3;

  const suggestedMinPct = baseMin;
  const suggestedMaxPct = baseMin > 0 ? baseMin + 3 : 2;
  const midPct = (suggestedMinPct + suggestedMaxPct) / 2;
  const rawAfter = emp.baseMonthlySalary * (1 + midPct / 100);
  const suggestedSalary = Math.round(rawAfter / 100) * 100;

  const suggestedHonor =
    emp.track === '销售序列'
      ? '年度核心客户与渠道破局先锋'
      : emp.track === '售前方案'
      ? '金牌解决方案架构标兵'
      : emp.track === '交付售后'
      ? 'PMP 高质量交付与重保先锋'
      : emp.track === '技术开发'
      ? '年度数字化产品方案创新奖'
      : '年度业财履约零差错标兵';

  const topContrib = emp.contributions[0];
  const draftReason =
    `2026 年度绩效获评 ${emp.currentPerfGrade} 级（${emp.currentPerfScore.toFixed(1)}分），` +
    `能力与贡献综合 ${live.competencyComposite} 分（同序列薪酬比较率 ${compaRatioPct}%）` +
    (topContrib ? `，主导「${topContrib.title}」（${topContrib.metricText}）` : '') +
    (changeType === '荣誉表彰'
      ? `，特授予「${suggestedHonor}」予以表彰。`
      : `，结合高潜骨干保留策略上调基本薪资至 ¥${suggestedSalary.toLocaleString()}/月。`);

  return {
    empId: emp.id,
    empName: emp.name,
    track: emp.track,
    currentSalary: emp.baseMonthlySalary,
    trackMedianSalary,
    compaRatioPct,
    bandLabel,
    retentionLevel,
    riskReasons,
    suggestedMinPct,
    suggestedMaxPct,
    suggestedSalary,
    suggestedHonor,
    draftReason,
  };
}

export function buildEmployeeIdpSuggestion(
  emp: HrEmployeeArchive,
  allEmployees: HrEmployeeArchive[],
  portraitMolds: Record<PortraitTrackKey, HrRolePortraitMold>,
  live: EmployeeLiveOaMetrics,
  todayStr = '2026-12-25'
): EmployeeIdpPlan {
  if (emp.idpPlan) return emp.idpPlan;

  const moldKey: PortraitTrackKey = emp.track === '商务职能' ? '销售序列' : emp.track;
  const mold = portraitMolds[moldKey];
  const labels = TRACK_DIMENSION_LABELS[emp.track];
  const keys: (keyof CompetencyFiveScores)[] = ['d1', 'd2', 'd3', 'd4', 'd5'];

  const sortedGaps = keys
    .map((k, idx) => ({
      label: labels[idx],
      gap: mold.benchmarkScores[k] - emp.competencyScores[k],
    }))
    .sort((a, b) => b.gap - a.gap);

  const focusDimensions = sortedGaps.slice(0, 2).map((g) => g.label);

  const mentorCand = allEmployees
    .filter(
      (m) =>
        m.id !== emp.id &&
        m.status === '在职' &&
        (m.track === emp.track || (emp.track === '商务职能' && m.level.startsWith('M')))
    )
    .sort((a, b) => b.currentPerfScore - a.currentPerfScore)[0];

  const mentorName = mentorCand?.name || '李嘉豪';
  const mentorTitle = mentorCand?.title || '首席解决方案架构师';

  const heldVendors = new Set(
    emp.certificates.filter((c) => c.vendor).map((c) => c.vendor!)
  );
  const missingVendor = mold.coreVendors.find((v) => !heldVendors.has(v)) || mold.coreVendors[0] || '华为';
  const matchedReqCert =
    mold.requiredCerts.find((rc) => rc.includes(missingVendor)) ||
    mold.requiredCerts[0] ||
    `${missingVendor} 高级专业认证`;

  const day30 =
    emp.track === '销售序列'
      ? `与导师${mentorName}结对拆解 2 家目标制造业金牛客户决策链，输出首月渠道联合拜访清单`
      : emp.track === '售前方案'
      ? `跟随${mentorName}参与 2 场重点项目价值 POC 评审会，完成「${focusDimensions[0]}」标准话术演练`
      : emp.track === '交付售后'
      ? `对照 PMP 7 步交付清单复盘近期 ${Math.max(1, live.deliveryCount)} 个在途项目风险卡点，完善应急割接预案`
      : `对齐团队核心架构规范，围绕「${focusDimensions[0]}」制定专项技术突破与组件封装计划`;

  const day60 = `报名备考并取得「${matchedReqCert}」，独立承担 1 项跨部门铁三角实战攻坚任务`;

  const day90 =
    `沉淀 1 份可复用的${emp.track}实战案例/SOP 入库，推动「${focusDimensions.join('、')}」评分提升至标杆线以上`;

  return {
    mentorName,
    mentorTitle,
    focusDimensions,
    targetCert: matchedReqCert,
    targetVendor: missingVendor,
    milestones: {
      day30,
      day60,
      day90,
    },
    updatedAt: todayStr,
  };
}

export interface SuccessProfileMiningResult {
  track: PortraitTrackKey;
  starNames: string[];
  recommendedScores: CompetencyFiveScores;
  dimensionDiffs: {
    label: string;
    currentBench: number;
    starAvg: number;
    recommended: number;
    delta: number;
  }[];
  topStarVendors: string[];
  newVendorsToInclude: string[];
  insightSummary: string;
}

export function mineSuccessProfileFromStars(
  track: PortraitTrackKey,
  employees: HrEmployeeArchive[],
  currentMold: HrRolePortraitMold
): SuccessProfileMiningResult {
  const trackActive = employees.filter((e) => e.track === track && e.status !== '已离职');
  const stars = trackActive.filter(
    (e) => e.currentPerfGrade === 'S' || e.currentPerfGrade === 'A'
  );
  const samplePool = stars.length > 0 ? stars : trackActive;

  const keys: (keyof CompetencyFiveScores)[] = ['d1', 'd2', 'd3', 'd4', 'd5'];
  const recommendedScores: CompetencyFiveScores = { ...currentMold.benchmarkScores };

  const dimensionDiffs = keys.map((k, idx) => {
    const avg = samplePool.length
      ? Math.round(
          samplePool.reduce((s, e) => s + e.competencyScores[k], 0) / samplePool.length
        )
      : currentMold.benchmarkScores[k];
    const rec = Math.min(96, Math.max(80, Math.round(avg * 0.65 + currentMold.benchmarkScores[k] * 0.35)));
    recommendedScores[k] = rec;
    return {
      label: currentMold.dimensionLabels[idx],
      currentBench: currentMold.benchmarkScores[k],
      starAvg: avg,
      recommended: rec,
      delta: rec - currentMold.benchmarkScores[k],
    };
  });

  const vendorFreq = new Map<string, number>();
  for (const st of samplePool) {
    for (const c of st.certificates) {
      if (c.category === '原厂认证' && c.vendor) {
        vendorFreq.set(c.vendor, (vendorFreq.get(c.vendor) || 0) + 1);
      }
    }
  }
  const topStarVendors = [...vendorFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([v]) => v);

  const newVendorsToInclude = topStarVendors.filter(
    (v) => !currentMold.coreVendors.includes(v)
  );

  const starNames = samplePool.map((e) => e.name);
  const raisedDims = dimensionDiffs.filter((d) => d.delta > 0).map((d) => d.label);

  const insightSummary =
    `聚合本序列高绩效标杆（${starNames.join('、')}）实测特征：` +
    (raisedDims.length > 0
      ? `标杆群体在「${raisedDims.join('、')}」显著高于现行模具基准；`
      : '现行五维基准与高绩效群体分布基本吻合；') +
    (newVendorsToInclude.length > 0
      ? `且高频持有 ${newVendorsToInclude.join('、')} 原厂认证，建议一并纳入选才优先资质。`
      : `核心原厂认证聚焦于 ${topStarVendors.join('、')}。`);

  return {
    track,
    starNames,
    recommendedScores,
    dimensionDiffs,
    topStarVendors,
    newVendorsToInclude,
    insightSummary,
  };
}

/* ============================================================================
 * 跨系统五大差异化卖点引擎（销售铁三角 · 原厂保级 · 交付派工 · 离职接棒 · 人效 ROI）
 * ========================================================================== */

function normalizeVendorBrand(b?: string): string {
  if (!b) return '';
  if (b === 'IPG' || /ip-?guard/i.test(b)) return 'IP-guard';
  if (/h3c|新华三/i.test(b)) return '华三';
  return b;
}

export interface IronTriangleMemberRec {
  empId: string;
  name: string;
  title: string;
  hasBrandCert: boolean;
  loadLabel: string;
  reason: string;
}

export function recommendIronTriangleTeam(params: {
  brand: string;
  employees: HrEmployeeArchive[];
  attendanceList: HrAttendanceSummary[];
  projects: ProjectRecord[];
  deliveries: HubRow[];
}): {
  preSales: IronTriangleMemberRec | null;
  delivery: IronTriangleMemberRec | null;
} {
  const { brand, employees, attendanceList, projects, deliveries } = params;
  const targetBrand = normalizeVendorBrand(brand);
  const activeEmps = employees.filter((e) => e.status !== '已离职');

  const prePool = activeEmps
    .filter((e) => e.track === '售前方案')
    .map((e) => {
      const hasBrandCert = e.certificates.some(
        (c) => normalizeVendorBrand(c.vendor) === targetBrand
      );
      const inFlight = projects.filter(
        (p) => p.preSalesOwner === e.name && p.projectStatus === '跟单中'
      ).length;
      const ot = attendanceList.find((a) => a.empId === e.id || a.empName === e.name)?.overtimeHours || 0;
      const score =
        (hasBrandCert ? 20 : 0) +
        e.competencyScores.d1 * 0.45 +
        e.competencyScores.d2 * 0.35 -
        inFlight * 2.5 -
        (ot >= 24 ? 8 : 0);
      return {
        emp: e,
        hasBrandCert,
        inFlight,
        ot,
        score,
      };
    })
    .sort((a, b) => b.score - a.score);

  const delivPool = activeEmps
    .filter((e) => e.track === '交付售后')
    .map((e) => {
      const hasBrandCert = e.certificates.some(
        (c) => normalizeVendorBrand(c.vendor) === targetBrand
      );
      const hasPmp = e.certificates.some((c) => /PMP/i.test(c.name));
      const inFlight = deliveries.filter(
        (d) =>
          (d.owner === e.name || d.pmpTechOwner === e.name) &&
          d.status !== '完成' &&
          d.status !== '已完成'
      ).length;
      const ot = attendanceList.find((a) => a.empId === e.id || a.empName === e.name)?.overtimeHours || 0;
      const score =
        (hasBrandCert ? 18 : 0) +
        (hasPmp ? 10 : 0) +
        e.competencyScores.d1 * 0.4 +
        e.competencyScores.d2 * 0.4 -
        inFlight * 3 -
        (ot >= 22 ? 11 : 0);
      return {
        emp: e,
        hasBrandCert,
        hasPmp,
        inFlight,
        ot,
        score,
      };
    })
    .sort((a, b) => b.score - a.score);

  const bestPre = prePool[0];
  const bestDel = delivPool[0];

  return {
    preSales: bestPre
      ? {
          empId: bestPre.emp.id,
          name: bestPre.emp.name,
          title: bestPre.emp.title,
          hasBrandCert: bestPre.hasBrandCert,
          loadLabel: `在跟 ${bestPre.inFlight} 单`,
          reason: `${bestPre.hasBrandCert ? `持${targetBrand}认证 · ` : ''}方案力 ${bestPre.emp.competencyScores.d1}分 · 在跟 ${bestPre.inFlight} 单`,
        }
      : null,
    delivery: bestDel
      ? {
          empId: bestDel.emp.id,
          name: bestDel.emp.name,
          title: bestDel.emp.title,
          hasBrandCert: bestDel.hasBrandCert,
          loadLabel: bestDel.ot >= 22 ? `重保 ${bestDel.ot}h` : `在途 ${bestDel.inFlight} 单`,
          reason: `${
            bestDel.hasBrandCert
              ? `持${targetBrand}认证`
              : bestDel.hasPmp
              ? '持 PMP 认证'
              : '实施经验丰富'
          } · ${bestDel.ot >= 22 ? '高负荷关注' : '负荷均衡'}`,
        }
      : null,
  };
}

export interface TechDispatchCandidate {
  empId: string;
  name: string;
  title: string;
  matchedCertText: string;
  loadText: string;
  isHeavyLoad: boolean;
  score: number;
}

export function recommendDeliveryTechDispatch(params: {
  brand?: string;
  title?: string;
  isDelivery: boolean;
  employees: HrEmployeeArchive[];
  attendanceList: HrAttendanceSummary[];
  deliveries: HubRow[];
}): TechDispatchCandidate[] {
  const { brand, title = '', isDelivery, employees, attendanceList, deliveries } = params;
  const detectedBrand =
    normalizeVendorBrand(brand) ||
    KNOWN_VENDORS.find((v) => v.patterns.some((p) => p.test(title)))?.brand ||
    '';

  const pool = employees.filter(
    (e) =>
      e.status !== '已离职' &&
      (isDelivery
        ? e.track === '交付售后'
        : e.track === '售前方案' || e.track === '交付售后')
  );

  return pool
    .map((e) => {
      const brandCert = detectedBrand
        ? e.certificates.find((c) => normalizeVendorBrand(c.vendor) === detectedBrand)
        : undefined;
      const pmpCert = e.certificates.find((c) => /PMP|CISP/i.test(c.name));
      const att = attendanceList.find((a) => a.empId === e.id || a.empName === e.name);
      const ot = att?.overtimeHours || 0;
      const activeCnt = deliveries.filter(
        (d) =>
          (d.owner === e.name || d.pmpTechOwner === e.name) &&
          d.status !== '完成' &&
          d.status !== '已完成'
      ).length;
      const isHeavyLoad = ot >= 22;
      const score =
        (brandCert ? 22 : 0) +
        (pmpCert ? 10 : 0) +
        calcAvgCompetency(e.competencyScores) * 0.5 -
        activeCnt * 3 -
        (isHeavyLoad ? 12 : 0);

      return {
        empId: e.id,
        name: e.name,
        title: e.title,
        matchedCertText: brandCert
          ? `${detectedBrand} ${brandCert.level}`
          : pmpCert
          ? pmpCert.name.split(' ')[0]
          : `${e.track}骨干`,
        loadText: isHeavyLoad ? `本月加班 ${ot}h（偏高）` : `在途 ${activeCnt} 单 · 负荷适中`,
        isHeavyLoad,
        score,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

export interface HandoverSuccessorRec {
  empId: string;
  name: string;
  title: string;
  dept: string;
  perfGrade: HrPerformanceGrade;
  currentClients: number;
  matchedVendors: string[];
  reason: string;
  draftRemark: string;
}

export function recommendCustomerHandoverSuccessor(params: {
  fromOwner: string;
  targetCustomers: CustomerRecord[];
  allCustomers: CustomerRecord[];
  projects: ProjectRecord[];
  employees: HrEmployeeArchive[];
}): HandoverSuccessorRec[] {
  const { fromOwner, targetCustomers, allCustomers, projects, employees } = params;
  const targetCusTerms = targetCustomers
    .flatMap((c) => [c.name, c.shortName])
    .filter((v): v is string => Boolean(v && v.trim().length >= 2))
    .map((v) => v.trim());
  const relatedBrands = new Set<string>();

  const collectVendorsFromText = (text?: string) => {
    if (!text) return;
    KNOWN_VENDORS.forEach((v) => {
      if (v.patterns.some((p) => p.test(text))) {
        relatedBrands.add(v.brand);
      }
    });
  };

  targetCustomers.forEach((c) => {
    (c.purchasePreference || []).forEach((b) => relatedBrands.add(normalizeVendorBrand(b)));
    collectVendorsFromText(c.workPlanSummary);
    collectVendorsFromText(c.ironTriangleAdmissionNote);
  });
  projects.forEach((p) => {
    const pCusTerms = [p.customerName, p.customerShortName]
      .filter((v): v is string => Boolean(v && v.trim().length >= 2))
      .map((v) => v.trim());
    const matchedCustomer =
      pCusTerms.some((pCus) =>
        targetCusTerms.some((term) => term === pCus || term.includes(pCus) || pCus.includes(term))
      );
    if (matchedCustomer) {
      if (p.brand) relatedBrands.add(normalizeVendorBrand(p.brand));
      collectVendorsFromText(p.name);
      (p.items || []).forEach((it) => {
        if (it.brand) relatedBrands.add(normalizeVendorBrand(it.brand));
      });
    }
  });

  const salesPool = employees.filter(
    (e) =>
      e.status !== '已离职' &&
      e.track === '销售序列' &&
      e.name !== fromOwner
  );

  return salesPool
    .map((e) => {
      const currentClients = allCustomers.filter((c) => c.salesOwner === e.name).length;
      const empVendors = Array.from(
        new Set(
          e.certificates
            .filter((c) => c.vendor)
            .map((c) => normalizeVendorBrand(c.vendor))
            .filter(Boolean)
        )
      );
      const strictMatched = empVendors.filter((v) => relatedBrands.has(v));
      const matchedVendors = strictMatched.length > 0 ? strictMatched : empVendors.slice(0, 2);
      const score =
        strictMatched.length * 14 +
        (strictMatched.length === 0 && empVendors.length > 0 ? 4 : 0) +
        e.currentPerfScore * 0.45 +
        e.competencyScores.d3 * 0.35 -
        currentClients * 3.5;

      const reason =
        (strictMatched.length > 0
          ? `持 ${strictMatched.join('/')} 对应认证 · `
          : matchedVendors.length > 0
          ? `持 ${matchedVendors.join('/')} 认证 · `
          : '') +
        `绩效 ${e.currentPerfGrade} 级 · 现管 ${currentClients} 家负荷适中`;

      const draftRemark =
        `按客户产品线契合度与管户容量评估，由 ${e.name}（${e.dept}）承接 ${fromOwner} 名下 ${targetCustomers.length} 家客户及关联在途商机，确保跟进不断档。`;

      return {
        empId: e.id,
        name: e.name,
        title: e.title,
        dept: e.dept,
        perfGrade: e.currentPerfGrade,
        currentClients,
        matchedVendors,
        reason,
        draftRemark,
        score,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

export interface VendorTierReadinessItem {
  brand: string;
  contractAmountWan: number;
  pipelineAmountWan: number;
  customerCount: number;
  certifiedCount: number;
  requiredCertCount: number;
  holderNames: string[];
  expiringCount: number;
  status: '金牌保级稳健' | '证书临期预警' | '持证缺口待补' | '常规生态合作';
  advice: string;
}

const CORE_STRATEGIC_VENDORS = new Set([
  '华为',
  '深信服',
  'IP-guard',
  '腾讯云',
  '阿里云',
  '安恒',
  '天融信',
  '长亭',
  '华三',
]);

export function diagnoseVendorCertReadiness(params: {
  vendorStats: {
    brand: string;
    contractAmountWan: number;
    pipelineAmountWan: number;
    customerCount: number;
  }[];
  employees: HrEmployeeArchive[];
  baseDateStr?: string;
}): VendorTierReadinessItem[] {
  const { vendorStats, employees, baseDateStr = '2026-12-25' } = params;
  const baseMs = new Date(baseDateStr).getTime();
  const activeEmps = employees.filter((e) => e.status !== '已离职');

  return vendorStats.map((vs) => {
    const normBrand = normalizeVendorBrand(vs.brand);
    const holders = new Set<string>();
    let expiringCount = 0;

    for (const emp of activeEmps) {
      for (const cert of emp.certificates) {
        if (normalizeVendorBrand(cert.vendor) !== normBrand) continue;
        holders.add(emp.name);
        if (cert.expireDate) {
          const days = Math.ceil((new Date(cert.expireDate).getTime() - baseMs) / 86400000);
          if (days <= 120) expiringCount += 1;
        }
      }
    }

    const holderNames = Array.from(holders);
    const certifiedCount = holderNames.length;
    const isCore = CORE_STRATEGIC_VENDORS.has(normBrand);
    const highBiz = vs.contractAmountWan + vs.pipelineAmountWan >= 120;
    const requiredCertCount =
      normBrand === '华为' || normBrand === '深信服'
        ? 3
        : isCore || highBiz
        ? 2
        : vs.contractAmountWan + vs.pipelineAmountWan > 0
        ? 1
        : 0;

    let status: VendorTierReadinessItem['status'] = '常规生态合作';
    let advice = '当前无强制代理持证门槛';

    if (requiredCertCount > 0) {
      if (certifiedCount < requiredCertCount) {
        status = '持证缺口待补';
        advice = `代理返点与投标建议至少 ${requiredCertCount} 人持证（现 ${certifiedCount} 人），需尽快安排补考`;
      } else if (expiringCount > 0) {
        status = '证书临期预警';
        advice = `在岗持证 ${certifiedCount} 人达标，但有 ${expiringCount} 张证书 120 天内到期，请及时续证保级`;
      } else {
        status = '金牌保级稳健';
        advice = `产值与在岗持证（${holderNames.join('、')}）双达标，返点与控标资质稳固`;
      }
    }

    return {
      brand: vs.brand,
      contractAmountWan: vs.contractAmountWan,
      pipelineAmountWan: vs.pipelineAmountWan,
      customerCount: vs.customerCount,
      certifiedCount,
      requiredCertCount,
      holderNames,
      expiringCount,
      status,
      advice,
    };
  });
}

export interface EmployeeTalentRoiRow {
  empId: string;
  name: string;
  title: string;
  dept: string;
  track: HrRoleTrack;
  perfGrade: HrPerformanceGrade;
  annualCostWan: number;
  attributedOutputWan: number;
  roiMultiple: number;
  outputNote: string;
  quadrant: '高产领航标杆' | '高产低薪洼地' | '新锐蓄力成长' | '高薪低效关注';
}

export interface OrgTalentRoiSummary {
  rows: EmployeeTalentRoiRow[];
  totalAnnualCostWan: number;
  totalAttributedWan: number;
  avgAnnualCostWan: number;
  avgAttributedWan: number;
  avgRoiMultiple: number;
  medianRoiMultiple: number;
}

/**
 * 基于当前集合的均值十字轴（成本均值 × 产出均值）统一划定四象限，
 * 确保四象限分布图、象限计数与明细表 100% 几何一致。
 */
export function summarizeTalentRoiScope(
  inputRows: Omit<EmployeeTalentRoiRow, 'quadrant'>[]
): OrgTalentRoiSummary {
  const count = inputRows.length;
  const totalAnnualCostWan = Number(
    inputRows.reduce((s, r) => s + r.annualCostWan, 0).toFixed(1)
  );
  const totalAttributedWan = Number(
    inputRows.reduce((s, r) => s + r.attributedOutputWan, 0).toFixed(1)
  );
  const avgAnnualCostWan = count > 0 ? Number((totalAnnualCostWan / count).toFixed(1)) : 0;
  const avgAttributedWan = count > 0 ? Number((totalAttributedWan / count).toFixed(1)) : 0;
  const avgRoiMultiple = Number(
    (totalAttributedWan / Math.max(1, totalAnnualCostWan)).toFixed(1)
  );

  const rows: EmployeeTalentRoiRow[] = inputRows.map((r) => {
    const highCost = r.annualCostWan >= avgAnnualCostWan;
    const highOutput = r.attributedOutputWan > 0 && r.attributedOutputWan >= avgAttributedWan;
    const quadrant: EmployeeTalentRoiRow['quadrant'] =
      highCost && highOutput
        ? '高产领航标杆'
        : !highCost && highOutput
        ? '高产低薪洼地'
        : highCost && !highOutput
        ? '高薪低效关注'
        : '新锐蓄力成长';
    return { ...r, quadrant };
  });

  rows.sort((a, b) => b.roiMultiple - a.roiMultiple || b.attributedOutputWan - a.attributedOutputWan);

  const sortedRois = rows.map((r) => r.roiMultiple).sort((a, b) => a - b);
  const mid = Math.floor(sortedRois.length / 2);
  const medianRoiMultiple =
    sortedRois.length === 0
      ? 0
      : sortedRois.length % 2 === 1
      ? sortedRois[mid]
      : Number(((sortedRois[mid - 1] + sortedRois[mid]) / 2).toFixed(1));

  return {
    rows,
    totalAnnualCostWan,
    totalAttributedWan,
    avgAnnualCostWan,
    avgAttributedWan,
    avgRoiMultiple,
    medianRoiMultiple,
  };
}

export function computeOrgTalentRoi(params: {
  employees: HrEmployeeArchive[];
  payrollSlips: HrPayrollSlip[];
  projects: ProjectRecord[];
  getLiveOaMetrics: (emp: HrEmployeeArchive) => EmployeeLiveOaMetrics;
}): OrgTalentRoiSummary {
  const { employees, payrollSlips, projects, getLiveOaMetrics } = params;
  const activeEmps = employees.filter((e) => e.status !== '已离职');

  const rawRows: Omit<EmployeeTalentRoiRow, 'quadrant'>[] = activeEmps.map((emp) => {
    const slip = payrollSlips.find((p) => p.empId === emp.id || p.empName === emp.name);
    const monthlyGross = slip
      ? slip.basePay + slip.perfBonus + slip.contributionBonus
      : Math.round(emp.baseMonthlySalary * 1.3);
    const annualCostWan = Number(((monthlyGross * 12) / 10000).toFixed(1));
    const live = getLiveOaMetrics(emp);

    let attributedOutputWan = 0;
    let outputNote = '';

    if (emp.track === '销售序列') {
      const pipeWan =
        projects
          .filter((p) => p.salesOwner === emp.name && p.projectStatus === '跟单中')
          .reduce((s, p) => s + p.expectedAmount, 0) / 10000;
      attributedOutputWan = Number(
        Math.max(live.signedWan + pipeWan * 0.35, emp.currentPerfScore * 1.6).toFixed(1)
      );
      outputNote = `直签 ¥${live.signedWan}万 · 在跟商机 ¥${pipeWan.toFixed(0)}万（管户 ${live.clientCount} 家）`;
    } else if (emp.track === '售前方案') {
      const supWan =
        projects
          .filter((p) => p.preSalesOwner === emp.name)
          .reduce((s, p) => s + p.expectedAmount, 0) / 10000;
      attributedOutputWan = Number(
        Math.max(supWan * 0.45 + live.contributionPoints * 2.2, emp.currentPerfScore * 1.8).toFixed(1)
      );
      outputNote = `方案支撑盘 ¥${supWan.toFixed(0)}万 · 复用沉淀 +${live.contributionPoints} 贡献`;
    } else if (emp.track === '交付售后') {
      attributedOutputWan = Number(
        ((live.deliveryCount * 36 + live.ticketCount * 4.5 + live.contributionPoints * 2) || 145).toFixed(1)
      );
      outputNote = `PMP 交付 ${live.deliveryCount} 单 · 技服闭环 ${live.ticketCount} 单 · 驻场 ${live.onsiteDays} 天`;
    } else if (emp.track === '技术开发') {
      attributedOutputWan = Number(
        (live.contributionPoints * 3.2 + emp.currentPerfScore * 1.4).toFixed(1)
      );
      outputNote = `自研联动方案与自动化提效贡献 +${live.contributionPoints} 分`;
    } else {
      attributedOutputWan = Number(
        (live.contributionPoints * 2.8 + emp.currentPerfScore * 1.25).toFixed(1)
      );
      outputNote = `合同风控与供应链锁价降本贡献 +${live.contributionPoints} 分`;
    }

    const roiMultiple = Number(
      (attributedOutputWan / Math.max(1, annualCostWan)).toFixed(1)
    );

    return {
      empId: emp.id,
      name: emp.name,
      title: emp.title,
      dept: emp.dept,
      track: emp.track,
      perfGrade: emp.currentPerfGrade,
      annualCostWan,
      attributedOutputWan,
      roiMultiple,
      outputNote,
    };
  });

  return summarizeTalentRoiScope(rawRows);
}
