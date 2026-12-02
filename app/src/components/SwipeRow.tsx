import { useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { useApp } from '../state';
import { Icon, type IconName } from './Icon';

const OPEN = 96;
const FULL = 180;
const LONG_PRESS = 520;

interface Props {
  id: string;
  back?: ReactNode;
  openWidth?: number;
  action?: { label: string; icon: IconName; bg: string; stroke?: number; onClick: () => void };
  onTap: () => void;
  onFull?: () => void;
  onLongPress?: () => void;
  ariaLabel: string;
  className: string;
  children: ReactNode;
  trailing?: ReactNode;
}

interface Gesture {
  x: number;
  y: number;
  base: number;
  moved: boolean;
  cancel: boolean;
  long: boolean;
  dx: number;
}

// One row of a list that can be swiped left to reveal an action, long-pressed,
// or tapped. Only one row in the app is open at a time (state.swipe).
export function SwipeRow({ id, action, back, openWidth = OPEN, onTap, onFull, onLongPress, ariaLabel, className, children, trailing }: Props) {
  const { s, set, desktop } = useApp();
  const [drag, setDrag] = useState<number | null>(null);
  const g = useRef<Gesture | null>(null);
  const lp = useRef<number>();
  const suppress = useRef(false);
  const open = s.swipe === id;
  const hasBack = !!(action || back);
  const dx = drag ?? (open ? -openWidth : 0);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (!hasBack && !onLongPress) return;
    g.current = { x: e.clientX, y: e.clientY, base: open ? -openWidth : 0, moved: false, cancel: false, long: false, dx: open ? -openWidth : 0 };
    window.clearTimeout(lp.current);
    if (onLongPress)
      lp.current = window.setTimeout(() => {
        const c = g.current;
        if (c && !c.moved && !c.cancel) {
          c.long = true;
          onLongPress();
        }
      }, LONG_PRESS);
  };

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const c = g.current;
    if (!c) return;
    const mx = e.clientX - c.x;
    const my = e.clientY - c.y;
    if (!c.moved && !c.cancel) {
      if (hasBack && Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my)) {
        c.moved = true;
        window.clearTimeout(lp.current);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* not capturable */
        }
      } else if (Math.abs(my) > 10 || Math.abs(mx) > 10) {
        c.cancel = true;
        window.clearTimeout(lp.current);
      }
    }
    if (c.moved) {
      c.dx = Math.min(0, Math.max(-(openWidth + 40), c.base + mx));
      setDrag(c.dx);
    }
  };

  const up = () => {
    const c = g.current;
    window.clearTimeout(lp.current);
    g.current = null;
    if (!c) return;
    if (c.moved || c.long) suppress.current = true;
    if (c.moved) {
      const d = c.dx;
      setDrag(null);
      if (onFull && d < -FULL) {
        set({ swipe: null });
        onFull();
      } else set({ swipe: d < -50 ? id : null });
    }
  };

  const swallow = (e: MouseEvent<HTMLDivElement>) => {
    if (!suppress.current) return;
    suppress.current = false;
    e.stopPropagation();
    e.preventDefault();
  };

  const tap = () => {
    if (s.swipe) {
      set({ swipe: null });
      return;
    }
    onTap();
  };

  // With a mouse there is nothing to swipe: the back panel folds out of the row
  // and a one-shot action becomes a button at the end of it.
  if (desktop)
    return (
      <li className={open ? 'srow srow-open' : 'srow'}>
        <div className="srow-front">
          <button type="button" className={className} onClick={onTap} aria-label={ariaLabel}>
            {children}
          </button>
          {trailing}
          {back && (
            <button
              type="button"
              className="srow-more"
              aria-expanded={open}
              aria-label={`Opties voor ${ariaLabel.split(':')[0]}`}
              onClick={() => set({ swipe: open ? null : id })}
            >
              <Icon name="chevronDown" size={18} stroke={2.2} />
            </button>
          )}
          {action && (
            <button type="button" className="srow-del" aria-label={action.label} onClick={action.onClick}>
              <Icon name={action.icon} size={17} stroke={action.stroke ?? 2} />
            </button>
          )}
        </div>
        {back && open && <div className="srow-tools">{back}</div>}
      </li>
    );

  return (
    <li className="srow">
      {back && (
        <div className="srow-back" style={{ width: openWidth + 40 }}>
          <div className="srow-panel" style={{ width: openWidth }}>
            {back}
          </div>
        </div>
      )}
      {action && (
        <div className="srow-back" aria-hidden="true" style={{ background: action.bg }}>
          <button type="button" tabIndex={-1} className="srow-act" onClick={action.onClick}>
            <Icon name={action.icon} size={20} stroke={action.stroke ?? 2} />
            {action.label}
          </button>
        </div>
      )}
      <div
        className="srow-front"
        style={{ transform: `translateX(${dx}px)`, transition: drag != null ? 'none' : undefined }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onClickCapture={swallow}
        onContextMenu={onLongPress ? (e) => e.preventDefault() : undefined}
      >
        <button
          type="button"
          className={className}
          onClick={tap}
          aria-label={ariaLabel}
        >
          {children}
        </button>
        {trailing}
      </div>
    </li>
  );
}
