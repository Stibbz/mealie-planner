import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ApiError, changeOwnRecipe, counterRange, counterRecipes, dayMacros, dropEntry, dropRecipe, isOwn, macrosLoading, MAX_G, emptyDay, ensureInfo, ensureRecipe, ensureServing, entryMacros, foodEntry, freshServing, gramsOf, ingsOf, isoOf, isWeightUnit, loadCounter, loadWeek, MEAL_LIST,
  mealMacros, newId, newOwnId, OWN_TAG, ownAsRecipe, pickVariant, putEntry, recipeEntry, recipeOf, replaceByRecipe, saveOwnRecipe, servingFor, setTargets, syncWeek, thisWeek, todayIso, unvalued,
  useCounter, type Before, type Entry, type M, type MealKey, itemsOf } from '../lib/counter';
import { DAYS, DAYS_LONG, daysLeftN, evalR, fmtQty, inHuis, status, toggleIng, type Pantry, type Recipe } from '../lib/model';
import { changeDraft, draft, keepDraft, openDraft } from '../lib/keep';
import { pieceLine } from '../lib/piece';
import { fuzzy } from '../lib/search';
import { DAY_FILLED, rank, roomFor, suggest } from '../lib/suggest';
import { useApp } from '../state';
import { useUi } from '../ui/ctx';
import { BarActions, Btn, Nested, PillTabs, reduced, Reveal, SkelRows, SwipeRow, Toggle } from '../ui/fx';
import { I } from '../ui/icons';
import { DraftNote, fly, MainBar, Unfold, useGlide } from '../ui/motion';
import { Dot, Empty, Header, NestPage, Sum, underSum } from '../ui/parts';
import { COL, HalfWheel, MacroBars, MacroLine, NAME } from '../ui/wheel';
import { clashes } from '../lib/ingmatch';
import { Card, MakeRow, MISSING, ProductPicker, SearchInput, Thumb, VariantPick } from './Products';
import { ProductPage } from './ProductPage';
import { Voeding } from './Voeding';
import { ahIdOf } from '../ui/ahmenu';

export const kc = (n: number) => Math.round(n).toLocaleString('nl-NL');
/** One decimal, small amounts two: 0,25 tl must not read as 0,3. */
export const fmtQ = (q: number) => (Math.abs(q) < 10 ? Math.round(q * 100) / 100 : Math.round(q * 10) / 10).toString().replace('.', ',');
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
const portion = (e: Entry) => (e.k ? `${fmtQ(e.grams ?? 0)} g` : `Recept · ${fmtP(e.eaten ?? 1)} ${(e.eaten ?? 1) === 1 ? 'portie' : 'porties'}`);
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
  if (el) show(el, underSum(el));
};
/** Above the save button, once you tried to save: what is still missing. */
const Foot = ({ problem }: { problem: string }) => (problem ? <p className="cp-foot err" role="alert"><I n="info" s={16} w={2.4} /> {problem}</p> : null);

