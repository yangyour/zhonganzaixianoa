import { API_MODE, getAuthToken, request } from '@/services/http';

export type OfflineFieldActionType = 'field_note' | 'inspection_checkin' | 'asset_scan_sign' | 'asset_scan_repair';

export interface OfflineFieldAction {
  id: string;
  userId: string;
  actionType: OfflineFieldActionType;
  label: string;
  endpoint: string;
  method: 'POST' | 'PUT' | 'PATCH';
  payload: Record<string, unknown>;
  idempotencyKey: string;
  createdAt: string;
  retries: number;
  lastError?: string;
}

export interface EnqueueOfflineActionInput {
  userId: string;
  actionType: OfflineFieldActionType;
  label?: string;
  endpoint: string;
  method?: 'POST' | 'PUT' | 'PATCH';
  payload: Record<string, unknown>;
  idempotencyKey?: string;
}

export interface OfflineQueueEvent {
  type: 'changed' | 'synced' | 'error';
  userId: string;
  pendingCount: number;
  syncedCount?: number;
  message?: string;
}

export interface FlushOfflineQueueOptions {
  userId?: string;
  executor?: (action: OfflineFieldAction) => Promise<void>;
}

export interface FlushOfflineQueueResult {
  syncedCount: number;
  failedCount: number;
  remainingCount: number;
  syncedIds: string[];
}

type OfflineQueueListener = (event: OfflineQueueEvent) => void;

const DB_NAME = 'zhonganoa_field_queue_v1';
const STORE_NAME = 'field_actions';
const FALLBACK_KEY = 'zhonganoa_field_queue_fallback_v1';
const QUEUE_EVENT_NAME = 'zhonganoa:offline-field-queue';
const ACTION_LABELS: Record<OfflineFieldActionType, string> = {
  field_note: '外勤速记',
  inspection_checkin: '现场巡检打卡',
  asset_scan_sign: '扫码签收',
  asset_scan_repair: '扫码报修',
};

const listeners = new Set<OfflineQueueListener>();
const activeFlushes = new Map<string, Promise<FlushOfflineQueueResult>>();

function createId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 9)}`;
  return `${prefix}-${rand}`;
}

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('by_user', 'userId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('无法打开离线暂存库'));
  });
}

function readFallback(): OfflineFieldAction[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(FALLBACK_KEY) || '[]');
    return Array.isArray(parsed) ? (parsed as OfflineFieldAction[]) : [];
  } catch {
    return [];
  }
}

function writeFallback(list: OfflineFieldAction[]): void {
  localStorage.setItem(FALLBACK_KEY, JSON.stringify(list));
}

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T> | void
): Promise<T> {
  const db = await openQueueDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const req = fn(tx.objectStore(STORE_NAME));
      let result: T;
      if (req) req.onsuccess = () => { result = req.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error('离线暂存操作失败'));
    });
  } finally {
    db.close();
  }
}

async function putAction(action: OfflineFieldAction): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    writeFallback([...readFallback().filter((i) => i.id !== action.id), action]);
    return;
  }
  await withStore('readwrite', (store) => { store.put(action); });
}

async function deleteAction(id: string): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    writeFallback(readFallback().filter((i) => i.id !== id));
    return;
  }
  await withStore('readwrite', (store) => { store.delete(id); });
}

export async function getPendingOfflineActions(userId?: string): Promise<OfflineFieldAction[]> {
  const sortAsc = (rows: OfflineFieldAction[]) => rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (typeof indexedDB === 'undefined') {
    const all = readFallback();
    return sortAsc(userId ? all.filter((i) => i.userId === userId) : all);
  }
  const rows = await withStore<OfflineFieldAction[]>('readonly', (store) =>
    userId ? store.index('by_user').getAll(userId) : store.getAll()
  );
  return sortAsc(rows || []);
}

export async function getPendingOfflineCount(userId?: string): Promise<number> {
  return (await getPendingOfflineActions(userId)).length;
}

function emitQueueEvent(event: OfflineQueueEvent): void {
  listeners.forEach((fn) => { try { fn(event); } catch { /* ignore */ } });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<OfflineQueueEvent>(QUEUE_EVENT_NAME, { detail: event }));
  }
}

export function subscribeOfflineQueue(listener: OfflineQueueListener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function isLikelyNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!(err instanceof Error)) return false;
  if (err.name === 'AbortError' || err.name === 'TypeError') return true;
  const msg = err.message.toLowerCase();
  return msg.includes('failed to fetch') || msg.includes('network') || msg.includes('timeout');
}

export async function enqueueOfflineAction(input: EnqueueOfflineActionInput): Promise<OfflineFieldAction> {
  const userId = (input.userId || 'default').trim() || 'default';
  const action: OfflineFieldAction = {
    id: createId('ofq'),
    userId,
    actionType: input.actionType,
    label: input.label?.trim() || ACTION_LABELS[input.actionType] || '外勤记录',
    endpoint: input.endpoint,
    method: input.method || 'POST',
    payload: input.payload,
    idempotencyKey: input.idempotencyKey?.trim() || createId(`idem-${input.actionType}`),
    createdAt: new Date().toISOString(),
    retries: 0,
  };
  await putAction(action);
  emitQueueEvent({ type: 'changed', userId, pendingCount: await getPendingOfflineCount(userId) });
  return action;
}

export async function removeOfflineAction(id: string, userId = 'default'): Promise<void> {
  await deleteAction(id);
  emitQueueEvent({ type: 'changed', userId, pendingCount: await getPendingOfflineCount(userId) });
}

export async function flushOfflineQueue(options: FlushOfflineQueueOptions = {}): Promise<FlushOfflineQueueResult> {
  const scopeKey = options.userId || '__all__';
  const existing = activeFlushes.get(scopeKey);
  if (existing) return existing;

  const task = (async (): Promise<FlushOfflineQueueResult> => {
    const token = getAuthToken();
    const queue = await getPendingOfflineActions(options.userId);
    if (queue.length === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return { syncedCount: 0, failedCount: 0, remainingCount: queue.length, syncedIds: [] };
    }
    const syncedIds: string[] = [];
    let failedCount = 0;
    for (const item of queue) {
      try {
        if (options.executor) await options.executor(item);
        else if (API_MODE === 'remote') {
          if (!token || getAuthToken() !== token || !options.userId || item.userId !== options.userId) break;
          await request(item.endpoint, {
            method: item.method,
            body: JSON.stringify(item.payload),
            headers: { 'Idempotency-Key': item.idempotencyKey },
          });
        } else break;
        await deleteAction(item.id);
        syncedIds.push(item.id);
      } catch (err) {
        failedCount += 1;
        await putAction({ ...item, retries: item.retries + 1, lastError: err instanceof Error ? err.message : '同步失败' });
        if (isLikelyNetworkError(err)) break;
      }
    }

    const remainingCount = await getPendingOfflineCount(options.userId);
    const notifyUser = options.userId || queue[0]?.userId || 'default';
    if (syncedIds.length > 0) {
      emitQueueEvent({ type: 'synced', userId: notifyUser, pendingCount: remainingCount, syncedCount: syncedIds.length, message: `已同步 ${syncedIds.length} 条离线外勤记录` });
    } else if (failedCount > 0) {
      emitQueueEvent({ type: 'error', userId: notifyUser, pendingCount: remainingCount, message: '部分离线记录同步失败，稍后将自动重试' });
    }
    return { syncedCount: syncedIds.length, failedCount, remainingCount, syncedIds };
  })();

  activeFlushes.set(scopeKey, task);
  try { return await task; } finally { activeFlushes.delete(scopeKey); }
}
