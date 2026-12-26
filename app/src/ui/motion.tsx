// Movement and field behaviour shared by the screens, next to the patterns in fx.tsx:
//   morph     a recipe's picture grows into the page and shrinks back
//   fly       what you add flies to where it is kept
//   useGlide  after filtering, what drops out leaves and the rest glides (`data-g` marks the items)
//   Unfold    accordions push along what is below them
//   MainBar   the actions of a screen, at the bottom; FormBar the same for a form inside a page
// Everything is 150 to 300 ms, out faster than in, and stands still with reduced motion.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { reduced } from './fx';

const seen = (e: Element) => (e as HTMLElement).offsetParent !== null || getComputedStyle(e).position === 'fixed';
const find = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].find(seen);

/** Above a form that still has what you filled in before you left it. */
export const DraftNote = ({ onReset }: { onReset: () => void }) => (
  <p className="draft-note" role="status"><span>Je was hier nog bezig. Je invoer staat er weer.</span><button type="button" className="link" onClick={onReset}>Begin opnieuw</button></p>
);

/* ── Shared element: the thumbnail grows into the recipe and shrinks back ── */
/** Call before the screen changes; the returned function starts the flight once it has. */
export function morph(id: string, open: boolean): (() => void) | undefined {
  if (reduced()) return;
  const src = open ? find(`[data-photo="${id}"]:not([data-hero]):hover`) ?? find(`[data-photo="${id}"]:not([data-hero])`) : find(`[data-photo="${id}"][data-hero]`);
  if (!src) return;
  const a = src.getBoundingClientRect();
  if (a.bottom < 0 || a.top > innerHeight) return;
  const cl = src.cloneNode(true) as HTMLElement;
  cl.classList.add('flying-photo');
  cl.removeAttribute('data-photo');
  cl.removeAttribute('data-hero');
  const box = (r: DOMRect) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  Object.assign(cl.style, box(a));
  const root = document.documentElement.classList;
  root.add('morphing');
  document.body.append(cl);
  return () => {
    const t0 = performance.now();
    const end = (to?: HTMLElement) => { if (to) to.style.visibility = ''; cl.remove(); root.remove('morphing'); };
    const look = () => {
      const to = find(`[data-photo="${id}"]${open ? '[data-hero]' : ':not([data-hero])'}`);
      if (!to) return performance.now() - t0 < 500 ? void requestAnimationFrame(look) : end();
      const b = to.getBoundingClientRect();
      if (b.bottom < 0 || b.top > innerHeight) return void (cl.animate([{ opacity: 1 }, { opacity: 0 }], 150).onfinish = () => end());
      to.style.visibility = 'hidden';
      const an = cl.animate([{ ...box(a), borderRadius: getComputedStyle(src).borderRadius || '14px' }, { ...box(b), borderRadius: getComputedStyle(to).borderRadius }], { duration: open ? 300 : 220, easing: 'cubic-bezier(.3,.9,.3,1)', fill: 'forwards' });
      an.onfinish = () => end(to);
      an.oncancel = () => end(to);
    };
    requestAnimationFrame(look);
  };
}

/* ── What you add flies to where it is kept ── */
const CHECK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
export function fly(from: Element | DOMRect | null | undefined, to: string | (() => Element | null | undefined), photo?: string) {
  if (!from) return;
  const a = from instanceof Element ? from.getBoundingClientRect() : from;
  const pic = photo ? document.querySelector(`[data-photo="${photo}"] :is(svg, img)`)?.cloneNode(true) : null;
  // After the screen has drawn what the tap changed, so the target can be a row that was just added.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const t = typeof to === 'string' ? find(to) : to();
    if (!t) return;
    const bump = () => { t.classList.remove('landed'); void (t as HTMLElement).offsetWidth; t.classList.add('landed'); setTimeout(() => t.classList.remove('landed'), 500); };
    if (reduced()) return bump();
    const b = t.getBoundingClientRect();
    const g = document.createElement('div');
    g.className = 'fly';
    g.setAttribute('aria-hidden', 'true');
    const inner = document.createElement('div');
    if (pic) inner.append(pic); else inner.innerHTML = CHECK;
    g.append(inner);
    document.body.append(g);
    const x0 = a.left + a.width / 2, y0 = a.top + a.height / 2, x1 = b.left + b.width / 2, y1 = Math.max(16, Math.min(innerHeight - 16, b.top + b.height / 2));
    g.animate([{ transform: `translate(${x0}px, 0)` }, { transform: `translate(${x1}px, 0)` }], { duration: 300, easing: 'linear', fill: 'forwards' });
    inner.animate([{ transform: `translateY(${y0}px) scale(1)` }, { transform: `translateY(${y1}px) scale(.45)` }], { duration: 300, easing: y1 > y0 ? 'cubic-bezier(.5,-.35,.8,.6)' : 'cubic-bezier(.2,.6,.4,1.2)', fill: 'forwards' }).onfinish = () => (g.remove(), bump());
  }));
}

