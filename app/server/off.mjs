// Barcode lookup on Open Food Facts (free, no key): one product by its EAN/GTIN,
// with its values per 100 g (or 100 ml) in the same shape as an AH hit.

const BASE = (process.env.OFF_URL || 'https://world.openfoodfacts.org').replace(/\/+$/, '');
const FIELDS = 'code,product_name,product_name_nl,generic_name_nl,brands,quantity,nutriments';
// OFF asks automated clients to name themselves; no contact details are sent.
const UA = 'Keukenkast/1.0 (self-hosted meal planner)';

export class OffError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Digits only, 8 to 14 of them; leading zeros are kept for the lookup. */
export function cleanEan(v) {
  const d = String(v ?? '').replace(/\s+/g, '');
  return /^\d{8,14}$/.test(d) ? d : null;
}
/** The same code written as EAN-13, UPC-A or GTIN-14 compares equal without its leading zeros. */
export const eanKey = (v) => String(v ?? '').replace(/^0+/, '');

const round = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
const val = (n, k) => {
  const x = Number(n?.[`${k}_100g`]);
  return Number.isFinite(x) && x >= 0 ? x : null;
};

export function offProduct(p, code) {
  const n = p?.nutriments ?? {};
  let kcal = val(n, 'energy-kcal');
  if (kcal == null && val(n, 'energy') != null) kcal = val(n, 'energy') / 4.184; // energy_100g is in kJ
  const carb = val(n, 'carbohydrates');
  const protein = val(n, 'proteins');
  const fat = val(n, 'fat');
  const brand = String(p?.brands ?? '').split(',')[0].trim() || null;
  const name = String(p?.product_name_nl || p?.product_name || p?.generic_name_nl || '').trim();
  const quantity = String(p?.quantity ?? '').trim() || null;
  return {
    gtin: String(p?.code || code),
    title: name || (brand ? `${brand} product` : `Product ${code}`),
    named: !!name,
    brand,
    sales_unit_size: quantity,
    basis_unit: quantity && /\d\s*(ml|cl|l)\b/i.test(quantity) ? 'ml' : 'g',
    has_nutrition: kcal != null && carb != null && protein != null && fat != null,
    kcal: round(kcal),
    carb: round(carb),
    protein: round(protein),
    fat: round(fat),
    sugar: round(val(n, 'sugars')),
    fiber: round(val(n, 'fiber')),
    satfat: round(val(n, 'saturated-fat')),
  };
}

/** The product for a barcode, or null when Open Food Facts doesn't know it. */
export async function lookupOff(ean) {
  const code = cleanEan(ean);
  if (!code) throw new OffError(400, 'bad barcode');
  let r;
  try {
    r = await fetch(`${BASE}/api/v2/product/${code}.json?fields=${FIELDS}`, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new OffError(502, 'open food facts unreachable');
  }
  if (r.status === 404) return null;
  if (!r.ok) throw new OffError(502, `open food facts ${r.status}`);
  const j = await r.json().catch(() => null);
  if (!j || j.status !== 1 || !j.product) return null;
  return offProduct(j.product, code);
}
