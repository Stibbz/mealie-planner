import { useApp } from '../state';
import { Icon } from './Icon';

export const favLabel = (key: string) => (key === '__fav' ? 'Favorieten' : key);

const isVega = (k: string) => /^vega/i.test(k);
const isMeat = (k: string) => /^(kip|gehakt|vis)$/i.test(k);

// Vega and Kip/Gehakt/Vis exclude each other: switching one on clears the other side.
export function toggleFilter(kact: Record<string, true>, key: string) {
  const k = { ...kact };
  if (k[key]) {
    delete k[key];
    return k;
  }
  const clash = isVega(key) ? isMeat : isMeat(key) ? isVega : null;
  if (clash) Object.keys(k).forEach((o) => clash(o) && delete k[o]);
  k[key] = true;
  return k;
}

// Suggesties and Recepten share one filter state (meal type + chips), so a
// choice made on one tab still holds on the other.
export function useRecipeFilter() {
  const { s, meals, favs } = useApp();
  const meal = s.meal && meals.includes(s.meal) ? s.meal : null;
  const favSet = new Set(favs);
  const pass = (r: { id: string; tags: string[] }) =>
    (!meal || r.tags.includes(meal)) && Object.keys(s.kact).every((key) => (key === '__fav' ? favSet.has(r.id) : r.tags.includes(key)));
  return { meal, pass };
}

export function FilterChips() {
  const { s, set, shownF, meals } = useApp();
  const { meal } = useRecipeFilter();
  if (meals.length === 0 && shownF.length === 0) return null;
  return (
    <div role="group" aria-label="Filter recepten" className="chips">
      {meals.length > 0 && (
        <span className="meal-pick">
          <select aria-label="Soort maaltijd" className={meal ? 'chip on' : 'chip'} value={meal ?? ''} onChange={(ev) => set({ meal: ev.target.value || null })}>
            <option value="">Alle maaltijden</option>
            {meals.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <span aria-hidden="true" className={meal ? 'meal-chev on' : 'meal-chev'}>
            <Icon name="chevronDown" size={16} stroke={2.4} />
          </span>
        </span>
      )}
      {shownF.map((key) => {
        const on = !!s.kact[key];
        return (
          <button
            key={key}
            type="button"
            aria-pressed={on}
            className={on ? 'chip on' : 'chip'}
            onClick={() => set((st) => ({ kact: toggleFilter(st.kact, key) }))}
          >
            {favLabel(key)}
          </button>
        );
      })}
    </div>
  );
}
