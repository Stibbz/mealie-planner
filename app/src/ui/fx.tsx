// The motion vocabulary. Each pattern has one meaning and is used for that meaning everywhere:
//   PillTabs      – choosing one of a few views or values (nav, segmented filters, tiers)
//   Toggle        – any on/off setting
//   HoldButton    – anything destructive (no confirm dialogs)
//   Btn primary   – the one main action of a screen; magnetic on a mouse
//   Btn run=…     – any action that waits on Mealie or ah.nl: the button becomes the bar
//   Menu          – every sort and overflow menu grows from its button
//   SearchExpand  – the search of every screen
//   Reveal        – every list that loads: the shimmer reveals the content
//   Heart         – a favourite: recipes, and the preferred variant of a product
//   (Week) drag   – plan by dragging; the bubble tilts with speed
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { navInstant } from '../lib/nav';
import { I, type IconName } from './icons';
import { useSheetDrag } from './motion';

export const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

/* ── Tab pill glide ─────────────────────────────────────────── */
export interface PillItem { k: string; label: string; icon?: IconName; badge?: number; dot?: string }
export function PillTabs({ items, value, onChange, vertical = false, label, className = '', role = 'tablist' }: {
  items: PillItem[]; value: string; onChange: (k: string) => void; vertical?: boolean; label: string; className?: string; role?: 'tablist' | 'radiogroup';
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ a: number; b: number; ta: number; tb: number } | null>(null);
  const prev = useRef<string>(value);
  const measure = useCallback(() => {
    const w = wrap.current;
    const el = w?.querySelector<HTMLElement>(`[data-k="${CSS.escape(value)}"]`);
    if (!w || !el) return setBox(null);
    const a = vertical ? el.offsetTop : el.offsetLeft;
    const len = vertical ? el.offsetHeight : el.offsetWidth;
    const full = vertical ? w.clientHeight : w.clientWidth;
    const ta = vertical ? el.offsetLeft : el.offsetTop;
    const tlen = vertical ? el.offsetWidth : el.offsetHeight;
    const tfull = vertical ? w.clientWidth : w.clientHeight;
    setBox({ a, b: full - a - len, ta, tb: tfull - ta - tlen });
  }, [value, vertical]);
  useLayoutEffect(measure, [measure, items.length]);
  useEffect(() => {
    const ro = new ResizeObserver(measure);
    if (wrap.current) ro.observe(wrap.current);
    return () => ro.disconnect();
  }, [measure]);
  const ki = items.findIndex((i) => i.k === value);
  const pi = items.findIndex((i) => i.k === prev.current);
  const fwd = ki >= pi;
  useEffect(() => {
    prev.current = value;
  }, [value]);
  // The leading edge moves first, the trailing edge catches up.
  const lead = 'cubic-bezier(.3,.9,.3,1) .2s';
  const lag = 'cubic-bezier(.5,0,.2,1) .25s .05s';
  const [s1, s2] = vertical ? ['top', 'bottom'] : ['left', 'right'];
  const style = box
    ? {
        [s1]: box.a, [s2]: box.b,
        [vertical ? 'left' : 'top']: box.ta, [vertical ? 'right' : 'bottom']: box.tb,
        transition: `${s2} ${fwd ? lead : lag}, ${s1} ${fwd ? lag : lead}`,
      }
    : { opacity: 0 };
  const onKey = (e: React.KeyboardEvent) => {
    const keys = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    const d = e.key === keys[1] ? 1 : e.key === keys[0] ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = items[(ki + d + items.length) % items.length];
    onChange(n.k);
    wrap.current?.querySelector<HTMLElement>(`[data-k="${CSS.escape(n.k)}"]`)?.focus();
  };
  return (
    <div ref={wrap} role={role} aria-label={label} aria-orientation={vertical ? 'vertical' : undefined} className={`pills ${vertical ? 'pills-v' : ''} ${className}`} onKeyDown={onKey}>
      <span className="pill-ind" style={style} aria-hidden="true" />
      {items.map((it) => {
        const on = it.k === value;
        return (
          <button
            key={it.k}
            data-k={it.k}
            type="button"
            role={role === 'tablist' ? 'tab' : 'radio'}
            aria-selected={role === 'tablist' ? on : undefined}
            aria-checked={role === 'radiogroup' ? on : undefined}
            tabIndex={on ? 0 : -1}
            className={on ? 'pill on' : 'pill'}
            onClick={() => onChange(it.k)}
          >
            {it.icon && <I n={it.icon} s={20} />}
            <span className="pill-l">{it.label}</span>
            {it.dot && <span className="pill-dot" title={it.dot}><span className="sr">{it.dot}</span></span>}
            {!!it.badge && <span className="pill-badge" aria-label={`${it.badge} items`}>{it.badge}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ── Toggle squash ──────────────────────────────────────────── */
export function Toggle({ on, onChange, label, hint, id }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string; id?: string }) {
  return (
    <label className="tg-row tg-switch" htmlFor={id}>
      <span className="tg-text">
        <span className="tg-label">{label}</span>
        {hint && <span className="tg-hint">{hint}</span>}
      </span>
      <button id={id} type="button" role="switch" aria-checked={on} className={on ? 'tg on' : 'tg'} onClick={() => onChange(!on)}>
        <span className="tg-knob" />
      </button>
    </label>
  );
}

/* ── Hold to confirm ────────────────────────────────────────── */
/** The finger is still down when a hold confirms; letting go must not tap what has taken the button's place. */
function swallowRelease() {
  const stop = (e: Event) => (e.stopPropagation(), e.preventDefault());
  const up = () => {
    removeEventListener('pointerup', up, true);
    removeEventListener('pointercancel', up, true);
    setTimeout(() => removeEventListener('click', stop, true), 350);
  };
  addEventListener('click', stop, true);
  addEventListener('pointerup', up, true);
  addEventListener('pointercancel', up, true);
}
export function HoldButton({ label, onConfirm, ms = 900, icon = 'trash', compact = false, className = '', aria, holdText = 'Blijf vasthouden…', tabIndex, iconSize = 17 }: {
  label: string; onConfirm: () => void; ms?: number; icon?: IconName; compact?: boolean; className?: string; aria?: string; holdText?: string; tabIndex?: number; iconSize?: number;
}) {
  const [p, setP] = useState(0);
  const [holding, setHolding] = useState(false);
  /** After a short tap or Enter: the next one confirms, for who can't hold. */
  const [ask, setAsk] = useState(false);
  useEffect(() => { if (!ask) return; const t = setTimeout(() => setAsk(false), 4000); return () => clearTimeout(t); }, [ask]);
  const raf = useRef(0);
  const start = useRef(0);
  const done = useRef(false);
  const touch = useRef(false);
  const tick = useCallback(() => {
    const v = Math.min(1, (performance.now() - start.current) / ms);
    setP(v);
    if (v >= 1) {
      done.current = true;
      setHolding(false);
      if (touch.current) swallowRelease();
      onConfirm();
      setTimeout(() => setP(0), 250);
      return;
    }
    raf.current = requestAnimationFrame(tick);
  }, [ms, onConfirm]);
  const down = () => {
    if (holding) return;
    done.current = false;
    start.current = performance.now();
    setHolding(true);
    raf.current = requestAnimationFrame(tick);
  };
  const up = () => {
    cancelAnimationFrame(raf.current);
    setHolding(false);
    if (!done.current && start.current && performance.now() - start.current < 300) {
      if (ask) {
        done.current = true;
        setAsk(false);
        setP(0);
        // After the tap's own click, which would otherwise land on whatever comes in this button's place.
        setTimeout(onConfirm, 60);
      } else setAsk(true);
    }
    start.current = 0;
    if (!done.current) setP(0); // drains back through the CSS transition
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return (
    <button
      type="button"
      className={`hold ${compact ? 'hold-c' : ''} ${holding ? 'is-holding' : ''} ${ask ? 'is-ask' : ''} ${className}`}
      aria-label={ask ? `${aria ?? label}: tik nog eens om te bevestigen` : `${aria ?? label}: houd vast of tik twee keer om te bevestigen`}
      title={compact ? `${label}: houd vast` : undefined}
      tabIndex={tabIndex}
      onPointerDown={(e) => ((touch.current = true), e.currentTarget.setPointerCapture(e.pointerId), down())}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), (touch.current = false), !e.repeat && down())}
      onKeyUp={(e) => (e.key === ' ' || e.key === 'Enter') && up()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span className="hold-fill" style={{ transform: `scaleX(${p})`, transition: holding ? 'none' : 'transform .45s cubic-bezier(.3,.7,.3,1)' }} />
      <I n={icon} s={iconSize} />
      <span className="hold-l">{holding ? holdText : ask ? 'Tik nog eens' : label}</span>
      {ask && <span className="sr" role="status">Tik nog eens om te bevestigen</span>}
    </button>
  );
}

/* ── Buttons: magnetic primary, button-to-progress ──────────── */
export function Btn({ children, variant = 'secondary', icon, onClick, run, done, disabled, className = '', full, type = 'button' }: {
  children: ReactNode; variant?: 'primary' | 'secondary' | 'ghost'; icon?: IconName; onClick?: () => void; run?: () => Promise<unknown>; done?: string;
  disabled?: boolean; className?: string; full?: boolean; type?: 'button' | 'submit';
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [phase, setPhase] = useState<'idle' | 'busy' | 'done'>('idle');
  const [p, setP] = useState(0);
  const magnetic = variant === 'primary';
  useEffect(() => {
    if (phase !== 'busy') return;
    const t0 = performance.now();
    let id = 0;
    const f = () => {
      const t = (performance.now() - t0) / 900;
      setP(0.92 * (1 - Math.exp(-t * 1.6)));
      id = requestAnimationFrame(f);
    };
    id = requestAnimationFrame(f);
    return () => cancelAnimationFrame(id);
  }, [phase]);
  const go = async () => {
    if (!run) return onClick?.();
    if (phase !== 'idle') return;
    setP(0);
    setPhase('busy');
    try {
      await run();
      setP(1);
      await new Promise((r) => setTimeout(r, 220));
      setPhase('done');
      setTimeout(() => setPhase('idle'), 1300);
    } catch {
      setPhase('idle');
    }
  };
  const move = (e: React.PointerEvent) => {
    if (!magnetic || !finePointer() || reduced() || phase !== 'idle') return;
    const el = ref.current!;
    const r = el.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    el.style.setProperty('--mx', `${dx * 0.18}px`);
    el.style.setProperty('--my', `${dy * 0.25}px`);
    el.style.setProperty('--lx', `${dx * 0.1}px`);
    el.style.setProperty('--ly', `${dy * 0.14}px`);
  };
  const leave = () => {
    const el = ref.current;
    if (!el) return;
    ['--mx', '--my', '--lx', '--ly'].forEach((v) => el.style.setProperty(v, '0px'));
  };
  return (
    <span className={`btn-wrap ${full ? 'full' : ''} ${magnetic ? 'mag-zone' : ''}`} onPointerMove={move} onPointerLeave={leave}>
      <button
        ref={ref}
        type={type}
        className={`btn btn-${variant} ph-${phase} ${className}`}
        disabled={disabled}
        aria-busy={phase === 'busy'}
        onClick={() => void go()}
      >
        <span className="btn-bar" aria-hidden="true">
          <span style={{ transform: `scaleX(${p})` }} />
        </span>
        <span className="btn-label">
          {phase === 'done' ? <I n="check" s={18} w={2.6} /> : icon && <I n={icon} s={18} w={2.2} />}
          <span>{phase === 'done' ? done ?? 'Klaar' : children}</span>
        </span>
      </button>
    </span>
  );
}

/* ── Origin-aware menu ──────────────────────────────────────── */
/** `hold`: hold it to confirm, for what removes something. */
export interface MenuItem { hold?: boolean; label: string; icon?: IconName; onSelect: () => void; checked?: boolean; danger?: boolean }
export function Menu({ label, icon = 'more', items, text, heading, bar }: { /** As the square button at the end of an action bar. */ bar?: boolean; label: string; icon?: IconName; items: MenuItem[]; text?: string; heading?: string }) {
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<React.CSSProperties>({});
  const place = () => {
    const r = btn.current!.getBoundingClientRect();
    const W = 240;
    const below = window.innerHeight - r.bottom > 260 || r.top < 260;
    const right = r.left + r.width / 2 > window.innerWidth / 2;
    const left = right ? Math.max(8, r.right - W) : Math.min(r.left, window.innerWidth - W - 8);
    const ox = r.left + r.width / 2 - left;
    setPos({
      left, width: W,
      ...(below ? { top: r.bottom + 6 } : { bottom: window.innerHeight - r.top + 6 }),
      transformOrigin: `${ox}px ${below ? '0' : '100%'}`,
    });
  };
  useEffect(() => {
    if (!open) return;
    const off = (e: Event) => {
      if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && (setOpen(false), btn.current?.focus());
    document.addEventListener('pointerdown', off);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', place);
    requestAnimationFrame(() => menu.current?.querySelector<HTMLElement>('button')?.focus());
    return () => {
      document.removeEventListener('pointerdown', off);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', place);
    };
  }, [open]);
  return (
    <>
      <button ref={btn} type="button" className={bar ? 'btn btn-ghost btn-more' : `icon-btn ${text ? 'with-l' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => (place(), setOpen((o) => !o))}>
        <I n={icon} s={bar ? 22 : 18} />
        <span className={text ? 'ib-l' : 'ib-l sr'}>{text ?? label}</span>
      </button>
      {open &&
        createPortal(
          <div ref={menu} role="menu" aria-label={label} className="menu" style={pos}>
            {heading && <p className="menu-h">{heading}</p>}
            {items.map((m) => (m.hold ? <HoldButton key={m.label} className="menu-i menu-hold" label={m.label} icon={m.icon} holdText="Houd vast…" onConfirm={() => (setOpen(false), m.onSelect())} /> :
              <button
                key={m.label}
                type="button"
                role={m.checked === undefined ? 'menuitem' : 'menuitemradio'}
                aria-checked={m.checked}
                className={`menu-i ${m.danger ? 'danger' : ''}`}
                onClick={() => (setOpen(false), m.onSelect())}
              >
                {m.icon ? <I n={m.icon} s={17} /> : <span className="menu-tick">{m.checked && <I n="check" s={16} w={2.6} />}</span>}
                {m.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

/**
 * The actions of a page, in its bar at the bottom: at most two side by side, the main one last, and
 * everything else behind the square button with three dots.
 */
export function BarActions({ second, main, more = [] }: { second?: ReactNode; main: ReactNode; more?: MenuItem[] }) {
  return <>{second}{main}{more.length > 0 && <Menu bar label="Meer acties" items={more} />}</>;
}

/* ── Search expand ──────────────────────────────────────────── */
export function SearchExpand({ value, onChange, placeholder, label = 'Zoek' }: { value: string; onChange: (v: string) => void; placeholder: string; label?: string }) {
  const [open, setOpen] = useState(!!value);
  const inp = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) setTimeout(() => inp.current?.focus(), 60);
  }, [open]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === '/' && !(e.target as HTMLElement).closest('input,textarea')) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);
  const close = () => {
    onChange('');
    setOpen(false);
  };
  return (
    <div className={open ? 'sx open' : 'sx'}>
      <button type="button" className="sx-btn" aria-label={open ? undefined : label} aria-expanded={open} tabIndex={open ? -1 : 0} onClick={() => setOpen(true)}>
        <span className="sx-ic"><I n="search" s={18} /></span>
        <span className="sx-l" aria-hidden={open}>{label}</span>
      </button>
      <input
        ref={inp}
        type="search"
        value={value}
        aria-label={placeholder}
        placeholder={placeholder}
        tabIndex={open ? 0 : -1}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && close()}
        onBlur={() => !value && setOpen(false)}
      />
      <button type="button" className="sx-x" aria-label="Zoeken sluiten" tabIndex={open ? 0 : -1} onClick={close}>
        <I n="x" s={16} w={2.4} />
      </button>
    </div>
  );
}

/* ── Skeleton handoff ───────────────────────────────────────── */
export function Reveal({ ready, skeleton, children, label }: { ready: boolean; skeleton: ReactNode; children: ReactNode; label: string }) {
  const [phase, setPhase] = useState<'wait' | 'sweep' | 'done'>(ready ? 'done' : 'wait');
  useEffect(() => {
    if (!ready) return setPhase('wait');
    if (phase === 'wait') {
      if (reduced()) return setPhase('done');
      setPhase('sweep');
      const t = setTimeout(() => setPhase('done'), 320);
      return () => clearTimeout(t);
    }
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`rv rv-${phase}`} aria-busy={phase === 'wait'}>
      {phase !== 'done' && (
        <div className="rv-skel" role={phase === 'wait' ? 'status' : undefined} aria-label={phase === 'wait' ? label : undefined}>
          {skeleton}
        </div>
      )}
      {phase !== 'wait' && <div className="rv-body">{children}</div>}
    </div>
  );
}
export const SkelRows = ({ n = 6, h = 60 }: { n?: number; h?: number }) => (
  <div className="skel-rows">
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className="skel-row" style={{ height: h }}>
        <span className="sk sk-dot" />
        <span className="sk-lines"><span className="sk" style={{ width: `${55 + ((i * 17) % 30)}%` }} /><span className="sk sk-s" style={{ width: `${30 + ((i * 13) % 25)}%` }} /></span>
      </div>
    ))}
  </div>
);

/* ── Liquid heart ───────────────────────────────────────────── */
let hid = 0;
export function Heart({ on, onToggle, label = ['Favoriet', 'Favoriet maken'] }: { on: boolean; onToggle: () => void; label?: [string, string] }) {
  const [id] = useState(() => `hc${++hid}`);
  const [k, setK] = useState(0);
  const heart = 'M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0112 7.6a4.3 4.3 0 017.5 2.7c0 5.6-7.5 10.2-7.5 10.2z';
  return (
    <button type="button" className={on ? 'heart on' : 'heart'} aria-pressed={on} onClick={() => (setK((x) => x + 1), onToggle())}>
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <defs><clipPath id={id}><path d={heart} /></clipPath></defs>
        <g clipPath={`url(#${id})`}>
          <g className="liq-y">
            <g className={k ? 'liq-slosh' : ''} key={k}>
              <path className="liq" d="M-12 9 Q-6 6 0 9 T12 9 T24 9 T36 9 V30 H-12 Z" />
            </g>
          </g>
        </g>
        <path d={heart} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
      </svg>
      <span>{on ? label[0] : label[1]}</span>
    </button>
  );
}

/* ── Sheet / dialog ─────────────────────────────────────────── */
export function Sheet({ label, onClose: done, children, foot }: { label: string; onClose: () => void; children: ReactNode; foot?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [out, setOut] = useState(false);
  const fin = useRef(done);
  fin.current = done;
  const onClose = useCallback(() => { setOut(true); setTimeout(() => fin.current(), reduced() ? 0 : 150); }, []);
  const drag = useSheetDrag(onClose);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => (document.removeEventListener('keydown', k), prev?.focus());
  }, [onClose]);
  return createPortal(
    <div className={out ? 'scrim out' : 'scrim'} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className="sheet" style={drag.style} onKeyDown={(e) => {
        // The keyboard stays inside while the sheet is open.
        if (e.key !== 'Tab') return;
        const f = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input, a[href]')].filter((x) => x.tabIndex >= 0);
        const i = f.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey ? i <= 0 : i === f.length - 1) (e.preventDefault(), f[e.shiftKey ? f.length - 1 : 0]?.focus());
      }}>
        <div className="sheet-top" {...drag.grab}>
          <span className="sheet-grab" aria-hidden="true" />
          <h2>{label}</h2>
          <button type="button" className="icon-btn with-l" onClick={onClose}>
            <I n="x" s={17} />
            <span className="ib-l">Sluiten</span>
          </button>
        </div>
        <div className="sheet-body">{children}</div>
        {foot && <div className="action-bar">{foot}</div>}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Nested pages: one meaning everywhere, "deeper into this screen". Going deeper, the
 * current view slides out to the left and the page slides in from the right; going
 * back reverses it and restores the scroll position of the level you return to.
 * The base stays mounted (hidden) so its state survives. Escape goes back one level.
 */
export function Nested({ pageKey, depth = 1, page, onBack, children }: { pageKey: string | null; depth?: number; page: ReactNode; onBack?: () => void; children: ReactNode }) {
  const want = pageKey == null ? 0 : depth;
  const [shown, setShown] = useState<{ key: string | null; d: number }>({ key: pageKey, d: want });
  const [anim, setAnim] = useState('');
  const cache = useRef<Record<string, ReactNode>>({});
  if (pageKey != null) cache.current[pageKey] = page;
  const scrolls = useRef<Record<number, number>>({});
  const goingBack = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const pane = () => document.querySelector('.content') as HTMLElement | null;
  useEffect(() => {
    if (pageKey === shown.key) return setAnim('');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const deeper = want > shown.d || (want === shown.d && want > 0);
    scrolls.current[shown.d] = pane()?.scrollTop ?? 0;
    goingBack.current = !deeper;
    if (navInstant()) return (setShown({ key: pageKey, d: want }), setAnim(''));
    setAnim(deeper ? 'out-l' : 'out-r');
    const id = window.setTimeout(() => {
      setShown({ key: pageKey, d: want });
      setAnim(deeper ? 'in-r' : 'in-l');
    }, reduce || document.documentElement.classList.contains('morphing') ? 0 : 170);
    return () => clearTimeout(id);
  }, [pageKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = pane();
    if (el) el.scrollTop = goingBack.current ? scrolls.current[shown.d] ?? 0 : 0;
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!onBack || shown.key == null) return;
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="menu"], [role="dialog"]')) return;
      const el = box.current?.querySelector(':scope > .nest-page-wrap');
      const first = el?.firstElementChild as HTMLElement | null;
      if (!el || !first || first.offsetParent === null || el.querySelector('.nest-page-wrap')) return;
      e.preventDefault();
      onBack();
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onBack, shown.key]);
  const node = shown.key == null ? null : shown.key === pageKey ? page : cache.current[shown.key];
  return (
    <div ref={box} className={`nest ${anim ? `nest-${anim}` : ''}`} onAnimationEnd={(e) => e.target === e.currentTarget && anim.startsWith('in') && setAnim('')}>
      <div className={`nest-base ${node ? 'off' : ''}`}>{children}</div>
      {node && <div className="nest-page-wrap" key={shown.key!}>{node}</div>}
    </div>
  );
}

/**
 * Click rules for anything that opens in a side pane: a click opens it, clicking the
 * open item again closes it, a double click takes it full screen.
 */
export function usePick<T extends string | number>(sel: T | null, open: (id: T) => void, close: () => void, setFull: (f: boolean) => void) {
  const timer = useRef<number>();
  return (id: T) => ({
    onClick: (e: { detail: number }) => {
      if (e.detail > 1) return;
      if (sel === id) timer.current = window.setTimeout(close, 240);
      else (setFull(false), open(id));
    },
    onDoubleClick: () => (clearTimeout(timer.current), open(id), setFull(true)),
  });
}

/**
 * List + detail, the same everywhere. Wide screens show one column; opening an item
 * slides a side pane in, closing it (or clicking empty space in the list) slides it
 * out, and full screen grows the pane over the list. Phones get the detail as a
 * nested page that slides in.
 */
export function SplitView({ id, full, setFull, onClose, desktop, label, backLabel, list, pane }: {
  id: string | number | null; full: boolean; setFull: (f: boolean) => void; onClose: () => void; desktop: boolean;
  label: string; backLabel: string; list: ReactNode; pane: ReactNode;
}) {
  const last = useRef<ReactNode>(null);
  if (id != null) last.current = pane;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!desktop || id == null) return;
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="menu"], [role="dialog"]')) return;
      if (!box.current || box.current.offsetParent === null || box.current.querySelector('.split-pane .nest-page-wrap')) return;
      e.preventDefault();
      if (full) setFull(false);
      else onClose();
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [desktop, id, full]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (id == null && full) setFull(false);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!desktop) return <Nested pageKey={id != null ? `sv-${id}` : null} page={pane} onBack={onClose}>{list}</Nested>;
  const open = id != null;
  return (
    <div ref={box} className={`split ${open ? 'open' : ''} ${open && full ? 'full' : ''}`}>
      <div
        className="split-list"
        onClick={(e) => open && !(e.target as HTMLElement).closest('button, a, input, select, textarea, label, [role="menu"], .chip, .pills') && onClose()}
      >
        {list}
      </div>
      <aside className="split-pane" aria-label={label} aria-hidden={!open}>
        <div className="split-bar">
          {!full ? (
            <button type="button" className="icon-btn with-l back" onClick={onClose}><I n="chevronLeft" s={18} w={2.4} /><span className="ib-l">{backLabel}</span></button>
          ) : (
            <button type="button" className="icon-btn with-l back" onClick={() => setFull(false)}><I n="chevronLeft" s={18} w={2.4} /><span className="ib-l">{backLabel}</span></button>
          )}
          {!full ? <button type="button" className="icon-btn with-l" onClick={() => setFull(true)}><I n="expand" s={16} w={2.2} /><span className="ib-l">Volledig scherm</span></button>
            : <button type="button" className="icon-btn with-l" onClick={onClose}><I n="x" s={16} /><span className="ib-l">Sluiten</span></button>}
        </div>
        <div className="split-body">{open ? pane : last.current}</div>
      </aside>
    </div>
  );
}

/**
 * Phones: slide a row to the left to remove it. Past the threshold the panel turns
 * solid and letting go slides the row out and collapses it; the toast offers undo.
 * Vertical scrolling stays native. Wide screens get the row as it is.
 */
const SWIPE_OPEN = 'swiperow-open';
/**
 * A row you can remove. On a phone you swipe it left to reveal a Weghalen button and tap that
 * (a swipe alone never removes, so a stray swipe can't delete). Tapping the row or swiping back
 * closes it; only one row is open at a time. On desktop the row has a small Weghalen button.
 * Removing folds the row away; the caller offers undo. `still`: the row is being dragged elsewhere,
 * so it must not slide as well. `right`: something harmless a swipe to the right does at once (left stays
 * reserved for removing); the caller offers undo.
 */
export function SwipeRow({ onRemove, desktop, label, still = false, right, del: delL = 'Weghalen', delIcon = 'trash', second, children }: { delIcon?: IconName; /** Another action for this row, uncovered beside the one that removes. */ second?: RowAction; /** The words on the button that removes. */ del?: string; right?: { label: string; icon: IconName; run: () => void }; onRemove: () => unknown; desktop: boolean; label: string; still?: boolean; children: ReactNode | ((del: ReactNode) => ReactNode) }) {
  const box = useRef<HTMLDivElement>(null);
  const me = useRef(Math.random());
  const g = useRef<{ x: number; y: number; id: number; lock: boolean | null; base: number } | null>(null);
  const swiped = useRef(0);
  const [dx, setDxState] = useState(0);
  // The latest offset, also between renders: pointer moves are batched, so state can lag behind on pointerup.
  const dxRef = useRef(0);
  const setDx = (v: number) => ((dxRef.current = v), setDxState(v));
  const [drag, setDrag] = useState(false);
  const [gone, setGone] = useState(false);
  const REVEAL = second ? 200 : 108;
  /** Without a finger: Delete on the row, or the button that shows when you tab to it. */
  const reveal = () => { window.dispatchEvent(new CustomEvent(SWIPE_OPEN, { detail: me.current })); setDx(-REVEAL); setTimeout(() => box.current?.querySelector<HTMLElement>('.swipe-bg button')?.focus(), 30); };
  const isOpen = dx <= -REVEAL + 1 && !drag;
  useEffect(() => {
    const close = (e: Event) => { if ((e as CustomEvent).detail !== me.current) setDx(0); };
    window.addEventListener(SWIPE_OPEN, close);
    return () => window.removeEventListener(SWIPE_OPEN, close);
  }, []);
  const remove = () => {
    setGone(true);
    const el = box.current;
    if (el) {
      el.style.height = `${el.offsetHeight}px`;
      requestAnimationFrame(() => (el.style.height = '0px'));
    }
    // Did it fail (offline), then the row comes back.
    window.setTimeout(() => void Promise.resolve(onRemove()).catch(() => { setGone(false); setDx(0); if (el) el.style.height = ''; }), reduced() ? 0 : 380);
  };
  if (desktop) {
    return (
      <div ref={box} className={`swipe desk-row ${gone ? 'gone' : ''}`}>
        {(() => {
          const del = <>{second && <button type="button" className="row-act" aria-label={`${label}: ${second.label.toLowerCase()}`} title={second.label} onClick={second.run}><I n={second.icon} s={15} w={2.2} /></button>}<HoldButton compact className="row-del" icon={delIcon} label={delL} aria={`${label}: ${delL.toLowerCase()}`} holdText="Houd vast…" iconSize={15} onConfirm={remove} /></>;
          // A render child places the button itself (e.g. before the kcal); otherwise it goes at the end.
          return typeof children === 'function' ? children(del) : <><div className="swipe-fg">{children}</div>{del}</>;
        })()}
      </div>
    );
  }
  const end = () => {
    const s = g.current;
    g.current = null;
    setDrag(false);
    if (!s?.lock) return;
    swiped.current = Date.now();
    if (right && dxRef.current > 108 * 0.6) {
      setDx(0);
      navigator.vibrate?.(8);
      right.run();
    } else if (dxRef.current < -REVEAL / 2) {
      setDx(-REVEAL);
      window.dispatchEvent(new CustomEvent(SWIPE_OPEN, { detail: me.current }));
    } else setDx(0);
  };
  return (
    <div
      ref={box}
      className={`swipe ${gone ? 'gone' : ''}`}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).closest('input')) return;
        if (e.key === 'Delete' || e.key === 'Backspace') (e.preventDefault(), reveal());
        else if (e.key === 'Escape' && dxRef.current !== 0) (e.preventDefault(), e.stopPropagation(), setDx(0), box.current?.querySelector<HTMLElement>('.swipe-fg button')?.focus());
      }}
      onPointerDown={(e) => {
        if (gone) return;
        g.current = { x: e.clientX, y: e.clientY, id: e.pointerId, lock: null, base: dxRef.current };
      }}
      onPointerMove={(e) => {
        const s = g.current;
        if (!s || still || e.pointerId !== s.id) return;
        const mx = e.clientX - s.x, my = e.clientY - s.y;
        if (s.lock === null) {
          if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my) * 1.2) {
            s.lock = true;
            setDrag(true);
            try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
          } else if (Math.abs(my) > 8) return void (g.current = null);
          else return;
        }
        const x = s.base + mx;
        // Past the button it only gives a little, so it never feels like it will delete by itself.
        setDx(x > 0 ? (right ? Math.min(x, 108 + (x - 108) / 4) : x / 6) : x < -REVEAL ? -REVEAL + (x + REVEAL) / 4 : x);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onClickCapture={(e) => {
        if (Date.now() - swiped.current < 350) return void (e.preventDefault(), e.stopPropagation());
        // While open, a tap on the row closes it instead of opening the item.
        if (dxRef.current !== 0 && !(e.target as HTMLElement).closest('.swipe-bg')) (e.preventDefault(), e.stopPropagation(), setDx(0));
      }}
    >
      {right && (
        <div className={`swipe-in ${dx > 108 * 0.6 ? 'go' : ''}`} style={{ opacity: Math.max(0, Math.min(1, dx / 40)) }} aria-hidden="true"><span><I n={right.icon} s={18} w={2.6} />{right.label}</span></div>
      )}
      <div className="swipe-bg" style={{ opacity: Math.min(1, -dx / 40) }}>
        {second && <button type="button" className="swipe-act" aria-label={`${label}: ${second.label.toLowerCase()}`} tabIndex={isOpen ? 0 : -1} onClick={() => (setDx(0), second.run())}><I n={second.icon} s={17} w={2.2} /><span>{second.label}</span></button>}
        <HoldButton icon={delIcon} className="swipe-del" label={delL} aria={`${label}: ${delL.toLowerCase()}`} holdText="Houd vast…" tabIndex={isOpen ? 0 : -1} onConfirm={remove} />
      </div>
      <div className="swipe-fg" style={{ transform: gone ? 'translateX(-105%)' : `translateX(${dx}px)`, transition: drag ? 'none' : undefined }}>
        {typeof children === 'function' ? children(null) : children}
        {!isOpen && <button type="button" className="swipe-kb" onClick={reveal}><I n={second ? 'pencil' : delIcon} s={15} /><span>{second ? 'Opties' : delL}<span className="sr">: {label}</span></span></button>}
      </div>
    </div>
  );
}

