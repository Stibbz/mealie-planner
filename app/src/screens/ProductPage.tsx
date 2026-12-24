// A loose product of a meal. The page is about the product: which one it is, what it holds and
// where that comes from, how much of it you usually eat and its values per 100 g. The amount of this
// one time comes after that.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  adoptVariant, dropEntry, editProduct, ensureInfo, ensureServing, freshServing, pickVariant, putEntry, servingFor, useCounter, variants,
  type Entry, type MealKey, type Variant,
} from '../lib/counter';
import { draft, keepDraft } from '../lib/keep';
import { useApp } from '../state';
import { ahIdOf } from '../ui/ahmenu';
import { Btn } from '../ui/fx';
import { I } from '../ui/icons';
import { DraftNote, Unfold } from '../ui/motion';
import { NestPage, Sum } from '../ui/parts';
import { COL, MacroSplit, NAME } from '../ui/wheel';
import { AddVariant, Card, dName, dnum, draftOf, numsOf, ProductForm, SrcTag, usedIn } from './Products';

const fmtQ = (q: number) => (Math.round(q * 10) / 10).toString().replace('.', ',');
type F = 'kcal' | 'c' | 'p' | 'f';
const FS: F[] = ['kcal', 'c', 'p', 'f'];
/** What you typed and is not saved yet: the entry, and the product's own values. */
type Work = { e: Entry; ed: Partial<Record<F | 'serving', string>>; g?: string };

