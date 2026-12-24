import { useEffect, useId, useState } from 'react';
import type { M } from '../lib/counter';

export const COL = { c: '#8fb8f0', p: '#5cc9b4', f: '#e58fb4' } as const;
export const NAME = { c: 'Koolhydraten', p: 'Eiwitten', f: 'Vetten' } as const;
export type K = keyof typeof COL;
const ORDER: K[] = ['c', 'p', 'f'];
const fmt = (n: number) => Math.round(n).toLocaleString('nl-NL');

/**
 * Arc layout: regions sized by the target's energy share, each colour one unbroken piece. A macro
 * over its target grows out of its own region and pushes its neighbour aside, also when that
 * neighbour is full; the part over the target (`spills`, hatched) is always attached to its own
 * colour. With no room left on the arc the overflow is cut to what fits.
 */
export function layout(m: M, t: { c: number; p: number; f: number }) {
  const T = { c: t.c * 4, p: t.p * 4, f: t.f * 9 };
  const E = { c: m.c * 4, p: m.p * 4, f: m.f * 9 };
  const tot = T.c + T.p + T.f || 1;
  const own = { c: Math.min(E.c, T.c) / tot, p: Math.min(E.p, T.p) / tot, f: Math.min(E.f, T.f) / tot };
  const raw = { c: Math.max(0, E.c - T.c) / tot, p: Math.max(0, E.p - T.p) / tot, f: Math.max(0, E.f - T.f) / tot };
  const fit = Math.min(1, (1 - own.c - own.p - own.f) / (raw.c + raw.p + raw.f || 1));
  const over = { c: raw.c * fit, p: raw.p * fit, f: raw.f * fit };
  const start = { c: 0, p: T.c / tot, f: (T.c + T.p) / tot };
  const share = { c: T.c / tot, p: T.p / tot, f: T.f / tot };
  const len = { c: own.c + over.c, p: own.p + over.p, f: own.f + over.f };
  // Where each piece begins: at its own region, unless a neighbour pushes it.
  const p0 = Math.max(0, Math.min(Math.max(start.p, len.c), 1 - len.f - len.p));
  const f0 = Math.max(0, Math.min(Math.max(start.f, p0 + len.p), 1 - len.f));
  const at = { c: 0, p: p0, f: f0 };
  // The hatched part sits on the side where the colour crosses its border.
  const left = { c: 0, p: Math.min(over.p, Math.max(0, start.p - p0)), f: over.f };
  const reg = ORDER.map((k) => ({ k, start: start[k], share: share[k], own: own[k], ownStart: at[k] + left[k] }));
  const spills: { from: K; start: number; len: number }[] = [];
  for (const k of ORDER) {
    if (left[k] > 1e-9) spills.push({ from: k, start: at[k], len: left[k] });
    if (over[k] - left[k] > 1e-9) spills.push({ from: k, start: at[k] + left[k] + own[k], len: over[k] - left[k] });
  }
  return { reg, spills };
}

/** 0 = just over (soft coral), 1 = 500 kcal or more over (deep red). */
export function overColour(sev: number) {
  const a = [246, 178, 140], b = [214, 48, 38];
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * Math.min(1, Math.max(0, sev))));
  return `rgb(${c.join(',')})`;
}