/** `hold`: hold it to confirm, for what removes something. */
export type RowAction = { label: string; icon: IconName; run: () => void; hold?: boolean };
/**
 * A row with things you can do to it. On a phone a swipe to the right uncovers the buttons and leaves
 * them there; tapping the row or swiping back closes it. On desktop they stand beside the row. From the
 * keyboard a button at the end of the row uncovers them.
 */
export function SwipeMenu({ actions, desktop, label, children }: { actions: RowAction[]; desktop: boolean; label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const me = useRef(Math.random());
  const g = useRef<{ x: number; y: number; id: number; lock: boolean; base: number } | null>(null);
  const swiped = useRef(0);
  const dxRef = useRef(0);
  const [dx, setDxState] = useState(0);
  const setDx = (v: number) => ((dxRef.current = v), setDxState(v));
  const [drag, setDrag] = useState(false);
  const [gone, setGone] = useState(false);
  const W = actions.length * 96;
  const isOpen = dx >= W - 1 && !drag;
  useEffect(() => {
    const close = (e: Event) => { if ((e as CustomEvent).detail !== me.current) setDx(0); };
    window.addEventListener(SWIPE_OPEN, close);
    return () => window.removeEventListener(SWIPE_OPEN, close);
  }, []);
  const open = () => {
    setDx(W);
    window.dispatchEvent(new CustomEvent(SWIPE_OPEN, { detail: me.current }));
  };
  const act = (a: RowAction) => {
    if (!a.hold) return setDx(0), a.run();
    setGone(true);
    const el = box.current;
    if (el) {
      el.style.height = `${el.offsetHeight}px`;
      requestAnimationFrame(() => (el.style.height = '0px'));
    }
    window.setTimeout(a.run, reduced() ? 0 : 380);
  };
  if (desktop)
    return (
      <div ref={box} className={`swipe desk-row ${gone ? 'gone' : ''}`}>
        <div className="swipe-fg">{children}</div>
        {actions.map((a) => (a.hold
          ? <HoldButton key={a.label} compact className="row-del" label={a.label} aria={`${label} ${a.label.toLowerCase()}`} holdText="Houd vast…" iconSize={15} icon={a.icon} onConfirm={() => act(a)} />
          : <button key={a.label} type="button" className="row-act" aria-label={`${label} ${a.label.toLowerCase()}`} title={a.label} onClick={() => act(a)}><I n={a.icon} s={15} w={2.2} /></button>))}
      </div>
    );
  const end = () => {
    const s = g.current;
    g.current = null;
    setDrag(false);
    if (!s?.lock) return;
    swiped.current = Date.now();
    // From closed a third of the way opens it, from open the same distance back closes it.
    if (s.base ? dxRef.current > W * 0.67 : dxRef.current > W * 0.33) open();
    else setDx(0);
  };
  return (
    <div ref={box} className={`swipe swipe-m ${gone ? 'gone' : ''}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && dxRef.current) (e.preventDefault(), e.stopPropagation(), setDx(0), box.current?.querySelector<HTMLElement>('.swipe-fg button')?.focus());
      }}
      onPointerDown={(e) => { if (!gone) g.current = { x: e.clientX, y: e.clientY, id: e.pointerId, lock: false, base: dxRef.current }; }}
      onPointerMove={(e) => {
        const s = g.current;
        if (!s || e.pointerId !== s.id) return;
        const mx = e.clientX - s.x, my = e.clientY - s.y;
        if (!s.lock) {
          if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my) * 1.2) {
            s.lock = true;
            setDrag(true);
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
          } else {
            if (Math.abs(my) > 8) g.current = null;
            return;
          }
        }
        const x = s.base + mx;
        setDx(x < 0 ? x / 6 : x > W ? W + (x - W) / 4 : x);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onClickCapture={(e) => {
        if (Date.now() - swiped.current < 350) return void (e.preventDefault(), e.stopPropagation());
        if (dxRef.current && !(e.target as HTMLElement).closest('.swipe-acts')) (e.preventDefault(), e.stopPropagation(), setDx(0));
      }}
    >
      <div className="swipe-acts" style={{ width: W, visibility: dx > 0 ? 'visible' : 'hidden' }} aria-hidden={!isOpen}>
        {actions.map((a) => (a.hold
          ? <HoldButton key={a.label} className="swipe-del" label={a.label} aria={`${label} ${a.label.toLowerCase()}`} holdText="Houd vast…" icon={a.icon} tabIndex={isOpen ? 0 : -1} onConfirm={() => act(a)} />
          : <button key={a.label} type="button" className="swipe-act" aria-label={`${label} ${a.label.toLowerCase()}`} tabIndex={isOpen ? 0 : -1} onClick={() => act(a)}><I n={a.icon} s={17} w={2.2} /><span>{a.label}</span></button>))}
      </div>
      <div className="swipe-fg" style={{ transform: gone ? 'translateX(105%)' : dx ? `translateX(${dx}px)` : undefined, transition: drag ? 'none' : undefined }}>
        {children}
        {!isOpen && <button type="button" className="swipe-kb" onClick={() => (open(), setTimeout(() => box.current?.querySelector<HTMLElement>('.swipe-acts button')?.focus(), 30))}><I n="pencil" s={15} /><span>Opties<span className="sr"> voor {label}</span></span></button>}
      </div>
    </div>
  );
}
