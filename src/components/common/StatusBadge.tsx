import React from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Award,
  BadgeCheck,
  Ban,
  Building2,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  Clock3,
  Cloud,
  Compass,
  Crown,
  FileCheck2,
  FlaskConical,
  Gem,
  MessageSquare,
  PackageCheck,
  PhoneCall,
  Rocket,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sprout,
  Star,
  Tag,
  Target,
  TrendingUp,
  Wrench,
  XCircle,
} from 'lucide-react';
import { isKnownVendor, VendorLogo } from './VendorLogo';
import { IronTriangleGlyph } from './VisualBadges';

/**
 * 鲜明柔和的语义胶囊（Luminous Semantic Pills）：
 * - 原厂 / 品牌名自动渲染官方矢量 Logo
 * - 状态 / 层级 / 风险 / 把握度 / 来源自动匹配语义图标，告别单一圆点与生硬文字
 */

interface PillStyle {
  bg: string;
  text: string;
  dot: string;
  ring: string;
  strike?: boolean;
}

const SUCCESS: PillStyle = {
  bg: 'bg-emerald-50',
  text: 'text-[#0F8A5F]',
  dot: 'bg-[#0F8A5F]',
  ring: 'ring-emerald-200/80',
};
const INFO: PillStyle = {
  bg: 'bg-[#EEF3FF]',
  text: 'text-[#1D46B8]',
  dot: 'bg-[#2356D8]',
  ring: 'ring-[#C7D8FE]',
};
const WARNING: PillStyle = {
  bg: 'bg-amber-50',
  text: 'text-[#B45309]',
  dot: 'bg-[#D97706]',
  ring: 'ring-amber-200/80',
};
const ERROR: PillStyle = {
  bg: 'bg-rose-50',
  text: 'text-[#BE123C]',
  dot: 'bg-[#DC2626]',
  ring: 'ring-rose-200/80',
};
const PURPLE: PillStyle = {
  bg: 'bg-indigo-50',
  text: 'text-[#3730A3]',
  dot: 'bg-[#4338CA]',
  ring: 'ring-indigo-200/80',
};
const CYAN: PillStyle = {
  bg: 'bg-cyan-50',
  text: 'text-[#0E7490]',
  dot: 'bg-[#0E7490]',
  ring: 'ring-cyan-200/80',
};
const TEAL: PillStyle = {
  bg: 'bg-teal-50',
  text: 'text-teal-700',
  dot: 'bg-teal-600',
  ring: 'ring-teal-200/80',
};
const ORANGE: PillStyle = {
  bg: 'bg-orange-50',
  text: 'text-[#C2410C]',
  dot: 'bg-[#EA580C]',
  ring: 'ring-orange-200/80',
};
const NEUTRAL: PillStyle = {
  bg: 'bg-[#F1F5F9]',
  text: 'text-slate-600',
  dot: 'bg-slate-400',
  ring: 'ring-slate-200/90',
};
const VOID: PillStyle = {
  bg: 'bg-slate-100/70',
  text: 'text-slate-400',
  dot: 'bg-slate-300',
  ring: 'ring-slate-200/80',
  strike: true,
};

