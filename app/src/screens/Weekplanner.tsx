import { Header, useGoTab } from '../components/Chrome';
import { Icon } from '../components/Icon';
import { Photo } from '../components/Photo';
import { SwipeRow } from '../components/SwipeRow';
import { sendToShoppingList } from '../lib/mealie';
import { DAYS, DAYS_LONG, inHuis, toggleIng } from '../lib/model';
import { useShop, type ShopItem } from '../lib/shop';
import { useApp } from '../state';

function WeekPlan() {
  const { s, set, byId, evalR, week, applyPlan, desktop } = useApp();
  const go = useGoTab();
  return (
    <>
      <ul className="list">
        {DAYS.map((dn, d) => {
          const id = s.plan[d]?.recipeId;
          const r = id ? byId.get(id) : undefined;
          const e = r ? evalR(r) : null;
          const n = e?.missing.length ?? 0;
          const remove = () => {
            const plan = { ...s.plan };
            delete plan[d];
            set({ swipe: null });
            void applyPlan(plan, `${r?.t ?? ''} uit weekplan gehaald`);
          };
          return (
            <SwipeRow
              key={d}
              id={'w:' + d}
              className="row-btn wrow"
              ariaLabel={
                r
                  ? `${DAYS_LONG[d]}: ${r.t}. ${desktop ? 'Klik om te openen.' : 'Tik om te openen, veeg naar links om te verwijderen.'}`
                  : `${DAYS_LONG[d]}: nog niets gepland. ${desktop ? 'Klik' : 'Tik'} om een recept te kiezen.`
              }
              action={r ? { label: 'Verwijder', icon: 'trash', bg: 'var(--danger)', onClick: remove } : undefined}
              onFull={r ? remove : undefined}
              onTap={() => (r ? set({ picked: r.id, view: r.id, tab: 'recepten', serv: null, steps: {} }) : go('kiezen'))}
            >
              <span className="wrow-day">
                <span className="wrow-short">{dn}</span>
                <span className="wrow-date">{week[d].date}</span>
              </span>
              {r ? (
                <>
                  <span className="wrow-main">
                    <span className="wrow-title clamp2">{r.t}</span>
                    <span className="wrow-meta">
                      {r.min != null && <span>{r.min} min</span>}
                      <span className={n === 0 ? 'inline-ic strong text-green' : 'inline-ic strong text-red'}>
                        <Icon name={n === 0 ? 'check' : 'plus'} size={12} stroke={3} />
                        {n === 0 ? 'Alles in huis' : `Mist ${n}`}
                      </span>
                    </span>
                  </span>
                  <span className="wrow-thumb">
                    <Photo r={r} size="min-original" height={52} />
                  </span>
                </>
              ) : (
                <>
                  <span className="wrow-empty">Nog niets gepland</span>
                  <span className="text-accent flex">
                    <Icon name="plus" size={20} stroke={2.4} />
                  </span>
                </>
              )}
            </SwipeRow>
          );
        })}
      </ul>
      <p className="help">
        {desktop
          ? 'Klik een recept om het te openen, of een lege dag om iets te kiezen. Met het prullenbakje haal je een recept van de planning. Wat ontbreekt voor de hele week staat hiernaast bij Boodschappen.'
          : 'Tik een recept om het te openen, of een lege dag om iets te kiezen. Veeg naar links om een recept van de planning te halen. Wat ontbreekt voor de hele week staat bij Boodschappen.'}
      </p>
    </>
  );
}

function ShopRows({ items }: { items: ShopItem[] }) {
  const { set, say, snap, lab, desktop } = useApp();
  const dismiss = (k: string) => {
    const undo = snap();
    set((st) => ({ dismissed: { ...st.dismissed, [k]: true }, swipe: null }));
    say(`${lab(k)} verwijderd`, undo);
  };
  return (
    <ul className="list">
      {items.map((i) => (
        <SwipeRow
          key={i.k}
          id={'b:' + i.k}
          className="row-btn row-56 shop-row"
          ariaLabel={`${lab(i.k)}${i.amount ? ', ' + i.amount : ''}. ${desktop ? 'Klik' : 'Tik'} om af te vinken en op voorraad te zetten.`}
          action={{ label: 'Verwijder', icon: 'trash', bg: 'var(--danger)', onClick: () => dismiss(i.k) }}
          onFull={() => dismiss(i.k)}
          onTap={() =>
            set((st) => {
              const bought: Record<string, true> = { ...st.bought, [i.k]: true };
              // Afvinken zet het meteen op voorraad, zodat de rest van de app klopt.
              return inHuis(st, i.k) ? { bought } : { ...toggleIng(st, i.k), bought };
            })
          }
        >
          <span aria-hidden="true" className="ring24" />
          <span className="shop-label">{lab(i.k)}</span>
          <span className="shop-amount">{i.amount}</span>
        </SwipeRow>
      ))}
    </ul>
  );
}