export function ProductPage({ day, meal, entry, back, onBack, onDone }: { day: string; meal: MealKey; entry: Entry; back: string; onBack: () => void; onDone: () => void }) {
  const { say } = useApp();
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
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const page = useRef<HTMLDivElement>(null);

  const v = pickVariant(k, e.variants[k]);
  const none = v.source === 'none';
  useEffect(() => void ensureServing(v.key), [v.key]);
  const others = variants(k).filter((x) => x.key !== v.key);
  const was = (f: F | 'serving') => { const n = f === 'serving' ? servingFor(k, v) : v[f]; return n == null ? '' : fmtQ(n); };
  const val = (f: F | 'serving') => ed[f] ?? was(f);
  const changed = FS.some((f) => ed[f] != null && dnum(ed[f]!) !== dnum(was(f)));
  const servingNew = ed.serving != null && ed.serving !== was('serving');
  const setF = (f: F | 'serving', x: string) => setW((y) => ({ ...y, ed: { ...y.ed, [f]: x } }));
  const errOf = (f: F) => (val(f).trim() === '' ? 'Vul in, 0 mag' : !(dnum(val(f)) >= 0) ? 'Gebruik een getal, zoals 12,5' : dnum(val(f)) > (f === 'kcal' ? 900 : 100) ? `Kan niet meer zijn dan ${f === 'kcal' ? '900 kcal' : '100 g'} per 100 g` : '');
  const servErr = val('serving').trim() === '' ? (servingNew ? 'Vul in hoeveel 1 portie weegt' : '') : dnum(val('serving')) > 0 && dnum(val('serving')) <= 2000 ? '' : 'Gebruik een getal tot 2000';
  const bad = FS.some(errOf);
  // Energy must cover the macros, with a little slack for label rounding (the server checks the same).
  const least = Math.round(4 * dnum(val('c')) + 4 * dnum(val('p')) + 9 * dnum(val('f')));
  const low = changed && !bad && least > dnum(val('kcal')) + Math.max(5, dnum(val('kcal')) * 0.05);

  const g = w.g ?? fmtQ(e.grams ?? 0);
  const gErr = g.trim() === '' ? 'Vul een hoeveelheid in, 0 mag' : !(dnum(g) >= 0) ? 'Gebruik een getal, zoals 150' : '';
  const grams = gErr ? 0 : dnum(g);
  const setG = (x: string) => setW((y) => ({ ...y, g: x, e: dnum(x) >= 0 ? { ...y.e, grams: dnum(x) } : y.e }));
  const serving = servErr ? 0 : dnum(val('serving')) || 0;
  /** You eat the default serving here, so changing it changes this meal too. */
  const follows = useRef(false);
  const setServing = (x: string) => {
    setF('serving', x);
    if (follows.current && dnum(x) > 0 && dnum(x) <= 2000) setG(x);
  };
  const per = (f: F) => ((errOf(f) ? 0 : dnum(val(f))) * grams) / 100;
  const m = { kcal: per('kcal'), c: per('c'), p: per('p'), f: per('f') };

  const pick = (key: string) => {
    const sv = freshServing(key);
    setSearch(false);
    setMore(false);
    setW((y) => ({ e: { ...y.e, variants: { [k]: key }, ...(sv ? { grams: sv } : {}) }, ed: {}, g: sv ? undefined : y.g }));
    page.current?.closest('.content')?.scrollTo({ top: 0 });
  };
  const note2 = useMemo(() => usedIn(k, v.key, e.id, label), [k, v.key, c.days, c.own]); // eslint-disable-line react-hooks/exhaustive-deps
  const brandOf = (x: Variant, b = x.brand) => b || (x.source === 'ah' ? 'AH' : null);
  /** Sugars and kinds of fat stay as they were, unless they no longer fit in the new carbs or fat. */
  const fit = () => {
    const x = v.more, fatOk = (x?.satfat ?? 0) + (x?.unsatfat ?? 0) <= dnum(val('f')) + 0.05;
    return { fiber: x?.fiber, sugar: (x?.sugar ?? 0) <= dnum(val('c')) ? x?.sugar : null, satfat: fatOk ? x?.satfat : null, unsatfat: fatOk ? x?.unsatfat : null };
  };
  /** NEVO entries are shared, so a change goes to a copy of your own database first. */
  const ownKey = async () => (v.key.startsWith('n:') ? adoptVariant(k, label, v) : v.key);
  const save = async () => {
    if (busy) return;
    let key = v.key;
    if (changed || servingNew) {
      setBusy(true);
      try {
        key = await ownKey();
        await editProduct(k, key, {
          ...(changed ? { title: v.name || label, brand: brandOf(v), unit: v.unit, ...fit(), kcal: dnum(val('kcal')), c: dnum(val('c')), p: dnum(val('p')), f: dnum(val('f')) } : {}),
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
    say(changed ? `${dName(v)} aangepast` : 'Opgeslagen; volgende keer gebruiken we dit weer', changed || servingNew ? undefined : { run: () => (prev ? putEntry(day, meal, prev, false) : dropEntry(day, meal, e.id)) });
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
  const row = (f: F) => (
    <div key={f} className={`pr-r ${errOf(f) ? 'bad' : ''}`}>
      <label htmlFor={`pr-${f}`}>{f !== 'kcal' && <i style={{ background: COL[f] }} />}{f === 'kcal' ? 'Calorieën' : NAME[f]}</label>
      <span className="es-amt"><input id={`pr-${f}`} inputMode="decimal" autoComplete="off" value={val(f)} aria-invalid={!!errOf(f)} aria-describedby={`pr-e-${f}`} onChange={(ev) => setF(f, ev.target.value)} /><span>{f === 'kcal' ? 'kcal' : 'g'}</span></span>
      {errOf(f) && <span id={`pr-e-${f}`} className="field-msg err">{errOf(f)}</span>}
    </div>
  );
  return (
    <NestPage back={back} onBack={onBack} title={label} className="entry-page product-page"
      top={none ? undefined : <Sum m={m} label={gErr ? '' : `${fmtQ(grams)} g`} />}
      foot={none ? undefined : <>
        <Btn variant="ghost" onClick={() => (keepDraft(dk, undefined), onBack())}>Annuleren</Btn>
        <Btn variant="primary" icon="check" full disabled={busy || bad || low || !!servErr || !!gErr} onClick={() => void save()}>Wijzigingen bewaren</Btn>
      </>}>
      <div className="ep-cols" ref={page}>
        {note && <DraftNote onReset={() => { setNote(false); setW({ e: entry, ed: {} }); }} />}
        {none ? (
          <button type="button" className="pr-none" aria-expanded={search} onClick={openSearch}>
            <span className="pr-plus"><I n="plus" s={22} w={2.4} /></span>
            <span><b>Nog geen product gekozen of gemaakt</b><small>Zoek een product of maak er zelf een aan</small></span>
          </button>
        ) : more ? (
          <ProductForm key={v.key} heading={<>{dName(v)} aanpassen</>} note={note2} initial={{ ...draftOf(v, servingFor(k, v)), ...ed }} grams={grams} submitLabel="Waarden bewaren" editing autoFocus="name" onCancel={() => setMore(false)}
            onSubmit={async (d) => {
              const key = await ownKey();
              await editProduct(k, key, { title: d.name.trim(), brand: brandOf(v, d.brand.trim()), unit: v.unit, ...numsOf(d) });
              say(`${d.name.trim()} aangepast`);
              setW((y) => ({ ...y, e: { ...y.e, variants: { [k]: key } }, ed: {} }));
              setMore(false);
            }} />
        ) : (
          <section className="pr" aria-label="Product">
            <div className="pr-h" data-ah={ahIdOf(v.key) ?? undefined}>
              <h2>{dName(v)}</h2>
              <p><SrcTag src={v.source} edited={v.edited || changed} k={v.key} /></p>
            </div>
            <div className={`pr-r pr-serv ${servErr ? 'bad' : ''}`}>
              <label htmlFor="pr-serving">Standaardportie</label>
              <span className="es-amt"><input id="pr-serving" inputMode="decimal" autoComplete="off" value={val('serving')} placeholder="–" aria-invalid={!!servErr} onFocus={() => (follows.current = serving > 0 && grams === serving)} onChange={(ev) => setServing(ev.target.value)} /><span>g</span></span>
              {servErr && <span className="field-msg err">{servErr}</span>}
            </div>
            <p className="pr-per"><span><b>Voedingswaarden</b> per 100 {v.unit}</span><MacroSplit c={dnum(val('c')) || 0} p={dnum(val('p')) || 0} f={dnum(val('f')) || 0} /></p>
            {FS.map(row)}
            {low && <p className="field-msg err pr-low" role="alert">Deze macro's zijn samen al {least} kcal. <button type="button" className="link" onClick={() => setF('kcal', String(least))}>Maak er {least} kcal van</button></p>}
            {changed && note2 && <p className="field-msg warn">{note2}</p>}
            <button type="button" className="link pr-more" onClick={() => setMore(true)}>Naam, suikers en vezels aanpassen</button>
          </section>
        )}
        {none ? <Unfold open={search}>{find}</Unfold> : (
          <>
            <button type="button" className="pr-alt" aria-expanded={search} onClick={openSearch}><I n="search" s={18} w={2.2} /><span><b>Product niet correct?</b> Zoek een alternatief of maak een nieuw product zelf aan.</span></button>
            <Unfold open={search}>{find}</Unfold>
            <section className="pr pr-amt">
              <div className={`pr-r ${gErr ? 'bad' : ''}`}>
                <label htmlFor="pr-g">Hoeveelheid deze keer</label>
                <span className="es-amt"><input id="pr-g" inputMode="decimal" autoComplete="off" value={g} aria-invalid={!!gErr} onChange={(ev) => setG(ev.target.value)} /><span>g</span></span>
                {gErr && <span className="field-msg err">{gErr}</span>}
              </div>
              {serving > 0 && (
                <div className="es-serv" role="group" aria-label="Porties">
                  <button type="button" className="chip" aria-pressed={grams === serving} onClick={() => setG(fmtQ(serving))}>1 portie · {fmtQ(serving)} g</button>
                  <button type="button" className="chip" aria-label={`Kwart portie erbij, ${fmtQ(serving / 4)} g`} onClick={() => setG(fmtQ(grams + serving / 4))}>+25%</button>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </NestPage>
  );
}
