import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const layers: HTMLElement[] = [];
const background = new Map<HTMLElement, boolean>();
let originalOverflow = '';
function isolateLayers(): void {
  const top = layers.at(-1);
  for (const node of Array.from(document.body.children)) if (node instanceof HTMLElement) {
    if (!background.has(node)) background.set(node, node.inert);
    node.inert = node !== top;
  }
}
const focusable = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]';

/** 弹层脱离页面动画的层叠上下文；统一背景隔离、滚动锁定与键盘焦点。 */
export default function ModalLayer({ children, onClose, className = '' }: {
  children: ReactNode;
  onClose: () => void;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const layer = ref.current!;
    const previous = document.activeElement as HTMLElement | null;
    if (!layers.length) originalOverflow = document.body.style.overflow;
    layers.push(layer);
    isolateLayers();
    document.body.style.overflow = 'hidden';
    const items = () => Array.from(layer.querySelectorAll<HTMLElement>(focusable)).filter(node => node.getClientRects().length > 0);
    (items()[0] ?? layer).focus({ preventScroll: true });
    const keydown = (event: KeyboardEvent) => {
      if (layers.at(-1) !== layer) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeRef.current(); }
      if (event.key !== 'Tab') return;
      const targets = items();
      const first = targets[0]; const last = targets.at(-1);
      if (!first || !last) { event.preventDefault(); layer.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || !targets.includes(document.activeElement as HTMLElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !targets.includes(document.activeElement as HTMLElement))) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener('keydown', keydown, true);
    return () => {
      document.removeEventListener('keydown', keydown, true);
      const index = layers.indexOf(layer);
      if (index >= 0) layers.splice(index, 1);
      if (layers.length) isolateLayers();
      else {
        for (const [node, inert] of background) node.inert = inert;
        background.clear(); document.body.style.overflow = originalOverflow;
      }
      if (previous?.isConnected && !previous.closest('[inert]')) previous.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(<div ref={ref} tabIndex={-1} className={`modal-layer ${className}`} onClick={event => {
    if (event.target === event.currentTarget) onClose();
  }}>{children}</div>, document.body);
}
