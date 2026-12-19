import { useEffect, useId, useState, type SyntheticEvent } from 'react';
import type { M } from '../lib/counter';

export const COL = { c: '#8fb8f0', p: '#f2a93b', f: '#e58fb4' } as const;
export const NAME = { c: 'Koolhydraten', p: 'Eiwitten', f: 'Vetten' } as const;
export type K = keyof typeof COL;
const ORDER: K[] = ['c', 'p', 'f'];
const fmt = (n: number) => Math.round(n).toLocaleString('nl-NL');

/**
 * Arc layout: regions sized by the target's energy share. Overflow pours out of
 * its own region across the shared border: what comes in from the left sits at
 * the start of a region (its own fill moves up behind it), what comes in from
 * the right sits at its end. If the neighbour is full it passes on to the next.
 */
export function layout(m: M, t: { c: number; p: number; f: number }) {
  const T = { c: t.c * 4, p: t.p * 4, f: t.f * 9 };
  const E = { c: m.c * 4, p: m.p * 4, f: m.f * 9 };
  const tot = T.c + T.p + T.f || 1;
  let at = 0;
  const reg = ORDER.map((k) => {
    const share = T[k] / tot;
    const r = { k, start: at, share, own: Math.min(E[k], T[k]) / tot, ownStart: at, over: Math.max(0, E[k] - T[k]) / tot,
      fromL: [] as { from: K; len: number }[], fromR: [] as { from: K; len: number }[] };
    at += share;
    return r;
  });
  const sum = (l: { len: number }[]) => l.reduce((n, x) => n + x.len, 0);
  const free = (r: (typeof reg)[number]) => Math.max(0, r.share - r.own - sum(r.fromL) - sum(r.fromR));
  const pour = (i: number, dir: 1 | -1, left: number) => {
    for (let j = i + dir; left > 1e-9 && j >= 0 && j < reg.length; j += dir) {
      const len = Math.min(free(reg[j]), left);
      if (len > 0) (dir > 0 ? reg[j].fromL : reg[j].fromR).push({ from: reg[i].k, len });
      left -= len;
    }
    return left;
  };
  reg.forEach((r, i) => {
    if (r.over <= 0) return;
    if (i === 0) pour(i, 1, r.over);
    else if (i === reg.length - 1) pour(i, -1, r.over);
    else {
      // The middle macro pours first towards the side with the most room.
      const dir = free(reg[i + 1]) >= free(reg[i - 1]) ? 1 : -1;
      pour(i, dir === 1 ? -1 : 1, pour(i, dir, r.over));
    }
  });
  const spills: { from: K; into: K; start: number; len: number }[] = [];
  for (const r of reg) {
    let a = r.start;
    for (const x of r.fromL) { spills.push({ from: x.from, into: r.k, start: a, len: x.len }); a += x.len; }
    r.ownStart = a;
    let b = r.start + r.share;
    for (const x of r.fromR) { b -= x.len; spills.push({ from: x.from, into: r.k, start: b, len: x.len }); }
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

/** Small ring per meal: how much of each day target it covers, same colours and order. */
export function MealRing({ m, t, size = 40, hover, onHover }: { m: M; t: { c: number; p: number; f: number }; size?: number; hover?: K | null; onHover?: (k: K | null) => void }) {
  const id = useId().replace(/:/g, '');
  const live = useMounted();
  const { reg } = layout(live ? m : { kcal: 0, p: 0, c: 0, f: 0 }, t);
  const seg = (a: number, len: number) => ({ strokeDasharray: `${Math.max(0, len - 0.012)} 3`, strokeDashoffset: -(a + 0.006) });
  return (
    <svg className={`mring ${onHover ? 'live' : ''}`} width={size} height={size} viewBox="0 0 40 40" role="img" aria-label={`Koolhydraten ${fmt(m.c)} g, eiwitten ${fmt(m.p)} g, vetten ${fmt(m.f)} g`}>
      <Patterns id={id} />
      <g transform="rotate(-90 20 20)">
        {reg.map((x) => (
          <g key={x.k} className={hover && hover !== x.k ? 'w-dim' : ''}>
            <circle cx="20" cy="20" r="15" pathLength={1} className="mr-reg" stroke={`url(#${id}-ht-${x.k})`} style={seg(x.start, x.share)} />
            <circle cx="20" cy="20" r="15" pathLength={1} className="mr-fill" stroke={COL[x.k]} style={seg(x.start, Math.min(x.own, x.share))} />
          </g>
        ))}
        {onHover && reg.map((x) => (
          <circle
            key={`h${x.k}`}
            cx="20" cy="20" r="15" pathLength={1}
            className="mr-hit"
            style={seg(x.start, x.share)}
            tabIndex={0}
            aria-label={`${NAME[x.k]}: ${fmt(m[x.k])} g`}
            onPointerEnter={() => onHover(x.k)}
            onPointerLeave={() => onHover(null)}
            onFocus={() => onHover(x.k)}
            onBlur={() => onHover(null)}
            onClick={() => onHover(hover === x.k ? null : x.k)}
          />
        ))}
      </g>
    </svg>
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
/**
 * kcal with its macros nested beside it (in running text), or, where kcal sits on the right
 * of a row, the kcal as it was with the macros nested underneath.
 */
export const MacroLine = ({ m, right = false, suffix }: { m: { kcal: number; c: number; p: number; f: number }; right?: boolean; suffix?: string }) =>
  right ? (
    <span className="mline-r"><span><b>{Math.round(m.kcal).toLocaleString('nl-NL')}</b> kcal</span><MacroChips c={m.c} p={m.p} f={m.f} />{suffix && <em>{suffix}</em>}</span>
  ) : (
    <span className="mline"><b>{Math.round(m.kcal).toLocaleString('nl-NL')} kcal</b><MacroChips c={m.c} p={m.p} f={m.f} />{suffix && <em>{suffix}</em>}</span>
  );

/** What the three colours mean, for screens without the day summary (tooltips don't work on touch). */
export const MacroKey = ({ className = '', note = 'in gram' }: { className?: string; note?: string }) => (
  <p className={`mkey ${className}`} aria-hidden="true">
    {(['c', 'p', 'f'] as const).map((k) => <span key={k}><i style={{ background: COL[k] }} />{NAME[k]}</span>)}
    <span className="mkey-n">{note}</span>
  </p>
);

/**
 * kcal with a thin bar of where the energy comes from (carbs and protein 4 kcal per gram, fat 9).
 * Tapping the bar swaps it for the grams in colour; tapping again brings the bar back.
 */
export function KcalBar({ m }: { m: { kcal: number; c: number; p: number; f: number } }) {
  const [grams, setGrams] = useState(false);
  const e = { c: m.c * 4, p: m.p * 4, f: m.f * 9 };
  const toggle = (ev: SyntheticEvent) => { ev.stopPropagation(); ev.preventDefault(); setGrams((g) => !g); };
  return (
    <span className="kbar">
      <b>{Math.round(m.kcal).toLocaleString('nl-NL')} kcal</b>
      <span role="button" tabIndex={0} className={`kbar-t ${grams ? 'on' : ''}`} aria-pressed={grams} aria-label={grams ? 'Verdeling als balkje' : 'Toon de grammen'}
        title={grams ? undefined : `${g0(m.c)} g koolhydraten, ${g0(m.p)} g eiwitten, ${g0(m.f)} g vetten`}
        onClick={toggle} onPointerDown={(ev) => ev.stopPropagation()} onKeyDown={(ev) => (ev.key === 'Enter' || ev.key === ' ') && toggle(ev)}>
        {grams ? <MacroChips c={m.c} p={m.p} f={m.f} /> : (
          <span className="kbar-bar" aria-hidden="true">
            {(['c', 'p', 'f'] as const).map((k) => <span key={k} style={{ flexGrow: e[k], background: COL[k] }} />)}
          </span>
        )}
      </span>
    </span>
  );
}
/** A meal's ring with its share of the day's kcal in the middle. */
export const RingPct = ({ m, t, kcalTarget, size = 46 }: { m: M; t: { c: number; p: number; f: number }; kcalTarget: number; size?: number }) => (
  <span className="ring-pct" style={{ width: size, height: size }}>
    <MealRing m={m} t={t} size={size} />
    {m.kcal > 0 && <b aria-hidden="true">{Math.round((m.kcal / (kcalTarget || 1)) * 100)}%</b>}
  </span>
);
