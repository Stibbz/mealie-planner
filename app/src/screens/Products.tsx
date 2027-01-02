// Products: the product pick on the entry page (current product, similar alternatives, a search
// at Albert Heijn and in your own database, or a new product), the same search for
// loose products and recipe ingredients, and the one form for making or changing a product.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  addProduct, adoptVariant, editProduct, ensureInfo, foodEntry, entryMacros, isBarcode, isOffKey, isOwn, lookupBarcode, moreOf, noValues, pickVariant, searchAh, searchOwn, servingFor, useCounter, usesOf, variants, vLabel,
  type AhHit, type BarcodeHit, type OffHit, type Variant,
} from '../lib/counter';
import { farApart, matchIngredient } from '../lib/ingmatch';
import { askName } from '../lib/piece';
import { fuzzy } from '../lib/search';
import { useApp } from '../state';
import { FormBar, Unfold } from '../ui/motion';
import { useUi } from '../ui/ctx';
import { Btn, reduced, SwipeRow } from '../ui/fx';
import { ahIdOf } from '../ui/ahmenu';
import { I, type IconName } from '../ui/icons';
import { Kcal, MacroLine } from '../ui/wheel';
import { Photo, underSum } from '../ui/parts';
import type { Recipe } from '../lib/model';
import { canScan, Scanner } from '../ui/scanner';

/** One wording everywhere for what counts as 0 because its values are unknown; short, so it fits on one row (Chad). */
export const MISSING = 'Waarden ontbreken';
const kc = (n: number) => Math.round(n).toLocaleString('nl-NL');
const fmtQ = (q: number) => (Math.round(q * 10) / 10).toString().replace('.', ',');

export const SRC_TAG: Record<string, string> = { ah: 'Albert Heijn', nevo: 'NEVO', manual: 'Zelfgemaakt', yazio: 'Yazio', off: 'Open Food Facts' };
/**
 * Where a product's values come from, as a small tag next to its name; a hand-edited AH product also says Aangepast.
 * A product saved from Open Food Facts is stored as your own; its key (or ref) says where it came from.
 */
export const SrcTag = ({ src, edited, k }: { src: string; edited?: boolean; k?: string | null }) => {
  const s = src === 'manual' && isOffKey(k) ? 'off' : src;
  return (
  <>
    <span className={`src-tag src-${s}`}>{SRC_TAG[s] ?? s}</span>
    {edited && s !== 'manual' && <span className="src-tag src-edited">Aangepast</span>}
  </>
  );
};
/** Name without the source, which the tag already shows. */
export const dName = (x: Variant) => vLabel(x);
type Mac = { kcal: number; c: number; p: number; f: number };
const per = (x: Mac, g: number): Mac => ({ kcal: (x.kcal * g) / 100, c: (x.c * g) / 100, p: (x.p * g) / 100, f: (x.f * g) / 100 });

/**
 * What every product and recipe looks like in a list: the name with kcal against the right edge,
 * under it short facts on the left and the grams of the macros above their bar on the right.
 * `thumb` is a recipe's picture (`Thumb`); `room` keeps space for a button;
 * `ah` is the AH product number, which gives it the hold menu (ui/ahmenu.tsx).
 */
export const Card = ({ title, left, m, icon, room, ah, thumb }: { title: ReactNode; left?: ReactNode; m: Mac | null; icon?: IconName; room?: boolean; ah?: string | null; thumb?: ReactNode }) => (
  <span className="card" data-ah={ah ?? undefined}>
    {thumb}
    <span className="card-m">
      <span className="card-h"><span className="card-t">{title}</span><Kcal n={m?.kcal} /></span>
      <span className="card-b">
        <span className="card-l">{left}</span>
        {m && <MacroLine m={m} noKcal />}
      </span>
    </span>
    {room && <span className="card-room" />}
    {icon && <I n={icon} s={16} w={2.4} />}
  </span>
);
/** The drawn or real picture in front of a row: only recipes have one, so they never look like a product.
 *  The M in its corner says it comes from Mealie; without one it is your own. */
export const Thumb = ({ r }: { r: Recipe }) => (
  <span className="card-p"><Photo r={r} h={44} />{!isOwn(r) && <span className="from-m" title="Uit Mealie"><span aria-hidden="true">M</span><span className="sr">Uit Mealie</span></span>}</span>
);

/** Changing values changes the product itself, so say where else it counts. Amounts stay per meal. */
export function usedIn(k: string, key: string, entryId: string, label: string) {
  const u = usesOf(k, key, entryId);
  const parts = [u.meals && `${u.meals} ${u.meals === 1 ? 'andere maaltijd' : 'andere maaltijden'}`, u.recipes && `${u.recipes} ${u.recipes === 1 ? 'recept' : 'recepten'} met ${label.toLowerCase()}`].filter(Boolean);
  return parts.length ? <>Ook in gebruik in {parts.join(' en ')}. Nieuwe waarden gelden daar ook; de hoeveelheden blijven per maaltijd.</> : undefined;
}

