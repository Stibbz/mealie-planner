import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { dnum } from './Products';
import { dayFit, DAY_FILLED, type Fit } from '../lib/suggest';
import { counterRange, ensureInfo, ensureRecipe, itemsOf, loadCounter, MEAL_LIST, mealMacros, syncWeek, unvalued, ZERO, macrosLoading, macrosPartial, pickVariant, recipeMacros, todayIso, useCounter, type M } from '../lib/counter';
import { amountOf, dayIn, DAYS, daysLeftN, fmtQty, inHuis, PROT, status, toggleIng, type Recipe } from '../lib/model';
import { recents, sawRecipe, useKeep } from '../lib/keep';
import { TAB_LABEL } from '../lib/route';
import { fuzzy, meant } from '../lib/search';
import { useApp, type PastPlan, type Plan } from '../state';
import { useReady, useUi } from '../ui/ctx';
import { BarActions, Btn, Heart, PillTabs, Reveal, Sheet, SplitView, usePick } from '../ui/fx';
import { I, type IconName } from '../ui/icons';
import { fly, Unfold, useGlide } from '../ui/motion';
import { Dot, Empty, Header, MacroBar, NestPage, Photo } from '../ui/parts';
import { MacroLine } from '../ui/wheel';

/** The days still to come that a recipe is planned on. `from`: today. */
export const plannedDays = (plan: Plan, id: string, from: number) => Object.keys(plan).map(Number).filter((d) => d >= from && plan[d].recipeId === id).sort((a, b) => a - b);
/** Today's number in the planner's days: 0 is Monday. */
export function useToday() {
  const { week } = useApp();
  return Math.max(0, week.findIndex((w) => w.iso === todayIso()));
}
export const pctOf = (e: { haveN: number; req: unknown[] }) => (e.req.length ? e.haveN / e.req.length : 1);

