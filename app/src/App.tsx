import { SideNav, TabBar, Toast } from './components/Chrome';
import { useShop } from './lib/shop';
import { Connect } from './screens/Connect';
import { Macros } from './screens/Macros';
import { Recepten } from './screens/Recepten';
import { FilterSheet, PromptSheet } from './screens/Sheets';
import { Staples } from './screens/Staples';
import { Suggesties } from './screens/Suggesties';
import { Voorraad } from './screens/Voorraad';
import { Weekplanner } from './screens/Weekplanner';
import { useApp } from './state';

function Shell() {
  const { s, desktop } = useApp();
  const { open } = useShop();
  const tabs = (
    <main className="tab-area">
      {s.tab === 'voorraad' && <Voorraad />}
      {s.tab === 'kiezen' && <Suggesties />}
      {s.tab === 'recepten' && <Recepten />}
      {s.tab === 'boodschappen' && <Weekplanner />}
    </main>
  );
  const overlays = (
    <>
      <Toast />
      {s.prompt && <PromptSheet />}
      <FilterSheet />
    </>
  );
  if (desktop)
    return (
      <div className="desk">
        <SideNav openCount={open.length} />
        <div className="desk-main">{tabs}</div>
        {overlays}
      </div>
    );
  return (
    <>
      {tabs}
      <TabBar openCount={open.length} />
      {overlays}
    </>
  );
}

export function App() {
  const { s, desktop } = useApp();
  return (
    <div className={desktop ? 'app app-desk' : 'app'}>
      {s.screen === 'connect' && <Connect />}
      {s.screen === 'staples' && <Staples />}
      {s.screen === 'macros' && <Macros />}
      {s.screen === 'app' && <Shell />}
    </div>
  );
}
