import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ApiError, dayMacros, dropEntry, emptyDay, ensureInfo, ensureRecipe, ensureServing, entryMacros, foodEntry, freshServing, gramsOf, isOwn, isoOf, isWeightUnit, loadCounter, MEAL_LIST,
  mealMacros, newId, newOwnId, OWN_TAG, ownRecipes, pickVariant, putEntry, recipeEntry, recipeOf, saveOwnRecipe, servingOf, setTargets, syncWeek, thisWeek, todayIso,
  useCounter, type Entry, type M, type MealKey,
} from '../lib/counter';
import { DAYS, DAYS_LONG, daysLeftN, evalR, fmtQty, inHuis, status, toggleIng, type Pantry, type Recipe } from '../lib/model';
import { draft, keepDraft } from '../lib/keep';
import { fuzzy } from '../lib/search';
import { roomFor, suggest } from '../lib/suggest';
import { useApp } from '../state';
import { useUi } from '../ui/ctx';
import { Btn, HoldButton, Nested, PillTabs, reduced, SwipeRow } from '../ui/fx';
import { I } from '../ui/icons';
import { DraftNote, fly, MainBar, useGlide } from '../ui/motion';
import { Dot, Empty, Header, NestPage } from '../ui/parts';
import { COL, HalfWheel, MacroBars, MacroKey, MacroLine, NAME } from '../ui/wheel';
import { Card, MakeRow, ProductPicker, SearchInput, VariantPick } from './Products';
import { Voeding } from './Voeding';
import { ahIdOf } from '../ui/ahmenu';

export const kc = (n: number) => Math.round(n).toLocaleString('nl-NL');
export const fmtQ = (q: number) => (Math.round(q * 10) / 10).toString().replace('.', ',');
const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const fmtDate = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
const dateOf = (iso: string) => new Date(`${iso}T12:00:00`);
const dayName = (iso: string, cap = true) => {
  if (iso === todayIso()) return cap ? 'Vandaag' : 'vandaag';
  const n = DAYS_LONG[(dateOf(iso).getDay() + 6) % 7];
  return cap ? n[0].toUpperCase() + n.slice(1) : n;
};
const prevIso = (iso: string) => {
  const d = dateOf(iso);
  d.setDate(d.getDate() - 1);
  return isoOf(d);
};
const unitText = (u: string, q: number, plural: string) => (q > 1 ? plural || u : u);

function nameOf(e: Entry) {
  return e.k ? e.label ?? e.k : recipeOf(e.rid)?.t ?? 'Recept niet meer in Mealie';
}

/** Portions keep two decimals: 1,33 is a normal amount. */
const fmtP = (n: number) => (Math.round(n * 100) / 100).toString().replace('.', ',');
const portion = (e: Entry) => (e.k ? `${fmtQ(e.grams ?? 0)} g` : `${fmtP(e.eaten ?? 1)} ${(e.eaten ?? 1) === 1 ? 'portie' : 'porties'}`);
/** Scrolls a part of a page into view, `gap` px from the top (or from the bottom edge). */
const show = (el: Element | null | undefined, gap: number, atEnd = false) => {
  const pane = document.querySelector('.content');
  if (!el || !pane) return;
  const p = pane.getBoundingClientRect(), r = el.getBoundingClientRect();
  pane.scrollTo({ top: pane.scrollTop + (atEnd ? r.bottom - p.bottom + gap : r.top - p.top - gap), behavior: reduced() ? 'auto' : 'smooth' });
};
/** Goes to the field that still needs something; the bar above the save button says what. */
const goTo = (id: string) => {
  const el = document.getElementById(id);
  el?.focus({ preventScroll: true });
  show(el, 120);
};
/** What stands above the save button: what is missing, or else what this counts for. */
const Foot = ({ problem, label, m }: { problem?: string; label: string; m?: Parameters<typeof MacroLine>[0]['m'] }) => (
  <p className={`cp-foot ${problem ? 'err' : ''}`} aria-live="polite">
    {problem ? <><I n="info" s={16} w={2.4} /> {problem}</> : <><span>{label}</span>{m && <MacroLine m={m} />}</>}
  </p>
);
const itemsOf = (es: Entry[]) => es.flatMap((e) => (e.k ? [{ k: e.k, label: e.label ?? e.k }] : recipeOf(e.rid)?.ings.map((i) => ({ k: i.k, label: i.label })) ?? []));

const posNum = (v: string) => { const n = Number(v.replace(',', '.')); return v.trim() !== '' && n >= 0.25 && n <= 100 ? n : null; };
/** "Je eet 1 van 2 porties": two numbers you type, both free to be 1,33. Without `eaten` only what the recipe makes. */
function Portions({ eaten, made, onEaten, onMade, onBad }: { eaten?: number; made: number; onEaten?: (n: number) => void; onMade: (n: number) => void; onBad: (b: boolean) => void }) {
  const [a, setA] = useState(fmtP(eaten ?? 1));
  const [b, setB] = useState(fmtP(made));
  const bad = (onEaten && posNum(a) == null) || posNum(b) == null;
  useEffect(() => onBad(!!bad), [bad]); // eslint-disable-line react-hooks/exhaustive-deps
  const field = (id: string, v: string, setV: (x: string) => void, on: (n: number) => void, l: string) => (
    <input id={id} inputMode="decimal" autoComplete="off" value={v} aria-label={l} aria-invalid={posNum(v) == null} onFocus={(e) => { const t = e.currentTarget; setTimeout(() => t.select(), 0); }}
      onChange={(e) => { setV(e.target.value); const n = posNum(e.target.value); if (n != null) on(n); }} />
  );
  return (
    <div className="por">
      <div className="por-r">
        {onEaten ? <><span>Je eet</span>{field('por-a', a, setA, onEaten, 'Porties die je eet')}<span>van</span></> : <span>Recept voor</span>}
        {field('por-b', b, setB, onMade, 'Porties in het recept')}<span>{b.trim() === '1' ? 'portie' : 'porties'}</span>
      </div>
      {bad ? <span className="field-msg err">Vul een getal in van 0,25 tot 100, zoals 1,33</span> : onEaten && posNum(a)! > posNum(b)! && <span className="field-msg warn">Dat is meer dan het recept maakt.</span>}
    </div>
  );
}

