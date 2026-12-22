import { useMemo, useState } from 'react';
import { useCounter } from './lib/counter';
import type { Tab } from './lib/route';
import { fuzzy } from './lib/search';
import { useShop } from './lib/shop';
import { Connect } from './screens/Connect';
import { Kast } from './screens/Kast';
import { Lijst, Settings } from './screens/Lijst';
import { Staples } from './screens/Staples';
import { PlanPage, Suggesties } from './screens/Suggesties';
import { Teller } from './screens/Teller';
import { Week } from './screens/Week';
import { useApp } from './state';
import { Nested, PillTabs } from './ui/fx';
import { Drawer, DrawerItem } from './ui/drawer';
import { AhMenu } from './ui/ahmenu';
import { I } from './ui/icons';
import { NestPage } from './ui/parts';

const TABS: { k: Tab; label: string; short?: string; icon: string; hint: string }[] = [
  { k: 'teller', label: 'Caloriënteller', icon: 'voeding', hint: 'Calorieën en macro\'s' },
  { k: 'kast', label: 'Keukenkast', icon: 'kast', hint: 'Wat je in huis hebt' },
  { k: 'suggesties', label: 'Suggesties', icon: 'koken', hint: 'Recepten op wat je hebt' },
  { k: 'week', label: 'Weekplanner', icon: 'week', hint: 'Je weekplan' },
  { k: 'lijst', label: 'Boodschappenlijst', short: 'Boodschappen', icon: 'lijst', hint: 'Wat je nog moet halen' },
];
/** The phone's tab bar keeps what you use every day; its menu has every page. */
const BAR = TABS.filter((t) => t.k !== 'kast');

function Shell() {
  const { s, set, go, desktop, foods, undo } = useApp();
  const { open: shop } = useShop();
  const { products } = useCounter();
  const [menu, setMenu] = useState(false);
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
      items={(desktop ? TABS : BAR).map((t) => ({ k: t.k, label: desktop ? t.label : t.short ?? t.label, icon: t.icon, badge: t.k === 'lijst' ? shop.length : undefined }))}
    />
  );
  const offline = s.offline && <span className="app-offline" role="status"><I n="wifiOff" s={14} />Offline</span>;

  // On Suggesties the search sits below the title, so this goes under the results: above them it would push the field away while you type.
  const also = elsewhere.length > 0 && (
    <div className="elsewhere" aria-live="polite">
      <span>Ook gevonden:</span>
      {elsewhere.map(([t, l, n]) => (
        <button key={t} type="button" className="chip" onClick={() => go(t, q)}>{n} {l}<I n="chevronRight" s={14} w={2.4} /></button>
      ))}
    </div>
  );

  return (
    <div className={desktop ? 'shell desk' : 'shell'}>
      {desktop && (
        <aside className="side">
          <div className="brand"><span className="brand-mark"><I n="koken" s={18} w={2.2} /></span>Foodplanner</div>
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
            <button type="button" className="menu-btn" aria-label="Menu" aria-haspopup="dialog" aria-expanded={menu} onClick={() => setMenu(true)}><I n="menu" s={22} w={2.2} /></button>
            <span className="brand"><span className="brand-mark"><I n="koken" s={15} w={2.2} /></span>Foodplanner</span>
            {offline && <span className="topbar-a">{offline}</span>}
          </div>
        )}
        {tab !== 'suggesties' && also}
        <Nested key={tab} pageKey={s.settings ? 'settings' : plan ? `plan-${plan.id}` : null} onBack={closeTop}
          page={s.settings ? (
            <NestPage back={label} onBack={() => set({ settings: false })} title="Instellingen" className="settings-page">
              <div className="sp-body">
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
        {tab === 'suggesties' && !s.open && also}
      </main>
      {!desktop && (
        <Drawer open={menu} onClose={() => setMenu(false)}>
          {TABS.map((t) => (
            <DrawerItem key={t.k} icon={t.icon} label={t.label} hint={t.hint} badge={t.k === 'lijst' ? shop.length : 0} on={tab === t.k && !s.settings && !(t.k === 'teller' && s.waardes)} onClick={() => (setMenu(false), go(t.k))} />
          ))}
          <li className="dr-sep" aria-hidden="true" />
          {products && <DrawerItem icon="barcode" label="Voedingswaardes" hint="Je producten en hun waarden" on={tab === 'teller' && s.waardes && !s.settings} onClick={() => (setMenu(false), go('teller', '', true))} />}
          <DrawerItem icon="gear" label="Instellingen" hint="Weergave, Mealie, afmelden" on={s.settings} onClick={() => (setMenu(false), openSettings())} />
        </Drawer>
      )}
      {!desktop && <nav className="tabbar" aria-label="Hoofdmenu">{nav}</nav>}
      <AhMenu />
      {s.toast && (
        // What you just did is on the screen already, so only the way back shows; a message without one is news.
        <div className={s.undo ? 'toast toast-redo' : 'toast'} role="status" key={s.toastId}>
          <span className={s.undo ? 'sr' : undefined}>{s.toast}</span>
          {s.undo ? <button type="button" onClick={undo} title={s.toast}><I n="undo" s={15} w={2.4} />Redo</button>
            : <button type="button" className="toast-x" aria-label="Melding sluiten" onClick={() => set({ toast: null, undo: null })}><I n="x" s={15} /></button>}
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
