import { Header, OfflineBanner, useGoTab } from '../components/Chrome';
import { Icon } from '../components/Icon';
import { IngDot, isMissing } from '../components/IngDot';
import { Photo } from '../components/Photo';
import { status, toggleIng, type Recipe } from '../lib/model';
import { useApp } from '../state';

export const favLabel = (key: string) => (key === '__fav' ? 'Favorieten' : key);

export function openPrompt(set: ReturnType<typeof useApp>['set'], id: string) {
  set({ prompt: id, sheetMode: 'choose', conflict: null, moving: null });
}

type Card = { r: Recipe; e: ReturnType<ReturnType<typeof useApp>['evalR']> };

function Skeleton() {
  return (
    <div role="status" aria-label="Recepten laden uit Mealie" className="cards">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="skel-card">
          <div className="skel skel-thumb" />
          <div className="skel-lines">
            <div className="skel" style={{ width: '75%', height: 16 }} />
            <div className="skel" style={{ width: '45%', height: 12 }} />
            <div className="skel" style={{ width: '100%', height: 4, borderRadius: 2 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function OfflineCard() {
  const { s, set, refresh } = useApp();
  return (
    <div className="pad-16">
      <div role="alert" className="offline-card">
        <span className="offline-card-icon">
          <Icon name="cloudOff" size={28} stroke={1.8} />
        </span>
        <h2 className="display-24">Mealie is niet bereikbaar</h2>
        <p className="body-15 muted">
          We kunnen <strong className="text-strong">{s.server.replace(/^https?:\/\//, '')}</strong> nu niet bereiken. Controleer of je server aanstaat en of je
          met het juiste netwerk verbonden bent.
        </p>
        <p className="body-13 muted">Je voorraad staat veilig op dit apparaat. Recepten worden opnieuw opgehaald zodra Mealie weer reageert.</p>
        <div className="btn-row">
          <button type="button" className="btn-primary btn-48 btn-pad" onClick={() => void refresh()}>
            <Icon name="refresh" size={17} stroke={2.4} />
            Opnieuw proberen
          </button>
          <button type="button" className="btn-outline btn-48 btn-pad" onClick={() => set({ screen: 'connect' })}>
            Verbinding wijzigen
          </button>
        </div>
      </div>
    </div>
  );
}

function Stats({ e }: { e: Card['e'] }) {
  const n = e.missing.length;
  return (
    <>
      <span className="card-stats">
        <span className="stat-have">
          <Icon name="check" size={13} stroke={3} />
          {e.haveN} in huis
        </span>
        {n > 0 ? (
          <span className="stat-miss">
            <Icon name="plus" size={13} stroke={3} />
            {n} ontbreken
          </span>
        ) : (
          <span className="stat-have">· alles in huis</span>
        )}
      </span>
      <span aria-hidden="true" className="meter">
        <span style={{ width: `${Math.round((e.haveN / e.req.length) * 100)}%` }} />
      </span>
    </>
  );
}

function Ings({ r }: { r: Recipe }) {
  const { s, set, lab, desktop } = useApp();
  return (
    <ul className="card-ings">
      {r.ings.map((i) => {
        const st = status(s, i.k);
        const miss = isMissing(st);
        return (
          <li key={i.k}>
            <button
              type="button"
              className="ing-row"
              aria-label={`${lab(i.k)}: ${miss ? 'ontbreekt' : 'in huis'}. ${desktop ? 'Klik' : 'Tik'} om te wisselen.`}
              onClick={() => set((cur) => toggleIng(cur, i.k))}
            >
              <IngDot st={st} opt={i.opt} />
              <span className={miss && !i.opt ? 'ing-name miss' : 'ing-name'}>
                {i.label}
                {i.opt ? ' (optioneel)' : ''}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function PickButton({ r }: { r: Recipe }) {
  const { s, set } = useApp();
  if (s.picked === r.id)
    return (
      <button type="button" className="btn-secondary btn-50" onClick={() => set({ tab: 'recepten', view: r.id, prompt: null })}>
        Bekijk recept
        <Icon name="chevronRight" size={18} stroke={2.2} />
      </button>
    );
  return (
    <button type="button" className="btn-primary btn-50" onClick={() => openPrompt(set, r.id)}>
      Kies dit recept
    </button>
  );
}

// Wide screens show the opened card in a pane of its own instead of unfolding
// the row, so the grid of suggestions stays put while you compare.
function DetailPane({ sel }: { sel: Card | null }) {
  if (!sel)
    return (
      <aside className="sug-pane">
        <p className="pane-hint">Kies een recept om de ingrediënten te zien.</p>
      </aside>
    );
  const { r, e } = sel;
  return (
    <aside className="sug-pane" aria-label={r.t}>
      <div className="pane-photo">
        <Photo r={r} size="min-original" height={180} radius={16} />
      </div>
      <h2 className="display-22 pane-title">{r.t}</h2>
      {r.tags.length > 0 && <p className="pane-tags">{r.tags.join(' · ')}</p>}
      <div className="pane-stats">
        <Stats e={e} />
      </div>
      <Ings r={r} />
      <PickButton r={r} />
    </aside>
  );
}

export function Suggesties() {
  const { s, set, evalR, shownF, meals, favs, desktop } = useApp();
  const go = useGoTab();
  const haveCount = Object.keys(s.have).length;
  const stapleCount = Object.keys(s.staples).length;
  const favSet = new Set(favs);

  const meal = s.meal && meals.includes(s.meal) ? s.meal : null;

  const pass = (r: (typeof s.recipes)[number]) =>
    (!meal || r.tags.includes(meal)) && Object.keys(s.kact).every((key) => (key === '__fav' ? favSet.has(r.id) : r.tags.includes(key)));

  const cards: Card[] = s.recipes
    .filter(pass)
    .map((r) => ({ r, e: evalR(r) }))
    .filter((x) => x.e.req.length > 0)
    .sort(
      (a, b) =>
        (a.r.id === s.picked ? -1 : 0) - (b.r.id === s.picked ? -1 : 0) ||
        a.e.missing.length - b.e.missing.length ||
        b.e.used - a.e.used ||
        a.r.t.localeCompare(b.r.t, 'nl'),
    );

  const noCache = s.recipes.length === 0;
  const sel = cards.find((c) => c.r.id === s.open) ?? null;

  const grid = cards.length > 0 && (
    <div className="cards">
      {cards.map(({ r, e }) => {
        const open = s.open === r.id;
        const picked = s.picked === r.id;
        const cls = ['card', picked ? 'picked' : '', desktop && open ? 'sel' : ''].filter(Boolean).join(' ');
        return (
          <article key={r.id} className={cls}>
            <button
              type="button"
              className="card-head"
              aria-expanded={desktop ? undefined : open}
              aria-pressed={desktop ? open : undefined}
              onClick={() => set({ open: !desktop && open ? null : r.id })}
            >
              <div className="card-thumb">
                <Photo r={r} size="min-original" height={64} />
              </div>
              <div className="card-meta">
                {picked && <span className="tag-picked">Gekozen</span>}
                <span className="card-title clamp2">{r.t}</span>
                <Stats e={e} />
              </div>
              <span
                aria-hidden="true"
                className="card-chev"
                style={desktop ? undefined : { transform: open ? 'rotate(180deg)' : undefined }}
              >
                <Icon name={desktop ? 'chevronRight' : 'chevronDown'} size={20} stroke={2.2} />
              </span>
            </button>
            {!desktop && open && (
              <div className="card-body">
                <Ings r={r} />
                <PickButton r={r} />
              </div>
            )}
          </article>
        );
      })}
    </div>
  );

  const body = (
    <>
      {haveCount === 0 && (
        <div className="notice">
          <span className="notice-icon">
            <Icon name="jar" size={20} />
          </span>
          <div className="notice-body">
            <p className="notice-title">Nog niets aangevinkt</p>
            <p className="notice-text">Vink in Voorraad aan wat je in huis hebt, dan schuiven de beste recepten naar boven.</p>
            <button type="button" className="link-btn" onClick={() => go('voorraad')}>
              Naar Voorraad
              <Icon name="chevronRight" size={16} stroke={2.4} />
            </button>
          </div>
        </div>
      )}
      {s.loading && noCache && <Skeleton />}
      {s.offline && noCache && <OfflineCard />}
      {!noCache && cards.length === 0 && (
        <div className="empty-block">
          <p className="empty-title">Geen recepten met deze filters</p>
          <p className="empty-text">De filters volgen de tags en favorieten in Mealie. Voeg daar een tag toe of zet een filter uit.</p>
          <button type="button" className="link-btn" onClick={() => set({ kact: {}, meal: null })}>
            Filters wissen
          </button>
        </div>
      )}
      {grid}
    </>
  );

  return (
    <div className="tab-scroll">
      <Header
        title="Suggesties"
        sub={haveCount === 0 ? `Op basis van je ${stapleCount} vaste ingrediënten` : `Op basis van ${haveCount} in huis + ${stapleCount} altijd`}
      >
        <button type="button" className="hdr-icon" aria-label="Filters instellen" aria-haspopup="dialog" onClick={() => set({ fset: true })}>
          <Icon name="gear" size={19} stroke={1.8} />
        </button>
      </Header>
      {(meals.length > 0 || shownF.length > 0) && (
        <div role="group" aria-label="Filter suggesties" className="chips">
          {meals.length > 0 && (
            <span className="meal-pick">
              <select aria-label="Soort maaltijd" className={meal ? 'chip on' : 'chip'} value={meal ?? ''} onChange={(ev) => set({ meal: ev.target.value || null })}>
                <option value="">Alle maaltijden</option>
                {meals.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <span aria-hidden="true" className={meal ? 'meal-chev on' : 'meal-chev'}>
                <Icon name="chevronDown" size={16} stroke={2.4} />
              </span>
            </span>
          )}
          {shownF.map((key) => {
            const on = !!s.kact[key];
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                className={on ? 'chip on' : 'chip'}
                onClick={() =>
                  set((st) => {
                    const k = { ...st.kact };
                    if (k[key]) delete k[key];
                    else k[key] = true;
                    return { kact: k };
                  })
                }
              >
                {key === '__fav' && <Icon name="heart" size={15} stroke={2.2} />}
                {favLabel(key)}
              </button>
            );
          })}
        </div>
      )}
      {!noCache && <OfflineBanner />}
      {desktop ? (
        <div className="sug-cols">
          <div className="sug-main">{body}</div>
          {cards.length > 0 && <DetailPane sel={sel} />}
        </div>
      ) : (
        body
      )}
    </div>
  );
}
