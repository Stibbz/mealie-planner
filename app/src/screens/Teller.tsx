import { useEffect, useMemo, useState } from 'react';
import {
  dayMacros, dropEntry, emptyDay, ensureInfo, ensureRecipe, entryMacros, foodEntry, gramsOf, isoOf, isWeightUnit, loadCounter, MEAL_LIST,
  mealMacros, pickVariant, putEntry, recipeEntry, recipeOf, setTargets, syncWeek, thisWeek, todayIso, useCounter, vLabel, type Entry, type MealKey,
} from '../lib/counter';
import { DAYS, DAYS_LONG, fmtQty, type Recipe } from '../lib/model';
import { fuzzy } from '../lib/search';
import { useApp } from '../state';
import { useUi } from '../ui/ctx';
import { Btn, HoldButton, Nested, PillTabs, SearchExpand, SwipeRow } from '../ui/fx';
import { I } from '../ui/icons';
import { Empty, Header, NestPage } from '../ui/parts';
import { COL, HalfWheel, MacroBars, MealRing, NAME, type K } from '../ui/wheel';
import { VariantPick } from './Products';
import { Voeding } from './Voeding';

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
const unitText = (u: string, q: number, plural: string) => (q > 1 ? plural || u : u);

function nameOf(e: Entry) {
  return e.k ? e.label ?? e.k : recipeOf(e.rid)?.t ?? 'Recept niet meer in Mealie';
}

function entryText(e: Entry) {
  if (e.k) return `${fmtQ(e.grams ?? 0)} g · ${vLabel(pickVariant(e.k, e.variants[e.k]))}`;
  const r = recipeOf(e.rid);
  const por = `${fmtQ(e.eaten ?? 1)} ${e.eaten === 1 ? 'portie' : 'porties'}`;
  if (!r) return por;
  const diff = r.ings
    .filter((i) => (e.amounts?.[i.k] ?? i.q) !== i.q)
    .map((i) => {
      const a = e.amounts![i.k];
      const u = unitText(i.unit, a, i.unitPlural);
      return `${fmtQ(a)}${u ? ' ' + u : ''} ${i.label.toLowerCase()}`;
    });
  return diff.length ? `${por} · ${diff.join(', ')}` : `${por} · zoals in het recept`;
}