const STYLE_MAP: Record<string, PillStyle> = {
  已完成: SUCCESS,
  完成: SUCCESS,
  已审批: SUCCESS,
  审批完成: SUCCESS,
  已打款: SUCCESS,
  已付款: SUCCESS,
  已闭环: SUCCESS,
  同意: SUCCESS,
  生效中: SUCCESS,
  运行正常: SUCCESS,
  存续: SUCCESS,
  在职: SUCCESS,
  必签: SUCCESS,
  签约: SUCCESS,
  运行中: SUCCESS,
  无风险: SUCCESS,
  已渗透: SUCCESS,
  机会成交: SUCCESS,
  已批复: SUCCESS,
  合同签约: SUCCESS,
  项目中标: SUCCESS,
  在使用: SUCCESS,
  已同步: SUCCESS,
  '已化解': SUCCESS,

  进行中: INFO,
  处理中: INFO,
  审批中: INFO,
  跟单中: INFO,
  可控: INFO,
  经营中: INFO,
  已转项目: INFO,
  自产: INFO,
  金牛客户: INFO,
  执行: INFO,
  复核: INFO,
  机会跟进: INFO,
  机会推进: INFO,
  项目测试: INFO,
  方案评估: INFO,
  项目立项: INFO,
  采购准备: INFO,
  采购执行: INFO,
  'MSP平台联动': CYAN,
  '企业微信群截图': TEAL,
  '重点·铁三角': PURPLE,
  'SS': PURPLE,
  'S': INFO,
  'A': TEAL,
  'B+': CYAN,
  'B': WARNING,
  'C': ERROR,
  '试用期': INFO,
  '已离职': NEUTRAL,
  '已入职': SUCCESS,
  '已发放': SUCCESS,
  '待发放': WARNING,
  'Offer待入职': SUCCESS,
  '业务二面': INFO,
  '业务一面': CYAN,
  'HR沟通': TEAL,
  '简历初筛': NEUTRAL,
  '入职建档': INFO,
  '试用转正': SUCCESS,
  '晋升调级': PURPLE,
  '岗位调动': CYAN,
  '年度表彰': WARNING,
  '离职归档': NEUTRAL,
  '年度调薪': SUCCESS,
  '晋升调薪': PURPLE,
  '荣誉表彰': WARNING,
  '原厂认证': INFO,
  '行业资质': TEAL,
  '学历学位': PURPLE,
  '标准': NEUTRAL,
  '已通过': SUCCESS,
  '待评审': WARNING,
  '未触发': NEUTRAL,
  '金额阈值准入': INFO,
  '战略标杆特批': PURPLE,
  'KA客户主导': SUCCESS,
  '特价单': WARNING,
  '正价单': SUCCESS,

  待处理: WARNING,
  待认领: WARNING,
  待执行: WARNING,
  待经营: WARNING,
  待响应: WARNING,
  存在未闭环: WARNING,
  临近过保: WARNING,
  即将过保: WARNING,
  参与: WARNING,
  明星客户: WARNING,
  客情风险: WARNING,
  时间风险: WARNING,
  评价: WARNING,
  收尾: WARNING,
  推送: INFO,
  设备准备: WARNING,
  待挖掘: WARNING,
  机会验证: WARNING,
  机会分析: WARNING,
  需求挖掘: NEUTRAL,
  'P2-高优告警': ORANGE,
  商务风险: ORANGE,
  中风险: ORANGE,

  驳回: ERROR,
  流程异常: ERROR,
  已超时: ERROR,
  已过保: ERROR,
  未批复: ERROR,
  丢单: ERROR,
  '丢单/取消': ERROR,
  机会丢单: ERROR,
  技术风险: ERROR,
  高风险: ERROR,
  紧急: ERROR,
  高危: ERROR,
  'P1-紧急中断': ERROR,

  潜力客户: CYAN,
  华为: ERROR,
  深信服: INFO,
  IPG: PURPLE,
  'IP-guard': PURPLE,
  文亭: TEAL,
  长亭: CYAN,
  安恒: ORANGE,
  青藤云: TEAL,
  腾讯云: INFO,
  阿里云: ORANGE,
  天融信: PURPLE,

  未启动: NEUTRAL,
  未打开: NEUTRAL,
  启动: NEUTRAL,
  草稿: NEUTRAL,
  审批草稿: NEUTRAL,
  常规客户: NEUTRAL,
  已到期: NEUTRAL,
  已停用: NEUTRAL,
  已取消: VOID,
  已作废: VOID,
  作废: VOID,
  被取消: VOID,
};

interface StatusBadgeProps {
  value: string;
  className?: string;
}