const stockText = (p: Pantry, k: string) => (!inHuis(p, k) ? 'Niet op voorraad' : status(p, k) === 'have' ? `In huis, nog ${daysLeftN(p, k)} d` : 'Meestal in huis');
/** Tick what is in the house after all; the toast undoes it. */
function useTick() {
  const { s, set, say, snap } = useApp();
  return (k: string, label: string) => {
    const was = status(s, k);
    const u = snap();
    set((st) => toggleIng(st, k));
    say(was === 'altijd' ? `${label} is op en staat op je lijst` : was === 'have' ? `${label} is niet meer in huis` : `${label} staat in je keukenkast`, u);
  };
}
/** What you still miss for this. Unfolds to every ingredient, missing ones first; tapping one ticks it. */
function Stock({ items }: { items: { k: string; label: string; ah: string | null; m: ReturnType<typeof entryMacros> }[] }) {
  const { s } = useApp();
  const tick = useTick();
  const miss = items.filter((i) => !inHuis(s, i.k)).length;
  const single = items.length === 1;
  const [open, setOpen] = useState(false);
  // The order stays put while the list is open, so a row doesn't jump away when you tick it.
  const [order, setOrder] = useState<string[]>([]);
  const sorted = () => [...items].sort((a, b) => Number(inHuis(s, a.k)) - Number(inHuis(s, b.k))).map((i) => i.k);
  const row = (i: (typeof items)[number]) => {
    const ok = inHuis(s, i.k);
    return (
      <button key={i.k} type="button" className="mrow st-row" role="checkbox" aria-checked={ok} tabIndex={open || single ? 0 : -1} onClick={() => tick(i.k, i.label)}>
        <Dot st={ok && status(s, i.k) === 'none' ? 'altijd' : status(s, i.k)} /><Card ah={i.ah} title={i.label} left={<span className={ok ? 'st-ok' : 'st-miss'}>{stockText(s, i.k)}</span>} m={i.m} />
      </button>
    );
  };
  if (single) return <div className="stock">{row(items[0])}</div>;
  return (
    <div className={`stock ${open ? 'open' : ''}`}>
      <button type="button" className="st-h" aria-expanded={open} onClick={() => { if (!open) setOrder(sorted()); setOpen(!open); }}>
        {miss ? <span className="miss-n">{miss}</span> : <I n="check" s={17} w={2.8} />}
        <span className={miss ? 'st-miss' : 'st-ok'}>{miss ? `${miss === 1 ? 'ingrediënt' : 'ingrediënten'} niet op voorraad` : 'Alles in huis'}</span>
        <I n="chevronDown" s={16} w={2.4} />
      </button>
      <div className="st-drop" aria-hidden={!open}><div>{(order.length ? order : sorted()).map((k) => items.find((i) => i.k === k)!).map(row)}</div></div>
    </div>
  );
}

/** What a meal was mostly about: its largest item. */
const main = (es: Entry[]) => es.reduce((a, b) => (entryMacros(b).kcal > entryMacros(a).kcal ? b : a));

