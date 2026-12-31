import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { todayIso, useCounter } from '../lib/counter';
import { draft, keepDraft } from '../lib/keep';
import { sendToShoppingList } from '../lib/mealie';
import { amountOf, DAYS, DAYS_LONG, daysLeftN, evalR, inHuis, status, toggleIng, type Ing, type Recipe } from '../lib/model';
import { fuzzy } from '../lib/search';
import { useShop } from '../lib/shop';
import { shopList } from '../lib/shoplist';
import { useApp, type PastPlan } from '../state';
import { useUi } from '../ui/ctx';
import { BarActions, Btn, HoldButton, type MenuItem, SkelRows, SwipeRow, Toggle } from '../ui/fx';
import { I } from '../ui/icons';
import { fly, MainBar, Unfold, useGlide } from '../ui/motion';
import { Dot, Empty, Header } from '../ui/parts';

export function Lijst() {
  const { s, set, say, snap, byId, foods, lab, conn, onError, week, applyPlan } = useApp();
  const { go, desktop, plan } = useUi();
  const { ids, days, past, today, open: items, got: bought } = useShop();
  const [full, setFull] = useState<string | null>(null);
  const [add, setAdd0] = useState(() => draft<string>('lijst') ?? '');
  const setAdd = (v: string) => (keepDraft('lijst', v || undefined), setAdd0(v));
  const box = useRef<HTMLDivElement>(null);
  useGlide(box);
  const loading = s.loading || (s.dinner === null && !s.offline);
  const groups: [string, string, string, typeof items][] = [];
  const of = (group: string) => items.filter((x) => x.group === group);
  const longDay = (iso: string) => new Date(`${iso}T12:00`).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'short' }).replace('.', '');
  const dayName = (d: number) => `${DAYS_LONG[d % 7]} ${week[d].date}`;
  // Every recipe still to cook is here, also with everything in the house, so you can check it.
  for (const id of ids) {
    const on = days[id] ?? [];
    const name = (d: number) => (week[d].iso === todayIso() ? 'vandaag' : on.length > 1 ? `${DAYS[d % 7].toLowerCase()} ${week[d].date}` : dayName(d));
    groups.push([id, byId.get(id)?.t ?? 'Recept', on.length ? on.map(name).join(' en ') : 'gekozen', of(id)]);
  }
  if (of('vast').length) groups.push(['vast', 'Vaste voorraad aanvullen', 'Op uit Meestal in huis', of('vast')]);
  if (of('los').length) groups.push(['los', 'Zelf toegevoegd', '', of('los')]);

  // Inline validation for the add field.
  const term = add.trim();
  // What you typed is what goes on the list ("melk" is no Kokosmelk); what looks like it is one tap away.
  const key = term.toLowerCase();
  const best = foods.find((f) => f.k === key);
  const hits = term.length >= 2 && !best
    ? foods.filter((f) => fuzzy(term, f.label, f.cat)).sort((a, b) => Number(b.k.startsWith(key)) - Number(a.k.startsWith(key))).slice(0, 4) : [];
  const onList = items.some((i) => i.k === key);
  const st = best ? status(s, best.k) : 'none';
  const msg = !term
    ? ''
    : onList
      ? `${best?.label ?? term} staat al op je lijst.`
      : best && inHuis(s, best.k)
        ? `${best.label} is nog in huis${st === 'have' ? ` (nog ${daysLeftN(s, best.k)} d)` : ''}. Toch toevoegen kan.`
        : '';
  const doAdd = (k: string) => {
    if (!k || items.some((i) => i.k === k)) return;
    set((x) => {
      const dismissed = { ...x.dismissed };
      const b = { ...x.bought };
      delete dismissed[k];
      delete b[k];
      return { added: { ...x.added, [k]: Date.now() }, dismissed, bought: b };
    });
    setAdd('');
  };
  // Ticking an item puts it straight in the pantry; staples that ran out are back.
  const buy = (k: string) =>
    set((st2) => {
      const b = { ...st2.bought, [k]: true as const };
      if (st2.staples[k]) {
        const out = { ...st2.out };
        delete out[k];
        return { bought: b, out };
      }
      return inHuis(st2, k) || !foods.some((f) => f.k === k) ? { bought: b } : { ...toggleIng(st2, k), bought: b };
    });
  /** Not bought after all: back on the list, also when no recipe asks for it any more. */
  const unbuy = (k: string) =>
    set((st2) => {
      const b = { ...st2.bought };
      delete b[k];
      const have = { ...st2.have };
      delete have[k];
      const next = { ...st2, bought: b, have, out: st2.staples[k] ? { ...st2.out, [k]: true as const } : st2.out };
      const back = shopList(next, byId, week.map((w) => w.iso), todayIso(), lab).open.some((i) => i.k === k);
      return { bought: b, have, out: next.out, added: back ? st2.added : { ...st2.added, [k]: Date.now() } };
    });

  /** In or out of stock, from a recipe's full list. Out of stock puts it on the list, also when you had taken it off. */
  const stock = (i: Ing, listed = true) => {
    const u = snap();
    const had = inHuis(s, i.k);
    set((x) => {
      const dismissed = { ...x.dismissed };
      const b = { ...x.bought };
      delete dismissed[i.k];
      delete b[i.k];
      return { ...toggleIng(x, i.k), dismissed, bought: b };
    });
    say(had ? `${i.label} ${listed ? 'staat op je lijst' : 'is niet op voorraad'}` : `${i.label} staat in je keukenkast`, u);
  };

  const drop = (i: (typeof items)[number]) => {
    const u = snap();
    set((x) => {
      const added = { ...x.added };
      delete added[i.k];
      return { dismissed: { ...x.dismissed, [i.k]: true }, added };
    });
    say(`${i.label} van de lijst gehaald`, u);
  };

  /** Takes a recipe out of the plan: on this one day that has passed, or on every day still to come. */
  const unplan = (r: Recipe, day?: PastPlan) => {
    if (day) return void applyPlan({ ...s.plan }, `${r.t} is uit het plan`, day);
    const u = { ...snap(), plan: s.plan };
    if (s.picked === r.id) set({ picked: null });
    void applyPlan(Object.fromEntries(Object.entries(s.plan).filter(([d, p]) => +d < today || p.recipeId !== r.id)), null);
    say(`${r.t} is uit het plan`, u);
  };
  const head = (r: Recipe, day: string, todo: number, key: string, day0?: PastPlan) => (
    <SwipeRow desktop={desktop} label={r.t} second={{ label: 'Andere dag', icon: 'week', run: () => plan(r.id, day0 ? undefined : days[r.id]?.[0], day0) }} onRemove={() => unplan(r, day0)}>
      <RecipeHead r={r} day={day} todo={todo} open={full === key} onToggle={() => setFull(full === key ? null : key)} />
    </SwipeRow>
  );

  const [adding, setAdding] = useState(false);
  // Drawn at once: iOS only brings up the keyboard straight from the tap.
  const openAdd = () => (flushSync(() => setAdding(true)), document.querySelector('.content')?.scrollTo({ top: 0 }), document.getElementById('add')?.focus({ preventScroll: true }));
  const addBtn = <Btn variant="primary" icon="plus" full onClick={openAdd}>Iets toevoegen</Btn>;
  const emptyBought = () => {
    const u = snap();
    set((x) => {
      const added = { ...x.added };
      Object.keys(x.bought).forEach((k) => delete added[k]);
      return { bought: {}, added };
    });
    say('Gekocht leeggemaakt, alles blijft in je keukenkast', u);
  };

  const more: MenuItem[] = bought.length > 0 ? [{ label: 'Gekocht leegmaken', icon: 'trash', hold: true, onSelect: emptyBought }] : [];
  return (
    <div className="screen fill">
      <Header title="Boodschappenlijst" sub={loading ? 'Laden…' : `${items.length} te halen${bought.length ? ` · ${bought.length} gekocht` : ''}`} />
      <Unfold open={adding}>
        <form className="addf" onSubmit={(e) => (e.preventDefault(), doAdd(key))}>
          <div className="addf-h"><label htmlFor="add" className="addf-l">Iets toevoegen</label><button type="button" className="link" onClick={() => (setAdd(''), setAdding(false))}>Klaar</button></div>
          <div className={`addf-row ${onList ? 'invalid' : ''}`}>
            <input id="add" value={add} autoComplete="off" placeholder="Bijv. citroen of wc-papier" aria-describedby="add-msg" aria-invalid={onList} onChange={(e) => setAdd(e.target.value)}
              onKeyDown={(e) => (e.key === 'Escape' || (e.key === 'Enter' && !term)) && (e.preventDefault(), setAdd(''), setAdding(false))} />
            <Btn type="submit" variant="primary" icon="plus" disabled={!term || onList}>Op de lijst</Btn>
          </div>
          <p id="add-msg" className={`field-msg ${onList ? 'err' : ''}`} aria-live="polite">{msg}</p>
          {hits.length > 0 && !onList && (
            <div className="sugg" role="group" aria-label="Bedoel je">
              {hits.map((h) => (
                <button key={h.k} type="button" className="chip" onClick={() => doAdd(h.k)}>{h.label}</button>
              ))}
            </div>
          )}
        </form>
      </Unfold>
      {loading ? <div className="t-load" role="status" aria-label="De lijst wordt geladen"><SkelRows n={6} h={52} /></div> : groups.length === 0 && bought.length === 0 && past.length === 0 ? (
        <Empty icon="bag" title="Niets te halen" text="Plan een recept in; wat ontbreekt, en wat uit Meestal in huis op is, komt hier vanzelf." action={<Btn variant="ghost" onClick={() => go('week')}>Naar Weekplanner</Btn>} />
      ) : (
        <div className={desktop ? 'lgroups' : 'lgroups lone'} ref={box}>
          {groups.map(([k, t, sub, g]) => (
            <section key={k} className="lgroup">
              {byId.has(k) ? (
                head(byId.get(k)!, sub, g.length, k)
              ) : (
                <h2 className="ghead">
                  <span className="gh-t"><I n={k === 'vast' ? 'infinity' : 'plus'} s={15} />{t}</span>
                  {sub && <span>{sub}</span>}
                </h2>
              )}
              {byId.has(k) && <Unfold open={full === k}><AllIngs r={byId.get(k)!} times={days[k]?.length ?? 1} onStock={stock} /></Unfold>}
              {!(full === k && byId.has(k)) && g.length > 0 && <ul className="llist">
                {g.map((i) => {
                  const row = (
                    <button type="button" className="lrow-b" onClick={(ev) => {
                      const u = snap();
                      if (foods.some((f) => f.k === i.k)) fly(ev.currentTarget.querySelector('.ring'), desktop ? '[data-k="kast"]' : '.menu-btn');
                      buy(i.k);
                      say(`${i.label} gekocht${foods.some((f) => f.k === i.k) ? ' en in je keukenkast gezet' : ''}`, u);
                    }}>
                      <span className="ring" aria-hidden="true" />
                      <span className="lrow-l">{i.label}</span>
                      {i.amount && <span className="lrow-a">{i.amount}</span>}
                    </button>
                  );
                  return desktop ? (
                    <li key={i.k} data-g={i.k} className="lrow">{row}<HoldButton compact icon="x" label="Weg" ms={650} onConfirm={() => drop(i)} /></li>
                  ) : (
                    <li key={i.k} data-g={i.k}><SwipeRow desktop={false} label={i.label} onRemove={() => drop(i)}>{row}</SwipeRow></li>
                  );
                })}
              </ul>}
            </section>
          ))}
          {past.length > 0 && (
            <section className="lgroup l-past">
              <h2 className="ghead"><span className="gh-t"><I n="clock" s={15} />Verstreken</span><span>Telt niet mee op je lijst</span></h2>
              {past.map((p) => {
                const r = byId.get(p.recipeId)!, key = `past-${p.iso}`;
                return (
                  <div key={`${key}-${r.id}`}>
                    {head(r, longDay(p.iso), 0, key, p)}
                    <Unfold open={full === key}><AllIngs r={r} times={1} onStock={(i) => stock(i, ids.some((x) => byId.get(x)!.ings.some((j) => j.k === i.k)))} /></Unfold>
                  </div>
                );
              })}
            </section>
          )}
          {bought.length > 0 && (
            <section className="lgroup">
              <h2 className="ghead"><span className="gh-t"><I n="check" s={15} w={2.6} />Gekocht · staat in je keukenkast</span></h2>
              <ul className="llist">
                {bought.map((k) => (
                  <li key={k} data-g={k} className="lrow done">
                    <button type="button" className="lrow-b" onClick={() => unbuy(k)} aria-label={`${lab(k)}: terugzetten op de lijst`}>
                      <span className="ring on" aria-hidden="true"><I n="check" s={13} w={3} /></span>
                      <span className="lrow-l">{lab(k)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      {!desktop && (ids.length > 0 || past.length > 0) && <p className="help">Tik aan wat je hebt gekocht. Tik op een recept om alles te zien wat erin gaat. Schuif het naar links voor een andere dag of om het weg te halen.</p>}
      {!adding && !desktop && <MainBar desktop={false}><BarActions main={addBtn} more={more} /></MainBar>}
      {desktop && <MainBar desktop><BarActions
        second={<><Btn
                  variant="secondary"
                  icon="send"
                  full
                  done="Verstuurd"
                  disabled={!items.length}
                  run={async () => {
                    try {
                      const name = await sendToShoppingList(
                        conn(),
                        items.map((i) => (i.ing?.foodId ? { foodId: i.ing.foodId, unitId: i.ing.unitId, quantity: i.ing.q == null ? undefined : i.ing.q * i.times } : { note: i.label })),
                      );
                      say(`${items.length} items staan in je Mealie-lijst ${name}`);
                    } catch (e) {
                      onError(e, 'De lijst kon niet naar Mealie worden gestuurd');
                      throw e;
                    }
                  }}
                >
                  Naar Mealie
                </Btn></>}
        main={!adding && addBtn}
        more={more} /></MainBar>}
    </div>
  );
}

/** A recipe on the list. It unfolds to everything the recipe needs, so you can check what is in the house. */
function RecipeHead({ r, day, todo, open, onToggle }: { r: Recipe; day: string; todo: number; open: boolean; onToggle: () => void }) {
  const { s } = useApp();
  const { req, missing } = evalR(s, r);
  return (
    <h2 className="ghead gh-rec">
      <button type="button" aria-expanded={open} onClick={onToggle}>
        <span className="gh-t"><I n="koken" s={15} /><span>{r.t}{day && <small>{day}</small>}</span></span>
        <span className={`gh-n ${missing.length ? '' : 'st-ok'}`}>{missing.length ? `${req.length - missing.length} van ${req.length} in huis` : todo ? '' : 'Alles in huis'}</span>
        <I n="chevronDown" s={16} w={2.4} />
      </button>
    </h2>
  );
}
/** All ingredients of a recipe, missing ones first; tapping one says whether it is in the house. */
function AllIngs({ r, times, onStock }: { r: Recipe; times: number; onStock: (i: Ing) => void }) {
  const { s } = useApp();
  // The order is set when it unfolds, so a row stays under your finger when you change it.
  const [order] = useState(() => [...new Map(r.ings.map((i) => [i.k, i])).values()].sort((a, b) => Number(inHuis(s, a.k)) - Number(inHuis(s, b.k))).map((i) => i.k));
  return (
    <ul className="llist l-all">
      {order.map((k) => {
        const i = r.ings.find((x) => x.k === k);
        if (!i) return null;
        const ok = inHuis(s, k);
        const st = status(s, k);
        const amount = amountOf(i, times);
        return (
          <li key={k}>
            <button type="button" className="lrow-b" role="checkbox" aria-checked={ok} onClick={() => onStock(i)}>
              <Dot st={ok && st === 'none' ? 'altijd' : st} />
              <span className="lrow-l">{i.label}<small className={ok ? 'st-ok' : 'st-miss'}>{ok ? (st === 'have' ? `In huis, nog ${daysLeftN(s, k)} d` : 'Meestal in huis') : `Niet op voorraad${i.opt ? ', optioneel' : ''}`}</small></span>
              {amount && <span className="lrow-a">{amount}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function Settings() {
  const { s, set, logout, refresh, go } = useApp();
  const { products, targets } = useCounter();
  const { setPg } = useUi();
  const pref = (k: keyof typeof s.prefs) => (v: boolean) => set((x) => ({ prefs: { ...x.prefs, [k]: v } }));
  const host = (() => {
    try {
      return new URL(s.server).host;
    } catch {
      return s.server;
    }
  })();
  return (
    <div className="settings">
      <p className="set-h">Mealie</p>
      <div className="set-conn"><span className={s.offline ? 'conn-dot off' : 'conn-dot'} />{s.offline ? 'Niet bereikbaar: ' : 'Verbonden met '}<b>{host}</b>{s.self?.name ? <> als {s.self.name}</> : null}</div>
      <Btn variant="ghost" icon="undo" done="Bijgewerkt" run={refresh}>Recepten opnieuw ophalen</Btn>
      {products && (
        <>
          <p className="set-h">Caloriënteller</p>
          <button type="button" className="set-go" onClick={() => setPg({ goal: true })}><I n="pencil" s={20} /><span><b>Dagdoel</b><small>{targets.kcal.toLocaleString('nl-NL')} kcal per dag</small></span><I n="chevronRight" s={16} w={2.4} /></button>
          <button type="button" className="set-go" onClick={() => go('teller', '', true)}><I n="voeding" s={20} /><span><b>Voedingswaardes</b><small>Je producten met hun waarden en merken</small></span><I n="chevronRight" s={16} w={2.4} /></button>
        </>
      )}
      <p className="set-h">Weergave</p>
      <Toggle id="t1" on={s.prefs.macros} onChange={pref('macros')} label="Voedingswaarden bij recepten" hint="Per portie, uit Voedingswaardes." />
      <Toggle id="t2" on={s.prefs.onlyFull} onChange={pref('onlyFull')} label="Alleen wat je nu kunt maken" hint="Verbergt recepten waarvoor iets ontbreekt." />
      <p className="meta">Keukenkast, lijst en weekplan worden gedeeld met je huishouden in Mealie. Je Caloriënteller is van jou en staat op al je apparaten.</p>
      <div className="set-danger">
        <HoldButton icon="user" label="Afmelden op dit apparaat" onConfirm={() => void logout()} />
      </div>
    </div>
  );
}
