import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  actOnFood, getMergeSuggestions, getNutritionFood, getNutritionQueue, getNutritionSummary,
  type FoodAction, type FoodDetail, type FoodSourceName, type FoodSourceRow, type MergeSuggestions, type NutritionSummary, type QueueItem,
} from '../lib/mealie';
import { currentToken, editProduct, forgetFood, ingOfFood, pickReason, pickVariant, usesOf } from '../lib/counter';
import { MacroKey, MacroLine } from '../ui/wheel';
import { AddToFood, Card, MISSING, ProductForm, SrcTag, draftOfValues, numsOf } from './Products';
import { fuzzy } from '../lib/search';
import { useApp } from '../state';
import { useUi } from '../ui/ctx';
import { BarActions, Btn, Heart, SwipeRow, PillTabs, reduced, Reveal, SearchExpand, SkelRows, SplitView, usePick } from '../ui/fx';
import { Unfold } from '../ui/motion';
import { ahIdOf } from '../ui/ahmenu';
import { I } from '../ui/icons';
import { Empty, Header, MacroBar } from '../ui/parts';

/** kcal per 100 g of the product the Caloriënteller uses for this food, with its macros. */
const foodMacros = (id: number, it: { kcal: number | null; carb?: number | null; protein?: number | null; fat?: number | null }) => {
  const ing = ingOfFood(id);
  const v = ing ? pickVariant(ing) : null;
  const m = v && v.source !== 'none' ? v : { kcal: it.kcal ?? 0, c: it.carb ?? 0, p: it.protein ?? 0, f: it.fat ?? 0 };
  return { kcal: m.kcal, c: m.c, p: m.p, f: m.f };
};

const SRC: Record<FoodSourceName, string> = { manual: 'Zelfgemaakt', ah: 'Albert Heijn', nevo: 'NEVO', yazio: 'Yazio' };
const CLASS: Record<string, string> = { ah_own: 'AH huismerk', national_brand: 'A-merk', generic: 'Generiek' };
const n1 = (v: number | null | undefined, d = 0) => (v == null ? '–' : v.toFixed(d).replace('.', ','));
const pct = (v: number | null | undefined) => (v == null ? '' : `${v > 0 ? '+' : ''}${v.toFixed(0)}%`);

function Badge({ it, short = false }: { it: Pick<QueueItem, 'macro_source' | 'approved'>; short?: boolean }) {
  if (!it.macro_source) return <span className="badge warn">{MISSING}</span>;
  if (short) return it.approved ? <span className="badge ok">Gecheckt</span> : <span className="badge warn">Niet gecheckt</span>;
  return it.approved ? <span className="badge ok"><I n="check" s={12} w={3} />Label gecheckt</span> : <span className="badge warn">Label niet gecheckt</span>;
}

/** How many products the server gives at once. */
const PAGE = 500;

