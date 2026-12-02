import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useApp } from '../state';
import { Icon } from './Icon';

// Bottom sheet with a drag handle: pull it down more than 90px to close.
// On a wide screen the same content becomes a centred dialog.
export function Sheet({ label, onClose, full, children }: { label: string; onClose: () => void; full?: boolean; children: ReactNode }) {
  const { desktop } = useApp();
  const [dy, setDy] = useState(0);
  const start = useRef<number | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    start.current = e.clientY;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (start.current != null) setDy(Math.max(0, e.clientY - start.current));
  };
  const up = () => {
    if (start.current == null) return;
    start.current = null;
    if (dy > 90) onClose();
    setDy(0);
  };
  return (
    <div role="dialog" aria-modal="true" aria-label={label} className="sheet-wrap">
      <button type="button" className="sheet-scrim" aria-label="Sluiten" onClick={onClose} />
      <div className={full ? 'sheet sheet-full' : 'sheet'} style={desktop ? undefined : { transform: `translateY(${dy}px)` }}>
        {desktop ? (
          !full && (
            <button type="button" className="sheet-x" aria-label="Sluiten" onClick={onClose}>
              <Icon name="x" size={18} stroke={2.4} />
            </button>
          )
        ) : (
          <div className="sheet-grip" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
            <span aria-hidden="true" />
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