function Patterns({ id }: { id: string }) {
  return (
    <defs>
      {ORDER.map((k) => (
        <pattern key={k} id={`${id}-ht-${k}`} width="5" height="5" patternUnits="userSpaceOnUse">
          <rect width="5" height="5" fill={COL[k]} opacity=".1" />
          <circle cx="2.5" cy="2.5" r="1.05" fill={COL[k]} opacity=".45" />
        </pattern>
      ))}
      {ORDER.map((k) => (
        <pattern key={`h${k}`} id={`${id}-hx-${k}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" fill={COL[k]} />
          <rect width="2.2" height="6" fill="rgba(20,17,15,.55)" />
        </pattern>
      ))}
    </defs>
  );
}

const useMounted = () => {
  const [m, setM] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setM(true)));
    return () => cancelAnimationFrame(id);
  }, []);
  return m;
};

export function HalfWheel({ m, t, kcalTarget, compact }: { m: M; t: { c: number; p: number; f: number }; kcalTarget: number; compact?: boolean }) {
  const id = useId().replace(/:/g, '');
  const live = useMounted();
  const [hover, setHover] = useState<K | null>(null);
  const mm = live ? m : { kcal: 0, p: 0, c: 0, f: 0 };
  const { reg, spills } = layout(mm, t);
  const W = 320, cx = 160, cy = 168, r = 118, r2 = 146;
  const arc = (R: number) => `M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${cx + R} ${cy}`;
  const seg = (a: number, len: number) => ({ strokeDasharray: `${Math.max(0, len)} 3`, strokeDashoffset: -a });
  const kp = mm.kcal / (kcalTarget || 1);
  const arcBack = (R: number) => `M ${cx + R} ${cy} A ${R} ${R} 0 0 0 ${cx - R} ${cy}`;
  const overK = Math.max(0, mm.kcal - kcalTarget);
  const sev = Math.min(1, overK / 500);
  const overCol = overColour(sev);
  const pt = (f: number, R: number) => {
    const a = Math.PI * (1 - f);
    return [cx + R * Math.cos(a), cy - R * Math.sin(a)];
  };
  const g = hover ? mm[hover] : 0;
  const tg = hover ? t[hover] : 0;
  return (
    <div className={`wheel ${compact ? 'compact' : ''}`}>
      <svg viewBox={`0 0 ${W} 186`} role="img" aria-label={`${fmt(m.kcal)} van ${fmt(kcalTarget)} kcal. Koolhydraten ${fmt(m.c)} van ${t.c} g, eiwitten ${fmt(m.p)} van ${t.p} g, vetten ${fmt(m.f)} van ${t.f} g.`}>
        <Patterns id={id} />
        {/* kcal: a bar along the outline */}
        <path d={arc(r2)} pathLength={1} className="w-track" />
        <path d={arc(r2)} pathLength={1} className="w-kcal" style={seg(0, Math.min(1, kp))} />
        {/* Over the goal: a second lap runs back from the end, redder the further over (+500 kcal is the worst). */}
        <path d={arcBack(r2)} pathLength={1} className="w-kover" stroke={overCol} style={{ ...seg(0, Math.min(1, overK / (kcalTarget || 1))), opacity: overK > 0 ? 1 : 0, filter: `drop-shadow(0 0 ${2 + 6 * sev}px ${overCol})` }} />
        {reg.map((x) => (
          <g key={x.k} className={hover && hover !== x.k ? 'w-dim' : ''}>
            <path d={arc(r)} pathLength={1} className="w-reg" stroke={`url(#${id}-ht-${x.k})`} style={seg(x.start, x.share)} />
            <path d={arc(r)} pathLength={1} className="w-fill" stroke={COL[x.k]} style={seg(x.ownStart, x.own)} />
          </g>
        ))}
        {spills.map((s, i) => (
          <path key={i} d={arc(r)} pathLength={1} className={`w-fill ${hover && hover !== s.from ? 'w-dim' : ''}`} stroke={`url(#${id}-hx-${s.from})`} style={seg(s.start, s.len)} />
        ))}
        {reg.slice(1).map((x) => {
          const [x1, y1] = pt(x.start, r - 17), [x2, y2] = pt(x.start, r + 17);
          return <line key={x.k} x1={x1} y1={y1} x2={x2} y2={y2} className="w-sep" />;
        })}
        {reg.map((x) => (
          <path
            key={`hit${x.k}`}
            d={arc(r)}
            pathLength={1}
            className="w-hit"
            style={seg(x.start, x.share)}
            tabIndex={0}
            aria-label={`${NAME[x.k]}: ${fmt(m[x.k])} van ${t[x.k]} g`}
            onPointerEnter={() => setHover(x.k)}
            onPointerLeave={() => setHover(null)}
            onFocus={() => setHover(x.k)}
            onBlur={() => setHover(null)}
            onClick={() => setHover((h) => (h === x.k ? null : x.k))}
          />
        ))}
      </svg>
      <div className="w-mid" aria-live="polite">
        {hover ? (
          <>
            <b style={{ color: COL[hover] }}>{fmt(g)} g</b>
            <span>{compact ? NAME[hover] : `${NAME[hover]} · van ${tg} g`}</span>
          </>
        ) : (
          <>
            <b>{fmt(mm.kcal)}<small> kcal</small></b>
            <span style={overK > 0 ? { color: overCol } : undefined}>{kp > 1 ? compact ? `+${fmt(mm.kcal - kcalTarget)} boven doel` : `${fmt(mm.kcal - kcalTarget)} kcal boven je doel` : compact ? `nog ${fmt(kcalTarget - mm.kcal)}` : `nog ${fmt(kcalTarget - mm.kcal)} van ${fmt(kcalTarget)}`}</span>
          </>
        )}
      </div>
    </div>
  );
}

export function MacroLegend({ m, t, onHover }: { m: M; t: { c: number; p: number; f: number }; onHover?: (k: K | null) => void }) {
  return (
    <ul className="w-leg">
      {ORDER.map((k) => {
        const over = m[k] > t[k];
        return (
          <li key={k} onPointerEnter={() => onHover?.(k)} onPointerLeave={() => onHover?.(null)}>
            <i style={{ background: COL[k] }} />
            <span>{NAME[k]}</span>
            <b className={over ? 'over' : ''}>{fmt(m[k])}<small> / {t[k]} g</small></b>
          </li>
        );
      })}
    </ul>
  );
}

/** Compact macro rows next to the small wheel: name, progress, grams of target. */
export function MacroBars({ m, t }: { m: M; t: { c: number; p: number; f: number } }) {
  const live = useMounted();
  return (
    <ul className="w-bars">
      {ORDER.map((k) => {
        const over = m[k] > t[k];
        const pct = live ? Math.min(100, (m[k] / (t[k] || 1)) * 100) : 0;
        return (
          <li key={k}>
            <span className="wb-n"><i style={{ background: COL[k] }} />{NAME[k]}</span>
            <b className={over ? 'over' : ''}>{fmt(m[k])}<small> / {t[k]} g</small></b>
            <span className="wb-t" aria-hidden="true"><span style={{ width: `${pct}%`, background: COL[k] }} />{over && <span className="wb-o" style={{ background: COL[k] }} />}</span>
          </li>
        );
      })}
    </ul>
  );
}

const g0 = (n: number) => (n > 0 && n < 1 ? '<1' : Math.round(n).toLocaleString('nl-NL'));
/** Carbs, protein and fat in grams, each in its own colour; hovering writes it out. */
export const MacroChips = ({ c, p, f }: { c: number; p: number; f: number }) => (
  <span className="mline-sub" aria-label={`${g0(c)} gram koolhydraten, ${g0(p)} gram eiwitten, ${g0(f)} gram vetten`}>
    <i style={{ color: COL.c }} data-tip={`${g0(c)} g koolhydraten`}>{g0(c)}g</i>
    <i style={{ color: COL.p }} data-tip={`${g0(p)} g eiwitten`}>{g0(p)}g</i>
    <i style={{ color: COL.f }} data-tip={`${g0(f)} g vetten`}>{g0(f)}g</i>
  </span>
);
/** Where the energy comes from, as one small bar: mostly carbs, protein or fat shows at a glance. */
export function MacroSplit({ c, p, f }: { c: number; p: number; f: number }) {
  const e = { c: c * 4, p: p * 4, f: f * 9 };
  const sum = e.c + e.p + e.f;
  if (!(sum > 0)) return null;
  const pct = (k: K) => Math.round((e[k] / sum) * 100);
  return (
    <span className="msplit" role="img" aria-label={`Energie: ${pct('c')}% koolhydraten, ${pct('p')}% eiwitten, ${pct('f')}% vetten`}>
      {(['c', 'p', 'f'] as const).map((k) => e[k] > 0 && <i key={k} style={{ flexGrow: e[k], background: COL[k] }} />)}
    </span>
  );
}
export const Kcal = ({ n }: { n: number | null | undefined }) => <span className="kcal"><b>{n == null ? '–' : Math.round(n).toLocaleString('nl-NL')}</b> kcal</span>;
/**
 * kcal, under it the macros and under that the bar, all against the right edge: the one way a
 * product, recipe or meal shows its values in a list. `noKcal`: kcal stands beside the name already.
 */
export const MacroLine = ({ m, noKcal, suffix }: { m: { kcal: number; c: number; p: number; f: number }; noKcal?: boolean; suffix?: string }) => (
  <span className="mline-r">
    {!noKcal && <span><b>{Math.round(m.kcal).toLocaleString('nl-NL')}</b> kcal{suffix && <em> {suffix}</em>}</span>}
    <MacroChips c={m.c} p={m.p} f={m.f} />
    <MacroSplit c={m.c} p={m.p} f={m.f} />
  </span>
);

/** What the three colours mean, for screens without the day summary (tooltips don't work on touch). */
export const MacroKey = ({ className = '', note = 'in gram' }: { className?: string; note?: string }) => (
  <p className={`mkey ${className}`} aria-hidden="true">
    {(['c', 'p', 'f'] as const).map((k) => <span key={k}><i style={{ background: COL[k] }} />{NAME[k]}</span>)}
    <span className="mkey-n">{note}</span>
  </p>
);
