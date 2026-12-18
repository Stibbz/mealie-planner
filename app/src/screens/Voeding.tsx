import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  actOnFood, getMergeSuggestions, getNutritionFood, getNutritionQueue, getNutritionSummary, searchAhProducts,
  type AhProduct, type FoodAction, type FoodDetail, type FoodSourceName, type FoodSourceRow, type MergeSuggestions, type NutritionSummary, type QueueItem,
} from '../lib/mealie';
import { currentToken, forgetFood, ingOfFood, pickReason, pickVariant } from '../lib/counter';
import { fuzzy } from '../lib/search';
import { useApp } from '../state';
import { useUi } from '../ui/ctx';
import { Btn, Heart, HoldButton, PillTabs, Reveal, SearchExpand, SkelRows, SplitView, usePick } from '../ui/fx';
import { I } from '../ui/icons';
import { Empty, Header, MacroBar } from '../ui/parts';

const SRC: Record<FoodSourceName, string> = { manual: 'Etiket', ah: 'Albert Heijn', nevo: 'NEVO', yazio: 'Yazio' };
const CLASS: Record<string, string> = { ah_own: 'AH huismerk', national_brand: 'A-merk', generic: 'Generiek' };
const n1 = (v: number | null | undefined, d = 0) => (v == null ? '–' : v.toFixed(d).replace('.', ','));
const pct = (v: number | null | undefined) => (v == null ? '' : `${v > 0 ? '+' : ''}${v.toFixed(0)}%`);

function Badge({ it }: { it: Pick<QueueItem, 'macro_source' | 'approved'> }) {
  if (!it.macro_source) return <span className="badge warn">Geen waarden</span>;
  return it.approved ? <span className="badge ok"><I n="check" s={12} w={3} />Label gecheckt</span> : <span className="badge warn">Label niet gecheckt</span>;
}

