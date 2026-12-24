// What a barcode is. ah.nl is the most trusted source, so it is asked first, by the code and then by
// the name the code has elsewhere; Open Food Facts only answers when AH doesn't have the product.
import { searchAh } from './ah.mjs';
import { eanKey, lookupOff } from './off.mjs';

const LIKE_MAX = 3;
const FILLER = new Set(['de', 'het', 'een', 'en', 'met', 'van', 'the', 'and', 'with']);
const plain = (x) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/albert heijn/g, 'ah').replace(/['’]/g, '');
/** The words that say what a product is; the size of the pack is no part of that. */
const words = (x) => plain(x).replace(/\d+([.,]\d+)?\s*(kg|g|gram|ml|cl|l|liter|stuks?)\b/g, ' ').replace(/[^a-z0-9%.,]+/g, ' ')
  .split(' ').map((w) => w.replace(/^[.,]+|[.,]+$/g, '')).filter((w) => w && !FILLER.has(w) && !/%/.test(w));
const percents = (x) => [...plain(x).matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)].map((m) => parseFloat(m[1].replace(',', '.')));
const same = (a, b) => a === b || ['s', 'n', 'en'].some((e) => a === b + e || b === a + e);
const has = (list, w) => list.some((x) => same(x, w));

/**
 * How much an AH product looks like the scanned one, 0 (no) to 1. Another brand, another fat percentage
 * or clearly other values is another product, however much the names look alike.
 */
export function likeness(scanned, hit) {
  const brand = words(scanned.brand);
  const theirs = words(`${hit.brand ?? ''} ${hit.title}`);
  if (!brand.every((w) => has(theirs, w))) return 0;
  const [p, q] = [percents(scanned.title), percents(hit.title)];
  if (p.length && q.length && !p.some((x) => q.includes(x))) return 0;
  if (scanned.has_nutrition && hit.has_nutrition && Math.abs(scanned.kcal - hit.kcal) > Math.max(15, scanned.kcal * 0.2)) return 0;
  const name = words(scanned.title).filter((w) => !has(brand, w));
  if (!name.length) return brand.length ? 1 : 0;
  const score = name.filter((w) => has(theirs, w)).length / name.length;
  // Without a brand only the whole name is enough to go by.
  return score >= (brand.length ? 0.6 : 1) ? score : 0;
}

const exact = (items, ean) => items.filter((i) => i.gtin && eanKey(i.gtin) === eanKey(ean));

/**
 * { ah: AH products with exactly this barcode, ahLike: AH products that look like it by name,
 *   off: Open Food Facts, only when AH doesn't have the barcode itself, dbLike: your own database
 *   (NEVO too) by name, only when nobody has values for the barcode }.
 * Each source answers on its own when another is down. An AH product you saved before is the answer already.
 */
export async function lookupBarcode(ean, own, searchDb = () => []) {
  const out = { ean, own, ah: [], ahLike: [], ahDown: false, off: null, offDown: false, dbLike: [] };
  if (own.some((v) => v.source === 'ah')) return out;
  const ask = (term) => searchAh(term).then((r) => r.items, () => {
    out.ahDown = true;
    return [];
  });
  const [byCode, off] = await Promise.all([ask(ean), lookupOff(ean).catch(() => {
    out.offDown = true;
    return null;
  })]);
  out.ah = exact(byCode, ean);
  const useful = () => out.ah.some((i) => i.has_nutrition);
  if (useful()) return out;

  const known = [off?.named && off, ...own.map((v) => ({ ...v, title: v.name, has_nutrition: v.kcal != null }))].filter((x) => x && x.title);
  const terms = new Set(known.flatMap((x) => [plain(x.title).includes(plain(x.brand)) ? x.title : `${x.brand} ${x.title}`, x.title]));
  const like = new Map();
  for (const term of [...terms].slice(0, 3)) {
    if (out.ahDown) break;
    const items = await ask(term);
    if (!out.ah.length) out.ah = exact(items, ean);
    if (useful()) return { ...out, ahLike: [] };
    for (const i of items) {
      const score = Math.max(...known.map((x) => likeness(x, i)));
      if (score > 0 && i.has_nutrition && !like.has(i.id)) like.set(i.id, { i, score });
    }
    if (like.size) break;
  }
  out.ahLike = [...like.values()].sort((a, b) => b.score - a.score).slice(0, LIKE_MAX).map((x) => x.i);
  out.off = off;
  if (!own.length && off?.named && off.title.length > 1 && !off.has_nutrition && !out.ahLike.length) out.dbLike = searchDb(off.title).slice(0, LIKE_MAX);
  return out;
}
