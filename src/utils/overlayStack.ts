/**
 * 全局弹层栈管理器：
 * 1. 当 Modal 嵌套在 Drawer 之上时，按 ESC 仅关闭栈顶弹层，防止底层在编表单误关闭。
 * 2. 弹层打开时锁定背景滚动，全部关闭后恢复原样式。
 */

interface OverlayEntry {
  id: string;
  onClose: () => void;
}

const stack: OverlayEntry[] = [];
let listenerAttached = false;
let prevOverflow = '';

function handleGlobalKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || stack.length === 0) return;
  if (
    typeof document !== 'undefined' &&
    document.querySelector(
      '.ant-select-dropdown:not(.ant-select-dropdown-hidden), .ant-picker-dropdown:not(.ant-picker-dropdown-hidden)'
    )
  ) {
    return;
  }
  const top = stack[stack.length - 1];
  e.stopPropagation();
  top.onClose();
}

function syncBodyLock() {
  if (typeof document === 'undefined') return;
  if (stack.length > 0 && !listenerAttached) {
    prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleGlobalKeyDown, true);
    listenerAttached = true;
  } else if (stack.length === 0 && listenerAttached) {
    document.body.style.overflow = prevOverflow;
    window.removeEventListener('keydown', handleGlobalKeyDown, true);
    listenerAttached = false;
  }
}

export function registerOverlay(id: string, onClose: () => void): () => void {
  const existingIdx = stack.findIndex((item) => item.id === id);
  if (existingIdx >= 0) {
    stack.splice(existingIdx, 1);
  }
  stack.push({ id, onClose });
  syncBodyLock();

  return () => {
    const idx = stack.findIndex((item) => item.id === id);
    if (idx >= 0) {
      stack.splice(idx, 1);
    }
    syncBodyLock();
  };
}
