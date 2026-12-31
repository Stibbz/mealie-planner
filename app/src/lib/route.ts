export type Tab = 'teller' | 'kast' | 'suggesties' | 'week' | 'lijst';

export const TAB_LABEL: Record<Tab, string> = {
  teller: 'Caloriënteller',
  kast: 'Keukenkast',
  suggesties: 'Suggesties',
  week: 'Weekplanner',
  lijst: 'Boodschappenlijst',
};

export interface Route {
  tab: Tab;
  id: string | null;
}

const SEGMENT: Record<Tab, string> = {
  teller: '',
  kast: 'kast',
  suggesties: 'suggesties',
  week: 'weekplanner',
  lijst: 'boodschappen',
};

/** An address someone mangled must not keep the app from opening. */
const decode = (x: string) => {
  try {
    return decodeURIComponent(x);
  } catch {
    return '';
  }
};

export function parseRoute(path: string): Route {
  const [first = '', second = ''] = path.split('/').filter(Boolean).map(decode);
  const tab = (Object.keys(SEGMENT) as Tab[]).find((t) => SEGMENT[t] === first) ?? 'teller';
  return { tab, id: tab === 'suggesties' ? second || null : null };
}

export function buildRoute({ tab, id }: Route): string {
  const base = '/' + SEGMENT[tab];
  return id && tab === 'suggesties' ? `${base}/${encodeURIComponent(id)}` : base;
}
