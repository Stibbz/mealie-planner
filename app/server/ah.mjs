// Live product lookup on Albert Heijn, for filling in a hand-made entry.
// Same anonymous mobile API as nutrition/ah-match.mjs, which did the bulk import.

const GQL = 'https://api.ah.nl/graphql';
const GS1 = {
  'ENER-': 'kcal', 'PRO-': 'protein', 'FAT': 'fat', 'FASAT': 'satfat',
  'CHOAVL': 'carb', 'SUGAR-': 'sugar', 'FIBTG': 'fiber', 'SALTEQ': 'salt',
};
const NOT_FOOD = /huishoud|schoonmaak|was(middel|goed)|drogis|persoonlijke verzorging|huisdier|dier(enwinkel)?|koken.*tafelen|vrije tijd|speelgoed|elektr|bloem(en)? en planten|tuin|kleding|boeken|cadeau|kaart|servies|opberg/i;

const SEARCH = `query Search($input: SearchProductsInput!){
  searchProductsExperimental(input:$input){ products{ id title salesUnitSize category } }}`;
const detailQuery = (withBrand) => `query P($id: Int!){ product(id:$id){ id title salesUnitSize${withBrand ? ' brand' : ''}
  tradeItem{ gtin nutritions{ basisQuantity servingSize preparationState nutrients{ value type } } } }}`;

export class AhError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let cached = { token: null, until: 0 };
// The brand field is asked for once; if AH's schema refuses it, titles are used instead.
let brandField = true;

async function token() {
  if (cached.token && Date.now() < cached.until) return cached.token;
  const r = await fetch('https://api.ah.nl/mobile-auth/v1/auth/token/anonymous', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId: 'appie-android' }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new AhError(502, `ah token ${r.status}`);
  const j = await r.json();
  const ttl = Math.min(Number(j.expires_in) || 1800, 6 * 3600);
  cached = { token: j.access_token, until: Date.now() + (ttl - 60) * 1000 };
  return cached.token;
}

async function gql(query, variables) {
  const r = await fetch(GQL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(8000),
  });
  if (r.status === 401) cached = { token: null, until: 0 };
  if (!r.ok) throw new AhError(502, `ah ${r.status}`);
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

// One serving in grams, from the label's serving size ("1 broodje (60 g)", "60 gram"). Per 100 g
// values are the basis, so a serving only helps where it is a weight.
export function servingGrams(product) {
  for (const n of product?.tradeItem?.nutritions ?? []) {
    const m = String(n.servingSize ?? '').match(/([\d.,]+)\s*(?:g|gr|gram)\b/i);
    const v = m ? num(m[1]) : null;
    if (v != null && v > 0 && v <= 2000) return v;
  }
  return null;
}

async function product(id) {
  if (brandField) {
    try {
      return (await gql(detailQuery(true), { id })).product;
    } catch (e) {
      if (!/brand/i.test(e.message)) throw e;
      brandField = false;
    }
  }
  return (await gql(detailQuery(false), { id })).product;
}

const brandOf = (p) =>
  (typeof p.brand === 'string' && p.brand) || p.brand?.name || (/^AH\b/.test(p.title) ? 'AH' : null);

export async function searchAh(term) {
  const query = String(term ?? '').trim().slice(0, 80);
  if (query.length < 2) throw new AhError(400, 'query too short');
  const found = await gql(SEARCH, { input: { query } });
  const hits = (found.searchProductsExperimental?.products ?? [])
    .filter((p) => !(p.category && NOT_FOOD.test(p.category)))
    .slice(0, 6);
  const items = await Promise.all(hits.map(async (h) => {
    try {
      const p = await product(h.id);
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
    } catch {
      return { id: h.id, title: h.title, brand: brandOf(h), sales_unit_size: h.salesUnitSize ?? null,
               category: h.category ?? null, has_nutrition: false };
    }
  }));
  return { items };
}