const listNames = (ns: string[]) => {
  const n = ns.map((x) => x.toLowerCase());
  return n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} en ${n[n.length - 1]}`;
};

const MNAME: Record<keyof M, [string, string]> = { kcal: ['kcal', 'calorieën'], c: ['g koolhydraten', 'koolhydraten'], p: ['g eiwitten', 'eiwitten'], f: ['g vetten', 'vetten'] };
/**
 * What is left of today, and whether a recipe still fits in it. `ready`: at least half of
 * the day's calories are filled in, else what is left says little. `on`: loads the day. A recipe that is in today already counts as not eaten yet.
 */
function useDayLeft(on: boolean) {
  const { s } = useApp();
  const c = useCounter();
  const iso = todayIso();
  const d = c.days[iso];
  const usable = c.available && c.products;
  useEffect(() => { if (on && usable) void loadCounter(...counterRange()); }, [on, usable]);
  useEffect(() => { if (on && s.dinner) syncWeek(iso, s.dinner[iso]); }, [on, s.dinner, c.loaded, s.recipes]); // eslint-disable-line react-hooks/exhaustive-deps
  const es = d ? MEAL_LIST.flatMap((x) => d[x.k]) : [];
  const items = itemsOf(es);
  useEffect(() => { if (on) void ensureInfo(items); }, [on, d, s.recipes, c.own, !Object.keys(c.info).length]); // eslint-disable-line react-hooks/exhaustive-deps
  const known = c.loaded && !c.error && items.every((i) => c.info[i.k]);
  const eaten = mealMacros(es);
  const share = eaten.kcal / Math.max(1, c.targets.kcal);
  const minus = (a: M, b: M): M => ({ kcal: a.kcal - b.kcal, c: a.c - b.c, p: a.p - b.p, f: a.f - b.f });
  const left = minus(c.targets, eaten);
  return {
    usable, known, error: c.error, share, ready: known && share >= DAY_FILLED, left,
    partial: es.some((e) => unvalued(e).length > 0),
    fit: (r: Recipe, m: M) => dayFit(m, minus(left, minus(ZERO, mealMacros(es.filter((e) => e.rid === r.id))))),
  };
}
const overText = (f: Fit) => f.over.slice(0, 2).map((o) => `${o.n.toLocaleString('nl-NL')} ${MNAME[o.k][0]}`).join(' en ');

/** A recipe's macros per portion: still loading, too low because values are missing, or right. */
const scaled = (m: M, x: number): M => ({ kcal: m.kcal * x, c: m.c * x, p: m.p * x, f: m.f * x });
type Vals = { m: M; st: 'wait' | 'part' | 'ok' };

function Card({ r, pick, sel, withK, vals, fit }: { fit?: Fit | null; vals?: Vals; r: Recipe; pick: { onClick: (e: { detail: number }) => void; onDoubleClick: () => void }; sel: boolean; withK?: string[] }) {
  const { s, evalR, lab, week } = useApp();
  const t = useToday();
  const e = evalR(r);
  const [day] = plannedDays(s.plan, r.id, t) as (number | undefined)[];
  return (
    <article data-g={r.id} className={`rcard ${sel ? 'sel' : ''}`}>
      <button type="button" className="rcard-b" {...pick} aria-current={sel || undefined}>
        <Photo r={r} h={118} />
        <span className="rcard-tags">
          {day != null && <span className="tag tag-plan">{day === t ? 'Vanavond' : `Gepland ${DAYS[day % 7].toLowerCase()}${day > 6 ? ` ${week[day].date}` : ''}`}</span>}
          {s.favs.includes(r.id) && <span className="tag tag-fav"><I n="heart" s={12} />Favoriet</span>}
        </span>
        <span className="rcard-body">
          <span className="rcard-t">{r.t}</span>
          {withK && withK.length > 0 && <span className="rcard-w"><I n="check" s={12} w={3} />Met {withK.map((k) => lab(k).toLowerCase()).join(', ')}</span>}
          <span className="rcard-m">
            {r.min != null && <span><I n="clock" s={13} />{r.min} min</span>}
            {e.missing.length === 0 ? <span className="ok"><I n="check" s={13} w={3} />Alles in huis</span> : <span className="miss"><I n="plus" s={13} w={3} />Mist {e.missing.length}</span>}
          </span>
          <span className="meter" aria-label={`${e.haveN} van ${e.req.length} in huis`}><span style={{ width: `${pctOf(e) * 100}%` }} /></span>
          {vals && <span className="rcard-v">{vals.st === 'wait' ? <span className="meta">Waarden laden…</span> : <><MacroLine m={fit?.portion === 0.75 ? scaled(vals.m, 0.75) : vals.m} suffix={fit?.portion === 0.75 ? 'voor 0,75 portie' : undefined} />{fit?.portion === 0.75 && <span className="rcard-f"><b>Eet 0,75 portie</b> Een hele is {overText(fit)} te veel</span>}{vals.st === 'part' && <span className="rcard-p">Waarden onvolledig</span>}</>}</span>}
          {e.missing.length > 0 && <span className="rcard-x">Mist {e.missing.map((i) => i.label.toLowerCase()).join(', ')}</span>}
        </span>
      </button>
    </article>
  );
}

const SkelCards = () => (
  <div className="rgrid">
    {Array.from({ length: 6 }, (_, i) => (
      <div key={i} className="skel-card"><span className="sk" style={{ height: 118, borderRadius: 14 }} /><span className="sk" style={{ width: '80%' }} /><span className="sk sk-s" style={{ width: '50%' }} /></div>
    ))}
  </div>
);

type MK = keyof M;
const MACROS: { k: MK; l: string; u: string }[] = [{ k: 'kcal', l: 'Calorieën', u: 'kcal' }, { k: 'c', l: 'Koolhydraten', u: 'g' }, { k: 'p', l: 'Eiwitten', u: 'g' }, { k: 'f', l: 'Vetten', u: 'g' }];
const SORTS: [string, string][] = [['match', 'Beste match'], ['tijd', 'Snelst klaar'], ['naam', 'Naam'], ...MACROS.map(({ k, l }): [string, string] => [k, l])];
const macroOf = (sort: string) => MACROS.find((x) => x.k === sort);
/** Protein starts with the most, the others with the least. */
const highFirst = (sort: string, rev: boolean) => (sort === 'p') !== rev;

/** What was typed as least and most, per macro. */
type Ranges = Partial<Record<MK, [string, string]>>;
const rangeOf = (v?: [string, string]) => {
  const n = (x = '') => { const y = dnum(x); return Number.isFinite(y) && y >= 0 ? y : null; };
  const lo = n(v?.[0]), hi = n(v?.[1]);
  const bad = lo != null && hi != null && lo > hi;
  return { lo, hi, bad, on: !bad && (lo != null || hi != null) };
};
const rangeText = (x: (typeof MACROS)[number], v?: [string, string]) => {
  const { lo, hi } = rangeOf(v);
  const n = (y: number) => y.toLocaleString('nl-NL');
  const unit = x.k === 'kcal' ? 'kcal' : `g ${x.l.toLowerCase()}`;
  return `${lo != null && hi != null ? `${n(lo)} tot ${n(hi)}` : lo != null ? `vanaf ${n(lo)}` : `tot ${n(hi ?? 0)}`} ${unit}`;
};

/** Least and most per portion, for kcal and each macro. It filters while you type. */
function MacroFilter({ value, onChange, span, onClose }: { value: Ranges; onChange: (v: Ranges) => void; span: Record<MK, [number, number]> | null; onClose: () => void }) {
  return (
    <div className="mf" role="group" aria-label="Filter op voedingswaarden per portie">
      <div className="mf-h"><b>Per portie</b><span>Minimaal</span><span>Maximaal</span></div>
      {MACROS.map((x) => {
        const v = value[x.k] ?? ['', ''];
        const { bad } = rangeOf(v);
        return (
          <div key={x.k} className="mf-r">
            <span className="mf-l">{x.l}</span>
            {([0, 1] as const).map((i) => (
              <label key={i} className={`mf-in ${bad ? 'bad' : ''}`}>
                <input inputMode="decimal" autoComplete="off" value={v[i]} placeholder={span ? String(i ? Math.ceil(span[x.k][1]) : Math.floor(span[x.k][0])) : ''} aria-label={`${x.l} ${i ? 'maximaal' : 'minimaal'}`} aria-invalid={bad}
                  onChange={(e) => { const t = e.target.value.replace(/[^\d.,]/g, ''); onChange({ ...value, [x.k]: i ? [v[0], t] : [t, v[1]] }); }}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
                <small>{x.u}</small>
              </label>
            ))}
            {bad && <span className="field-msg err" role="alert">Het minimum is hoger dan het maximum.</span>}
          </div>
        );
      })}
      <div className="mf-f">
        <button type="button" className="link" disabled={!MACROS.some((x) => value[x.k]?.some(Boolean))} onClick={() => onChange({})}>Wissen</button>
        <button type="button" className="link" onClick={onClose}>Klaar</button>
      </div>
    </div>
  );
}

type Tool = 'zoek' | 'met' | 'sort';

/**
 * Three equal buttons: search, cook with, sort. The one you tap takes the whole row; the arrow folds it
 * back and keeps what you filled in, which the button then shows. Ingredients you picked stay in a line
 * below, whatever is open, so a search always reads as a search within them.
 */
function Tools({ q, setQ, value, onChange, sort, setSort, rev, setRev, macros }: { rev: boolean; setRev: (v: boolean) => void; macros: boolean; q: string; setQ: (v: string) => void; value: string[]; onChange: (v: string[]) => void; sort: string; setSort: (v: string) => void }) {
  const { s, foods, lab, byId } = useApp();
  const { openRecipe } = useUi();
  const seen = recents().filter((id) => byId.has(id));
  const [open, setOpen] = useState<Tool | null>(null);
  const [w, setW] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const show = (t: Tool | null) => {
    // Drawn at once: a hidden field can't take focus, and iOS only brings up the keyboard straight from the tap.
    flushSync(() => (setOpen(t), setW('')));
    if (t && t !== 'sort') box.current?.querySelector<HTMLInputElement>(`#tl-${t}`)?.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur();
  };
  const add = (k: string) => {
    onChange([...value, k]);
    setW('');
    box.current?.querySelector<HTMLInputElement>('#tl-met')?.focus({ preventScroll: true });
  };
  // Nothing typed yet: what is in the house, first what runs out soonest.
  const sugg = (w.trim() ? foods.filter((f) => fuzzy(w, f.label, f.cat)) : foods.filter((f) => status(s, f.k) === 'have').sort((a, b) => daysLeftN(s, a.k) - daysLeftN(s, b.k))).filter((i) => !value.includes(i.k)).slice(0, 8);
  const within = value.length ? 'Zoek binnen deze recepten' : 'Zoek recept of ingrediënt';
  const tool = (t: Tool, icon: IconName, text: string, active: boolean, field: ReactNode) => (
    <div className={`tl ${open === t ? 'on' : ''}`}>
      <button type="button" className={`tl-b ${active ? 'act' : ''}`} aria-expanded={open === t} tabIndex={open ? -1 : 0} onClick={() => show(t)}>{t === 'met' && value.length ? <b className="tl-n">{value.length}</b> : <I n={icon} s={17} />}<span>{text}</span></button>
      <div className="tl-f">
        <button type="button" className="tl-back" aria-label="Terug naar de knoppen" tabIndex={open === t ? 0 : -1} onClick={() => show(null)}><I n="chevronLeft" s={18} w={2.4} /></button>
        {field}
      </div>
    </div>
  );
  return (
    <div className="tools" ref={box}>
      <div className={`tl-row ${open ? 'open' : ''}`}>
        {tool('zoek', 'search', q.trim() || 'Zoek', !!q.trim(), <>
          <input id="tl-zoek" value={q} tabIndex={open === 'zoek' ? 0 : -1} placeholder={within} aria-label={within} enterKeyHint="search" autoComplete="off" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => (e.key === 'Enter' ? e.currentTarget.blur() : e.key === 'Escape' && show(null))} />
          {q && <button type="button" className="tl-back" aria-label="Zoekveld leegmaken" onClick={() => (setQ(''), document.getElementById('tl-zoek')?.focus())}><I n="x" s={16} w={2.4} /></button>}
        </>)}
        {tool('met', 'koken', 'Koken met', value.length > 0, <input id="tl-met" value={w} tabIndex={open === 'met' ? 0 : -1} placeholder={value.length ? 'Nog een ingrediënt' : 'Koken met welk ingrediënt?'} aria-label="Ingrediënt toevoegen" enterKeyHint="done" autoComplete="off"
          onChange={(e) => setW(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (w.trim() && sugg[0]) add(sugg[0].k); else show(null); } else if (e.key === 'Backspace' && !w && value.length) onChange(value.slice(0, -1)); else if (e.key === 'Escape') show(null); }} />)}
        {tool('sort', 'sort', sort === 'match' ? 'Sorteer' : SORTS.find(([k]) => k === sort)![1], sort !== 'match', (
          <span className="tl-now">Sorteer op</span>
        ))}
      </div>
      {open === 'zoek' && !q.trim() && seen.length > 0 && (
        <div className="chips tl-rec" role="group" aria-label="Laatst bekeken">
          <span className="tl-lab">Laatst bekeken</span>
          {seen.map((id) => <button key={id} type="button" className="chip" onPointerDown={(e) => e.preventDefault()} onClick={() => (show(null), openRecipe(id))}><I n="clock" s={14} />{byId.get(id)!.t}</button>)}
        </div>
      )}
      {open === 'met' && (
        <div className="chips tl-sug" role="group" aria-label={w.trim() ? 'Gevonden ingrediënten' : 'In huis'}>
          {sugg.map((i) => <button key={i.k} type="button" className="chip" onPointerDown={(e) => e.preventDefault()} onClick={() => add(i.k)}><I n="plus" s={13} w={2.8} />{i.label}</button>)}
          {!sugg.length && <span className="field-msg warn">Geen ingrediënt gevonden voor “{w}”.</span>}
        </div>
      )}
      {open === 'sort' && (
        <div className="chips tl-sorts" role="group" aria-label="Sorteer op">
          {SORTS.filter(([k]) => macros || !macroOf(k)).map(([k, l]) => {
            const on = sort === k, m = !!macroOf(k);
            // A macro stays open, so a second tap can turn the order around.
            return (
              <button key={k} type="button" className="chip" aria-pressed={on} onClick={() => (on && m ? setRev(!rev) : (setSort(k), setRev(false)), !m && show(null))}>
                {l}{on && m && <span className="tl-dir"><I n="sort" s={13} w={2.4} />{highFirst(k, rev) ? 'hoogste eerst' : 'laagste eerst'}</span>}
              </button>
            );
          })}
        </div>
      )}
      {value.length > 0 && (
        <div className="tl-met">
          <span>Met</span>
          {value.map((k) => (
            <span key={k} className="cw-tok">{lab(k)}<button type="button" aria-label={`${lab(k)} weghalen`} onClick={() => onChange(value.filter((x) => x !== k))}><I n="x" s={13} w={2.6} /></button></span>
          ))}
          {open === 'met' ? <button type="button" className="link tl-in" onClick={() => show('zoek')}><I n="search" s={14} w={2.4} />Zoek hierin</button>
            : <button type="button" className="link tl-in" onClick={() => onChange([])}>Wissen</button>}
        </div>
      )}
    </div>
  );
}

