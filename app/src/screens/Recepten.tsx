import { Fragment } from 'react';
import { Header, OfflineBanner, Toolbar } from '../components/Chrome';
import { FilterChips, useRecipeFilter } from '../components/FilterChips';
import { Icon } from '../components/Icon';
import { IngDot } from '../components/IngDot';
import { Photo } from '../components/Photo';
import { markLastMade } from '../lib/mealie';
import { amountOf, consumeIngs, status, toggleIng, type Recipe } from '../lib/model';
import { useApp } from '../state';
import { openPrompt } from './Suggesties';

// Mealie steps may carry **bold** (oven temperatures); render just that.
function StepText({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}

function Detail({ r }: { r: Recipe }) {
  const { s, set, say, snap, evalR, recipeUrl, conn, onError, desktop } = useApp();
  const serv = s.serv ?? r.srv;
  const f = r.srv && serv ? serv / r.srv : 1;
  const e = evalR(r);
  const isPicked = s.picked === r.id;
  const close = () => set((st) => ({ picked: st.picked === r.id ? null : st.picked, view: null }));
  const cooked = () => {
    const undo = snap();
    set((st) => {
      return { ...consumeIngs(st, r.ings.map((i) => i.k)), picked: st.picked === r.id ? null : st.picked, view: null };
    });
    say(`${r.t} gekookt · gebruikte ingrediënten opgeruimd`, undo);
    markLastMade(conn(), r.slug).catch((err) => onError(err, 'Mealie kon niet bijwerken wanneer je dit voor het laatst kookte'));
  };
  const ings = (
    <>
      <h2 className="display-22 mt-26">Ingrediënten</h2>
      <ul className="plain">
        {r.ings.map((i) => {
          const st = status(s, i.k);
          const amount = amountOf(i, f);
          return (
            <li key={i.k}>
              <button
                type="button"
                className="ing-line"
                aria-label={`${i.label}. ${desktop ? 'Klik' : 'Tik'} om te wisselen.`}
                onClick={() => set((cur) => toggleIng(cur, i.k))}
              >
                <IngDot st={st} opt={i.opt} />
                <span className={i.opt && (st === 'none' || st === 'op') ? 'ing-line-text ing-optional' : 'ing-line-text'}>
                  {amount && <strong>{amount}</strong>} {i.label}
                  {i.q == null && i.unit ? `, ${i.unit}` : ''}
                  {i.opt ? ' (optioneel)' : ''}
                  {i.note && <span className="ing-note">, {i.note}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );

  const steps = (
    <>
      <h2 className="display-22 mt-28">Bereiding</h2>
      <ol className="plain">
        {r.steps.map((stp, n) => {
          const done = !!s.steps[n + 1];
          return (
            <li key={n}>
              <button
                type="button"
                className={done ? 'step done' : 'step'}
                aria-pressed={done}
                onClick={() =>
                  set((st) => {
                    const x = { ...st.steps };
                    if (x[n + 1]) delete x[n + 1];
                    else x[n + 1] = true;
                    return { steps: x };
                  })
                }
              >
                <span className="step-label">
                  {done ? (
                    <span className="step-dot on">
                      <Icon name="check" size={12} stroke={3} />
                    </span>
                  ) : (
                    <span className="step-dot" />
                  )}
                  Stap {n + 1}
                  {stp.title && <span className="step-title"> · {stp.title}</span>}
                </span>
                <span className="step-text">
                  <StepText text={stp.text} />
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );

  const actions = (
    <div className="stack-10 mt-22">
      <button type="button" className="btn-primary btn-52" onClick={cooked}>
        <Icon name="check" size={18} stroke={2.8} />
        Gekookt
      </button>
      <a href={recipeUrl(r)} target="_blank" rel="noopener" className="btn-dark btn-52">
        <Icon name="external" size={18} stroke={2.2} />
        Openen in Mealie
      </a>
    </div>
  );

  return (
    <div className="detail">
      <div className="detail-photo">
        <Photo r={r} size="original" height={desktop ? 320 : 300} radius={desktop ? 20 : 0} label />
        <button type="button" className="detail-close" aria-label={isPicked ? 'Recept niet meer kiezen' : 'Recept sluiten'} onClick={close}>
          <Icon name="x" size={20} stroke={2.4} />
        </button>
      </div>
      <div className="detail-body">
        <p className="eyebrow eyebrow-12">{isPicked ? 'Gekozen recept' : 'Recept'}{r.tags.length ? ' · ' + r.tags.join(' · ') : ''}</p>
        <h1 className="display-28">{r.t}</h1>
        <div className="facts">
          <div className="fact">
            <span className="fact-label">Totale tijd</span>
            <span className="fact-value">{r.min ? `${r.min} min` : '–'}</span>
          </div>
          <span aria-hidden="true" className="fact-sep" />
          <div className="fact">
            <span className="fact-label">Porties</span>
            {serv ? (
              <span className="stepper">
                <button type="button" aria-label="Minder porties" onClick={() => set({ serv: Math.max(1, serv - 1) })}>
                  <Icon name="minus" size={16} stroke={2.6} />
                </button>
                <span className="fact-value stepper-n">{serv}</span>
                <button type="button" aria-label="Meer porties" onClick={() => set({ serv: Math.min(24, serv + 1) })}>
                  <Icon name="plus" size={16} stroke={2.6} />
                </button>
              </span>
            ) : (
              <span className="fact-value">–</span>
            )}
          </div>
          <span aria-hidden="true" className="fact-sep" />
          <div className="fact">
            <span className="fact-label">In huis</span>
            <span className="fact-value">
              {e.haveN} / {e.req.length}
            </span>
          </div>
        </div>
        {e.missing.length > 0 ? (
          <button type="button" className="miss-banner" onClick={() => set({ tab: 'boodschappen', wview: 'shop', swipe: null })}>
            <Icon name="bag" size={18} />
            <span>{e.missing.length} ontbreken · staan op je boodschappenlijst</span>
            <Icon name="chevronRight" size={16} stroke={2.4} />
          </button>
        ) : (
          <p className="allin-banner">
            <Icon name="check" size={18} stroke={2.8} />
            Alles in huis
          </p>
        )}
        {desktop ? (
          <div className="detail-cols">
            <div className="detail-col">
              {ings}
              {actions}
            </div>
            <div className="detail-col">{steps}</div>
          </div>
        ) : (
          <>
            {ings}
            {steps}
            {actions}
          </>
        )}
        <button type="button" className="btn-outline btn-52 show-all" onClick={() => set({ view: null })}>
          Toon alle recepten ({s.recipes.length - 1})
          <Icon name="chevronDown" size={18} stroke={2.2} />
        </button>
      </div>
    </div>
  );
}

function List() {
  const { s, set, evalR, byId, desktop } = useApp();
  const { pass } = useRecipeFilter();
  const rq = s.rq.trim().toLowerCase();
  const picked = s.picked ? byId.get(s.picked) : undefined;
  const list = s.recipes.filter(
    (r) => r.id !== s.picked && pass(r) && (!rq || r.t.toLowerCase().includes(rq) || r.ings.some((i) => i.k.includes(rq))),
  );
  if (s.rsort === 'naam') list.sort((a, b) => a.t.localeCompare(b.t, 'nl'));
  else if (s.rsort === 'ontbreekt') list.sort((a, b) => evalR(a).missing.length - evalR(b).missing.length || a.t.localeCompare(b.t, 'nl'));
  else if (s.rsort === 'tijd') list.sort((a, b) => (a.min ?? Infinity) - (b.min ?? Infinity) || a.t.localeCompare(b.t, 'nl'));
  return (
    <>
      <Header title="Recepten" sub={desktop ? `${s.recipes.length} recepten in Mealie` : undefined} />
      {picked && (
        <button type="button" className="back-banner" onClick={() => set({ view: picked.id })}>
          <Icon name="chevronLeft" size={18} stroke={2.4} />
          <span className="ellipsis">Terug naar {picked.t}</span>
        </button>
      )}
      <FilterChips />
      <Toolbar
        id="rq"
        label="Zoek recept"
        value={s.rq}
        placeholder="Zoek op recept of ingrediënt"
        onChange={(v) => set({ rq: v })}
        sort={s.rsort}
        sorts={[
          ['standaard', 'standaard'],
          ['naam', 'naam'],
          ['ontbreekt', 'minst ontbrekend'],
          ['tijd', 'bereidingstijd'],
        ]}
        onSort={(v) => set({ rsort: v })}
      />
      <OfflineBanner />
      {s.recipes.length > 0 && list.length === 0 && (
        <div className="empty-block">
          <p className="empty-title">Geen recepten gevonden</p>
          <p className="empty-text">Niets past bij je zoekterm en filters. Nieuwe recepten en tags voeg je toe in Mealie; ze verschijnen hier vanzelf.</p>
          <button type="button" className="link-btn" onClick={() => set({ rq: '', kact: {}, meal: null })}>
            Zoekterm en filters wissen
          </button>
        </div>
      )}
      {list.length > 0 && (
        <div className="grid">
          {list.map((r) => {
            const n = evalR(r).missing.length;
            return (
              <button key={r.id} type="button" className="tile" aria-label={`Kies ${r.t}`} onClick={() => openPrompt(set, r.id)}>
                <Photo r={r} size="min-original" height={desktop ? 168 : 150} radius={16} label />
                <span className="tile-title clamp2">{r.t}</span>
                <span className="tile-meta">
                  {r.min != null && (
                    <span className="inline-ic">
                      <Icon name="clock" size={13} />
                      {r.min} min
                    </span>
                  )}
                  <span className={n === 0 ? 'inline-ic strong text-green' : 'inline-ic strong text-red'}>
                    <Icon name={n === 0 ? 'check' : 'plus'} size={13} stroke={3} />
                    {n === 0 ? 'Alles in huis' : `Mist ${n}`}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

export function Recepten() {
  const { s, byId } = useApp();
  const viewed = s.view ? byId.get(s.view) : undefined;
  return <div className="tab-scroll">{viewed ? <Detail r={viewed} /> : <List />}</div>;
}
