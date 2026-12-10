import { Header, OfflineBanner, Toolbar, useGoTab } from '../components/Chrome';
import { FilterChips, useRecipeFilter } from '../components/FilterChips';
import { Icon } from '../components/Icon';
import { IngCard } from '../components/IngCard';
import { IngDot, isMissing } from '../components/IngDot';
import { Photo } from '../components/Photo';
import { status, toggleIng, type Recipe } from '../lib/model';
import { useApp } from '../state';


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

function Ings({ r, cards }: { r: Recipe; cards?: boolean }) {
  const { s, set, lab, desktop } = useApp();
  if (cards) {
    const rank = (i: Recipe['ings'][number]) => {
      const st = status(s, i.k);
      return st === 'have' ? 2 : st === 'altijd' ? 3 : i.opt ? 1 : 0;
    };
    const sorted = [...r.ings].sort((a, b) => rank(a) - rank(b));
    return (
      <ul className="ing-cards">
        {sorted.map((i) => (
          <IngCard key={i.k} k={i.k} name={i.label} optional={i.opt} hint="Ontbreekt" label={i.label} />
        ))}
      </ul>
    );
  }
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
      <Ings r={r} cards />
      <PickButton r={r} />
    </aside>
  );
}

export function Suggesties() {
  const { s, set, evalR, desktop } = useApp();
  const go = useGoTab();
  const haveCount = Object.keys(s.have).length;
  const stapleCount = Object.keys(s.staples).length;
  const { pass } = useRecipeFilter();

  const sq = s.sq.trim().toLowerCase();
  const byTitle = (a: Card, b: Card) => a.r.t.localeCompare(b.r.t, 'nl');
  const order: Record<string, (a: Card, b: Card) => number> = {
    match: (a, b) =>
      (a.r.id === s.picked ? -1 : 0) - (b.r.id === s.picked ? -1 : 0) || a.e.missing.length - b.e.missing.length || b.e.used - a.e.used || byTitle(a, b),
    naam: byTitle,
    tijd: (a, b) => (a.r.min ?? Infinity) - (b.r.min ?? Infinity) || byTitle(a, b),
    inhuis: (a, b) => b.e.haveN - a.e.haveN || byTitle(a, b),
  };
  const cards: Card[] = s.recipes
    .filter(pass)
    .filter((r) => !sq || r.t.toLowerCase().includes(sq) || r.ings.some((i) => i.k.includes(sq) || i.label.toLowerCase().includes(sq)))
    .map((r) => ({ r, e: evalR(r) }))
    .filter((x) => x.e.req.length > 0)
    .sort(order[s.ssort] ?? order.match);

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
          <button type="button" className="link-btn" onClick={() => set({ kact: {}, meal: null, sq: '' })}>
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
        sub={haveCount === 0 ? `Op basis van je ${stapleCount} vaste ingrediënten` : `Op basis van ${haveCount} in huis + ${stapleCount} meestal`}
      >
        <button type="button" className="hdr-icon" aria-label="Filters instellen" aria-haspopup="dialog" onClick={() => set({ fset: true })}>
          <Icon name="gear" size={19} stroke={1.8} />
        </button>
      </Header>
      <FilterChips />
      <Toolbar
        id="sq"
        label="Zoek recept"
        value={s.sq}
        placeholder="Zoek op recept of ingrediënt"
        onChange={(v) => set({ sq: v })}
        sort={s.ssort}
        sorts={[
          ['match', 'beste match'],
          ['naam', 'naam'],
          ['tijd', 'bereidingstijd'],
          ['inhuis', 'meeste in huis'],
        ]}
        onSort={(v) => set({ ssort: v })}
      />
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
