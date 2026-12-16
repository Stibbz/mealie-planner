import type { ReactNode } from 'react';
import { useApp, type Tab } from '../state';
import { Icon, type IconName } from './Icon';

const TABS: { tab: Tab; label: string; icon: IconName }[] = [
  { tab: 'voorraad', label: 'Voorraad', icon: 'jar' },
  { tab: 'kiezen', label: 'Suggesties', icon: 'sparkle' },
  { tab: 'recepten', label: 'Recepten', icon: 'book' },
  { tab: 'boodschappen', label: 'Weekplanner', icon: 'calendar' },
];

export function useGoTab() {
  const { set } = useApp();
  return (tab: Tab) => set((s) => ({ tab, swipe: null, prompt: null, ...(tab === 'recepten' ? { view: s.view ?? s.picked } : {}) }));
}

export function TabBar({ openCount }: { openCount: number }) {
  const { s } = useApp();
  const go = useGoTab();
  return (
    <nav aria-label="Tabbladen" className="tabbar">
      {TABS.map((t) => (
        <button
          key={t.tab}
          type="button"
          className="tabbar-btn"
          aria-current={s.tab === t.tab ? 'page' : undefined}
          onClick={() => go(t.tab)}
        >
          <span className="tabbar-icon">
            <Icon name={t.icon} size={26} stroke={1.8} />
            {t.tab === 'boodschappen' && openCount > 0 && (
              <span className="tabbar-badge" aria-label={`${openCount} te halen`}>
                {openCount}
              </span>
            )}
          </span>
          {t.label}
        </button>
      ))}
    </nav>
  );
}

export function SideNav({ openCount }: { openCount: number }) {
  const { s, refresh, set } = useApp();
  const go = useGoTab();
  return (
    <div className="sidenav">
      <div className="sidenav-brand">
        <span className="brand-mark">
          <Icon name="pan" size={18} stroke={2.2} />
        </span>
        <span>
          Keukenkast <span className="brand-sub">voor Mealie</span>
        </span>
      </div>
      <nav aria-label="Tabbladen" className="sidenav-list">
        {TABS.map((t) => (
          <button
            key={t.tab}
            type="button"
            className="sidenav-btn"
            aria-current={s.tab === t.tab ? 'page' : undefined}
            onClick={() => go(t.tab)}
          >
            <Icon name={t.icon} size={20} stroke={1.8} />
            <span className="grow">{t.label}</span>
            {t.tab === 'boodschappen' && openCount > 0 && (
              <span className="sidenav-badge" aria-label={`${openCount} te halen`}>
                {openCount}
              </span>
            )}
          </button>
        ))}
      </nav>
      <div className="sidenav-foot">
        <button type="button" className="sidenav-state" onClick={() => set({ screen: 'macros' })}>
          <Icon name="jar" size={16} stroke={2.2} />
          Voedingswaarden
        </button>
        {s.offline ? (
          <button type="button" className="sidenav-state offline" onClick={() => void refresh()}>
            <Icon name="cloudOff" size={16} />
            Mealie offline · opnieuw
          </button>
        ) : (
          <button type="button" className="sidenav-state" onClick={() => void refresh()}>
            <Icon name="refresh" size={16} stroke={2.2} />
            Recepten verversen
          </button>
        )}
      </div>
    </div>
  );
}

export function Toast() {
  const { s, undo } = useApp();
  if (!s.toast) return null;
  return (
    <div role="status" className="toast">
      <span>{s.toast}</span>
      {s.undo && (
        <button type="button" onClick={undo}>
          Herstel
        </button>
      )}
    </div>
  );
}

export function Header({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <header className="hdr">
      <div className="hdr-text">
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </header>
  );
}

export function SearchField({ id, label, value, placeholder, onChange }: { id: string; label: string; value: string; placeholder: string; onChange: (v: string) => void }) {
  return (
    <div className="search-wrap">
      <div className="search">
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <span className="search-icon">
          <Icon name="search" size={17} />
        </span>
        <input id={id} type="search" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
        {value && (
          <button type="button" className="search-clear" aria-label="Zoekterm wissen" onClick={() => onChange('')}>
            <Icon name="x" size={16} stroke={2.4} />
          </button>
        )}
      </div>
    </div>
  );
}

export function OfflineBanner() {
  const { s, refresh } = useApp();
  if (!s.offline) return null;
  return (
    <div role="alert" className="offline-banner">
      <Icon name="cloudOff" size={18} />
      <span>Mealie is niet bereikbaar. Je voorraad werkt gewoon door.</span>
      <button type="button" onClick={() => void refresh()}>
        Opnieuw
      </button>
    </div>
  );
}

export function Toolbar({
  id,
  label,
  value,
  placeholder,
  onChange,
  sort,
  sorts,
  onSort,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
  sort: string;
  sorts: [string, string][];
  onSort: (v: string) => void;
}) {
  return (
    <div className="toolbar">
      <SearchField id={id} label={label} value={value} placeholder={placeholder} onChange={onChange} />
      <label className="sortsel">
        <span className="sr-only">Sorteren</span>
        <select value={sort} onChange={(e) => onSort(e.target.value)}>
          {sorts.map(([k, l]) => (
            <option key={k} value={k}>
              Sorteer: {l}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
