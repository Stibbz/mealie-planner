// A loose product of a meal. The card shows the product in use and its values as they are; only the
// serving can be changed right there. "Aanpassen" turns the same rows into fields, in place, so
// nothing jumps. "Meer waarden" unfolds what is inside the macros.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  addProduct, adoptVariant, dropEntry, editProduct, ensureInfo, ensureServing, freshServing, moveProduct, pickVariant, putEntry, servingFor, useCounter, variants,
  type Entry, type MealKey, type Variant,
} from '../lib/counter';
import { clashes, farApart, matchIngredient } from '../lib/ingmatch';
import { draft, keepDraft } from '../lib/keep';
import { askName } from '../lib/piece';
import { useApp } from '../state';
import { ahIdOf } from '../ui/ahmenu';
import { Btn, reduced } from '../ui/fx';
import { I } from '../ui/icons';
import { DraftNote, Unfold } from '../ui/motion';
import { NestPage, Sum } from '../ui/parts';
import { COL, MacroSplit, NAME } from '../ui/wheel';
import { AddVariant, Card, dName, dnum, SrcTag, usedIn } from './Products';

const fmtQ = (q: number) => (Math.round(q * 10) / 10).toString().replace('.', ',');
type F = 'kcal' | 'c' | 'p' | 'f';
/** What is inside a macro, and fibre. */
type Micro = 'sugar' | 'fiber' | 'satfat' | 'unsatfat';
type Field = F | Micro | 'serving' | 'name' | 'brand';
const FS: F[] = ['kcal', 'c', 'p', 'f'];
const MICRO: Micro[] = ['sugar', 'satfat', 'unsatfat', 'fiber'];
const UNDER: Partial<Record<F, Micro[]>> = { c: ['sugar'], f: ['satfat', 'unsatfat', 'fiber'] };
const LABEL: Record<F | Micro, string> = { kcal: 'Calorieën', ...NAME, sugar: 'waarvan suikers', satfat: 'waarvan verzadigd', unsatfat: 'waarvan onverzadigd', fiber: 'Vezels' };
/** What you typed and is not saved yet: the entry, and the product's own values. */
type Work = { e: Entry; ed: Partial<Record<Field, string>>; edit?: boolean };

