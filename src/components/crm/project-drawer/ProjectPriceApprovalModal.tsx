import React from 'react';
import { PriceApprovalCreateModal } from '@/components/crm/PriceApprovalCreateModal';
import type { QuoteTermsValue } from '@/components/crm/QuoteTerms';
import type { calculatePriceFinancials } from '@/services/api/pricing.api';
import type { EquipmentLineItem, ProjectRecord } from '@/types/oa';

export interface ProjectPriceApprovalModalProps {
  open: boolean;
  project: ProjectRecord;
  priceSubmitting: boolean;
  costMissing: boolean;
  priceDraftPreview: ReturnType<typeof calculatePriceFinancials> | null;
  priceSubmitError: string | null;
  priceExpenseDraft: string;
  onChangePriceExpense: (val: string) => void;
  priceDraftItems: EquipmentLineItem[];
  setPriceDraftItems: React.Dispatch<React.SetStateAction<EquipmentLineItem[]>>;
  terms: QuoteTermsValue;
  onChangeTerms: (terms: QuoteTermsValue) => void;
  priceReasonDraft: string;
  onChangePriceReason: (val: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}

export const ProjectPriceApprovalModal: React.FC<ProjectPriceApprovalModalProps> = ({
  open,
  project,
  priceSubmitting,
  costMissing,
  priceDraftPreview,
  priceSubmitError,
  priceExpenseDraft,
  onChangePriceExpense,
  priceDraftItems,
  setPriceDraftItems,
  terms,
  onChangeTerms,
  priceReasonDraft,
  onChangePriceReason,
  onClose,
  onSubmit,
}) => {
  const updateRow = (id: string, patch: Partial<EquipmentLineItem>) => {
    setPriceDraftItems((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const addRow = () => {
    setPriceDraftItems((prev) => [
      ...prev,
      {
        id: `prj-pa-${Date.now()}-${prev.length}`,
        brand: project.brand || '深信服',
        productName: '',
        invoiceName: '信息安全设备',
        model: '',
        spec: '标准配置',
        unit: '台',
        qty: 1,
        listPrice: 0,
        unitPrice: 0,
        taxRate: 13,
        isStrategic: false,
        isGift: false,
      },
    ]);
  };

  const removeRow = (id: string) => {
    setPriceDraftItems((prev) => prev.filter((row) => row.id !== id));
  };

  return (
    <PriceApprovalCreateModal
      open={open}
      onClose={() => { if (!priceSubmitting) onClose(); }}
      onSubmit={onSubmit}
      submitting={priceSubmitting}
      submitError={priceSubmitError}
      project={project}
      items={priceDraftItems}
      onUpdateItem={updateRow}
      onAddItem={addRow}
      onRemoveItem={removeRow}
      expenseInput={priceExpenseDraft}
      onChangeExpense={onChangePriceExpense}
      terms={terms}
      onChangeTerms={onChangeTerms}
      reason={priceReasonDraft}
      onChangeReason={onChangePriceReason}
      reasonPlaceholder="填写特价背景或商务条款说明（选填）"
      costMissing={costMissing}
      preview={priceDraftPreview}
      costAriaLabel="采购成本"
      disableSubmitWhenMissingCost
      missingCostHint="请填写每项含税采购单价以核算毛利"
    />
  );
};
