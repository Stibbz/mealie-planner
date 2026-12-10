import type { MouseEvent, ReactNode } from 'react';
import { baseDays, daysLeft, daysLeftN, extendIng, shortenIng, status, TIERS, toggleIng, withDays } from '../lib/model';
import { useApp } from '../state';
import { Icon } from './Icon';

export function useIngActions() {
  const app = useApp();
  const { s, set, say, snap, lab } = app;

  const setStaple = (k: string, on: boolean) => {
    const undo = snap();
    set((st) => {
      const staples = { ...st.staples };
      const have = { ...st.have };
      const extra = { ...st.extra };
      const out = { ...st.out };
      if (on) {
        staples[k] = true;
        delete have[k];
        delete extra[k];
      } else delete staples[k];
      delete out[k];
      return { staples, have, extra, out, swipe: null };
    });
    say(lab(k) + (on ? ' staat nu bij Meestal in huis' : ' is niet meer Meestal in huis'), undo);
  };

  const tick = (k: string) => {
    const before = status(app.s, k);
    set((cur) => toggleIng(cur, k));
    if (before === 'none' && toggleIng(app.s, k).life !== app.s.life) say(lab(k) + ' ging langer mee dan gedacht, schatting aangepast');
    else if (before === 'altijd') say(lab(k) + ' is op en staat op je boodschappenlijst');
  };

  const addDay = (k: string) => set(extendIng(app.s, k, 1));
  const dropDay = (k: string) => set(shortenIng(app.s, k));
  const setDays = (k: string, days: number) => set((st) => ({ life: withDays(st.life, k, days) }));

  return { s, setStaple, tick, addDay, dropDay, setDays };
}

interface Props {
  k: string;
  label: ReactNode;
  name: string;
  hint?: string;
  optional?: boolean;
}

// Ingredient card shared by Voorraad and the opened recipe in Suggesties. The
// dot ticks it, the days button counts what is left (left click +1, right
// click -1), the infinity button makes it Meestal in huis and the rest of the
// row folds out the shelf-life tools.
export function IngCard({ k, label, name, hint, optional }: Props) {
  const { s, set } = useApp();
  const { setStaple, tick, addDay, dropDay, setDays } = useIngActions();
  const id = 'v:' + k;
  const open = s.swipe === id;
  const st = status(s, k);
  const isS = !!s.staples[k];
  const subA = st === 'have' ? 'In huis' : st === 'altijd' ? 'Meestal in huis' : st === 'op' ? 'Op' : (optional ? 'Optioneel, niet nodig' : (hint ?? 'Niet in huis'));
  const subB = st === 'have' ? ' · ' + daysLeft(s, k) : st === 'op' ? ' · staat op je boodschappenlijst' : '';
  const word = st === 'have' ? 'in huis' : st === 'altijd' ? 'meestal in huis' : st === 'op' ? 'op' : 'niet in huis';
  const n = st === 'have' ? daysLeftN(s, k) : 0;
  const bd = baseDays(s, k);

  const onDays = (e: MouseEvent) => {
    e.preventDefault();
    if (e.type === 'contextmenu') dropDay(k);
    else addDay(k);
  };

  return (
    <li className={['srow', 'icard', open ? 'srow-open' : '', optional && (st === 'none' || st === 'op') ? 'icard-opt' : ''].filter(Boolean).join(' ')}>
      <div className="srow-front">
        <button type="button" className="icard-dot" aria-label={`${name}: ${word}. Klik om te wisselen.`} onClick={() => tick(k)}>
          <span aria-hidden="true" className={`dot26 dot-${st}`}>
            {st === 'have' && <Icon name="check" size={15} stroke={3} />}
            {st === 'altijd' && <Icon name="infinity" size={14} stroke={1.7} />}
            {st === 'op' && <Icon name="x" size={14} stroke={3} />}
          </span>
        </button>
        <button type="button" className="icard-main" aria-expanded={open} aria-label={`Opties voor ${name}`} onClick={() => set({ swipe: open ? null : id })}>
          <span className="row-text">
            <span className="row-label">{label}</span>
            <span className="row-sub">
              <span className={`sub-${st}`}>{subA}</span>
              {subB}
            </span>
          </span>
        </button>
        {st === 'have' && (
          <button
            type="button"
            className="icard-btn icard-days"
            title="Klik: een dag erbij · rechtsklik: een dag eraf"
            aria-label={`${name}: nog ${n} ${n === 1 ? 'dag' : 'dagen'}. Klik voor een dag erbij, rechtsklik voor een dag eraf.`}
            onClick={onDays}
            onContextMenu={onDays}
          >
            {n}d
          </button>
        )}
        <button
          type="button"
          className={isS ? 'icard-btn on' : 'icard-btn'}
          title="Meestal in huis"
          aria-label={isS ? `${name}: niet meer meestal in huis` : `${name}: meestal in huis maken`}
          aria-pressed={isS}
          onClick={() => setStaple(k, !isS)}
        >
          <Icon name="infinity" size={18} stroke={1.7} />
        </button>
      </div>
      {open && (
        <div className="srow-tools">
          <button type="button" className="sp-btn" style={{ width: 36 }} aria-label={`${name}: een dag korter`} onClick={() => setDays(k, bd - 1)}>
            <b>−</b>
          </button>
          <span className="sp-days" aria-hidden="true">
            {bd} d
          </span>
          <button type="button" className="sp-btn" style={{ width: 36 }} aria-label={`${name}: een dag langer`} onClick={() => setDays(k, bd + 1)}>
            <b>+</b>
          </button>
          {TIERS.map((t) => (
            <button
              key={t.label}
              type="button"
              className={bd === t.days ? 'sp-btn on' : 'sp-btn'}
              style={{ width: 48 }}
              aria-label={`${name}: ${t.label.toLowerCase()} op voorraad, ${t.days} dagen`}
              onClick={() => setDays(k, t.days)}
            >
              {t.label}
              <b>{t.days}</b>
            </button>
          ))}
          {optional && <span className="row-sub">optioneel in dit recept</span>}
        </div>
      )}
    </li>
  );
}
