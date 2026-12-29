interface OverlayEntry {
  id: string;
  host: HTMLElement;
  panel: HTMLElement;
  opener: HTMLElement | null;
  onClose: () => void;
}

const stack: OverlayEntry[] = [];
let prevOverflow = '';

const tabStops = [
  'a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea',
  '[contenteditable="true"]', '[tabindex]',
].join(',');

function handleGlobalKeyDown(event: KeyboardEvent) {
  const top = stack[stack.length - 1];
  if (!top || event.defaultPrevented || event.isComposing) return;
  if (event.key === 'Escape') {
    // 先交给选择器或日期面板收起自己的浮层。
    if (document.querySelector(
      '.ant-select-dropdown:not(.ant-select-dropdown-hidden), .ant-picker-dropdown:not(.ant-picker-dropdown-hidden), .ant-dropdown:not(.ant-dropdown-hidden), .ant-popover:not(.ant-popover-hidden)'
    )) return;
    event.stopPropagation();
    if (!event.repeat) top.onClose();
    return;
  }
  if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;

  const stops = Array.from(top.host.querySelectorAll<HTMLElement>(tabStops)).filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert],[aria-hidden="true"]')
      && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
  );
  const first = stops[0];
  const last = stops[stops.length - 1];
  const active = document.activeElement;
  if (!first || !top.host.contains(active) || active === top.panel || active === (event.shiftKey ? first : last)) {
    event.preventDefault();
    ((event.shiftKey ? last : first) || top.panel).focus();
  }
}

// DOM 插入顺序和业务组件的嵌套顺序可能不同，交互层级由打开顺序决定。
export function registerOverlay(id: string, host: HTMLElement, onClose: () => void) {
  const panel = host.querySelector<HTMLElement>('[role="dialog"]');
  if (!panel) return;
  const previous = stack[stack.length - 1];
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const entry: OverlayEntry = { id, host, panel, opener, onClose };
  if (previous) {
    const level = Number.parseInt(getComputedStyle(previous.host).zIndex, 10) || 50;
    host.style.zIndex = String(Math.max(level + 1, Number.parseInt(getComputedStyle(host).zIndex, 10) || 0));
    previous.host.inert = true;
  } else {
    host.style.removeProperty('z-index');
    prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleGlobalKeyDown, true);
  }
  host.inert = false;
  stack.push(entry);
  if (!host.contains(opener)) panel.focus({ preventScroll: true });

  return () => {
    const index = stack.indexOf(entry);
    if (index < 0) return;
    const child = stack[index + 1];
    stack.splice(index, 1);
    host.inert = true;
    if (child) {
      if (host.contains(child.opener)) child.opener = entry.opener;
      return;
    }
    const parent = stack[stack.length - 1];
    if (parent) parent.host.inert = false;
    else {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
    }
    const target = entry.opener;
    if (target?.isConnected && (!parent || parent.host.contains(target))) {
      target.focus({ preventScroll: true });
    } else {
      parent?.panel.focus({ preventScroll: true });
    }
  };
}