export function Voeding({ onBack }: { onBack?: () => void }) {
  const { say } = useApp();
  const { q, setQ, desktop, pg, setPg } = useUi();
  const openId = pg.food ?? null;
  const setOpenId = (id: number | null) => setPg({ food: id ?? undefined });
  const [sum, setSum] = useState<NutritionSummary | null>(null);
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [merges, setMerges] = useState<MergeSuggestions | null>(null);
  const [view, setView] = useState('todo');
  const [detail, setDetail] = useState<FoodDetail | null>(null);
  const [down, setDown] = useState(false);
  const load = useCallback(async () => {
    try {
      const [a, first] = await Promise.all([getNutritionSummary(currentToken()), getNutritionQueue(currentToken(), 'all', PAGE, 0)]);
      const all = [...first.items];
      // The server gives them in parts.
      for (let n = first.items.length; n === PAGE; ) {
        const next = await getNutritionQueue(currentToken(), 'all', PAGE, all.length);
        all.push(...next.items);
        n = next.items.length;
      }
      setSum(a);
      setItems(all);
      setDown(false);
    } catch {
      setDown(true);
    }
  }, []);
  const loadMerges = useCallback(() => getMergeSuggestions(currentToken()).then(setMerges).catch(() => setDown(true)), []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 700);
    void loadMerges();
    return () => clearTimeout(t);
  }, [load, loadMerges]);
  useEffect(() => {
    if (openId == null) return setDetail(null);
    let live = true;
    void getNutritionFood(currentToken(), openId).then((d) => live && setDetail(d)).catch(() => {
      if (!live) return;
      say('Dit product kon niet worden geladen');
      setOpenId(null);
    });
    return () => { live = false; };
  }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [full, setFull] = useState(false);
  const pick = usePick<number>(openId, setOpenId, () => setOpenId(null), setFull);

  const act = async (body: FoodAction, id = openId) => {
    if (id == null) return;
    let d: FoodDetail;
    try {
      d = await actOnFood(currentToken(), id, body);
    } catch (err) {
      say('Dat lukte niet. Probeer het nog eens');
      throw err;
    }
    if (id === openId) setDetail(d);
    forgetFood();
    await Promise.all([loadMerges(), load()]);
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
        <Empty icon="voeding" title={q ? `Niets gevonden voor “${q}”` : !items?.length ? 'Nog geen producten' : view === 'ok' ? 'Nog niets gecheckt' : 'Alles is gecontroleerd'}
          text={q ? 'Zoek op productnaam of merk.' : items?.length && view === 'ok' ? 'Klopt het label van een product, tik dan op het vinkje.' : 'Nieuwe producten uit je log verschijnen hier vanzelf.'} />
      ) : (
        <><MacroKey className="mkey-list" note="per 100 g" /><ul className="flist">
          {shown.map((it) => (
            <li key={it.id}>
              <button type="button" className={`frow ${openId === it.id ? 'sel' : ''}`} aria-current={openId === it.id || undefined} {...pick(it.id)}>
                <Card title={<>{it.name}{!!it.merged_count && <span className="mtag">+{it.merged_count}</span>}</>} left={<Badge it={it} short />} m={it.kcal != null ? foodMacros(it.id, it) : null} />
              </button>
            </li>
          ))}
        </ul></>
      )}
    </Reveal>
  );

  const reload = async (id: number) => {
    forgetFood();
    const d = await getNutritionFood(currentToken(), id).catch(() => null);
    if (d && id === openId) setDetail(d);
    await load();
  };
  const detailEl = detail && <Detail key={detail.food.id} d={detail} items={items ?? []} act={act} reload={() => reload(detail.food.id)} onBack={() => setOpenId(null)} />;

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
          {(() => {
            const views = [
              { k: 'todo', label: 'Te controleren', badge: todo + noVals },
              { k: 'merge', label: 'Dubbel', badge: merges?.groups.length },
              { k: 'ok', label: 'Label gecheckt' },
              { k: 'all', label: 'Alles' },
            ];
            const onView = (v: string) => (setView(v), setOpenId(null));
            return desktop ? <PillTabs label="Weergave" value={view} onChange={onView} items={views} /> : <ViewSelect views={views} value={view} onChange={onView} />;
          })()}
        </div>
        {down && (
          <p className="banner warn" role="status"><I n="wifiOff" s={18} /><span>De voedingswaardes konden niet worden geladen. <button type="button" className="link" onClick={() => (void load(), void loadMerges())}>Probeer opnieuw</button></span></p>
        )}
        {view === 'merge' ? (merges || !down) && <MergeView data={merges} act={act} /> : (items || !down) && list}
      </div>
  );
  const shownId = view !== 'merge' ? openId : null;
  return (
    <SplitView id={shownId} full={full} setFull={setFull} onClose={() => setOpenId(null)} desktop={desktop} label="Product" backLabel="Voedingswaardes"
      list={main} pane={detailEl ? (desktop ? detailEl : <div className="screen push-page">{detailEl}</div>) : <p className="pane-hint">Laden…</p>} />
  );
}

