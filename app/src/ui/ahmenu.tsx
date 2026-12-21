import { useEffect, useRef, useState } from 'react';
import { I } from './icons';

/** The AH product number in a product key ("12:ah:7602" or "ah|7602"), or null for a product from elsewhere. */
export const ahIdOf = (key: string | null | undefined) => /(?:^|:)ah[:|](\d+)$/.exec(key ?? '')?.[1] ?? null;

const W = 230;
/**
 * Hold a product from Albert Heijn (or right-click it) for a small menu with a link to its page on
 * ah.nl. Works for every element with `data-ah`, also inside a button or a row around it.
 */
export function AhMenu() {
  const [at, setAt] = useState<{ id: string; x: number; y: number } | null>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const opened = useRef(0);
  const isOpen = useRef(false);
  isOpen.current = !!at;
  useEffect(() => {
    let timer = 0;
    let from: { x: number; y: number } | null = null;
    const idAt = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      if (!el?.closest || el.closest('.hold, input, .ahm')) return null;
      return (el.closest<HTMLElement>('[data-ah]') ?? el.closest('button')?.querySelector<HTMLElement>('[data-ah]'))?.dataset.ah ?? null;
    };
    const show = (id: string, x: number, y: number) => {
      opened.current = Date.now();
      navigator.vibrate?.(8);
      setAt({ id, x: Math.max(8, Math.min(x - W / 2, window.innerWidth - W - 8)), y: y > 140 ? y - 74 : y + 22 });
    };
    const stop = () => (window.clearTimeout(timer), (from = null));
    const down = (e: PointerEvent) => {
      stop();
      if (!(e.target as HTMLElement).closest?.('.ahm')) setAt(null);
      const id = e.isPrimary && e.pointerType !== 'mouse' ? idAt(e.target) : null;
      if (!id) return;
      from = { x: e.clientX, y: e.clientY };
      timer = window.setTimeout(() => show(id, e.clientX, e.clientY), 480);
    };
    const move = (e: PointerEvent) => void (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8 && stop());
    // Letting go after the hold must not also open the row.
    const click = (e: MouseEvent) => {
      if (!opened.current) return;
      const inMenu = (e.target as HTMLElement).closest?.('.ahm');
      const fresh = Date.now() - opened.current < 1500 && e.detail > 0;
      opened.current = 0;
      if (!inMenu && fresh) (e.preventDefault(), e.stopPropagation());
    };
    const up = () => {
      stop();
      if (opened.current) (opened.current = Date.now(), window.setTimeout(() => (opened.current = 0), 350));
    };
    const context = (e: MouseEvent) => {
      const id = idAt(e.target);
      if (!id) return;
      e.preventDefault();
      if (!opened.current) (show(id, e.clientX, e.clientY), (opened.current = 0));
    };
    // Only the menu closes, not the page under it.
    const key = (e: KeyboardEvent) => e.key === 'Escape' && isOpen.current && (e.preventDefault(), setAt(null));
    const scroll = () => (stop(), setAt(null));
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', stop, true);
    document.addEventListener('click', click, true);
    document.addEventListener('contextmenu', context, true);
    document.addEventListener('keydown', key, true);
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('popstate', scroll);
    return () => {
      stop();
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', stop, true);
      document.removeEventListener('click', click, true);
      document.removeEventListener('contextmenu', context, true);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('scroll', scroll, true);
      window.removeEventListener('popstate', scroll);
    };
  }, []);
  useEffect(() => {
    if (at) link.current?.focus({ preventScroll: true });
  }, [at]);
  if (!at) return null;
  return (
    <div role="menu" aria-label="Product" className="menu ahm" style={{ left: at.x, top: at.y, width: W }}>
      <a ref={link} role="menuitem" className="menu-i" href={`https://www.ah.nl/producten/product/wi${at.id}`} target="_blank" rel="noopener noreferrer" onClick={() => setAt(null)}>
        <I n="external" s={17} />Ga naar ah.nl
      </a>
    </div>
  );
}
