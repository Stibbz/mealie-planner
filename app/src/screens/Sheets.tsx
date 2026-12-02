import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { DAYS, DAYS_LONG, weekRange } from '../lib/model';
import { useApp, type Plan } from '../state';
import { favLabel } from '../components/FilterChips';

export function PromptSheet() {
  const { s, set, byId, evalR, week, applyPlan, lab } = useApp();
  const target = s.sheetMode === 'move' ? s.moving : s.prompt;
  const r = s.prompt ? byId.get(s.prompt) : undefined;
  const t = target ? byId.get(target) : undefined;
  if (!r) return null;
  const e = evalR(r);
  const n = e.missing.length;
  const without = (plan: Plan, id: string) => {
    const p = { ...plan };
    Object.keys(p).forEach((k) => {
      if (p[+k].recipeId === id) delete p[+k];
    });
    return p;
  };
  const finish = (plan: Plan, msg: string) => {
    set({ prompt: null, sheetMode: 'choose', conflict: null, moving: null, tab: 'boodschappen', wview: 'plan' });
    void applyPlan(plan, msg);
  };
  const pickDay = (d: number) => {
    if (!target) return;
    const cur = s.plan[d]?.recipeId;
    if (cur && cur !== target) return set({ conflict: { day: d, other: cur } });
    const plan = without(s.plan, target);
    plan[d] = { recipeId: target };
    finish(plan, `${byId.get(target)!.t} staat op ${DAYS_LONG[d]} ${week[d].date}`);
  };
  const cf = s.conflict ? byId.get(s.conflict.other) : undefined;
  const close = () => (s.sheetMode === 'move' ? dropMoving() : set({ prompt: null, sheetMode: 'choose', conflict: null }));
  // The other recipe moves out of the way: this one takes the day and the sheet
  // asks where the other one goes. Mealie is only written once that is decided.
  const moveOther = () => {
    if (!s.conflict || !target) return;
    const plan = without(s.plan, target);
    plan[s.conflict.day] = { recipeId: target };
    set({ plan, planBase: s.planBase ?? s.plan, moving: s.conflict.other, sheetMode: 'move', conflict: null });
  };
  const dropMoving = () => finish(s.plan, `${t?.t ?? ''} staat niet meer in het weekplan`);

  return (
    <Sheet label="Recept kiezen" onClose={close}>
      <div className="sheet-pad">
        {s.sheetMode === 'choose' ? (
          <>
            <p className={n === 0 ? 'sheet-kicker text-green' : 'sheet-kicker text-accent'}>
              {n === 0 ? 'Alles in huis' : n === 1 ? 'Je mist 1 ingrediënt' : `Je mist ${n} ingrediënten`}
            </p>
            <h2 className="display-24 sheet-title">{r.t}</h2>
            {n > 0 && (
              <ul className="plain miss-list">
                {e.missing.map((i) => (
                  <li key={i.k}>
                    <span aria-hidden="true" className="dot24 dot-miss-soft">
                      <Icon name="plus" size={14} stroke={3} />
                    </span>
                    {lab(i.k)}
                  </li>
                ))}
              </ul>
            )}
            <div className="stack-8">
              {n > 0 && (
                <button
                  type="button"
                  className="btn-primary btn-52"
                  onClick={() => set({ wview: 'shop', picked: r.id, prompt: null, tab: 'boodschappen', serv: null, steps: {}, dismissed: {} })}
                >
                  <Icon name="bag" size={18} stroke={2.2} />
                  Bekijk boodschappenlijst
                </button>
              )}
              <button type="button" className="btn-secondary btn-52" onClick={() => set({ sheetMode: 'day', conflict: null })}>
                <Icon name="calendar" size={18} />
                Voeg toe aan weekplan
              </button>
              <button
                type="button"
                className="btn-secondary btn-52"
                onClick={() => set({ picked: r.id, view: r.id, prompt: null, tab: 'recepten', serv: null, steps: {} })}
              >
                Meteen naar recept
              </button>
            </div>
            {n > 0 && <p className="sheet-foot">De ontbrekende ingrediënten staan al op je boodschappenlijst.</p>}
          </>
        ) : (
          <>
            {s.sheetMode !== 'move' && (
              <button type="button" className="back-link" onClick={() => set({ sheetMode: 'choose', conflict: null })}>
                <Icon name="chevronLeft" size={16} stroke={2.4} />
                Terug
              </button>
            )}
            <h2 className="display-22 sheet-day-title">{t ? (s.sheetMode === 'move' ? `Naar welke dag gaat ${t.t}?` : `Wanneer kook je ${t.t}?`) : ''}</h2>
            <p className="sheet-sub">Deze week · {weekRange(week)}. Gevulde dagen hebben al een recept.</p>
            <div role="group" aria-label="Kies een dag" className="days">
              {DAYS.map((dn, d) => {
                const id = s.plan[d]?.recipeId;
                const pr = id ? byId.get(id) : undefined;
                const mine = !!id && id === target;
                const conf = s.conflict?.day === d;
                const cls = conf ? 'day conf' : mine ? 'day mine' : id ? 'day filled' : 'day';
                return (
                  <button
                    key={d}
                    type="button"
                    className={cls}
                    aria-label={`${DAYS_LONG[d]} ${week[d].date}${pr ? ', gepland: ' + pr.t : ', vrij'}`}
                    onClick={() => pickDay(d)}
                  >
                    <span className="day-dot">
                      {mine ? <Icon name="check" size={18} stroke={3} /> : id ? <span className="day-initial">{pr?.t.charAt(0) ?? '·'}</span> : dn}
                    </span>
                    <span className="day-label">
                      {dn} {week[d].day}
                    </span>
                  </button>
                );
              })}
            </div>
            {cf && s.conflict && t && (
              <div role="alert" className="conflict">
                <p>
                  <strong>
                    {cf.t} staat al op {DAYS_LONG[s.conflict.day]}.
                  </strong>{' '}
                  Kies een andere dag, of geef deze dag aan {t.t} en zet {cf.t} ergens anders.
                </p>
                <div className="stack-8">
                  <button type="button" className="btn-secondary btn-48" onClick={() => set({ conflict: null })}>
                    Andere dag kiezen
                  </button>
                  <button type="button" className="btn-primary btn-48" onClick={moveOther}>
                    Zet {cf.t} op een andere dag
                  </button>
                </div>
              </div>
            )}
            {s.sheetMode === 'move' && t && (
              <button type="button" className="btn-text btn-48 w-full mt-18" onClick={dropMoving}>
                Niet meer inplannen
              </button>
            )}
            <div style={{ height: 8 }} />
          </>
        )}
      </div>
    </Sheet>
  );
}

