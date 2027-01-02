const words = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w && !/^\d/.test(w));
/** From here on a name says what is in or with it, not what it is: "Soep met ei" is no egg. */
const WITH = new Set(['met', 'zonder', 'in', 'op', 'van', 'voor', 'smaak']);
/** Singular and plural are the same thing: ei and eieren, banaan and bananen. */
const stem = (w: string) => w.replace(/([aeou])\1/g, '$1');
const same = (x: string, y: string) => {
  const [a, b] = [stem(x), stem(y)];
  return a === b || ['s', 'n', 'en', 'eren'].some((e) => a === b + e || b === a + e);
};

/**
 * Things that are something of their own, whatever they taste of: "Drinkyoghurt peer" is no pear. Also at the
 * end of a longer word (drinkyoghurt, appelsap). Foods that are often named before what they really are
 * (melk chocolade, wijnazijn, pasta penne) are left out: those are asked.
 */
const MADE = /(yog?hurt|kwark|skyr|kefir|drink|drank|limonade|siroop|sap|nectar|smoothie|shake|thee|tea|frisdrank|energy|vla|pudding|mousse|toetje|dessert|sorbet|roomijs|waterijs|schepijs|ijsjes?|ijslolly|koek|koeken|koekjes?|biscuits?|cookies?|wafels?|reep|repen|chips|crackers?|snoepjes?|snoep|kauwgom|taart|cake|muffins?|jam|confiture|knijpfruit|fruithapje|soep|saus|dressing|muesli|granola|cruesli|pap|toast|burgers?|noedels|noodles)$/;
/** Short words that only count by themselves: "grijs" and "prijs" are no ice cream. */
const MADE_WHOLE = new Set(['ijs', 'bar', 'bars', 'drop', 'gum', 'ice']);
/** Words that only say which one it is, so the product still is that ingredient. */
const PLAIN = new Set(['ah', 'bio', 'biologisch', 'biologische', 'vers', 'verse', 'los', 'losse', 'hele', 'heel', 'gewassen', 'ongewassen', 'gesneden', 'gehakte',
  'mager', 'magere', 'halfvolle', 'volle', 'grote', 'kleine', 'mini', 'rijpe', 'eetrijpe', 'zoete', 'rode', 'witte', 'gele', 'groene', 'hollandse', 'nederlandse', 'scharrel', 'vrije', 'uitloop', 'diepvries', 'bevroren', 'naturel', 'ongezouten', 'gezouten', 'geraspte', 'gemalen', 'gepelde']);

/**
 * Whether a product is this ingredient. Its name has to end with the ingredient as whole words, because in
 * Dutch the last word says what a thing is ("Magere kwark" is kwark, "Melk chocolade" is no melk).
 * - `is`: nothing else in the name but the brand and plain words ("AH Biologisch Peer").
 * - `other`: the ingredient is only its taste ("Optimel Drinkyoghurt Peer").
 * - `ask`: it could be ("Conference peer"), so the product page asks it.
 * - `no`: the name doesn't end with it; the product keeps its own name.
 */
export function matchIngredient(title: string, ingredient: string, brand?: string | null): 'is' | 'ask' | 'other' | 'no' {
  const all = words(title);
  if (all.includes('en')) return 'no'; // "Kip en rijst" is neither
  const cut = all.findIndex((w, i) => i > 0 && WITH.has(w));
  const t = cut < 0 ? all : all.slice(0, cut);
  const i = words(ingredient);
  if (!i.length || t.length < i.length || !i.every((w, n) => same(t[t.length - i.length + n], w))) return 'no';
  const by = new Set(words(brand ?? ''));
  const rest = t.slice(0, t.length - i.length).filter((w) => !by.has(w) && !PLAIN.has(w));
  if (rest.some((w) => MADE.test(w) || MADE_WHOLE.has(w))) return 'other';
  return rest.length ? 'ask' : 'is';
}

/** Values too far apart for the same thing ("Gedroogde mango" and mango), per 100 g. */
export const farApart = (a: number, b: number) => Math.abs(a - b) > Math.max(40, Math.max(a, b) * 0.5);

/**
 * Whether the product chosen for an ingredient goes with it. `wrong`: it is something made, like Peer with
 * "Optimel Drinkyoghurt Peer" or "Yoghurt met peer". `maybe`: the names have nothing in common, which can
 * still be right (Pasta with "AH Fusilli"). Null: fine, and that is soon so, because someone chose it.
 */
export function clashes(title: string, ingredient: string, brand?: string | null): 'wrong' | 'maybe' | null {
  const m = matchIngredient(title, ingredient, brand);
  if (m !== 'no') return m === 'other' ? 'wrong' : null;
  const made = (w: string) => MADE.test(w) || MADE_WHOLE.has(w);
  const [t, i] = [words(title), words(ingredient).filter((w) => !PLAIN.has(w) && !WITH.has(w))];
  if (!i.length) return null;
  if (!i.some(made) && t.some(made)) return 'wrong';
  return i.some((x) => t.some((y) => same(x, y) || (Math.min(x.length, y.length) >= 4 && (stem(x).includes(stem(y)) || stem(y).includes(stem(x)))) || (x.length >= 2 && y.endsWith(`${x}eren`)))) ? null : 'maybe';
}
