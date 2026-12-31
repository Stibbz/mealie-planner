// Live product lookup on Albert Heijn, for filling in a hand-made entry.
// Same anonymous mobile API as nutrition/ah-match.mjs, which did the bulk import.

const API = (process.env.AH_URL || 'https://api.ah.nl').replace(/\/+$/, '');
const GQL = `${API}/graphql`;
const GS1 = {
  'ENER-': 'kcal', 'PRO-': 'protein', 'FAT': 'fat', 'FASAT': 'satfat',
  'CHOAVL': 'carb', 'SUGAR-': 'sugar', 'FIBTG': 'fiber', 'SALTEQ': 'salt',
};
const NOT_FOOD = /huishoud|schoonmaak|was(middel|goed)|drogis|persoonlijke verzorging|huisdier|dier(enwinkel)?|koken.*tafelen|vrije tijd|speelgoed|elektr|bloem(en)? en planten|tuin|kleding|boeken|cadeau|kaart|servies|opberg/i;

const SEARCH = `query Search($input: SearchProductsInput!){
  searchProductsExperimental(input:$input){ products{ id title salesUnitSize category } }}`;
const detailQuery = (x) => `query P($id: Int!){ product(id:$id){ id title salesUnitSize${x.brand ? ' brand' : ''}
  tradeItem{ gtin${x.contents ? ' contents{ servingSize }' : ''} nutritions{ basisQuantity servingSize preparationState nutrients{ value type } } } }}`;

export class AhError extends Error {
  constructor(status, message, upstream = null) {
    super(message);
    this.status = status;
    this.upstream = upstream; // what ah.nl itself answered; 403 = it blocks this server
  }
}

let cached = { token: null, until: 0 };
// Fields that are nice to have: one that AH's schema refuses is left out from then on.
const extra = { brand: true, contents: true };

async function token() {
  if (cached.token && Date.now() < cached.until) return cached.token;
  const r = await fetch(`${API}/mobile-auth/v1/auth/token/anonymous`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId: 'appie-android' }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new AhError(502, `ah token ${r.status}`, r.status);
  const j = await r.json();
  const ttl = Math.min(Number(j.expires_in) || 1800, 6 * 3600);
  cached = { token: j.access_token, until: Date.now() + (ttl - 60) * 1000 };
  return cached.token;
}

async function gql(query, variables, again = false) {
  const r = await fetch(GQL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(8000),
  });
  if (r.status === 401) {
    cached = { token: null, until: 0 };
    // AH withdrew the token early: once more with a new one.
    if (!again) return gql(query, variables, true);
  }
  if (!r.ok) throw new AhError(502, `ah ${r.status}`, r.status);
  const j = await r.json();
  if (j.errors) throw new AhError(502, j.errors.map((e) => e.message).join('; ').slice(0, 200));
  return j.data;
}

const num = (s) => {
  const v = parseFloat(String(s).replace(',', '.'));
  return Number.isFinite(v) ? v : null;
};

function toVal(raw) {
  if (!raw) return null;
  const k = String(raw).match(/([\d.,]+)\s*kcal/i);
  if (k) return num(k[1]);
  const m = String(raw).match(/([\d.,]+)\s*(mg|g)\b/i);
  if (!m) return null;
  const v = num(m[1]);
  return v == null ? null : m[2].toLowerCase() === 'mg' ? v / 1000 : v;
}

// Per 100 g wins over per 100 ml, unprepared over prepared (as in the bulk import).
function macros(product) {
  const per100 = [];
  for (const n of product?.tradeItem?.nutritions ?? []) {
    const m = String(n.basisQuantity || '').match(/([\d.,]+)\s*(gram|milliliter)/i);
    if (m && Math.round(num(m[1])) === 100) per100.push({ n, unit: /gram/i.test(m[2]) ? 'g' : 'ml' });
  }
  if (!per100.length) return null;
  per100.sort((a, b) => (a.unit === 'g' ? 0 : 1) - (b.unit === 'g' ? 0 : 1)
    || (/onbereid/i.test(b.n.preparationState || '') - /onbereid/i.test(a.n.preparationState || '')));
  const out = { basis_unit: per100[0].unit };
  for (const x of per100[0].n.nutrients || []) {
    const key = GS1[x.type];
    if (key && out[key] === undefined) {
      const v = toVal(x.value);
      out[key] = v == null ? null : Math.round(v * 100) / 100;
    }
  }
  return out;
}