export function ProductPage({ day, meal, entry, back, onBack, onDone }: { day: string; meal: MealKey; entry: Entry; back: string; onBack: () => void; onDone: () => void }) {
  const { say, foods } = useApp();
  const c = useCounter();
  const k = entry.k!;
  const label = entry.label ?? k;
  const dk = `product-${entry.id}`;
  const [saved] = useState(() => draft<Work>(dk));
  const [note, setNote] = useState(!!saved);
  const [w, setW] = useState<Work>(() => saved ?? { e: entry, ed: {} });
  const { e, ed } = w;
  const start = useRef(JSON.stringify({ e: entry, ed: {} }));
  useEffect(() => keepDraft(dk, JSON.stringify(w) === start.current ? undefined : w), [w]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void ensureInfo([{ k, label }]), [k, label, c.info[k]]);
  const [search, setSearch] = useState(false);
  const [more, setMore] = useState(!!saved?.edit);
  const [busy, setBusy] = useState(false);
  const page = useRef<HTMLDivElement>(null);

  const v = pickVariant(k, e.variants[k]);
  const none = v.source === 'none';
  useEffect(() => { if (!v.gone) void ensureServing(v.key); }, [v.key, v.gone]);
  // The title is the ingredient the app counts with, the card the product chosen for it: they have to go together.
  const plain = (x: string) => x.replace(/^AH\s+/i, '').trim().toLowerCase();
  const isIng = foods.some((f) => f.k === k) || plain(label) !== plain(v.name);
  const settled = none || !!v.gone || !!v.fits;
  const clash = settled || !isIng ? null : clashes(v.name, label, v.brand);
  /** A product of its own that could well be one of your ingredients ("Conference peer"). */
  const near = settled || isIng ? undefined
    : [...foods, ...Object.keys(c.lastGrams).filter((x) => /^[^\s]+$/.test(x) && !foods.some((f) => f.k === x)).map((x) => ({ k: x, label: x.charAt(0).toUpperCase() + x.slice(1) }))]
      .filter((f) => f.k !== k && ['is', 'ask'].includes(matchIngredient(v.name, f.label, v.brand))).sort((a, b) => b.label.length - a.label.length)[0];
  useEffect(() => { if (near) void ensureInfo([near]); }, [near?.k]); // eslint-disable-line react-hooks/exhaustive-deps
  const nearV = near && pickVariant(near.k);
  const apart = nearV && nearV.source !== 'none' && farApart(v.kcal, nearV.kcal) ? nearV.kcal : null;
  const others = variants(k).filter((x) => x.key !== v.key);
  const brandOf = (x: Variant) => x.brand || (x.source === 'ah' ? 'AH' : null);
  const was = (f: Field) => {
    if (f === 'name') return v.name || label;
    if (f === 'brand') return brandOf(v) ?? '';
    const n = f === 'serving' ? servingFor(k, v) : f === 'kcal' || f === 'c' || f === 'p' || f === 'f' ? v[f] : v.more?.[f];
    return n == null ? '' : fmtQ(n);
  };
  const val = (f: Field) => ed[f] ?? was(f);
  const dirty = (f: Field) => ed[f] != null && ed[f]!.trim() !== was(f);
  const changed = [...FS, ...MICRO, 'name' as const, 'brand' as const].some(dirty);
  const servingNew = dirty('serving');
  const setF = (f: Field, x: string) => setW((y) => ({ ...y, ed: { ...y.ed, [f]: x } }));
  const n0 = (f: Micro) => dnum(val(f)) || 0;
  const errOf = (f: F | Micro) => {
    const x = val(f), micro = (MICRO as string[]).includes(f);
    if (x.trim() === '') return micro ? '' : 'Vul in, 0 mag';
    if (!(dnum(x) >= 0)) return 'Gebruik een getal, zoals 12,5';
    if (dnum(x) > (f === 'kcal' ? 900 : 100)) return `Kan niet meer zijn dan ${f === 'kcal' ? '900 kcal' : '100 g'} per 100 g`;
    if (!changed) return '';
    if (f === 'sugar' && dnum(x) > dnum(val('c'))) return `Hooguit ${val('c')} g, de koolhydraten`;
    if ((f === 'satfat' || f === 'unsatfat') && n0('satfat') + n0('unsatfat') > dnum(val('f')) + 0.05) return `Samen hooguit ${val('f')} g, het vet`;
    return '';
  };
  const servErr = val('serving').trim() === '' ? (servingNew ? 'Vul in hoeveel 1 portie weegt' : '') : dnum(val('serving')) > 0 && dnum(val('serving')) <= 2000 ? '' : 'Gebruik een getal tot 2000';
  const nameErr = val('name').trim() ? '' : 'Geef het een naam';
  const microBad = MICRO.some(errOf);
  const bad = FS.some(errOf) || microBad || !!nameErr;
  // Energy must cover the macros, with a little slack for label rounding (the server checks the same).
  const least = Math.round(4 * dnum(val('c')) + 4 * dnum(val('p')) + 9 * dnum(val('f')));
  const low = changed && !bad && least > dnum(val('kcal')) + Math.max(5, dnum(val('kcal')) * 0.05);

  const grams = e.grams ?? 0;
  /** The serving is how much you eat of it, so this meal gets it too. */
  const setServing = (x: string) => setW((y) => ({ ...y, ed: { ...y.ed, serving: x }, e: dnum(x) > 0 && dnum(x) <= 2000 ? { ...y.e, grams: dnum(x) } : y.e }));
  const per = (f: F) => ((errOf(f) ? 0 : dnum(val(f))) * grams) / 100;
  const m = { kcal: per('kcal'), c: per('c'), p: per('p'), f: per('f') };
  const edit = !!w.edit;
  const setEdit = (on: boolean) => {
    if (on) setMore(true);
    // Stopping puts the product's own values back; a new serving stays.
    setW((y) => ({ ...y, edit: on || undefined, ed: on || y.ed.serving == null ? (on ? y.ed : {}) : { serving: y.ed.serving } }));
  };
  const openMore = more || microBad;

  const pick = (key: string) => {
    const sv = freshServing(key);
    setSearch(false);
    setMore(false);
    setW((y) => ({ e: { ...y.e, variants: { [k]: key }, ...(sv ? { grams: sv } : {}) }, ed: {} }));
    page.current?.closest('.content')?.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
  };
  /** Settles what the product is; what you were changing on this page stays. */
  const settle = async (f: () => Promise<{ k: string; label: string; key: string }>, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const to = await f();
      const now = { ...entry, k: to.k, label: to.label, variants: { [to.k]: to.key } };
      // A product tried here but not saved yet is saved with it: you just said what it is.
      putEntry(day, meal, now);
      start.current = JSON.stringify({ e: now, ed: {} });
      setW((y) => ({ ...y, e: { ...now, grams: y.e.grams } }));
      say(done);
    } catch {
      say('Dit kon niet worden bewaard. Probeer het nog eens.');
    } finally {
      setBusy(false);
    }
  };
  const makeOwn = () => settle(async () => {
    const name = v.name.replace(/^AH\s+/i, '').trim();
    const to = { k: name.toLowerCase(), label: name };
    return { ...to, key: v.key.startsWith('n:') ? await addProduct({ ...to, own: true, kind: 'nevo', nevo: v.key.slice(2) }) : await moveProduct(v.key, { ...to, own: true }) };
  }, `${v.name} is nu een eigen product`);
  const join = (to: { k: string; label: string }) => settle(async () => ({ k: to.k, label: to.label, key: await moveProduct(v.key, { k: to.k, label: to.label }) }), `${v.name} hoort nu bij ${to.label}`);
  const keepIt = () => settle(async () => ({ k, label, key: await editProduct(k, await ownKey(), { fits: true }) }), 'Onthouden');
  const note2 = useMemo(() => usedIn(k, v.key, e.id, label), [k, v.key, c.days, c.own]); // eslint-disable-line react-hooks/exhaustive-deps
  /** NEVO entries are shared, so a change goes to a copy of your own database first. */
  const ownKey = async () => (v.key.startsWith('n:') ? adoptVariant(k, label, v) : v.key);
  const save = async () => {
    if (busy) return;
    let key = v.key;
    // A removed product has nothing left to change but how much of it was in this meal.
    if (!v.gone && (changed || servingNew)) {
      setBusy(true);
      try {
        key = await ownKey();
        await editProduct(k, key, {
          ...(changed ? { title: val('name').trim(), brand: val('brand').trim() || null, unit: v.unit, ...Object.fromEntries(MICRO.map((f) => [f, val(f).trim() === '' ? null : dnum(val(f))])), kcal: dnum(val('kcal')), c: dnum(val('c')), p: dnum(val('p')), f: dnum(val('f')) } : {}),
          ...(servingNew ? { serving_g: dnum(ed.serving!) } : {}),
        });
      } catch {
        setBusy(false);
        return say('De waarden konden niet worden bewaard');
      }
    }
    keepDraft(dk, undefined);
    const prev = c.days[day]?.[meal].find((x) => x.id === e.id);
    putEntry(day, meal, { ...e, variants: { [k]: key } });
    // Undoing puts the meal back, not the product; so with changed values there is no undo to offer.
    say(changed ? `${val('name').trim()} aangepast` : 'Opgeslagen; volgende keer gebruiken we dit weer', changed || servingNew ? undefined : { run: () => (prev ? putEntry(day, meal, prev, false) : dropEntry(day, meal, e.id)) });
    onDone();
  };

  const find = (
    <div className="pr-find">
      <AddVariant k={k} label={label} have={variants(k).map((x) => x.key)} grams={100} onAdded={pick} />
      {others.length > 0 && (
        <>
          <p className="vdrop-h">Soortgelijke alternatieven, per 100 g</p>
          <ul>
            {others.map((x) => (
              <li key={x.key}><button type="button" className="mrow" onClick={() => pick(x.key)}><Card ah={ahIdOf(x.key)} title={dName(x)} left={<SrcTag src={x.source} edited={x.edited} k={x.key} />} m={x} /></button></li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
  const openSearch = () => {
    setSearch(!search);
    if (!search) setTimeout(() => page.current?.querySelector<HTMLInputElement>('.pr-find input')?.focus(), 60);
  };
  /** One line of the card. Not editing, the same field shows as plain text, so the line stays where it is. */
  const line = (f: Field, name: ReactNode, unit: string, err: string, cls = '') => (
    <div key={f} className={`pr-r ${cls} ${err ? 'bad' : ''}`}>
      <label htmlFor={`pr-${f}`}>{name}</label>
      <span className="es-amt">
        <input id={`pr-${f}`} inputMode={unit ? 'decimal' : undefined} autoComplete="off" value={val(f)} placeholder={edit || f === 'serving' ? '' : '–'} readOnly={!edit && f !== 'serving'} tabIndex={!edit && f !== 'serving' ? -1 : undefined}
          aria-invalid={!!err} aria-describedby={err ? `pr-e-${f}` : undefined} onChange={(ev) => (f === 'serving' ? setServing : (x: string) => setF(f, x))(ev.target.value)} />
        {unit && <span>{unit}</span>}
      </span>
      {err && <span id={`pr-e-${f}`} className="field-msg err">{err}</span>}
    </div>
  );
  const row = (f: F) => (
    <div key={f} className="pr-g">
      {line(f, <>{f !== 'kcal' && <i style={{ background: COL[f] }} />}{LABEL[f]}</>, f === 'kcal' ? 'kcal' : 'g', errOf(f))}
      {UNDER[f] && <Unfold open={openMore}>{UNDER[f]!.map((x) => line(x, LABEL[x], 'g', errOf(x), x === 'fiber' ? 'pr-fib' : 'pr-sub'))}</Unfold>}
    </div>
  );
  return (
    <NestPage back={back} onBack={onBack} title={label} sub={isIng ? 'Ingrediënt in Foodplanner' : 'Eigen product'} className="entry-page product-page"
      top={none ? undefined : <Sum m={m} label={`${fmtQ(grams)} g`} />}
      foot={none ? undefined : <>
        <Btn variant="ghost" onClick={() => (keepDraft(dk, undefined), onBack())}>Annuleren</Btn>
        <Btn variant="primary" icon="check" full disabled={busy || JSON.stringify(w.e) === JSON.stringify(entry) && !changed && !servingNew || changed && (bad || low) || !!servErr} onClick={() => void save()}>Bewaren</Btn>
      </>}>
      <div className="ep-cols" ref={page}>
        {note && <DraftNote onReset={() => { setNote(false); setW({ e: entry, ed: {} }); }} />}
        {clash && (
          <section className={`fit ${clash === 'wrong' ? 'is-wrong' : ''}`} aria-labelledby="fit-t">
            <p><b id="fit-t">{clash === 'wrong' && <I n="info" s={18} w={2.4} />}{clash === 'wrong' ? `Dit product past niet bij ${label}` : `Hoort dit product bij ${label}?`}</b></p>
            <dl className="fit-pair"><dt>Ingrediënt</dt><dd>{label}</dd><dt>Gekozen product</dt><dd>{dName(v)}</dd></dl>
            <div className="fit-b fit-3">
              <Btn full disabled={busy} onClick={() => void makeOwn()}>Maak er een eigen product van</Btn>
              <Btn full disabled={busy} onClick={() => !search && openSearch()}>Kies een ander product voor {label}</Btn>
              <button type="button" className="link" disabled={busy} onClick={() => void keepIt()}>Dit klopt wel</button>
            </div>
          </section>
        )}
        {near && (
          <section className="fit" aria-labelledby="fit-t">
            <p><b id="fit-t">Is dit {askName(near.label)}?</b>
              <span>Dan hoort het bij je ingrediënt {near.label}, ook in recepten.{apart != null && ` Let op: dit heeft ${Math.round(v.kcal)} kcal per 100 g, ${near.label.toLowerCase()} heeft er ${Math.round(apart)}.`}</span></p>
            <div className="fit-b">
              <Btn full disabled={busy} onClick={() => void keepIt()}>Nee, eigen product</Btn>
              <Btn full disabled={busy} onClick={() => void join(near)}>Ja, dit is {askName(near.label)}</Btn>
            </div>
          </section>
        )}
        {none ? (
          <button type="button" className="pr-none" aria-expanded={search} onClick={openSearch}>
            <span className="pr-plus"><I n="plus" s={22} w={2.4} /></span>
            <span><b>Nog geen product gekozen of gemaakt</b><small>Zoek een product of maak er zelf een aan</small></span>
          </button>
        ) : (
          <section className={`pr ${edit ? 'is-edit' : ''} ${clash === 'wrong' ? 'is-wrong' : ''}`} aria-label="Product">
            <div className="pr-h" data-ah={ahIdOf(v.key) ?? undefined}>
              {isIng && <span className="pr-eye">Gekozen product voor {label}</span>}
              <h2>{dName(v)}</h2>
              <p><SrcTag src={v.source} edited={v.edited || changed} k={v.key} /></p>
            </div>
            <Unfold open={edit}>
              {line('name', 'Naam', '', nameErr, 'pr-txt')}
              {line('brand', 'Merk', '', '', 'pr-txt')}
              {v.source === 'ah' && <p className="meta pr-link">Een eigen naam mag, het product blijft gekoppeld aan ah.nl.</p>}
            </Unfold>
            {line('serving', 'Standaardportie', 'g', servErr, 'pr-serv')}
            <p className="pr-per"><span><b>Voedingswaarden</b> per 100 {v.unit}</span><MacroSplit c={dnum(val('c')) || 0} p={dnum(val('p')) || 0} f={dnum(val('f')) || 0} /></p>
            {FS.map(row)}
            {low && <p className="field-msg err pr-low" role="alert">Deze macro's zijn samen al {least} kcal. <button type="button" className="link" onClick={() => setF('kcal', String(least))}>Maak er {least} kcal van</button></p>}
            {changed && note2 && <p className="field-msg warn">{note2}</p>}
            <div className="pr-acts">
              <button type="button" className="link" aria-expanded={openMore} onClick={() => setMore(!more)}><I n="chevronDown" s={16} w={2.4} />{openMore ? 'Minder waarden' : 'Meer waarden'}</button>
              {!v.gone && <button type="button" className="link" aria-pressed={edit} onClick={() => setEdit(!edit)}>{!edit && <I n="pencil" s={16} w={2.2} />}{edit ? 'Niet aanpassen' : 'Aanpassen'}</button>}
            </div>
          </section>
        )}
        {none ? <Unfold open={search}>{find}</Unfold> : (
          <>
            <button type="button" className="pr-alt" aria-expanded={search} onClick={openSearch}><I n="search" s={18} w={2.2} /><span><b>Product niet correct?</b> Zoek een alternatief of maak een nieuw product zelf aan.</span></button>
            <Unfold open={search}>{find}</Unfold>
          </>
        )}
      </div>
    </NestPage>
  );
}