export function VariantPick({ k, label, entryId, value, grams, open, onOpen, onPick }: {
  k: string; label: string; entryId: string; value: string | undefined; grams: number; open: boolean; onOpen: (o: boolean) => void; onPick: (key: string) => void;
}) {
  const { say } = useApp();
  const c = useCounter();
  const [editing, setEditing] = useState<string | null>(null);
  useEffect(() => {
    if (!open) setEditing(null);
  }, [open]);
  const vs = variants(k);
  const v = pickVariant(k, value);
  const others = vs.filter((x) => x.key !== v.key);
  const canOpen = c.products;
  // Products in the database and NEVO entries (which get their own copy first) can be changed.
  const canEdit = (x: Variant) => x.source !== 'none' && !x.gone && (/^\d+:/.test(x.key) || x.key.startsWith('n:'));
  const empty = v.source === 'none' && noValues(k);
  const row = (x: Variant, icon?: IconName) => x.source === 'none' && empty ? (
    <span className="noval"><I n="info" s={18} w={2.4} /><span><b>{MISSING}</b><small>Telt nu als 0 kcal</small></span>{canOpen && <em>{open ? 'Sluiten' : 'Invullen'}</em>}</span>
  ) : (
    <Card ah={ahIdOf(x.key)} title={x.source === 'none' ? 'Nog geen product' : <>{dName(x)}{x.fav && <I n="heart" s={13} w={2.4} />}</>} icon={icon} room={open && canEdit(x)}
      left={x.source === 'none' ? 'Telt als 0. Zoek of maak een product.' : <SrcTag src={x.source} edited={x.edited} k={x.key} />} m={x.kcal > 0 ? per(x, grams) : null} />
  );
  const id = `vp-${k.replace(/[^\w-]/g, '_')}`;
  const usedNote = (x: Variant) => usedIn(k, x.key, entryId, label);
  const editForm = (x: Variant) => (
    <ProductForm key={x.key} heading={<>{dName(x)} aanpassen</>} note={usedNote(x)} initial={draftOf(x, servingFor(k, x))} grams={grams} submitLabel="Waarden bewaren" editing autoFocus="name"
      onCancel={() => setEditing(null)}
      onSubmit={async (d) => {
        const key = x.key.startsWith('n:') ? await adoptVariant(k, label, x) : x.key;
        await editProduct(k, key, { title: d.name.trim(), brand: d.brand.trim() || (x.source === 'ah' ? 'AH' : null), unit: x.unit, ...numsOf(d) });
        const u = usesOf(k, key, entryId);
        say(u.meals || u.recipes ? `${d.name.trim()} aangepast, ook in de andere maaltijden en recepten` : `${d.name.trim()} aangepast`);
        if (key !== x.key) onPick(key);
        setEditing(null);
      }} />
  );
  const editBtn = (x: Variant) =>
    open && canEdit(x) && (
      <button type="button" className="vedit" aria-label={`${dName(x)} aanpassen`} title="Aanpassen" onClick={() => setEditing(x.key)}><I n="pencil" s={16} w={2.2} /></button>
    );
  return (
    <div className={`vpick ${open ? 'open' : ''} ${empty ? 'is-empty' : ''}`}>
      <div className="vcur-wrap">
        <button type="button" className="mrow vcur" disabled={!canOpen} aria-expanded={open} aria-controls={id}
          aria-label={empty ? `${label} heeft nog geen voedingswaarden en telt als 0. ${open ? 'Inklappen' : 'Waarden invullen'}` : `Gekozen voor ${label.toLowerCase()}: ${vLabel(v)}. ${open ? 'Inklappen' : 'Alternatief kiezen'}`} onClick={() => onOpen(!open)}>
          {row(v, canOpen ? 'chevronDown' : undefined)}
        </button>
        {editing !== v.key && editBtn(v)}
      </div>
      {canOpen && (
        <div className="vdrop" id={id} aria-hidden={!open}>
          <div><div className="vdrop-in">
            {editing === v.key && editForm(v)}
            {open && <AddVariant k={k} label={label} have={vs.map((x) => x.key)} grams={grams} onAdded={(key) => (onPick(key), onOpen(false))} />}
            {others.length > 0 && (
              <>
                <p className="vdrop-h">Soortgelijke alternatieven</p>
                <ul>
                  {others.map((x) => (
                    <li key={x.key} className="valt">
                      {editing === x.key ? editForm(x) : (
                        <>
                          <button type="button" className="mrow" tabIndex={open ? 0 : -1} onClick={() => (onPick(x.key), onOpen(false))}>{row(x)}</button>
                          {editBtn(x)}
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div></div>
        </div>
      )}
    </div>
  );
}

// ---------- the product form ----------

type NumF = 'kcal' | 'c' | 'p' | 'f' | 'sugar' | 'fiber' | 'sat' | 'unsat';
/** gtin: the barcode the product was scanned with, saved along so the next scan finds it. */
export type Draft = { name: string; brand: string; serving: string; gtin?: string } & Record<NumF, string>;
const FIELD_L: Record<NumF, string> = { kcal: 'kcal', c: 'Koolhydraten', p: 'Eiwitten', f: 'Vetten', sugar: 'waarvan suikers', fiber: 'Vezels', sat: 'waarvan verzadigd', unsat: 'waarvan onverzadigd' };
/** Columns of the form: each macro with the values that belong to it right underneath. */
const COLS: NumF[][] = [['kcal', 'fiber'], ['c', 'sugar'], ['p'], ['f', 'sat', 'unsat']];
export const dnum = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.')));
const s1 = (n: number | null | undefined) => (n == null ? '' : fmtQ(n));
/** An empty form; a barcode typed or scanned in the search goes along as the barcode, not as the name. */
export const emptyDraft = (q: string, serving?: number | null): Draft => ({
  name: isBarcode(q) ? '' : q, brand: '', serving: serving ? fmtQ(serving) : '', ...(isBarcode(q) ? { gtin: q.trim() } : {}), kcal: '', c: '', p: '', f: '', sugar: '', fiber: '', sat: '', unsat: '',
});

/**
 * The values of a product per 100 g, from the label. Values we fill in for you
 * (carbs from sugars, fat from its two kinds, kcal from the macros) are marked and
 * never overwrite what you typed. kcal must fit the macros: carbs and protein give
 * 4 kcal per gram, fat 9.
 */
export function ProductForm({ heading, note, initial, grams, submitLabel, onSubmit, onCancel, autoFocus = 'kcal', editing = false, unit = 'g' }: {
  /** What the values are per 100 of. */
  unit?: 'g' | 'ml';
  /** Changing an existing product: its serving may stay unknown. */
  editing?: boolean;
  heading: React.ReactNode; note?: React.ReactNode; initial: Draft; grams: number; submitLabel: string; onSubmit: (d: Draft) => Promise<void>; onCancel: () => void; autoFocus?: 'kcal' | 'name';
}) {
  const { desktop } = useUi();
  const [draft, setDraft] = useState<Draft>(initial);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState('');
  const [adv, setAdv] = useState(() => !!(initial.sugar || initial.fiber || initial.sat || initial.unsat));
  const [auto, setAuto] = useState<Set<NumF>>(new Set());
  const first = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  // A form opened from a barcode has no name yet, so that is where you start.
  const focusName = autoFocus === 'name' || !initial.name.trim();
  useEffect(() => (focusName ? nameRef : first).current?.focus(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const setField = (f: NumF, v: string) => {
    const d = { ...draft, [f]: v };
    const au = new Set(auto);
    au.delete(f);
    const free = (x: NumF) => d[x].trim() === '' || au.has(x);
    const n = (x: NumF) => (Number.isFinite(dnum(d[x])) ? dnum(d[x]) : null);
    const derive = (x: NumF, val: number | null) => {
      if (!free(x)) return;
      if (val == null) {
        if (au.has(x)) {
          d[x] = '';
          au.delete(x);
        }
        return;
      }
      d[x] = fmtQ(Math.round(val * 10) / 10);
      au.add(x);
    };
    derive('c', n('sugar'));
    derive('f', n('sat') != null || n('unsat') != null ? (n('sat') ?? 0) + (n('unsat') ?? 0) : null);
    derive('kcal', n('c') != null && n('p') != null && n('f') != null ? Math.round(4 * n('c')! + 4 * n('p')! + 9 * n('f')!) : null);
    setAuto(au);
    setDraft(d);
  };
  const errOf = (d: Draft, f: keyof Draft) => {
    if (f === 'name') return d.name.trim() ? '' : 'Geef het een naam';
    if (f === 'brand' || f === 'gtin') return '';
    if (f === 'serving' && d.serving.trim() === '') return editing ? '' : 'Vul in hoeveel 1 portie weegt';
    if (f === 'serving') return dnum(d.serving) > 0 && dnum(d.serving) <= 2000 ? '' : 'Gebruik een getal tot 2000';
    const n = dnum(d[f]);
    const optional = f === 'sugar' || f === 'fiber' || f === 'sat' || f === 'unsat';
    if (d[f].trim() === '') return optional ? '' : 'Vul in, 0 mag';
    if (!Number.isFinite(n) || n < 0) return 'Gebruik een getal';
    if (n > (f === 'kcal' ? 900 : 100)) return `Hooguit ${f === 'kcal' ? '900' : '100 g'} per 100 ${unit}`;
    if (f === 'sugar' && Number.isFinite(dnum(d.c)) && n > dnum(d.c)) return `Hooguit ${fmtQ(dnum(d.c))} g, de koolhydraten`;
    const fats = (Number.isFinite(dnum(d.sat)) ? dnum(d.sat) : 0) + (Number.isFinite(dnum(d.unsat)) ? dnum(d.unsat) : 0);
    if ((f === 'sat' || f === 'unsat') && Number.isFinite(dnum(d.f)) && fats > dnum(d.f) + 0.05) return `Samen hooguit ${fmtQ(dnum(d.f))} g, het vet`;
    return '';
  };
  // Energy must cover the macros, with a little slack for label rounding (the server checks the same).
  const fromMacros = 4 * dnum(draft.c) + 4 * dnum(draft.p) + 9 * dnum(draft.f);
  const kcalLow = Number.isFinite(fromMacros) && Number.isFinite(dnum(draft.kcal)) && fromMacros > dnum(draft.kcal) + Math.max(5, dnum(draft.kcal) * 0.05);
  const bad = (['name', 'serving', 'kcal', 'c', 'p', 'f', 'sugar', 'fiber', 'sat', 'unsat'] as const).some((f) => errOf(draft, f)) || kcalLow;
  const submit = async () => {
    setTried(true);
    if (bad || busy) return;
    setBusy(true);
    setFail('');
    try {
      await onSubmit(draft);
    } catch {
      setFail('Opslaan lukte niet. Probeer het nog eens.');
      setBusy(false);
    }
  };
  return (
    <form className="vnew" onSubmit={(ev) => (ev.preventDefault(), void submit())} onKeyDown={(ev) => ev.key === 'Escape' && (ev.preventDefault(), ev.stopPropagation(), onCancel())} noValidate>
      <div className="vnew-h">{heading}{draft.gtin && <span className="meta">barcode {draft.gtin}</span>}</div>
      {note && <p className="field-msg warn vnew-note" role="note"><I n="info" s={14} w={2.4} /> {note}</p>}
      <div className="vnew-nb">
        <label className="vnew-name">
          <span>Naam</span>
          <input ref={nameRef} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-invalid={tried && !!errOf(draft, 'name')} />
        </label>
        <label>
          <span>Merk</span>
          <input value={draft.brand} placeholder="optioneel" onChange={(e) => setDraft({ ...draft, brand: e.target.value })} />
        </label>
      </div>
      <label className={`vnew-serv ${(tried || draft.serving) && errOf(draft, 'serving') ? 'bad' : ''}`}>
        <span>Standaardportie</span>
        <span className="vnew-in"><input inputMode="decimal" value={draft.serving} placeholder="60" aria-invalid={tried && !!errOf(draft, 'serving')} onChange={(e) => setDraft({ ...draft, serving: e.target.value })} /><small>g</small></span>
        {(tried || draft.serving) && errOf(draft, 'serving') && <span className="field-msg err">{errOf(draft, 'serving')}</span>}
      </label>
      <p className="vnew-per"><b>Voedingswaarden</b> per 100 {unit}, van het etiket</p>
      <div className="vnew-g">
        {COLS.map((col) => (
          <div key={col[0]} className="vnew-col">
            {col.filter((_f, i) => i === 0 || adv).map((f, i) => {
              const main = i === 0;
              const err = (tried || draft[f] ? errOf(draft, f) : '') || (main && kcalLow ? ' ' : '');
              const child = !main && f !== 'fiber';
              return (
                <label key={f} className={`${err ? 'bad' : ''} ${child ? 'vnew-sub' : ''} ${auto.has(f) ? 'auto' : ''}`}>
                  <span>{FIELD_L[f]}{auto.has(f) && <em> · berekend</em>}</span>
                  <span className="vnew-in">
                    <input ref={f === 'kcal' ? first : undefined} inputMode="decimal" value={draft[f]} aria-invalid={!!err.trim()} placeholder={main ? '' : '–'}
                      onChange={(e) => setField(f, e.target.value)} />
                    <small>{f === 'kcal' ? 'kcal' : 'g'}</small>
                  </span>
                  <span className="field-msg err">{err}</span>
                </label>
              );
            })}
          </div>
        ))}
      </div>
      <button type="button" className="link vnew-adv" aria-expanded={adv} onClick={() => setAdv(!adv)}>
        <I n="chevronDown" s={14} w={2.4} /> {adv ? 'Minder waarden' : 'Meer waarden'} <span className="meta">suikers, vezels, soorten vet</span>
      </button>
      {kcalLow && (
        <p className="field-msg err vnew-x" role="alert">
          Dit klopt niet: {fmtQ(dnum(draft.c))} g koolhydraten, {fmtQ(dnum(draft.p))} g eiwitten en {fmtQ(dnum(draft.f))} g vetten zijn samen al {Math.round(fromMacros)} kcal, meer dan de {fmtQ(dnum(draft.kcal))} kcal die je invulde.
        </p>
      )}
      {fail && <p className="field-msg err" role="alert">{fail}</p>}
      <div className="vnew-f">
        <span className="meta">{bad ? 'Vul de waarden van het etiket in' : dnum(draft.serving) > 0 ? <>1 portie van {fmtQ(dnum(draft.serving))} g is <b>{kc((dnum(draft.kcal) * dnum(draft.serving)) / 100)}</b> kcal</> : <>{fmtQ(grams)} g is <b>{kc((dnum(draft.kcal) * grams) / 100)}</b> kcal</>}</span>
        <FormBar desktop={desktop}>
          <Btn variant="ghost" onClick={onCancel}>Annuleren</Btn>
          <Btn variant={desktop ? 'secondary' : 'primary'} full={!desktop} icon={busy ? undefined : 'check'} disabled={busy} onClick={() => void submit()}>{busy ? 'Opslaan…' : submitLabel}</Btn>
        </FormBar>
      </div>
      <button type="submit" hidden />
    </form>
  );
}

const numsOf = (d: Draft) => {
  const opt = (v: string) => (v.trim() === '' ? null : dnum(v));
  return { kcal: dnum(d.kcal), c: dnum(d.c), p: dnum(d.p), f: dnum(d.f), sugar: opt(d.sugar), fiber: opt(d.fiber), satfat: opt(d.sat), unsatfat: opt(d.unsat), gtin: d.gtin || null, ...(d.serving.trim() ? { serving_g: dnum(d.serving) } : {}) };
};
/** Draft filled with a product's current values, for changing it. */
export const draftOf = (v: Variant, serving = v.serving): Draft => ({
  name: v.name, serving: s1(serving || null), brand: v.brand && v.brand !== 'Eigen' ? v.brand : '', kcal: s1(v.kcal), c: s1(v.c), p: s1(v.p), f: s1(v.f),
  sugar: s1(v.more?.sugar), fiber: s1(v.more?.fiber), sat: s1(v.more?.satfat), unsat: s1(v.more?.unsatfat),
});
/** Draft of a database row as Voedingswaardes shows it. */
export const draftOfValues = (x: { name: string; brand: string | null; kcal: number | null; c: number | null; p: number | null; f: number | null; sugar?: number | null; fiber?: number | null; sat?: number | null; unsat?: number | null; serving?: number | null }): Draft => ({
  name: x.name, serving: s1(x.serving || null), brand: x.brand && x.brand !== 'Eigen' ? x.brand : '', kcal: s1(x.kcal), c: s1(x.c), p: s1(x.p), f: s1(x.f),
  sugar: s1(x.sugar), fiber: s1(x.fiber), sat: s1(x.sat), unsat: s1(x.unsat),
});
export { numsOf };

/** AH and your own database, debounced, for queries of 2+ letters ("ui", "ei"). The own database answers also when AH does not. */
export function useProductSearch(q: string, elsewhere: number) {
  const [ah, setAh] = useState<AhHit[] | null>(null);
  const [ahDown, setAhDown] = useState(false);
  const [own, setOwn] = useState<Variant[] | null>(null);
  /** You asked to look online too; holds until the search is cleared. */
  const [asked, setAsked] = useState(false);
  const term = q.trim().length >= 2 ? q.trim() : '';
  const online = !!term && (asked || (term.length >= 3 && own != null && !own.length && !elsewhere));
  useEffect(() => {
    setOwn(null);
    if (!term) return setAsked(false);
    let live = true;
    const t = setTimeout(() => void searchOwn(term).then((r) => live && setOwn(r.items)).catch(() => live && setOwn([])), 200);
    return () => ((live = false), clearTimeout(t));
  }, [term]);
  useEffect(() => {
    setAh(null);
    setAhDown(false);
    if (!online) return;
    let live = true;
    const t = setTimeout(() => void searchAh(term).then((r) => live && setAh(r.items)).catch(() => live && (setAh([]), setAhDown(true))), asked ? 200 : 0);
    return () => ((live = false), clearTimeout(t));
  }, [term, online]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ah, ahDown, own, online, ask: () => setAsked(true) };
}

/** Where results come from: your own database, or a shop or site online. */
export const FromHead = ({ online, children }: { online?: boolean; children: ReactNode }) => (
  <p className={`from ${online ? 'from-on' : ''}`}><I n={online ? 'globe' : 'db'} s={15} w={2.2} /><span>{children}</span></p>
);

/**
 * Search text. On a phone the field scrolls to the top so the results stay above the keyboard, and
 * the keyboard's search key only puts the keyboard away; on a computer Enter makes your own.
 */
export function SearchInput({ id, q, setQ, onEnter, placeholder }: { id: string; q: string; setQ: (v: string) => void; onEnter: () => void; placeholder: string }) {
  const { desktop } = useUi();
  const input = useRef<HTMLInputElement>(null);
  const toTop = () => setTimeout(() => {
    const el = input.current, pane = document.querySelector('.content');
    if (el && pane && document.activeElement === el) pane.scrollTo({ top: pane.scrollTop + el.getBoundingClientRect().top - pane.getBoundingClientRect().top - underSum(el), behavior: reduced() ? 'auto' : 'smooth' });
  }, 250);
  return (
    <>
      <input ref={input} id={id} value={q} onChange={(e) => setQ(e.target.value)} onFocus={desktop ? undefined : toTop} enterKeyHint="search" autoComplete="off" autoCorrect="off" placeholder={placeholder}
        onKeyDown={(ev) => {
          if (ev.key !== 'Enter') return;
          ev.preventDefault();
          if (!desktop) input.current?.blur();
          else if (q.trim()) onEnter();
        }} />
      {q && <button type="button" className="vadd-x" aria-label="Zoekveld leegmaken" onClick={() => (setQ(''), input.current?.focus())}><I n="x" s={16} w={2.4} /></button>}
    </>
  );
}

/** Make what you typed yourself: first under the search field, quieter than the results and set apart from them. */
export const MakeRow = ({ title, onClick }: { title: string; onClick: () => void }) => (
  <button type="button" className="make" onClick={onClick}><I n="plus" s={15} w={2.4} /><span>{title}</span></button>
);

/**
 * The search field used for products everywhere: a row to make your own and the results go below it.
 * The barcode button opens the camera under the field; a scanned code becomes the search, as if you
 * typed it.
 */
export function ProductSearchField({ id, q, setQ, onMake, making }: { id: string; q: string; setQ: (v: string) => void; onMake: () => void; making: boolean }) {
  const [scan, setScan] = useState(false);
  return (
    <>
      <div className="vadd-in">
        <I n="search" s={16} />
        <SearchInput id={id} q={q} setQ={setQ} onEnter={onMake} placeholder="Zoek een product" />
        {canScan() && (
          <button type="button" className={`vadd-scan ${scan ? 'on' : ''}`} aria-pressed={scan} aria-label={scan ? 'Scannen stoppen' : 'Barcode scannen'} title="Barcode scannen"
            onClick={() => setScan(!scan)}>
            <I n="barcode" s={18} w={2.2} />
          </button>
        )}
      </div>
      {scan && <Scanner onClose={() => setScan(false)} onCode={(code) => (setScan(false), setQ(code))} />}
      {q.trim() && !making && !isBarcode(q) && <MakeRow title={`“${q.trim()}” zelf maken`} onClick={onMake} />}
    </>
  );
}

/** One AH search result; the + adds it. */
export const AhRow = ({ p, grams, busy, disabled, onAdd }: { p: AhHit; grams: number; busy: boolean; disabled?: boolean; onAdd: () => void }) => (
  <button type="button" className="mrow" disabled={!p.has_nutrition || busy || disabled} onClick={onAdd}>
    <Card ah={String(p.id)} title={p.title} icon={p.has_nutrition ? 'plus' : undefined} m={p.has_nutrition ? per({ kcal: p.kcal ?? 0, c: p.carb ?? 0, p: p.protein ?? 0, f: p.fat ?? 0 }, grams) : null}
      left={busy ? 'Toevoegen…' : p.has_nutrition ? <><SrcTag src="ah" />{p.own ? <span className="in-db"><I n="db" s={13} w={2.4} />Al in je database</span> : p.serving_g ? `portie ${fmtQ(p.serving_g)} g` : null}</> : 'Geen voedingswaarden op ah.nl'} />
  </button>
);
/** One product from your own database (another food's product, or NEVO). */
const OwnRow = ({ v, grams, busy, disabled, onAdd }: { v: Variant; grams: number; busy: boolean; disabled?: boolean; onAdd: () => void }) => (
  <button type="button" className="mrow" disabled={busy || disabled} onClick={onAdd}>
    <Card ah={ahIdOf(v.key)} title={vLabel(v)} left={busy ? 'Kiezen…' : <SrcTag src={v.source} edited={v.edited} k={v.key} />} icon="plus" m={per(v, grams)} />
  </button>
);

const ahInput = (p: AhHit) => ({
  kind: 'ah' as const, title: p.title, brand: p.brand ?? 'AH', ah_id: p.id, sales_unit_size: p.sales_unit_size, gtin: p.gtin ?? null, serving_g: p.serving_g ?? null,
  kcal: p.kcal ?? 0, c: p.carb ?? 0, p: p.protein ?? 0, f: p.fat ?? 0, sugar: p.sugar ?? null, fiber: p.fiber ?? null, satfat: p.satfat ?? null, unit: p.basis_unit === 'ml' ? 'ml' : 'g',
});

const offInput = (p: OffHit) => ({
  kind: 'off' as const, title: p.title, brand: p.brand, gtin: p.gtin, sales_unit_size: p.sales_unit_size,
  kcal: p.kcal ?? 0, c: p.carb ?? 0, p: p.protein ?? 0, f: p.fat ?? 0, sugar: p.sugar, fiber: p.fiber, satfat: p.satfat, unit: p.basis_unit,
});

/** The Open Food Facts product for a barcode; the + adds it, or without values it opens the form. */
const OffRow = ({ p, grams, busy, disabled, onAdd }: { p: OffHit; grams: number; busy: boolean; disabled?: boolean; onAdd: () => void }) => (
  <button type="button" className="mrow" disabled={busy || disabled} onClick={onAdd}>
    <Card title={`${p.brand && !p.title.toLowerCase().includes(p.brand.toLowerCase()) ? `${p.brand} ` : ''}${p.title}`} icon={p.has_nutrition ? 'plus' : 'pencil'}
      left={busy ? 'Toevoegen…' : <SrcTag src="off" />} m={p.has_nutrition ? per({ kcal: p.kcal ?? 0, c: p.carb ?? 0, p: p.protein ?? 0, f: p.fat ?? 0 }, grams) : null} />
  </button>
);

/** What the numbers in a list of results are for. */
const forG = (g: number) => (g > 0 ? `, per ${fmtQ(Math.round(g))} g` : '');

/** A question about the product you tapped, which stands right under it. `cancel`: you tapped something else. */
type Ask = { body: ReactNode; cancel: () => void };
/** Adding a product from a list: one at a time, and its question unfolds under its row. Tapping the row again closes that. */
function useAdding(ask?: Ask | null) {
  const { say } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const run = (id: string, f: () => Promise<void>) => async () => {
    ask?.cancel();
    if (ask && busy === id) return;
    setBusy(id);
    try {
      await f();
    } catch {
      say('Dit product kon niet worden toegevoegd');
    } finally {
      setBusy((b) => (b === id ? null : b));
    }
  };
  /** `busy`: this row is being added; `wait`: no row can be tapped now. */
  return { busy: ask ? null : busy, wait: busy != null && !ask, run, below: (id: string) => <Unfold open={!!ask && busy === id}>{ask?.body}</Unfold> };
}

type Handlers = { ask?: Ask | null;  onAh: (p: AhHit) => Promise<void>; onOwn: (v: Variant) => Promise<void>; onOff: (p: OffHit) => Promise<void>; onDraft: (d: Draft) => void };

/**
 * Results for a barcode. ah.nl is the most trusted source, so an AH product with this barcode is the
 * answer. Without one: AH products that look like it, then what other sources have. Found nowhere: make
 * it yourself. The barcode is saved with whatever you pick, so the next scan finds it at once.
 */
function BarcodeResults({ ean, grams, have, onAh, onOwn, onOff, onDraft, ask }: { ean: string; grams: number; have: string[] } & Handlers) {
  const [r, setR] = useState<BarcodeHit | null>(null);
  const [fail, setFail] = useState(false);
  const { busy, wait, run, below } = useAdding(ask);
  useEffect(() => {
    let live = true;
    setR(null);
    setFail(false);
    lookupBarcode(ean).then((x) => live && setR(x)).catch(() => live && setFail(true));
    return () => void (live = false);
  }, [ean]);
  if (fail) return <span className="field-msg warn">Opzoeken lukte niet. <button type="button" className="link" onClick={() => onDraft(emptyDraft(ean))}>Zelf maken</button></span>;
  if (!r) return <span className="field-msg">Barcode {ean} opzoeken bij Albert Heijn…</span>;
  const already = r.own.filter((v) => have.includes(v.key));
  const own = r.own.filter((v) => !have.includes(v.key));
  const fresh = (l: AhHit[]) => l.filter((p) => !have.some((h) => h.endsWith(`:ah:${p.id}`)));
  const [ah, like] = [fresh(r.ah), fresh(r.ahLike)];
  // Saved from Open Food Facts before: the same product there would only add a copy.
  const off = r.own.length ? null : r.off;
  const down = [r.ahDown && 'Albert Heijn', r.offDown && 'Open Food Facts'].filter(Boolean).join(' en ');
  const nothing = !r.own.length && !off && !ah.length && !like.length;
  const list = (h: string, rows: ReactNode, online = true) => (
    <div className={online ? 'online' : undefined}>
      <FromHead online={online}>{h}{forG(grams)}</FromHead>
      <ul className="vadd-l">{rows}</ul>
    </div>
  );
  const ahRows = (l: AhHit[], gtin?: string) => l.map((p) => (
    <li key={`ah${p.id}`}><AhRow p={p} grams={grams} busy={busy === `ah${p.id}`} disabled={wait} onAdd={run(`ah${p.id}`, () => onAh(gtin ? { ...p, gtin } : p))} />{below(`ah${p.id}`)}</li>
  ));
  const ownRows = (l: Variant[]) => l.map((v) => (
    <li key={v.key}><OwnRow v={v} grams={grams} busy={busy === v.key} disabled={wait} onAdd={run(v.key, () => onOwn(v))} />{below(v.key)}</li>
  ));
  return (
    <>
      {already.length > 0 && !own.length && <span className="field-msg">{vLabel(already[0])} met deze barcode staat hier al.</span>}
      {nothing ? (
        <span className="field-msg warn">
          Barcode {ean} is {down ? `niet gevonden (${down} niet bereikbaar)` : 'nergens gevonden'}.{' '}
          <button type="button" className="link" onClick={() => onDraft(emptyDraft(ean))}>Zelf maken</button>; de barcode gaat mee, dan vind je het de volgende keer meteen.
        </span>
      ) : r.ahDown && !ah.length && <span className="field-msg warn">Albert Heijn is nu niet bereikbaar; dit komt uit een andere bron.</span>}
      {ah.length > 0 && list('Online, bij Albert Heijn', ahRows(ah, ean))}
      {like.length > 0 && list('Lijkt erop, online bij Albert Heijn', ahRows(like, ean))}
      {own.length > 0 && list('In je database', ownRows(own), false)}
      {off && list(like.length ? 'Niet bij AH? Dit zegt Open Food Facts online' : 'Online, bij Open Food Facts', (
        <li><OffRow p={off} grams={grams} busy={busy === 'off'} disabled={wait}
          onAdd={off.has_nutrition ? run('off', () => onOff(off)) : () => onDraft({ ...emptyDraft(ean), name: off.named ? off.title : '', brand: off.brand ?? '' })} />{below('off')}</li>
      ))}
      {off && !off.has_nutrition && <span className="field-msg">Nog zonder voedingswaarden. Tik erop en vul ze in van het etiket.</span>}
      {r.dbLike.length > 0 && list('Lijkt erop in je database', ownRows(r.dbLike.filter((v) => !have.includes(v.key))), false)}
    </>
  );
}

/**
 * Results of a product search. What is in your own database comes first and by itself; looking online
 * is a choice (Chad), made with the button below it. Only when you have nothing yourself it looks online
 * at once. `above`: how many of your own products are listed above this. A barcode is looked up as a barcode.
 */
function Results(props: { q: string; grams: number; have: string[]; above?: number } & Handlers) {
  if (isBarcode(props.q)) return <BarcodeResults ean={props.q.trim()} {...props} />;
  return <TextResults {...props} />;
}
function TextResults({ q, grams, have, above = 0, onAh, onOwn, ask: question }: { q: string; grams: number; have: string[]; above?: number } & Handlers) {
  const { ah, ahDown, own, online, ask } = useProductSearch(q, above);
  const { busy, wait, run, below } = useAdding(question);
  const ownList = (own ?? []).filter((v) => !have.includes(v.key));
  const mine = [...have, ...(own ?? []).map((v) => v.key)];
  const ahList = (ah ?? []).filter((p) => !mine.some((h) => h.endsWith(`:ah:${p.id}`)));
  if (q.trim().length < 2) return q.trim() ? <span className="field-msg">Typ minstens 2 letters om te zoeken.</span> : null;
  return (
    <>
      {!own && !above && <span className="field-msg">Zoeken in je database…</span>}
      {own && !ownList.length && !above && <FromHead>{own.length ? 'Wat je hiervan hebt, staat al in de lijst' : 'Niet in je database'}</FromHead>}
      {ownList.length > 0 && (
        <>
          <FromHead>{above ? 'Meer in je database' : 'In je database'}{forG(grams)}</FromHead>
          <ul className="vadd-l">
            {ownList.map((v) => (
              <li key={v.key}><OwnRow v={v} grams={grams} busy={busy === v.key} disabled={wait} onAdd={run(v.key, () => onOwn(v))} />{below(v.key)}</li>
            ))}
          </ul>
        </>
      )}
      {own && !online && <button type="button" className="go-on" onClick={ask}><I n="globe" s={16} w={2.2} /> Zoek online bij Albert Heijn</button>}
      {online && (
        <div className="online">
          <FromHead online>Online, bij Albert Heijn{ahList.length > 0 && forG(grams)}</FromHead>
          {!ah ? <span className="field-msg">Zoeken…</span>
            : ahDown ? <span className="field-msg warn">Albert Heijn is nu niet bereikbaar.</span>
            : !ahList.length && <span className="field-msg">{ah.length ? 'Niets dat je nog niet hebt.' : `Niets gevonden voor “${q.trim()}”.`}</span>}
          <ul className="vadd-l">
            {ahList.map((p) => (
              <li key={`ah${p.id}`}><AhRow p={p} grams={grams} busy={busy === `ah${p.id}`} disabled={wait} onAdd={run(`ah${p.id}`, () => onAh(p))} />{below(`ah${p.id}`)}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/**
 * Search for another product, or make one of your own. Your own product needs its values per 100 g
 * before it can count, so that unfolds the form with the name filled in.
 */
export function AddVariant({ k, label, have, grams, onAdded }: { k: string; label: string; have: string[]; grams: number; onAdded: (key: string) => void }) {
  const { say } = useApp();
  // Without any product yet its own name is the best first search.
  const [q, setQ] = useState(have.length ? '' : label);
  const [draft, setDraft] = useState<Draft | null>(null);
  const where = label.toLowerCase();
  const hid = `va-${k.replace(/[^\w-]/g, '_')}`;
  return (
    <div className="vadd">
      <label className="vdrop-h" htmlFor={hid}>{have.length ? 'Zoek een ander product' : 'Zoek het product of maak het zelf'}</label>
      <ProductSearchField id={hid} q={q} setQ={(v) => (setQ(v), setDraft(null))} onMake={() => setDraft(emptyDraft(q.trim(), servingFor(k)))} making={!!draft} />
      {draft ? (
        <ProductForm heading={<>Nieuw product bij {where}</>} initial={draft} grams={grams} submitLabel="Product toevoegen" onCancel={() => setDraft(null)}
          onSubmit={async (d) => {
            const key = await addProduct({ k, label, kind: 'manual', title: d.name.trim(), brand: d.brand.trim() || null, unit: 'g', ...numsOf(d) });
            say(`${d.name.trim()} staat nu bij ${where} in je database`);
            onAdded(key);
          }} />
      ) : (
        <Results q={q} grams={grams} have={have} onDraft={(d) => setDraft({ ...d, serving: d.serving || s1(servingFor(k)) })}
          onOff={async (p) => {
            try {
              const key = await addProduct({ k, label, ...offInput(p) });
              say(`${p.title} staat nu bij ${where} in je database`);
              onAdded(key);
            } catch {
              say(`${p.title} kon niet worden toegevoegd`);
            }
          }}
          onAh={async (p) => {
            try {
              const key = await addProduct({ k, label, ...ahInput(p) });
              say(`${p.title} staat nu bij ${where} in je database`);
              onAdded(key);
            } catch {
              say(`${p.title} kon niet worden toegevoegd`);
            }
          }}
          onOwn={async (v) => {
            try {
              const key = await adoptVariant(k, label, v);
              say(`${vLabel(v)} staat nu bij ${where}`);
              onAdded(key);
            } catch {
              say(`${vLabel(v)} kon niet worden gekozen`);
            }
          }} />
      )}
    </div>
  );
}

/** Add a product to a food from Voedingswaardes: the same search and the same form. */
export function AddToFood({ foodId, name, have, onDone }: { foodId: number; name: string; have: string[]; onDone: () => void }) {
  const { say } = useApp();
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const where = name.toLowerCase();
  const k = where;
  return (
    <div className="vadd">
      <div className="dsec-h"><h3><label htmlFor="vd-add">Zoek een product</label></h3><button type="button" className="link" onClick={onDone}>Annuleren</button></div>
      <ProductSearchField id="vd-add" q={q} setQ={(v) => (setQ(v), setDraft(null))} onMake={() => setDraft(emptyDraft(q.trim()))} making={!!draft} />
      {draft ? (
        <ProductForm heading={<>Nieuw product bij {where}</>} initial={draft} grams={100} submitLabel="Product toevoegen" onCancel={() => setDraft(null)}
          onSubmit={async (d) => {
            await addProduct({ k, label: name, food_id: foodId, kind: 'manual', title: d.name.trim(), brand: d.brand.trim() || null, unit: 'g', ...numsOf(d) });
            say(`${d.name.trim()} staat nu bij ${where} in je database`);
            onDone();
          }} />
      ) : (
        <Results q={q} grams={100} have={have} onDraft={setDraft}
          onOff={async (p) => {
            await addProduct({ k, label: name, food_id: foodId, ...offInput(p) });
            say(`${p.title} staat nu bij ${where} in je database`);
            onDone();
          }}
          onAh={async (p) => {
            await addProduct({ k, label: name, food_id: foodId, ...ahInput(p) });
            say(`${p.title} staat nu bij ${where} in je database`);
            onDone();
          }}
          onOwn={async (v) => {
            await addProduct({ k, label: name, food_id: foodId, kind: v.key.startsWith('n:') ? 'nevo' : v.source === 'ah' ? 'ah' : isOffKey(v.key) && v.gtin ? 'off' : 'manual', nevo: v.key.startsWith('n:') ? v.key.slice(2) : undefined,
              title: v.name, brand: v.brand, gtin: v.gtin ?? null, kcal: v.kcal, c: v.c, p: v.p, f: v.f, unit: v.unit, ...moreOf(v), ah_id: v.source === 'ah' ? Number(v.key.split(':')[2]) : undefined, serving_g: v.serving ?? undefined });
            say(`${vLabel(v)} staat nu bij ${where}`);
            onDone();
          }} />
      )}
    </div>
  );
}

const slug = (x: string) => x.trim().toLowerCase();
type Ing = { k: string; label: string };
/** A product to file. `from` says where it was found, for the question; without it nothing is asked. */
type Found = { title: string; brand?: string | null; kcal?: number | null; from?: string };
/**
 * Product search used wherever you pick a product: your ingredients (by name or by one of their
 * products), then Albert Heijn and your own database, or make a product of your own. Picking
 * hands back the ingredient and, when the hit was a specific product, its variant.
 */
export function ProductPicker({ id, label: lbl, onPick, exclude = [], suggest = true, q, setQ, between, after, adds }: {
  /** `between` stands under the search field until you search; `adds`: tapping a product adds it here, no page opens. */
  between?: ReactNode;
  /** Stands under the list until you search; gets the products that are in the list already. */
  after?: (shown: string[]) => ReactNode; adds?: boolean;
  /** `q` and `setQ`: the search is shared with another list, which then also says what this is. */
  q?: string; setQ?: (v: string) => void; id: string; label?: string; onPick: (k: string, label: string, key: string | null) => void; exclude?: string[]; suggest?: boolean;
}) {
  const { foods } = useApp();
  const { desktop } = useUi();
  const c = useCounter();
  const [qOwn, setQOwn] = useState('');
  const qp = q ?? qOwn;
  const setQp = setQ ?? setQOwn;
  const [draft, setDraft] = useState<Draft | null>(null);
  const recent = Object.keys(c.lastGrams);
  const pool = [...recent.filter((k) => !foods.some((f) => f.k === k)).map((k) => ({ k, label: k.charAt(0).toUpperCase() + k.slice(1) })), ...foods];
  const hits = (qp
    ? pool.map((i) => ({ i, v: fuzzy(qp, i.label) ? null : variants(i.k).find((v) => fuzzy(qp, vLabel(v))) ?? undefined })).filter((x) => x.v !== undefined)
    : suggest ? pool.filter((i) => recent.includes(i.k)).concat(pool.filter((i) => !recent.includes(i.k))).map((i) => ({ i, v: null as Variant | null })) : []
  ).filter((x) => !exclude.includes(x.i.k)).slice(0, qp ? 12 : 10);
  useEffect(() => void ensureInfo(hits.map((x) => ({ k: x.i.k, label: x.i.label }))), [qp, foods.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [ask, setAsk] = useState<Ask | null>(null);
  const live = useRef<Ask | null>(null);
  const close = () => (live.current?.cancel(), undefined);
  // Another search, or leaving the page: the question is gone, and nothing is added.
  useEffect(() => close, [qp]);
  /** Asks whether a product is the ingredient it looks like; null = not answered. */
  const question = (p: Found, i: Ing, apart: number | null) => new Promise<boolean | null>((done) => {
    const end = (x: boolean | null) => {
      if (live.current !== me) return;
      live.current = null;
      setAsk(null);
      done(x);
    };
    const what = askName(i.label);
    const me: Ask = {
      cancel: () => end(null),
      body: (
        <div className="same-q" role="group" aria-labelledby={`${id}-q`} ref={(el) => el?.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' })}>
          <p id={`${id}-q`} role="status"><b>{p.from}. Is dit {what}?</b>
            <span>{apart != null && <>Let op: dit heeft {kc(p.kcal!)} kcal per 100 g, {i.label.toLowerCase()} heeft er {kc(apart)}. </>}Bij ja hoort het voortaan bij je ingrediënt {i.label}, ook in recepten.</span></p>
          <div className="same-b">
            <Btn full onClick={() => end(false)}>Nee, maak er een eigen product van</Btn>
            <Btn full variant="ghost" onClick={() => end(true)}>Ja, dit is {what}</Btn>
          </div>
        </div>
      ),
    };
    live.current = me;
    setAsk(me);
  });
  /**
   * What a product is: one of your ingredients when its name says so, else a product of its own. Only when it
   * could be either the user is asked (Chad), and never for what you make yourself. null = not answered.
   */
  const ingFor = async (p: Found): Promise<(Ing & { own?: boolean }) | null> => {
    const name = p.title.replace(/^AH\s+/i, '').trim();
    const own = { k: slug(name), label: name, own: true };
    const exact = pool.find((i) => slug(i.label) === slug(p.title) || slug(i.label) === slug(name));
    if (exact) return exact;
    const hit = pool.map((i) => ({ i, m: matchIngredient(p.title, i.label, p.brand) })).filter((x) => x.m === 'is' || x.m === 'ask').sort((a, b) => b.i.label.length - a.i.label.length)[0];
    if (!hit) return own;
    await ready(hit.i);
    const now = pickVariant(hit.i.k);
    const apart = now.source !== 'none' && p.kcal != null && farApart(p.kcal, now.kcal) ? now.kcal : null;
    if (hit.m === 'is' && apart == null) return hit.i;
    if (!p.from) return own;
    const yes = await question(p, hit.i, apart);
    return yes == null ? null : yes ? hit.i : own;
  };
  /** A product of your own database belongs where it is filed already. */
  const filed = (food: string): Ing => pool.find((i) => slug(i.label) === slug(food)) ?? pool.find((i) => matchIngredient(food, i.label) === 'is') ?? { k: slug(food), label: food };
  const add = async (p: Found, save: (i: Ing & { own?: boolean }) => Promise<string>) => {
    const i = await ingFor(p);
    if (!i) return;
    await ready(i);
    pick(i.k, i.label, await save(i));
  };
  const pick = (k: string, label: string, key: string | null) => {
    setQp('');
    setDraft(null);
    onPick(k, label, key);
  };
  const ready = async (i: { k: string; label: string }) => {
    await ensureInfo([i]);
  };
  return (
    <>
      {lbl && <h3 className="as-h"><label htmlFor={id}>{lbl}</label></h3>}
      <ProductSearchField id={id} q={qp} setQ={(v) => (setQp(v), setDraft(null))} onMake={() => setDraft(emptyDraft(qp.trim()))} making={!!draft} />
      {!draft && !qp.trim() && between}
      {draft ? (
        <ProductForm key={draft.name} heading="Nieuw product" initial={draft} grams={100} submitLabel="Product toevoegen" onCancel={() => setDraft(null)}
          onSubmit={async (d) => {
            await add({ title: d.name, brand: d.brand, kcal: dnum(d.kcal) }, (i) => addProduct({ ...i, kind: 'manual', title: d.name.trim(), brand: d.brand.trim() || null, unit: 'g', ...numsOf(d) }));
          }} />
      ) : (
        <>
          {qp.trim() && hits.length > 0 && <FromHead>In je database</FromHead>}
          <ul className="pick">
            {hits.map(({ i, v }) => {
              const e = foodEntry(i.k, i.label, v?.key);
              const shown = v ?? pickVariant(i.k);
              return (
                <li key={i.k}><SwipeRow none desktop={desktop} label={i.label}>
                  <button type="button" className="pick-r" onClick={() => pick(i.k, i.label, v?.key ?? null)}>
                    <Card ah={ahIdOf(shown.key)} title={shown.source === 'none' ? i.label : dName(shown)} m={shown.source === 'none' && adds ? null : entryMacros(e)} icon={adds ? 'plus' : 'chevronRight'}
                      left={<>{fmtQ(e.grams!)} g{shown.source === 'none' ? ` · ${MISSING.toLowerCase()}` : (!adds || qp) && <SrcTag src={shown.source} edited={shown.edited} k={shown.key} />}</>} />
                  </button>
                </SwipeRow></li>
              );
            })}
          </ul>
          {!qp.trim() && after?.(hits.map((x) => x.i.k))}
          {qp.trim().length === 1 && !hits.length && <p className="meta">Typ nog een letter om te zoeken.</p>}
          {qp.trim().length >= 2 && (
            <div className="ap-ah">
              <Results q={qp} grams={100} above={hits.length} have={hits.flatMap((x) => variants(x.i.k).map((v) => v.key))} onDraft={setDraft} ask={ask}
                onOff={(p) => add({ ...p, from: 'Gevonden bij Open Food Facts' }, (i) => addProduct({ ...i, ...offInput(p) }))}
                onAh={(p) => add({ ...p, from: 'Gevonden bij Albert Heijn' }, (i) => addProduct({ ...i, ...ahInput(p) }))}
                onOwn={async (v) => {
                  if (!v.food) return add({ title: v.name, brand: v.brand, kcal: v.kcal, from: v.source === 'nevo' ? 'Gevonden in NEVO' : 'Gevonden in je database' }, (i) => adoptVariant(i.k, i.label, v, i.own));
                  const i = filed(v.food);
                  await ready(i);
                  pick(i.k, i.label, await adoptVariant(i.k, i.label, v));
                }} />
            </div>
          )}
        </>
      )}
    </>
  );
}
