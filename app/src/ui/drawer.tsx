import { useEffect, useRef, type ReactNode } from 'react';
import { I, type IconName } from './icons';

/** One page in the menu. */
export function DrawerItem({ icon, label, hint, badge, on, onClick }: { icon: IconName; label: string; hint: string; badge?: number; on: boolean; onClick: () => void }) {
  return (
    <li>
      <button type="button" className={on ? 'dr-i on' : 'dr-i'} aria-current={on ? 'page' : undefined} onClick={onClick}>
        <I n={icon} s={21} /><span><b>{label}</b><small>{hint}</small></span>{!!badge && <span className="dr-n">{badge}</span>}
      </button>
    </li>
  );
}

/** The menu that slides in from the left: every page, also the ones in the tab bar. Tap beside it, swipe it left or press Escape to close. */
export function Drawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  const from = useRef<number | null>(null);
  useEffect(() => {
    if (!open) return;
    const was = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', key);
    return () => (removeEventListener('keydown', key), was?.focus({ preventScroll: true }));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={open ? 'drawer open' : 'drawer'}>
      <div className="dr-back" onClick={onClose} />
      <aside ref={box} className="dr-box" role="dialog" aria-modal="true" aria-label="Menu" tabIndex={-1}
        onPointerDown={(e) => (from.current = e.clientX)} onPointerMove={(e) => { if (from.current != null && e.clientX - from.current < -50) { from.current = null; onClose(); } }} onPointerUp={() => (from.current = null)}>
        <div className="dr-h"><span className="brand"><span className="brand-mark"><I n="koken" s={15} w={2.2} /></span>Foodplanner</span>
          <button type="button" className="menu-btn" aria-label="Menu sluiten" onClick={onClose}><I n="x" s={20} w={2.2} /></button></div>
        <ul>{children}</ul>
      </aside>
    </div>
  );
}