export function Teller() {
  const { s } = useApp();
  const c = useCounter();
  const { setQ, waardes, setWaardes, desktop } = useUi();
  const days = useMemo(() => thisWeek(), []);
  const isos = days.map(isoOf);
  const [day, setDay] = useState(todayIso());
  const [adding, setAdding] = useState<MealKey | null>(null);
  const [editing, setEditing] = useState<{ meal: MealKey; e: Entry } | null>(null);
  useEffect(() => void loadCounter(isos[0], isos[6]), [s.token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => syncWeek(day, s.dinner[day]), [day, s.dinner, c.loaded, s.recipes]);
  const d = c.days[day] ?? emptyDay();
  // Products of everything planned today, for the numbers.
  useEffect(() => {
    const items: { k: string; label: string }[] = [];
    for (const ml of MEAL_LIST)
      for (const e of d[ml.k]) {
        if (e.k) items.push({ k: e.k, label: e.label ?? e.k });
        else recipeOf(e.rid)?.ings.forEach((i) => items.push({ k: i.k, label: i.label }));
      }
    void ensureInfo(items);
  }, [d, s.recipes]);
  const tg = c.targets;
  const total = dayMacros(d);

  const back = () => (editing ? setEditing(null) : adding ? setAdding(null) : (setWaardes(false), setQ('')));
  const pageKey = waardes ? 'waardes' : editing ? `edit-${editing.e.id}` : adding ? `add-${adding}` : null;
  const page = waardes ? <Voeding onBack={back} />
    : editing ? <EntryPage day={day} meal={editing.meal} entry={editing.e} back={adding ? `${MEAL_LIST.find((x) => x.k === adding)!.label} toevoegen` : 'Caloriënteller'} onBack={back} onDone={() => (setEditing(null), setAdding(null))} />
    : adding ? <AddPage day={day} meal={adding} onBack={back} onEdit={(e) => setEditing({ meal: adding, e })} />
    : null;

  if (!c.available)
    return (
      <div className="screen teller">
        <Header title="Caloriënteller" />
        <Empty icon="voeding" title="De Caloriënteller is nog niet beschikbaar" text="De server van Keukenkast kan zijn database niet openen. Kijk in de logboeken van de container." />
      </div>
    );

  return (
    <Nested pageKey={pageKey} depth={editing && adding ? 2 : 1} page={page} onBack={back}>
      <div className="screen teller">
        <Header title="Caloriënteller" sub={`${dayName(day)} · ${fmtDate(dateOf(day))}`}>
          {c.products && (
            <button type="button" className="icon-btn with-l" onClick={() => (setQ(''), setWaardes(true))}>
              <I n="voeding" s={18} />
              <span className="ib-l">Voedingswaardes</span>
            </button>
          )}
        </Header>
        <div className="sticky-sub">
          <PillTabs label="Dag" role="radiogroup" className="pills-days" value={day} onChange={setDay}
            items={days.map((dt, i) => ({ k: isos[i], label: `${DAYS[i]} ${dt.getDate()}` }))} />
        </div>
        {c.error && <p className="banner warn"><I n="x" s={16} />De Caloriënteller is niet bereikbaar. Wat je nu ziet, is misschien niet bijgewerkt.</p>}
        {!c.products && <p className="banner warn"><I n="voeding" s={16} />Er is geen voedingsdatabase op de server, dus alles telt als 0 kcal.</p>}
        <section className="t-band" aria-label="Samenvatting van de dag">
          <HalfWheel key={day} m={total} t={tg} kcalTarget={tg.kcal} compact />
          <MacroBars m={total} t={tg} />
        </section>
        <div className="t-meals">
          {MEAL_LIST.map((ml) => {
            const list = d[ml.k];
            const mm = mealMacros(list);
            return (
              <section key={ml.k} className="meal">
                <div className="meal-h">
                  <MealRing key={`${day}${ml.k}`} m={mm} t={tg} />
                  <div className="meal-t">
                    <h2>{ml.label}</h2>
                    <span>{list.length ? `${kc(mm.kcal)} kcal · ${Math.round((mm.kcal / (tg.kcal || 1)) * 100)}% van je dag` : 'Nog niets gepland'}</span>
                  </div>
                  <Btn variant="ghost" icon="plus" onClick={() => setAdding(ml.k)}>Toevoegen</Btn>
                </div>
                {list.length > 0 && (
                  <ul className="mlist2">
                    {list.map((e) => (
                      <li key={e.id}>
                        <MealRow e={e} enabled={!desktop} onOpen={() => setEditing({ meal: ml.k, e })} onRemove={() => remove(day, ml.k, ml.label, e)} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
          <p className="help t-help">
            {desktop ? '' : 'Schuif een regel naar links om hem weg te halen. '}
            Een recept komt erin zoals je het de vorige keer maakte, met dezelfde hoeveelheden. Per ingrediënt kiezen we het product dat je er het laatst voor koos, ook in andere recepten.
          </p>
        </div>
      </div>
    </Nested>
  );
}

let removeUndo: ((e: Entry) => void) | null = null;
function remove(day: string, meal: MealKey, mealLabel: string, e: Entry) {
  dropEntry(day, meal, e.id);
  removeUndo?.({ ...e, ...{ __day: day, __meal: meal, __label: mealLabel } } as Entry);
}

function MealRow({ e, enabled, onOpen, onRemove }: { e: Entry; enabled: boolean; onOpen: () => void; onRemove: () => void }) {
  const { say } = useApp();
  removeUndo = (x) => {
    const { __day, __meal, __label, ...entry } = x as Entry & { __day: string; __meal: MealKey; __label: string };
    say(`${nameOf(entry)} is weg uit ${__label.toLowerCase()}`, { run: () => putEntry(__day, __meal, entry, false) });
  };
  const m = entryMacros(e);
  return (
    <SwipeRow enabled={enabled} onRemove={onRemove}>
      <button type="button" className="mrow" onClick={onOpen}>
        <span className="mrow-t">
          <span className="mrow-l">{nameOf(e)}{e.fromWeek && <span className="tag tag-week">uit Weekplanner</span>}</span>
          <span className="mrow-s">{entryText(e)}</span>
        </span>
        <span className="mrow-k"><b>{kc(m.kcal)}</b> kcal</span>
        <I n="chevronRight" s={16} w={2.4} />
      </button>
    </SwipeRow>
  );
}

function AddPage({ day, meal, onBack, onEdit }: { day: string; meal: MealKey; onBack: () => void; onEdit: (e: Entry) => void }) {
  const { s, say, foods } = useApp();
  const c = useCounter();
  const [q, setQ] = useState('');
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  const fits = (r: Recipe) => r.tags.some((t) => ml.tags.includes(t.toLowerCase()));
  const recipes = s.recipes
    .filter((r) => fuzzy(q, r.t, r.tags.join(' '), ...r.ings.map((i) => i.label)))
    .sort((a, b) => Number(fits(b)) - Number(fits(a)) || Number(!!c.lastUse[b.id]) - Number(!!c.lastUse[a.id]) || a.t.localeCompare(b.t, 'nl'))
    .slice(0, q ? 12 : 6);
  const recent = Object.keys(c.lastGrams);
  const pool = [...recent.filter((k) => !foods.some((f) => f.k === k)).map((k) => ({ k, label: k.charAt(0).toUpperCase() + k.slice(1) })), ...foods];
  const loose = (q ? pool.filter((i) => fuzzy(q, i.label)) : pool.filter((i) => recent.includes(i.k)).concat(pool.filter((i) => !recent.includes(i.k))).slice(0, 5)).slice(0, 8);
  const typed = q.trim();
  const exact = typed && loose.some((i) => i.label.toLowerCase() === typed.toLowerCase());
  useEffect(() => {
    void ensureInfo(loose.map((i) => ({ k: i.k, label: i.label })));
    recipes.forEach((r) => void ensureRecipe(r));
  }, [q, s.recipes.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const addRecipe = (r: Recipe) => {
    const e = recipeEntry(r);
    putEntry(day, meal, e);
    say(`${r.t} staat bij ${ml.label.toLowerCase()} · ${kc(entryMacros(e).kcal)} kcal`, { run: () => dropEntry(day, meal, e.id) });
    onBack();
  };
  return (
    <NestPage back="Caloriënteller" onBack={onBack} title={`${ml.label} toevoegen`} sub={`${dayName(day)} ${fmtDate(dateOf(day))} · met + staat het er meteen bij`}
      actions={<SearchExpand value={q} onChange={setQ} placeholder="Zoek recept of product" />} className="add-page">
      <div className="ap-cols">
        <section>
          <h3 className="as-h">Recepten</h3>
          <ul className="pick">
            {recipes.map((r) => {
              const e = recipeEntry(r);
              const last = c.lastUse[r.id];
              return (
                <li key={r.id}>
                  <button type="button" className="pick-r" onClick={() => addRecipe(r)}>
                    <MealRing m={entryMacros(e)} t={c.targets} size={36} />
                    <span className="pick-t">
                      <span>{r.t}</span>
                      <span className="meta">{last ? `Zoals vorige keer: ${entryText(e).split(' · ').slice(1).join(' · ')}` : 'Volgens het recept'} · {kc(entryMacros(e).kcal)} kcal</span>
                    </span>
                    <I n="plus" s={18} w={2.4} />
                  </button>
                </li>
              );
            })}
          </ul>
          {!recipes.length && <p className="meta">Geen recept gevonden voor “{q}”.</p>}
        </section>
        <section>
          <h3 className="as-h">Losse producten</h3>
          <ul className="pick">
            {loose.map((i) => {
              const e = foodEntry(i.k, i.label);
              return (
                <li key={i.k}>
                  <button type="button" className="pick-r" onClick={() => onEdit(e)}>
                    <MealRing m={entryMacros(e)} t={c.targets} size={36} />
                    <span className="pick-t"><span>{i.label}</span><span className="meta">{fmtQ(e.grams!)} g · {vLabel(pickVariant(i.k))} · {kc(entryMacros(e).kcal)} kcal</span></span>
                    <I n="chevronRight" s={16} w={2.4} />
                  </button>
                </li>
              );
            })}
            {typed && !exact && (
              <li>
                <button type="button" className="pick-r" onClick={() => onEdit(foodEntry(typed.toLowerCase(), typed))}>
                  <span className="pick-new"><I n="plus" s={18} w={2.4} /></span>
                  <span className="pick-t"><span>“{typed}” als product</span><span className="meta">Kies of maak het product op de volgende pagina</span></span>
                  <I n="chevronRight" s={16} w={2.4} />
                </button>
              </li>
            )}
            {!loose.length && !typed && <li className="meta">Nog geen losse producten.</li>}
          </ul>
        </section>
      </div>
    </NestPage>
  );
}

function EntryPage({ day, meal, entry, back, onBack, onDone }: { day: string; meal: MealKey; entry: Entry; back: string; onBack: () => void; onDone: () => void }) {
  const { say } = useApp();
  const c = useCounter();
  const [e, setE] = useState<Entry>(() => JSON.parse(JSON.stringify(entry)));
  const isNew = !(c.days[day]?.[meal] ?? []).some((x) => x.id === entry.id);
  const m = useMemo(() => entryMacros(e), [e, c]);
  const before = entryMacros(entry);
  const tg = c.targets;
  const r = e.rid ? recipeOf(e.rid) ?? null : null;
  const [raw, setRaw] = useState<Record<string, string>>({});
  const [openK, setOpenK] = useState<string | null>(null);
  const [hov, setHov] = useState<K | null>(null);
  useEffect(() => {
    if (r) void ensureRecipe(r);
    else if (e.k) void ensureInfo([{ k: e.k, label: e.label ?? e.k }]);
  }, [r, e.k, e.label]);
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
    const prev = c.days[day]?.[meal].find((x) => x.id === e.id);
    putEntry(day, meal, { ...e, variants });
    say(isNew ? `${name} toegevoegd` : 'Opgeslagen; volgende keer gebruiken we dit weer', {
      run: () => (prev ? putEntry(day, meal, prev, false) : dropEntry(day, meal, e.id)),
    });
    onDone();
  };
  const step = (field: 'eaten' | 'made', d: number) => setE((x) => ({ ...x, [field]: Math.max(field === 'eaten' ? 0.5 : 1, Math.min(24, (x[field] ?? 1) + d)) }));
  const rows = r ? r.ings.map((i) => ({ k: i.k, label: i.label, ri: i })) : [{ k: e.k!, label: e.label ?? e.k!, ri: undefined }];
  return (
    <NestPage back={back} onBack={onBack} title={name} sub={`${ml.label} · ${dayName(day, false)} ${fmtDate(dateOf(day))}${isNew ? ' · nieuw' : ''}`} className="entry-page"
      foot={<Btn variant="primary" icon="check" full disabled={bad} onClick={save}>{isNew ? `Bij ${ml.label.toLowerCase()} zetten` : 'Opslaan'}</Btn>}>
      <div className="ep-cols">
        <aside className="ep-side">
          <div className="es-prev">
            <div className="es-ring">
              <MealRing m={m} t={tg} size={128} hover={hov} onHover={setHov} />
              <div className="es-ring-mid" aria-live="polite">
                {hov ? <><b style={{ color: COL[hov] }}>{kc(m[hov])} g</b><span>{NAME[hov]}</span></> : <><b>{kc(m.kcal)}</b><span>kcal</span></>}
              </div>
            </div>
            <div className="es-prev-t">
              <ul className="es-macros">
                {(['c', 'p', 'f'] as K[]).map((k) => (
                  <li key={k} className={hov && hov !== k ? 'dim' : ''} onPointerEnter={() => setHov(k)} onPointerLeave={() => setHov(null)}>
                    <i style={{ background: COL[k] }} />{NAME[k]}<b>{kc(m[k])} g</b><small>{Math.round((m[k] / (tg[k] || 1)) * 100)}% van je dag</small>
                  </li>
                ))}
              </ul>
              {!isNew && Math.round(m.kcal) !== Math.round(before.kcal) && <span className="es-d">{m.kcal > before.kcal ? '+' : '−'}{kc(Math.abs(m.kcal - before.kcal))} kcal tegenover nu</span>}
            </div>
          </div>
          {r && (
            <div className="es-por">
              <div><span>Je eet</span>
                <span className="stepper"><button type="button" aria-label="Halve portie minder" onClick={() => step('eaten', -0.5)}><I n="minus" s={15} w={2.6} /></button><b>{fmtQ(e.eaten ?? 1)}</b><button type="button" aria-label="Halve portie meer" onClick={() => step('eaten', 0.5)}><I n="plus" s={15} w={2.6} /></button></span>
              </div>
              <div><span>van de</span>
                <span className="stepper"><button type="button" aria-label="Minder porties gemaakt" onClick={() => step('made', -1)}><I n="minus" s={15} w={2.6} /></button><b>{e.made}</b><button type="button" aria-label="Meer porties gemaakt" onClick={() => step('made', 1)}><I n="plus" s={15} w={2.6} /></button></span>
                <span>porties</span>
              </div>
            </div>
          )}
        </aside>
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
                  <VariantPick k={k} label={label} value={e.variants[k]} grams={grams} open={openK === k} onOpen={(o) => setOpenK(o ? k : null)}
                    onPick={(key) => setE((x) => ({ ...x, variants: { ...x.variants, [k]: key } }))} />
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
  { k: 'p', label: 'Eiwitten', per: 4, col: '#f2a93b' },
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
