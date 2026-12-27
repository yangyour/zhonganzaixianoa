import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Building2,
  CalendarClock,
  FileSignature,
  Hash,
  Percent,
  Wrench,
} from 'lucide-react';
import { FilterToolbar, PageShell, SegmentedTabs, type TabOption } from '@/components/ui/StripeKit';
import { MarginPricingRulesTab } from '@/components/admin/rules/MarginPricingRulesTab';
import { NumberingRulesTab } from '@/components/admin/rules/NumberingRulesTab';
import { ContractCommerceRulesTab } from '@/components/admin/rules/ContractCommerceRulesTab';
import { VendorMatrixRulesTab } from '@/components/admin/rules/VendorMatrixRulesTab';
import { DeliverySlaRulesTab } from '@/components/admin/rules/DeliverySlaRulesTab';
import { WorkCalendarRulesTab } from '@/components/admin/rules/WorkCalendarRulesTab';

type RuleTabKey = 'pricing' | 'numbering' | 'commerce' | 'vendors' | 'delivery' | 'calendar';

const RULE_TABS: TabOption[] = [
  { value: 'pricing', label: '毛利与报价', icon: <Percent className="h-3.5 w-3.5" /> },
  { value: 'numbering', label: '单号规则', icon: <Hash className="h-3.5 w-3.5" /> },
  { value: 'commerce', label: '合同与财务', icon: <FileSignature className="h-3.5 w-3.5" /> },
  { value: 'vendors', label: '原厂矩阵', icon: <Building2 className="h-3.5 w-3.5" /> },
  { value: 'delivery', label: '交付与 SLA', icon: <Wrench className="h-3.5 w-3.5" /> },
  { value: 'calendar', label: '日历与人资', icon: <CalendarClock className="h-3.5 w-3.5" /> },
];

export const BusinessRulesCenterPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<RuleTabKey>('pricing');

  return (
    <PageShell>
      <FilterToolbar className="sticky top-0 z-20">
        <div className="relative flex w-full min-w-0 items-center justify-between gap-2">
          <SegmentedTabs
            options={RULE_TABS}
            value={activeTab}
            onChange={(val) => setActiveTab(val as RuleTabKey)}
            layoutId="business-rules-center-tabs"
            className="!flex-nowrap overflow-x-auto"
          />
        </div>
      </FilterToolbar>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          {activeTab === 'pricing' && <MarginPricingRulesTab />}
          {activeTab === 'numbering' && <NumberingRulesTab />}
          {activeTab === 'commerce' && <ContractCommerceRulesTab />}
          {activeTab === 'vendors' && <VendorMatrixRulesTab />}
          {activeTab === 'delivery' && <DeliverySlaRulesTab />}
          {activeTab === 'calendar' && <WorkCalendarRulesTab />}
        </motion.div>
      </AnimatePresence>
    </PageShell>
  );
};