export function FilterSheet() {
  const { s, set, tags, shownF, favs } = useApp();
  if (!s.fset) return null;
  const close = () => set({ fset: false });
  const options: [string, number][] = [['__fav', favs.length], ...tags];
  return (
    <Sheet label="Filters instellen" onClose={close} full>
      <div className="fsheet-head">
        <h2 className="display-24">Filters</h2>
        <button type="button" className="link-btn link-44" onClick={close}>
          Klaar
        </button>
      </div>
      <p className="fsheet-lede">Kies welke filters je boven Suggesties ziet. Alle tags uit Mealie staan hier; nieuwe tags verschijnen vanzelf.</p>
      <div className="fsheet-scroll">
        <ul className="list">
          {options.map(([key, count]) => {
            const on = shownF.includes(key);
            return (
              <li key={key} className="list-item">
                <button
                  type="button"
                  aria-pressed={on}
                  className="row-btn row-56"
                  onClick={() =>
                    set((st) => {
                      const cur = [...shownF];
                      const kact = { ...st.kact };
                      const i = cur.indexOf(key);
                      if (i >= 0) {
                        cur.splice(i, 1);
                        delete kact[key];
                      } else cur.push(key);
                      return { shownF: cur, kact };
                    })
                  }
                >
                  <span className="row-text grow">
                    <span className="row-label">{favLabel(key)}</span>
                    <span className="row-sub">
                      {key === '__fav' ? `Je favorieten in Mealie · ${count} recepten` : `Tag in Mealie · ${count} ${count === 1 ? 'recept' : 'recepten'}`}
                    </span>
                  </span>
                  {on ? (
                    <span aria-hidden="true" className="dot26 dot-accent">
                      <Icon name="check" size={15} stroke={3} />
                    </span>
                  ) : (
                    <span aria-hidden="true" className="dot26 dot-off" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </Sheet>
  );
}
