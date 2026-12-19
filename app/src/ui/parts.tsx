import { useState, type ReactNode } from 'react';
import { imageUrl } from '../lib/mealie';
import type { Recipe, Status as St } from '../lib/model';
import { useApp } from '../state';
import { I, type IconName } from './icons';

/** The recipe photo from Mealie; without one, a warm gradient with the first letter. */
export function Photo({ r, h, big }: { r: Recipe; h: number; big?: boolean }) {
  const { imageBase } = useApp();
  const [failed, setFailed] = useState(false);
  const hue = [...r.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7);
  const a = `hsl(${hue} 55% 34%)`;
  const b = `hsl(${(hue + 28) % 360} 60% 18%)`;
  if (r.image && !failed)
    return (
      <div className="photo" style={{ height: h }} aria-hidden="true">
        <img src={imageUrl(imageBase, r.id, big || h > 120 ? 'original' : 'min-original')} alt="" loading="lazy" onError={() => setFailed(true)} />
      </div>
    );
  return (
    <div className="photo" style={{ height: h, background: `radial-gradient(120% 90% at 20% 15%, ${a}, ${b})` }} aria-hidden="true">
      <svg viewBox="0 0 100 60" preserveAspectRatio="xMidYMid slice">
        <circle cx="72" cy="34" r="22" fill="rgba(0,0,0,.22)" />
        <circle cx="70" cy="31" r="20" fill={`hsl(${hue} 45% 62% / .35)`} />
        <circle cx="70" cy="31" r="13" fill={`hsl(${(hue + 40) % 360} 60% 70% / .35)`} />
        <circle cx="64" cy="26" r="3" fill="rgba(255,255,255,.35)" />
        <circle cx="76" cy="36" r="2.2" fill="rgba(255,255,255,.25)" />
      </svg>
      <span className="photo-i" style={{ fontSize: big ? 84 : Math.max(22, h * 0.42) }}>{r.t.charAt(0)}</span>
    </div>
  );
}

export function Dot({ st }: { st: St }) {
  return (
    <span className={`dot dot-${st}`} aria-hidden="true">
      {st === 'have' && <I n="check" s={14} w={3} />}
      {st === 'altijd' && <I n="infinity" s={14} w={1.8} />}
      {st === 'op' && <I n="x" s={13} w={3} />}
    </span>
  );
}

export function Header({ title, sub, children, back }: { title: string; sub?: ReactNode; children?: ReactNode; back?: ReactNode }) {
  return (
    <header className={`hdr ${title.length >= 15 ? 'hdr-long' : ''}`}>
      {back}
      <div className="hdr-row">
        <h1 className="hdr-t">{title}</h1>
        <div className="hdr-a">{children}</div>
      </div>
      {sub && <p className="hdr-s">{sub}</p>}
    </header>
  );
}

export function Empty({ icon, title, text, action }: { icon: IconName; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-ic"><I n={icon} s={26} /></span>
      <p className="empty-t">{title}</p>
      <p className="empty-x">{text}</p>
      {action}
    </div>
  );
}

/** Energy split: protein, carbs and fat as kcal shares. */
export function MacroBar({ p, c, f, kcal }: { p: number; c: number; f: number; kcal?: number }) {
  const e = [p * 4, c * 4, f * 9];
  const sum = e[0] + e[1] + e[2] || 1;
  const parts = [
    ['Eiwitten', p, e[0], 'm-p'],
    ['Koolh.', c, e[1], 'm-c'],
    ['Vetten', f, e[2], 'm-f'],
  ] as const;
  return (
    <div className="mbar">
      <div className="mbar-track" role="img" aria-label={`Energie: ${Math.round((e[0] / sum) * 100)}% eiwitten, ${Math.round((e[1] / sum) * 100)}% koolhydraten, ${Math.round((e[2] / sum) * 100)}% vetten`}>
        {parts.map(([l, , en, cls]) => <span key={l} className={cls} style={{ width: `${(en / sum) * 100}%` }} />)}
      </div>
      <div className="mbar-leg">
        {kcal != null && <span className="mbar-k"><b>{Math.round(kcal)}</b> kcal</span>}
        {parts.map(([l, g, , cls]) => (
          <span key={l}><i className={cls} />{l} <b>{(Math.round(g * 10) / 10).toString().replace('.', ',')} g</b></span>
        ))}
      </div>
    </div>
  );
}

/** The page shell for every nested page: back link to where you came from, title, body, sticky action bar. */
export function NestPage({ back, onBack, title, sub, actions, foot, className = '', children }: {
  back: string; onBack: () => void; title: string; sub?: ReactNode; actions?: ReactNode; foot?: ReactNode; className?: string; children: ReactNode;
}) {
  return (
    <div className={`screen fill nest-page ${className}`}>
      {back && (
        <div className="subnav">
          <button type="button" className="icon-btn with-l back" onClick={onBack}><I n="chevronLeft" s={18} w={2.4} /><span className="ib-l">{back}</span></button>
        </div>
      )}
      <Header title={title} sub={sub}>{actions}</Header>
      <div className="np-body">{children}</div>
      {foot && <div className="action-bar sticky">{foot}</div>}
    </div>
  );
}
