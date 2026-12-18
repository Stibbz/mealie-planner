// The product pick on the entry page: the current product, similar alternatives,
// and a search that finds products at Albert Heijn and in your own database, or
// makes a new one (Enter). Products can be edited with the same form.
import { useEffect, useRef, useState } from 'react';
import {
  addProduct, adoptVariant, editProduct, pickVariant, searchAh, searchOwn, useCounter, variants, vLabel, type AhHit, type Variant,
} from '../lib/counter';
import { useApp } from '../state';
import { Btn } from '../ui/fx';
import { I } from '../ui/icons';

const kc = (n: number) => Math.round(n).toLocaleString('nl-NL');
const fmtQ = (q: number) => (Math.round(q * 10) / 10).toString().replace('.', ',');

const SRC_TAG: Record<string, string> = { ah: 'Albert Heijn', nevo: 'NEVO', manual: 'Zelfgemaakt', yazio: 'Yazio' };
/** Where a product's values come from, as a small tag next to its name; a hand-edited AH product also says Aangepast. */
export const SrcTag = ({ src, edited }: { src: string; edited?: boolean }) => (
  <>
    <span className={`src-tag src-${src}`}>{SRC_TAG[src] ?? src}</span>
    {edited && src !== 'manual' && <span className="src-tag src-edited">Aangepast</span>}
  </>
);
/** Name without the source, which the tag already shows. */
const dName = (x: Variant) => vLabel(x);

export function VariantPick({ k, label, value, grams, open, onOpen, onPick }: {
  k: string; label: string; value: string | undefined; grams: number; open: boolean; onOpen: (o: boolean) => void; onPick: (key: string) => void;
}) {
  const c = useCounter();
  const [editing, setEditing] = useState<string | null>(null);
  useEffect(() => {
    if (!open) setEditing(null);
  }, [open]);
  const vs = variants(k);
  const v = pickVariant(k, value);
  const others = vs.filter((x) => x.key !== v.key);
  const why = (x: Variant) => (
    <>
      {[x.key === c.lastVariant[k] ? 'laatst gebruikt · ' : '', x.fav ? 'voorkeur · ' : ''].join('')}
      {x.approved ? <span className="lbl-ok">label gecheckt</span> : 'label niet gecheckt'}
    </>
  );
  const row = (x: Variant) => (
    <>
      <span className="mrow-t">
        <span className="mrow-l">{x.source === 'none' ? 'Nog geen product' : dName(x)}{x.source !== 'none' && <SrcTag src={x.source} edited={x.edited} />}{x.fav && <I n="heart" s={13} w={2.4} />}</span>
        <span className="mrow-s">{x.source === 'none' ? 'Telt als 0. Zoek of maak hieronder een product.' : <>{Math.round(x.kcal)} kcal per 100 {x.unit || 'g'} · {why(x)}</>}</span>
      </span>
      <span className="mrow-k">{x.kcal > 0 ? <><b>{kc((x.kcal * grams) / 100)}</b> kcal</> : <b>–</b>}</span>
    </>
  );
  const id = `vp-${k.replace(/[^\w-]/g, '_')}`;
  const canOpen = c.products;
  const canEdit = (x: Variant) => x.source !== 'none' && /^\d+:/.test(x.key);
  const editBtn = (x: Variant) =>
    canEdit(x) && (
      <button type="button" className="link vedit" tabIndex={open ? 0 : -1} aria-label={`${dName(x)} aanpassen`} onClick={() => setEditing(x.key)}>
        <I n="pencil" s={13} w={2.4} /> Aanpassen
      </button>
    );
  const editForm = (x: Variant) => <EditForm key={x.key} k={k} v={x} grams={grams} onDone={() => setEditing(null)} />;
  return (
    <div className={`vpick ${open ? 'open' : ''}`}>
      <div className="valt vcur-wrap">
        <button type="button" className="mrow vcur" disabled={!canOpen} aria-expanded={open} aria-controls={id}
          aria-label={`Gekozen voor ${label.toLowerCase()}: ${vLabel(v)}. ${open ? 'Inklappen' : 'Alternatief kiezen'}`} onClick={() => onOpen(!open)}>
          {row(v)}
          {canOpen && <I n="chevronDown" s={16} w={2.4} />}
        </button>
        {canEdit(v) && editing !== v.key && (
          <button type="button" className="link vedit" aria-label={`${dName(v)} aanpassen`} onClick={() => (setEditing(v.key), onOpen(true))}>
            <I n="pencil" s={13} w={2.4} /> Aanpassen
          </button>
        )}
      </div>
      {canOpen && (
        <div className="vdrop" id={id} aria-hidden={!open}>
          <div><div className="vdrop-in">
            {editing === v.key && editForm(v)}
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
            {open && <AddVariant k={k} label={label} have={vs.map((x) => x.key)} grams={grams} onAdded={(key) => (onPick(key), onOpen(false))} />}
          </div></div>
        </div>
      )}
    </div>
  );
}

