import React, { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const RELOAD_STORAGE_KEY = 'zhonganoa_chunk_reload_at';
const RELOAD_COOLDOWN_MS = 15_000;

const CHUNK_ERROR_PATTERNS = [
  'failed to fetch dynamically imported module',
  'importing a module script failed',
  'error loading dynamically imported module',
  'unable to preload css',
  'loading chunk',
  'loading css chunk',
  'chunkloaderror',
];

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const name = typeof error === 'object' && 'name' in error ? String((error as { name?: unknown }).name ?? '') : '';
  const message =
    typeof error === 'string'
      ? error
      : typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message ?? '')
      : String(error);
  const combined = `${name} ${message}`.toLowerCase();
  return CHUNK_ERROR_PATTERNS.some((pattern) => combined.includes(pattern));
}

export function triggerChunkRecoveryReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const lastReloadAt = Number(window.sessionStorage.getItem(RELOAD_STORAGE_KEY) || '0');
    const now = Date.now();
    if (Number.isFinite(lastReloadAt) && now - lastReloadAt < RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_STORAGE_KEY, String(now));
  } catch {
    // 隐私模式或禁用 sessionStorage 时直接尝试刷新
  }
  window.location.reload();
  return true;
}

let preloadListenerRegistered = false;

export function registerVitePreloadRecovery(): void {
  if (typeof window === 'undefined' || preloadListenerRegistered) return;
  preloadListenerRegistered = true;

  window.addEventListener('vite:preloadError', (event) => {
    if (triggerChunkRecoveryReload()) {
      event.preventDefault();
    }
  });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * 具备瞬断重试与版本更新自动刷新恢复能力的 React.lazy 封装：
 * 1. 动态模块加载失败时先短延迟重试一次（消除网络抖动）；
 * 2. 仍为分包加载失败（如发版后旧哈希失效）时，自动执行受冷却保护的单次整页刷新拉取最新资源；
 * 3. 若冷却期内仍失败（如离线），交由 ErrorBoundary 展示明确恢复操作。
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await importer();
    } catch (firstError) {
      if (!isChunkLoadError(firstError)) {
        throw firstError;
      }

      await wait(250);
      try {
        return await importer();
      } catch (secondError) {
        if (isChunkLoadError(secondError) && triggerChunkRecoveryReload()) {
          return new Promise<{ default: T }>(() => {});
        }
        throw secondError;
      }
    }
  });
}

export function lazyNamed<
  TModule extends Record<string, unknown>,
  TKey extends keyof TModule,
>(
  loader: () => Promise<TModule>,
  exportName: TKey
): LazyExoticComponent<TModule[TKey] extends ComponentType<any> ? TModule[TKey] : ComponentType<any>> {
  return lazyWithRetry(() =>
    loader().then((mod) => ({
      default: mod[exportName] as TModule[TKey] extends ComponentType<any>
        ? TModule[TKey]
        : ComponentType<any>,
    }))
  );
}
