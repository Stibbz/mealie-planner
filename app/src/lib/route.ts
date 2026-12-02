import type { Tab } from '../state';

export interface Route {
  tab: Tab;
  id: string | null;
  shop: boolean;
}

const SEGMENT: Record<Tab, string> = {
  voorraad: '',
  kiezen: 'suggesties',
  recepten: 'recepten',
  boodschappen: 'weekplanner',
};

export function parseRoute(path: string): Route {
  const [first = '', second = ''] = path.split('/').filter(Boolean).map(decodeURIComponent);
  const tab = (Object.keys(SEGMENT) as Tab[]).find((t) => SEGMENT[t] === first) ?? 'voorraad';
  return {
    tab,
    id: tab === 'kiezen' || tab === 'recepten' ? second || null : null,
    shop: tab === 'boodschappen' && second === 'boodschappen',
  };
}

export function buildRoute({ tab, id, shop }: Route): string {
  const base = '/' + SEGMENT[tab];
  if (tab === 'boodschappen') return shop ? `${base}/boodschappen` : base;
  return id && (tab === 'kiezen' || tab === 'recepten') ? `${base}/${encodeURIComponent(id)}` : base;
}