// ---------- the product form ----------

type NumF = 'kcal' | 'c' | 'p' | 'f' | 'sugar' | 'fiber' | 'sat' | 'unsat';
export type Draft = { name: string; brand: string } & Record<NumF, string>;
const FIELD_L: Record<NumF, string> = { kcal: 'kcal', c: 'Koolhydraten', p: 'Eiwitten', f: 'Vetten', sugar: 'waarvan suikers', fiber: 'Vezels', sat: 'waarvan verzadigd', unsat: 'waarvan onverzadigd' };
/** Columns of the form: each macro with the values that belong to it right underneath. */
const COLS: NumF[][] = [['kcal', 'fiber'], ['c', 'sugar'], ['p'], ['f', 'sat', 'unsat']];
const dnum = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.')));
const s1 = (n: number | null | undefined) => (n == null ? '' : fmtQ(n));
export const emptyDraft = (name: string): Draft => ({ name, brand: '', kcal: '', c: '', p: '', f: '', sugar: '', fiber: '', sat: '', unsat: '' });

/**
 * The values of a product per 100 g, from the label. Values we fill in for you
 * (carbs from sugars, fat from its two kinds, kcal from the macros) are marked and
 * never overwrite what you typed. kcal must fit the macros: carbs and protein give
 * 4 kcal per gram, fat 9.
 */
function ProductForm({ heading, note, initial, grams, submitLabel, onSubmit, onCancel, autoFocus = 'kcal' }: {
  heading: React.ReactNode; note?: string; initial: Draft; grams: number; submitLabel: string; onSubmit: (d: Draft) => Promise<void>; onCancel: () => void; autoFocus?: 'kcal' | 'name';
}) {
  const [draft, setDraft] = useState<Draft>(initial);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState('');
  const [adv, setAdv] = useState(() => !!(initial.sugar || initial.fiber || initial.sat || initial.unsat));
  const [auto, setAuto] = useState<Set<NumF>>(new Set());
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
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
    if (f === 'brand') return '';
    const n = dnum(d[f]);
    const optional = f === 'sugar' || f === 'fiber' || f === 'sat' || f === 'unsat';
    if (d[f].trim() === '') return optional ? '' : 'Vul in, 0 mag';
    if (!Number.isFinite(n) || n < 0) return 'Gebruik een getal';
    if (f === 'sugar' && Number.isFinite(dnum(d.c)) && n > dnum(d.c)) return `Hooguit ${fmtQ(dnum(d.c))} g, de koolhydraten`;
    const fats = (Number.isFinite(dnum(d.sat)) ? dnum(d.sat) : 0) + (Number.isFinite(dnum(d.unsat)) ? dnum(d.unsat) : 0);
    if ((f === 'sat' || f === 'unsat') && Number.isFinite(dnum(d.f)) && fats > dnum(d.f) + 0.05) return `Samen hooguit ${fmtQ(dnum(d.f))} g, het vet`;
    return '';
  };
  // Energy must cover the macros, with a little slack for label rounding (the server checks the same).
  const fromMacros = 4 * dnum(draft.c) + 4 * dnum(draft.p) + 9 * dnum(draft.f);
  const kcalLow = Number.isFinite(fromMacros) && Number.isFinite(dnum(draft.kcal)) && fromMacros > dnum(draft.kcal) + Math.max(5, dnum(draft.kcal) * 0.05);
  const bad = (['name', 'kcal', 'c', 'p', 'f', 'sugar', 'fiber', 'sat', 'unsat'] as const).some((f) => errOf(draft, f)) || kcalLow;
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
      <div className="vnew-h">{heading} <span className="meta">waarden per 100 g, van het etiket</span></div>
      <div className="vnew-nb">
        <label className="vnew-name">
          <span>Naam</span>
          <input ref={autoFocus === 'name' ? first : undefined} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-invalid={tried && !!errOf(draft, 'name')} />
        </label>
        <label>
          <span>Merk</span>
          <input value={draft.brand} placeholder="optioneel" onChange={(e) => setDraft({ ...draft, brand: e.target.value })} />
        </label>
      </div>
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
                    <input ref={f === 'kcal' && autoFocus === 'kcal' ? first : undefined} inputMode="decimal" value={draft[f]} aria-invalid={!!err.trim()} placeholder={main ? '' : '–'}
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
          Dit klopt niet: {fmtQ(dnum(draft.c))} g koolhydraten, {fmtQ(dnum(draft.p))} g eiwit en {fmtQ(dnum(draft.f))} g vet zijn samen al {Math.round(fromMacros)} kcal, meer dan de {fmtQ(dnum(draft.kcal))} kcal die je invulde.
        </p>
      )}
      {fail && <p className="field-msg err" role="alert">{fail}</p>}
      {note && <p className="meta">{note}</p>}
      <div className="vnew-f">
        <span className="meta">{!bad ? <>Telt hier als <b>{kc((dnum(draft.kcal) * grams) / 100)}</b> kcal</> : `Enter of ${submitLabel} slaat het op`}</span>
        <Btn variant="ghost" onClick={onCancel}>Annuleren</Btn>
        <Btn variant="secondary" icon={busy ? undefined : 'check'} disabled={busy} onClick={() => void submit()}>{busy ? 'Opslaan…' : submitLabel}</Btn>
      </div>
      <button type="submit" hidden />
    </form>
  );
}