export function passFilters(r: Recipe, meal: string, tags: string[], favs: string[]) {
  const has = (t: string) => r.tags.some((x) => x.toLowerCase() === t.toLowerCase());
  if (meal && !has(meal)) return false;
  for (const t of tags) {
    if (t === 'Favorieten') {
      if (!favs.includes(r.id)) return false;
    } else if (!has(t)) return false;
  }
  return true;
}

export function Suggesties() {
  const { s, set, evalR, byId, meals, filters, lab } = useApp();
  const { q, setQ, desktop, recipe, openRecipe, origin, go, setPg } = useUi();
  const ready = useReady(!s.loading);
  const [sort0, setSort] = useKeep('suggesties.sort', 'match');
  const [rev, setRev] = useKeep('suggesties.rev', false);
  const [ranges0, setRanges] = useKeep<Ranges>('suggesties.macros', {});
  const [mf, setMf] = useState(false);
  const { products, info, lastVariant } = useCounter();
  const [dayOn, setDayOn] = useKeep('suggesties.day', false);
  const today = useDayLeft(dayOn && products);
  // With little filled in it says so first; going on anyway holds until you turn the filter off.
  const [dayGo, setDayGo] = useKeep('suggesties.dayGo', false);
  const byDay = dayOn && today.known && (today.ready || dayGo);
  // Without the nutrition database there is nothing to sort or filter by.
  const sort = products || !macroOf(sort0) ? sort0 : 'match';
  const ranges = products ? MACROS.filter((x) => rangeOf(ranges0[x.k]).on) : [];
  const needVals = products && (mf || byDay || ranges.length > 0 || !!macroOf(sort));
  // Products changed in Voedingswaardes empties `info`: then it is read again.
  const none = !Object.keys(info).length;
  useEffect(() => { if (needVals) void ensureInfo(s.recipes.flatMap((r) => r.ings.map((i) => ({ k: i.k, label: i.label })))); }, [needVals, s.recipes, none]);
  const vals = useMemo(() => new Map<string, Vals>(needVals ? s.recipes.map((r) => [r.id, { m: recipeMacros(r).m, st: macrosLoading(r) ? 'wait' : !r.ings.length || macrosPartial(r) ? 'part' : 'ok' }]) : []), [needVals, s.recipes, info, lastVariant]);
  const okVals = [...vals.values()].filter((v) => v.st === 'ok');
  const span = okVals.length ? (Object.fromEntries(MACROS.map(({ k }) => [k, [Math.min(...okVals.map((v) => v.m[k])), Math.max(...okVals.map((v) => v.m[k]))]])) as Record<MK, [number, number]>) : null;
  const inRanges = (r: Recipe) => {
    const v = vals.get(r.id);
    return !ranges.length || !v || v.st === 'wait' || ranges.every(({ k }) => {
      const { lo, hi } = rangeOf(ranges0[k]);
      const n = Math.round(v.m[k]);
      return (lo == null || n >= lo) && (hi == null || n <= hi);
    });
  };
  const toggleTag = (t: string) =>
    set((st) => {
      const on = st.tags.includes(t);
      let tags = on ? st.tags.filter((x) => x !== t) : [...st.tags, t];
      if (!on && PROT.includes(t.toLowerCase())) tags = tags.filter((x) => x === t || !PROT.includes(x.toLowerCase()));
      return { tags };
    });
  const meal = meals.includes(s.meal) ? s.meal : '';
  const withOf = (r: Recipe) => s.cookWith.filter((k) => r.ings.some((i) => i.k === k));
  const cards = s.recipes
    .filter((r) => passFilters(r, meal, s.tags, s.favs))
    // With ingredients picked, a search stays within the recipes that use them.
    .filter((r) => !q.trim() || !s.cookWith.length || withOf(r).length > 0)
    .filter((r) => fuzzy(q, r.t, r.tags.join(' '), ...r.ings.map((i) => i.label)))
    .filter(inRanges)
    .map((r) => ({ r, e: evalR(r) }))
    .filter(({ e }) => !s.prefs.onlyFull || e.missing.length === 0);
  const byT = (a: { r: Recipe }, b: { r: Recipe }) => a.r.t.localeCompare(b.r.t, 'nl');
  cards.sort(
    sort === 'tijd'
      ? (a, b) => (a.r.min ?? 999) - (b.r.min ?? 999) || byT(a, b)
      : sort === 'naam'
        ? byT
        : (a, b) => a.e.missing.length - b.e.missing.length || pctOf(b.e) - pctOf(a.e) || byT(a, b),
  );
  const by = macroOf(sort);
  const fits = new Map<string, Fit | null>();
  if (byDay) {
    for (const { r } of cards) { const v = vals.get(r.id); if (v && v.st !== 'wait') fits.set(r.id, v.m.kcal > 0 ? today.fit(r, v.m) : null); }
    for (let i = cards.length - 1; i >= 0; i--) if (!fits.get(cards[i].r.id)) cards.splice(i, 1);
  }
  if (by) cards.sort((a, b) => (highFirst(sort, rev) ? -1 : 1) * ((vals.get(a.r.id)?.m[by.k] ?? 0) - (vals.get(b.r.id)?.m[by.k] ?? 0)) || byT(a, b));
  // A whole portion first, then what fits when you eat a little less.
  if (byDay) cards.sort((a, b) => fits.get(b.r.id)!.portion - fits.get(a.r.id)!.portion);
  // Too low because values are missing: such a recipe never stands before one that is right.
  if (needVals) cards.sort((a, b) => Number(vals.get(a.r.id)?.st === 'part') - Number(vals.get(b.r.id)?.st === 'part'));
  if (s.cookWith.length) cards.sort((a, b) => withOf(b.r).length - withOf(a.r).length);
  const haveN = Object.keys(s.have).length;
  const stN = Object.keys(s.staples).filter((k) => !s.out[k]).length;
  const sel = recipe ? byId.get(recipe) ?? null : null;

  const [full, setFull] = useState(false);
  const pick = usePick<string>(recipe, (id) => openRecipe(id), () => openRecipe(null), setFull);
  // Chosen filters come first, with a cross to take them off again.
  const chips = [...filters, 'Favorieten'].sort((a, b) => Number(s.tags.includes(b)) - Number(s.tags.includes(a)));
  const grd = useRef<HTMLDivElement>(null);
  useGlide(grd);
  const chipBox = useRef<HTMLDivElement>(null);
  useGlide(chipBox);
  const valsWait = [...vals.values()].some((v) => v.st === 'wait');
  const full0 = MACROS.filter(({ k }) => today.left[k] < 1).map(({ k }) => MNAME[k][1]);
  const active = s.tags.length + (q.trim() ? 1 : 0) + s.cookWith.length + ranges.length + (dayOn ? 1 : 0);
  const all = () => (set({ tags: [], meal: '', cookWith: [] }), setRanges({}), setDayOn(false));
  // Nothing found: the word you may have meant, or how many there are without the filters.
  const typo = q.trim() && !cards.length ? meant(q, s.recipes.flatMap((r) => [...r.t.split(/[\s-]+/), ...r.ings.map((i) => i.label)])) : null;
  const wide = q.trim() && !cards.length ? s.recipes.filter((r) => fuzzy(q, r.t, r.tags.join(' '), ...r.ings.map((i) => i.label)) && (!s.prefs.onlyFull || !evalR(r).missing.length)).length : 0;

  const grid = (
    <>
      <div className="sticky-sub sub-stack">
        {meals.length > 0 && (
          <PillTabs
            label="Maaltijd"
            role="radiogroup"
            value={meal}
            onChange={(v) => set({ meal: v })}
            items={[...meals.map((m) => ({ k: m, label: m })), { k: '', label: 'Alles' }]}
          />
        )}
        <Tools q={q} setQ={setQ} value={s.cookWith} onChange={(v) => set({ cookWith: v })} sort={sort} setSort={setSort} rev={rev} setRev={setRev} macros={products} />
        <div className="chips" role="group" aria-label="Filters" ref={chipBox}>
          {today.usable && <button type="button" className="chip" aria-pressed={dayOn} onClick={() => { setDayOn(!dayOn); setDayGo(false); if (!dayOn) document.querySelector('.content')?.scrollTo({ top: 0 }); }}><I n="voeding" s={16} w={2.2} />Past in je dag{dayOn && <I n="x" s={14} w={2.8} />}</button>}
          {products && <button type="button" className="chip" aria-expanded={mf} onClick={() => { setMf(!mf); if (!mf) document.querySelector('.content')?.scrollTo({ top: 0 }); }}><I n="sliders" s={16} w={2.2} />Macro’s</button>}
          {ranges.map((x) => (
            <button key={x.k} data-g={`mf-${x.k}`} type="button" className="chip" aria-pressed onClick={() => setRanges({ ...ranges0, [x.k]: undefined })}>{rangeText(x, ranges0[x.k])}<I n="x" s={14} w={2.8} /></button>
          ))}
          {chips.map((t) => (
            <button key={t} data-g={t} type="button" className="chip" aria-pressed={s.tags.includes(t)} onClick={() => { toggleTag(t); if (!s.tags.includes(t)) chipBox.current?.scrollTo({ left: 0, behavior: 'smooth' }); }}>
              {t.toLowerCase() === 'vegetarisch' ? 'Vega' : t}
              {s.tags.includes(t) && <I n="x" s={14} w={2.8} />}
            </button>
          ))}
        </div>
      </div>
      <Unfold open={mf && products}><MacroFilter value={ranges0} onChange={setRanges} span={span} onClose={() => setMf(false)} /></Unfold>
      <Unfold open={dayOn && today.usable}>
        <div className="dl" role="status">
          {!today.known ? <span>{today.error ? 'Je dag kon niet worden geladen. Probeer het later nog eens.' : 'Je dag wordt geladen…'}</span> : !byDay ? <>
            <b className="dl-w"><I n="info" s={17} w={2.4} />{today.share ? `Je dag is pas voor ${Math.round(today.share * 100)}% ingevuld` : 'Je dag is nog leeg'}</b>
            <p>Dit filter kijkt hoeveel calorieën, koolhydraten, eiwitten en vetten je vandaag nog kunt eten. Mis je nog maaltijden in de Caloriënteller, dan lijkt er te veel over en is dit geen goede suggestie. Heb je echt weinig gegeten, ga dan gerust door.</p>
            <div className="dl-b"><Btn variant="ghost" onClick={() => setDayGo(true)}>Toch doorgaan</Btn><Btn variant="primary" icon="plus" onClick={() => (go('teller'), setPg({ day: todayIso(), sug: true }))}>Dag aanvullen</Btn></div>
          </> : <>
            <b>Nog over vandaag</b>
            <span className="dl-n">{MACROS.map(({ k }) => <span key={k} className={today.left[k] < 0.5 ? 'st-miss' : ''}><b>{today.left[k] < -0.5 ? '−' : ''}{Math.abs(Math.round(today.left[k])).toLocaleString('nl-NL')}</b> {MNAME[k][0]}</span>)}</span>
            <p>Je ziet recepten die hier met 1 portie binnen blijven, en daarna wat met 0,75 portie past.</p>
            {!today.ready && <p className="st-miss">Je dag is pas voor {Math.round(today.share * 100)}% ingevuld, dus misschien is er minder over.</p>}
            {today.partial && <p className="st-miss">Van iets wat je vandaag at ontbreken de waarden, dus er is minder over dan hier staat.</p>}
          </>}
        </div>
      </Unfold>
      <Reveal ready={ready} label="Recepten laden uit Mealie" skeleton={<SkelCards />}>
        {cards.length === 0 ? (
          <Empty
            icon="koken"
            title={byDay && !valsWait ? 'Niets past nog in je dag' : byDay ? 'Waarden laden…' : s.recipes.length ? 'Geen recepten met deze filters' : 'Nog geen recepten'}
            text={byDay ? (valsWait ? 'Een ogenblik.' : full0.length ? `Je ${full0.join(' en ')} zijn op voor vandaag.` : 'Ook niet met 0,75 portie. Probeer het zonder dit filter of met andere filters.') : typo && !wide ? 'Misschien een tikfout?' : wide ? 'Wel buiten de maaltijd en filters die je nu hebt gekozen.' : q && s.cookWith.length ? `Niets met ${listNames(s.cookWith.map(lab))} past bij “${q}”.` : q ? `Niets past bij “${q}”. Zoek op recept of ingrediënt; tikfouten mogen.` : s.recipes.length ? 'Zet een filter uit of kies een andere maaltijd.' : 'Voeg recepten toe in Mealie; ze verschijnen hier vanzelf.'}
            action={!s.recipes.length ? undefined
              : byDay ? <Btn variant="ghost" onClick={() => setDayOn(false)}>Zonder dagfilter</Btn>
              : wide ? <Btn variant="ghost" onClick={all}>Toon {wide === 1 ? 'dat recept' : `die ${wide} recepten`}</Btn>
              : typo ? <Btn variant="ghost" icon="search" onClick={() => setQ(typo)}>Zoek op {typo}</Btn>
              : <Btn variant="ghost" onClick={() => (all(), setQ(''))}>Filters wissen</Btn>}
          />
        ) : (
          <>
          <p className="count" role="status"><b>{cards.length}</b> {cards.length === 1 ? 'recept' : 'recepten'}{active > 0 && <button type="button" className="link" onClick={() => (set({ tags: [], cookWith: [] }), setRanges({}), setDayOn(false), setQ(''))}>{active === 1 ? 'Filter wissen' : `${active} filters wissen`}</button>}</p>
          <div className="rgrid" ref={grd}>
            {cards.map(({ r }, i) => {
              const w = withOf(r);
              const prev = i ? withOf(cards[i - 1].r).length : -1;
              const n = s.cookWith.length;
              const names = listNames(s.cookWith.map(lab));
              return (
                <Fragment key={r.id}>
                  {n > 0 && w.length !== prev && (
                    <h3 className="rg-h">{w.length === n ? (n === 1 ? `Met ${names}` : `Met alle ${n}: ${names}`) : w.length === 0 ? `Zonder ${names}` : `Met ${w.length} van de ${n}`}</h3>
                  )}
                  <Card r={r} sel={desktop && recipe === r.id} pick={pick(r.id)} withK={n > 0 && w.length < n ? w : undefined} fit={fits.get(r.id)} vals={by || byDay || ranges.length ? vals.get(r.id) : undefined} />
                </Fragment>
              );
            })}
          </div>
          </>
        )}
      </Reveal>
    </>
  );

  return (
    <SplitView
      id={sel ? sel.id : null}
      full={full}
      setFull={setFull}
      onClose={() => openRecipe(null)}
      desktop={desktop}
      label="Recept"
      backLabel={TAB_LABEL[origin ?? 'suggesties']}
      pane={sel ? (desktop ? <Detail key={sel.id} r={sel} /> : <div className="screen push-page"><Detail key={sel.id} r={sel} /></div>) : null}
      list={
        <div className="screen">
          <Header title="Suggesties" sub={`Op basis van ${haveN} in huis + ${stN} meestal in huis${desktop ? ' · dubbelklik opent een recept op volledig scherm' : ''}`} />
          {grid}
        </div>
      }
    />
  );
}

