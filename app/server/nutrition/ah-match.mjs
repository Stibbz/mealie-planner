import { readFileSync, writeFileSync } from 'node:fs';

const REP = process.argv[2] || './yazio-repertoire.json';
const OUT = process.argv[3] || './ah-matches.json';
const ONLY = (process.env.ONLY || 'ah_own,national_brand,other_retailer,foodservice,generic').split(',');
const LIMIT = Number(process.env.LIMIT || 0);

const GS1 = { 'ENER-':'kcal','PRO-':'protein','FAT':'fat','FASAT':'satfat',
              'CHOAVL':'carb','SUGAR-':'sugar','FIBTG':'fiber','SALTEQ':'salt' };

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const num = (s) => { const v = parseFloat(String(s).replace(',', '.')); return Number.isFinite(v) ? v : null; };

async function token() {
  const r = await fetch('https://api.ah.nl/mobile-auth/v1/auth/token/anonymous', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ clientId:'appie-android' }),
  });
  if (!r.ok) throw new Error(`token ${r.status}`);
  return (await r.json()).access_token;
}
async function gql(tk, query, variables) {
  const r = await fetch('https://api.ah.nl/graphql', {
    method:'POST', headers:{'Content-Type':'application/json', Authorization:`Bearer ${tk}`},
    body: JSON.stringify({ query, variables }),
  });
  const j = await r.json();
  if (j.errors) throw new Error(j.errors.map(e=>e.message).join('; '));
  return j.data;
}
const Q_SEARCH = `query Search($input: SearchProductsInput!){
  searchProductsExperimental(input:$input){ products{ id title salesUnitSize category webPath } }}`;

// AH search spans the whole webshop; reject non-food before scoring
const NOT_FOOD = /huishoud|schoonmaak|was(middel|goed)|drogis|persoonlijke verzorging|baby en kind|huisdier|dier(enwinkel)?|koken.*tafelen|vrije tijd|speelgoed|elektr|bloem(en)? en planten|tuin|kleding|boeken|cadeau|kaart|servies|opberg|gezondheid en sport/i;
const MIN_SCORE = Number(process.env.MIN_SCORE || 0.34);
const isFood = (c) => !(c && NOT_FOOD.test(c));
const Q_DETAIL = `query P($id: Int!){ product(id:$id){ id title salesUnitSize
  tradeItem{ gtin ingredients{statement}
    nutritions{ basisQuantity servingSize preparationState nutrients{ name value type } } } }}`;

function toVal(raw){
  if(!raw) return null;
  const k = raw.match(/([\d.,]+)\s*kcal/i); if (k) return num(k[1]);
  const m = raw.match(/([\d.,]+)\s*(mg|g)\b/i); if(!m) return null;
  const v = num(m[1]); return m[2].toLowerCase()==='mg' ? v/1000 : v;
}
function macros(p){
  const list = p?.tradeItem?.nutritions || [];
  const per100 = [];
  for (const n of list) {
    const m = String(n.basisQuantity||'').match(/([\d.,]+)\s*(gram|milliliter)/i);
    if (m && Math.round(num(m[1]))===100) per100.push({ n, unit: /gram/i.test(m[2]) ? 'g' : 'ml' });
  }
  if(!per100.length) return null;
  // grams win over millilitres; unprepared wins over prepared
  per100.sort((a,b) => (a.unit==='g'?0:1) - (b.unit==='g'?0:1)
    || (/onbereid/i.test(b.n.preparationState||'') - /onbereid/i.test(a.n.preparationState||'')));
  const b = per100[0].n;
  const out = { basis:b.basisQuantity, basis_unit:per100[0].unit, variants:list.length,
                units_available:[...new Set(per100.map(x=>x.unit))] };
  for (const n of b.nutrients||[]) { const key=GS1[n.type]; if(key && out[key]===undefined) out[key]=toVal(n.value); }
  return out;
}

// crude but effective: token overlap, length-normalised
const STOP = new Set(['ah','albert','heijn','biologisch','bio','vers','verse','naturel','per','stuk','voordeelpak','pakket']);
function norm(s){
  return (s||'').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu,'')
    .replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(w=>w.length>2 && !STOP.has(w));
}
// Dutch compounds: 'snoeptomaten' vs 'snoepgroente tomaat' must not score 0
function wordSim(x,y){
  if(x===y) return 1;
  if(x.startsWith(y)||y.startsWith(x)) return 0.9;
  if(x.includes(y)||y.includes(x)) return 0.75;
  const tri=w=>{const o=new Set();for(let i=0;i<w.length-2;i++)o.add(w.slice(i,i+3));return o;};
  const T1=tri(x),T2=tri(y); if(!T1.size||!T2.size) return 0;
  let h=0; for(const t of T1) if(T2.has(t)) h++;
  const c=h/Math.min(T1.size,T2.size);   // containment, not Jaccard
  return c>=0.5 ? c*0.8 : 0;
}
function score(a, b){
  const A=norm(a), B=norm(b);
  if(!A.length||!B.length) return 0;
  let total=0;
  for(const x of A){ let best=0; for(const y of B) best=Math.max(best, wordSim(x,y)); total+=best; }
  return total / A.length;   // how much of the Yazio name AH's title explains
}