const posNum = (v: string) => { const n = Number(v.replace(',', '.')); return v.trim() !== '' && n >= 0.25 && n <= 100 ? n : null; };
/** What the recipe makes and what you eat of it: two numbers you type, both free to be 1,33. Without `eaten` only what it makes. */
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
      <div className="por-r"><span>Recept is voor</span>{field('por-b', b, setB, onMade, 'Porties in het recept')}<span>{b.trim() === '1' ? 'portie' : 'porties'}</span></div>
      {onEaten && <div className="por-r"><span>Je eet daarvan</span>{field('por-a', a, setA, onEaten, 'Porties die je eet')}<span>{a.trim() === '1' ? 'portie' : 'porties'}</span></div>}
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
/** What you still miss for this. Unfolds to every ingredient, missing ones first; tapping one switches it. */
function Stock({ items }: { items: { k: string; label: string; ah: string | null; m: M | null }[] }) {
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
  const { adding, composing, saving, meal } = pg;
  const now0 = todayIso();
  const day = pg.day ?? now0;
  const days = useMemo(() => thisWeek(dateOf(day)), [day]);
  const isos = days.map(isoOf);
  const monday = isoOf(thisWeek()[0]);
  const earlier = isos[0] < monday;
  const setDay = (d: string) => setPg({ day: d });
  useEffect(() => void loadCounter(...counterRange()), [s.token, monday]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (earlier) void loadWeek(isos[0]); }, [s.token, earlier, isos[0]]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (s.dinner) syncWeek(day, s.dinner[day]); }, [day, s.dinner, c.loaded, !c.days[day], s.recipes]); // eslint-disable-line react-hooks/exhaustive-deps
  const week = earlier ? c.weeks[isos[0]] : 'ok';
  /** The same weekday, a week earlier or later. */
  const shift = (n: number) => { const x = dateOf(day); x.setDate(x.getDate() + n * 7); setDay(isoOf(x)); };
  // Back to where you started, and always four weeks, to fill in what you forgot.
  const far = dateOf(monday);
  far.setDate(far.getDate() - 28);
  const first = [c.since ?? now0, isoOf(far)].sort()[0];
  const d = c.days[day] ?? emptyDay();
  // Right after a refresh the recipe to change is not loaded yet.
  const ready = !pg.recipe || !!recipeOf(pg.recipe);
  // Reached again through the history, an entry shows as it is now, not as it was when it was opened.
  const editing = pg.editing && { meal: pg.editing.meal, e: d[pg.editing.meal].find((x) => x.id === pg.editing!.e.id) ?? pg.editing.e };
  const yday = prevIso(day);
  const prevDay = c.days[yday];
  // Products of everything planned today (and yesterday, for "Zelfde als gisteren"), for the numbers.
  useEffect(() => {
    void ensureInfo([...MEAL_LIST.flatMap((ml) => itemsOf(d[ml.k])), ...(prevDay ? MEAL_LIST.flatMap((ml) => itemsOf(prevDay[ml.k])) : [])]);
  }, [d, prevDay, s.recipes, c.own, !Object.keys(c.info).length]); // eslint-disable-line react-hooks/exhaustive-deps
  const tg = c.targets;
  const total = dayMacros(d);
  const addLabel = adding ? `${MEAL_LIST.find((x) => x.k === adding)!.label} aanvullen` : '';

  const mealLabel = (k: MealKey) => MEAL_LIST.find((x) => x.k === k)!.label;
  const under = meal ? mealLabel(meal) : 'Caloriënteller';
  const back = () => (saving ? setPg({ saving: undefined }) : composing != null ? setPg({ composing: undefined, recipe: undefined }) : editing ? setPg({ editing: undefined }) : adding ? setPg({ adding: undefined }) : waardes ? (setWaardes(false), setQ('')) : setPg({ meal: undefined }));
  const pageKey = waardes ? 'waardes' : saving ? `save-${saving}` : composing != null ? `compose-${pg.recipe ?? adding}` : editing ? `edit-${editing.e.id}` : adding ? `add-${adding}` : meal ? `meal-${meal}` : null;
  const depth = waardes ? 1 : (meal ? 1 : 0) + (adding ? 1 : 0) + (editing ? 1 : 0) + (composing != null || saving ? 1 : 0);
  /** Changed from its page in a meal, that meal gets the new version too. */
  const composed = (id?: string) => {
    const old = editing?.e;
    const r = recipeOf(id);
    if (old && editing && r && d[editing.meal].some((x) => x.id === old.id)) {
      keepDraft(`edit-${old.id}`, undefined);
      putEntry(day, editing.meal, { ...recipeEntry(r), id: old.id, eaten: old.eaten });
    }
    setPg({ composing: undefined, recipe: undefined });
  };
  const forMeal = editing?.meal ?? adding;
  const from = editing ? nameOf(editing.e) : addLabel;
  const page = waardes ? <Voeding onBack={back} />
    : saving ? <SaveAsRecipe day={day} meal={saving} back={under} onBack={back} onDone={() => setPg({ saving: undefined })} />
    : composing != null && forMeal && !ready ? <NestPage back={from} title={composing} onBack={back}><p className="meta">Het recept wordt geladen…</p></NestPage>
    : composing != null && forMeal ? <ComposePage key={pg.recipe ?? 'new'} day={day} meal={forMeal} name={composing} edit={pg.recipe} inMeal={!!editing} back={from} onBack={back} onDone={composed} />
    : editing?.e.k ? <ProductPage key={editing.e.id} day={day} meal={editing.meal} entry={editing.e} back={under} onBack={back} onDone={() => setPg({ editing: undefined })} />
    : editing ? <EntryPage key={`${editing.e.id}-${editing.e.rid}`} day={day} meal={editing.meal} entry={editing.e} back={under} onBack={back} onDone={() => setPg({ editing: undefined })} />
    : adding ? <AddPage day={day} meal={adding} back={under} onBack={back} onCompose={(n, id) => setPg({ composing: n, recipe: id })} />
    : meal ? <MealPage day={day} meal={meal} onBack={back} />
    : null;

  // The meal you are most likely here for: by the clock today, else the first one still empty.
  const h = new Date().getHours();
  const now = day === todayIso() ? (h < 11 ? 'Ontbijt' : h < 15 ? 'Lunch' : h < 21 ? 'Diner' : 'Tussendoortjes') : null;
  const next = MEAL_LIST.find((x) => (now ? x.label === now : !d[x.k].length)) ?? MEAL_LIST[2];
  const enough = total.kcal >= tg.kcal * DAY_FILLED;
  const mainBtn = pageKey == null && week === 'ok' && <Btn variant={pg.sug && enough ? 'ghost' : 'primary'} icon="plus" full onClick={() => setPg({ meal: next.k })}>{next.label} {d[next.k].length ? 'aanvullen' : 'invullen'}</Btn>;

  if (!c.available)
    return (
      <div className="screen teller">
        <Header title="Caloriënteller" />
        <Empty icon="voeding" title="De Caloriënteller is nog niet beschikbaar" text="De server van Foodplanner kan zijn database niet openen. Kijk in de logboeken van de container." />
      </div>
    );

  return (
    <Nested pageKey={pageKey} depth={depth} page={page} onBack={back}>
      <div className="screen fill teller">
        <Header title="Caloriënteller" sub={`${dayName(day)} · ${fmtDate(dateOf(day))}`}>
          {desktop && c.products && (
            <button type="button" className="icon-btn with-l" onClick={() => (setQ(''), setWaardes(true))}>
              <I n="voeding" s={18} />
              <span className="ib-l">Voedingswaardes</span>
            </button>
          )}
        </Header>
        <div className="sticky-sub">
          <div className="weeknav" role="group" aria-label="Week">
            <button type="button" className="icon-btn" aria-label="Vorige week" disabled={isos[0] <= first} onClick={() => shift(-1)}><I n="chevronLeft" s={18} w={2.4} /></button>
            <p aria-live="polite">{earlier ? <>{days[0].getMonth() === days[6].getMonth() ? days[0].getDate() : fmtDate(days[0])} – {fmtDate(days[6])} <button type="button" className="link" onClick={() => setDay(now0)}>Naar vandaag</button></> : 'Deze week'}</p>
            <button type="button" className="icon-btn" aria-label="Volgende week" disabled={!earlier} onClick={() => shift(1)}><I n="chevronRight" s={18} w={2.4} /></button>
          </div>
          <PillTabs label="Dag" role="radiogroup" className="pills-days" value={day} onChange={setDay}
            items={days.map((dt, i) => ({ k: isos[i], label: `${DAYS[i]} ${dt.getDate()}`, dot: MEAL_LIST.some((x) => c.days[isos[i]]?.[x.k]?.length) ? 'heeft maaltijden' : undefined }))} />
        </div>
        {!c.products && <p className="banner warn"><I n="voeding" s={18} /><span>Er is geen voedingsdatabase op de server, dus alles telt als 0 kcal.</span></p>}
        {(c.error || c.unsent > 0) && (
          <p className="banner warn" role="status"><I n="wifiOff" s={18} /><span>
            {c.error && <>De Caloriënteller is niet bereikbaar. Dit is wat dit apparaat het laatst had. </>}
            {c.unsent > 0 && <>{c.unsent === 1 ? '1 wijziging is' : `${c.unsent} wijzigingen zijn`} nog niet verstuurd. Dat gaat vanzelf zodra er verbinding is.</>}
          </span></p>
        )}
        {week === 'fail' ? <Empty icon="wifiOff" title="Deze week kon niet worden geladen" text="Eerdere weken staan niet op dit apparaat, daar is verbinding voor nodig." action={<Btn variant="ghost" onClick={() => void loadWeek(isos[0], true)}>Probeer opnieuw</Btn>} /> :
        <Reveal ready={c.loaded && week === 'ok'} label="Je dag wordt geladen" skeleton={<div className="t-load"><span className="sk t-load-b" /><SkelRows n={4} h={64} /></div>}>
        <section className="t-band" aria-label="Samenvatting van de dag">
          <HalfWheel key={day} m={total} t={tg} kcalTarget={tg.kcal} compact />
          <MacroBars m={total} t={tg} />
          <p className="t-goal">Dagdoel <b>{kc(tg.kcal)} kcal</b></p>
        </section>
        <div className="t-meals">
          {MEAL_LIST.map((ml) => {
            const list = d[ml.k];
            const mm = mealMacros(list);
            const empty = list.flatMap(unvalued);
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
                    {empty.length ? <span className="st-miss">{MISSING}</span>
                      : <span>{list.length ? `${Math.round((mm.kcal / (tg.kcal || 1)) * 100)}% van je dag` : ml.k === 'diner' && s.dinner === null && !s.offline ? 'Weekplan laden…' : day < now0 ? 'Niets ingevuld' : 'Nog niets gepland'}</span>}
                  </span>
                  {list.length > 0 && <MacroLine m={mm} />}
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
        </Reveal>}
        {mainBtn && <MainBar desktop={desktop}>{pg.sug ? (enough ? <BarActions second={mainBtn} main={<BackToSug main />} /> : <BarActions second={<BackToSug />} main={mainBtn} />) : mainBtn}</MainBar>}
      </div>
    </Nested>
  );
}

/** Back to the suggestions, for who came from their day filter. Everything on the day is saved already. */
function BackToSug({ main }: { main?: boolean }) {
  const { go } = useUi();
  return <Btn variant={main ? 'primary' : 'ghost'} icon={main ? 'koken' : undefined} full onClick={() => go('suggesties')}>Naar suggesties</Btn>;
}

/** One meal: what is in it and how much each item adds, food to add, and what would fit. */
function MealPage({ day, meal, onBack }: { day: string; meal: MealKey; onBack: () => void }) {
  const tick = useTick();
  const { s, say } = useApp();
  const c = useCounter();
  const { desktop, pg, setPg } = useUi();
  const enough = !!pg.sug && dayMacros(c.days[day] ?? emptyDay()).kcal >= c.targets.kcal * DAY_FILLED;
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  const list = c.days[day]?.[meal] ?? [];
  const mm = mealMacros(list);
  const tg = c.targets;
  const box = useRef<HTMLUListElement>(null);
  useGlide(box);
  const future = day >= todayIso();
  const holes = list.filter((e) => unvalued(e).length);
  const remove = (e: Entry) => {
    dropEntry(day, meal, e.id);
    say(`${nameOf(e)} is weg uit ${ml.label.toLowerCase()}`, { run: () => putEntry(day, meal, e, false) });
  };
  return (
    <NestPage back="Caloriënteller" onBack={onBack} title={ml.label} sub={`${dayName(day)} ${fmtDate(dateOf(day))}`} className="meal-page"
      foot={pg.sug ? <BarActions
        second={enough ? <Btn variant="secondary" full onClick={() => setPg({ adding: meal })}>Eten toevoegen</Btn> : <BackToSug />}
        main={enough ? <BackToSug main /> : <Btn variant="primary" icon="plus" full onClick={() => setPg({ adding: meal })}>Eten toevoegen</Btn>}
        more={list.length > 1 ? [{ label: 'Bewaar als recept', icon: 'copy', onSelect: () => setPg({ saving: meal }) }] : []} /> : <BarActions
        second={list.length > 1 && <Btn variant="secondary" full onClick={() => setPg({ saving: meal })}>Bewaar als recept</Btn>}
        main={<Btn variant="primary" icon="plus" full onClick={() => setPg({ adding: meal })}>Eten toevoegen</Btn>} />}>
      {list.length > 0 && (
        <section className="mp-sum" aria-label="Samen">
          <p className="mp-k"><b>{kc(mm.kcal)}</b> kcal <span>{Math.round((mm.kcal / (tg.kcal || 1)) * 100)}% van je dag</span></p>
          <ul>
            {(['c', 'p', 'f'] as const).map((k) => {
              const pct = Math.round((mm[k] / (tg[k] || 1)) * 100);
              return (
                <li key={k}>
                  <span>{NAME[k]}</span><b>{Math.round(mm[k])} g</b>
                  <i aria-hidden="true"><i style={{ width: `${Math.min(100, pct)}%`, background: COL[k] }} /></i><span className="sr">{pct}% van je dag</span>
                </li>
              );
            })}
          </ul>
          {holes.length > 0 && (
            <p className="mp-low"><I n="info" s={18} w={2.4} /><b>Dit totaal is onvolledig</b></p>
          )}
        </section>
      )}
      {list.length > 0 && (
        <ul className="mlist2 mp-list" ref={box}>
          {list.map((e) => {
            const m = entryMacros(e);
            const r = e.rid ? recipeOf(e.rid) : undefined;
            const no = unvalued(e).length;
            const v = e.k ? pickVariant(e.k, e.variants[e.k]) : undefined;
            // The row names the ingredient only, so say it when its product is something else (Peer with a drink).
            const off = !!v && !no && !v.gone && !v.fits && clashes(v.name, nameOf(e), v.brand) === 'wrong';
            // Days that have passed don't need groceries any more.
            const miss = !future ? 0 : e.k ? Number(!inHuis(s, e.k)) : r ? evalR(s, r).missing.filter((i) => !e.out?.includes(i.k)).length : 0;
            return (
              <li key={e.id} data-g={e.id} className={no && e.k ? 'no-val' : ''}>
                <SwipeRow desktop={desktop} label={nameOf(e)} del="Uit maaltijd" onRemove={() => remove(e)} right={e.k && miss ? { label: 'In huis', icon: 'kast', run: () => tick(e.k!, nameOf(e)) } : undefined}>
                  {(del: ReactNode) => {
                    const open = () => setPg({ editing: { meal, e } });
                    const card = (
                      <Card ah={e.k ? ahIdOf(pickVariant(e.k, e.variants[e.k]).key) : null} thumb={r && <Thumb r={r} />} title={nameOf(e)} m={no && e.k ? null : m} icon="chevronRight"
                        left={<>{portion(e)}{no > 0 ? <span className="st-miss">{MISSING}</span> : off ? <span className="st-miss">Product past niet</span> : !e.k && miss > 0 && <span className="st-miss">{missText(miss)}</span>}</>} />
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
      {!list.length && (
        <button type="button" className="mp-empty" onClick={() => setPg({ adding: meal })}><span className="mp-empty-p"><I n="plus" s={20} w={2.4} /></span>Voeg eten toe</button>
      )}
      {!list.length && <Suggestions day={day} meal={meal} onAdd={(e, from) => {
        fly(from, () => [...document.querySelectorAll('.mp-list > li')].pop(), e.rid);
        putEntry(day, meal, e, false);
        say(`${nameOf(e)} staat bij ${ml.label.toLowerCase()} · ${kc(entryMacros(e).kcal)} kcal`, { run: () => dropEntry(day, meal, e.id) });
      }} />}
    </NestPage>
  );
}
/** What the missing ingredients of a recipe are called in a list: always in words, never a bare number. */
const missText = (n: number) => `Mist ${n} ${n === 1 ? 'ingrediënt' : 'ingrediënten'}`;

/** How many of the things you had at this meal before show at once; the rest unfolds. */
const BEFORE_N = 6;
/**
 * Food for this meal. First everything you had at this kind of meal before, then recipes meant for it that you
 * have not had there yet; both sorted by what fits best in the day (lib/suggest.ts). What a tap does is up to the page.
 * `short`: only the few best products, for the tab Producten in the window in which you add.
 */
function Suggestions({ day, meal, skip = [], short, onAdd }: { day: string; meal: MealKey; skip?: string[]; short?: boolean; onAdd: (e: Entry, from: Element | null) => void }) {
  const { s, foods } = useApp();
  const c = useCounter();
  const { desktop } = useUi();
  const [all, setAll] = useState(false);
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  const d = c.days[day] ?? emptyDay();
  const today = todayIso();
  // For a day that has passed it no longer matters what is in the house.
  const past = day < today;
  const stockOf = (r: Recipe) => { const e = evalR(s, r); return past ? 1 : e.req.length ? e.haveN / e.req.length : 0; };
  const fits = (r: Recipe) => r.tags.some((t) => ml.tags.includes(t.toLowerCase()) || t === ml.label);
  const known = useMemo(() => counterRecipes(s.recipes).filter((r) => r.ings.length > 0), [s.recipes, c.own]);
  // Had at this meal before: from the server, plus what was added since.
  const had = useMemo(() => {
    const here: Before[] = [...Object.entries(c.days).filter(([iso]) => iso <= today && iso !== day).flatMap(([iso, x]) => x[meal].map((e) => ({ rid: e.rid, k: e.k, label: e.label, first: iso }))), ...(c.before[meal] ?? []).filter((x) => x.first <= today)];
    const rs = new Map<string, Recipe>(), ks = new Map<string, string>();
    for (const x of here) {
      if (x.k) ks.has(x.k) || ks.set(x.k, foods.find((f) => f.k === x.k)?.label ?? x.label ?? x.k);
      else {
        // An own recipe that was changed since has a new id under the same name.
        const old = c.own.find((o) => o.id === x.rid && o.gone);
        const r = known.find((r) => (old ? r.id.startsWith('own-') && r.t === old.name : r.id === x.rid));
        if (r) rs.set(r.id, r);
      }
    }
    return { rs, ks };
  }, [c.days, c.before, c.own, known, foods, meal, day, today]);
  // Then recipes for this meal, the ones you can make first.
  const others = useMemo(() => known.filter((r) => fits(r) && !had.rs.has(r.id)).sort((a, b) => stockOf(b) - stockOf(a)).slice(0, 24), [known, had, meal, s.have, s.staples, s.out]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void ensureInfo([...[...had.rs.values(), ...others].flatMap((r) => r.ings.map((i) => ({ k: i.k, label: i.label }))), ...[...had.ks].map(([k, label]) => ({ k, label }))]), [had, others]);
  const inMeal = new Set([...skip, ...d[meal].map((e) => e.k ?? e.rid)]);
  const planned = new Set([...inMeal, ...MEAL_LIST.flatMap((x) => d[x.k].map((e) => e.k ?? e.rid))]);
  const sum = Object.fromEntries(MEAL_LIST.map((x) => [x.k, mealMacros(d[x.k])])) as Record<MealKey, M>;
  const room = roomFor(meal, sum, c.targets, day === today ? new Date().getHours() : null);
  const ofRecipe = (r: Recipe) => {
    const e = recipeEntry(r);
    return { item: { id: r.id, name: r.t, e, r: r as Recipe | undefined, miss: past ? 0 : evalR(s, r).missing.length }, m: entryMacros(e), stock: stockOf(r), fits: true };
  };
  const before = rank([
    ...[...had.rs.values()].filter((r) => !inMeal.has(r.id) && !(c.products && macrosLoading(r))).map(ofRecipe),
    ...[...had.ks].filter(([k]) => !inMeal.has(k) && (!c.products || c.info[k])).map(([k, label]) => {
      const e = foodEntry(k, label);
      const have = past || inHuis(s, k);
      return { item: { id: k, name: label, e, r: undefined, miss: Number(!have) }, m: entryMacros(e), stock: Number(have), fits: true };
    }),
  ], room);
  const fresh = suggest(others.filter((r) => !planned.has(r.id) && r.ings.filter((i) => pickVariant(i.k).kcal > 0).length >= r.ings.length * 0.6).map(ofRecipe), room);
  const left = Math.round(room.left.kcal);
  const why = left < 50 ? 'Je dagdoel is al vol.' : room.begun || room.tight >= 0.5 ? `Nog ${kc(left)} kcal over. Wat daar het best in past staat bovenaan.` : 'Nog genoeg ruimte: bovenaan staat wat je in huis hebt, met veel eiwitten.';
  const list = (l: typeof before) => (
    <ul className="pick">
      {l.map(({ item, m }) => {
        const no = unvalued(item.e).length > 0;
        return (
          <li key={item.id}><SwipeRow none desktop={desktop} label={item.name}>
            <button type="button" className="pick-r" aria-label={`${item.name} toevoegen`} onClick={(ev) => onAdd({ ...item.e, id: newId() }, ev.currentTarget.querySelector('.card-b > svg'))}>
              <Card ah={item.e.k ? ahIdOf(pickVariant(item.e.k).key) : null} thumb={item.r && <Thumb r={item.r} />} title={item.name} m={no && item.e.k ? null : m} icon="plus"
                left={<>{portion(item.e)}{no ? <span className="st-miss">{MISSING}</span> : past ? null : item.miss ? <span className="st-miss">{item.e.k ? 'Niet op voorraad' : missText(item.miss)}</span> : <span className="st-ok">In huis</span>}</>} />
            </button>
          </SwipeRow></li>
        );
      })}
    </ul>
  );
  if (short) {
    const few = suggest(before.filter((x) => x.item.e.k), room);
    return few.length ? <section className="mp-sug"><h3 className="as-h">Suggesties</h3>{list(few)}</section> : null;
  }
  if (!before.length && !fresh.length && left >= 50) return null;
  const more = before.length - BEFORE_N;
  return (
    <section className="mp-sug">
      <h3 className="as-h">Suggesties</h3>
      <p className="meta">{why}</p>
      {before.length > 0 && (
        <>
          <h4 className="mp-sug-h">{`Eerder bij ${ml.label.toLowerCase()}`}</h4>
          {list(before.slice(0, BEFORE_N))}
          {more > 0 && <><Unfold open={all}>{list(before.slice(BEFORE_N))}</Unfold><button type="button" className="mp-sug-more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Minder tonen' : `Nog ${more} van eerder`}<I n="chevronDown" s={16} /></button></>}
        </>
      )}
      {fresh.length > 0 && <>{before.length > 0 && <h4 className="mp-sug-h">{`Andere recepten voor ${ml.label.toLowerCase()}`}</h4>}{list(fresh)}</>}
    </section>
  );
}

type Basket = { list: Entry[]; keep: boolean; name: string };
/**
 * Adding to a meal: one window in which you pick as much as you like, products and recipes. Nothing
 * is in the meal until "Toevoegen"; until then what you picked is kept as a draft. It can be kept as
 * a recipe in the same go.
 */
function AddPage({ day, meal, back, onBack, onCompose }: { day: string; meal: MealKey; back: string; onBack: () => void; onCompose: (name: string, id?: string) => void }) {
  const { s, say } = useApp();
  const c = useCounter();
  const { pg, setPg, desktop } = useUi();
  const tab = pg.list ?? 'prod';
  // One search for both lists, so switching tabs looks for the same thing.
  const [qr, setQr] = useState('');
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  const dk = `add-${day}-${meal}`;
  const [b, setB] = useState<Basket>(() => draft<Basket>(dk) ?? { list: [], keep: false, name: '' });
  useEffect(() => keepDraft(dk, b.list.length ? b : undefined), [b]); // eslint-disable-line react-hooks/exhaustive-deps
  /** What is typed in an amount, as long as it is no valid number. */
  const [raw, setRaw] = useState<Record<string, string>>({});
  const [openK, setOpenK] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [taken, setTaken] = useState('');
  const [busy, setBusy] = useState(false);
  const { list } = b;
  const box = useRef<HTMLUListElement>(null);
  useGlide(box);
  const upd = (id: string, p: Partial<Entry>) => setB((x) => ({ ...x, list: x.list.map((e) => (e.id === id ? { ...e, ...p } : e)) }));
  const drop = (id: string) => {
    setB((x) => ({ ...x, list: x.list.filter((e) => e.id !== id) }));
    setRaw(({ [id]: _, ...x }) => x);
  };
  const put = (e: Entry) => {
    setQr('');
    setB((x) => ({ ...x, list: [e, ...x.list] }));
    document.querySelector('.content')?.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
    // An AH product from before servings were kept: its serving arrives a moment later.
    if (e.k) void ensureServing(e.variants[e.k]).then((g) => g && setB((x) => ({ ...x, list: x.list.map((y) => (y.id === e.id && y.grams === 100 ? { ...y, grams: g } : y)) })));
  };
  const has = new Set(list.map((e) => e.k ?? e.rid));
  const fits = (r: Recipe) => r.tags.some((t) => ml.tags.includes(t.toLowerCase()) || t === ml.label);
  const found = counterRecipes(s.recipes)
    .filter((r) => !has.has(r.id) && fuzzy(qr, r.t, r.tags.join(' '), ...r.ings.map((i) => i.label)))
    .sort((x, y) => Number(fits(y)) - Number(fits(x)) || Number(!!c.lastUse[y.id]) - Number(!!c.lastUse[x.id]) || x.t.localeCompare(y.t, 'nl'));
  const recipes = found.slice(0, 30);
  useEffect(() => void ensureInfo(itemsOf(list)), [list.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (tab === 'rec') void ensureInfo(recipes.flatMap((r) => r.ings.map((i) => ({ k: i.k, label: i.label }))));
  }, [tab, qr, s.recipes.length, c.own.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const num = (e: Entry, v: string) => { const n = Number(v.replace(',', '.')); return v.trim() === '' || !Number.isFinite(n) ? null : e.k ? (n >= 0 && n <= MAX_G ? n : null) : posNum(v); };
  const bad = list.find((e) => raw[e.id] != null && num(e, raw[e.id]) == null);
  const lines = linesOf(list);
  const canKeep = lines.length > 1 && (list.length > 1 || !!list[0]?.k);
  const keep = b.keep && canKeep;
  const lower = b.name.trim().toLowerCase();
  const nameErr = !keep ? '' : !lower ? 'Geef het recept een naam' : taken === lower || counterRecipes(s.recipes).some((r) => r.t.toLowerCase() === lower) ? 'Er is al een recept met deze naam' : '';
  const m = mealMacros(list);
  const empty = list.flatMap(unvalued).length;
  const save = async () => {
    setTried(true);
    if (bad) return goTo(`ap-${bad.id}`);
    if (nameErr) return goTo('ap-name');
    if (busy || !list.length) return;
    const own = keep ? { id: newOwnId(), name: b.name.trim(), made: 1, meal, ings: lines.map((l) => ({ k: l.k, label: l.label, q: l.g })) } : null;
    if (own) {
      setBusy(true);
      try {
        await saveOwnRecipe(own);
      } catch (err) {
        setBusy(false);
        if (err instanceof ApiError && err.status === 409) return setTaken(lower), goTo('ap-name');
        return say('Het recept kon niet worden bewaard');
      }
    }
    keepDraft(dk, undefined);
    // Picked last stands on top here; in the meal it goes in the order you picked. Kept as a recipe, it is that recipe.
    const es = own ? [{ ...recipeEntry(ownAsRecipe(own)), variants: Object.fromEntries(lines.map((l) => [l.k, pickVariant(l.k, l.v).key]).filter(([, v]) => v)) }] : [...list].reverse();
    es.forEach((e) => putEntry(day, meal, e));
    say(`${es.length === 1 ? nameOf(es[0]) : `${es.length} dingen`} bij ${ml.label.toLowerCase()} gezet${keep ? ' en bewaard als recept' : ''}`, { run: () => es.forEach((e) => dropEntry(day, meal, e.id)) });
    onBack();
  };

  const chosen = list.length > 0 && (
    <section className="ap-sel" aria-label="Gekozen">
      <h3 className="as-h">Gekozen</h3>
      <ul ref={box}>
        {list.map((e) => {
          const v = raw[e.id] ?? (e.k ? fmtQ(e.grams ?? 0) : fmtP(e.eaten ?? 1));
          const err = num(e, v) == null ? (e.k ? 'Vul een aantal gram in, zoals 150' : 'Vul een getal in van 0,25 tot 100') : '';
          const none = !!e.k && pickVariant(e.k, e.variants[e.k]).source === 'none';
          return (
            <li key={e.id} data-g={e.id} className={err ? 'bad' : ''}>
              <div className="ap-row">
                <label htmlFor={`ap-${e.id}`}><b>{nameOf(e)}</b>{!none && <small>{!e.k && 'Recept · '}{kc(entryMacros(e).kcal)} kcal</small>}</label>
                <span className="es-amt">
                  <input id={`ap-${e.id}`} inputMode="decimal" autoComplete="off" value={v} aria-invalid={!!err} onFocus={(ev) => { const t = ev.currentTarget; setTimeout(() => t.select(), 0); }}
                    onChange={(ev) => { const x = ev.target.value; const n = num(e, x); setRaw((r) => ({ ...r, [e.id]: x })); if (n != null) upd(e.id, e.k ? { grams: n } : { eaten: n }); }} />
                  <span>{e.k ? 'g' : v.trim() === '1' ? 'portie' : 'porties'}</span>
                </span>
                <button type="button" className="ap-x" aria-label={`${nameOf(e)} niet toevoegen`} onClick={() => drop(e.id)}><I n="x" s={16} w={2.4} /></button>
              </div>
              {none && <VariantPick k={e.k!} label={nameOf(e)} entryId="" value={e.variants[e.k!]} grams={e.grams ?? 0} open={openK === e.id} onOpen={(o) => setOpenK(o ? e.id : null)}
                onPick={(key) => (setOpenK(null), upd(e.id, { variants: { [e.k!]: key }, ...(freshServing(key) ? { grams: freshServing(key)! } : {}) }))} />}
              {err && <span className="field-msg err">{err}</span>}
            </li>
          );
        })}
      </ul>
      {canKeep && (
        <div className="ap-keep">
          <Toggle id="ap-keep" on={b.keep} label="Bewaar dit ook als recept" onChange={(on) => { setB((x) => ({ ...x, keep: on })); if (on) setTimeout(() => document.getElementById('ap-name')?.focus(), 30); }} />
          {keep && (
            <div className={`field ${tried && nameErr ? 'bad' : ''}`}>
              <label htmlFor="ap-name">Naam van het recept</label>
              <input id="ap-name" value={b.name} autoComplete="off" placeholder="Bijvoorbeeld Ontbijt met kwark" aria-invalid={tried && !!nameErr} onChange={(ev) => { const x = ev.target.value; setB((y) => ({ ...y, name: x })); }} />
              {tried && nameErr && <span className="field-msg err">{nameErr}</span>}
            </div>
          )}
        </div>
      )}
    </section>
  );
  return (
    <NestPage back={back} onBack={onBack} title={`${ml.label} aanvullen`} sub={`${dayName(day)} ${fmtDate(dateOf(day))}`} className="add-page"
      top={list.length > 0 && <Sum m={m} label={empty ? <span className="st-miss">{MISSING}</span> : `${list.length} gekozen`} />}
      foot={<>
        {!list.length && <p className="cp-foot">Kies een of meer producten of recepten</p>}
        {list.length > 0 && <Btn variant="ghost" onClick={() => (keepDraft(dk, undefined), onBack())}>Annuleren</Btn>}
        <Btn variant="primary" icon="plus" full disabled={!list.length || busy} onClick={() => void save()}>Toevoegen</Btn>
      </>}>
      <PillTabs label="Wat je toevoegt" className="ap-tabs" value={tab} onChange={(k) => setPg({ list: k as 'prod' | 'rec' })}
        items={[{ k: 'prod', label: 'Producten' }, { k: 'rec', label: 'Recepten', badge: tab === 'prod' && qr.trim().length > 1 ? found.length : 0 }]} />
      <div className="ap-cols">
        {tab === 'prod' ? (
          <section role="tabpanel" aria-label="Producten"><ProductPicker id="ap-prod" adds exclude={list.flatMap((e) => e.k ?? [])} between={<>{chosen}<h3 className="as-h">Producten</h3></>}
            after={(shown) => <Suggestions short day={day} meal={meal} skip={[...has, ...shown] as string[]} onAdd={put} />} onPick={(k, label, key) => put(foodEntry(k, label, key))} q={qr} setQ={setQr} /></section>
        ) : (
          <section role="tabpanel" aria-label="Recepten">
            <div className="vadd-in"><I n="search" s={16} />
              <SearchInput id="ap-rec" q={qr} setQ={setQr} onEnter={() => onCompose(qr.trim())} placeholder="Zoek een recept" />
            </div>
            {!qr.trim() && chosen}
            <MakeRow title={qr.trim() ? `“${qr.trim()}” zelf samenstellen` : 'Nieuw recept samenstellen'} onClick={() => onCompose(qr.trim())} />
            <ul className="pick">
              {recipes.map((r) => {
                const e = recipeEntry(r);
                const row = (
                  <button type="button" className="pick-r" aria-label={`${r.t}${isOwn(r) ? '' : ' uit Mealie'} kiezen`} onClick={() => put(e)}>
                    <Card thumb={<Thumb r={r} />} title={r.t} left={portion(e)} m={entryMacros(e)} icon="plus" />
                  </button>
                );
                return (
                  <li key={r.id} className={isOwn(r) ? '' : 'no-act'}>
                    {isOwn(r) ? (
                      <SwipeRow desktop={desktop} label={r.t} del="Verwijderen" second={{ label: 'Aanpassen', icon: 'pencil', run: () => onCompose(r.t, r.id) }}
                        onRemove={() => say(`${r.t} is verwijderd uit je recepten`, { run: dropRecipe(r.id) })}>{row}</SwipeRow>
                    ) : <SwipeRow none desktop={desktop} label={r.t}>{row}</SwipeRow>}
                  </li>
                );
              })}
            </ul>
            {!recipes.length && <p className="meta">{qr ? `Geen recept gevonden voor “${qr}”.` : 'Nog geen recepten.'}</p>}
          </section>
        )}
      </div>
    </NestPage>
  );
}

/** What a standard portion of this ingredient weighs, in small under its name. */
function PieceHint({ k, label, v }: { k: string; label: string; v?: string }) {
  useCounter();
  const x = pickVariant(k, v);
  useEffect(() => void ensureServing(x.key), [x.key]);
  const g = servingFor(k, x);
  return g ? <span className="meta">{pieceLine(label, g)}</span> : null;
}
/** The most the server takes for an amount in the recipe's own unit. */
const MAX_Q = 100000;
const portions = (n: number) => `${fmtP(n)} ${n === 1 ? 'portie' : 'porties'}`;

/** Everything in these entries as single products with grams, the ingredients of recipes included, for the portion you eat. */
function linesOf(es: Entry[]) {
  const acc = new Map<string, { k: string; label: string; g: number; v?: string }>();
  const put = (k: string, label: string, g: number, v?: string) => {
    const cur = acc.get(k);
    if (cur) cur.g += g;
    else acc.set(k, { k, label, g, v });
  };
  for (const e of es) {
    if (e.k) put(e.k, e.label ?? e.k, e.grams ?? 0, e.variants[e.k]);
    else {
      const share = (e.eaten ?? 1) / (e.made ?? 1);
      ingsOf(e).forEach((i) => put(i.k, i.label, gramsOf(i.k, i.unit, e.amounts?.[i.k] ?? i.q ?? 0, e.variants[i.k]) * share, e.variants[i.k]));
    }
  }
  return [...acc.values()].map((x) => ({ ...x, g: Math.round(x.g * 10) / 10 }));
}

/**
 * Keeps what is in a meal as a recipe of your own. Every product (also the ingredients of a recipe
 * in the meal) is a line you can switch off, with the amount as it is now; the recipe is for what you
 * ate, so the portions you ate are already worked in.
 */
function SaveAsRecipe({ day, meal, back, onBack, onDone }: { day: string; meal: MealKey; back: string; onBack: () => void; onDone: () => void }) {
  const { s, say } = useApp();
  const c = useCounter();
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  const lines = useMemo(() => linesOf(c.days[day]?.[meal] ?? []), [c.days, day, meal, c.own, s.recipes]); // eslint-disable-line react-hooks/exhaustive-deps
  const [name, setName] = useState('');
  const [made, setMade] = useState(1);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [raw, setRaw] = useState<Record<string, string>>({});
  const [badPor, setBadPor] = useState(false);
  const [tried, setTried] = useState(false);
  const [taken, setTaken] = useState('');
  const [busy, setBusy] = useState(false);
  const qn = (v: string) => { const n = Number(v.replace(',', '.')); return v.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= MAX_G ? n : null; };
  const val = (l: (typeof lines)[number]) => raw[l.k] ?? fmtQ(l.g);
  const chosen = lines.filter((l) => !off.has(l.k));
  const lower = name.trim().toLowerCase();
  const nameErr = !name.trim() ? 'Geef het recept een naam'
    : taken === lower || counterRecipes(s.recipes).some((r) => r.t.toLowerCase() === lower) ? 'Er is al een recept met deze naam' : '';
  const ingErr = chosen.length ? '' : 'Kies minstens één ingrediënt';
  const badAmt = chosen.some((l) => qn(val(l)) == null);
  const m = chosen.reduce((acc, l) => {
    const v = pickVariant(l.k, l.v);
    const g = (qn(val(l)) ?? 0) / 100;
    return { kcal: acc.kcal + v.kcal * g, c: acc.c + v.c * g, p: acc.p + v.p * g, f: acc.f + v.f * g };
  }, { kcal: 0, c: 0, p: 0, f: 0 });
  const problem = nameErr || (badPor ? 'Vul de porties in' : '') || ingErr || (badAmt ? 'Vul bij elk ingrediënt een hoeveelheid in' : '');
  const save = async () => {
    setTried(true);
    if (problem) return goTo(nameErr ? 'sr-name' : badPor ? 'por-b' : `sr-${(badAmt ? chosen.find((l) => qn(val(l)) == null)! : lines[0])?.k}`);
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
    const undo = replaceByRecipe(day, meal, own, chosen.map((l) => ({ k: l.k, v: l.v })));
    say(`${own.name} is bewaard als recept en staat nu bij ${ml.label.toLowerCase()} in plaats van de losse ingrediënten, 1 portie`, { run: undo });
    onDone();
  };
  return (
    <NestPage back={back} onBack={onBack} title="Bewaar als recept" sub={`Uit ${ml.label.toLowerCase()} van ${dayName(day, false)}`} className="entry-page compose-page"
      foot={<>
        <Foot problem={tried ? problem : ''} />
        <Btn variant="ghost" onClick={onBack}>Annuleren</Btn>
        <Btn variant="primary" icon="plus" full disabled={busy} onClick={() => void save()}>1 portie toevoegen</Btn>
      </>}>
      <div className="cp-main">
        <div className={`field cp-name ${tried && nameErr ? 'bad' : ''}`}>
          <label htmlFor="sr-name">Naam</label>
          <input id="sr-name" value={name} placeholder="Bijvoorbeeld Ontbijt met kwark" aria-invalid={tried && !!nameErr} onChange={(ev) => setName(ev.target.value)} />
          <span className="field-msg err">{tried ? nameErr : ''}</span>
        </div>
        <section>
          <h3 className="as-h">Porties</h3>
          <Portions made={made} onMade={setMade} onBad={setBadPor} />
        </section>
        <Sum m={m} title="Hele recept" label={portions(made)} />
        <section>
          <h3 className="as-h">Welke ingrediënten? <span className="as-n">{chosen.length} van {lines.length}</span></h3>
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
                        <input type="checkbox" role="switch" className="tgi" checked={on} onChange={() => setOff((x) => { const y = new Set(x); if (y.has(l.k)) y.delete(l.k); else y.add(l.k); return y; })} aria-label={`${l.label} in het recept`} />
                        {' '}{l.label}
                      </label>
                      <PieceHint k={l.k} label={l.label} v={l.v} />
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
        </section>
        <Sum small m={{ kcal: m.kcal / made, c: m.c / made, p: m.p / made, f: m.f / made }} title="In 1 portie" />
      </div>
    </NestPage>
  );
}

/**
 * A recipe of your own: a few ingredients with their amounts, saved with the number of portions it
 * makes. It works like filling in a meal (same cards, same product pick, same search), and saving
 * keeps it as a recipe and picks it for this meal. `edit`: an own recipe to change; then nothing is
 * added to the meal, and meals that already have it keep it as it was.
 */
function ComposePage({ day, meal, name: name0, edit, inMeal, back, onBack, onDone }: { day: string; meal: MealKey; name: string; edit?: string; /** Opened from its page in a meal. */ inMeal?: boolean; back: string; onBack: () => void; onDone: (id?: string) => void }) {
  const { s, say } = useApp();
  const { desktop } = useUi();
  const c = useCounter();
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  // What you had filled in when you left this page without saving.
  const dk = edit ? `change-${edit}` : `compose-${meal}`;
  type ComposeDraft = { name: string; made: number; ings: { k: string; label: string; raw: string }[]; vars: Record<string, string> };
  const [saved] = useState(() => { const x = draft<ComposeDraft>(dk); return x && (edit || !name0 || x.name === name0) ? x : undefined; });
  /** What it is now: as it was made last, like its row in the list. */
  const [start] = useState((): ComposeDraft => {
    const r = edit ? recipeOf(edit) : undefined;
    if (!r) return { name: name0, made: 1, ings: [], vars: {} };
    const e = recipeEntry(r);
    return { name: name0, made: e.made ?? r.srv ?? 1, ings: r.ings.map((i) => ({ k: i.k, label: i.label, raw: fmtQ(e.amounts?.[i.k] ?? i.q ?? 0) })), vars: e.variants };
  });
  const [note, setNote] = useState(!!saved);
  const [name, setName] = useState(saved?.name ?? start.name);
  const [made, setMade] = useState(saved?.made ?? start.made);
  const [ings, setIngs] = useState<ComposeDraft['ings']>(saved?.ings ?? start.ings);
  const [vars, setVars] = useState<Record<string, string>>(saved?.vars ?? start.vars);
  const changed = JSON.stringify([name, made, ings, vars]) !== JSON.stringify([start.name, start.made, start.ings, start.vars]);
  // Back to how it started, by hand or by undo, is no unfinished input any more.
  const kept = useRef(!!saved);
  useEffect(() => {
    if (changed) keepDraft(dk, { name, made, ings, vars } satisfies ComposeDraft);
    else if (kept.current) keepDraft(dk, undefined);
    kept.current ||= changed;
  }, [name, made, ings, vars]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => openDraft<ComposeDraft>(dk, (fn) => setIngs((x) => fn({ ...start, ings: x }).ings)), [dk, start]);
  const leftOut = useRef<object | null>(null);
  useEffect(() => void ensureInfo((saved ?? start).ings), [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const [touched, setTouched] = useState(false);
  const [openK, setOpenK] = useState<string | null>(null);
  const [badPor, setBadPor] = useState(false);
  const [tried, setTried] = useState(false);
  const showName = tried || touched;
  const [taken, setTaken] = useState('');
  const [busy, setBusy] = useState(false);
  const qn = (raw: string) => { const n = Number(raw.replace(',', '.')); return raw.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= MAX_G ? n : null; };
  const add = (k: string, label: string, key: string | null) => {
    if (!ings.some((i) => i.k === k)) setIngs((x) => [...x, { k, label, raw: fmtQ(foodEntry(k, label, key).grams!) }]);
    setVars((v) => ({ ...v, [k]: key ?? v[k] ?? pickVariant(k).key }));
  };
  const m = useMemo(() => ings.reduce((acc, i) => {
    const v = pickVariant(i.k, vars[i.k]);
    const g = (qn(i.raw) ?? 0) / 100;
    return { kcal: acc.kcal + v.kcal * g, c: acc.c + v.c * g, p: acc.p + v.p * g, f: acc.f + v.f * g };
  }, { kcal: 0, c: 0, p: 0, f: 0 }), [ings, vars, c]); // eslint-disable-line react-hooks/exhaustive-deps
  const lower = name.trim().toLowerCase();
  const nameErr = !name.trim() ? 'Geef het recept een naam'
    : taken === lower || counterRecipes(s.recipes).some((r) => r.id !== edit && r.t.toLowerCase() === lower) ? 'Er is al een recept met deze naam' : '';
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
  const remove = (it: (typeof ings)[number], at: number) => {
    setIngs((x) => x.filter((y) => y.k !== it.k));
    const undo = { run: () => changeDraft<ComposeDraft>(dk, (x) => (x.ings.some((y) => y.k === it.k) ? x : { ...x, ings: [...x.ings.slice(0, at), it, ...x.ings.slice(at)] }), start) };
    leftOut.current = undo;
    say(`${it.label} is uit het recept`, undo);
  };
  const save = async () => {
    setTried(true);
    if (problem) return goTo(nameErr ? 'cp-name' : ingErr ? 'cp-add' : badAmt ? `cp-${ings.find((i) => qn(i.raw) == null)!.k}` : 'por-b');
    if (busy) return;
    setBusy(true);
    const own = { id: newOwnId(), name: name.trim(), made, meal, ings: ings.map((i) => ({ k: i.k, label: i.label, q: qn(i.raw)! })) };
    const variants = Object.fromEntries(ings.map((i) => [i.k, vars[i.k] ?? pickVariant(i.k).key]).filter(([, v]) => v));
    try {
      if (edit) await changeOwnRecipe(edit, { ...own, meal: c.own.find((x) => x.id === edit)?.meal ?? null }, variants);
      else await saveOwnRecipe(own);
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 409) return setTaken(lower), goTo('cp-name');
      return say('Het recept kon niet worden bewaard');
    }
    if (edit) {
      keepDraft(dk, undefined);
      say(`${own.name} is aangepast`);
      return onDone(own.id);
    }
    const e: Entry = { id: newId(), rid: own.id, made, eaten: 1, amounts: Object.fromEntries(own.ings.map((i) => [i.k, i.q])), variants };
    keepDraft(dk, undefined);
    // Back to adding, where it is picked with the rest.
    const b = draft<Basket>(`add-${day}-${meal}`) ?? { list: [], keep: false, name: '' };
    keepDraft(`add-${day}-${meal}`, { ...b, list: [e, ...b.list] } satisfies Basket);
    say(`${own.name} is bewaard als recept`);
    onDone();
  };
  return (
    <NestPage back={back} onBack={onBack} title={name.trim() || 'Nieuw recept'} sub={edit ? `${inMeal ? 'Andere maaltijden' : 'Maaltijden'} waar het al in staat veranderen niet` : `${OWN_TAG} · komt bij ${ml.label.toLowerCase()}`} className="entry-page compose-page"
      foot={<><Foot problem={tried ? problem : ''} /><BarActions
        second={<Btn variant="ghost" onClick={() => (keepDraft(dk, undefined), s.undo && s.undo === leftOut.current && say(''), onBack())}>Annuleren</Btn>}
        main={<Btn variant="primary" icon="check" full disabled={busy || (!!edit && !changed)} onClick={() => void save()}>{edit ? 'Bewaren' : 'Recept bewaren'}</Btn>}
        more={edit ? [{ label: 'Quick add-recept verwijderen', icon: 'trash', hold: true, onSelect: () => (keepDraft(dk, undefined), say(`${name0} is verwijderd uit je recepten`, { run: dropRecipe(edit) }), onDone()) }] : []} /></>}>
      <div className="cp-main">
        {note && <DraftNote onReset={() => { keepDraft(dk, undefined); setNote(false); setName(start.name); setIngs(start.ings); setVars(start.vars); setMade(start.made); }} />}
        <div className={`field cp-name ${showName && nameErr ? 'bad' : ''}`}>
          <label htmlFor="cp-name">Naam</label>
          <input id="cp-name" value={name} placeholder="Bijvoorbeeld Kwark met banaan" aria-invalid={showName && !!nameErr} onBlur={() => setTouched(true)} onChange={(ev) => setName(ev.target.value)} autoFocus={!name0} />
          <span className="field-msg err">{showName ? nameErr : ''}</span>
        </div>
        <section>
          <h3 className="as-h">Porties</h3>
          <Portions key={String(note)} made={made} onMade={setMade} onBad={setBadPor} />
        </section>
        <Sum m={m} title="Hele recept" label={portions(made)} />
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
                  <SwipeRow desktop={desktop} label={it.label} onRemove={() => remove(it, idx)}>{(del: ReactNode) => <>
                  <div className="es-row">
                    <span className="es-lw">
                      <label htmlFor={`cp-${k}`} className="es-l"><span className="es-n" aria-hidden="true">{idx + 1}</span>{it.label}</label>
                      <PieceHint k={k} label={it.label} v={vars[k]} />
                    </span>
                    <div className="es-amt">
                      <input id={`cp-${k}`} inputMode="decimal" value={it.raw} aria-invalid={!!err} onChange={(ev) => setIngs((x) => x.map((y) => (y.k === k ? { ...y, raw: ev.target.value } : y)))} />
                      <span>g</span>
                    </div>
                    {del}
                  </div>
                  <VariantPick k={k} label={it.label} entryId="" value={vars[k]} grams={n || 0} open={openK === k} onOpen={(o) => setOpenK(o ? k : null)}
                    onPick={(key) => (setVars((v) => ({ ...v, [k]: key })), freshServing(key) && setIngs((x) => x.map((y) => (y.k === k ? { ...y, raw: fmtQ(freshServing(key)!) } : y))))} />
                  <span className="field-msg err">{err}</span>
                  </>}</SwipeRow>
                </li>
              );
            })}
          </ul>
          <div className="cp-add" ref={addRef}>
            <ProductPicker id="cp-add" label={ings.length ? 'Nog een ingrediënt' : 'Eerste ingrediënt'} onPick={add} exclude={ings.map((i) => i.k)} suggest={false} />
          </div>
        </section>
        {ings.length > 0 && <Sum small m={{ kcal: m.kcal / made, c: m.c / made, p: m.p / made, f: m.f / made }} title="In 1 portie" />}
      </div>
    </NestPage>
  );
}

/** A row that can be taken out, or, for the last one, a plain row. */
const Removable = ({ on, desktop, label, onRemove, children }: { on: boolean; desktop: boolean; label: string; onRemove: () => void; children: (del: ReactNode) => ReactNode }) =>
  on ? <SwipeRow desktop={desktop} label={label} onRemove={onRemove}>{children}</SwipeRow> : <div className="swipe"><div className="swipe-fg">{children(null)}</div></div>;

function EntryPage({ day, meal, entry, back, onBack, onDone }: { day: string; meal: MealKey; entry: Entry; back: string; onBack: () => void; onDone: () => void }) {
  const { s, say, recipeUrl } = useApp();
  const { desktop, setPg } = useUi();
  const c = useCounter();
  const isNew = !(c.days[day]?.[meal] ?? []).some((x) => x.id === entry.id);
  const dk = isNew ? `new-${day}-${meal}-${entry.k ?? entry.rid}` : `edit-${entry.id}`;
  const [saved] = useState(() => draft<Entry>(dk));
  const [note, setNote] = useState(!!saved);
  const [e, setE] = useState<Entry>(() => (saved ? { ...saved, id: entry.id } : JSON.parse(JSON.stringify(entry))));
  // What this page starts with; only what you change yourself is worth remembering.
  const start = useRef(entry);
  useEffect(() => keepDraft(dk, JSON.stringify(e) === JSON.stringify(start.current) ? undefined : e), [e]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => openDraft<Entry>(dk, setE), [dk]);
  const leftOut = useRef<object | null>(null);
  const m = useMemo(() => entryMacros(e), [e, c]);
  const r = e.rid ? recipeOf(e.rid) ?? null : null;
  const [raw, setRaw] = useState<Record<string, string>>({});
  const [openK, setOpenK] = useState<string | null>(null);
  useEffect(() => {
    if (r) void ensureRecipe(r);
  }, [r]);
  const setAmt = (k: string, v: string) => {
    setRaw((x) => ({ ...x, [k]: v }));
    const n = Number(v.replace(',', '.'));
    if (v.trim() !== '' && n >= 0 && n <= MAX_Q) setE((x) => ({ ...x, amounts: { ...x.amounts, [k]: n } }));
  };
  const bad = Object.values(raw).some((v) => {
    const n = Number(v.replace(',', '.'));
    return v.trim() === '' || !(n >= 0 && n <= MAX_Q);
  });
  const name = nameOf(e);
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  const save = () => {
    // The product shown is the one that counts, also where nothing was picked by hand.
    const keys = ingsOf(e).map((i) => i.k);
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
  /** Takes an ingredient out of the recipe for this meal; the recipe itself and next time stay whole. */
  const leaveOut = (k: string, label: string) => {
    if (openK === k) setOpenK(null);
    setRaw(({ [k]: _, ...x }) => x);
    setE((x) => ({ ...x, out: [...(x.out ?? []), k] }));
    const undo = { run: () => changeDraft<Entry>(dk, ({ out, ...x }) => {
      const rest = out?.filter((y) => y !== k);
      return rest?.length ? { ...x, out: rest } : x;
    }, start.current) };
    leftOut.current = undo;
    say(`${label} is weg uit deze maaltijd`, undo);
  };
  const left = r ? r.ings.filter((i) => e.out?.includes(i.k)) : [];
  const rows = ingsOf(e).map((i) => ({ k: i.k, label: i.label, ri: i }));
  // What you need for the amounts filled in here; optional ingredients are not missed.
  const stock = rows.filter((x) => !x.ri.opt).map(({ k, label, ri }) => {
    const v = pickVariant(k, e.variants[k]);
    const g = gramsOf(k, ri.unit, e.amounts?.[k] ?? 0, e.variants[k]) / 100;
    return { k, label, ah: ahIdOf(v.key), m: v.source === 'none' ? null : { kcal: v.kcal * g, c: v.c * g, p: v.p * g, f: v.f * g } };
  });
  return (
    <NestPage back={back} onBack={onBack} title={name} sub={`Recept · ${ml.label.toLowerCase()} van ${dayName(day, false)}${isNew ? ' · nieuw' : ''}`} className="entry-page"
      top={<Sum m={m} label={unvalued(e).length ? <span className="st-miss">{MISSING}</span> : portion(e)} />}
      foot={<BarActions
        second={<Btn variant="ghost" onClick={() => (keepDraft(dk, undefined), s.undo && s.undo === leftOut.current && say(''), onBack())}>Annuleren</Btn>}
        main={<Btn variant="primary" icon="check" full disabled={bad || badPor} onClick={save}>{isNew ? `Bij ${ml.label.toLowerCase()} zetten` : 'Bewaren'}</Btn>}
        more={!r ? [] : !isOwn(r) ? [{ label: 'Openen in Mealie', icon: 'external', onSelect: () => void window.open(recipeUrl(r), '_blank', 'noopener') }]
          : !c.own.some((x) => x.id === r.id && !x.gone) ? [] : [
            { label: 'Recept aanpassen', icon: 'pencil', onSelect: () => setPg({ composing: r.t, recipe: r.id }) },
            { label: 'Quick add-recept verwijderen', icon: 'trash', hold: true, onSelect: () => say(`${r.t} is verwijderd uit je recepten`, { run: dropRecipe(r.id) }) },
          ]} />}>
      <div className="ep-cols">
        {note && <DraftNote onReset={() => { setNote(false); setRaw({}); setE(JSON.parse(JSON.stringify(entry))); }} />}
        {r && (
          <Portions key={String(note)} eaten={e.eaten ?? 1} made={e.made ?? 1} onEaten={(n) => setE((x) => ({ ...x, eaten: n }))} onMade={(n) => setE((x) => ({ ...x, made: n }))} onBad={setBadPor} />
        )}
        {stock.length > 0 && <Stock items={stock} />}
        <section className="ep-main">
          <h3 className="as-h">Zoals je het maakte <span className="as-n">{rows.length} ingrediënten</span></h3>
          {e.rid && !r && <p className="banner warn">Dit recept staat niet meer in Mealie. Weghalen doe je in de maaltijd zelf.</p>}
          <ul className="es-ings">
            {rows.map(({ k, label, ri }, idx) => {
              const val = raw[k] ?? fmtQ(e.amounts?.[k] ?? 0);
              const n = Number(val.replace(',', '.'));
              const err = val.trim() === '' ? 'Vul een hoeveelheid in, 0 mag' : !(n >= 0 && n <= MAX_Q) ? 'Gebruik een getal, zoals 1,5' : '';
              const u = unitText(ri.unit, n, ri.unitPlural);
              const changed = ri.q != null && ri.q !== (e.amounts?.[k] ?? ri.q);
              const grams = gramsOf(k, ri.unit, n || 0, e.variants[k]);
              const hint = changed ? `recept: ${fmtQty(ri.q)}${ri.unit ? ' ' + ri.unit : ''}` : !isWeightUnit(ri.unit) && n ? `≈ ${kc(grams)} g` : '';
              return (
                <li key={k} className={err ? 'bad' : ''}>
                  <Removable on={rows.length > 1} desktop={desktop} label={label} onRemove={() => leaveOut(k, label)}>{(del) => <>
                  <div className="es-row">
                    <span className="es-lw">
                      <label htmlFor={`am-${k}`} className="es-l"><span className="es-n" aria-hidden="true">{idx + 1}</span>{label}{ri.opt && <em> · optioneel</em>}</label>
                      {hint ? <span className="meta">{hint}</span> : <PieceHint k={k} label={label} v={e.variants[k]} />}
                    </span>
                    <div className="es-amt">
                      <input id={`am-${k}`} inputMode="decimal" value={val} aria-invalid={!!err} aria-describedby={`ae-${k}`} onChange={(ev) => setAmt(k, ev.target.value)} />
                      <span>{u}</span>
                    </div>
                    {del}
                  </div>
                  <VariantPick k={k} label={label} entryId={e.id} value={e.variants[k]} grams={grams} open={openK === k} onOpen={(o) => setOpenK(o ? k : null)}
                    onPick={(key) => setE((x) => ({ ...x, variants: { ...x.variants, [k]: key } }))} />
                  <span id={`ae-${k}`} className="field-msg err">{err}</span>
                  </>}</Removable>
                </li>
              );
            })}
          </ul>
          {left.length > 0 && (
            <p className="es-out"><span>Weggehaald, alleen in deze maaltijd: {left.map((i) => i.label.toLowerCase()).join(', ')}</span><button type="button" className="link" onClick={() => setE(({ out: _, ...x }) => x)}>Terugzetten</button></p>
          )}
          <p className="meta es-foot">Wat je kiest, wordt de standaard voor deze ingrediënten in al je recepten.</p>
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
export function DayTarget() {
  const { s } = useApp();
  const { loaded } = useCounter();
  // Instellingen opens from every screen, so the counter may not have been loaded yet.
  useEffect(() => { if (!loaded) void loadCounter(...counterRange()); }, [s.token]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Targets key={loaded ? 'l' : 'd'} />;
}
function Targets() {
  const tg = useCounter().targets;
  const [kcal, setKcal] = useState(String(tg.kcal));
  const [pct, setPct] = useState<Record<MK, number>>(() => {
    const raw = MAC.map((m) => (tg[m.k] * m.per * 100) / (tg.kcal || 1));
    const tot = raw.reduce((a, b) => a + b, 0) || 1;
    // Rounded grams rarely make exactly 100. Left at 90% on purpose it stays 90%: opening this page changes nothing.
    if (Math.abs(tot - 100) > 1.5) return { c: Math.round(raw[0]), p: Math.round(raw[1]), f: Math.round(raw[2]) };
    const o = { c: Math.round((raw[0] / tot) * 100), p: Math.round((raw[1] / tot) * 100), f: 0 } as Record<MK, number>;
    o.f = 100 - o.c - o.p;
    return o;
  });
  const [typing, setTyping] = useState<{ k: MK; v: string } | null>(null);
  const K = num(kcal);
  const kOk = K >= 1 && K <= 20000;
  const sumP = pct.c + pct.p + pct.f;
  /** Dragging goes in steps of 5%, or to exactly what is left of the 100% when that is next to it; arrow keys go per 1%. */
  const drag = useRef(false);
  const snap = (k: MK, v: number) => {
    const left = 100 - (sumP - pct[k]);
    return !drag.current ? v : left >= 0 && Math.abs(v - left) <= 1 ? left : Math.round(v / 5) * 5;
  };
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
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    if (!kOk) return;
    const next = { kcal: K, c: grams('c'), p: grams('p'), f: grams('f') };
    if (next.kcal !== tg.kcal || next.c !== tg.c || next.p !== tg.p || next.f !== tg.f) setTargets(next);
  }, [kcal, pct]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="targets">
      <div className={`tg-step field ${kOk ? '' : 'bad'}`}>
        <label htmlFor="tg-kcal"><span className="tg-n">1</span>Hoeveel kcal per dag?</label>
        <div className="es-amt tg-kcal"><input id="tg-kcal" inputMode="decimal" value={kcal} aria-invalid={!kOk} onChange={(ev) => setKcal(ev.target.value)} /><span>kcal</span></div>
        <span className="field-msg err">{kOk ? '' : K > 20000 ? 'Dat is te veel, vul hooguit 20000 in' : 'Vul je dagdoel in, bijvoorbeeld 2200'}</span>
      </div>
      <div className="tg-step">
        <p className="tg-h"><span className="tg-n">2</span>Hoe verdeel je dat?</p>
        <div className="tg-row">
          {MAC.map((m) => (
            <div key={m.k} className="tg-sl" style={{ ['--col' as string]: m.col, ['--v' as string]: `${pct[m.k]}%` }}>
              <label htmlFor={`tg-p-${m.k}`}><span><i />{m.label}</span><b>{pct[m.k]}%</b></label>
              <input id={`tg-p-${m.k}`} type="range" min={0} max={100} step={1} value={pct[m.k]} aria-valuetext={`${pct[m.k]} procent`}
                onPointerDown={() => (drag.current = true)} onKeyDown={() => (drag.current = false)}
                onChange={(ev) => { const v = snap(m.k, +ev.target.value); setTyping(null); setPct((p) => ({ ...p, [m.k]: v })); }} />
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
