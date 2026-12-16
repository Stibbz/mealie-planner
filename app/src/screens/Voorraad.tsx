import { useRef } from 'react';
import { Header, OfflineBanner, Toolbar } from '../components/Chrome';
import { Icon } from '../components/Icon';
import { IngCard } from '../components/IngCard';
import { SwipeRow } from '../components/SwipeRow';
import { baseDays, daysLeft, daysLeftN, extendIng, status, TIERS, toggleIng, withDays } from '../lib/model';
import { useApp } from '../state';

export function Voorraad() {
  const app = useApp();
  const { s, set, say, snap, foods, lab, desktop } = app;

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

  const setDays = (k: string, days: number) => set((st) => ({ life: withDays(st.life, k, days) }));

  const rankUsage = useRef(s.usage);
  const extend = (k: string) => {
    const undo = snap();
    const next = extendIng(app.s, k);
    set(next);
    say(`${lab(k)}: ${daysLeft({ ...app.s, ...next }, k)} in huis`, undo);
  };

  const q = s.q.trim().toLowerCase();
  const statusRank = (k: string) => {
    const t = status(s, k);
    return t === 'have' ? 0 : t === 'altijd' ? 1 : t === 'op' ? 2 : 3;
  };
  const byName = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, 'nl');
  const ranked = foods
    .map((f) => ({ f, score: f.n + (rankUsage.current[f.k] ?? 0) * 6 }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.f)
    .filter((f) => !q || f.label.toLowerCase().includes(q));
  if (s.vsort === 'naam') ranked.sort(byName);
  else if (s.vsort === 'status') ranked.sort((a, b) => statusRank(a.k) - statusRank(b.k) || byName(a, b));
  else if (s.vsort === 'dagen')
    ranked.sort((a, b) => (status(s, a.k) === 'have' ? daysLeftN(s, a.k) : Infinity) - (status(s, b.k) === 'have' ? daysLeftN(s, b.k) : Infinity) || byName(a, b));

  const haveCount = Object.keys(s.have).length;
  const stapleCount = Object.keys(s.staples).length;
  const tabIndex = desktop ? undefined : -1;

  return (
    <div className="tab-scroll">
      <Header title="Voorraad" sub={`${haveCount} op voorraad · ${stapleCount} meestal in huis`}>
        {!desktop && (
          <button type="button" className="btn-text btn-44" onClick={() => set({ screen: 'macros' })}>
            Voedingswaarden
          </button>
        )}
      </Header>
      <section className="vinfo" aria-label="Uitleg">
        <div className="vinfo-row">
          <span aria-hidden="true" className="dot26 dot-altijd">
            <Icon name="infinity" size={14} stroke={1.7} />
          </span>
          <p>
            <strong>Meestal in huis</strong>: ingrediënten die je meestal wel in huis hebt. Zodra je deze items markeert als niet op voorraad, eindigen ze direct op de boodschappenlijst.
          </p>
        </div>
        <div className="vinfo-row">
          <span aria-hidden="true" className="dot26 dot-have">
            <Icon name="check" size={15} stroke={3} />
          </span>
          <p>
            <strong>Op voorraad</strong>: ingrediënten die je nu op voorraad hebt. De tijdsindicatie is geen houdbaarheidsdatum, maar geeft aan na hoeveel tijd ze automatisch weer worden gemarkeerd als “niet op voorraad”. Dit helpt om je voorraad actueel te houden.
          </p>
        </div>
        <div className="vinfo-row">
          <span aria-hidden="true" className="dot26 dot-none" />
          <p>
            <strong>Niet op voorraad</strong>.
          </p>
        </div>
      </section>
      <Toolbar
        id="vq"
        label="Zoek in voorraad"
        value={s.q}
        placeholder="Zoek ingrediënt"
        onChange={(v) => set({ q: v, swipe: null })}
        sort={s.vsort}
        sorts={[
          ['gebruik', 'meest gebruikt'],
          ['naam', 'naam'],
          ['status', 'op voorraad eerst'],
          ['dagen', 'bijna op'],
        ]}
        onSort={(v) => set({ vsort: v })}
      />
      <OfflineBanner />
      {s.loading && foods.length === 0 && <p className="empty-card">Ingrediënten ophalen uit Mealie…</p>}
      {!s.loading && ranked.length === 0 && q && (
        <p className="empty-card">Geen ingrediënt gevonden voor “{s.q.trim()}”. De lijst komt uit de recepten in Mealie.</p>
      )}
      {ranked.length > 0 && desktop && (
        <ul className="list">
          {ranked.map((f) => (
            <IngCard key={f.k} k={f.k} name={f.label} label={f.label} hint={`in ${f.n} ${f.n === 1 ? 'recept' : 'recepten'}`} />
          ))}
        </ul>
      )}
      {ranked.length > 0 && !desktop && (
        <ul className="list">
          {ranked.map((f) => {
            const k = f.k;
            const st = status(s, k);
            const isS = !!s.staples[k];
            const subA = st === 'have' ? 'In huis' : st === 'altijd' ? 'Meestal in huis' : st === 'op' ? 'Op' : `in ${f.n} ${f.n === 1 ? 'recept' : 'recepten'}`;
            const subB = st === 'have' ? ' · ' + daysLeft(s, k) : st === 'op' ? ' · staat op je boodschappenlijst' : '';
            const word = st === 'have' ? 'in huis' : st === 'altijd' ? 'meestal in huis' : st === 'op' ? 'op' : 'niet in huis';
            return (
              <SwipeRow
                key={k}
                id={'v:' + k}
                className="row-btn row-58 vrow-main"
                ariaLabel={
                  desktop
                    ? `${f.label}: ${word}. Klik om te wisselen.`
                    : `${f.label}: ${word}. Tik om te wisselen, houd ingedrukt voor Meestal in huis.`
                }
                openWidth={300}
                back={
                  <>
                    <button type="button" tabIndex={tabIndex} className="sp-btn" style={{ width: 36 }} aria-label={`${f.label}: een dag korter`} onClick={() => setDays(k, baseDays(s, k) - 1)}>
                      <b>−</b>
                    </button>
                    <span className="sp-days" aria-hidden="true">
                      {baseDays(s, k)} d
                    </span>
                    <button type="button" tabIndex={tabIndex} className="sp-btn" style={{ width: 36 }} aria-label={`${f.label}: een dag langer`} onClick={() => setDays(k, baseDays(s, k) + 1)}>
                      <b>+</b>
                    </button>
                    {TIERS.map((t) => (
                      <button
                        key={t.label}
                        type="button"
                        tabIndex={tabIndex}
                        className={baseDays(s, k) === t.days ? 'sp-btn on' : 'sp-btn'}
                        style={{ width: 48 }}
                        aria-label={`${f.label}: ${t.label.toLowerCase()} op voorraad, ${t.days} dagen`}
                        onClick={() => setDays(k, t.days)}
                      >
                        {t.label}
                        <b>{t.days}</b>
                      </button>
                    ))}
                    <button
                      type="button"
                      tabIndex={tabIndex}
                      className={isS ? 'sp-btn on' : 'sp-btn'}
                      style={{ width: 44 }}
                      aria-label={isS ? `${f.label}: niet meer meestal in huis` : `${f.label}: meestal in huis maken`}
                      aria-pressed={isS}
                      onClick={() => setStaple(k, !isS)}
                    >
                      <Icon name="infinity" size={18} stroke={1.7} />
                    </button>
                  </>
                }
                onTap={() => {
                  const before = status(app.s, k);
                  set((cur) => toggleIng(cur, k));
                  if (before === 'none' && toggleIng(app.s, k).life !== app.s.life) say(lab(k) + ' ging langer mee dan gedacht, schatting aangepast');
                  else if (before === 'altijd') say(lab(k) + ' is op en staat op je boodschappenlijst');
                }}
                onLongPress={() => setStaple(k, !isS)}
                trailing={
                  st === 'have' && (
                    <button type="button" className="vrow-ext" aria-label={`${f.label}: nog een week in huis houden`} onClick={() => extend(k)}>
                      +1w
                    </button>
                  )
                }
              >
                <span aria-hidden="true" className={`dot26 dot-${st}`}>
                  {st === 'have' && <Icon name="check" size={15} stroke={3} />}
                  {st === 'altijd' && <Icon name="infinity" size={14} stroke={1.7} />}
                  {st === 'op' && <Icon name="x" size={14} stroke={3} />}
                </span>
                <span className="row-text">
                  <span className="row-label">{f.label}</span>
                  <span className="row-sub">
                    <span className={`sub-${st}`}>{subA}</span>
                    {subB}
                  </span>
                </span>
              </SwipeRow>
            );
          })}
        </ul>
      )}
      <p className="help help-bottom">
        {desktop ? 'Klik' : 'Tik'} om aan te vinken wat je in huis hebt.{' '}
        {desktop ? 'Klik op een rij' : 'Veeg naar links'} om te kiezen hoe lang je iets gemiddeld in huis hebt: kort (7 dagen), middel (14) of lang (30), of met + en −
        per dag. {desktop && 'De dagenknop telt wat er nog over is: klik voor een dag erbij, rechtsklik voor een dag eraf. '}De knop met <span className="text-violet">∞</span>
        {desktop ? '' : ' (of ingedrukt houden)'} zet het bij Meestal in huis; dat gaat niet vanzelf uit. Wat je aanvinkt gaat na die tijd
        vanzelf uit. Dat is geen houdbaarheidsdatum maar een schatting, zodat je voorraad klopt ook als je iets tussendoor opeet. Met ‘+1w’ houd je het een week langer.
        De app past de schatting per ingrediënt aan op wat je uitvinkt, verlengt, kookt of snel weer aanvinkt.
      </p>
    </div>
  );
}