function Shopping() {
  const { s, set, say, snap, lab, byId, plannedDay, desktop } = useShopCtx();
  const go = useGoTab();
  const { ids, open } = useShop();
  const bought = Object.keys(s.bought);
  const groups = ids
    .map((id) => {
      const r = byId.get(id)!;
      const day = plannedDay(id);
      const items = open.filter((i) => i.group === id);
      const sub = id === s.picked ? (day ? `Gekozen · ${day}` : 'Gekozen recept') : day ? `Gepland op ${day}` : '';
      return { id, title: r.t, sub, items };
    })
    .filter((g) => g.items.length > 0);
  const vr = open.filter((i) => i.group === 'voorraad');

  if (open.length === 0 && bought.length === 0)
    return (
      <div className="shop-empty">
        <span className="shop-empty-icon">
          <Icon name="bag" size={30} stroke={1.8} />
        </span>
        <p className="display-22 mt-6">Niets te halen</p>
        <p className="body-15 muted">Kies of plan een recept in Suggesties. Wat ontbreekt, en wat in je vaste voorraad op is, komt hier vanzelf te staan.</p>
        <button type="button" className="btn-primary btn-48 btn-pad-20 mt-6" onClick={() => go('kiezen')}>
          Naar Suggesties
        </button>
      </div>
    );

  return (
    <>
      {groups.map((g) => (
        <section key={g.id}>
          <h2 className="group-head">
            <span className="group-title">
              <Icon name="book" size={15} />
              {g.title}
            </span>
            {g.sub && <span className="group-sub">{g.sub}</span>}
          </h2>
          <ShopRows items={g.items} />
        </section>
      ))}
      {vr.length > 0 && (
        <section>
          <h2 className="group-head">
            <span className="group-title">
              <Icon name="infinity" size={15} stroke={1.7} />
              Vaste voorraad aanvullen
            </span>
          </h2>
          <ShopRows items={vr} />
        </section>
      )}
      {bought.length > 0 && (
        <section>
          <div className="bought-head">
            <h2 className="group-title">Gekocht</h2>
            <button
              type="button"
              className="link-btn link-40"
              onClick={() => {
                const undo = snap();
                set({ bought: {} });
                say('Lijst leeggemaakt, alles blijft op voorraad', undo);
              }}
            >
              Lijst leegmaken
            </button>
          </div>
          <ul className="list">
            {bought.map((k) => (
              <li key={k} className="list-item">
                <button
                  type="button"
                  className="row-btn row-52"
                  aria-label={`${lab(k)}: gekocht en op voorraad. ${desktop ? 'Klik' : 'Tik'} om terug te zetten.`}
                  onClick={() =>
                    set((st) => {
                      const bought = { ...st.bought };
                      delete bought[k];
                      return inHuis(st, k) ? { ...toggleIng(st, k), bought } : { bought };
                    })
                  }
                >
                  <span aria-hidden="true" className="dot24 dot-bought">
                    <Icon name="check" size={14} stroke={3} />
                  </span>
                  <span className="bought-label">{lab(k)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {open.length > 0 && (
        <p className="help">
          {desktop
            ? 'Klik om af te vinken; wat je afvinkt staat meteen op voorraad. Met het prullenbakje haal je iets van de lijst.'
            : 'Tik om af te vinken; wat je afvinkt staat meteen op voorraad. Veeg naar links om te verwijderen.'}
        </p>
      )}
    </>
  );
}

function useShopCtx() {
  const app = useApp();
  const plannedDay = (id: string) => {
    for (let d = 0; d < 7; d++) if (app.s.plan[d]?.recipeId === id) return DAYS_LONG[d];
    return '';
  };
  return { ...app, plannedDay };
}

export function Weekplanner() {
  const { s, set, say, conn, lab, onError, desktop } = useApp();
  const { open } = useShop();
  const planned = Object.keys(s.plan).length;
  const boughtN = Object.keys(s.bought).length;
  const shop = s.wview === 'shop';
  const send = async () => {
    if (open.length === 0) return say('Er staat niets op je lijst');
    try {
      await sendToShoppingList(
        conn(),
        open.map((i) =>
          i.ing?.foodId
            ? { foodId: i.ing.foodId, unitId: i.ing.unitId, quantity: i.ing.q ?? undefined }
            : { note: lab(i.k) },
        ),
      );
      say(`${open.length} items staan nu in je Mealie-boodschappenlijst`);
    } catch (e) {
      onError(e, 'De lijst kon niet naar Mealie worden gestuurd');
    }
  };
  const planSub = planned === 1 ? '1 recept gepland deze week' : `${planned} recepten gepland deze week`;
  const shopSub = `${open.length} te halen${boughtN ? ` · ${boughtN} gekocht` : ''}`;
  const toMealie = (
    <button type="button" className="hdr-pill" aria-label="Lijst naar Mealie sturen" onClick={() => void send()}>
      <Icon name="send" size={16} stroke={2.2} />
      Naar Mealie
    </button>
  );

  // Both halves fit next to each other on a wide screen, so the switch goes away.
  if (desktop)
    return (
      <div className="tab-scroll">
        <Header title="Weekplanner" sub={`${planSub} · ${shopSub}`}>
          {toMealie}
        </Header>
        <div className="wk-cols">
          <section className="wk-col" aria-label="Weekplan">
            <h2 className="pane-head">Weekplan</h2>
            <WeekPlan />
          </section>
          <section className="wk-col" aria-label="Boodschappen">
            <h2 className="pane-head">
              Boodschappen
              {open.length > 0 && <span className="pane-count">{open.length}</span>}
            </h2>
            <Shopping />
          </section>
        </div>
      </div>
    );

  return (
    <div className="tab-scroll">
      <Header title="Weekplanner" sub={shop ? shopSub : planSub}>
        {shop && toMealie}
      </Header>
      <div role="tablist" aria-label="Weergave" className="seg seg-sm">
        <button type="button" role="tab" aria-selected={!shop} onClick={() => set({ wview: 'plan', swipe: null })}>
          Weekplan
        </button>
        <button type="button" role="tab" aria-selected={shop} onClick={() => set({ wview: 'shop', swipe: null })}>
          Boodschappen
          {open.length > 0 && <span className="seg-count">{open.length}</span>}
        </button>
      </div>
      {shop ? <Shopping /> : <WeekPlan />}
      <div style={{ height: 120 }} />
    </div>
  );
}