const numsOf = (d: Draft) => {
  const opt = (v: string) => (v.trim() === '' ? null : dnum(v));
  return { kcal: dnum(d.kcal), c: dnum(d.c), p: dnum(d.p), f: dnum(d.f), sugar: opt(d.sugar), fiber: opt(d.fiber), satfat: opt(d.sat), unsatfat: opt(d.unsat) };
};

function EditForm({ k, v, grams, onDone }: { k: string; v: Variant; grams: number; onDone: () => void }) {
  const { say } = useApp();
  const initial: Draft = {
    name: v.name, brand: v.brand && v.brand !== 'Eigen' ? v.brand : '', kcal: s1(v.kcal), c: s1(v.c), p: s1(v.p), f: s1(v.f),
    sugar: s1(v.more?.sugar), fiber: s1(v.more?.fiber), sat: s1(v.more?.satfat), unsat: s1(v.more?.unsatfat),
  };
  return (
    <ProductForm
      heading={<>{vLabel(v)} aanpassen</>}
      note={v.source === 'manual' ? 'Geldt voor dit product in al je recepten.' : `Blijft ${SRC_TAG[v.source] ?? v.source}, met het label Aangepast. Geldt in al je recepten.`}
      initial={initial}
      grams={grams}
      submitLabel="Bewaren"
      autoFocus="name"
      onCancel={onDone}
      onSubmit={async (d) => {
        await editProduct(k, v.key, { title: d.name.trim(), brand: d.brand.trim() || (v.source === 'ah' ? 'AH' : null), unit: v.unit, ...numsOf(d) });
        say(`${d.name.trim()} aangepast; dit geldt in al je recepten`);
        onDone();
      }}
    />
  );
}

/**
 * Search Albert Heijn and your own database for another product, or press Enter to
 * make one of your own. Your own product needs its values per 100 g before it can
 * count, so Enter unfolds the form with the name filled in; Enter there saves it and picks it.
 */