export function Voeding({ onBack }: { onBack?: () => void }) {
  const { q, setQ, desktop } = useUi();
  const [sum, setSum] = useState<NutritionSummary | null>(null);
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [merges, setMerges] = useState<MergeSuggestions | null>(null);
  const [view, setView] = useState('todo');
  const [openId, setOpenId] = useState<number | null>(null);
  const [detail, setDetail] = useState<FoodDetail | null>(null);
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([getNutritionSummary(currentToken()), getNutritionQueue(currentToken(), 'all', 500, 0)]);
    setSum(a);
    setItems(b.items);
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 700);
    void getMergeSuggestions(currentToken()).then(setMerges);
    return () => clearTimeout(t);
  }, [load]);
  useEffect(() => {
    if (openId == null) return setDetail(null);
    let live = true;
    void getNutritionFood(currentToken(), openId).then((d) => live && setDetail(d));
    return () => { live = false; };
  }, [openId]);
  const [full, setFull] = useState(false);
  const pick = usePick<number>(openId, setOpenId, () => setOpenId(null), setFull);

  const act = async (body: FoodAction, id = openId) => {
    if (id == null) return;
    const d = await actOnFood(currentToken(), id, body);
    if (id === openId) setDetail(d);
    forgetFood();
    setMerges(await getMergeSuggestions(currentToken()));
    await load();
  };

  const shown = useMemo(
    () => (items ?? []).filter((it) => (view === 'todo' ? it.reason !== 'approved' : view === 'ok' ? it.reason === 'approved' : true)).filter((it) => fuzzy(q, it.name, it.brand ?? '', it.matched_as ?? '')),
    [items, view, q],
  );
  const todo = sum?.byReason?.unverified?.foods ?? 0;
  const noVals = sum?.byReason?.no_macros?.foods ?? 0;
  const share = sum && sum.logs ? Math.round(((sum.byReason?.approved?.logs ?? 0) / sum.logs) * 100) : 0;

  const list = (
    <Reveal ready={!!items} label="Voedingswaarden laden" skeleton={<SkelRows n={8} h={62} />}>
      {shown.length === 0 ? (
        <Empty icon="voeding" title={q ? `Niets gevonden voor “${q}”` : 'Alles is gecontroleerd'} text={q ? 'Zoek op productnaam of merk.' : 'Nieuwe producten uit je log verschijnen hier vanzelf.'} />
      ) : (
        <ul className="flist">
          {shown.map((it) => (
            <li key={it.id}>
              <button type="button" className={`frow ${openId === it.id ? 'sel' : ''}`} aria-current={openId === it.id || undefined} {...pick(it.id)}>
                <span className="frow-t">
                  <span className="frow-l">{it.name}{!!it.merged_count && <span className="mtag">+{it.merged_count}</span>}</span>
                  <span className="frow-s">{it.brand ? `${it.brand} · ` : ''}{it.times_logged}× gelogd{it.kcal != null ? ` · ${n1(it.kcal)} kcal` : ''}</span>
                </span>
                <Badge it={it} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Reveal>
  );

  const detailEl = detail && <Detail key={detail.food.id} d={detail} items={items ?? []} act={act} onBack={() => setOpenId(null)} />;

  const main = (
      <div className="screen">
        {onBack && (
          <div className="subnav"><button type="button" className="icon-btn with-l back" onClick={onBack}><I n="chevronLeft" s={18} w={2.4} /><span className="ib-l">Caloriënteller</span></button></div>
        )}
        <Header title="Voedingswaardes" sub={sum ? `${todo + noVals} te controleren · ${share}% van wat je logde heeft een gecheckt label` : 'Laden…'}>
          {view !== 'merge' && <SearchExpand value={q} onChange={setQ} placeholder="Zoek product of merk" />}
        </Header>
        <div className="vprog" role="img" aria-label={`${share} procent label gecheckt`}><span style={{ width: `${share}%` }} /></div>
        <div className="sticky-sub">
          <PillTabs
            label="Weergave"
            value={view}
            onChange={(v) => (setView(v), setOpenId(null))}
            items={[
              { k: 'todo', label: 'Te controleren', badge: todo + noVals },
              { k: 'merge', label: 'Dubbel', badge: merges?.groups.length },
              { k: 'ok', label: 'Label gecheckt' },
              { k: 'all', label: 'Alles' },
            ]}
          />
        </div>
        {view === 'merge' ? <MergeView data={merges} act={act} /> : list}
      </div>
  );
  const shownId = view !== 'merge' ? openId : null;
  return (
    <SplitView id={shownId} full={full} setFull={setFull} onClose={() => setOpenId(null)} desktop={desktop} label="Product" backLabel="Voedingswaardes"
      list={main} pane={detailEl ? (desktop ? detailEl : <div className="screen push-page">{detailEl}</div>) : <p className="pane-hint">Laden…</p>} />
  );
}

function Detail({ d, items, act, onBack }: { d: FoodDetail; items: QueueItem[]; act: (b: FoodAction, id?: number) => Promise<void>; onBack: () => void }) {
  const { say } = useApp();
  const { desktop } = useUi();
  const { food, members, sources, portions, candidates } = d;
  const [adding, setAdding] = useState(false);
  const k = (s: string, r: string | null | undefined) => `${s}|${r ?? ''}`;
  // What the Caloriënteller uses: last used in any recipe, then your preference, then the best validated source.
  const ing = ingOfFood(food.id);
  const ck = ing ? pickVariant(ing).key.split(':') : null;
  const counterKey = ck && ck.length >= 3 ? `${ck[1]}|${ck.slice(2).join(':')}` : null;
  const why = ing ? pickReason(ing) : null;
  const active = sources.find((x) => k(x.source, x.source_ref) === counterKey);
  const activeK = active ? counterKey : null;
  const known = new Set(sources.map((x) => k(x.source, x.source_ref)));
  const seen = new Set<string>();
  const cands = candidates.filter((c) => !known.has(k(c.source, c.source_ref)) && !seen.has(c.title) && (seen.add(c.title), true));
  const nevo = cands.filter((c) => c.source === 'nevo' && c.kcal != null);
  const ah = cands.filter((c) => c.source === 'ah');

  return (
    <div className="detail">
      <div className="detail-scroll">
        <div className="detail-top">
          {!desktop ? (
            <button type="button" className="icon-btn with-l back" onClick={onBack}><I n="chevronLeft" s={18} w={2.4} /><span className="ib-l">Voedingswaardes</span></button>
          ) : <span />}
          <Badge it={food} />
        </div>
        <h2 className="detail-t">{food.name}</h2>
        <p className="meta">{food.brand ? `${food.brand} · ` : ''}{CLASS[food.class] ?? food.class} · {food.times_logged}× gelogd{members.length ? ` · ${members.length + 1} samengevoegd` : ''}</p>
        {active && (
          <section className="dsec nutri">
            <div className="dsec-h"><h3>In de Caloriënteller</h3><span className="live">{why === 'laatst' ? 'laatst gebruikt' : why === 'voorkeur' ? 'je voorkeur' : 'beste bron'} · {SRC[active.source]} · per 100 {active.basis_unit ?? 'g'}</span></div>
            <MacroBar p={active.protein ?? 0} c={active.carb ?? 0} f={active.fat ?? 0} kcal={active.kcal ?? 0} />
          </section>
        )}
        <section className="dsec">
          <h3>Varianten</h3>
          <p className="meta">Albert Heijn, NEVO en etiketten zijn vertrouwd en tellen als label gecheckt. Yazio komt uit je eigen log. Tik op het vinkje als het label klopt. Heb je een vaste voorkeur voor een merk, geef het een hartje: de Caloriënteller kiest het dan als je dit product nog niet eerder gebruikte.</p>
          <ul className="vlist">
            {sources.map((src: FoodSourceRow) => {
              const key = k(src.source, src.source_ref);
              const ref = { source: src.source, source_ref: src.source_ref };
              const inUse = key === activeK;
              return (
                <li key={`${src.member_id}-${key}`} className={`vcard ${inUse ? 'inuse' : ''}`}>
                  <div className="vcard-h">
                    <span className={`src src-${src.source}`}>{SRC[src.source]}</span>
                    <span className="vcard-n">{src.source_name ?? '–'}{src.brand && <span className="meta"> · {src.brand}</span>}</span>
                    {inUse && <span className="tag tag-plan">{why === 'laatst' ? 'Laatst gebruikt' : 'Standaard'}</span>}
                    {src.kcal != null && (
                      <button type="button" className={`vcheck ${src.approved ? 'on' : ''}`} aria-pressed={!!src.approved} onClick={() => void act({ action: src.approved ? 'unapprove' : 'approve', ...ref })}>
                        <span className="vcheck-i"><I n="check" s={13} w={3} /></span>
                        <span>{src.approved ? 'Label gecheckt' : 'Label checken'}</span>
                      </button>
                    )}
                  </div>
                  {src.kcal == null ? <p className="meta">Geen voedingswaarden</p> : (
                    <p className="vnums"><b>{n1(src.kcal)}</b> kcal <span>E {n1(src.protein, 1)}</span><span>K {n1(src.carb, 1)}</span><span>V {n1(src.fat, 1)}</span><em>per 100 {src.basis_unit ?? 'g'}</em></p>
                  )}
                  {src.vs_yazio?.kcal != null && <p className="meta">Tegenover Yazio: {pct(src.vs_yazio.kcal)} kcal, {pct(src.vs_yazio.protein)} eiwit</p>}
                  {src.sales_unit_size && <p className="meta">Verpakking: {src.sales_unit_size}</p>}
                  <div className="vcard-a">
                    <Heart on={!!src.favorite} label={['Voorkeur', 'Voorkeur maken']} onToggle={() => void act({ action: src.favorite ? 'unfavorite' : 'favorite', ...ref })} />
                    <HoldButton compact label="Verwijderen" onConfirm={() => void act({ action: 'remove', ...ref }).then(() => say(`${src.source_name ?? 'Variant'} verwijderd`))} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
        {nevo.length > 0 && (
          <section className="dsec">
            <h3>Andere NEVO-varianten</h3>
            <p className="meta">Rauw of gekookt, met of zonder schil: kies wat je echt eet.</p>
            <ul className="clist">
              {nevo.map((c) => (
                <li key={c.source_ref}>
                  <span className="clist-t"><span>{c.title}</span><span className="meta">{n1(c.kcal)} kcal · E {n1(c.protein, 1)} · K {n1(c.carb, 1)} · V {n1(c.fat, 1)}</span></span>
                  <Btn variant="ghost" icon="plus" done="Toegevoegd" run={() => act({ action: 'confirm', source: 'nevo', source_ref: c.source_ref })}>Toevoegen</Btn>
                </li>
              ))}
            </ul>
          </section>
        )}
        {ah.length > 0 && (
          <section className="dsec">
            <h3>Andere AH-producten</h3>
            <p className="meta">Nog zonder waarden. Haal ze op via Variant toevoegen.</p>
            <ul className="clist">{ah.map((c) => <li key={c.source_ref}><span className="clist-t"><span>{c.title}</span><span className="meta">{c.category}</span></span></li>)}</ul>
          </section>
        )}
        {members.length > 0 && (
          <section className="dsec">
            <h3>Samengevoegd</h3>
            <ul className="clist">
              {members.map((m) => (
                <li key={m.id}>
                  <span className="clist-t"><span>{m.name}{m.brand ? ` · ${m.brand}` : ''}</span><span className="meta">{m.times_logged}× gelogd</span></span>
                  <Btn variant="ghost" done="Losgemaakt" run={() => act({ action: 'unmerge', member_id: m.id })}>Losmaken</Btn>
                </li>
              ))}
            </ul>
          </section>
        )}
        {portions.length > 0 && (
          <section className="dsec">
            <h3>Porties</h3>
            <ul className="plist">{portions.map((p) => <li key={p.source + p.name} className={p.is_suspect ? 'dim' : ''}><span>{p.name}</span><b>{n1(p.grams)} g</b><span className="meta">{p.source === 'logged' ? 'uit je log' : p.source.toUpperCase()}</span></li>)}</ul>
          </section>
        )}
        {adding ? (
          <AddEntry food={food} onDone={() => setAdding(false)} act={act} />
        ) : (
          <section className="dsec">
            <h3>Klopt geen enkele variant?</h3>
            <p className="meta">Voeg er een toe van het etiket, of haal hem op van ah.nl.</p>
            <Btn variant="ghost" icon="plus" onClick={() => setAdding(true)}>Variant toevoegen</Btn>
          </section>
        )}
        <MergeWith self={food.id} items={items} act={act} />
      </div>
    </div>
  );
}

const FIELDS = [
  ['brand', 'Merk', true, false], ['kcal', 'Energie (kcal)', true, true], ['protein', 'Eiwit', true, true], ['carb', 'Koolhydraten', true, true],
  ['fat', 'Vet', true, true], ['satfat', 'Waarvan verzadigd', false, true], ['sugar', 'Waarvan suikers', false, true], ['fiber', 'Vezels', false, true], ['salt', 'Zout', false, true],
] as const;
type FKey = (typeof FIELDS)[number][0] | 'title';
const num = (v: string) => {
  const t = v.trim().replace(/^</, '').trim().replace(',', '.');
  return t === '' ? null : Number(t);
};

function AddEntry({ food, act, onDone }: { food: FoodDetail['food']; act: (b: FoodAction) => Promise<void>; onDone: () => void }) {
  const { say } = useApp();
  // Smart defaults: the title and brand come from the product, the unit from how it is logged.
  const [f, setF] = useState<Record<FKey, string>>(() => ({ title: food.brand ? `${food.brand} ${food.name}` : food.name, brand: food.brand ?? '', kcal: '', protein: '', carb: '', fat: '', satfat: '', sugar: '', fiber: '', salt: '' }));
  const [touched, setTouched] = useState<Record<string, true>>({});
  const [unit, setUnit] = useState(food.base_unit === 'ml' ? 'ml' : 'g');
  const [hits, setHits] = useState<AhProduct[] | null>(null);
  const [ah, setAh] = useState<AhProduct | null>(null);
  const err = (key: FKey, req: boolean, isNum: boolean) => {
    const v = f[key].trim();
    if (!v) return req && touched[key] ? 'Verplicht' : '';
    if (isNum) {
      const n = num(v);
      if (n == null || Number.isNaN(n)) return 'Gebruik een getal, zoals 10,5';
      if (n < 0) return 'Kan niet negatief zijn';
    }
    return '';
  };
  const ok = (v: string) => { const n = num(v); return n == null || Number.isNaN(n) ? null : n; };
  const vals = { p: ok(f.protein) ?? 0, c: ok(f.carb) ?? 0, fat: ok(f.fat) ?? 0, k: ok(f.kcal) };
  const calc = Math.round(vals.p * 4 + vals.c * 4 + vals.fat * 9 + (ok(f.fiber) ?? 0) * 2);
  // Energy must cover the macros (4/4/9 kcal per gram), with a little slack for label rounding.
  const low = vals.k != null && vals.p * 4 + vals.c * 4 + vals.fat * 9 > vals.k + Math.max(5, vals.k * 0.05);
  const off = vals.k != null && calc > 0 && Math.abs(vals.k - calc) > Math.max(20, vals.k * 0.15);
  const missing = (['title', 'brand', 'kcal', 'protein', 'carb', 'fat'] as FKey[]).filter((x) => !f[x].trim());
  const invalid = FIELDS.some(([key, , req, isNum]) => err(key, req, isNum) && f[key].trim());
  const pick = (p: AhProduct) => {
    setAh(p);
    setHits(null);
    if (p.basis_unit) setUnit(p.basis_unit);
    const s = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','));
    setF((x) => ({ ...x, title: p.title, brand: p.brand ?? x.brand, kcal: s(p.kcal), protein: s(p.protein), carb: s(p.carb), fat: s(p.fat), satfat: s(p.satfat), sugar: s(p.sugar), fiber: s(p.fiber), salt: s(p.salt) }));
  };
  return (
    <section className="dsec addv">
      <div className="dsec-h"><h3>Variant toevoegen</h3><button type="button" className="link" onClick={onDone}>Annuleren</button></div>
      <div className="field">
        <label htmlFor="v-title">Titel *</label>
        <div className="field-row">
          <input id="v-title" value={f.title} onChange={(e) => setF((x) => ({ ...x, title: e.target.value }))} onBlur={() => setTouched((t) => ({ ...t, title: true }))} />
          <Btn variant="ghost" icon="search" done="Gevonden" disabled={f.title.trim().length < 2} run={async () => {
            const r = await searchAhProducts(currentToken(), f.title);
            setHits(r.items);
            if (!r.items.length) say(`Niets gevonden op ah.nl voor “${f.title}”`);
          }}>Zoek op ah.nl</Btn>
        </div>
      </div>
      {hits && hits.length > 0 && (
        <ul className="clist ahhits">
          {hits.map((p) => (
            <li key={p.id}>
              <span className="clist-t"><span>{p.title}</span><span className="meta">{p.has_nutrition ? `${n1(p.kcal)} kcal · E ${n1(p.protein, 1)} · K ${n1(p.carb, 1)} · V ${n1(p.fat, 1)}` : 'Geen voedingswaarden op ah.nl'}{p.sales_unit_size ? ` · ${p.sales_unit_size}` : ''}</span></span>
              <Btn variant="ghost" disabled={!p.has_nutrition} onClick={() => pick(p)}>Gebruik</Btn>
            </li>
          ))}
        </ul>
      )}
      {ah && <p className="banner ok"><I n="check" s={16} w={2.8} /><span className="banner-t">Ingevuld van ah.nl. Pas aan wat niet klopt.</span><button type="button" className="link" onClick={() => setAh(null)}>Niet als AH opslaan</button></p>}
      <div className="fgrid">
        {FIELDS.map(([key, lab, req, isNum]) => {
          const e = err(key, req, isNum);
          return (
            <div key={key} className={`field ${e ? 'bad' : ''} ${key === 'brand' ? 'wide' : ''}`}>
              <label htmlFor={`v-${key}`}>{lab}{req && ' *'}</label>
              <input id={`v-${key}`} inputMode={isNum ? 'decimal' : 'text'} value={f[key]} placeholder={isNum ? '0' : ''} aria-invalid={!!e} aria-describedby={`m-${key}`}
                onChange={(ev) => setF((x) => ({ ...x, [key]: ev.target.value }))} onBlur={() => setTouched((t) => ({ ...t, [key]: true }))} />
              <span id={`m-${key}`} className="field-msg err">{e}</span>
            </div>
          );
        })}
      </div>
      <div className="unit-row">
        <span className="meta">Waarden per 100</span>
        <PillTabs label="Eenheid" role="radiogroup" className="pills-sm" value={unit} onChange={setUnit} items={[{ k: 'g', label: 'gram' }, { k: 'ml', label: 'milliliter' }]} />
      </div>
      <div className="preview" aria-live="polite">
        <p className="kp-h">Voorbeeld</p>
        <MacroBar p={vals.p} c={vals.c} f={vals.fat} kcal={vals.k ?? calc} />
        {low ? <p className="field-msg err" role="alert">Dit klopt niet: {vals.c} g koolhydraten, {vals.p} g eiwit en {vals.fat} g vet zijn samen al {Math.round(vals.p * 4 + vals.c * 4 + vals.fat * 9)} kcal, meer dan de {vals.k} kcal die je invulde.</p>
          : off ? <p className="field-msg warn">Uit eiwit, koolhydraten en vet volgt ongeveer {calc} kcal, niet {vals.k}. Klopt het etiket?</p>
          : vals.k != null && calc > 0 ? <p className="field-msg okm">Energie klopt met de macro's (±{Math.abs((vals.k ?? 0) - calc)} kcal).</p> : null}
      </div>
      <div className="action-bar sticky">
        <span className="ab-note">{missing.length ? `Nog nodig: ${missing.map((m) => (m === 'title' ? 'titel' : FIELDS.find((x) => x[0] === m)![1].toLowerCase())).join(', ')}` : 'Telt als label gecheckt en wordt in gebruik genomen'}</span>
        <Btn variant="primary" icon="check" done="Opgeslagen" disabled={missing.length > 0 || invalid || low} run={async () => {
          await act({ action: 'add', title: f.title.trim(), brand: f.brand.trim(), macros: { kcal: f.kcal, protein: f.protein, carb: f.carb, fat: f.fat, satfat: f.satfat, sugar: f.sugar, fiber: f.fiber, salt: f.salt, basis_unit: unit }, ah_id: ah?.id ?? null, sales_unit_size: ah?.sales_unit_size ?? null, gtin: ah?.gtin ?? null });
          setTimeout(onDone, 900);
        }}>Opslaan</Btn>
      </div>
    </section>
  );
}

function MergeWith({ self, items, act }: { self: number; items: QueueItem[]; act: (b: FoodAction) => Promise<void> }) {
  const [q, setQ] = useState(currentToken());
  const hits = q.trim() ? items.filter((it) => it.id !== self && fuzzy(q, it.name, it.brand ?? '')).slice(0, 6) : [];
  return (
    <section className="dsec">
      <h3>Samenvoegen met</h3>
      <p className="meta">Zoek een product dat hetzelfde is. Het komt hieronder te staan, met al zijn varianten. Losmaken kan altijd.</p>
      <div className="field"><label htmlFor={`mw-${self}`}>Product</label><input id={`mw-${self}`} value={q} placeholder="Zoek op naam, tikfouten mogen" onChange={(e) => setQ(e.target.value)} /></div>
      {hits.length > 0 && (
        <ul className="clist">
          {hits.map((it) => (
            <li key={it.id}>
              <span className="clist-t"><span>{it.name}</span><span className="meta">{it.brand ? `${it.brand} · ` : ''}{it.times_logged}×{it.kcal != null ? ` · ${n1(it.kcal)} kcal` : ''}</span></span>
              <Btn variant="ghost" icon="merge" done="Samengevoegd" run={() => act({ action: 'merge', ids: [it.id] }).then(() => setQ(currentToken()))}>Samenvoegen</Btn>
            </li>
          ))}
        </ul>
      )}
      {q.trim() && !hits.length && <p className="meta">Niets gevonden.</p>}
    </section>
  );
}

function MergeView({ data, act }: { data: MergeSuggestions | null; act: (b: FoodAction, id?: number) => Promise<void> }) {
  const [skip, setSkip] = useState<Record<number, number[]>>({});
  return (
    <Reveal ready={!!data} label="Dubbele producten zoeken" skeleton={<SkelRows n={5} h={90} />}>
      {data && !data.groups.length ? (
        <Empty icon="merge" title="Geen dubbele producten" text="Staat er toch iets dubbel, open dan het product en gebruik Samenvoegen met." />
      ) : (
        <div className="mgrid">
          <p className="meta mintro">Deze lijken hetzelfde product. Samenvoegen zet ze onder één product met alle varianten. Vink uit wat er niet bij hoort.</p>
          {data?.groups.map((g) => {
            const ids = g.members.filter((m) => m.id !== g.rootId && !(skip[g.rootId] ?? []).includes(m.id)).map((m) => m.id);
            return (
              <section key={g.rootId} className="mcard">
                <div className="mcard-h"><b>{g.members[0].name}</b><span className="meta">{g.total}× samen gelogd</span></div>
                {g.warn && <p className="field-msg warn">De energiewaarden lopen uiteen. Is dit echt hetzelfde?</p>}
                <ul className="mlist">
                  {g.members.map((m) => {
                    const offm = (skip[g.rootId] ?? []).includes(m.id);
                    return (
                      <li key={m.id} className={offm ? 'dim' : ''}>
                        <label>
                          <input type="checkbox" checked={!offm} disabled={m.id === g.rootId} onChange={() => setSkip((x) => {
                            const cur = x[g.rootId] ?? [];
                            return { ...x, [g.rootId]: offm ? cur.filter((i) => i !== m.id) : [...cur, m.id] };
                          })} />
                          <span>{m.name}{m.brand ? ` · ${m.brand}` : ''}{m.id === g.rootId && <em> · hoofdproduct</em>}</span>
                        </label>
                        <b>{m.kcal == null ? '–' : `${Math.round(m.kcal)} kcal`}</b>
                        <span className="meta">{m.times_logged}×</span>
                      </li>
                    );
                  })}
                </ul>
                <Btn variant="ghost" icon="merge" done="Samengevoegd" disabled={!ids.length} run={() => act({ action: 'merge', ids }, g.rootId)}>Samenvoegen</Btn>
              </section>
            );
          })}
          {data && data.refused.length > 0 && (
            <section className="mcard">
              <div className="mcard-h"><b>Lijken op elkaar, niet voorgesteld</b></div>
              <p className="meta">De energiewaarden verschillen te veel. Soms terecht (0% tegen vol), soms een foute waarde.</p>
              <ul className="mlist">{data.refused.map((r, i) => <li key={i}><span>{r.a.name} ↔ {r.b.name}</span><b>{Math.round(r.a.kcal ?? 0)} / {Math.round(r.b.kcal ?? 0)}</b><span className="meta">{r.ratio}×</span></li>)}</ul>
            </section>
          )}
        </div>
      )}
    </Reveal>
  );
}
