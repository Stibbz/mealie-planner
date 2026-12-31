import { useEffect, useRef, useState } from 'react';
import { useShop } from '../lib/shop';
import { dayIn, DAYS, DAYS_LONG, weekRange } from '../lib/model';
import { recents } from '../lib/keep';
import { fuzzy, meant } from '../lib/search';
import { useApp, type Plan } from '../state';
import { useUi } from '../ui/ctx';
import { Btn, HoldButton, Nested, PillTabs, reduced, Reveal, SearchExpand, SkelRows, SwipeRow } from '../ui/fx';
import { I } from '../ui/icons';
import { fly, MainBar } from '../ui/motion';
import { Header, NestPage, Photo } from '../ui/parts';
import { pctOf, useToday } from './Suggesties';

interface Drag { rid: string; from: number | null; x: number; y: number; over: number | null }

/** Drag a recipe bubble onto a day. The bubble swings with how fast you move it. */
function useDragPlan(drop: (rid: string, from: number | null, to: number) => void, today: number, desktop: boolean) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const rot = useRef({ cur: 0, target: 0, lx: 0, lt: 0 });
  const live = useRef<Drag | null>(null);
  useEffect(() => {
    if (!drag) return;
    let id = 0;
    const loop = () => {
      const r = rot.current;
      r.target *= 0.86;
      r.cur += (r.target - r.cur) * 0.22;
      if (ghost.current) ghost.current.style.setProperty('--rot', `${r.cur.toFixed(2)}deg`);
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [!!drag]); // eslint-disable-line react-hooks/exhaustive-deps

  // Always there, not only once a drag has begun: a touch ignores listeners added after it started, and would scroll instead.
  useEffect(() => {
    const stopScroll = (e: TouchEvent) => { if (live.current && e.cancelable) e.preventDefault(); };
    document.addEventListener('touchmove', stopScroll, { passive: false });
    return () => document.removeEventListener('touchmove', stopScroll);
  }, []);

  const begin = (e: React.PointerEvent, rid: string, from: number | null) => {
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    const sx = e.clientX, sy = e.clientY, pid = e.pointerId;
    let started = false;
    // On phones you hold to drag, also with a mouse: a quick sideways move is the swipe that shows Weghalen.
    const atOnce = desktop && e.pointerType === 'mouse';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startDrag = (x: number, y: number) => {
      started = true;
      try { el.setPointerCapture(pid); } catch { /* ignore */ }
      rot.current = { cur: 0, target: 0, lx: x, lt: performance.now() };
      live.current = { rid, from, x, y, over: null };
      setDrag(live.current);
      navigator.vibrate?.(8);
    };
    if (!atOnce) timer = setTimeout(() => startDrag(sx, sy), 260);
    const move = (ev: PointerEvent) => {
      if (!started) {
        const dist = Math.hypot(ev.clientX - sx, ev.clientY - sy);
        if (atOnce ? dist > 5 : dist > 8) (atOnce ? startDrag(ev.clientX, ev.clientY) : cleanup());
        return;
      }
      const now = performance.now();
      const r = rot.current;
      const vx = (ev.clientX - r.lx) / Math.max(1, now - r.lt);
      r.lx = ev.clientX;
      r.lt = now;
      if (!reduced()) r.target = Math.max(-22, Math.min(22, r.target * 0.5 + vx * 14));
      const over = (document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-day]') as HTMLElement | null)?.dataset.day;
      live.current = { rid, from, x: ev.clientX, y: ev.clientY, over: over == null ? null : +over };
      setDrag(live.current);
    };
    const up = () => {
      const d = live.current;
      cleanup();
      if (started && d) {
        if (d.over != null && d.over !== d.from && d.over >= today) drop(d.rid, d.from, d.over);
        // swallow the click that follows a drag
        const stop = (ce: MouseEvent) => (ce.stopPropagation(), ce.preventDefault());
        window.addEventListener('click', stop, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 50);
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      live.current = null;
      setDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  return { drag, ghost, begin };
}

/** Puts a recipe on a day, also when it is planned on another; one already there swaps to where this one came from. */
function useDrop() {
  const { s, byId, applyPlan, week } = useApp();
  return (rid: string, from: number | null, to: number) => {
    const plan: Plan = { ...s.plan };
    const there = plan[to];
    if (from != null) {
      delete plan[from];
      if (there) plan[from] = { recipeId: there.recipeId };
    }
    plan[to] = { recipeId: rid };
    void applyPlan(plan, `${byId.get(rid)?.t ?? 'Recept'} staat op ${dayIn(week, to)}`);
  };
}

export function Week() {
  const { s, byId, evalR, week, applyPlan, meals } = useApp();
  const { desktop, openRecipe, go, plan, pg, setPg } = useUi();
  const pick = pg.pick ?? null;
  const setPick = (d: number | null) => setPg({ pick: d ?? undefined });
  const t = useToday();
  const drop = useDrop();
  const { drag, ghost, begin } = useDragPlan(drop, t, desktop);
  // This week or the next; a day keeps its number in both.
  const at = pg.next ? 7 : 0;
  const shown = week.slice(at, at + 7);
  const here = Object.keys(s.plan).map(Number).filter((d) => d >= at && d < at + 7);
  const planned = here.map((d) => s.plan[d].recipeId);
  const main = meals.find((m) => m.toLowerCase() === 'hoofdgerecht');
  const ideas = s.recipes.filter((r) => !planned.includes(r.id) && (!main || r.tags.includes(main)))
    .map((r) => ({ r, e: evalR(r) }))
    .sort((a, b) => a.e.missing.length - b.e.missing.length || pctOf(b.e) - pctOf(a.e))
    .slice(0, 6);
  const shopN = useShop().open.length;
  const free = shown.filter((_, n) => at + n >= t && !s.plan[at + n]).length;
  // Until Mealie has answered, an empty day may well have a recipe.
  const loading = s.dinner === null && !s.offline;
  const next = loading ? -1 : week.findIndex((_, i) => i >= Math.max(t, at) && i < at + 7 && !s.plan[i]);
  const mainBtn = next >= 0 && pick == null && <Btn variant="primary" icon="plus" full onClick={() => setPick(next)}>Recept kiezen voor {next === t ? 'vandaag' : DAYS_LONG[next % 7]}</Btn>;
  /** Alt and an arrow moves a recipe a day, for who can't drag. */
  const nudge = (ev: React.KeyboardEvent, rid: string, i: number) => {
    const d = ev.key === 'ArrowDown' || ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowUp' || ev.key === 'ArrowLeft' ? -1 : 0;
    if (!ev.altKey || !d) return;
    ev.preventDefault();
    if (i + d < Math.max(t, at) || i + d > at + 6) return;
    drop(rid, i, i + d);
    setTimeout(() => document.querySelector<HTMLElement>(`[data-day="${i + d}"] .wrec`)?.focus(), 30);
  };
  const dragged = drag ? byId.get(drag.rid) : undefined;

  const page = pick != null ? <PickRecipe day={pick} onClose={() => setPick(null)} /> : null;
  return (
    <Nested pageKey={pick != null ? `pick-${pick}` : null} page={page} onBack={() => setPick(null)}>
    <div className={`screen fill ${drag ? 'is-dragging' : ''}`}>
      <Header title="Weekplanner" sub={loading ? `${weekRange(shown)} · weekplan laden…` : `${weekRange(shown)} · ${here.length} gepland · ${free} vrij`}>
        {desktop && (
          <button type="button" className="icon-btn with-l" onClick={() => go('lijst')}>
            <I n="lijst" s={18} />
            <span className="ib-l">Boodschappen · {shopN}</span>
          </button>
        )}
      </Header>
      <div className="sticky-sub">
        <PillTabs label="Week" role="radiogroup" value={at ? 'next' : 'now'} onChange={(k) => setPg({ next: k === 'next' || undefined })}
          items={[{ k: 'now', label: 'Deze week' }, { k: 'next', label: 'Volgende week' }]} />
      </div>
      {desktop && <section className="ideas" aria-label="Ideeën">
        <div className="ideas-h">
          <h2>Ideeën voor {at ? 'volgende' : 'deze'} week</h2>
          <span>Sleep naar een dag</span>
        </div>
        <ul className="ideas-rail">
          {ideas.map(({ r, e }) => (
            <li key={r.id}>
              <button type="button" className={`bubble ${drag?.rid === r.id ? 'lifted' : ''}`} onPointerDown={(ev) => begin(ev, r.id, null)} onClick={() => plan(r.id)} aria-label={`${r.t}: inplannen`}>
                <Photo r={r} h={36} />
                <span className="bubble-t">{r.t}</span>
                <span className={e.missing.length ? 'bubble-m miss' : 'bubble-m ok'}>{e.missing.length ? `mist ${e.missing.length}` : 'alles in huis'}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>}
      <Reveal ready={!loading} label="Het weekplan wordt geladen" skeleton={<div className="t-load"><SkelRows n={7} h={76} /></div>}>
      <ol className="wdays">
        {shown.map((dt, n) => {
          const i = at + n;
          const rid = s.plan[i]?.recipeId;
          const r = rid ? byId.get(rid) ?? null : null;
          const e = r ? evalR(r) : null;
          const past = i < t;
          const gone = past && r && s.plan[i].entryId != null ? { iso: dt.iso, recipeId: r.id, entryId: s.plan[i].entryId! } : undefined;
          const over = drag?.over === i && !past;
          const rec = r && (
            <button type="button" className={`wrec ${drag?.rid === r.id ? 'lifted' : ''}`} onPointerDown={(ev) => !past && begin(ev, r.id, i)} aria-keyshortcuts={past ? undefined : 'Alt+ArrowUp Alt+ArrowDown'} onKeyDown={(ev) => !past && nudge(ev, r.id, i)} onClick={() => openRecipe(r.id, 'week')}>
              <Photo r={r} h={desktop ? 84 : 48} />
              <span className="wrec-t">
                <span className="wrec-l">{r.t}</span>
                <span className={e!.missing.length ? 'wrec-m miss' : 'wrec-m ok'}>
                  {r.min != null ? `${r.min} min · ` : ''}{e!.missing.length ? `mist ${e!.missing.map((x) => x.label.toLowerCase()).join(', ')}` : 'alles in huis'}
                </span>
              </span>
            </button>
          );
          const remove = () => {
            const p = { ...s.plan };
            delete p[i];
            void applyPlan(p, `${r!.t} is uit het plan`, gone);
          };
          return (
            <li key={i} data-day={past ? undefined : i} className={`wday ${i === t ? 'today' : ''} ${past ? 'past' : ''} ${over ? 'over' : ''} ${r ? 'has' : ''}`}>
              <div className="wday-d">
                <span className="wday-n">{i === t ? 'Vandaag' : DAYS_LONG[n]}</span>
                <span className="wday-dt">{DAYS[n]} {dt.date}{past && r ? ' · verstreken' : ''}</span>
              </div>
              {r ? (
                <div className="wday-r">
                  {desktop ? <>{rec}<button type="button" className="row-act with-t" aria-label={`${r.t}: andere dag`} onClick={() => plan(r.id, past ? undefined : i, gone)}><I n="week" s={15} w={2.2} /> Andere dag</button><HoldButton compact label="Weghalen" onConfirm={remove} /></> : (
                    <SwipeRow key={r.id} desktop={false} still={!!drag} label={r.t} second={{ label: 'Andere dag', icon: 'week', run: () => plan(r.id, past ? undefined : i, gone) }} onRemove={remove}>{rec}</SwipeRow>
                  )}
                </div>
              ) : past ? (
                <span className="wday-empty">Niets gepland</span>
              ) : (
                <button type="button" className="wday-add" onClick={() => setPick(i)}>
                  <I n="plus" s={18} w={2.4} />
                  <span>{over ? 'Loslaten om in te plannen' : 'Recept kiezen'}</span>
                </button>
              )}
            </li>
          );
        })}
      </ol>
      </Reveal>
      <p className="help">{desktop
        ? 'Sleep een idee of een gepland recept naar een andere dag; staat er al iets, dan wisselen ze. Met het toetsenbord: Alt en een pijltje. Weghalen doe je door de knop vast te houden of twee keer te tikken.'
        : 'Houd een recept vast en sleep het naar een andere dag; staat er al iets, dan wisselen ze. Schuif het naar links voor een andere dag of om het weg te halen.'}</p>
      {drag && dragged && (
        <div ref={ghost} className="ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          <Photo r={dragged} h={34} />
          <span>{dragged.t}</span>
        </div>
      )}
      {mainBtn && <MainBar desktop={desktop}>{mainBtn}</MainBar>}
    </div>
    </Nested>
  );
}

function PickRecipe({ day, onClose }: { day: number; onClose: () => void }) {
  const { s, evalR, week } = useApp();
  const drop = useDrop();
  const { byId } = useApp();
  const [q, setQ] = useState('');
  const list = s.recipes.filter((r) => fuzzy(q, r.t, r.tags.join(' '), ...r.ings.map((i) => i.label)))
    .map((r) => ({ r, e: evalR(r) }))
    .sort((a, b) => a.e.missing.length - b.e.missing.length || pctOf(b.e) - pctOf(a.e));
  const last = q.trim() ? [] : recents().filter((id) => byId.has(id) && s.plan[day]?.recipeId !== id).slice(0, 3);
  const choose = (id: string, from: Element) => (fly(from, `[data-day="${day}"]`, id), drop(id, null, day), onClose());
  const typo = q.trim() && !list.length ? meant(q, s.recipes.flatMap((r) => [...r.t.split(/[\s-]+/), ...r.ings.map((i) => i.label)])) : null;
  return (
    <NestPage back="Weekplanner" onBack={onClose} title={`Recept voor ${DAYS_LONG[day % 7]}`} sub={`${week[day].date} · eerst wat je met je keukenkast kunt maken`}
      actions={<SearchExpand value={q} onChange={setQ} placeholder="Zoek recept of ingrediënt" />} className="pick-page">
      {last.length > 0 && <>
        <h2 className="as-h pick-h">Laatst bekeken</h2>
        <div className="chips pick-rec">{last.map((id) => <button key={id} type="button" className="chip" onClick={(ev) => choose(id, ev.currentTarget)}><Photo r={byId.get(id)!} h={28} />{byId.get(id)!.t}</button>)}</div>
        <h2 className="as-h pick-h">Alle recepten</h2>
      </>}
      <ul className="pick pick-grid">
        {list.map(({ r, e }) => (
          <li key={r.id}>
            <button type="button" className="pick-r" onClick={(ev) => choose(r.id, ev.currentTarget.querySelector('.photo')!)}>
              <Photo r={r} h={44} />
              <span className="pick-t">
                <span>{r.t}</span>
                <span className={e.missing.length ? 'miss' : 'ok'}>{r.min != null ? `${r.min} min · ` : ''}{e.missing.length ? `mist ${e.missing.length}` : 'alles in huis'}</span>
              </span>
              <I n="chevronRight" s={16} w={2.4} />
            </button>
          </li>
        ))}
        {!list.length && <li className="meta">Geen recept gevonden voor “{q}”.{typo && <> Bedoel je <button type="button" className="link" onClick={() => setQ(typo)}>{typo.toLowerCase()}</button>?</>}</li>}
      </ul>
    </NestPage>
  );
}
