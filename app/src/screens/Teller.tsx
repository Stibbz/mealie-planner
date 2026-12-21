import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ApiError, dayMacros, dropEntry, emptyDay, ensureInfo, ensureRecipe, entryMacros, foodEntry, gramsOf, isOwn, isoOf, isWeightUnit, loadCounter, MEAL_LIST,
  mealMacros, newId, newOwnId, OWN_TAG, ownRecipes, pickVariant, putEntry, recipeEntry, recipeOf, saveOwnRecipe, servingOf, setTargets, syncWeek, thisWeek, todayIso,
  useCounter, vLabel, type Entry, type MealKey,
} from '../lib/counter';
import { DAYS, DAYS_LONG, fmtQty, type Recipe } from '../lib/model';
import { fuzzy } from '../lib/search';
import { useApp } from '../state';
import { useUi } from '../ui/ctx';
import { Btn, HoldButton, Nested, PillTabs, SwipeRow } from '../ui/fx';
import { I } from '../ui/icons';
import { Empty, Header, NestPage } from '../ui/parts';
import { COL, HalfWheel, KcalBar, MacroBars, MacroKey, MacroLine, MealRing, NAME, RingPct, type K } from '../ui/wheel';
import { ProductPicker, VariantPick } from './Products';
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
const prevIso = (iso: string) => {
  const d = dateOf(iso);
  d.setDate(d.getDate() - 1);
  return isoOf(d);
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
const itemsOf = (es: Entry[]) => es.flatMap((e) => (e.k ? [{ k: e.k, label: e.label ?? e.k }] : recipeOf(e.rid)?.ings.map((i) => ({ k: i.k, label: i.label })) ?? []));

export function Teller() {
  const { s, say } = useApp();
  const c = useCounter();
  const { setQ, waardes, setWaardes, desktop } = useUi();
  const days = useMemo(() => thisWeek(), []);
  const isos = days.map(isoOf);
  const [day, setDay] = useState(todayIso());
  const [adding, setAdding] = useState<MealKey | null>(null);
  const [editing, setEditing] = useState<{ meal: MealKey; e: Entry } | null>(null);
  const [goal, setGoal] = useState(false);
  const [composing, setComposing] = useState<string | null>(null);
  const [saving, setSaving] = useState<MealKey | null>(null);
  useEffect(() => void loadCounter(isos[0], isos[6]), [s.token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => syncWeek(day, s.dinner[day]), [day, s.dinner, c.loaded, s.recipes]);
  const d = c.days[day] ?? emptyDay();
  const yday = prevIso(day);
  const prevDay = c.days[yday];
  // Products of everything planned today (and yesterday, for "Zelfde als gisteren"), for the numbers.
  useEffect(() => {
    void ensureInfo([...MEAL_LIST.flatMap((ml) => itemsOf(d[ml.k])), ...(prevDay ? MEAL_LIST.flatMap((ml) => itemsOf(prevDay[ml.k])) : [])]);
  }, [d, prevDay, s.recipes, c.own]);
  const tg = c.targets;
  const total = dayMacros(d);
  const addLabel = adding ? `${MEAL_LIST.find((x) => x.k === adding)!.label} toevoegen` : '';

  const back = () => (goal ? setGoal(false) : saving ? setSaving(null) : composing != null ? setComposing(null) : editing ? setEditing(null) : adding ? setAdding(null) : (setWaardes(false), setQ('')));
  const pageKey = goal ? 'doel' : waardes ? 'waardes' : saving ? `save-${saving}` : composing != null ? `compose-${adding}` : editing ? `edit-${editing.e.id}` : adding ? `add-${adding}` : null;
  const page = goal ? (
      <NestPage back="Caloriënteller" onBack={back} title="Dagdoel" sub="Geldt voor elke dag" className="goal-page"><div className="sp-body"><Targets key={c.loaded ? 'l' : 'd'} /></div></NestPage>
    ) : waardes ? <Voeding onBack={back} />
    : saving ? <SaveAsRecipe day={day} meal={saving} onBack={back} onDone={() => setSaving(null)} />
    : editing ? <EntryPage day={day} meal={editing.meal} entry={editing.e} back={adding ? addLabel : 'Caloriënteller'} onBack={back} onDone={() => (setEditing(null), setAdding(null))} />
    : composing != null && adding ? <ComposePage day={day} meal={adding} name={composing} back={addLabel} onBack={back} onDone={() => (setComposing(null), setAdding(null))} />
    : adding ? <AddPage day={day} meal={adding} onBack={back} onEdit={(e) => setEditing({ meal: adding, e })} onCompose={(n) => setComposing(n)} />
    : null;

  if (!c.available)
    return (
      <div className="screen teller">
        <Header title="Caloriënteller" />
        <Empty icon="voeding" title="De Caloriënteller is nog niet beschikbaar" text="De server van Keukenkast kan zijn database niet openen. Kijk in de logboeken van de container." />
      </div>
    );

  const removeRow = (ml: (typeof MEAL_LIST)[number], e: Entry) => {
    dropEntry(day, ml.k, e.id);
    say(`${nameOf(e)} is weg uit ${ml.label.toLowerCase()}`, { run: () => putEntry(day, ml.k, e, false) });
  };

  return (
    <Nested pageKey={pageKey} depth={(editing || composing != null) && adding ? 2 : 1} page={page} onBack={back}>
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
            items={days.map((dt, i) => ({ k: isos[i], label: `${DAYS[i]} ${dt.getDate()}`, dot: MEAL_LIST.some((x) => c.days[isos[i]]?.[x.k]?.length) ? 'heeft maaltijden' : undefined }))} />
        </div>
        {c.error && <p className="banner warn"><I n="x" s={16} />De Caloriënteller is niet bereikbaar. Wat je nu ziet, is misschien niet bijgewerkt.</p>}
        {!c.products && <p className="banner warn"><I n="voeding" s={16} />Er is geen voedingsdatabase op de server, dus alles telt als 0 kcal.</p>}
        <section className="t-band" aria-label="Samenvatting van de dag">
          <HalfWheel key={day} m={total} t={tg} kcalTarget={tg.kcal} compact />
          <MacroBars m={total} t={tg} />
          <p className="t-goal">
            <span>Dagdoel <b>{kc(tg.kcal)} kcal</b> · {[tg.c * 4, tg.p * 4, tg.f * 9].map((x) => Math.round((x / (tg.kcal || 1)) * 100)).join(' / ')}</span>
            <button type="button" className="link" onClick={() => setGoal(true)}><I n="pencil" s={13} w={2.4} /> Aanpassen</button>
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
                <div className="meal-h">
                  <RingPct key={`${day}${ml.k}`} m={mm} t={tg} kcalTarget={tg.kcal} />
                  <div className="meal-t">
                    <h2>{ml.label}</h2>
                    <span>{list.length ? `${kc(mm.kcal)} kcal · ${Math.round((mm.kcal / (tg.kcal || 1)) * 100)}% van je dag` : 'Nog niets gepland'}</span>
                  </div>
                  {list.length > 0 && <Btn variant="ghost" icon="copy" onClick={() => setSaving(ml.k)}>Als recept</Btn>}
                  <Btn variant="ghost" icon="plus" onClick={() => setAdding(ml.k)}>Toevoegen</Btn>
                </div>
                {list.length === 0 && prev.length > 0 && (
                  <button type="button" className="meal-copy" onClick={copy}>
                    <I n="copy" s={16} w={2.2} />
                    <span className="meal-copy-t"><b>Zelfde als {day === todayIso() ? 'gisteren' : dayName(yday, false)}</b><span>{prev.map(nameOf).join(', ')}</span></span>
                    <span className="meal-copy-k">{kc(mealMacros(prev).kcal)} kcal</span>
                  </button>
                )}
                {list.length > 0 && (
                  <ul className="mlist2">
                    {list.map((e) => {
                      const m = entryMacros(e);
                      return (
                        <li key={e.id}>
                          <SwipeRow desktop={desktop} label={nameOf(e)} onRemove={() => removeRow(ml, e)}>
                            {(del: ReactNode) => {
                              const open = () => setEditing({ meal: ml.k, e });
                              const kcal = <><span className="mrow-k"><MacroLine m={m} right /></span><I n="chevronRight" s={16} w={2.4} /></>;
                              const info = (
                                <span className="mrow-t">
                                  <span className="mrow-l">{nameOf(e)}{e.fromWeek && <span className="tag tag-week">uit Weekplanner</span>}</span>
                                  <span className="mrow-s">{entryText(e)}</span>
                                </span>
                              );
                              return del ? (
                                <div className="mrow drow">
                                  <button type="button" className="drow-open" onClick={open}>{info}</button>
                                  {del}
                                  <button type="button" className="drow-open drow-k" tabIndex={-1} aria-hidden="true" onClick={open}>{kcal}</button>
                                </div>
                              ) : <button type="button" className="mrow" onClick={open}>{info}{kcal}</button>;
                            }}
                          </SwipeRow>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
          <p className="help t-help">{desktop ? '' : 'Schuif een regel naar links om Weghalen te tonen. '}Een recept komt erin met de hoeveelheden van de vorige keer. Per ingrediënt krijg je het product dat je het laatst koos, in elk recept.</p>
        </div>
      </div>
    </Nested>
  );
}

function AddPage({ day, meal, onBack, onEdit, onCompose }: { day: string; meal: MealKey; onBack: () => void; onEdit: (e: Entry) => void; onCompose: (name: string) => void }) {
  const { s, say } = useApp();
  const c = useCounter();
  const [qr, setQr] = useState('');
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  const fits = (r: Recipe) => r.tags.some((t) => ml.tags.includes(t.toLowerCase()) || t === ml.label);
  const all = [...ownRecipes(), ...s.recipes];
  const recipes = all
    .filter((r) => fuzzy(qr, r.t, r.tags.join(' '), ...r.ings.map((i) => i.label)))
    .sort((a, b) => Number(fits(b)) - Number(fits(a)) || Number(!!c.lastUse[b.id]) - Number(!!c.lastUse[a.id]) || a.t.localeCompare(b.t, 'nl'))
    .slice(0, qr ? 12 : 6);
  useEffect(() => {
    recipes.forEach((r) => void ensureRecipe(r));
  }, [qr, s.recipes.length, c.own.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const addRecipe = (r: Recipe) => {
    const e = recipeEntry(r);
    putEntry(day, meal, e);
    say(`${r.t} staat bij ${ml.label.toLowerCase()} · ${kc(entryMacros(e).kcal)} kcal`, { run: () => dropEntry(day, meal, e.id) });
    onBack();
  };
  const open = (k: string, label: string, key: string | null) => {
    const e = foodEntry(k, label);
    if (key) {
      e.variants = { [k]: key };
      e.grams = servingOf(key) ?? e.grams;
    }
    onEdit(e);
  };
  return (
    <NestPage back="Caloriënteller" onBack={onBack} title={`${ml.label} toevoegen`} sub={`${dayName(day)} ${fmtDate(dateOf(day))}`} className="add-page">
      <MacroKey />
      <div className="ap-cols">
        <section>
          <ProductPicker id="ap-prod" label="Losse producten" onPick={open} />
        </section>
        <section>
          <h3 className="as-h"><label htmlFor="ap-rec">Recepten</label></h3>
          <div className="vadd-in"><I n="search" s={16} />
            <input id="ap-rec" value={qr} onChange={(e) => setQr(e.target.value)} placeholder="Zoek een recept" enterKeyHint="go" aria-describedby="ap-rec-h"
              onKeyDown={(ev) => { if (ev.key === 'Enter' && qr.trim()) { ev.preventDefault(); onCompose(qr.trim()); } }} />
            {qr.trim() && <span id="ap-rec-h" className="vadd-hint">Enter: nieuw recept maken</span>}
          </div>
          <ul className="pick">
            <li>
              <button type="button" className="pick-r pick-new" onClick={() => onCompose(qr.trim())}>
                <span className="pick-new-i"><I n="plus" s={18} w={2.4} /></span>
                <span className="pick-t"><span>Nieuw recept samenstellen</span><span className="meta">Een paar ingrediënten met hun hoeveelheden, bewaard voor de volgende keer</span></span>
                <I n="chevronRight" s={16} w={2.4} />
              </button>
            </li>
            {recipes.map((r) => {
              const e = recipeEntry(r);
              const last = c.lastUse[r.id];
              const t = entryText(e);
              return (
                <li key={r.id}>
                  <button type="button" className="pick-r" onClick={() => addRecipe(r)}>
                    <span className="pick-t">
                      <span>{r.t}</span>
                      <span className="meta">{last ? (t.endsWith('zoals in het recept') ? 'Zoals vorige keer' : `Zoals vorige keer: ${t.split(' · ').slice(1).join(' · ')}`) : isOwn(r) ? OWN_TAG : 'Volgens het recept'}</span>
                      <KcalBar m={entryMacros(e)} />
                    </span>
                    <I n="plus" s={18} w={2.4} />
                  </button>
                </li>
              );
            })}
          </ul>
          {!recipes.length && <p className="meta">Geen recept gevonden voor “{qr}”. Druk op Enter om het zelf samen te stellen.</p>}
        </section>
      </div>
    </NestPage>
  );
}

/**
 * Keeps what is in a meal as a recipe of your own. Every product (also the ingredients of a recipe
 * in the meal) is a line you can tick off, with the amount as it is now; the recipe is for what you
 * ate, so the portions you ate are already worked in.
 */
function SaveAsRecipe({ day, meal, onBack, onDone }: { day: string; meal: MealKey; onBack: () => void; onDone: () => void }) {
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
  const save = async () => {
    setTried(true);
    if (nameErr || ingErr || badAmt || busy) return;
    setBusy(true);
    const own = { id: newOwnId(), name: name.trim(), made, meal, ings: chosen.map((l) => ({ k: l.k, label: l.label, q: qn(val(l))! })) };
    try {
      await saveOwnRecipe(own);
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 409) return setTaken(lower);
      return say('Het recept kon niet worden bewaard');
    }
    say(`${own.name} is bewaard als recept · ${kc(m.kcal / made)} kcal per portie`);
    onDone();
  };
  return (
    <NestPage back="Caloriënteller" onBack={onBack} title={`${ml.label} als recept`} sub={`${dayName(day)} ${fmtDate(dateOf(day))}`} className="entry-page compose-page"
      foot={<Btn variant="primary" icon="check" full disabled={busy} onClick={() => void save()}>Bewaren als recept</Btn>}>
      <div className="ep-cols">
        <aside className="ep-side">
          <div className={`field cp-name ${tried && nameErr ? 'bad' : ''}`}>
            <label htmlFor="sr-name">Naam</label>
            <input id="sr-name" value={name} placeholder="Bijvoorbeeld Ontbijt met kwark" aria-invalid={tried && !!nameErr} onChange={(ev) => setName(ev.target.value)} autoFocus />
            <span className="field-msg err">{tried ? nameErr : ''}</span>
          </div>
          <div className="es-prev-t">
            <b>{kc(m.kcal)} kcal</b> in totaal · {kc(m.kcal / made)} kcal per portie
          </div>
          <div className="es-por">
            <div><span>Het recept is voor</span>
              <span className="stepper"><button type="button" aria-label="Minder porties" onClick={() => setMade((x) => Math.max(1, x - 1))}><I n="minus" s={15} w={2.6} /></button><b>{made}</b><button type="button" aria-label="Meer porties" onClick={() => setMade((x) => Math.min(12, x + 1))}><I n="plus" s={15} w={2.6} /></button></span>
              <span>{made === 1 ? 'portie' : 'porties'}</span>
            </div>
          </div>
        </aside>
        <section className="ep-main">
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
          <p className="meta es-foot">De hoeveelheden zijn wat je nu in deze maaltijd hebt. Het recept komt erbij in Eigen recepten; deze maaltijd blijft zoals hij is.</p>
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
  const tg = c.targets;
  const ml = MEAL_LIST.find((x) => x.k === meal)!;
  const [name, setName] = useState(name0);
  const [made, setMade] = useState(1);
  const [eaten, setEaten] = useState(1);
  const [ings, setIngs] = useState<{ k: string; label: string; raw: string }[]>([]);
  const [vars, setVars] = useState<Record<string, string>>({});
  const [openK, setOpenK] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [taken, setTaken] = useState('');
  const [hov, setHov] = useState<K | null>(null);
  const [busy, setBusy] = useState(false);
  const qn = (raw: string) => { const n = Number(raw.replace(',', '.')); return raw.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null; };
  const add = (k: string, label: string, key: string | null) => {
    if (!ings.some((i) => i.k === k)) setIngs((x) => [...x, { k, label, raw: fmtQ(servingOf(key) ?? c.lastGrams[k] ?? c.info[k]?.piece ?? 100) }]);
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
  const save = async () => {
    setTried(true);
    if (nameErr || ingErr || badAmt || busy) return;
    setBusy(true);
    const own = { id: newOwnId(), name: name.trim(), made, meal, ings: ings.map((i) => ({ k: i.k, label: i.label, q: qn(i.raw)! })) };
    try {
      await saveOwnRecipe(own);
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 409) return setTaken(lower);
      return say('Het recept kon niet worden bewaard');
    }
    const variants = Object.fromEntries(ings.map((i) => [i.k, vars[i.k] ?? pickVariant(i.k).key]).filter(([, v]) => v));
    const e: Entry = { id: newId(), rid: own.id, made, eaten, amounts: Object.fromEntries(own.ings.map((i) => [i.k, i.q])), variants };
    putEntry(day, meal, e);
    say(`${own.name} is bewaard als recept en staat bij ${ml.label.toLowerCase()} · ${kc(entryMacros(e).kcal)} kcal`, { run: () => dropEntry(day, meal, e.id) });
    onDone();
  };
  return (
    <NestPage back={back} onBack={onBack} title={name.trim() || 'Nieuw recept'} sub={`${OWN_TAG} · komt bij ${ml.label.toLowerCase()}`} className="entry-page compose-page"
      foot={<Btn variant="primary" icon="check" full disabled={busy} onClick={() => void save()}>Bewaren en bij {ml.label.toLowerCase()} zetten</Btn>}>
      <div className="ep-cols">
        <aside className="ep-side">
          <div className={`field cp-name ${tried && nameErr ? 'bad' : ''}`}>
            <label htmlFor="cp-name">Naam</label>
            <input id="cp-name" value={name} placeholder="Bijvoorbeeld Kwark met banaan" aria-invalid={tried && !!nameErr} onChange={(ev) => setName(ev.target.value)} autoFocus={!name0} />
            <span className="field-msg err">{tried ? nameErr : ''}</span>
          </div>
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
            </div>
          </div>
          <div className="es-por">
            <div><span>Het recept is voor</span>
              <span className="stepper"><button type="button" aria-label="Minder porties" onClick={() => setMade((x) => Math.max(1, x - 1))}><I n="minus" s={15} w={2.6} /></button><b>{made}</b><button type="button" aria-label="Meer porties" onClick={() => setMade((x) => Math.min(12, x + 1))}><I n="plus" s={15} w={2.6} /></button></span>
              <span>{made === 1 ? 'portie' : 'porties'}</span>
            </div>
            <div><span>Je eet er nu</span>
              <span className="stepper"><button type="button" aria-label="Halve portie minder" onClick={() => setEaten((x) => Math.max(0.5, x - 0.5))}><I n="minus" s={15} w={2.6} /></button><b>{fmtQ(eaten)}</b><button type="button" aria-label="Halve portie meer" onClick={() => setEaten((x) => Math.min(made, x + 0.5))}><I n="plus" s={15} w={2.6} /></button></span>
            </div>
          </div>
        </aside>
        <section className="ep-main">
          <h3 className="as-h">Ingrediënten {ings.length > 0 && <span className="as-n">{ings.length} {ings.length === 1 ? 'ingrediënt' : 'ingrediënten'}, voor {made} {made === 1 ? 'portie' : 'porties'}</span>}</h3>
          {ings.length === 0 && <p className={`meta cp-empty ${tried ? 'err' : ''}`}>{tried ? ingErr : 'Nog leeg. Zoek hieronder je eerste ingrediënt.'}</p>}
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
                    onPick={(key) => (setVars((v) => ({ ...v, [k]: key })), servingOf(key) && setIngs((x) => x.map((y) => (y.k === k ? { ...y, raw: fmtQ(servingOf(key)!) } : y))))} />
                  <span className="field-msg err">{err}</span>
                </li>
              );
            })}
          </ul>
          <div className="cp-add">
            <ProductPicker id="cp-add" label={ings.length ? 'Nog een ingrediënt' : 'Eerste ingrediënt'} onPick={add} exclude={ings.map((i) => i.k)} suggest={false} />
          </div>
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
                  <VariantPick k={k} label={label} entryId={e.id} value={e.variants[k]} grams={grams} open={openK === k} onOpen={(o) => setOpenK(o ? k : null)}
                    onPick={(key) => {
                      const sv = e.k ? servingOf(key) : null;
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