/* ── Filtering: what drops out leaves, the rest glides to its new spot ── */
export function useGlide(box: RefObject<HTMLElement>) {
  const old = useRef(new Map<string, { el: HTMLElement; x: number; y: number; w: number; h: number }>());
  useLayoutEffect(() => {
    const c = box.current;
    if (!c || !seen(c)) return;
    const o = c.getBoundingClientRect();
    const now: typeof old.current = new Map();
    c.querySelectorAll<HTMLElement>('[data-g]').forEach((el) => {
      const r = el.getBoundingClientRect();
      now.set(el.dataset.g!, { el, x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height });
    });
    const was = old.current;
    old.current = now;
    if (reduced() || !was.size || document.documentElement.classList.contains('morphing')) return;
    const near = (y: number) => o.top + y > -200 && o.top + y < innerHeight + 200;
    now.forEach((n, k) => {
      const p = was.get(k);
      if (!near(n.y) && !(p && near(p.y))) return;
      if (!p) n.el.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
      else if (Math.abs(p.x - n.x) > 1 || Math.abs(p.y - n.y) > 1) n.el.animate([{ transform: `translate(${p.x - n.x}px, ${p.y - n.y}px)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.3,.9,.3,1)' });
    });
    was.forEach((p, k) => {
      if (now.has(k) || p.h < 4 || !near(p.y)) return;
      const g = p.el.cloneNode(true) as HTMLElement;
      g.removeAttribute('data-g');
      g.setAttribute('aria-hidden', 'true');
      g.inert = true;
      Object.assign(g.style, { position: 'absolute', left: `${p.x}px`, top: `${p.y}px`, width: `${p.w}px`, height: `${p.h}px`, margin: '0', pointerEvents: 'none', zIndex: '0' });
      c.append(g);
      g.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.94)' }], { duration: 150, easing: 'ease-in', fill: 'forwards' }).onfinish = () => g.remove();
    });
  });
}

/* ── Accordions slide open and push along what is below them ── */
export function Unfold({ open, children }: { open: boolean; children: ReactNode }) {
  const [on, setOn] = useState(open);
  const box = useRef<HTMLDivElement>(null);
  const last = useRef<ReactNode>(children);
  if (open) last.current = children;
  const first = useRef(true);
  useLayoutEffect(() => { if (open) setOn(true); }, [open]);
  useLayoutEffect(() => {
    const el = box.current;
    if (first.current) return void (first.current = false);
    if (!el || reduced()) { if (!open) setOn(false); return; }
    const h = el.scrollHeight;
    const an = el.animate([{ height: open ? '0px' : `${h}px`, opacity: open ? 0 : 1 }, { height: open ? `${h}px` : '0px', opacity: open ? 1 : 0 }], { duration: open ? 260 : 170, easing: open ? 'cubic-bezier(.3,.9,.3,1)' : 'ease-in' });
    if (!open) an.onfinish = () => setOn(false);
    return () => an.cancel();
  }, [open, on]); // eslint-disable-line react-hooks/exhaustive-deps
  return on || open ? <div ref={box} className="unfold">{last.current}</div> : null;
}

/* ── Fields: checked when you leave them. A tick when right, one shake and then the message when wrong ── */
export function installFieldChecks() {
  const isField = (e: EventTarget | null): e is HTMLInputElement => e instanceof HTMLInputElement && !['range', 'search', 'checkbox'].includes(e.type) && !!e.closest('.field, .es-row, .por, .vnew, .addf');
  document.addEventListener('focusout', (ev) => {
    const el = ev.target;
    if (!isField(el)) return;
    setTimeout(() => {
      if (!el.isConnected) return;
      const bad = el.getAttribute('aria-invalid') === 'true';
      if (!bad && !el.value.trim()) return void delete el.dataset.v;
      const was = el.dataset.v;
      el.dataset.v = bad ? 'bad' : 'ok';
      if (bad && was !== 'bad' && !reduced()) el.animate([0, -6, 6, -4, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })), 260);
    }, 30);
  });
  document.addEventListener('input', (ev) => { if (isField(ev.target)) delete ev.target.dataset.v; });
  // A soft light along the edge of the card under the mouse.
  document.addEventListener('pointermove', (ev) => {
    if (ev.pointerType !== 'mouse') return;
    const c = (ev.target as Element).closest?.<HTMLElement>('.rcard, .krow, .meal, .wday');
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty('--ex', `${ev.clientX - r.left}px`);
    c.style.setProperty('--ey', `${ev.clientY - r.top}px`);
  }, { passive: true });
}

/** The actions of a screen, always at the bottom: above the tabs on a phone, at the foot of the screen on desktop. Put it last. */
export function MainBar({ desktop, children }: { desktop: boolean; children: ReactNode }) {
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => setHost(document.querySelector('.shell')), []);
  if (desktop) return <div className="action-bar sticky">{children}</div>;
  return host ? createPortal(<div className="mainbar">{children}</div>, host) : null;
}

/** The buttons of a form inside a page. On a phone they take the place of the page's own bar while the form is open. */
export function FormBar({ desktop, children }: { desktop: boolean; children: ReactNode }) {
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => setHost(document.querySelector('.shell')), []);
  if (desktop) return <>{children}</>;
  return host ? createPortal(<div className="action-bar formbar">{children}</div>, host) : null;
}

/** Swipe a sheet down to close it. */
export function useSheetDrag(close: () => void) {
  const y0 = useRef<number | null>(null);
  const [dy, setDy] = useState(0);
  const end = useCallback(() => { y0.current = null; setDy((d) => (d > 90 ? (close(), d) : 0)); }, [close]);
  return {
    style: dy ? { transform: `translateY(${dy}px)`, transition: 'none' } : undefined,
    grab: {
      onPointerDown: (e: React.PointerEvent) => { if ((e.target as Element).closest('button')) return; y0.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); },
      onPointerMove: (e: React.PointerEvent) => { if (y0.current != null) setDy(Math.max(0, e.clientY - y0.current)); },
      onPointerUp: end, onPointerCancel: end,
    },
  };
}
