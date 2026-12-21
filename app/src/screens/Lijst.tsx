import { useState } from 'react';
import { useCounter } from '../lib/counter';
import { sendToShoppingList } from '../lib/mealie';
import { DAYS_LONG, daysLeftN, inHuis, status, toggleIng } from '../lib/model';
import { fuzzy } from '../lib/search';
import { useShop } from '../lib/shop';
import { useApp } from '../state';
import { useUi } from '../ui/ctx';
import { Btn, HoldButton, SwipeRow, Toggle } from '../ui/fx';
import { I } from '../ui/icons';
import { Empty, Header } from '../ui/parts';

export function Lijst() {
  const { s, set, say, snap, byId, foods, lab, conn, onError } = useApp();
  const { go, desktop } = useUi();
  const { open: items } = useShop();
  const [add, setAdd] = useState('');
  const bought = Object.keys(s.bought);
  const groups: [string, string, string, typeof items][] = [];
  const seen = new Set<string>();
  for (const i of items) {
    if (seen.has(i.group)) continue;
    seen.add(i.group);
    const g = items.filter((x) => x.group === i.group);
    if (i.group === 'vast') groups.push([i.group, 'Vaste voorraad aanvullen', 'Op uit Meestal in huis', g]);
    else if (i.group === 'los') groups.push([i.group, 'Zelf toegevoegd', '', g]);
    else {
      const d = Object.entries(s.plan).find(([, p]) => p.recipeId === i.group)?.[0];
      groups.push([i.group, byId.get(i.group)?.t ?? 'Recept', d != null ? DAYS_LONG[+d] : s.picked === i.group ? 'gekozen' : '', g]);
    }
  }

  // Inline validation for the add field.
  const term = add.trim();
  const hits = term.length >= 2 ? foods.filter((f) => fuzzy(term, f.label, f.cat)).slice(0, 4) : [];
  const best = hits[0];
  const key = best?.k ?? term.toLowerCase();
  const onList = items.some((i) => i.k === key);
  const st = best ? status(s, best.k) : 'none';
  const msg = !term
    ? ''
    : onList
      ? `${best?.label ?? term} staat al op je lijst.`
      : best && inHuis(s, best.k)
        ? `${best.label} is nog in huis${st === 'have' ? ` (nog ${daysLeftN(s, best.k)} d)` : ''}. Toch toevoegen kan.`
        : '';
  const doAdd = (k: string) => {
    if (!k || items.some((i) => i.k === k)) return;
    set((x) => {
      const dismissed = { ...x.dismissed };
      const b = { ...x.bought };
      delete dismissed[k];
      delete b[k];
      return { added: { ...x.added, [k]: Date.now() }, dismissed, bought: b };
    });
    setAdd('');
  };
  // Ticking an item puts it straight in the pantry; staples that ran out are back.
  const buy = (k: string) =>
    set((st2) => {
      const b = { ...st2.bought, [k]: true as const };
      if (st2.staples[k]) {
        const out = { ...st2.out };
        delete out[k];
        return { bought: b, out };
      }
      return inHuis(st2, k) || !foods.some((f) => f.k === k) ? { bought: b } : { ...toggleIng(st2, k), bought: b };
    });
  const unbuy = (k: string) =>
    set((st2) => {
      const b = { ...st2.bought };
      delete b[k];
      const have = { ...st2.have };
      delete have[k];
      return { bought: b, have };
    });

  const drop = (i: (typeof items)[number]) => {
    const u = snap();
    set((x) => {
      const added = { ...x.added };
      delete added[i.k];
      return { dismissed: { ...x.dismissed, [i.k]: true }, added };
    });
    say(`${i.label} van de lijst gehaald`, u);
  };

  return (
    <div className="screen fill">
      <Header title="Boodschappenlijst" sub={`${items.length} te halen${bought.length ? ` · ${bought.length} gekocht` : ''}`} />
      <form className="addf" onSubmit={(e) => (e.preventDefault(), doAdd(key))}>
        <label htmlFor="add" className="addf-l">Iets toevoegen</label>
        <div className={`addf-row ${onList ? 'invalid' : ''}`}>
          <input id="add" value={add} autoComplete="off" placeholder="Bijv. citroen of wc-papier" aria-describedby="add-msg" aria-invalid={onList} onChange={(e) => setAdd(e.target.value)} />
          <Btn type="submit" variant="ghost" icon="plus" disabled={!term || onList}>Toevoegen</Btn>
        </div>
        <p id="add-msg" className={`field-msg ${onList ? 'err' : ''}`} aria-live="polite">{msg}</p>
        {hits.length > 0 && !onList && (
          <div className="sugg" role="group" aria-label="Bedoel je">
            {hits.map((h) => (
              <button key={h.k} type="button" className="chip" onClick={() => doAdd(h.k)}>{h.label}</button>
            ))}
          </div>
        )}
      </form>
      {items.length === 0 && bought.length === 0 ? (
        <Empty icon="bag" title="Niets te halen" text="Plan een recept in; wat ontbreekt, en wat uit Meestal in huis op is, komt hier vanzelf." action={<Btn variant="ghost" onClick={() => go('week')}>Naar Weekplanner</Btn>} />
      ) : (
        <div className={desktop ? 'lgroups' : 'lgroups lone'}>
          {groups.map(([k, t, sub, g]) => (
            <section key={k} className="lgroup">
              <h2 className="ghead">
                <span className="gh-t"><I n={k === 'vast' ? 'infinity' : k === 'los' ? 'plus' : 'koken'} s={15} />{t}</span>
                {sub && <span>{sub}</span>}
              </h2>
              <ul className="llist">
                {g.map((i) => {
                  const row = (
                    <button type="button" className="lrow-b" onClick={() => {
                      const u = snap();
                      buy(i.k);
                      say(`${i.label} gekocht${foods.some((f) => f.k === i.k) ? ' en in je keukenkast gezet' : ''}`, u);
                    }}>
                      <span className="ring" aria-hidden="true" />
                      <span className="lrow-l">{i.label}</span>
                      {i.amount && <span className="lrow-a">{i.amount}</span>}
                    </button>
                  );
                  return desktop ? (
                    <li key={i.k} className="lrow">{row}<HoldButton compact icon="x" label="Weg" ms={650} onConfirm={() => drop(i)} /></li>
                  ) : (
                    <li key={i.k}><SwipeRow desktop={false} label={i.label} onRemove={() => drop(i)}>{row}</SwipeRow></li>
                  );
                })}
              </ul>
            </section>
          ))}
          {bought.length > 0 && (
            <section className="lgroup">
              <h2 className="ghead"><span className="gh-t"><I n="check" s={15} w={2.6} />Gekocht · staat in je keukenkast</span></h2>
              <ul className="llist">
                {bought.map((k) => (
                  <li key={k} className="lrow done">
                    <button type="button" className="lrow-b" onClick={() => unbuy(k)} aria-label={`${lab(k)}: terugzetten op de lijst`}>
                      <span className="ring on" aria-hidden="true"><I n="check" s={13} w={3} /></span>
                      <span className="lrow-l">{lab(k)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="lfoot">
                <HoldButton label="Gekocht leegmaken" onConfirm={() => {
                  const u = snap();
                  set((x) => {
                    const added = { ...x.added };
                    Object.keys(x.bought).forEach((k) => delete added[k]);
                    return { bought: {}, added };
                  });
                  say('Gekocht leeggemaakt, alles blijft in je keukenkast', u);
                }} />
              </div>
            </section>
          )}
        </div>
      )}
      {!desktop && items.length > 0 && <p className="help">Tik aan wat je hebt gekocht. Schuif een regel naar links om Weghalen te tonen.</p>}
      {desktop && <div className="action-bar sticky">
        <span className="ab-note">{items.length} items naar je Mealie-boodschappenlijst</span>
        <Btn
          variant="primary"
          icon="send"
          done="Verstuurd"
          disabled={!items.length}
          run={async () => {
            try {
              const name = await sendToShoppingList(
                conn(),
                items.map((i) => (i.ing?.foodId ? { foodId: i.ing.foodId, unitId: i.ing.unitId, quantity: i.ing.q ?? undefined } : { note: i.label })),
              );
              say(`${items.length} items staan in je Mealie-lijst ${name}`);
            } catch (e) {
              onError(e, 'De lijst kon niet naar Mealie worden gestuurd');
              throw e;
            }
          }}
        >
          Naar Mealie
        </Btn>
      </div>}
    </div>
  );
}

export function Settings() {
  const { s, set, logout, refresh, go } = useApp();
  const { products } = useCounter();
  const pref = (k: keyof typeof s.prefs) => (v: boolean) => set((x) => ({ prefs: { ...x.prefs, [k]: v } }));
  const host = (() => {
    try {
      return new URL(s.server).host;
    } catch {
      return s.server;
    }
  })();
  return (
    <div className="settings">
      <p className="set-h">Mealie</p>
      <div className="set-conn"><span className={s.offline ? 'conn-dot off' : 'conn-dot'} />{s.offline ? 'Niet bereikbaar: ' : 'Verbonden met '}<b>{host}</b>{s.self?.name ? <> als {s.self.name}</> : null}</div>
      <Btn variant="ghost" icon="undo" done="Bijgewerkt" run={refresh}>Recepten opnieuw ophalen</Btn>
      {products && (
        <>
          <p className="set-h">Caloriënteller</p>
          <button type="button" className="set-go" onClick={() => go('teller', '', true)}><I n="voeding" s={20} /><span><b>Voedingswaardes</b><small>Je producten met hun waarden en merken</small></span><I n="chevronRight" s={16} w={2.4} /></button>
        </>
      )}
      <p className="set-h">Weergave</p>
      <Toggle id="t1" on={s.prefs.macros} onChange={pref('macros')} label="Voedingswaarden bij recepten" hint="Per portie, uit Voedingswaardes." />
      <Toggle id="t2" on={s.prefs.onlyFull} onChange={pref('onlyFull')} label="Alleen wat je nu kunt maken" hint="Verbergt recepten waarvoor iets ontbreekt." />
      <p className="meta">Keukenkast, lijst en weekplan worden gedeeld met je huishouden in Mealie. Je Caloriënteller is van jou en staat op al je apparaten.</p>
      <div className="set-danger">
        <HoldButton icon="user" label="Afmelden op dit apparaat" onConfirm={logout} />
      </div>
    </div>
  );
}