export function Detail({ r }: { r: Recipe }) {
  const { s, set, say, evalR, setFavs, cooked, recipeUrl, week } = useApp();
  const { desktop, openRecipe, plan, go, origin } = useUi();
  useEffect(() => sawRecipe(r.id), [r.id]);
  useCounter();
  const t = useToday();
  const [serv, setServ] = useState(r.srv ?? 1);
  const [done, setDone] = useState<Record<number, true>>({});
  useEffect(() => void ensureRecipe(r), [r]);
  const e = evalR(r);
  const f = r.srv ? serv / r.srv : 1;
  const on = plannedDays(s.plan, r.id, t);
  const [day] = on as (number | undefined)[];
  const tonight = day === t;
  const fav = s.favs.includes(r.id);
  const nm = recipeMacros(r);
  const [dayOn] = useKeep('suggesties.day', false);
  const today = useDayLeft(dayOn);
  const [dayGo] = useKeep('suggesties.dayGo', false);
  const fit = dayOn && today.known && (today.ready || dayGo) && !macrosLoading(r) ? today.fit(r, nm.m) : undefined;
  const validated = r.ings.filter((i) => {
    const v = pickVariant(i.k);
    return v.source !== 'none' && v.approved;
  }).length;
  return (
    <div className="detail">
      <div className="detail-scroll">
        <div className="detail-top">
          {!desktop ? (
            <button type="button" className="icon-btn with-l back" onClick={() => openRecipe(null)}>
              <I n="chevronLeft" s={18} w={2.4} />
              <span className="ib-l">{TAB_LABEL[origin ?? 'suggesties']}</span>
            </button>
          ) : <span />}
          <div className="detail-tools">
            <Heart on={fav} onToggle={() => void setFavs(fav ? s.favs.filter((x) => x !== r.id) : [...s.favs, r.id])} />
          </div>
        </div>
        <Photo r={r} h={desktop ? 200 : 220} big />
        <p className="eyebrow">{on.length ? `${tonight ? 'Vanavond' : `Gepland op ${dayIn(week, on[0])}`}${on.slice(1).map((d, i) => `${i < on.length - 2 ? ',' : ' en'} ${dayIn(week, d)}`).join('')}` : 'Recept'}{r.tags.length ? ` · ${r.tags.join(' · ')}` : ''}</p>
        <h2 className="detail-t">{r.t}</h2>
        <div className="facts">
          <div><span>Tijd</span><b>{r.min != null ? `${r.min} min` : '–'}</b></div>
          <div>
            <span id={`pl-${r.id}`}>Porties</span>
            <span className="stepper" role="group" aria-labelledby={`pl-${r.id}`}>
              <button type="button" aria-label="Minder porties" onClick={() => setServ(Math.max(1, serv - 1))}><I n="minus" s={15} w={2.6} /></button>
              <b aria-live="polite">{serv}</b>
              <button type="button" aria-label="Meer porties" onClick={() => setServ(Math.min(24, serv + 1))}><I n="plus" s={15} w={2.6} /></button>
            </span>
          </div>
          <div><span>In huis</span><b>{e.haveN} / {e.req.length}</b></div>
        </div>
        {s.prefs.macros && nm.known > 0 && (
          <section className="dsec nutri">
            <div className="dsec-h">
              <h3>Per portie</h3>
              <span className="live" aria-live="polite">{serv} {serv === 1 ? 'portie' : 'porties'} · {Math.round(nm.m.kcal * serv).toLocaleString('nl-NL')} kcal samen</span>
            </div>
            <MacroBar p={nm.m.p} c={nm.m.c} f={nm.m.f} kcal={nm.m.kcal} />
            <button type="button" className="link" onClick={() => go('teller', '', true)}>
              {validated} van {r.ings.length} ingrediënten met gecheckt label · controleren in Voedingswaardes
              <I n="chevronRight" s={15} w={2.4} />
            </button>
          </section>
        )}
        {fit !== undefined && <p className={`banner ${fit?.portion === 1 ? 'ok' : 'warn'}`}><I n="voeding" s={17} />{!fit ? 'Past vandaag niet meer in je dag, ook niet met 0,75 portie.' : fit.portion === 1 ? 'Past in je dag met een hele portie.' : `Past in je dag als je 0,75 portie eet. Een hele is ${overText(fit)} te veel.`}</p>}
        {e.missing.length > 0 ? (
          <p className="banner warn"><I n="bag" s={17} />Mist {e.missing.length}: {e.missing.map((i) => i.label.toLowerCase()).join(', ')}. {day != null ? 'Staat op je lijst.' : 'Komt op je lijst als je het inplant.'}</p>
        ) : (
          <p className="banner ok"><I n="check" s={17} w={2.8} />Alles in huis</p>
        )}
        <div className={desktop ? 'dcols' : ''}>
          <section className="dsec">
            <h3>Ingrediënten</h3>
            <ul className="ilist">
              {r.ings.map((i) => {
                const st = status(s, i.k);
                const amt = i.q != null ? `${fmtQty(i.q, f)}${(i.q * f > 1 ? i.unitPlural : i.unit) ? ` ${i.q * f > 1 ? i.unitPlural : i.unit}` : ''}` : '';
                return (
                  <li key={i.k}>
                    <button type="button" className={`iline ${!inHuis(s, i.k) && !i.opt ? 'miss' : ''}`} aria-pressed={inHuis(s, i.k)} onClick={() => set((st2) => toggleIng(st2, i.k))}>
                      <Dot st={st} />
                      <span>
                        {amt && <b>{amt}</b>} {i.label.toLowerCase()}
                        {i.note && <em> · {i.note}</em>}
                        {i.opt && <em> · optioneel</em>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="dsec">
            <h3>Bereiding</h3>
            <ol className="steps">
              {r.steps.map((st, n) => (
                <li key={n}>
                  <button type="button" className={done[n] ? 'step done' : 'step'} aria-pressed={!!done[n]} onClick={() => setDone((d) => { const x = { ...d }; if (x[n]) delete x[n]; else x[n] = true; return x; })}>
                    <span className="step-n">{done[n] ? <I n="check" s={13} w={3} /> : n + 1}</span>
                    <span>
                      {st.title && <b>{st.title}. </b>}
                      {st.text.split(/\*\*(.+?)\*\*/g).map((p, j) => (j % 2 ? <b key={j}>{p}</b> : p))}
                    </span>
                  </button>
                </li>
              ))}
              {!r.steps.length && <li className="meta">Geen bereiding in Mealie.</li>}
            </ol>
          </section>
        </div>
      </div>
      <div className="action-bar rec-bar">
        <BarActions
          second={tonight ? <Btn variant="ghost" icon="swap" full onClick={() => plan(r.id, day)}>Andere dag</Btn>
            : <Btn variant="ghost" icon="check" full onClick={() => (cooked(r), openRecipe(null))}>Gekookt</Btn>}
          main={tonight ? <Btn variant="primary" icon="check" full onClick={() => (cooked(r), openRecipe(null))}>Gekookt</Btn>
            : <Btn variant="primary" icon="week" full onClick={() => plan(r.id, day)}>{day != null ? 'Andere dag' : 'Inplannen'}</Btn>}
          more={[
            ...(on.length ? [{ label: 'Nog een dag inplannen', icon: 'plus' as const, onSelect: () => plan(r.id) }] : []),
            { label: 'Openen in Mealie', icon: 'external', onSelect: () => void window.open(recipeUrl(r), '_blank', 'noopener') },
            { label: 'Ingrediënten kopiëren', icon: 'copy', onSelect: () => void copyText(r.ings.map((i) => `${amountOf(i, f)} ${i.label}`.trim()).join('\n')).then((ok) => say(ok ? 'Ingrediënten gekopieerd' : 'Kopiëren mag niet in deze browser')) },
          ]} />
      </div>
    </div>
  );
}

/** Without https a browser has no clipboard. */
const copyText = async (t: string) => {
  try {
    await navigator.clipboard.writeText(t);
    return true;
  } catch {
    return false;
  }
};

/** Pick a day for a recipe, in this week or the next. Starts on the first free day from today. */
export function PlanPage({ rid, src, move, back, onClose, sheet }: { rid: string; /** The day still to come it moves from. Without it (and `move`) the recipe is added, also when it is planned already. */ src?: number; /** The passed day it comes from. */ move?: PastPlan; back: string; onClose: () => void; sheet?: boolean }) {
  const { s, byId, evalR, week, applyPlan } = useApp();
  const r = byId.get(rid)!;
  const t = useToday();
  const cur = src != null && s.plan[src]?.recipeId === rid ? src : null;
  const free = (not: number | null) => week.findIndex((_, x) => x >= t && x !== not && !s.plan[x]);
  const [own, setD] = useState<number | null>(null);
  const first = free(null);
  const d = own ?? (first >= 0 ? first : cur ?? t);
  const same = s.plan[d]?.recipeId === rid;
  const other = same ? null : byId.get(s.plan[d]?.recipeId ?? '') ?? null;
  const spare = free(d);
  const moveTo = !other ? null : cur ?? (spare >= 0 ? spare : null);
  const at = (i: number) => dayIn(week, i);
  const e = evalR(r);
  const save = () => {
    if (same) return onClose();
    fly([...document.querySelectorAll('.action-bar .btn-primary')].pop(), '[data-k="week"]', rid);
    const next: Plan = { ...s.plan };
    if (cur != null) delete next[cur];
    if (other && moveTo != null) next[moveTo] = { recipeId: other.id };
    next[d] = { recipeId: rid };
    void applyPlan(next, `${r.t} staat op ${at(d)}${other ? (moveTo != null ? `, ${other.t} schuift naar ${at(moveTo)}` : `, ${other.t} is uit het plan`) : ''}`, move, !!move);
    onClose();
  };
  const moving = cur != null || !!move;
  const foot = <Btn variant="primary" full icon="week" onClick={save}>{same ? 'Laten staan' : `Op ${at(d)} zetten`}</Btn>;
  const days = (from: number, label: string) => (
    <>
      <p className="days-h">{label}</p>
      <div className="days" role="radiogroup" aria-label={label}>
        {week.slice(from, from + 7).map((w, n) => {
          const i = from + n;
          const pid = s.plan[i]?.recipeId;
          const pr = pid ? byId.get(pid) : null;
          return (
            <button key={i} type="button" role="radio" aria-checked={d === i} aria-label={`${dayIn(week, i)}, ${pr ? pr.t : 'vrij'}`} disabled={i < t} className={`day ${d === i ? 'on' : ''} ${pr ? 'filled' : ''}`} onClick={() => setD(i)}>
              <span className="day-n">{DAYS[n]}</span>
              <span className="day-d">{w.day}</span>
              <span className="day-x">{pr ? pr.t.split(' ')[0] : i === t ? 'vandaag' : 'vrij'}</span>
            </button>
          );
        })}
      </div>
    </>
  );
  const name = at(d);
  const body = (
    <div className="pp-body">
      {days(0, 'Deze week')}
      {days(7, 'Volgende week')}
      <p className="sheet-note" aria-live="polite">
        {other
          ? moveTo != null
            ? <>Op {name} staat <b>{other.t}</b>. Die schuift naar {at(moveTo)}.</>
            : <>Op {name} staat <b>{other.t}</b>. Die gaat uit het plan.</>
          : <>{name[0].toUpperCase() + name.slice(1)}{d < 7 ? ` ${week[d].date}` : ''} {same ? 'staat dit al op het menu.' : 'is vrij.'}</>}
        {cur != null && !same && <> Nu staat het op {at(cur)}.</>}
        {!same && e.missing.length > 0 && <> {e.missing.length} {e.missing.length === 1 ? 'ingrediënt komt' : 'ingrediënten komen'} op je lijst.</>}
      </p>
    </div>
  );
  if (sheet) return <Sheet label={`${r.t} ${moving ? 'verplaatsen' : 'inplannen'}`} onClose={onClose} foot={foot}>{body}</Sheet>;
  return <NestPage back={back} onBack={onClose} title={moving ? 'Andere dag' : 'Inplannen'} sub={r.t} className="plan-page" foot={foot}>{body}</NestPage>;
}