function AddVariant({ k, label, have, grams, onAdded }: { k: string; label: string; have: string[]; grams: number; onAdded: (key: string) => void }) {
  const { say } = useApp();
  const [q, setQ] = useState('');
  const [ah, setAh] = useState<AhHit[] | null>(null);
  const [ahDown, setAhDown] = useState(false);
  const [own, setOwn] = useState<Variant[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => {
    const term = q.trim();
    setAh(null);
    setOwn(null);
    setAhDown(false);
    if (term.length < 3) return;
    let live = true;
    const t = setTimeout(() => {
      // ah.nl first; the own database always answers, also when AH does not.
      searchAh(term).then((r) => live && setAh(r.items)).catch(() => live && (setAh([]), setAhDown(true)));
      searchOwn(term).then((r) => live && setOwn(r.items)).catch(() => live && setOwn([]));
    }, 300);
    return () => ((live = false), clearTimeout(t));
  }, [q]);
  const pickAh = async (p: AhHit) => {
    setBusy(`ah${p.id}`);
    try {
      const key = await addProduct({
        k, label, kind: 'ah', title: p.title, brand: p.brand ?? 'AH', ah_id: p.id, sales_unit_size: p.sales_unit_size, gtin: p.gtin ?? null,
        kcal: p.kcal ?? 0, c: p.carb ?? 0, p: p.protein ?? 0, f: p.fat ?? 0, unit: p.basis_unit === 'ml' ? 'ml' : 'g',
      });
      say(`${p.title} staat nu bij ${label.toLowerCase()} in je database`);
      onAdded(key);
    } catch {
      say(`${p.title} kon niet worden toegevoegd`);
    } finally {
      setBusy(null);
    }
  };
  const pickOwn = async (v: Variant) => {
    setBusy(v.key);
    try {
      const key = await adoptVariant(k, label, v);
      say(`${vLabel(v)} staat nu bij ${label.toLowerCase()}`);
      onAdded(key);
    } catch {
      say(`${vLabel(v)} kon niet worden gekozen`);
    } finally {
      setBusy(null);
    }
  };
  const ahList = (ah ?? []).filter((p) => !have.some((h) => h.endsWith(`:ah:${p.id}`)));
  const ownList = (own ?? []).filter((v) => !have.includes(v.key) && !ahList.some((p) => v.key.endsWith(`:ah:${p.id}`)));
  const searching = q.trim().length >= 3 && (ah == null || own == null);
  const onKey = (ev: React.KeyboardEvent) => {
    if (ev.key !== 'Enter' || !q.trim()) return;
    ev.preventDefault();
    setDraft(emptyDraft(q.trim()));
  };
  const hid = `vah-${k.replace(/[^\w-]/g, '_')}`;
  return (
    <div className="vadd">
      <label className="vdrop-h" htmlFor={`va-${hid}`}>Staat je product er niet bij?</label>
      <div className="vadd-in">
        <I n="search" s={16} />
        <input id={`va-${hid}`} value={q} onChange={(e) => (setQ(e.target.value), setDraft(null))} onKeyDown={onKey} enterKeyHint="go" aria-describedby={hid}
          placeholder={`Zoek bij AH, bijvoorbeeld "${label.toLowerCase()}"`} />
        {q.trim() && !draft && <span id={hid} className="vadd-hint">Enter: nieuw product maken</span>}
      </div>
      {draft ? (
        <ProductForm
          heading={<>Nieuw product bij {label.toLowerCase()}</>}
          initial={draft}
          grams={grams}
          submitLabel="Toevoegen"
          onCancel={() => setDraft(null)}
          onSubmit={async (d) => {
            const key = await addProduct({ k, label, kind: 'manual', title: d.name.trim(), brand: d.brand.trim() || null, unit: 'g', ...numsOf(d) });
            say(`${d.name.trim()} staat nu bij ${label.toLowerCase()} in je database`);
            onAdded(key);
          }}
        />
      ) : (
        <>
          {q.trim().length > 0 && q.trim().length < 3 && <span className="field-msg">Typ minstens 3 letters om te zoeken.</span>}
          {searching && <span className="field-msg">Zoeken bij AH en in je database…</span>}
          {ahDown && <span className="field-msg warn">Albert Heijn is nu niet bereikbaar; je ziet alleen wat al in je database staat.</span>}
          {!searching && q.trim().length >= 3 && ahList.length === 0 && ownList.length === 0 && (
            <span className="field-msg warn">Niets nieuws gevonden voor “{q}”. Druk op Enter om het zelf te maken.</span>
          )}
          {ahList.length > 0 && (
            <ul>
              {ahList.map((p) => (
                <li key={`ah${p.id}`}>
                  <button type="button" className="mrow" disabled={!p.has_nutrition || busy != null} onClick={() => void pickAh(p)}>
                    <span className="mrow-t">
                      <span className="mrow-l">{p.title}<SrcTag src="ah" /></span>
                      <span className="mrow-s">{p.has_nutrition ? `${Math.round(p.kcal ?? 0)} kcal per 100 ${p.basis_unit ?? 'g'}${p.sales_unit_size ? ` · ${p.sales_unit_size}` : ''}` : 'Geen voedingswaarden op ah.nl'}</span>
                    </span>
                    {p.has_nutrition && <span className="mrow-k">{busy === `ah${p.id}` ? 'Toevoegen…' : <><b>{kc(((p.kcal ?? 0) * grams) / 100)}</b> kcal</>}</span>}
                    {p.has_nutrition && busy !== `ah${p.id}` && <I n="plus" s={16} w={2.4} />}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {ownList.length > 0 && (
            <>
              <p className="vdrop-h">In je database</p>
              <ul>
                {ownList.map((v) => (
                  <li key={v.key}>
                    <button type="button" className="mrow" disabled={busy != null} onClick={() => void pickOwn(v)}>
                      <span className="mrow-t">
                        <span className="mrow-l">{vLabel(v)}<SrcTag src={v.source} edited={v.edited} /></span>
                        <span className="mrow-s">{Math.round(v.kcal)} kcal per 100 {v.unit || 'g'}{v.food && v.food !== v.name ? ` · bij ${v.food}` : ''}</span>
                      </span>
                      <span className="mrow-k">{busy === v.key ? 'Kiezen…' : <><b>{kc((v.kcal * grams) / 100)}</b> kcal</>}</span>
                      {busy !== v.key && <I n="plus" s={16} w={2.4} />}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