/** "25.0 Gram", "1 broodje (60 g)", "0.25 Liter" in grams (or ml, which count the same here). */
export function weightOf(text) {
  const m = /([\d.,]+)\s*(kilogram|kg|gram|gr|g|milliliter|ml|centiliter|cl|deciliter|dl|liter|l)\b/i.exec(String(text ?? ''));
  const v = m ? num(m[1]) : null;
  if (v == null) return null;
  const g = v * ({ k: 1000, l: 1000, c: 10, d: 100 }[m[2][0].toLowerCase()] ?? 1);
  return g > 0 && g <= 2000 ? Math.round(g * 10) / 10 : null;
}

/**
 * One serving in grams. The "Portiegrootte" on ah.nl is the serving size under contents. The one with
 * the nutrition table usually only repeats the 100 g those values are for, so it counts only when it
 * says something else.
 */
export function servingGrams(product) {
  const own = weightOf(product?.tradeItem?.contents?.servingSize);
  if (own != null) return own;
  for (const n of product?.tradeItem?.nutritions ?? []) {
    const g = weightOf(n.servingSize);
    if (g != null && g !== 100) return g;
  }
  return null;
}

async function product(id) {
  for (;;) {
    // Products are looked up side by side: another one may have switched a field off since this one asked.
    const asked = { ...extra };
    try {
      return (await gql(detailQuery(asked), { id })).product;
    } catch (e) {
      const refused = Object.keys(asked).find((f) => asked[f] && new RegExp(f, 'i').test(e.message));
      if (!refused) throw e;
      extra[refused] = false;
    }
  }
}

/** The serving of one product, for products saved before servings were kept. Null when AH has none. */
export async function ahServing(id) {
  const p = await product(id);
  if (!p) return null;
  return servingGrams(p);
}

const brandOf = (p) =>
  (typeof p.brand === 'string' && p.brand) || p.brand?.name || (/^AH\b/.test(p.title) ? 'AH' : null);

/** One AH product with its values, as the search gives it. */
function itemOf(p, h = p) {
  const m = macros(p);
  return {
    id: h.id,
    title: p.title ?? h.title,
    brand: brandOf(p),
    sales_unit_size: p.salesUnitSize ?? h.salesUnitSize ?? null,
    gtin: p.tradeItem?.gtin ?? null,
    serving_g: servingGrams(p),
    category: h.category ?? null,
    has_nutrition: !!m,
    ...(m ?? {}),
  };
}

/** One product by its number on ah.nl, or null when AH doesn't have it. */
export async function ahItem(id) {
  const p = await product(id);
  return p ? itemOf(p) : null;
}

export async function searchAh(term) {
  const query = String(term ?? '').trim().slice(0, 80);
  if (query.length < 2) throw new AhError(400, 'query too short');
  const found = await gql(SEARCH, { input: { query } });
  const hits = (found.searchProductsExperimental?.products ?? [])
    .filter((p) => !(p.category && NOT_FOOD.test(p.category)))
    .slice(0, 6);
  const items = await Promise.all(hits.map(async (h) => {
    try {
      return itemOf(await product(h.id), h);
    } catch (e) {
      if (e.upstream === 403) throw e;
      // `failed`: AH did not answer, which is not the same as a product without values.
      return { id: h.id, title: h.title, brand: brandOf(h), sales_unit_size: h.salesUnitSize ?? null,
               category: h.category ?? null, has_nutrition: false, failed: true };
    }
  }));
  return { items };
}