/** On phones the views don't fit side by side: one row shows the current view and unfolds the others below it. */
function ViewSelect({ views, value, onChange }: { views: { k: string; label: string; badge?: number }[]; value: string; onChange: (k: string) => void }) {
  const [open, setOpen] = useState(false);
  const cur = views.find((v) => v.k === value)!;
  const rest = views.filter((v) => v.k !== value);
  const n = (v: { badge?: number }) => (v.badge ? ` · ${v.badge}` : '');
  return (
    <div className={`vsel ${open ? 'open' : ''}`}>
      <button type="button" className="vsel-b" aria-expanded={open} aria-controls="vsel-l" aria-label={`Weergave: ${cur.label}`} onClick={() => setOpen(!open)}>
        <b>{cur.label}{n(cur)}</b>
        <span className="vsel-r">{rest.map((v) => v.label.replace('Label gecheckt', 'Gecheckt') + n(v)).join(' · ')}</span>
        <I n="chevronDown" s={16} w={2.4} />
      </button>
      <div className="vsel-d" id="vsel-l" aria-hidden={!open}><div>
        <ul role="listbox" aria-label="Weergave">
          {views.map((v) => (
            <li key={v.k}>
              <button type="button" role="option" aria-selected={v.k === value} tabIndex={open ? 0 : -1} onClick={() => (onChange(v.k), setOpen(false))}>
                <span className="vsel-tick">{v.k === value && <I n="check" s={15} w={2.6} />}</span>
                {v.label}{!!v.badge && <span className="pill-badge">{v.badge}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div></div>
    </div>
  );
}

function Detail({ d, items, act, reload, onBack }: { d: FoodDetail; items: QueueItem[]; act: (b: FoodAction, id?: number) => Promise<void>; reload: () => Promise<void>; onBack: () => void }) {
  const { say } = useApp();
  const [editing, setEditing] = useState<string | null>(null);
  const { desktop } = useUi();
  const { food, members, sources, portions, candidates } = d;
  const [adding, setAdding] = useState(false);
  const [merging, setMerging] = useState(false);
  const addRef = useRef<HTMLElement>(null);
  const mergeRef = useRef<HTMLDivElement>(null);
  /** Unfolds at the bottom of the page, so go there once it is open, ready to type. */
  const reveal = (at: { current: HTMLElement | null }) => window.setTimeout(() => {
    at.current?.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
    at.current?.querySelector('input')?.focus({ preventScroll: true });
  }, 320);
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
          <p className="meta">Albert Heijn, NEVO en je zelfgemaakte producten zijn vertrouwd en tellen als label gecheckt. Yazio komt uit je eigen log. Tik op het vinkje als het label klopt. Heb je een vaste voorkeur voor een merk, geef het een hartje: de Caloriënteller kiest het dan als je dit product nog niet eerder gebruikte.</p>
          <ul className="vlist">
            {sources.map((src: FoodSourceRow) => {
              const key = k(src.source, src.source_ref);
              const ref = { source: src.source, source_ref: src.source_ref };
              const inUse = key === activeK;
              return (
                <li key={`${src.member_id}-${key}`} className="vli">
                  <SwipeRow desktop={desktop} still={editing === key} label={src.source_name ?? 'Variant'} del="Verwijderen"
                    second={src.kcal != null && editing !== key ? { label: 'Aanpassen', icon: 'pencil', run: () => setEditing(key) } : undefined}
                    onRemove={() => act({ action: 'remove', ...ref }).then(() => say(`${src.source_name ?? 'Variant'} verwijderd`), (err) => { say('Verwijderen lukte niet'); throw err; })}>{(del: ReactNode) => <div className={`vcard ${inUse ? 'inuse' : ''}`} data-ah={ahIdOf(key) ?? undefined}>
                  <div className="vcard-h">
                    <SrcTag src={src.source} edited={!!src.edited} k={src.source_ref} />
                    <span className="vcard-n">{src.source_name ?? '–'}{src.brand && <span className="meta"> · {src.brand}</span>}</span>
                    {inUse && <span className="tag tag-plan">{why === 'laatst' ? 'Laatst gebruikt' : 'Standaard'}</span>}
                    {src.kcal != null && (
                      <button type="button" className={`vcheck ${src.approved ? 'on' : ''}`} aria-pressed={!!src.approved} onClick={() => void act({ action: src.approved ? 'unapprove' : 'approve', ...ref }).catch(() => undefined)}>
                        <span className="vcheck-i"><I n="check" s={13} w={3} /></span>
                        <span>{src.approved ? 'Label gecheckt' : 'Label checken'}</span>
                      </button>
                    )}
                  </div>
                  {editing === key ? (() => {
                    const vkey = `${food.id}:${src.source}:${src.source_ref ?? ''}`;
                    const u = ing ? usesOf(ing, vkey) : { meals: 0, recipes: 0 };
                    const parts = [u.meals && `${u.meals} ${u.meals === 1 ? 'maaltijd' : 'maaltijden'}`, u.recipes && `${u.recipes} ${u.recipes === 1 ? 'recept' : 'recepten'}`].filter(Boolean);
                    return (
                      <ProductForm heading={<>{src.source_name} aanpassen</>} grams={100} submitLabel="Waarden bewaren" editing unit={src.basis_unit === 'ml' ? 'ml' : 'g'} autoFocus="name"
                        initial={draftOfValues({ name: src.source_name ?? food.name, brand: src.brand ?? null, kcal: src.kcal, c: src.carb, p: src.protein, f: src.fat, sugar: src.sugar, fiber: src.fiber, sat: src.satfat, unsat: src.unsatfat, serving: src.serving_g })}
                        note={parts.length ? <>In gebruik in {parts.join(' en ')}. Nieuwe waarden gelden daar ook; de hoeveelheden blijven per maaltijd.</> : undefined}
                        onCancel={() => setEditing(null)}
                        onSubmit={async (dr) => {
                          await editProduct(ing ?? food.name.toLowerCase(), vkey, { title: dr.name.trim(), brand: dr.brand.trim() || (src.source === 'ah' ? 'AH' : null), unit: src.basis_unit ?? 'g', ...numsOf(dr) });
                          say(`${dr.name.trim()} aangepast`);
                          setEditing(null);
                          await reload();
                        }} />
                    );
                  })() : src.kcal == null ? <p className="meta">Geen voedingswaarden</p> : (
                    <p className="vnums"><MacroLine m={{ kcal: src.kcal, c: src.carb ?? 0, p: src.protein ?? 0, f: src.fat ?? 0 }} suffix={`per 100 ${src.basis_unit ?? 'g'}`} /></p>
                  )}
                  {src.vs_yazio?.kcal != null && <p className="meta">Tegenover Yazio: {pct(src.vs_yazio.kcal)} kcal, {pct(src.vs_yazio.protein)} eiwitten</p>}
                  {src.sales_unit_size && <p className="meta">Verpakking: {src.sales_unit_size}</p>}
                  <div className="vcard-a">
                    <Heart on={!!src.favorite} label={['Voorkeur', 'Voorkeur maken']} onToggle={() => void act({ action: src.favorite ? 'unfavorite' : 'favorite', ...ref }).catch(() => undefined)} />
                    {del}
                  </div>
                  </div>}</SwipeRow>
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
                  <span className="clist-t"><span>{c.title}</span><MacroLine m={{ kcal: c.kcal ?? 0, c: c.carb ?? 0, p: c.protein ?? 0, f: c.fat ?? 0 }} /></span>
                  <Btn variant="ghost" icon="plus" done="Toegevoegd" run={() => act({ action: 'confirm', source: 'nevo', source_ref: c.source_ref })}>Toevoegen</Btn>
                </li>
              ))}
            </ul>
          </section>
        )}
        {ah.length > 0 && (
          <section className="dsec">
            <h3>Andere AH-producten</h3>
            <p className="meta">{MISSING}. Vul ze aan via Variant toevoegen.</p>
            <ul className="clist">{ah.map((c) => <li key={c.source_ref}><span className="clist-t"><span>{c.title}</span><span className="meta">{c.category}</span></span></li>)}</ul>
          </section>
        )}
        {members.length > 0 && (
          <section className="dsec">
            <h3>Samengevoegd</h3>
            <ul className="clist">
              {members.map((m) => (
                <li key={m.id} className="cl-sw">
                  <SwipeRow desktop={desktop} label={m.name} del="Losmaken" delIcon="undo" onRemove={() => act({ action: 'unmerge', member_id: m.id }).catch((err) => { say('Losmaken lukte niet'); throw err; })}>
                    <span className="clist-t"><span>{m.name}{m.brand ? ` · ${m.brand}` : ''}</span><span className="meta">{m.times_logged}× gelogd</span></span>
                  </SwipeRow>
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
        <Unfold open={adding}>
          <section className="dsec addv" ref={addRef}><AddToFood foodId={food.id} name={food.name} have={sources.map((x) => `${food.id}:${x.source}:${x.source_ref ?? ''}`)} onDone={() => (setAdding(false), void reload())} /></section>
        </Unfold>
        <Unfold open={merging}><div ref={mergeRef}><MergeWith self={food.id} items={items} act={act} /></div></Unfold>
      </div>
      <div className="action-bar rec-bar">
        <BarActions
          second={<Btn variant="ghost" icon="merge" full onClick={() => (setMerging(true), setAdding(false), reveal(mergeRef))}>Samenvoegen</Btn>}
          main={<Btn variant="primary" icon="plus" full onClick={() => (setAdding(true), setMerging(false), reveal(addRef))}>Variant toevoegen</Btn>} />
      </div>
    </div>
  );
}

function MergeWith({ self, items, act }: { self: number; items: QueueItem[]; act: (b: FoodAction) => Promise<void> }) {
  const [q, setQ] = useState('');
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
              <span className="clist-t"><span>{it.name}</span><span className="meta">{it.brand ? `${it.brand} · ` : ''}{it.times_logged}×</span>{it.kcal != null && <MacroLine m={foodMacros(it.id, it)} />}</span>
              <Btn variant="ghost" icon="merge" done="Samengevoegd" run={() => act({ action: 'merge', ids: [it.id] }).then(() => setQ(''))}>Samenvoegen</Btn>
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
          <p className="meta mintro">Deze lijken hetzelfde product. Samenvoegen zet ze onder één product met alle varianten. Zet uit wat er niet bij hoort.</p>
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
                          <input type="checkbox" role="switch" className="tgi" checked={!offm} disabled={m.id === g.rootId} onChange={() => setSkip((x) => {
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
