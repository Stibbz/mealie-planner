import { useState, type ReactNode } from 'react';
import { imageUrl } from '../lib/mealie';
import type { Recipe, Status as St } from '../lib/model';
import { useApp } from '../state';
import { Dish } from './dish';
import { I, type IconName } from './icons';

/** The recipe photo from Mealie; without one, a drawn dish. `data-photo` lets it grow into the recipe page and back. */
export function Photo({ r, h, big }: { r: Recipe; h: number; big?: boolean }) {
  const { imageBase } = useApp();
  const [failed, setFailed] = useState(false);
  return (
    <div className="photo" data-photo={r.id} data-hero={big || undefined} style={{ height: h }} aria-hidden="true">
      {r.image && !failed ? <img src={imageUrl(imageBase, r.id, big || h > 120 ? 'original' : 'min-original')} alt="" loading="lazy" onError={() => setFailed(true)} /> : <Dish r={r} now={big} />}
    </div>
  );
}

/** In the house, always in the house, ran out or not there. Round, because it is a state and not something you switch on or off. */
export function Dot({ st }: { st: St }) {
  return (
    <span className={`dot dot-${st}`} aria-hidden="true">
      {st === 'have' && <I n="check" s={14} w={3} />}
      {st === 'altijd' && <I n="infinity" s={14} w={1.8} />}
      {st === 'op' && <I n="x" s={13} w={3} />}
    </span>
  );
}

/** What this counts for, on top of a page where you change amounts. It stays in view while you scroll. */
/** How far from the top something has to stay clear of the total that sticks there. */
export const underSum = (el: Element) => { const h = el.closest('.nest-page')?.querySelector('.sum:not(.sum-sm)')?.getBoundingClientRect().height; return h ? h + 48 : 80; };

export function Sum({ m, label, title, small }: { m: { kcal: number; c: number; p: number; f: number }; label?: ReactNode; title?: string; small?: boolean }) {
  return (
    <section className={small ? 'sum sum-sm' : 'sum'} aria-label={title ? `Voedingswaarden, ${title.toLowerCase()}` : 'Voedingswaarden'}>
      {title && <h3 className="sum-t">{title}</h3>}
      <p className="sum-h"><span><b>{Math.round(m.kcal).toLocaleString('nl-NL')}</b> kcal</span>{label && <span>{label}</span>}</p>
      <MacroBar p={Math.round(m.p)} c={Math.round(m.c)} f={Math.round(m.f)} />
    </section>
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
    ['Koolh.', c, e[1], 'm-c'],
    ['Eiwitten', p, e[0], 'm-p'],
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
export function NestPage({ back, onBack, title, sub, top, actions, foot, className = '', children }: {
  back: string; onBack: () => void; title: string; sub?: ReactNode; top?: ReactNode; actions?: ReactNode; foot?: ReactNode; className?: string; children: ReactNode;
}) {
  return (
    <div className={`screen fill nest-page ${className}`}>
      {back && (
        <div className="subnav">
          <button type="button" className="icon-btn with-l back" onClick={onBack}><I n="chevronLeft" s={18} w={2.4} /><span className="ib-l">{back}</span></button>
        </div>
      )}
      <Header title={title} sub={sub}>{actions}</Header>
      {top}
      <div className="np-body">{children}</div>
      {foot && <div className="action-bar sticky">{foot}</div>}
    </div>
  );
}