const agree = (ah, yz) => {
  const pairs=[['kcal','kcal'],['protein','protein'],['carb','carb'],['fat','fat']];
  const d=[];
  for(const [a,y] of pairs){
    const x=ah?.[a], v=yz?.[y];
    if(x==null||v==null) continue;
    const base=Math.max(Math.abs(x),Math.abs(v),1);
    d.push(Math.abs(x-v)/base);
  }
  if(!d.length) return null;
  return d.reduce((s,n)=>s+n,0)/d.length;
};

const all = JSON.parse(readFileSync(REP,'utf8'));
const repClass = new Map(all.map(r=>[r.product_id, r.class]));
const rep = all.filter(r=>ONLY.includes(r.class));
const work = LIMIT ? rep.slice(0,LIMIT) : rep;
console.error(`matching ${work.length} products (classes: ${ONLY.join(',')})`);

const tk = await token();
const results=[];
for (const [i,r] of work.entries()) {
  const brandish = r.producer && !/^(ah|albert ?heijn)/i.test(r.producer) ? r.producer : '';
  const query = `${brandish} ${r.name}`.trim().slice(0,80);
  let out = { yazio:{ product_id:r.product_id, name:r.name, producer:r.producer,
                      times_logged:r.times_logged, per_100:r.per_100,
                      servings:r.servings, base_unit:r.base_unit } };
  try {
    const s = await gql(tk, Q_SEARCH, { input:{ query } });
    const raw = s.searchProductsExperimental.products||[];
    const dropped = raw.filter(c=>!isFood(c.category));
    const cands = raw.filter(c=>isFood(c.category)).slice(0,5)
      .map(c=>({ ...c, s: score(r.name, c.title) }))
      .sort((a,b)=>b.s-a.s);
    if(dropped.length) out.rejected_non_food = dropped.slice(0,3).map(c=>`${c.title} [${c.category}]`);
    if(!cands.length){
      out.status = raw.length ? 'no_food_candidates' : 'no_candidates';
      results.push(out); continue;
    }
    const best = cands[0];
    if (best.s < MIN_SCORE) {
      out.status='no_match';
      out.candidates = cands.map(c=>({id:c.id,title:c.title,category:c.category??null,s:+c.s.toFixed(2)}));
      results.push(out); continue;
    }
    const d = await gql(tk, Q_DETAIL, { id: best.id });
    const m = macros(d.product);
    const delta = agree(m, r.per_100);
    out.ah = { id:best.id, title:best.title, salesUnitSize:best.salesUnitSize,
               category:best.category ?? null, webPath:best.webPath ?? null,
               gtin:d.product.tradeItem?.gtin ?? null, name_score:+best.s.toFixed(2),
               macros:m, has_nutrition: !!m };
    out.alternatives = cands.slice(1).map(c=>({id:c.id,title:c.title,category:c.category??null,s:+c.s.toFixed(2)}));
    out.macro_delta = delta==null ? null : +delta.toFixed(3);
    out.status = !m ? 'no_nutrition'
               : (best.s>=0.5 && delta!=null && delta<=0.15) ? 'auto'
               : (delta!=null && delta<=0.30) ? 'probable' : 'review';
  } catch(e){ out.status='error'; out.error=String(e.message).slice(0,160); }
  results.push(out);
  if((i+1)%10===0) console.error(`  ${i+1}/${work.length}`);
  await sleep(250);
}

writeFileSync(OUT, JSON.stringify(results,null,2));
const by = results.reduce((a,r)=>(a[r.status]=(a[r.status]||0)+1,a),{});
console.error('\n=== status ===');
for(const [k,v] of Object.entries(by).sort((a,b)=>b[1]-a[1])) console.error(`  ${k.padEnd(15)} ${v}`);

const cls = {};
for (const r of results) {
  const c = repClass.get(r.yazio.product_id) || '?';
  (cls[c] ||= {})[r.status] = ((cls[c]||{})[r.status]||0)+1;
}
console.error('\n=== status by class ===');
for (const [c,m] of Object.entries(cls)) {
  const tot = Object.values(m).reduce((s,n)=>s+n,0);
  console.error(`  ${c.padEnd(16)} n=${String(tot).padStart(3)}  ` +
    Object.entries(m).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${k}:${v}`).join('  '));
}
const noNut = results.filter(r=>r.status==='no_nutrition').slice(0,15);
if (noNut.length) {
  console.error('\n=== AH found the product but has NO nutrition (first 15) ===');
  for (const r of noNut) console.error(`  ${r.yazio.name} -> ${r.ah?.title}`);
}
console.error(`\nwrote ${OUT}`);
