const GQL = 'https://api.ah.nl/graphql';

const GS1 = {
  'ENER-': 'kcal', 'PRO-': 'protein_g', 'FAT': 'fat_g', 'FASAT': 'satfat_g',
  'CHOAVL': 'carb_g', 'SUGAR-': 'sugar_g', 'FIBTG': 'fiber_g', 'SALTEQ': 'salt_g',
};

async function token() {
  const r = await fetch('https://api.ah.nl/mobile-auth/v1/auth/token/anonymous', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId: 'appie-android' }),
  });
  if (!r.ok) throw new Error(`token ${r.status}`);
  return (await r.json()).access_token;
}

async function gql(tk, query, variables) {
  const r = await fetch(GQL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}` },
    body: JSON.stringify({ query, variables }),
  });
  const j = await r.json();
  if (j.errors) throw new Error(j.errors.map((e) => e.message).join('; '));
  return j.data;
}

const SEARCH = `query Search($input: SearchProductsInput!){
  searchProductsExperimental(input:$input){ products{ id title salesUnitSize } totalFound }}`;

const DETAIL = `query P($id: Int!){ product(id:$id){
  id title salesUnitSize
  tradeItem{ gtin ingredients{statement}
    nutritions{ basisQuantity servingSize preparationState
      nutrients{ name value type } } } }}`;

// "221.0 kJ (52.0 kcal)" -> 52 ; "9.0 g" -> 9 ; "139.0 mg" -> 0.139
function toGrams(raw) {
  if (!raw) return null;
  const kcal = raw.match(/([\d.,]+)\s*kcal/i);
  if (kcal) return num(kcal[1]);
  const m = raw.match(/([\d.,]+)\s*(mg|g|kj)\b/i);
  if (!m) return null;
  const v = num(m[1]);
  if (v === null) return null;
  return m[2].toLowerCase() === 'mg' ? v / 1000 : v;
}
const num = (s) => {
  const v = parseFloat(String(s).replace(',', '.'));
  return Number.isFinite(v) ? v : null;
};

// basisQuantity is free text and the list has >1 entry on some products
function pickBasis(nutritions) {
  const per100 = (nutritions || []).filter((n) => {
    const m = String(n.basisQuantity || '').match(/([\d.,]+)\s*(gram|milliliter)/i);
    return m && Math.round(num(m[1])) === 100;
  });
  if (!per100.length) return null;
  const raw = per100.find((n) => /onbereid/i.test(n.preparationState || ''));
  return raw || per100[0];
}

function macros(product) {
  const basis = pickBasis(product?.tradeItem?.nutritions);
  if (!basis) return null;
  const out = {
    basis: basis.basisQuantity,
    preparationState: basis.preparationState ?? null,
    variants: product.tradeItem.nutritions.length,
  };
  for (const n of basis.nutrients || []) {
    const key = GS1[n.type];
    if (key && out[key] === undefined) out[key] = toGrams(n.value);
  }
  return out;
}

const term = process.argv.slice(2).join(' ') || 'magere kwark';
const tk = await token();
const found = await gql(tk, SEARCH, { input: { query: term } });
const hits = found.searchProductsExperimental.products.slice(0, 5);
console.log(`"${term}" -> ${found.searchProductsExperimental.totalFound} hits, showing ${hits.length}\n`);

for (const h of hits) {
  const d = await gql(tk, DETAIL, { id: h.id });
  const m = macros(d.product);
  console.log(`${h.id}  ${h.title}  (${h.salesUnitSize})`);
  console.log(`   gtin ${d.product.tradeItem?.gtin ?? '-'}`);
  if (!m) { console.log('   NO NUTRITION\n'); continue; }
  console.log(`   per ${m.basis} [${m.preparationState ?? 'n/a'}] (${m.variants} variant(s))`);
  console.log(`   kcal ${m.kcal ?? '?'}  eiwit ${m.protein_g ?? '?'}g  kh ${m.carb_g ?? '?'}g` +
              `  vet ${m.fat_g ?? '?'}g  vezel ${m.fiber_g ?? '?'}g  zout ${m.salt_g ?? '?'}g\n`);
}