const getSemanticIcon = (value: string): React.ReactNode | null => {
  const cls = 'h-3 w-3 shrink-0';
  switch (value) {
    // 客户层级
    case '明星客户':
      return <Crown className={cls} />;
    case '金牛客户':
      return <Gem className={cls} />;
    case '潜力客户':
      return <Sprout className={cls} />;
    case '常规客户':
      return <Building2 className={cls} />;

    // 把握度
    case '必签':
      return <Target className={cls} />;
    case '可控':
      return <Compass className={cls} />;
    case '参与':
      return <CircleDot className={cls} />;

    // 风险与告警
    case '无风险':
      return <ShieldCheck className={cls} />;
    case '技术风险':
    case '高风险':
    case '紧急':
    case '高危':
    case 'P1-紧急中断':
      return <ShieldAlert className={cls} />;
    case '商务风险':
    case '客情风险':
    case '时间风险':
    case '中风险':
    case 'P2-高优告警':
      return <AlertTriangle className={cls} />;
    case '临近过保':
    case '即将过保':
    case '存在未闭环':
      return <AlertCircle className={cls} />;

    // 铁三角 / 准入 / 定级 / 价格属性
    case '重点·铁三角':
      return <IronTriangleGlyph className={cls} />;
    case 'SS':
    case 'S':
    case 'A':
    case 'B+':
    case 'B':
    case 'C':
    case '荣誉表彰':
    case '年度表彰':
      return <Award className={cls} />;
    case '年度调薪':
    case '晋升调薪':
    case '晋升调级':
    case '业务一面':
    case '业务二面':
      return <TrendingUp className={cls} />;
    case '原厂认证':
    case '行业资质':
    case '学历学位':
      return <BadgeCheck className={cls} />;
    case 'Offer待入职':
    case '入职建档':
    case '试用转正':
    case '已入职':
    case '已发放':
      return <CheckCircle2 className={cls} />;
    case '试用期':
    case '待发放':
    case 'HR沟通':
    case '简历初筛':
      return <Clock3 className={cls} />;
    case '已离职':
    case '离职归档':
      return <Ban className={cls} />;
    case '金额阈值准入':
    case '战略标杆特批':
    case 'KA客户主导':
      return <Sparkles className={cls} />;
    case '特价单':
      return <Tag className={cls} />;
    case '正价单':
      return <BadgeCheck className={cls} />;

    // 工单来源 / 服务渠道
    case 'MSP平台联动':
      return <Cloud className={cls} />;
    case '企业微信群截图':
      return <MessageSquare className={cls} />;
    case '400热线':
      return <PhoneCall className={cls} />;

    // PMP 交付七步
    case '启动':
      return <Rocket className={cls} />;
    case '执行':
      return <Wrench className={cls} />;
    case '收尾':
      return <PackageCheck className={cls} />;
    case '复核':
      return <FileCheck2 className={cls} />;
    case '推送':
      return <Send className={cls} />;
    case '评价':
      return <Star className={cls} />;

    // 测试 / 推进阶段
    case '项目测试':
      return <FlaskConical className={cls} />;
    case '机会跟进':
    case '机会推进':
    case '机会验证':
    case '机会分析':
    case '方案评估':
    case '项目立项':
    case '采购准备':
    case '采购执行':
      return <TrendingUp className={cls} />;

    // 达成 / 生效 / 完成
    case '已完成':
    case '完成':
    case '已审批':
    case '审批完成':
    case '已打款':
    case '已付款':
    case '已闭环':
    case '同意':
    case '生效中':
    case '运行正常':
    case '存续':
    case '在职':
    case '签约':
    case '运行中':
    case '已渗透':
    case '机会成交':
    case '已批复':
    case '合同签约':
    case '项目中标':
    case '在使用':
    case '已同步':
    case '已化解':
    case '已通过':
      return <CheckCircle2 className={cls} />;

    // 进行中
    case '进行中':
    case '处理中':
    case '审批中':
    case '跟单中':
    case '经营中':
    case '已转项目':
      return <Activity className={cls} />;

    // 等待
    case '待处理':
    case '待认领':
    case '待执行':
    case '待经营':
    case '待响应':
    case '待评审':
    case '待挖掘':
    case '设备准备':
      return <Clock3 className={cls} />;

    // 异常 / 驳回 / 丢单
    case '驳回':
    case '流程异常':
    case '已超时':
    case '已过保':
    case '未批复':
    case '丢单':
    case '丢单/取消':
    case '机会丢单':
      return <XCircle className={cls} />;

    // 取消 / 作废 / 停用
    case '已取消':
    case '已作废':
    case '作废':
    case '被取消':
    case '已停用':
    case '已到期':
      return <Ban className={cls} />;

    // 未启动 / 草稿
    case '未启动':
    case '未打开':
    case '草稿':
    case '审批草稿':
    case '未触发':
    case '需求挖掘':
    case '标准':
      return <CircleDashed className={cls} />;

    default:
      return null;
  }
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({ value, className = '' }) => {
  // 所有上游厂家 / 品牌自动渲染官方矢量 Logo
  if (isKnownVendor(value)) {
    return <VendorLogo brand={value} size="xs" variant="pill" className={className} />;
  }

  const style = STYLE_MAP[value] || NEUTRAL;
  const icon = getSemanticIcon(value);

  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-medium leading-tight ring-1 ring-inset ${style.bg} ${style.text} ${style.ring} ${
        style.strike ? 'line-through' : ''
      } ${className}`}
    >
      {icon || <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${style.dot}`} />}
      <span>{value}</span>
    </span>
  );
};
