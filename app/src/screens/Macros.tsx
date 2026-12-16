import { useCallback, useEffect, useMemo, useState } from 'react';
import { SearchField } from '../components/Chrome';
import {
  actOnFood,
  getMergeSuggestions,
  getNutritionFood,
  getNutritionQueue,
  getNutritionSummary,
  MealieError,
  type CandidateRow,
  type FoodAction,
  type FoodDetail,
  type FoodSourceName,
  type FoodSourceRow,
  type Macros as MacroVals,
  type MergeSuggestions,
  type NutritionSummary,
  type QueueItem,
} from '../lib/mealie';
import { useApp } from '../state';

const SOURCE_LABEL: Record<FoodSourceName, string> = {
  manual: 'Etiket',
  ah: 'Albert Heijn',
  nevo: 'NEVO',
  yazio: 'Yazio',
};

const CLASS_LABEL: Record<string, string> = {
  ah_own: 'AH huismerk',
  national_brand: 'A-merk',
  other_retailer: 'Andere winkel',
  foodservice: 'Horeca',
  generic: 'Generiek',
};

const num = (v: number | null | undefined, digits = 0) =>
  v == null ? '–' : v.toFixed(digits).replace('.', ',');

const signed = (v: number | null | undefined) =>
  v == null ? null : `${v > 0 ? '+' : ''}${v.toFixed(0)}%`;

function Badge({ item }: { item: QueueItem }) {
  if (!item.macro_source) return <span className="mac-badge warn">Geen waarden</span>;
  if (item.approved) return <span className="mac-badge ok">Goedgekeurd</span>;
  return <span className="mac-badge warn">Niet geverifieerd</span>;
}

function MacroLine({ m, unit = 'g' }: { m: MacroVals; unit?: string }) {
  return (
    <span className="mac-nums">
      <b>{num(m.kcal)}</b> kcal
      <span>E {num(m.protein, 1)}</span>
      <span>K {num(m.carb, 1)}</span>
      <span>V {num(m.fat, 1)}</span>
      <span className="mac-basis">per 100 {unit}</span>
    </span>
  );
}

const EMPTY_FORM = { kcal: '', protein: '', carb: '', fat: '', satfat: '', sugar: '', fiber: '', salt: '' };