export function Teller() {
  const { s, say } = useApp();
  const c = useCounter();
  const { setQ, waardes, setWaardes, desktop, pg, setPg } = useUi();
  const { adding, composing, saving, goal, meal } = pg;
  const days = useMemo(() => thisWeek(), []);
  const isos = days.map(isoOf);
  const day = pg.day ?? todayIso();
  const setDay = (d: string) => setPg({ day: d });
  useEffect(() => void loadCounter(isos[0], isos[6]), [s.token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => syncWeek(day, s.dinner[day]), [day, s.dinner, c.loaded, s.recipes]);
  const d = c.days[day] ?? emptyDay();
  // Reached again through the history, an entry shows as it is now, not as it was when it was opened.
  const editing = pg.editing && { meal: pg.editing.meal, e: d[pg.editing.meal].find((x) => x.id === pg.editing!.e.id) ?? pg.editing.e };
  const yday = prevIso(day);
  const prevDay = c.days[yday];
  // Products of everything planned today (and yesterday, for "Zelfde als gisteren"), for the numbers.
  useEffect(() => {
    void ensureInfo([...MEAL_LIST.flatMap((ml) => itemsOf(d[ml.k])), ...(prevDay ? MEAL_LIST.flatMap((ml) => itemsOf(prevDay[ml.k])) : [])]);
  }, [d, prevDay, s.recipes, c.own]);
  const tg = c.targets;
  const total = dayMacros(d);
  const addLabel = adding ? `${MEAL_LIST.find((x) => x.k === adding)!.label} toevoegen` : '';

  const mealLabel = (k: MealKey) => MEAL_LIST.find((x) => x.k === k)!.label;
  const under = meal ? mealLabel(meal) : 'Caloriënteller';
  const back = () => (goal ? setPg({ goal: undefined }) : saving ? setPg({ saving: undefined }) : composing != null ? setPg({ composing: undefined }) : editing ? setPg({ editing: undefined }) : adding ? setPg({ adding: undefined }) : waardes ? (setWaardes(false), setQ('')) : setPg({ meal: undefined }));
  const pageKey = goal ? 'doel' : waardes ? 'waardes' : saving ? `save-${saving}` : composing != null ? `compose-${adding}` : editing ? `edit-${editing.e.id}` : adding ? `add-${adding}` : meal ? `meal-${meal}` : null;
  const depth = goal || waardes ? 1 : (meal ? 1 : 0) + (adding ? 1 : 0) + (editing || composing != null || saving ? 1 : 0);
  const page = goal ? (
      <NestPage back="Caloriënteller" onBack={back} title="Dagdoel" sub="Geldt voor elke dag" className="goal-page"><div className="sp-body"><Targets key={c.loaded ? 'l' : 'd'} /></div></NestPage>
    ) : waardes ? <Voeding onBack={back} />
    : saving ? <SaveAsRecipe day={day} meal={saving} back={under} onBack={back} onDone={() => setPg({ saving: undefined })} />
    : editing ? <EntryPage day={day} meal={editing.meal} entry={editing.e} back={adding ? addLabel : under} onBack={back} onDone={() => setPg({ editing: undefined, adding: undefined })} />
    : composing != null && adding ? <ComposePage day={day} meal={adding} name={composing} back={addLabel} onBack={back} onDone={() => setPg({ composing: undefined, adding: undefined })} />
    : adding ? <AddPage day={day} meal={adding} back={under} onBack={back} onEdit={(e) => setPg({ editing: { meal: adding, e } })} onCompose={(n) => setPg({ composing: n })} />
    : meal ? <MealPage day={day} meal={meal} onBack={back} />
    : null;

  // The meal you are most likely here for: by the clock today, else the first one still empty.
  const h = new Date().getHours();
  const now = day === todayIso() ? (h < 11 ? 'Ontbijt' : h < 15 ? 'Lunch' : h < 21 ? 'Diner' : 'Tussendoortjes') : null;
  const next = MEAL_LIST.find((x) => (now ? x.label === now : !d[x.k].length)) ?? MEAL_LIST[2];
  const mainBtn = pageKey == null && <Btn variant="primary" icon="plus" full onClick={() => setPg({ meal: next.k })}>{next.label} {d[next.k].length ? 'aanvullen' : 'invullen'}</Btn>;

  if (!c.available)
    return (
      <div className="screen teller">
        <Header title="Caloriënteller" />
        <Empty icon="voeding" title="De Caloriënteller is nog niet beschikbaar" text="De server van Foodplanner kan zijn database niet openen. Kijk in de logboeken van de container." />
      </div>
    );

  return (
    <Nested pageKey={pageKey} depth={depth} page={page} onBack={back}>
      <div className="screen teller">
        <Header title="Caloriënteller" sub={`${dayName(day)} · ${fmtDate(dateOf(day))}`}>
          {desktop && c.products && (
            <button type="button" className="icon-btn with-l" onClick={() => (setQ(''), setWaardes(true))}>
              <I n="voeding" s={18} />
              <span className="ib-l">Voedingswaardes</span>
            </button>
          )}
          {desktop && mainBtn}
        </Header>
        {!desktop && mainBtn && <MainBar>{mainBtn}</MainBar>}
        <div className="sticky-sub">
          <PillTabs label="Dag" role="radiogroup" className="pills-days" value={day} onChange={setDay}
            items={days.map((dt, i) => ({ k: isos[i], label: `${DAYS[i]} ${dt.getDate()}`, dot: MEAL_LIST.some((x) => c.days[isos[i]]?.[x.k]?.length) ? 'heeft maaltijden' : undefined }))} />
        </div>
        {c.error && <p className="banner warn"><I n="x" s={16} />De Caloriënteller is niet bereikbaar. Wat je nu ziet, is misschien niet bijgewerkt.</p>}
        {!c.products && <p className="banner warn"><I n="voeding" s={16} />Er is geen voedingsdatabase op de server, dus alles telt als 0 kcal.</p>}
        <section className="t-band" aria-label="Samenvatting van de dag">
          <HalfWheel key={day} m={total} t={tg} kcalTarget={tg.kcal} compact />
          <MacroBars m={total} t={tg} />
          <p className="t-goal">
            <span>Dagdoel <b>{kc(tg.kcal)} kcal</b> · {[tg.c * 4, tg.p * 4, tg.f * 9].map((x) => Math.round((x / (tg.kcal || 1)) * 100)).join(' / ')}</span>
            <button type="button" className="link" onClick={() => setPg({ goal: true })}><I n="pencil" s={13} w={2.4} /> Aanpassen</button>
          </p>
        </section>
        <div className="t-meals">
          {MEAL_LIST.map((ml) => {
            const list = d[ml.k];
            const mm = mealMacros(list);
            const prev = prevDay?.[ml.k] ?? [];
            const copy = () => {
              const added = prev.map((e) => ({ ...JSON.parse(JSON.stringify(e)), id: newId(), fromWeek: false, pos: undefined }) as Entry);
              added.forEach((e) => putEntry(day, ml.k, e, false));
              say(`${ml.label} van ${dayName(yday, false)} staat er ook ${day === todayIso() ? 'vandaag' : 'op ' + dayName(day, false)} in · ${kc(mealMacros(prev).kcal)} kcal`, {
                run: () => added.forEach((e) => dropEntry(day, ml.k, e.id)),
              });
            };
            return (
              <section key={ml.k} className="meal">
                <button type="button" className="meal-h" onClick={() => setPg({ meal: ml.k })}>
                  <span className="meal-t">
                    <h2>{ml.label}</h2>
                    <span>{list.length ? `${Math.round((mm.kcal / (tg.kcal || 1)) * 100)}% van je dag` : 'Nog niets gepland'}</span>
                  </span>
                  {list.length > 0 && <MacroLine m={mm} right />}
                  <I n="chevronRight" s={17} w={2.4} />
                </button>
                {list.length === 0 && prev.length > 0 && (
                  <button type="button" className="meal-copy" onClick={copy}>
                    <I n="copy" s={16} w={2.2} />
                    <span className="meal-copy-t"><b>Zelfde als {day === todayIso() ? 'gisteren' : dayName(yday, false)}</b><span className="meal-copy-n"><span>{nameOf(main(prev))}</span>{prev.length > 1 && <em>+{prev.length - 1}</em>}</span></span>
                    <span className="meal-copy-k">{kc(mealMacros(prev).kcal)} kcal</span>
                  </button>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </Nested>
  );
}

/** One meal: what is in it and how much each item adds, food to add, and what would fit. */
function MealPage({ day, meal, onBack }: { day: string; meal: MealKey; onBack: () => void }) {
  const tick = useTick();
  const { s, say } = useApp();
  const c = useCounter();
  const { desktop, setPg } = useUi();
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  const list = c.days[day]?.[meal] ?? [];
  const mm = mealMacros(list);
  const tg = c.targets;
  const box = useRef<HTMLUListElement>(null);
  useGlide(box);
  const remove = (e: Entry) => {
    dropEntry(day, meal, e.id);
    say(`${nameOf(e)} is weg uit ${ml.label.toLowerCase()}`, { run: () => putEntry(day, meal, e, false) });
  };
  return (
    <NestPage back="Caloriënteller" onBack={onBack} title={ml.label} sub={`${dayName(day)} ${fmtDate(dateOf(day))}`} className="meal-page"
      foot={<Btn variant="primary" icon="plus" full onClick={() => setPg({ adding: meal })}>Eten toevoegen</Btn>}>
      {list.length > 0 && (
        <section className="mp-sum" aria-label="Samen">
          <p className="mp-k"><b>{kc(mm.kcal)}</b> kcal <span>{Math.round((mm.kcal / (tg.kcal || 1)) * 100)}% van je dag</span></p>
          <ul>
            {(['c', 'p', 'f'] as const).map((k) => {
              const pct = Math.round((mm[k] / (tg[k] || 1)) * 100);
              return (
                <li key={k}>
                  <span>{NAME[k]}</span><b>{Math.round(mm[k])} g</b>
                  <i aria-hidden="true"><i style={{ width: `${Math.min(100, pct)}%`, background: COL[k] }} /></i><small>{pct}%<span className="sr"> van je dag</span></small>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {list.length > 0 && (
        <ul className="mlist2 mp-list" ref={box}>
          {list.map((e) => {
            const m = entryMacros(e);
            const r = e.rid ? recipeOf(e.rid) : undefined;
            const part = mm.kcal > 0 ? Math.round((m.kcal / mm.kcal) * 100) : 0;
            // Days that have passed don't need groceries any more.
            const miss = day < todayIso() ? 0 : e.k ? Number(!inHuis(s, e.k)) : r ? evalR(s, r).missing.length : 0;
            return (
              <li key={e.id} data-g={e.id}>
                <SwipeRow desktop={desktop} label={nameOf(e)} onRemove={() => remove(e)} right={e.k && miss ? { label: 'In huis', icon: 'kast', run: () => tick(e.k!, nameOf(e)) } : undefined}>
                  {(del: ReactNode) => {
                    const open = () => setPg({ editing: { meal, e } });
                    const card = (
                      <span className="mp-it">
                        <Card ah={e.k ? ahIdOf(pickVariant(e.k, e.variants[e.k]).key) : null} title={nameOf(e)} left={<>{portion(e)}{miss > 0 && (e.k ? <span className="st-miss">Niet op voorraad</span> : <span className="miss-n" role="img" aria-label={`${miss} ${miss === 1 ? 'ingrediënt' : 'ingrediënten'} niet op voorraad`}>{miss}</span>)}{e.fromWeek && <span className="tag tag-week">uit Weekplanner</span>}</>} m={m} icon="chevronRight" />
                        {list.length > 1 && <Part pct={part} m={m} />}
                      </span>
                    );
                    return del ? (
                      <div className="mrow drow">
                        <button type="button" className="drow-open" onClick={open}>{card}</button>
                        {del}
                      </div>
                    ) : <button type="button" className="mrow" onClick={open}>{card}</button>;
                  }}
                </SwipeRow>
              </li>
            );
          })}
        </ul>
      )}
      {!list.length && <p className="meta mp-none">{day >= todayIso() ? 'Nog niets gepland. Kies iets uit de suggesties of voeg zelf iets toe.' : 'Niets ingevuld. Je kunt dit nog aanvullen.'}</p>}
      {day >= todayIso() && <Suggestions day={day} meal={meal} />}
      {(list.length > 1 || list.some((e) => e.k)) && (
        <button type="button" className="mp-as" onClick={() => setPg({ saving: meal })}><I n="copy" s={15} w={2.2} />Als recept bewaren</button>
      )}
    </NestPage>
  );
}
/** How much of the meal an item is: a bar over the row's width, in the colours of its energy. */
const Part = ({ pct, m }: { pct: number; m: M }) => (
  <span className="mp-part">
    <span aria-hidden="true"><span style={{ width: `${pct}%` }}>{([['c', 4], ['p', 4], ['f', 9]] as const).map(([k, e]) => <i key={k} style={{ flexGrow: m[k] * e, background: COL[k] }} />)}</span></span>
    <small>{pct}%<span className="sr"> van deze maaltijd</span></small>
  </span>
);

/** Food for this meal, given what the rest of the day looks like (lib/suggest.ts). The + puts it in the meal at once. */
function Suggestions({ day, meal }: { day: string; meal: MealKey }) {
  const { s, foods, say } = useApp();
  const c = useCounter();
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  const d = c.days[day] ?? emptyDay();
  const stockOf = (r: Recipe) => { const e = evalR(s, r); return e.req.length ? e.haveN / e.req.length : 0; };
  const fits = (r: Recipe) => r.tags.some((t) => ml.tags.includes(t.toLowerCase()) || t === ml.label);
  // Recipes for this meal, the ones you can make first; and products you have eaten loose before.
  const recipes = useMemo(() => [...ownRecipes(), ...s.recipes].filter((r) => r.ings.length > 0 && fits(r)).sort((a, b) => stockOf(b) - stockOf(a)).slice(0, 24), [s.recipes, c.own, meal, s.have, s.staples, s.out]); // eslint-disable-line react-hooks/exhaustive-deps
  const loose = useMemo(() => Object.keys(c.lastGrams).map((k) => ({ k, label: foods.find((f) => f.k === k)?.label ?? k.charAt(0).toUpperCase() + k.slice(1) })).slice(0, 40), [c.lastGrams, foods]);
  useEffect(() => void ensureInfo([...recipes.flatMap((r) => r.ings.map((i) => ({ k: i.k, label: i.label }))), ...loose]), [recipes, loose]);
  const planned = new Set(MEAL_LIST.flatMap((x) => d[x.k].map((e) => e.k ?? e.rid)));
  const sum = Object.fromEntries(MEAL_LIST.map((x) => [x.k, mealMacros(d[x.k])])) as Record<MealKey, M>;
  const room = roomFor(meal, sum, c.targets, day === todayIso() ? new Date().getHours() : null);
  // Eaten at this meal before (in the loaded week): a product then fits it.
  const here = new Set(Object.values(c.days).flatMap((x) => x[meal].map((e) => e.k)));
  const picks = suggest([
    ...recipes.filter((r) => !planned.has(r.id) && r.ings.filter((i) => pickVariant(i.k).kcal > 0).length >= r.ings.length * 0.6).map((r) => {
      const e = recipeEntry(r);
      return { item: { id: r.id, name: r.t, e, miss: evalR(s, r).missing.length }, m: entryMacros(e), stock: stockOf(r), fits: true };
    }),
    ...loose.filter((x) => !planned.has(x.k)).map((x) => {
      const e = foodEntry(x.k, x.label);
      const have = inHuis(s, x.k);
      return { item: { id: x.k, name: x.label, e, miss: Number(!have) }, m: entryMacros(e), stock: Number(have), fits: here.has(x.k) };
    }),
  ], room);
  const left = Math.round(room.left.kcal);
  const why = left < 50 ? 'Je dagdoel is al vol.' : room.tight < 0.5 ? 'Nog genoeg ruimte vandaag: eerst wat je in huis hebt, met veel eiwitten.' : `Nog ${kc(left)} kcal over: eerst wat daar het best in past.`;
  if (!picks.length && left >= 50) return null;
  return (
    <section className="mp-sug">
      <h3 className="as-h">Suggesties</h3>
      <p className="meta">{day === todayIso() ? why : why.replace(' vandaag', '')}</p>
      <ul className="pick">
        {picks.map(({ item, m }) => (
          <li key={item.id}>
            <button type="button" className="pick-r" aria-label={`${item.name} toevoegen`} onClick={(ev) => {
              fly(ev.currentTarget.querySelector('.card-b > svg'), () => [...document.querySelectorAll('.mp-list > li')].pop(), item.e.rid);
              const e = { ...item.e, id: newId() };
              putEntry(day, meal, e, false);
              say(`${item.name} staat bij ${ml.label.toLowerCase()} · ${kc(m.kcal)} kcal`, { run: () => dropEntry(day, meal, e.id) });
            }}>
              <Card ah={item.e.k ? ahIdOf(pickVariant(item.e.k).key) : null} title={item.name} m={m} icon="plus"
                left={<>{portion(item.e)}{item.miss ? item.e.k ? <span className="st-miss">Niet op voorraad</span> : <span className="miss-n" role="img" aria-label={`${item.miss} niet op voorraad`}>{item.miss}</span> : <span className="st-ok">In huis</span>}</>} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AddPage({ day, meal, back, onBack, onEdit, onCompose }: { day: string; meal: MealKey; back: string; onBack: () => void; onEdit: (e: Entry) => void; onCompose: (name: string) => void }) {
  const { s, say } = useApp();
  const c = useCounter();
  const { pg, setPg } = useUi();
  const tab = pg.list ?? 'prod';
  // One search for both lists, so switching tabs looks for the same thing.
  const [qr, setQr] = useState('');
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  const fits = (r: Recipe) => r.tags.some((t) => ml.tags.includes(t.toLowerCase()) || t === ml.label);
  const all = [...ownRecipes(), ...s.recipes];
  const found = all
    .filter((r) => fuzzy(qr, r.t, r.tags.join(' '), ...r.ings.map((i) => i.label)))
    .sort((a, b) => Number(fits(b)) - Number(fits(a)) || Number(!!c.lastUse[b.id]) - Number(!!c.lastUse[a.id]) || a.t.localeCompare(b.t, 'nl'));
  const recipes = found.slice(0, 30);
  useEffect(() => {
    if (tab === 'rec') void ensureInfo(recipes.flatMap((r) => r.ings.map((i) => ({ k: i.k, label: i.label }))));
  }, [tab, qr, s.recipes.length, c.own.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const addRecipe = (r: Recipe) => {
    const e = recipeEntry(r);
    putEntry(day, meal, e);
    say(`${r.t} staat bij ${ml.label.toLowerCase()} · ${kc(entryMacros(e).kcal)} kcal`, { run: () => dropEntry(day, meal, e.id) });
    onBack();
  };
  const open = (k: string, label: string, key: string | null) => {
    onEdit(foodEntry(k, label, key));
  };
  return (
    <NestPage back={back} onBack={onBack} title={`${ml.label} toevoegen`} sub={`${dayName(day)} ${fmtDate(dateOf(day))}`} className="add-page">
      <PillTabs label="Wat je toevoegt" className="ap-tabs" value={tab} onChange={(k) => setPg({ list: k as 'prod' | 'rec' })}
        items={[{ k: 'prod', label: 'Producten' }, { k: 'rec', label: 'Recepten', badge: tab === 'prod' && qr.trim().length > 1 ? found.length : 0 }]} />
      <div className="ap-cols">
        {tab === 'prod' ? (
          <section role="tabpanel" aria-label="Producten"><ProductPicker id="ap-prod" onPick={open} q={qr} setQ={setQr} /></section>
        ) : (
          <section role="tabpanel" aria-label="Recepten">
            <div className="vadd-in"><I n="search" s={16} />
              <SearchInput id="ap-rec" q={qr} setQ={setQr} onEnter={() => onCompose(qr.trim())} placeholder="Zoek een recept" />
            </div>
            <MakeRow title={qr.trim() ? `“${qr.trim()}” zelf samenstellen` : 'Nieuw recept samenstellen'} onClick={() => onCompose(qr.trim())} />
            <ul className="pick">
              {recipes.map((r) => {
                const e = recipeEntry(r);
                return (
                  <li key={r.id}>
                    <button type="button" className="pick-r" onClick={() => addRecipe(r)}>
                      <Card title={r.t} left={<>{portion(e)}{isOwn(r) && <span className="src-tag src-manual">{OWN_TAG}</span>}</>} m={entryMacros(e)} icon="plus" />
                    </button>
                  </li>
                );
              })}
            </ul>
            {!recipes.length && <p className="meta">{qr ? `Geen recept gevonden voor “${qr}”.` : 'Nog geen recepten.'}</p>}
          </section>
        )}
        <MacroKey />
      </div>
    </NestPage>
  );
}

/**
 * Keeps what is in a meal as a recipe of your own. Every product (also the ingredients of a recipe
 * in the meal) is a line you can tick off, with the amount as it is now; the recipe is for what you
 * ate, so the portions you ate are already worked in.
 */
function SaveAsRecipe({ day, meal, back, onBack, onDone }: { day: string; meal: MealKey; back: string; onBack: () => void; onDone: () => void }) {
  const { s, say } = useApp();
  const c = useCounter();
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  const lines = useMemo(() => {
    const acc = new Map<string, { k: string; label: string; g: number; v?: string }>();
    const put = (k: string, label: string, g: number, v?: string) => {
      const cur = acc.get(k);
      if (cur) cur.g += g;
      else acc.set(k, { k, label, g, v });
    };
    for (const e of c.days[day]?.[meal] ?? []) {
      if (e.k) put(e.k, e.label ?? e.k, e.grams ?? 0, e.variants[e.k]);
      else {
        const r = recipeOf(e.rid);
        const share = (e.eaten ?? 1) / (e.made ?? 1);
        r?.ings.forEach((i) => put(i.k, i.label, gramsOf(i.k, i.unit, e.amounts?.[i.k] ?? i.q ?? 0) * share, e.variants[i.k]));
      }
    }
    return [...acc.values()].map((x) => ({ ...x, g: Math.round(x.g * 10) / 10 }));
  }, [c.days, day, meal, c.own, s.recipes]);
  const [name, setName] = useState('');
  const [made, setMade] = useState(1);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [raw, setRaw] = useState<Record<string, string>>({});
  const [badPor, setBadPor] = useState(false);
  const [tried, setTried] = useState(false);
  const [taken, setTaken] = useState('');
  const [busy, setBusy] = useState(false);
  const qn = (v: string) => { const n = Number(v.replace(',', '.')); return v.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null; };
  const val = (l: (typeof lines)[number]) => raw[l.k] ?? fmtQ(l.g);
  const chosen = lines.filter((l) => !off.has(l.k));
  const lower = name.trim().toLowerCase();
  const nameErr = !name.trim() ? 'Geef het recept een naam'
    : taken === lower || [...ownRecipes(), ...s.recipes].some((r) => r.t.toLowerCase() === lower) ? 'Er is al een recept met deze naam' : '';
  const ingErr = chosen.length ? '' : 'Kies minstens één ingrediënt';
  const badAmt = chosen.some((l) => qn(val(l)) == null);
  const m = chosen.reduce((acc, l) => {
    const v = pickVariant(l.k, l.v);
    const g = (qn(val(l)) ?? 0) / 100;
    return { kcal: acc.kcal + v.kcal * g, c: acc.c + v.c * g, p: acc.p + v.p * g, f: acc.f + v.f * g };
  }, { kcal: 0, c: 0, p: 0, f: 0 });
  const problem = nameErr || ingErr || (badAmt ? 'Vul bij elk ingrediënt een hoeveelheid in' : badPor ? 'Vul de porties in' : '');
  const save = async () => {
    setTried(true);
    if (problem) return goTo(nameErr ? 'sr-name' : !ingErr && !badAmt ? 'por-b' : `sr-${(badAmt ? chosen.find((l) => qn(val(l)) == null)! : lines[0])?.k}`);
    if (busy) return;
    setBusy(true);
    const own = { id: newOwnId(), name: name.trim(), made, meal, ings: chosen.map((l) => ({ k: l.k, label: l.label, q: qn(val(l))! })) };
    try {
      await saveOwnRecipe(own);
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 409) return setTaken(lower), goTo('sr-name');
      return say('Het recept kon niet worden bewaard');
    }
    say(`${own.name} is bewaard als recept · ${kc(m.kcal / made)} kcal per portie`);
    onDone();
  };
  return (
    <NestPage back={back} onBack={onBack} title={`${ml.label} als recept`} sub="De maaltijd zelf blijft zoals hij is" className="entry-page compose-page"
      foot={<>
        <Foot problem={tried ? problem : ''} label={chosen.length ? 'Per portie' : 'Nog geen ingrediënten'} m={chosen.length ? { kcal: m.kcal / made, c: m.c / made, p: m.p / made, f: m.f / made } : undefined} />
        <Btn variant="ghost" onClick={onBack}>Annuleren</Btn>
        <Btn variant="primary" icon="check" full disabled={busy} onClick={() => void save()}>Recept bewaren</Btn>
      </>}>
      <div className="cp-main">
        <div className={`field cp-name ${tried && nameErr ? 'bad' : ''}`}>
          <label htmlFor="sr-name">Naam</label>
          <input id="sr-name" value={name} placeholder="Bijvoorbeeld Ontbijt met kwark" aria-invalid={tried && !!nameErr} onChange={(ev) => setName(ev.target.value)} autoFocus />
          <span className="field-msg err">{tried ? nameErr : ''}</span>
        </div>
        <section>
          <h3 className="as-h">Ingrediënten <span className="as-n">{chosen.length} van {lines.length} gekozen</span></h3>
          {tried && ingErr && <p className="meta cp-empty err">{ingErr}</p>}
          <ul className="es-ings">
            {lines.map((l) => {
              const on = !off.has(l.k);
              const n = qn(val(l));
              const err = on && n == null ? (val(l).trim() === '' ? 'Vul een hoeveelheid in, 0 mag' : 'Gebruik een getal, zoals 1,5') : '';
              return (
                <li key={l.k} className={err ? 'bad' : ''}>
                  <div className="es-row">
                    <span className="es-lw">
                      <label htmlFor={`sr-${l.k}`} className="es-l">
                        <input type="checkbox" checked={on} onChange={() => setOff((x) => { const y = new Set(x); if (y.has(l.k)) y.delete(l.k); else y.add(l.k); return y; })} aria-label={`${l.label} in het recept`} />
                        {' '}{l.label}
                      </label>
                    </span>
                    <div className="es-amt">
                      <input id={`sr-${l.k}`} inputMode="decimal" value={val(l)} disabled={!on} aria-invalid={!!err} onChange={(ev) => setRaw((x) => ({ ...x, [l.k]: ev.target.value }))} />
                      <span>g</span>
                    </div>
                  </div>
                  <span className="field-msg err">{err}</span>
                </li>
              );
            })}
          </ul>
          <p className="meta es-foot">De hoeveelheden zijn wat je nu in deze maaltijd hebt.</p>
        </section>
        <section>
          <h3 className="as-h">Porties</h3>
          <Portions made={made} onMade={setMade} onBad={setBadPor} />
        </section>
      </div>
    </NestPage>
  );
}

/**
 * A recipe of your own: a few ingredients with their amounts, saved with the number of portions it
 * makes. It works like filling in a meal (same cards, same product pick, same search), and saving
 * keeps it as a recipe and puts it in this meal.
 */
function ComposePage({ day, meal, name: name0, back, onBack, onDone }: { day: string; meal: MealKey; name: string; back: string; onBack: () => void; onDone: () => void }) {
  const { s, say } = useApp();
  const c = useCounter();
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  // What you had filled in when you left this page without saving.
  const dk = `compose-${meal}`;
  type ComposeDraft = { name: string; made: number; eaten: number; ings: { k: string; label: string; raw: string }[]; vars: Record<string, string> };
  const [saved] = useState(() => { const x = draft<ComposeDraft>(dk); return x && (!name0 || x.name === name0) ? x : undefined; });
  const [note, setNote] = useState(!!saved);
  const [name, setName] = useState(saved?.name ?? name0);
  const [made, setMade] = useState(saved?.made ?? 1);
  const [eaten, setEaten] = useState(saved?.eaten ?? 1);
  const [ings, setIngs] = useState<ComposeDraft['ings']>(saved?.ings ?? []);
  const [vars, setVars] = useState<Record<string, string>>(saved?.vars ?? {});
  useEffect(() => { if (name !== name0 || ings.length) keepDraft(dk, { name, made, eaten, ings, vars } satisfies ComposeDraft); }, [name, made, eaten, ings, vars]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void ensureInfo(saved?.ings ?? []), [saved]);
  const [touched, setTouched] = useState(false);
  const [openK, setOpenK] = useState<string | null>(null);
  const [badPor, setBadPor] = useState(false);
  const [tried, setTried] = useState(false);
  const showName = tried || touched;
  const [taken, setTaken] = useState('');
  const [busy, setBusy] = useState(false);
  const qn = (raw: string) => { const n = Number(raw.replace(',', '.')); return raw.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null; };
  const add = (k: string, label: string, key: string | null) => {
    if (!ings.some((i) => i.k === k)) setIngs((x) => [...x, { k, label, raw: fmtQ(foodEntry(k, label, key).grams!) }]);
    setVars((v) => ({ ...v, [k]: key ?? v[k] ?? pickVariant(k).key }));
  };
  const m = useMemo(() => ings.reduce((acc, i) => {
    const v = pickVariant(i.k, vars[i.k]);
    const g = ((qn(i.raw) ?? 0) * (eaten / made)) / 100;
    return { kcal: acc.kcal + v.kcal * g, c: acc.c + v.c * g, p: acc.p + v.p * g, f: acc.f + v.f * g };
  }, { kcal: 0, c: 0, p: 0, f: 0 }), [ings, vars, eaten, made, c]); // eslint-disable-line react-hooks/exhaustive-deps
  const lower = name.trim().toLowerCase();
  const nameErr = !name.trim() ? 'Geef het recept een naam'
    : taken === lower || [...ownRecipes(), ...s.recipes].some((r) => r.t.toLowerCase() === lower) ? 'Er is al een recept met deze naam' : '';
  const ingErr = ings.length ? '' : 'Voeg minstens één ingrediënt toe';
  const badAmt = ings.some((i) => qn(i.raw) == null);
  const problem = nameErr || ingErr || (badAmt ? 'Vul bij elk ingrediënt een hoeveelheid in' : badPor ? 'Vul de porties in' : '');
  // A new ingredient: keep its card and the search field under it in view, ready for the next one.
  const addRef = useRef<HTMLDivElement>(null);
  const count = useRef(ings.length);
  useEffect(() => {
    if (ings.length > count.current) show(addRef.current?.querySelector('.vadd-in'), 150, true);
    count.current = ings.length;
  }, [ings.length]);
  const save = async () => {
    setTried(true);
    if (problem) return goTo(nameErr ? 'cp-name' : ingErr ? 'cp-add' : badAmt ? `cp-${ings.find((i) => qn(i.raw) == null)!.k}` : 'por-b');
    if (busy) return;
    setBusy(true);
    const own = { id: newOwnId(), name: name.trim(), made, meal, ings: ings.map((i) => ({ k: i.k, label: i.label, q: qn(i.raw)! })) };
    try {
      await saveOwnRecipe(own);
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 409) return setTaken(lower), goTo('cp-name');
      return say('Het recept kon niet worden bewaard');
    }
    const variants = Object.fromEntries(ings.map((i) => [i.k, vars[i.k] ?? pickVariant(i.k).key]).filter(([, v]) => v));
    const e: Entry = { id: newId(), rid: own.id, made, eaten, amounts: Object.fromEntries(own.ings.map((i) => [i.k, i.q])), variants };
    keepDraft(dk, undefined);
    putEntry(day, meal, e);
    say(`${own.name} bewaard en bij ${ml.label.toLowerCase()} gezet`, { run: () => dropEntry(day, meal, e.id) });
    onDone();
  };
  return (
    <NestPage back={back} onBack={onBack} title={name.trim() || 'Nieuw recept'} sub={`${OWN_TAG} · komt bij ${ml.label.toLowerCase()}`} className="entry-page compose-page"
      foot={<>
        <Foot problem={tried ? problem : ''} label={ings.length ? `${fmtP(eaten)} ${eaten === 1 ? 'portie' : 'porties'} bij ${ml.label.toLowerCase()}` : 'Nog geen ingrediënten'} m={ings.length ? m : undefined} />
        <Btn variant="ghost" onClick={() => (keepDraft(dk, undefined), onBack())}>Annuleren</Btn>
        <Btn variant="primary" icon="check" full disabled={busy} onClick={() => void save()}>Recept bewaren</Btn>
      </>}>
      <div className="cp-main">
        {note && <DraftNote onReset={() => { keepDraft(dk, undefined); setNote(false); setName(name0); setIngs([]); setVars({}); setMade(1); setEaten(1); }} />}
        <div className={`field cp-name ${showName && nameErr ? 'bad' : ''}`}>
          <label htmlFor="cp-name">Naam</label>
          <input id="cp-name" value={name} placeholder="Bijvoorbeeld Kwark met banaan" aria-invalid={showName && !!nameErr} onBlur={() => setTouched(true)} onChange={(ev) => setName(ev.target.value)} autoFocus={!name0} />
          <span className="field-msg err">{showName ? nameErr : ''}</span>
        </div>
        <section>
          <h3 className="as-h">Ingrediënten {ings.length > 0 && <span className="as-n">voor {made} {made === 1 ? 'portie' : 'porties'}</span>}</h3>
          {ings.length === 0 && <p className={`meta cp-empty ${tried ? 'err' : ''}`}>{tried ? ingErr : 'Nog leeg. Zoek of scan je eerste ingrediënt.'}</p>}
          <ul className="es-ings">
            {ings.map((it, idx) => {
              const k = it.k;
              const n = qn(it.raw);
              const err = n == null ? (it.raw.trim() === '' ? 'Vul een hoeveelheid in, 0 mag' : 'Gebruik een getal, zoals 1,5') : '';
              return (
                <li key={k} className={err ? 'bad' : ''}>
                  <div className="es-row">
                    <span className="es-lw">
                      <label htmlFor={`cp-${k}`} className="es-l"><span className="es-n" aria-hidden="true">{idx + 1}</span>{it.label}</label>
                    </span>
                    <div className="es-amt">
                      <input id={`cp-${k}`} inputMode="decimal" value={it.raw} aria-invalid={!!err} onChange={(ev) => setIngs((x) => x.map((y) => (y.k === k ? { ...y, raw: ev.target.value } : y)))} />
                      <span>g</span>
                    </div>
                    <HoldButton compact className="row-del cp-del" label="Weghalen" aria={`${it.label} weghalen`} onConfirm={() => (setIngs((x) => x.filter((y) => y.k !== k)), say(`${it.label} is uit het recept`))} />
                  </div>
                  <VariantPick k={k} label={it.label} entryId="" value={vars[k]} grams={n || 0} open={openK === k} onOpen={(o) => setOpenK(o ? k : null)}
                    onPick={(key) => (setVars((v) => ({ ...v, [k]: key })), freshServing(key) && setIngs((x) => x.map((y) => (y.k === k ? { ...y, raw: fmtQ(freshServing(key)!) } : y))))} />
                  <span className="field-msg err">{err}</span>
                </li>
              );
            })}
          </ul>
          <div className="cp-add" ref={addRef}>
            <ProductPicker id="cp-add" label={ings.length ? 'Nog een ingrediënt' : 'Eerste ingrediënt'} onPick={add} exclude={ings.map((i) => i.k)} suggest={false} />
          </div>
        </section>
        <section>
          <h3 className="as-h">Porties</h3>
          <Portions key={String(note)} eaten={eaten} made={made} onEaten={setEaten} onMade={setMade} onBad={setBadPor} />
        </section>
      </div>
    </NestPage>
  );
}

function EntryPage({ day, meal, entry, back, onBack, onDone }: { day: string; meal: MealKey; entry: Entry; back: string; onBack: () => void; onDone: () => void }) {
  const { say } = useApp();
  const c = useCounter();
  const isNew = !(c.days[day]?.[meal] ?? []).some((x) => x.id === entry.id);
  const dk = isNew ? `new-${day}-${meal}-${entry.k ?? entry.rid}` : `edit-${entry.id}`;
  const [saved] = useState(() => draft<Entry>(dk));
  const [note, setNote] = useState(!!saved);
  const [e, setE] = useState<Entry>(() => (saved ? { ...saved, id: entry.id } : JSON.parse(JSON.stringify(entry))));
  // What this page starts with; only what you change yourself is worth remembering.
  const start = useRef(entry);
  useEffect(() => keepDraft(dk, JSON.stringify(e) === JSON.stringify(start.current) ? undefined : e), [e]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = useMemo(() => entryMacros(e), [e, c]);
  const r = e.rid ? recipeOf(e.rid) ?? null : null;
  const [raw, setRaw] = useState<Record<string, string>>({});
  const rawRef = useRef(raw);
  rawRef.current = raw;
  const [openK, setOpenK] = useState<string | null>(null);
  useEffect(() => {
    if (r) void ensureRecipe(r);
    else if (e.k) void ensureInfo([{ k: e.k, label: e.label ?? e.k }]);
  }, [r, e.k, e.label]);
  // One serving, for a loose product. An amount nobody chose becomes one serving as soon as AH answers.
  const vkey = e.k ? pickVariant(e.k, e.variants[e.k]).key : '';
  const serving = servingOf(vkey);
  useEffect(() => {
    let live = true;
    void ensureServing(vkey).then((g) => live && g && isNew && setE((x) => (x.k && x.grams === 100 && !Object.keys(rawRef.current).length ? (start.current = { ...x, grams: g }) : x)));
    return () => void (live = false);
  }, [vkey]); // eslint-disable-line react-hooks/exhaustive-deps
  const setAmt = (k: string, v: string) => {
    setRaw((x) => ({ ...x, [k]: v }));
    const n = Number(v.replace(',', '.'));
    if (v.trim() !== '' && Number.isFinite(n) && n >= 0) setE((x) => (x.k ? { ...x, grams: n } : { ...x, amounts: { ...x.amounts, [k]: n } }));
  };
  const bad = Object.values(raw).some((v) => {
    const n = Number(v.replace(',', '.'));
    return v.trim() === '' || !Number.isFinite(n) || n < 0;
  });
  const name = nameOf(e);
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  const save = () => {
    // The product shown is the one that counts, also where nothing was picked by hand.
    const keys = r ? r.ings.map((i) => i.k) : [e.k!];
    const variants = { ...e.variants };
    for (const k of keys) {
      const v = pickVariant(k, variants[k]).key;
      if (v) variants[k] = v;
    }
    keepDraft(dk, undefined);
    const prev = c.days[day]?.[meal].find((x) => x.id === e.id);
    putEntry(day, meal, { ...e, variants });
    say(isNew ? `${name} toegevoegd` : 'Opgeslagen; volgende keer gebruiken we dit weer', {
      run: () => (prev ? putEntry(day, meal, prev, false) : dropEntry(day, meal, e.id)),
    });
    onDone();
  };
  const [badPor, setBadPor] = useState(false);
  const rows = r ? r.ings.map((i) => ({ k: i.k, label: i.label, ri: i })) : [{ k: e.k!, label: e.label ?? e.k!, ri: undefined }];
  // What you need for the amounts filled in here; optional ingredients are not missed.
  const stock = (e.rid && !r ? [] : rows).filter((x) => !x.ri?.opt).map(({ k, label, ri }) => {
    const v = pickVariant(k, e.variants[k]);
    const g = (e.k ? e.grams ?? 0 : gramsOf(k, ri?.unit ?? '', e.amounts?.[k] ?? 0)) / 100;
    return { k, label, ah: ahIdOf(v.key), m: { kcal: v.kcal * g, c: v.c * g, p: v.p * g, f: v.f * g } };
  });
  return (
    <NestPage back={back} onBack={onBack} title={name} sub={`${ml.label} · ${dayName(day, false)} ${fmtDate(dateOf(day))}${isNew ? ' · nieuw' : ''}`} className="entry-page"
      foot={<>
        <Foot label={portion(e)} m={m} />
        <Btn variant="ghost" onClick={() => (keepDraft(dk, undefined), onBack())}>Annuleren</Btn>
        <Btn variant="primary" icon="check" full disabled={bad || badPor} onClick={save}>{isNew ? `Bij ${ml.label.toLowerCase()} zetten` : 'Wijzigingen bewaren'}</Btn>
      </>}>
      <div className="ep-cols">
        {note && <DraftNote onReset={() => { setNote(false); setRaw({}); setE(JSON.parse(JSON.stringify(entry))); }} />}
        {r && (
          <Portions key={String(note)} eaten={e.eaten ?? 1} made={e.made ?? 1} onEaten={(n) => setE((x) => ({ ...x, eaten: n }))} onMade={(n) => setE((x) => ({ ...x, made: n }))} onBad={setBadPor} />
        )}
        {stock.length > 0 && <Stock items={stock} />}
        <section className="ep-main">
          <h3 className="as-h">{r ? <>Zoals je het maakte <span className="as-n">{r.ings.length} ingrediënten</span></> : 'Hoeveel'}</h3>
          {e.rid && !r && <p className="banner warn">Dit recept staat niet meer in Mealie. Je kunt het hier alleen weghalen.</p>}
          <ul className="es-ings">
            {rows.map(({ k, label, ri }, idx) => {
              const val = raw[k] ?? fmtQ(e.k ? e.grams ?? 0 : e.amounts?.[k] ?? 0);
              const n = Number(val.replace(',', '.'));
              const err = val.trim() === '' ? 'Vul een hoeveelheid in, 0 mag' : !Number.isFinite(n) || n < 0 ? 'Gebruik een getal, zoals 1,5' : '';
              const u = e.k ? 'g' : ri ? unitText(ri.unit, n, ri.unitPlural) : '';
              const changed = ri && ri.q != null && ri.q !== (e.amounts?.[k] ?? ri.q);
              const grams = e.k ? n || 0 : gramsOf(k, ri?.unit ?? '', n || 0);
              const hint = changed ? `recept: ${fmtQty(ri!.q)}${ri!.unit ? ' ' + ri!.unit : ''}` : !e.k && ri && !isWeightUnit(ri.unit) && n ? `≈ ${kc(grams)} g` : '';
              return (
                <li key={k} className={err ? 'bad' : ''}>
                  <div className="es-row">
                    <span className="es-lw">
                      <label htmlFor={`am-${k}`} className="es-l">{r && <span className="es-n" aria-hidden="true">{idx + 1}</span>}{label}{ri?.opt && <em> · optioneel</em>}</label>
                      <span className="meta">{hint}</span>
                    </span>
                    <div className="es-amt">
                      <input id={`am-${k}`} inputMode="decimal" value={val} aria-invalid={!!err} aria-describedby={`ae-${k}`} onChange={(ev) => setAmt(k, ev.target.value)} />
                      <span>{u}</span>
                    </div>
                  </div>
                  {e.k && serving && (
                    <div className="es-serv" role="group" aria-label="Porties">
                      {[1, 2].map((x) => (
                        <button key={x} type="button" className="chip" aria-pressed={n === serving * x} onClick={() => setAmt(k, fmtQ(serving * x))}>{x} {x === 1 ? 'portie' : 'porties'} · {fmtQ(serving * x)} g</button>
                      ))}
                    </div>
                  )}
                  <VariantPick k={k} label={label} entryId={e.id} value={e.variants[k]} grams={grams} open={openK === k} onOpen={(o) => setOpenK(o ? k : null)}
                    onPick={(key) => {
                      const sv = e.k ? freshServing(key) : null;
                      if (sv) setRaw((x) => { const { [k]: _, ...rest } = x; return rest; });
                      setE((x) => ({ ...x, variants: { ...x.variants, [k]: key }, ...(sv && x.k ? { grams: sv } : {}) }));
                    }} />
                  <span id={`ae-${k}`} className="field-msg err">{err}</span>
                </li>
              );
            })}
          </ul>
          <p className="meta es-foot">Wat je kiest, wordt de standaard voor {r ? 'deze ingrediënten' : 'dit product'} in al je recepten.</p>
          {!isNew && (
            <div className="es-drop">
              <span className="es-drop-t">
                <b>{r || e.rid ? 'Hele recept uit deze maaltijd' : 'Uit deze maaltijd'}</b>
                <span className="meta">Haalt {name} weg uit {ml.label.toLowerCase()} van {dayName(day, false)}.</span>
              </span>
              <HoldButton
                label={r || e.rid ? 'Recept weghalen' : 'Weghalen'}
                onConfirm={() => {
                  dropEntry(day, meal, e.id);
                  say(`${name} is weg uit ${ml.label.toLowerCase()}`, { run: () => putEntry(day, meal, entry, false) });
                  onDone();
                }}
              />
            </div>
          )}
        </section>
      </div>
    </NestPage>
  );
}

const MAC = [
  { k: 'c', label: 'Koolhydraten', per: 4, col: '#8fb8f0' },
  { k: 'p', label: 'Eiwitten', per: 4, col: COL.p },
  { k: 'f', label: 'Vetten', per: 9, col: '#e58fb4' },
] as const;
type MK = (typeof MAC)[number]['k'];
const num = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.')));

/**
 * Day target, guided: energy first, then the split as three independent sliders with a
 * live check that they add up to 100%, and the grams follow (carbs and protein 4 kcal
 * per gram, fat 9). Typing grams moves that macro's slider.
 */
export function Targets() {
  const tg = useCounter().targets;
  const [kcal, setKcal] = useState(String(tg.kcal));
  const [pct, setPct] = useState<Record<MK, number>>(() => {
    const raw = MAC.map((m) => (tg[m.k] * m.per * 100) / (tg.kcal || 1));
    const tot = raw.reduce((a, b) => a + b, 0) || 1;
    const o = { c: Math.round((raw[0] / tot) * 100), p: Math.round((raw[1] / tot) * 100), f: 0 } as Record<MK, number>;
    o.f = 100 - o.c - o.p;
    return o;
  });
  const [typing, setTyping] = useState<{ k: MK; v: string } | null>(null);
  const K = num(kcal);
  const kOk = Number.isFinite(K) && K > 0;
  const sumP = pct.c + pct.p + pct.f;
  const grams = (k: MK) => Math.round(((kOk ? K : 0) * pct[k]) / 100 / MAC.find((m) => m.k === k)!.per);
  const onG = (k: MK, v: string) => {
    setTyping({ k, v });
    const n = num(v);
    const m = MAC.find((x) => x.k === k)!;
    if (kOk && Number.isFinite(n) && n >= 0) setPct((p) => ({ ...p, [k]: Math.max(0, Math.min(100, Math.round((n * m.per * 100) / K))) }));
  };
  const gErr = (k: MK) => {
    if (typing?.k !== k) return '';
    const n = num(typing.v);
    return !Number.isFinite(n) ? 'Vul een getal in' : n < 0 ? 'Niet negatief' : kOk && n * MAC.find((m) => m.k === k)!.per > K ? 'Meer dan je hele dagdoel' : '';
  };
  useEffect(() => {
    if (!kOk) return;
    const next = { kcal: K, c: grams('c'), p: grams('p'), f: grams('f') };
    if (next.kcal !== tg.kcal || next.c !== tg.c || next.p !== tg.p || next.f !== tg.f) setTargets(next);
  }, [kcal, pct]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="targets">
      <div className={`tg-step field ${kOk ? '' : 'bad'}`}>
        <label htmlFor="tg-kcal"><span className="tg-n">1</span>Hoeveel kcal per dag?</label>
        <div className="es-amt tg-kcal"><input id="tg-kcal" inputMode="decimal" value={kcal} aria-invalid={!kOk} onChange={(ev) => setKcal(ev.target.value)} /><span>kcal</span></div>
        <span className="field-msg err">{kOk ? '' : 'Vul je dagdoel in, bijvoorbeeld 2200'}</span>
      </div>
      <div className="tg-step">
        <p className="tg-h"><span className="tg-n">2</span>Hoe verdeel je dat?</p>
        <div className="tg-row">
          {MAC.map((m) => (
            <div key={m.k} className="tg-sl" style={{ ['--col' as string]: m.col, ['--v' as string]: `${pct[m.k]}%` }}>
              <label htmlFor={`tg-p-${m.k}`}><span><i />{m.label}</span><b>{pct[m.k]}%</b></label>
              <input id={`tg-p-${m.k}`} type="range" min={0} max={100} step={1} value={pct[m.k]} aria-valuetext={`${pct[m.k]} procent`}
                onChange={(ev) => (setTyping(null), setPct((p) => ({ ...p, [m.k]: +ev.target.value })))} />
            </div>
          ))}
        </div>
        <div className={`tg-bar ${sumP > 100 ? 'over' : ''}`} aria-hidden="true">
          {MAC.map((m) => <span key={m.k} style={{ flexGrow: pct[m.k], background: m.col }}>{pct[m.k] >= 8 ? `${pct[m.k]}%` : ''}</span>)}
          {sumP < 100 && <span className="tg-gap" style={{ flexGrow: 100 - sumP }}>{100 - sumP >= 8 ? `${100 - sumP}%` : ''}</span>}
        </div>
        <p className={`field-msg ${sumP === 100 ? 'okm' : 'warn'}`} aria-live="polite">
          {sumP === 100 ? 'Samen 100%.' : sumP < 100 ? `Samen ${sumP}%: nog ${100 - sumP}% te verdelen.` : `Samen ${sumP}%: ${sumP - 100}% te veel.`}
        </p>
      </div>
      <div className="tg-step">
        <p className="tg-h"><span className="tg-n">3</span>Dat is per dag</p>
        <div className="tg-row">
          {MAC.map((m) => (
            <div key={m.k} className={`field ${gErr(m.k) ? 'bad' : ''}`}>
              <label htmlFor={`tg-g-${m.k}`}><i style={{ background: m.col }} />{m.label}</label>
              <div className="es-amt"><input id={`tg-g-${m.k}`} inputMode="decimal" value={typing?.k === m.k ? typing.v : String(grams(m.k))} aria-invalid={!!gErr(m.k)}
                onChange={(ev) => onG(m.k, ev.target.value)} onBlur={() => setTyping(null)} /><span>g</span></div>
              <span className="field-msg">{gErr(m.k) ? <span className="err">{gErr(m.k)}</span> : `${kc(grams(m.k) * m.per)} kcal`}</span>
            </div>
          ))}
        </div>
        <p className="meta">Koolhydraten en eiwitten geven 4 kcal per gram, vetten 9. Typ je grammen, dan schuift dat schuifje mee.</p>
      </div>
    </div>
  );
}
