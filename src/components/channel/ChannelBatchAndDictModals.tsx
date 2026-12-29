import React, { useEffect, useState } from 'react';
import { Popconfirm, Select } from 'antd';
import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Check,
  Download,
  Edit3,
  Loader2,
  Plus,
  Settings2,
  Trash2,
  Upload,
  UserPlus,
  Waves,
  X,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { SegmentedTabs } from '@/components/ui/StripeKit';
import {
  assetChannelApi,
  type AdaptedChannelPartnerRecord,
  type ChannelCustomDictBundle,
  type ChannelCustomDictItem,
} from '@/services/api/assetChannel.api';
import { exportSafeCsv } from '@/utils/exportCsv';

export { ChannelTargetEditDrawer } from './ChannelTargetEditDrawer';

/* ============================================================================
 * 1. 自定义分类字典维护弹窗（合作阶段 / 合作等级 / 运营分层）
 * ========================================================================== */

interface ChannelDictConfigModalProps {
  open: boolean;
  onClose: () => void;
  dicts: ChannelCustomDictBundle;
  onUpdated: (next: ChannelCustomDictBundle) => void;
  onToast: (msg: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}

export const ChannelDictConfigModal: React.FC<ChannelDictConfigModalProps> = ({
  open,
  onClose,
  dicts,
  onUpdated,
  onToast,
}) => {
  const [tab, setTab] = useState<ChannelCustomDictItem['dictionaryCode']>('chn_coop_stage');
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setNewName('');
      setEditingId(null);
      setEditingName('');
    }
  }, [open]);

  const items =
    tab === 'chn_coop_stage'
      ? dicts.coopStages
      : tab === 'chn_coop_level'
      ? dicts.coopLevels
      : dicts.opsTiers;

  const handleAdd = async () => {
    const trimmed = newName.trim();
    if (!trimmed || busy) return;
    if (items.some((i) => i.name === trimmed)) {
      onToast('该分类名称已存在', 'warning');
      return;
    }
    setBusy(true);
    try {
      const next = await assetChannelApi.saveChannelCustomDictItem({
        dictionaryCode: tab,
        name: trimmed,
        sortOrder: items.length + 1,
      });
      onUpdated(next);
      setNewName('');
      onToast(`已新增分类「${trimmed}」`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '新增分类失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (item: ChannelCustomDictItem) => {
    const trimmed = editingName.trim();
    if (!trimmed || busy) return;
    if (items.some((i) => i.id !== item.id && i.name === trimmed)) {
      onToast('该分类名称已存在', 'warning');
      return;
    }
    setBusy(true);
    try {
      const next = await assetChannelApi.saveChannelCustomDictItem({
        id: item.id,
        dictionaryCode: tab,
        name: trimmed,
        sortOrder: item.sortOrder,
      });
      onUpdated(next);
      setEditingId(null);
      onToast(`已更新为「${trimmed}」`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '分类更新失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= items.length || busy) return;
    setBusy(true);
    try {
      const a = items[index];
      const b = items[targetIdx];
      await assetChannelApi.saveChannelCustomDictItem({ id: a.id, dictionaryCode: tab, name: a.name, sortOrder: targetIdx + 1 });
      const next = await assetChannelApi.saveChannelCustomDictItem({ id: b.id, dictionaryCode: tab, name: b.name, sortOrder: index + 1 });
      onUpdated(next);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '排序调整失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (item: ChannelCustomDictItem) => {
    if (items.length <= 2) {
      onToast('至少保留 2 项分类定义', 'warning');
      return;
    }
    setBusy(true);
    try {
      const next = await assetChannelApi.deleteChannelCustomDictItem(tab, item.id);
      onUpdated(next);
      onToast(`已移除「${item.name}」`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '移除分类失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title="自定义渠道分类"
      icon={<Settings2 className="h-4 w-4" />}
      maxWidthClass="max-w-xl"
      footer={
        <button type="button" disabled={busy} onClick={onClose} className="oa-btn-primary text-xs">
          完成
        </button>
      }
    >
      <div className="space-y-3.5 text-xs">
        <SegmentedTabs
          layoutId="channel-dict-modal-tabs"
          value={tab}
          onChange={(v) => {
            setTab(v as ChannelCustomDictItem['dictionaryCode']);
            setEditingId(null);
          }}
          options={[
            { value: 'chn_coop_stage', label: '合作阶段', count: dicts.coopStages.length },
            { value: 'chn_coop_level', label: '合作等级', count: dicts.coopLevels.length },
            { value: 'chn_ops_tier', label: '运营分层', count: dicts.opsTiers.length },
          ]}
        />

        <div className="flex items-center gap-2">
          <input
            aria-label="新分类名称" disabled={busy}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleAdd(); }}
            placeholder="输入新分类名称后回车添加"
            className="oa-input flex-1"
          />
          <button
            type="button"
            disabled={!newName.trim() || busy}
            onClick={() => void handleAdd()}
            className="oa-btn-brand h-9 shrink-0 px-3 text-xs disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            新增
          </button>
        </div>

        <div className="max-h-[300px] divide-y divide-[#EDF2F7] overflow-y-auto rounded-lg border border-[#E2E8F0]">
          {items.map((item, idx) => (
            <div key={item.id} className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-[#FAFBFD]">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="w-5 text-center font-mono text-[11px] text-slate-400 tabular-nums">{idx + 1}</span>
                {editingId === item.id ? (
                  <input
                    aria-label="编辑分类名称" disabled={busy}
                    value={editingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Enter') void handleSaveEdit(item);
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        setEditingId(null);
                      }
                    }}
                    className="oa-input h-7 max-w-[220px] py-0 text-xs"
                    autoFocus
                  />
                ) : (
                  <span className="truncate font-medium text-slate-800">{item.name}</span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {editingId === item.id ? (
                  <>
                    <button
                      type="button"
                      disabled={busy || !editingName.trim()}
                      onClick={() => void handleSaveEdit(item)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] disabled:opacity-40"
                      title="保存重命名"
                      aria-label="保存重命名"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setEditingId(null)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-[#F3F6FA] hover:text-slate-700"
                      title="取消"
                      aria-label="取消重命名"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    aria-label={`重命名${item.name}`} disabled={busy}
                    onClick={() => {
                      setEditingId(item.id);
                      setEditingName(item.name);
                    }}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-[#F3F6FA] hover:text-slate-700"
                    title="重命名"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={idx === 0 || busy}
                  aria-label={`上移${item.name}`}
                  onClick={() => void handleMove(idx, -1)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-[#F3F6FA] hover:text-slate-700 disabled:opacity-30"
                  title="上移"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === items.length - 1 || busy}
                  aria-label={`下移${item.name}`}
                  onClick={() => void handleMove(idx, 1)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-[#F3F6FA] hover:text-slate-700 disabled:opacity-30"
                  title="下移"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <Popconfirm
                  title={`确认移除分类「${item.name}」？`}
                  description="使用该分类的渠道将自动归入默认分类"
                  okText="确认移除"
                  cancelText="取消"
                  okButtonProps={{ danger: true }}
                  disabled={busy || items.length <= 2}
                  onConfirm={() => void handleDelete(item)}
                >
                  <button
                    type="button"
                    disabled={busy || items.length <= 2}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-[#DC2626] disabled:cursor-not-allowed disabled:opacity-30"
                    title={items.length <= 2 ? '至少保留 2 项分类' : '移除分类'}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </Popconfirm>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
};

/* ============================================================================
 * 2. 批量分派 / 工作交接 / 转公海 / 公海认领 / 批量改阶段等级 统一弹窗
 * ========================================================================== */

export type ChannelBatchModalKind = 'assign' | 'handover' | 'to_sea' | 'claim_sea' | 'batch_update' | null;

interface ChannelBatchActionModalProps {
  kind: ChannelBatchModalKind;
  onClose: () => void;
  selectedChannels: AdaptedChannelPartnerRecord[];
  dicts: ChannelCustomDictBundle;
  staffNames: string[];
  currentUserName: string;
  onDone: (msg: string) => void;
  onError?: (msg: string) => void;
}

export const ChannelBatchActionModal: React.FC<ChannelBatchActionModalProps> = ({
  kind,
  onClose,
  selectedChannels,
  dicts,
  staffNames,
  currentUserName,
  onDone,
  onError,
}) => {
  const [targetOwner, setTargetOwner] = useState(currentUserName || staffNames[0] || '陈志远');
  const [specialist, setSpecialist] = useState(staffNames[0] || '吴思琪');
  const [coopStage, setCoopStage] = useState('');
  const [level, setLevel] = useState('');
  const [tierGroup, setTierGroup] = useState('');
  const [reason, setReason] = useState('区域调岗');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!kind) return;
    const defaultActiveStage =
      dicts.coopStages.find((d) => d.name !== '公海渠道')?.name || dicts.coopStages[0]?.name || '合作孵化';
    const defaultActiveTier =
      dicts.opsTiers.find((d) => d.name !== '公海渠道')?.name || dicts.opsTiers[0]?.name || '待转化渠道';
    setTargetOwner(currentUserName || staffNames[0] || '陈志远');
    setSpecialist(staffNames[0] || '吴思琪');
    setCoopStage(kind === 'claim_sea' ? defaultActiveStage : '');
    setLevel('');
    setTierGroup(kind === 'claim_sea' ? defaultActiveTier : '');
    setReason(kind === 'to_sea' ? '长期未跟进释放至公海池' : '区域调岗');
  }, [kind, currentUserName, staffNames, dicts.coopStages, dicts.opsTiers]);

  const titleMap: Record<Exclude<ChannelBatchModalKind, null>, string> = {
    assign: '批量分派接口人',
    handover: '渠道工作交接',
    to_sea: '转入渠道公海池',
    claim_sea: '公海渠道认领',
    batch_update: '批量调整合作阶段与等级',
  };

  const isNoOpBatchUpdate = kind === 'batch_update' && !coopStage && !level && !tierGroup;

  const handleSubmit = async () => {
    if (!kind || selectedChannels.length === 0 || submitting || isNoOpBatchUpdate) return;
    setSubmitting(true);
    try {
      await assetChannelApi.batchChannelAction({
        action: kind,
        channelIds: selectedChannels.map((c) => c.id),
        targetOwner,
        serviceSpecialistName: specialist,
        coopStage: coopStage || undefined,
        level: level || undefined,
        tierGroup: tierGroup || undefined,
        reason,
        operator: currentUserName,
      });
      onDone(`已完成 ${selectedChannels.length} 家渠道的${titleMap[kind]}`);
      onClose();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : '批量操作执行失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={Boolean(kind)}
      onClose={() => !submitting && onClose()}
      title={kind ? titleMap[kind] : ''}
      tone={kind === 'to_sea' ? 'amber' : 'brand'}
      badge={
        <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#2356D8]">
          {selectedChannels.length} 家
        </span>
      }
      icon={
        kind === 'to_sea' || kind === 'claim_sea' ? (
          <Waves className="h-4 w-4" />
        ) : kind === 'assign' ? (
          <UserPlus className="h-4 w-4" />
        ) : (
          <ArrowRightLeft className="h-4 w-4" />
        )
      }
      footer={
        <>
          <button type="button" disabled={submitting} onClick={onClose} className="oa-btn-ghost text-xs">
            取消
          </button>
          <button
            type="button"
            disabled={submitting || selectedChannels.length === 0 || isNoOpBatchUpdate}
            title={isNoOpBatchUpdate ? '请至少选择一项需要调整的分类' : undefined}
            onClick={() => void handleSubmit()}
            className="oa-btn-primary text-xs disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{submitting ? '处理中...' : '确认执行'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-3.5 text-xs">
        <ul
          aria-label="本次操作的渠道"
          tabIndex={selectedChannels.length > 4 ? 0 : undefined}
          className="max-h-36 divide-y divide-[#EDF2F7] overflow-y-auto border-b border-[#E2E8F0] pb-1"
        >
          {selectedChannels.map((c) => (
            <li key={c.id} className="flex items-baseline justify-between gap-3 py-2">
              <span className="min-w-0 break-words font-medium text-slate-800">{c.name}</span>
              <span className="shrink-0 text-slate-500">{c.owner}</span>
            </li>
          ))}
        </ul>

        {(kind === 'assign' || kind === 'handover' || kind === 'claim_sea') && (
          <div>
            <label className="mb-1 block font-medium text-slate-600">
              {kind === 'claim_sea' ? '认领业务接口人' : '目标业务接口人'}
            </label>
            <Select
              showSearch
              aria-label="业务接口人"
              value={targetOwner}
              onChange={setTargetOwner}
              className="w-full"
              options={staffNames.map((n) => ({ value: n, label: n }))}
            />
          </div>
        )}

        {kind === 'assign' && (
          <div>
            <label className="mb-1 block font-medium text-slate-600">协同服务专员</label>
            <Select
              showSearch
              aria-label="协同服务专员"
              value={specialist}
              onChange={setSpecialist}
              className="w-full"
              options={staffNames.map((n) => ({ value: n, label: n }))}
            />
          </div>
        )}

        {(kind === 'batch_update' || kind === 'claim_sea') && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">合作阶段</label>
              <Select
                allowClear={kind === 'batch_update'}
                placeholder="保持不变"
                aria-label="合作阶段"
                value={coopStage || undefined}
                onChange={(v) => setCoopStage(v || '')}
                className="w-full"
                options={dicts.coopStages.map((d) => ({ value: d.name, label: d.name }))}
              />
            </div>
            {kind === 'batch_update' && (
              <div>
                <label className="mb-1 block font-medium text-slate-600">合作等级</label>
                <Select
                  allowClear
                  placeholder="保持不变"
                  aria-label="合作等级"
                  value={level || undefined}
                  onChange={(v) => setLevel(v || '')}
                  className="w-full"
                  options={dicts.coopLevels.map((d) => ({ value: d.name, label: d.name }))}
                />
              </div>
            )}
            <div className={kind === 'batch_update' ? 'sm:col-span-2' : ''}>
              <label className="mb-1 block font-medium text-slate-600">运营分层</label>
              <Select
                allowClear={kind === 'batch_update'}
                placeholder="保持不变"
                aria-label="运营分层"
                value={tierGroup || undefined}
                onChange={(v) => setTierGroup(v || '')}
                className="w-full"
                options={dicts.opsTiers.map((d) => ({ value: d.name, label: d.name }))}
              />
            </div>
          </div>
        )}

        {(kind === 'handover' || kind === 'to_sea') && (
          <div>
            <label className="mb-1 block font-medium text-slate-600">
              {kind === 'to_sea' ? '转入公海原因' : '交接说明'}
            </label>
            <input
              aria-label="流转原因"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="填写流转原因"
              className="oa-input"
            />
          </div>
        )}
      </div>
    </Modal>
  );
};

/* ============================================================================
 * 3. 渠道台账 CSV 批量导入弹窗
 * ========================================================================== */

interface ChannelCsvImportModalProps {
  open: boolean;
  onClose: () => void;
  dicts: ChannelCustomDictBundle;
  defaultOwner: string;
  onImported: (count: number) => void;
  onToast: (msg: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}

interface ParsedChannelImportRow {
  name: string;
  coopStage: string;
  level: string;
  tierGroup: string;
  region: '华南大区' | '华东大区' | '华北大区' | '西南大区';
  owner: string;
  annualTarget: number;
  contactName: string;
  contactPhone: string;
}

const VALID_REGIONS = new Set(['华南大区', '华东大区', '华北大区', '西南大区']);

export const ChannelCsvImportModal: React.FC<ChannelCsvImportModalProps> = ({
  open,
  onClose,
  dicts,
  defaultOwner,
  onImported,
  onToast,
}) => {
  const [rawText, setRawText] = useState('');
  const [rows, setRows] = useState<ParsedChannelImportRow[]>([]);
  const [importing, setImporting] = useState(false);
  const csvInput = React.useRef<HTMLInputElement>(null);
  const csvReader = React.useRef<FileReader | null>(null);
  const [reading, setReading] = useState(false);

  useEffect(() => {
    if (!open) {
      csvReader.current?.abort();
      setReading(false);
      setRawText('');
      setRows([]);
    }
  return () => csvReader.current?.abort();
  }, [open]);

  const defaultStage = dicts.coopStages.find((d) => d.name !== '公海渠道')?.name || '合作孵化';
  const defaultLevel = dicts.coopLevels[0]?.name || '众安-金牌';
  const defaultTier = dicts.opsTiers.find((d) => d.name !== '公海渠道')?.name || '待转化渠道';

  const splitDelimitedLine = (line: string): string[] => {
    if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
    const out: string[] = [];
    let cur = '';
    let inQuote = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuote && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuote = !inQuote;
        }
      } else if (ch === ',' && !inQuote) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const parseCsvText = (text: string) => {
    const cleaned = text.replace(/^\uFEFF/, '');
    setRawText(cleaned);
    const lines = cleaned
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setRows([]);
      return;
    }
    const startIdx = lines[0].includes('渠道名称') || lines[0].includes('企业名称') ? 1 : 0;
    const parsed: ParsedChannelImportRow[] = [];
    for (let i = startIdx; i < lines.length; i += 1) {
      const cols = splitDelimitedLine(lines[i]);
      const name = cols[0];
      if (!name) continue;
      const regionCandidate = cols[4] || '华南大区';
      parsed.push({
        name,
        coopStage: cols[1] || defaultStage,
        level: cols[2] || defaultLevel,
        tierGroup: cols[3] || defaultTier,
        region: (VALID_REGIONS.has(regionCandidate) ? regionCandidate : '华南大区') as ParsedChannelImportRow['region'],
        owner: cols[5] || defaultOwner,
        annualTarget: Math.max(0, Number(cols[6]) || 0),
        contactName: cols[7] || '待补充',
        contactPhone: cols[8] || '',
      });
    }
    setRows(parsed);
  };

  const handleDownloadTemplate = () => {
    exportSafeCsv(
      '渠道档案导入模板',
      ['渠道名称', '合作阶段', '合作等级', '运营分层', '归属大区', '业务接口人', '年度目标(万)', '联系人', '联系电话'],
      [
        ['深圳云安数智科技有限公司', defaultStage, defaultLevel, defaultTier, '华南大区', defaultOwner, 500, '张伟', '13823110099'],
        ['珠海信联系统集成有限公司', defaultStage, defaultLevel, '普通渠道', '华南大区', defaultOwner, 320, '李敏', '13922448811'],
      ]
    );
    onToast('已下载渠道导入模板', 'success');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    csvReader.current?.abort();
    const reader = new FileReader();
    csvReader.current = reader;
    setReading(true);
    reader.onload = () => parseCsvText(String(reader.result || ''));
    reader.onerror = () => onToast('文件读取失败，请重新选择', 'warning');
    reader.onloadend = () => {
      if (csvReader.current === reader) setReading(false);
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleImport = async () => {
    if (rows.length === 0 || importing) return;
    setImporting(true);
    let succeeded = 0;
    const failed: ParsedChannelImportRow[] = [];
    try {
      for (const r of rows) {
        try {
          await assetChannelApi.createChannel({
            name: r.name,
            coopStage: r.coopStage,
            level: r.level,
            tierGroup: r.tierGroup,
            region: r.region,
            owner: r.owner,
            annualTarget: r.annualTarget,
            creditLevel: 'A',
            brands: [],
            contactName: r.contactName,
            contactPhone: r.contactPhone,
          });
          succeeded += 1;
        } catch {
          failed.push(r);
        }
      }
      if (succeeded > 0) onImported(succeeded);
      if (failed.length === 0) {
        setRawText('');
        setRows([]);
        onClose();
      } else {
        setRows(failed);
        // 编辑后再次解析时也只保留失败的记录，避免重提已经成功的渠道。
        setRawText(failed.map((r) => [
          r.name, r.coopStage, r.level, r.tierGroup, r.region, r.owner,
          r.annualTarget, r.contactName, r.contactPhone,
        ].join('\t')).join('\n'));
        onToast(`成功导入 ${succeeded} 家，${failed.length} 家失败已保留待重试`, 'warning');
      }
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !importing && onClose()}
      title="批量导入渠道档案"
      icon={<Upload className="h-4 w-4" />}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <button type="button" disabled={importing} onClick={onClose} className="oa-btn-ghost text-xs">
            取消
          </button>
          <button
            type="button"
            disabled={reading || importing || rows.length === 0}
            onClick={() => void handleImport()}
            className="oa-btn-brand text-xs disabled:opacity-45"
          >
            {importing ? '导入中...' : `确认导入 (${rows.length} 家)`}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" disabled={importing || reading} className="oa-btn-ghost h-8 px-3 text-xs" onClick={() => csvInput.current?.click()}>
            <Upload className="h-3.5 w-3.5 text-[#2356D8]" />
              <span>{reading ? '读取中…' : '选择 CSV 文件'}</span>
            </button>
            <input ref={csvInput} type="file" disabled={importing || reading} accept=".csv,.txt" onChange={handleFileChange} className="hidden" />
          <button type="button" onClick={handleDownloadTemplate} className="oa-btn-ghost h-8 px-3 text-xs">
            <Download className="h-3.5 w-3.5" />
            <span>下载标准模板</span>
          </button>
        </div>

        <textarea
          aria-label="渠道导入内容" disabled={reading || importing}
          rows={5}
          value={rawText}
          onChange={(e) => parseCsvText(e.target.value)}
          placeholder="可直接从 Excel 复制粘贴多行数据（列顺序：渠道名称, 合作阶段, 合作等级, 运营分层, 归属大区, 接口人, 年度目标, 联系人, 电话）"
          className="oa-input min-h-[112px] w-full font-mono text-[11.5px]"
        />

        {rawText.trim() && !reading && rows.length === 0 && (
          <div role="status" className="text-[#B45309]">未识别到渠道，请检查首列名称和分隔符</div>
        )}
        {rows.length > 0 && (
          <div className="max-h-[200px] overflow-auto rounded-lg border border-[#E2E8F0]">
            <table className="w-full min-w-[500px] border-collapse text-left text-[11.5px]">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[10.5px] text-slate-500">
                  <th className="px-2.5 py-1.5">渠道名称</th>
                  <th className="px-2 py-1.5">阶段 / 等级</th>
                  <th className="px-2 py-1.5">大区</th>
                  <th className="px-2 py-1.5">接口人</th>
                  <th className="px-2 py-1.5 text-right">年度目标</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7]">
                {rows.slice(0, 12).map((r, idx) => (
                  <tr key={`${r.name}-${idx}`}>
                    <td className="px-2.5 py-1.5 font-medium text-slate-800">{r.name}</td>
                    <td className="px-2 py-1.5 text-slate-600">{r.coopStage} · {r.level}</td>
                    <td className="px-2 py-1.5 text-slate-600">{r.region}</td>
                    <td className="px-2 py-1.5 text-slate-600">{r.owner}</td>
                    <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-[#2356D8]">¥{r.annualTarget}万</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 12 && (
              <div className="border-t border-[#EDF2F7] bg-[#FAFBFD] px-2.5 py-1.5 text-center text-[11px] tabular-nums text-slate-500">
                仅预览前 12 条，共 {rows.length} 条待导入
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