function Detail({
  detail,
  busy,
  onAct,
}: {
  detail: FoodDetail;
  busy: boolean;
  onAct: (body: FoodAction) => void;
}) {
  const { food, members, sources, portions, candidates } = detail;
  const [manual, setManual] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM });

  const key = (src: string, ref: string | null | undefined) => `${src}|${ref ?? ''}`;
  const active = sources.find((x) => !x.is_substitute && x.kcal != null);
  const activeKey = active ? key(active.source, active.source_ref) : null;

  // A candidate that is already a source of this food is not an alternative to it.
  const known = new Set(sources.map((x) => key(x.source, x.source_ref)));
  const dedupe = (rows: CandidateRow[]) => {
    const seen = new Set<string>();
    return rows.filter((c) => {
      if (known.has(key(c.source, c.source_ref))) return false;
      const t = c.title.trim().toLowerCase();
      if (seen.has(t)) return false;
      seen.add(t);
      return true;
    });
  };
  const nevoCands = dedupe(candidates.filter((c) => c.source === 'nevo' && c.kcal != null));
  const ahCands = dedupe(candidates.filter((c) => c.source === 'ah'));

  const field = (k: keyof typeof EMPTY_FORM, label: string, required = false) => (
    <label className="mac-field" key={k}>
      <span>
        {label}
        {required && ' *'}
      </span>
      <input
        inputMode="decimal"
        value={form[k]}
        placeholder="0"
        onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))}
      />
    </label>
  );

  return (
    <div className="mac-detail">
      <div className="mac-detail-head">
        <div>
          <h2>{food.name}</h2>
          <p className="mac-meta">
            {food.brand ? `${food.brand} · ` : ''}
            {CLASS_LABEL[food.class] ?? food.class} · {food.times_logged}× gelogd
            {members.length > 0 && ` · ${members.length + 1} samengevoegd`}
          </p>
        </div>
        <Badge item={food} />
      </div>

      {members.length > 0 && (
        <section className="mac-block">
          <h3>Samengevoegd</h3>
          <ul className="mac-portions">
            {members.map((m) => (
              <li key={m.id}>
                <span>
                  {m.name}
                  {m.brand ? ` · ${m.brand}` : ''}
                </span>
                <b>{m.times_logged}×</b>
                <button
                  type="button"
                  className="btn-text btn-44"
                  disabled={busy}
                  onClick={() => onAct({ action: 'unmerge', member_id: m.id })}
                >
                  Losmaken
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mac-block">
        <h3>Varianten</h3>
        <p className="mac-meta">
          Albert Heijn en NEVO zijn vertrouwd en staan al goedgekeurd. Yazio komt uit je eigen log en
          is niet geverifieerd.
        </p>
        {!active && <p className="mac-meta">Nog geen bron met waarden.</p>}
        <ul className="mac-srclist">
          {sources.map((src: FoodSourceRow) => {
            const chosen = key(src.source, src.source_ref) === activeKey;
            return (
              <li key={`${src.member_id}-${key(src.source, src.source_ref)}`} className={chosen ? 'is-chosen' : ''}>
                <div className="mac-src-top">
                  <div className="mac-src-name">
                    <span className={`mac-chip src-${src.source}`}>{SOURCE_LABEL[src.source]}</span>
                    <span>{src.source_name ?? '–'}</span>
                  </div>
                  <span className={`mac-badge ${src.approved ? 'ok' : 'warn'}`}>
                    {src.approved ? 'Goedgekeurd' : 'Niet geverifieerd'}
                  </span>
                </div>
                {src.kcal == null ? (
                  <span className="mac-meta">geen voedingswaarden</span>
                ) : (
                  <MacroLine m={src} unit={src.basis_unit ?? 'g'} />
                )}
                {src.vs_yazio && src.vs_yazio.kcal != null && (
                  <p className="mac-meta">
                    Tegenover Yazio: {signed(src.vs_yazio.kcal)} kcal, {signed(src.vs_yazio.protein)} eiwit
                  </p>
                )}
                {src.sales_unit_size && <p className="mac-meta">Verpakking: {src.sales_unit_size}</p>}
                <div className="mac-src-actions">
                  {chosen ? (
                    <span className="mac-chosen-tag">In gebruik</span>
                  ) : (
                    src.kcal != null && (
                      <button
                        type="button"
                        className="btn-text btn-44"
                        disabled={busy}
                        onClick={() => onAct({ action: 'confirm', source: src.source, source_ref: src.source_ref })}
                      >
                        Deze gebruiken
                      </button>
                    )
                  )}
                  {src.kcal != null && (
                    <button
                      type="button"
                      className="btn-text btn-44"
                      disabled={busy}
                      onClick={() =>
                        onAct({
                          action: src.approved ? 'unapprove' : 'approve',
                          source: src.source,
                          source_ref: src.source_ref,
                        })
                      }
                    >
                      {src.approved ? 'Goedkeuring intrekken' : 'Goedkeuren'}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {nevoCands.length > 0 && (
        <section className="mac-block">
          <h3>Andere NEVO-varianten</h3>
          <p className="mac-meta">Rauw of gekookt, met of zonder schil: kies wat je echt eet.</p>
          <ul className="mac-cands">
            {nevoCands.map((c) => (
              <li key={c.source_ref}>
                <div className="mac-cand-text">
                  <span className="mac-cand-title">{c.title}</span>
                  <MacroLine m={c} unit={c.basis_unit ?? 'g'} />
                </div>
                <button
                  type="button"
                  className="btn-secondary btn-44"
                  disabled={busy}
                  onClick={() => onAct({ action: 'confirm', source: 'nevo', source_ref: c.source_ref })}
                >
                  Kies
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {ahCands.length > 0 && (
        <section className="mac-block">
          <h3>Andere AH-producten</h3>
          <p className="mac-meta">
            Voedingswaarden hiervan zijn nog niet opgehaald. Klopt geen enkele variant, vul dan het etiket in.
          </p>
          <ul className="mac-cands">
            {ahCands.map((c) => (
              <li key={c.source_ref}>
                <div className="mac-cand-text">
                  <span className="mac-cand-title">{c.title}</span>
                  <span className="mac-meta">{c.category ?? ''}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {portions.length > 0 && (
        <section className="mac-block">
          <h3>Porties</h3>
          <ul className="mac-portions">
            {portions.map((p) => (
              <li key={`${p.source}-${p.name}`} className={p.is_suspect ? 'dim' : ''}>
                <span>{p.name}</span>
                <b>{num(p.grams, 0)} g</b>
                <span className="mac-meta">{p.source}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mac-block">
        <h3>Van het etiket</h3>
        {manual ? (
          <>
            <div className="mac-form">
              {field('kcal', 'kcal', true)}
              {field('protein', 'Eiwit')}
              {field('carb', 'Koolhydraten')}
              {field('fat', 'Vet')}
              {field('satfat', 'Verzadigd')}
              {field('sugar', 'Suikers')}
              {field('fiber', 'Vezels')}
              {field('salt', 'Zout')}
            </div>
            <p className="mac-meta">Per 100 {food.base_unit}. Komma mag: 10,5 en &lt; 0,5 worden begrepen.</p>
            <div className="mac-actions">
              <button
                type="button"
                className="btn-primary btn-44"
                disabled={busy || !form.kcal.trim()}
                onClick={() =>
                  onAct({ action: 'manual', label: 'etiket', macros: { ...form, basis_unit: food.base_unit } })
                }
              >
                Opslaan als juist
              </button>
              <button type="button" className="btn-text btn-44" onClick={() => setManual(false)}>
                Annuleren
              </button>
            </div>
          </>
        ) : (
          <button type="button" className="btn-secondary btn-44" onClick={() => setManual(true)}>
            Zelf invullen
          </button>
        )}
      </section>
    </div>
  );
}

function MergeView({
  data,
  busy,
  onMerge,
}: {
  data: MergeSuggestions | null;
  busy: boolean;
  onMerge: (rootId: number, ids: number[]) => void;
}) {
  if (!data) return <p className="mac-meta mac-hint">Zoeken naar dubbele producten…</p>;
  if (!data.groups.length) return <p className="mac-meta mac-hint">Geen dubbele producten gevonden.</p>;
  return (
    <div className="mac-merge">
      <p className="mac-meta mac-merge-intro">
        Deze lijken hetzelfde product. Samenvoegen zet ze onder één ingrediënt met alle varianten eronder;
        losmaken kan altijd.
      </p>
      {data.groups.map((g) => (
        <section key={g.rootId} className="mac-merge-group">
          <div className="mac-merge-head">
            <div>
              <b>{g.members[0].name}</b>
              <span className="mac-meta"> · {g.total}× samen</span>
            </div>
            <button
              type="button"
              className="btn-secondary btn-44"
              disabled={busy}
              onClick={() => onMerge(g.rootId, g.members.filter((m) => m.id !== g.rootId).map((m) => m.id))}
            >
              Samenvoegen
            </button>
          </div>
          {g.warn && (
            <p className="mac-meta warn-text">
              Let op: de energiewaarden lopen uiteen. Controleer of dit echt hetzelfde product is.
            </p>
          )}
          <ul className="mac-portions">
            {g.members.map((m) => (
              <li key={m.id}>
                <span>
                  {m.name}
                  {m.brand ? ` · ${m.brand}` : ''}
                </span>
                <b>{m.kcal == null ? '–' : `${Math.round(m.kcal)} kcal`}</b>
                <span className="mac-meta">{m.times_logged}×</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {data.refused.length > 0 && (
        <section className="mac-merge-group">
          <h3>Lijken op elkaar, niet voorgesteld</h3>
          <p className="mac-meta">
            De energiewaarden verschillen te veel. Soms is dat terecht (Griekse yoghurt 0% tegen vol), soms
            wijst het op een foute waarde.
          </p>
          <ul className="mac-portions">
            {data.refused.map((r, i) => (
              <li key={i}>
                <span>
                  {r.a.name} ↔ {r.b.name}
                </span>
                <b>
                  {r.a.kcal == null ? '–' : Math.round(r.a.kcal)} / {r.b.kcal == null ? '–' : Math.round(r.b.kcal)} kcal
                </b>
                <span className="mac-meta">{r.ratio}×</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function Macros() {
  const { s, set, desktop } = useApp();
  const token = s.token;
  const [summary, setSummary] = useState<NutritionSummary | null>(null);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [merges, setMerges] = useState<MergeSuggestions | null>(null);
  const [filter, setFilter] = useState('unverified');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const [detail, setDetail] = useState<FoodDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const [sum, queue] = await Promise.all([
        getNutritionSummary(token),
        getNutritionQueue(token, 'all', 500, 0),
      ]);
      setSummary(sum);
      setItems(queue.items);
      setError('');
    } catch (e) {
      setError(e instanceof MealieError && e.status === 503 ? 'Er is nog geen voedingsdatabase.' : 'Laden mislukt.');
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (filter !== 'merges' || !token || merges) return;
    void getMergeSuggestions(token)
      .then(setMerges)
      .catch(() => setError('Samenvoegvoorstellen laden mislukt.'));
  }, [filter, token, merges]);

  useEffect(() => {
    if (openId == null || !token) {
      setDetail(null);
      return;
    }
    let live = true;
    void getNutritionFood(token, openId)
      .then((d) => live && setDetail(d))
      .catch(() => live && setError('Laden mislukt.'));
    return () => {
      live = false;
    };
  }, [openId, token]);

  const act = async (body: FoodAction) => {
    if (openId == null || !token) return;
    setBusy(true);
    try {
      setDetail(await actOnFood(token, openId, body));
      setMerges(null);
      await load();
      setError('');
    } catch (e) {
      setError(e instanceof MealieError ? `Opslaan mislukt (${e.status}).` : 'Opslaan mislukt.');
    } finally {
      setBusy(false);
    }
  };

  const doMerge = async (rootId: number, ids: number[]) => {
    if (!token || !ids.length) return;
    setBusy(true);
    try {
      await actOnFood(token, rootId, { action: 'merge', ids });
      setMerges(null);
      await load();
      void getMergeSuggestions(token).then(setMerges);
      setError('');
    } catch (e) {
      setError(e instanceof MealieError ? `Samenvoegen mislukt (${e.status}).` : 'Samenvoegen mislukt.');
    } finally {
      setBusy(false);
    }
  };

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const byState = items.filter((it) =>
      filter === 'unverified'
        ? it.reason !== 'approved'
        : filter === 'approved'
          ? it.reason === 'approved'
          : true,
    );
    if (!needle) return byState;
    return byState.filter((it) =>
      [it.name, it.brand, it.matched_as].some((v) => (v ?? '').toLowerCase().includes(needle)),
    );
  }, [items, filter, q]);

  const pct = useMemo(() => {
    if (!summary || !summary.logs) return 0;
    const approved = summary.byReason?.approved?.logs ?? 0;
    return Math.round((approved / summary.logs) * 100);
  }, [summary]);

  const unverified = summary?.byReason?.unverified?.foods ?? 0;

  const list = (
    <ul className="list mac-list">
      {shown.map((it) => (
        <li key={it.id} className="list-item">
          <button
            type="button"
            className={`row-btn row-56 ${openId === it.id ? 'is-open' : ''}`}
            aria-current={openId === it.id ? 'true' : undefined}
            onClick={() => setOpenId(openId === it.id ? null : it.id)}
          >
            <span className="row-text">
              <span className="row-label">
                {it.name}
                {!!it.merged_count && <span className="mac-merge-tag">+{it.merged_count}</span>}
              </span>
              <span className="row-sub">
                {it.times_logged}× · {it.matched_as ?? 'geen bron'}
                {it.kcal != null && ` · ${num(it.kcal)} kcal`}
              </span>
            </span>
            <Badge item={it} />
          </button>
        </li>
      ))}
      {shown.length === 0 && (
        <li className="mac-empty">{q.trim() ? `Niets gevonden voor "${q.trim()}".` : 'Niets in deze lijst.'}</li>
      )}
    </ul>
  );

  const showChrome = desktop || !detail;
  const body =
    filter === 'merges' ? (
      <MergeView data={merges} busy={busy} onMerge={doMerge} />
    ) : (
      list
    );

  return (
    <div className="screen-col mac-screen">
      <header className="hdr">
        <div className="hdr-text">
          <h1>Voedingswaarden</h1>
          {summary && (
            <p>
              {unverified} nog te controleren · {pct}% van wat je logde is goedgekeurd
              {q.trim() && filter !== 'merges' && ` · ${shown.length} gevonden`}
            </p>
          )}
        </div>
        <button type="button" className="btn-text btn-44" onClick={() => set({ screen: 'app' })}>
          Sluiten
        </button>
      </header>

      {summary && showChrome && (
        <div className="mac-progress" role="img" aria-label={`${pct} procent goedgekeurd`}>
          <span style={{ width: `${pct}%` }} />
        </div>
      )}

      {summary && !summary.nevoLoaded && <p className="mac-note">NEVO is nog niet geladen.</p>}
      {error && <p className="mac-note warn">{error}</p>}

      {showChrome && filter !== 'merges' && (
        <SearchField id="mac-search" label="Zoek een product" value={q} placeholder="Zoek een product" onChange={setQ} />
      )}

      {showChrome && (
        <div className="mac-filters">
          {[
            ['unverified', `Te controleren${unverified ? ` (${unverified})` : ''}`],
            ['merges', `Voorgestelde samenvoegingen${merges ? ` (${merges.groups.length})` : ''}`],
            ['approved', 'Goedgekeurd'],
            ['all', 'Alles'],
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              className="chip"
              aria-pressed={filter === k}
              onClick={() => {
                setFilter(k);
                setOpenId(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {filter === 'merges' ? (
        <div className="screen-scroll">{body}</div>
      ) : desktop ? (
        <div className="mac-split">
          <div className="mac-col-list">{body}</div>
          <div className="mac-col-detail">
            {detail ? (
              <Detail detail={detail} busy={busy} onAct={act} />
            ) : (
              <p className="mac-meta mac-hint">Kies een product om de varianten te zien.</p>
            )}
          </div>
        </div>
      ) : detail ? (
        <div className="screen-scroll">
          <button type="button" className="btn-text btn-44 mac-back" onClick={() => setOpenId(null)}>
            ← Terug naar de lijst
          </button>
          <Detail detail={detail} busy={busy} onAct={act} />
        </div>
      ) : (
        <div className="screen-scroll">{body}</div>
      )}
    </div>
  );
}
