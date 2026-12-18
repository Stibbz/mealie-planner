import { useMemo } from 'react';
import { useCounter } from './lib/counter';
import type { Tab } from './lib/route';
import { fuzzy } from './lib/search';
import { useShop } from './lib/shop';
import { Connect } from './screens/Connect';
import { Kast } from './screens/Kast';
import { Lijst, Settings } from './screens/Lijst';
import { Staples } from './screens/Staples';
import { PlanPage, Suggesties } from './screens/Suggesties';
import { Targets, Teller } from './screens/Teller';
import { Week } from './screens/Week';
import { useApp } from './state';
import { Nested, PillTabs } from './ui/fx';
import { I } from './ui/icons';
import { NestPage } from './ui/parts';

const TABS: { k: Tab; label: string; short?: string; icon: string }[] = [
  { k: 'teller', label: 'Caloriënteller', icon: 'voeding' },
  { k: 'kast', label: 'Kast', icon: 'kast' },
  { k: 'suggesties', label: 'Suggesties', icon: 'koken' },
  { k: 'week', label: 'Weekplanner', icon: 'week' },
  { k: 'lijst', label: 'Boodschappenlijst', short: 'Boodschappen', icon: 'lijst' },
];

function Shell() {
  const { s, set, go, desktop, foods, undo, config } = useApp();
  const { open: shop } = useShop();
  const counter = useCounter();
  const tab = s.tab;
  const q = s.qs[tab] ?? '';
  const label = TABS.find((t) => t.k === tab)!.label;
  const openSettings = () => set({ planFor: null, settings: true });
  const closeTop = () => (s.settings ? set({ settings: false }) : set({ planFor: null }));
  const plan = s.planFor && s.recipes.some((r) => r.id === s.planFor!.id) ? s.planFor : null;

  // One search per screen that also points to hits on the other screens.
  const elsewhere = useMemo(() => {
    if (q.trim().length < 2) return [];
    const out: [Tab, string, number][] = [];
    const r = s.recipes.filter((x) => fuzzy(q, x.t, ...x.tags)).length;
    const g = foods.filter((f) => fuzzy(q, f.label, f.cat)).length;
    if (tab !== 'suggesties' && r) out.push(['suggesties', r === 1 ? 'recept' : 'recepten', r]);
    if (tab !== 'kast' && g) out.push(['kast', g === 1 ? 'ingrediënt' : 'ingrediënten', g]);
    return out;
  }, [q, tab, s.recipes, foods]);

  const nav = (
    <PillTabs
      label="Hoofdmenu"
      vertical={desktop}
      className={desktop ? 'nav-side' : 'nav-bar'}
      value={tab}
      onChange={(k) => go(k as Tab)}
      items={TABS.map((t) => ({ k: t.k, label: desktop ? t.label : t.short ?? t.label, icon: t.icon, badge: t.k === 'lijst' ? shop.length : undefined }))}
    />
  );
  const offline = s.offline && <span className="app-offline" role="status"><I n="wifiOff" s={14} />Offline</span>;

  return (
    <div className={desktop ? 'shell desk' : 'shell'}>
      {desktop && (
        <aside className="side">
          <div className="brand"><span className="brand-mark"><I n="koken" s={18} w={2.2} /></span>Keukenkast</div>
          {nav}
          <div className="side-foot">
            <button type="button" className="icon-btn with-l" onClick={openSettings}><I n="gear" s={18} /><span className="ib-l">Instellingen</span></button>
            {offline && <p className="side-note">{offline}</p>}
          </div>
        </aside>
      )}
      <main className="content">
        {!desktop && (
          <div className="topbar">
            <span className="brand"><span className="brand-mark"><I n="koken" s={15} w={2.2} /></span>Keukenkast</span>
            <span className="topbar-a">
              {offline}
              <button type="button" className="icon-btn with-l" onClick={openSettings}><I n="gear" s={17} /><span className="ib-l">Instellingen</span></button>
            </span>
          </div>
        )}
        {elsewhere.length > 0 && (
          <div className="elsewhere" aria-live="polite">
            <span>Ook gevonden:</span>
            {elsewhere.map(([t, l, n]) => (
              <button key={t} type="button" className="chip" onClick={() => go(t, q)}>{n} {l}<I n="chevronRight" s={14} w={2.4} /></button>
            ))}
          </div>
        )}
        <Nested key={tab} pageKey={s.settings ? 'settings' : plan ? `plan-${plan.id}` : null} onBack={closeTop}
          page={s.settings ? (
            <NestPage back={label} onBack={() => set({ settings: false })} title="Instellingen" className="settings-page">
              <div className="sp-body">
                {config.counter && (
                  <section><p className="set-h">Dagdoel Caloriënteller</p><Targets key={counter.loaded ? 'l' : 'd'} /></section>
                )}
                <section><Settings /></section>
              </div>
            </NestPage>
          ) : plan ? <PlanPage rid={plan.id} day={plan.day} back={plan.from ?? label} onClose={() => set({ planFor: null })} /> : null}>
          {tab === 'teller' && <Teller />}
          {tab === 'kast' && <Kast />}
          {tab === 'suggesties' && <Suggesties />}
          {tab === 'week' && <Week />}
          {tab === 'lijst' && <Lijst />}
        </Nested>
      </main>
      {!desktop && <nav className="tabbar" aria-label="Hoofdmenu">{nav}</nav>}
      {s.toast && (
        <div className="toast" role="status" key={s.toastId}>
          <span>{s.toast}</span>
          {s.undo && <button type="button" onClick={undo}><I n="undo" s={16} />Ongedaan maken</button>}
          <button type="button" className="toast-x" aria-label="Melding sluiten" onClick={() => set({ toast: null, undo: null })}><I n="x" s={15} /></button>
        </div>
      )}
    </div>
  );
}

export function App() {
  const { s } = useApp();
  if (s.screen === 'connect') return <Connect />;
  if (s.screen === 'staples') return <Staples />;
  return <Shell />;
}
