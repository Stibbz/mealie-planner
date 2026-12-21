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
 * Whether a product is this ingredient: its name ends with the ingredient as whole words, because in
 * Dutch the last word says what a thing is ("Magere kwark" is kwark, "Melk chocolade" is no melk).
 * When unsure the answer is no: the product then simply keeps its own name.
 */
export function isIngredient(title: string, ingredient: string): boolean {
  const all = words(title);
  if (all.includes('en')) return false; // "Kip en rijst" is neither
  const cut = all.findIndex((w, i) => i > 0 && WITH.has(w));
  const t = cut < 0 ? all : all.slice(0, cut);
  const i = words(ingredient);
  return i.length > 0 && t.length >= i.length && i.every((w, n) => same(t[t.length - i.length + n], w));
}
