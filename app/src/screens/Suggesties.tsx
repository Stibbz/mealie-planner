import { Fragment, useEffect, useState } from 'react';
import { ensureRecipe, pickVariant, recipeMacros, todayIso, useCounter } from '../lib/counter';
import { DAYS, DAYS_LONG, fmtQty, inHuis, PROT, status, toggleIng, type Recipe } from '../lib/model';
import { fuzzy } from '../lib/search';
import { useApp, type Plan } from '../state';
import { useReady, useUi } from '../ui/ctx';
import { Btn, Heart, Menu, PillTabs, Reveal, SearchExpand, SplitView, usePick } from '../ui/fx';
import { I } from '../ui/icons';
import { Dot, Empty, Header, MacroBar, NestPage, Photo } from '../ui/parts';

export const plannedDay = (plan: Plan, id: string) => {
  const d = Object.entries(plan).find(([, x]) => x.recipeId === id)?.[0];
  return d == null ? null : +d;
};
/** Index of today in the planner week, or -1 when the planner already shows next week. */
export function useToday() {
  const { week } = useApp();
  return week.findIndex((w) => w.iso === todayIso());
}
export const pctOf = (e: { haveN: number; req: unknown[] }) => (e.req.length ? e.haveN / e.req.length : 1);

const listNames = (ns: string[]) => {
  const n = ns.map((x) => x.toLowerCase());
  return n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} en ${n[n.length - 1]}`;
};

function Card({ r, pick, sel, withK }: { r: Recipe; pick: { onClick: (e: { detail: number }) => void; onDoubleClick: () => void }; sel: boolean; withK?: string[] }) {
  const { s, evalR, lab } = useApp();
  const t = useToday();
  const e = evalR(r);
  const day = plannedDay(s.plan, r.id);
  return (
    <article className={`rcard ${sel ? 'sel' : ''}`}>
      <button type="button" className="rcard-b" {...pick} aria-current={sel || undefined}>
        <Photo r={r} h={118} />
        <span className="rcard-tags">
          {day != null && <span className="tag tag-plan">{day === t ? 'Vanavond' : `Gepland ${DAYS[day].toLowerCase()}`}</span>}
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

/** "Koken met": pick a few ingredients; recipes with all of them come first, then fewer. */
function CookWith({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { foods, lab } = useApp();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const sugg = q.trim() ? foods.filter((f) => !value.includes(f.k) && fuzzy(q, f.label, f.cat)).slice(0, 6) : [];
  const add = (k: string) => (onChange([...value, k]), setQ(''), setActive(0));
  const none = q.trim().length >= 2 && sugg.length === 0;
  return (
    <div className="cw">
      <div className="cw-box" role="group" aria-label="Koken met" onClick={(e) => (e.currentTarget.querySelector('input') as HTMLInputElement)?.focus()}>
        <span className="cw-l">Koken met</span>
        {value.map((k) => (
          <span key={k} className="cw-tok">
            {lab(k)}
            <button type="button" aria-label={`${lab(k)} weghalen`} onClick={() => onChange(value.filter((x) => x !== k))}><I n="x" s={13} w={2.6} /></button>
          </span>
        ))}
        <span className="cw-in">
          <input
            value={q}
            placeholder={value.length ? 'nog een ingrediënt' : 'bijvoorbeeld kip, paprika, rijst'}
            aria-label="Ingrediënt toevoegen"
            aria-autocomplete="list"
            aria-expanded={sugg.length > 0}
            aria-invalid={none}
            onChange={(e) => (setQ(e.target.value), setActive(0))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && sugg[active]) (e.preventDefault(), add(sugg[active].k));
              else if (e.key === 'ArrowDown') (e.preventDefault(), setActive((a) => Math.min(sugg.length - 1, a + 1)));
              else if (e.key === 'ArrowUp') (e.preventDefault(), setActive((a) => Math.max(0, a - 1)));
              else if (e.key === 'Backspace' && !q && value.length) onChange(value.slice(0, -1));
              else if (e.key === 'Escape' && q) (e.preventDefault(), e.stopPropagation(), setQ(''));
            }}
          />
          {sugg.length > 0 && (
            <ul className="cw-sug" role="listbox" aria-label="Ingrediënten">
              {sugg.map((i, n) => (
                <li key={i.k} role="option" aria-selected={n === active}>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => add(i.k)}><I n="plus" s={14} w={2.6} />{i.label}{i.cat && <small>{i.cat}</small>}</button>
                </li>
              ))}
            </ul>
          )}
        </span>
        {value.length > 0 && <button type="button" className="link cw-x" onClick={() => onChange([])}>Wissen</button>}
      </div>
      <span className={`field-msg ${none ? 'warn' : ''}`} aria-live="polite">
        {none ? `Geen ingrediënt gevonden voor “${q}”. Probeer een ander woord.` : value.length ? `Eerst recepten met ${value.length > 1 ? `alle ${value.length}` : 'dit ingrediënt'}, daarna met minder.` : ''}
      </span>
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
  const { q, setQ, desktop, recipe, openRecipe } = useUi();
  const ready = useReady(!s.loading);
  const [sort, setSort] = useState('match');
  const toggleTag = (t: string) =>
    set((st) => {
      const on = st.tags.includes(t);
      let tags = on ? st.tags.filter((x) => x !== t) : [...st.tags, t];
      if (!on && PROT.includes(t.toLowerCase())) tags = tags.filter((x) => x === t || !PROT.includes(x.toLowerCase()));
      return { tags };
    });
  const meal = meals.includes(s.meal) ? s.meal : '';
  const cards = s.recipes
    .filter((r) => passFilters(r, meal, s.tags, s.favs))
    .filter((r) => fuzzy(q, r.t, r.tags.join(' '), ...r.ings.map((i) => i.label)))
    .map((r) => ({ r, e: evalR(r) }))
    .filter(({ e }) => !s.prefs.onlyFull || e.missing.length === 0);
  const byT = (a: { r: Recipe }, b: { r: Recipe }) => a.r.t.localeCompare(b.r.t, 'nl');
  const withOf = (r: Recipe) => s.cookWith.filter((k) => r.ings.some((i) => i.k === k));
  cards.sort(
    sort === 'tijd'
      ? (a, b) => (a.r.min ?? 999) - (b.r.min ?? 999) || byT(a, b)
      : sort === 'naam'
        ? byT
        : (a, b) => a.e.missing.length - b.e.missing.length || pctOf(b.e) - pctOf(a.e) || byT(a, b),
  );
  if (s.cookWith.length) cards.sort((a, b) => withOf(b.r).length - withOf(a.r).length);
  const haveN = Object.keys(s.have).length;
  const stN = Object.keys(s.staples).filter((k) => !s.out[k]).length;
  const sel = recipe ? byId.get(recipe) ?? null : null;

  const [full, setFull] = useState(false);
  const pick = usePick<string>(recipe, (id) => openRecipe(id), () => openRecipe(null), setFull);
  const chips = [...filters, 'Favorieten'];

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
        <CookWith value={s.cookWith} onChange={(v) => set({ cookWith: v })} />
        <div className="chips" role="group" aria-label="Filters">
          {chips.map((t) => (
            <button key={t} type="button" className="chip" aria-pressed={s.tags.includes(t)} onClick={() => toggleTag(t)}>
              {s.tags.includes(t) && <I n="check" s={14} w={2.8} />}
              {t.toLowerCase() === 'vegetarisch' ? 'Vega' : t}
            </button>
          ))}
        </div>
      </div>
      <Reveal ready={ready} label="Recepten laden uit Mealie" skeleton={<SkelCards />}>
        {cards.length === 0 ? (
          <Empty
            icon="koken"
            title={s.recipes.length ? 'Geen recepten met deze filters' : 'Nog geen recepten'}
            text={q ? `Niets past bij “${q}”. Zoek op recept of ingrediënt; tikfouten mogen.` : s.recipes.length ? 'Zet een filter uit of kies een andere maaltijd.' : 'Voeg recepten toe in Mealie; ze verschijnen hier vanzelf.'}
            action={s.recipes.length ? <Btn variant="ghost" onClick={() => (set({ tags: [], meal: '', cookWith: [] }), setQ(''))}>Filters wissen</Btn> : undefined}
          />
        ) : (
          <div className="rgrid">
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
                  <Card r={r} sel={desktop && recipe === r.id} pick={pick(r.id)} withK={n > 0 && w.length < n ? w : undefined} />
                </Fragment>
              );
            })}
          </div>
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
      backLabel="Suggesties"
      pane={sel ? (desktop ? <Detail key={sel.id} r={sel} /> : <div className="screen push-page"><Detail key={sel.id} r={sel} /></div>) : null}
      list={
        <div className="screen">
          <Header title="Suggesties" sub={`Op basis van ${haveN} in huis + ${stN} meestal in huis${desktop ? ' · dubbelklik opent een recept op volledig scherm' : ''}`}>
            <SearchExpand value={q} onChange={setQ} placeholder="Zoek recept of ingrediënt" />
            <Menu
              label="Sorteren"
              icon="sort"
              text="Sorteer"
              heading="Sorteer op"
              items={[
                ['match', 'Beste match'],
                ['tijd', 'Snelst klaar'],
                ['naam', 'Naam'],
              ].map(([k, l]) => ({ label: l, checked: sort === k, onSelect: () => setSort(k) }))}
            />
          </Header>
          {grid}
        </div>
      }
    />
  );
}

export function Detail({ r }: { r: Recipe }) {
  const { s, set, say, evalR, setFavs, cooked, recipeUrl } = useApp();
  const { desktop, openRecipe, plan, go } = useUi();
  useCounter();
  const t = useToday();
  const [serv, setServ] = useState(r.srv ?? 1);
  const [done, setDone] = useState<Record<number, true>>({});
  useEffect(() => void ensureRecipe(r), [r]);
  const e = evalR(r);
  const f = r.srv ? serv / r.srv : 1;
  const day = plannedDay(s.plan, r.id);
  const tonight = day != null && day === t;
  const fav = s.favs.includes(r.id);
  const nm = recipeMacros(r);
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
              <span className="ib-l">Suggesties</span>
            </button>
          ) : <span />}
          <div className="detail-tools">
            <Heart on={fav} onToggle={() => void setFavs(fav ? s.favs.filter((x) => x !== r.id) : [...s.favs, r.id])} />
            <Menu
              label="Meer acties"
              items={[
                { label: 'Openen in Mealie', icon: 'external', onSelect: () => window.open(recipeUrl(r), '_blank', 'noopener') },
                {
                  label: 'Ingrediënten kopiëren',
                  icon: 'lijst',
                  onSelect: () => (navigator.clipboard?.writeText(r.ings.map((i) => `${i.q != null ? `${fmtQty(i.q, f)} ${i.unit} ` : ''}${i.label}`.trim()).join('\n')).catch(() => undefined), say('Ingrediënten gekopieerd')),
                },
              ]}
            />
          </div>
        </div>
        <Photo r={r} h={desktop ? 200 : 220} big />
        <p className="eyebrow">{tonight ? 'Vanavond' : day != null ? `Gepland op ${DAYS_LONG[day]}` : 'Recept'}{r.tags.length ? ` · ${r.tags.join(' · ')}` : ''}</p>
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
      <div className="action-bar">
        {tonight ? (
          <>
            <Btn variant="ghost" icon="swap" onClick={() => plan(r.id)}>Verplaatsen</Btn>
            <Btn variant="primary" icon="check" full onClick={() => (cooked(r), openRecipe(null))}>Gekookt</Btn>
          </>
        ) : (
          <>
            <Btn variant="ghost" icon="check" onClick={() => (cooked(r), openRecipe(null))}>Gekookt</Btn>
            <Btn variant="primary" icon="week" full onClick={() => plan(r.id)}>{day != null ? 'Verplaatsen' : 'Inplannen'}</Btn>
          </>
        )}
      </div>
    </div>
  );
}

/** Pick a day for a recipe. Starts on the first free day from today. */
export function PlanPage({ rid, day: fixed, back, onClose }: { rid: string; day?: number; back: string; onClose: () => void }) {
  const { s, byId, evalR, week, applyPlan } = useApp();
  const r = byId.get(rid)!;
  const t = useToday();
  const from = Math.max(0, t);
  const cur = plannedDay(s.plan, rid);
  const firstFree = [...Array(7).keys()].find((d) => d >= from && !s.plan[d] && d !== cur);
  const [d, setD] = useState<number>(fixed ?? (cur != null ? firstFree ?? cur : firstFree ?? from));
  const otherId = s.plan[d] && s.plan[d].recipeId !== rid ? s.plan[d].recipeId : null;
  const other = otherId ? byId.get(otherId) ?? null : null;
  const moveTo = other ? (cur != null ? cur : [...Array(7).keys()].find((x) => x >= from && x !== d && !s.plan[x])) : undefined;
  const e = evalR(r);
  const save = () => {
    if (d === cur) return onClose();
    const next: Plan = { ...s.plan };
    if (cur != null) delete next[cur];
    if (other && moveTo != null) next[moveTo] = { recipeId: other.id };
    next[d] = { recipeId: rid };
    void applyPlan(next, `${r.t} staat op ${DAYS_LONG[d]}${other ? (moveTo != null ? `, ${other.t} schuift naar ${DAYS_LONG[moveTo]}` : `, ${other.t} is uit het plan`) : ''}`);
    onClose();
  };
  return (
    <NestPage back={back} onBack={onClose} title={cur != null ? 'Verplaatsen' : 'Inplannen'} sub={r.t} className="plan-page"
      foot={<Btn variant="primary" full icon="week" onClick={save}>{d === cur ? 'Laten staan' : `Op ${DAYS_LONG[d]} zetten`}</Btn>}>
      <div className="pp-body">
        <div className="days" role="radiogroup" aria-label="Dag">
          {week.map((w, i) => {
            const pid = s.plan[i]?.recipeId;
            const pr = pid ? byId.get(pid) : null;
            const past = i < t;
            return (
              <button key={i} type="button" role="radio" aria-checked={d === i} disabled={past} className={`day ${d === i ? 'on' : ''} ${pr ? 'filled' : ''}`} onClick={() => setD(i)}>
                <span className="day-n">{DAYS[i]}</span>
                <span className="day-d">{w.day}</span>
                <span className="day-x">{i === t ? 'vandaag' : pr ? pr.t.split(' ')[0] : 'vrij'}</span>
              </button>
            );
          })}
        </div>
        <p className="sheet-note" aria-live="polite">
          {other
            ? moveTo != null
              ? <>Op {DAYS_LONG[d]} staat <b>{other.t}</b>. Die schuift naar {DAYS_LONG[moveTo]}.</>
              : <>Op {DAYS_LONG[d]} staat <b>{other.t}</b>. Die gaat uit het plan.</>
            : <>{DAYS_LONG[d][0].toUpperCase() + DAYS_LONG[d].slice(1)} {week[d].date} is vrij.</>}
          {e.missing.length > 0 && <> {e.missing.length} {e.missing.length === 1 ? 'ingrediënt komt' : 'ingrediënten komen'} op je lijst.</>}
        </p>
      </div>
    </NestPage>
  );
}
