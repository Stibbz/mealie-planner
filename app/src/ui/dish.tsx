// A drawn dish for a recipe without a photo: seen from above, always the same table, plate and light
// (top left), so every picture in a list belongs together. What lies on it comes from the ingredients.
import { useEffect, useRef, useState, type JSX } from 'react';
import type { Recipe } from '../lib/model';

type P = { x: number; y: number; a: number; s: number; i: number };
const rng = (seed: string) => {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)), ((h ^= h >>> 16) >>> 0) / 4294967296);
};
/** Even but natural spread: a sunflower pattern with some jitter. */
function spread(rnd: () => number, n: number, r: number, cx = 100, cy = 100, turn = rnd() * 6): P[] {
  return Array.from({ length: n }, (_, i) => {
    const d = r * Math.sqrt((i + 0.5) / n), t = turn + i * 2.39996;
    return { x: cx + d * Math.cos(t) + (rnd() - 0.5) * 7, y: cy + d * Math.sin(t) + (rnd() - 0.5) * 7, a: rnd() * 360, s: 0.85 + rnd() * 0.35, i };
  });
}
const at = (p: P, body: JSX.Element, k: string | number, sh = true) => (
  <g key={k} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`}>
    {sh && <ellipse cx={1.8} cy={2.6} rx={7.5 * p.s} ry={6.2 * p.s} fill="#000" opacity=".22" />}
    <g transform={`rotate(${p.a.toFixed(0)}) scale(${(p.s * 1.25).toFixed(2)})`}>{body}</g>
  </g>
);
const LEAF = 'M0-6C4-4 5 1 0 7C-5 1-4-4 0-6Z';
/** One piece per ingredient, drawn around 0,0 at about 12 units wide; n = how many go on a plate, r = how far they spread. */
const PIECE: Record<string, { n: number; r?: number; flat?: boolean; d: (i: number) => JSX.Element }> = {
  kip: { n: 8, r: 46, d: () => <><path d="M-9-5Q-4-9 3-7Q10-5 9 1Q8 7 0 7Q-9 7-10 1Z" fill="url(#d-kip)" /><path d="M-6-3L1-5M-5 1L5-2M-2 4L6 2" stroke="#8a5423" strokeWidth="1.5" strokeLinecap="round" opacity=".7" /></> },
  gehakt: { n: 26, r: 34, d: () => <path d="M-4-2Q-1-5 3-3Q5 0 3 3Q-1 5-4 2Z" fill="#6b3a22" stroke="#4d2716" strokeWidth=".7" /> },
  kipgehakt: { n: 20, r: 52, d: () => <path d="M-4-2Q-1-5 3-3Q5 0 3 3Q-1 5-4 2Z" fill="#c08a52" stroke="#93602f" strokeWidth=".7" /> },
  ui: { n: 6, r: 50, flat: true, d: () => <path d="M-7 3A8 8 0 017 3" fill="none" stroke="#e6cfe0" strokeWidth="1.8" strokeLinecap="round" opacity=".85" /> },
  paprika: { n: 8, r: 50, d: () => <><path d="M-9 3Q0-9 9 3Q7 6 5 4Q0-3-5 5Q-8 6-9 3Z" fill="#d13b2a" /><path d="M-6 0Q0-6 6 0" stroke="#f58d72" strokeWidth="1.1" fill="none" strokeLinecap="round" /></> },
  courgette: { n: 7, r: 50, d: () => <><circle r="7" fill="#4c7a35" /><circle r="5.8" fill="#dbe5a5" /><circle r="3" fill="#c9d788" /><g fill="#f0f3cf"><circle cx="1.6" cy="0" r=".7" /><circle cx="-1.2" cy="1.3" r=".7" /><circle cx="-.6" cy="-1.6" r=".7" /></g></> },
  spinazie: { n: 13, r: 52, d: () => <><path d={LEAF} transform="scale(1.35)" fill="#3f6f34" /><path d="M0-6V8" stroke="#86b063" strokeWidth=".9" /></> },
  wortel: { n: 8, r: 48, d: () => <><circle r="5.2" fill="#e2792b" /><circle r="2.4" fill="#f19b4c" /></> },
  broccoli: { n: 7, r: 48, d: () => <><path d="M-2 2L-3 8H3L2 2Z" fill="#a9c572" /><g fill="#3f7a3a"><circle cx="-4.5" r="4" /><circle cx="4.5" r="4" /><circle cy="-4" r="4.6" /></g><g fill="#5f9b50"><circle cx="-5" cy="-1.4" r="1.8" /><circle cx="3.6" cy="-1.6" r="1.8" /><circle cx="-.6" cy="-5.6" r="2.2" /></g></> },
  champignons: { n: 9, r: 52, d: () => <><path d="M-8 0Q-7-8 0-8Q7-8 8 0Q6 2 2.4 1L2.6 7H-2.6L-2.4 1Q-6 2-8 0Z" fill="#ead8be" stroke="#a07b54" strokeWidth="1" /><path d="M-5-.5Q0-3 5-.5" stroke="#8a6545" strokeWidth="1.2" fill="none" /></> },
  aardappel: { n: 13, r: 56, d: () => <><path d="M-10 3Q-7-7 3-7Q11-5 10 3Q0 8-10 3Z" fill="url(#d-pot)" /><path d="M-10 3Q0 8 10 3" stroke="#a8621d" strokeWidth="1.6" fill="none" /></> },
  lenteui: { n: 13, r: 52, flat: true, d: () => <><circle r="2.7" fill="none" stroke="#7fb04b" strokeWidth="1.7" /><circle r="1" fill="#e4efc4" /></> },
  koriander: { n: 6, r: 42, flat: true, d: () => <g fill="#4d8f3c"><path d={LEAF} transform="translate(0 -4) scale(.75)" /><path d={LEAF} transform="rotate(78) translate(0 -4) scale(.7)" /><path d={LEAF} transform="rotate(-78) translate(0 -4) scale(.7)" /></g> },
  citroen: { n: 2, r: 44, d: () => <><circle r="9" fill="#e9bf2f" /><circle r="7.6" fill="#fbf1bd" /><g stroke="#e9c94b" strokeWidth="1.1"><path d="M0-7V7M-6-3.5L6 3.5M-6 3.5L6-3.5" /></g></> },
  banaan: { n: 7, r: 38, d: () => <><circle r="8.2" fill="#efd98f" /><circle r="6.8" fill="#f8ebbd" /><g fill="#a58048"><circle cx="0" cy="-1.8" r=".7" /><circle cx="1.6" cy="1.1" r=".7" /><circle cx="-1.6" cy="1.1" r=".7" /></g></> },
  kikkererwten: { n: 22, r: 50, d: () => <><circle r="4.6" fill="#dcb26a" /><circle cx="-1.4" cy="-1.5" r="1.6" fill="#f3d79d" /></> },
  tomaat: { n: 5, r: 44, d: () => <><circle r="7" fill="#cc3a24" /><circle r="5.4" fill="#e2654a" /><g fill="#f4c38c"><ellipse cx="2.4" rx="1.6" ry="1" /><ellipse cx="-2.2" cy="1.4" rx="1.6" ry="1" /><ellipse cx="-1" cy="-2.5" rx="1.6" ry="1" /></g></> },
  feta: { n: 9, r: 46, d: () => <path d="M-5-3L2-5L6 0L2 5L-5 4Z" fill="#fbf7ec" stroke="#d9d0bd" strokeWidth=".9" /> },
  parmezaan: { n: 14, r: 30, flat: true, d: () => <path d="M-5 0L4-1.6L5 .6L-3 2Z" fill="#fbeec3" stroke="#dcc583" strokeWidth=".5" /> },
  havermout: { n: 26, r: 46, flat: true, d: () => <ellipse rx="3" ry="1.9" fill="#d9bd8a" stroke="#b7935a" strokeWidth=".5" /> },
};
const EGG = <><path d="M-17-3Q-15-16-2-15Q14-17 17-3Q19 11 5 15Q-10 18-16 8Z" fill="#fdfaf0" /><path d="M-17-3Q-15-16-2-15Q14-17 17-3" stroke="#e3d9c0" strokeWidth="1.2" fill="none" /><circle r="7" fill="url(#d-yolk)" /><ellipse cx="-2.4" cy="-2.6" rx="1.9" ry="1.3" fill="#fff" opacity=".75" /></>;
const SLICE = <><ellipse rx="9" ry="7.6" fill="#fdfaf0" stroke="#e3d9c0" strokeWidth=".8" /><circle r="4.4" fill="url(#d-yolk)" /></>;

function Strands({ rnd, c, w = 3, n = 34 }: { rnd: () => number; c: [string, string]; w?: number; n?: number }) {
  return (
    <g fill="none" strokeLinecap="round">
      {spread(rnd, n, 48).map((p, i) => {
        const r = 14 + rnd() * 20, a = p.a * Math.PI / 180, e = a + 2 + rnd() * 1.6;
        const d = `M${(p.x + r * Math.cos(a)).toFixed(1)} ${(p.y + r * Math.sin(a)).toFixed(1)}A${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${(p.x + r * Math.cos(e)).toFixed(1)} ${(p.y + r * Math.sin(e)).toFixed(1)}`;
        return <g key={i}><path d={d} stroke="#5b3714" strokeWidth={w + 1.4} opacity=".5" /><path d={d} stroke={c[i % 2]} strokeWidth={w} /></g>;
      })}
    </g>
  );
}
const Rice = ({ rnd }: { rnd: () => number }) => (
  <g>
    <path d="M36 70Q58 34 100 40Q112 60 92 84Q66 112 40 108Q28 90 36 70Z" fill="#000" opacity=".2" transform="translate(2 4)" />
    <path d="M36 70Q58 34 100 40Q112 60 92 84Q66 112 40 108Q28 90 36 70Z" fill="#f1ebdc" />
    {spread(rnd, 64, 34, 66, 74).map((p, i) => <ellipse key={i} cx={p.x} cy={p.y} rx="3.1" ry="1.3" transform={`rotate(${p.a.toFixed(0)} ${p.x.toFixed(1)} ${p.y.toFixed(1)})`} fill={i % 3 ? '#fffdf6' : '#dcd3bf'} />)}
  </g>
);
type Look = { ware?: 'plate' | 'bowl' | 'pan'; sauce?: string; rice?: boolean; strands?: [string, string]; w?: number; top?: string; skip?: string[]; extra?: (rnd: () => number) => JSX.Element };
const EGGS: Look['extra'] = () => <>{[[72, 78], [128, 82], [98, 130]].map(([x, y], i) => at({ x, y, a: i * 70, s: 1.15, i }, EGG, i, false))}</>;
const BALLS: Look['extra'] = (rnd) => <>{spread(rnd, 7, 44).map((p, i) => at({ ...p, s: 1.75 }, <><circle r="7.4" fill="url(#d-ball)" /><path d="M-3-4Q0-6 3-4" stroke="#c98a5d" strokeWidth="1" fill="none" /></>, i))}</>;
const SWIRL: Look['extra'] = () => <path d="M66 96Q86 70 110 88T140 108" stroke="#f7e9d3" strokeWidth="5" fill="none" strokeLinecap="round" opacity=".9" />;
const OMELET: Look['extra'] = () => <><path d="M44 104Q40 60 92 48Q152 44 158 96Q158 146 104 154Q52 152 44 104Z" fill="#000" opacity=".2" transform="translate(2 5)" /><path d="M44 104Q40 60 92 48Q152 44 158 96Q158 146 104 154Q52 152 44 104Z" fill="url(#d-omelet)" /></>;
const PANCAKES: Look['extra'] = () => <>{[[108, 112], [98, 102], [94, 92]].map(([x, y], i) => <g key={i}><circle cx={x + 2} cy={y + 5} r="46" fill="#000" opacity=".2" /><circle cx={x} cy={y} r="46" fill="#e8bd74" /><circle cx={x} cy={y} r="42" fill="url(#d-pan)" /></g>)}</>;
const TOAST: Look['extra'] = () => <>{[[70, 84, -14], [128, 116, 10]].map(([x, y, a], i) => <g key={i} transform={`translate(${x} ${y}) rotate(${a})`}><path d="M-27-24Q-34-40-14-39H14Q34-40 27-24V30Q27 36 21 36H-21Q-27 36-27 30Z" fill="#000" opacity=".22" transform="translate(2 4)" /><path d="M-27-24Q-34-40-14-39H14Q34-40 27-24V30Q27 36 21 36H-21Q-27 36-27 30Z" fill="#9c6330" /><path d="M-23-23Q-29-35-13-35H13Q29-35 23-23V28Q23 32 19 32H-19Q-23 32-23 28Z" fill="#dfb883" />{[[-10, -20], [10, -6], [-9, 9], [9, 21]].map(([u, v], j) => <g key={j} transform={`translate(${u} ${v}) scale(1.15)`}>{SLICE}</g>)}</g>)}</>;
const WRAPS: Look['extra'] = () => <>{[[-22, -24], [22, 10]].map(([dx, dy], i) => <g key={i} transform={`translate(${100 + dx * 0.6} ${98 + dy}) rotate(-24)`}><rect x="-52" y="-15" width="104" height="34" rx="17" fill="#000" opacity=".22" /><rect x="-54" y="-19" width="104" height="35" rx="17" fill="url(#d-wrap)" /><g fill="#a36a2f" opacity=".5"><ellipse cx="-30" cy="-8" rx="7" ry="3" /><ellipse cx="-6" cy="4" rx="8" ry="3" /><ellipse cx="-14" cy="-11" rx="4" ry="2" /></g><ellipse cx="42" cy="-1.5" rx="10" ry="17" fill="#f0d7a5" /><ellipse cx="43" cy="-1.5" rx="7.6" ry="14" fill="#8a5a2c" /><circle cx="42" cy="-8" r="4" fill="#d13b2a" /><circle cx="45" cy="0" r="4.2" fill="#e8c08a" /><circle cx="41" cy="6" r="3.6" fill="#5c9440" /></g>)}</>;

/** Which drawing an ingredient from Mealie gets (Dutch or English, first match wins); null = seen in the dish but not drawn. */
const MATCH: [RegExp, string | null][] = [
  [/bouillon|stock|broth|poeder|powder|olie\b|\boil\b|azijn|vinegar|puree|pur[eé]e|\bpaste|pasta ?saus|saus\b|sauce|sap\b|juice|zaad|seed|kruiden|spice/, null],
  [/kipgehakt|kippengehakt|kalkoengehakt/, 'kipgehakt'],
  [/gehakt|minced?\b|ground (beef|pork)|worst|chorizo|spek|bacon|rookworst/, 'gehakt'],
  [/kikkererwt|chickpea|witte bonen|kapucijner|boterbonen/, 'kikkererwten'],
  [/\bkip|kippen|chicken|kalkoen|turkey|tofu|tempeh|varkens|pork|zalm|salmon|kabeljauw|\bvis\b|garnaal|garnalen|shrimp|biefstuk|rundvlees|\bbeef/, 'kip'],
  [/lente-? ?ui|bosui|spring onion|scallion|bieslook|chives|prei\b|leek/, 'lenteui'],
  [/\b(rode |witte |gele )?ui(en)?\b|onion|sjalot|shallot/, 'ui'],
  [/zoete aardappel|sweet potato|aardappel|potato|krieltjes|pompoen|pumpkin/, 'aardappel'],
  [/paprika|bell pepper|puntpaprika/, 'paprika'],
  [/courgette|zucchini|komkommer|cucumber|augurk/, 'courgette'],
  [/spinazie|spinach|sla\b|rucola|andijvie|boerenkool|\bkale|paksoi|lettuce/, 'spinazie'],
  [/wortel|carrot/, 'wortel'],
  [/broccoli/, 'broccoli'],
  [/champignon|paddenstoel|mushroom/, 'champignons'],
  [/koriander|coriander|cilantro|peterselie|parsley|basilicum|basil|\bmunt|dille/, 'koriander'],
  [/citroen|limoen|lemon|lime/, 'citroen'],
  [/banaan|bananen|banana/, 'banaan'],
  [/tomaat|tomaten|tomato/, 'tomaat'],
  [/feta|mozzarella|geitenkaas|halloumi|paneer/, 'feta'],
  [/parmezaan|parmesan|kaas\b|cheese|cheddar|pecorino/, 'parmezaan'],
  [/havermout|\boats?\b|oatmeal|granola|muesli/, 'havermout'],
];
const pieceOf = (label: string) => MATCH.find(([re]) => re.test(label))?.[1] ?? null;

/** What kind of dish it is, read from the title and the ingredients. */
function lookOf(title: string, ings: string[]): Look {
  const has = (re: RegExp) => ings.some((i) => re.test(i));
  const is = (re: RegExp) => re.test(title);
  const rice = has(/(?<!bloemkool)\brijst(?!azijn|e|w|p)|basmati|\brice\b(?! (vinegar|flour|paper))|risotto/);
  const tomato = has(/toma+t|passata/) || is(/toma+t/);
  const coco = has(/kokos|coconut/);
  const spice = has(/kerrie|curry|kurkuma|turmeric|garam|masala|komijn|cumin/);
  const sauce = coco && spice ? '#cf9232' : tomato ? '#b23a20' : spice ? '#cf7429' : coco ? '#e6d3a6' : has(/\broom\b|kookroom|cr[eè]me|cream/) ? '#e6d2a8' : '#8a5a34';
  if (is(/pannenkoek|pancake|poffert|wafel|waffle/)) return { extra: PANCAKES, skip: ['ei', 'havermout'] };
  if (is(/omelet|frittata/)) return { extra: OMELET };
  if (is(/wrap|burrito|taco|quesadilla|fajita|enchilada|shoarma|d[uü]r[uü]m/) || has(/tortilla|\bwraps?\b/)) return { extra: WRAPS, skip: ['kip', 'paprika', 'ui', 'kipgehakt', 'gehakt'] };
  if (is(/soep|soup|ramen|pho\b|bouillon/)) return { ware: 'bowl', sauce, extra: is(/ramen|pho\b/) ? undefined : SWIRL };
  if (is(/havermout|\boats?\b|\bpap\b|porridge|granola/)) return { ware: 'bowl', sauce: '#eee3cd' };
  if (is(/kwark|yoghurt|skyr|smoothie/)) return { ware: 'bowl', sauce: '#f7f2e6' };
  if (is(/\bei|egg/) && has(/brood|bread|toast/)) return { extra: TOAST };
  if (is(/shakshuka/)) return { ware: 'pan', sauce: '#b23a20', extra: EGGS };
  if (is(/balletjes|meatball|k[oö]fte/)) return { sauce, extra: BALLS, skip: ['gehakt', 'kipgehakt'] };
  if (has(/noedel|noodle|mihoen|\bbami|\bmie\b|udon/) || is(/noedel|noodle|\bbami/)) return { ware: 'bowl', strands: ['#dba654', '#c48b3b'] };
  if (has(/spaghetti|(?<!curry|tomaten|chili)pasta\b(?!saus)|penne|macaroni|tagliatelle|fusilli|linguine|lasagne|orzo|gnocchi/) || is(/spaghetti|pasta|lasagne/))
    return { strands: ['#e8c583', '#d6ab63'], w: 4, top: tomato ? '#a5331d' : undefined };
  if (is(/traybake|ovenschotel|\boven|roerbak|stir.?fry|\bpan\b|eenpans/)) return { ware: 'pan', sauce: '#4a3526', rice };
  if (is(/salade|salad|bowl/)) return { ware: 'bowl', rice };
  if (is(/curry|stoof|stew|chili|dahl?\b|tikka|goulash|rendang|risotto/) || rice) return { ware: 'bowl', sauce, rice };
  return {};
}
/** Nothing recognised: a laid plate, not an invented dish. */
const CUTLERY = (
  <g stroke="#a99d8c" strokeLinecap="round" fill="none"><path d="M78 100V142M69 62V80Q69 92 78 92T87 80V62M78 62V92" strokeWidth="4.5" /><path d="M122 104V142" strokeWidth="4.5" /><path d="M121 62Q133 74 130 102H121Z" fill="#a99d8c" strokeWidth="3" /></g>
);

/** Shared colours, once per page: a picture in a hidden screen must not take them away from the others. */
export const DishDefs = () => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="d-table" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#5a4030" /><stop offset="1" stopColor="#2d1f17" /></linearGradient>
      <radialGradient id="d-plate" cx=".36" cy=".3" r=".8"><stop stopColor="#f6efe2" /><stop offset=".7" stopColor="#dfd4c1" /><stop offset="1" stopColor="#b9ab96" /></radialGradient>
      <radialGradient id="d-well" cx=".6" cy=".64" r=".62"><stop stopColor="#f5eee1" /><stop offset=".8" stopColor="#e6dcca" /><stop offset="1" stopColor="#c5b8a3" /></radialGradient>
      <radialGradient id="d-iron" cx=".36" cy=".3" r=".8"><stop stopColor="#54504d" /><stop offset="1" stopColor="#1f1c1b" /></radialGradient>
      <radialGradient id="d-gloss" cx=".33" cy=".27" r=".75"><stop stopColor="#fff" stopOpacity=".34" /><stop offset=".45" stopColor="#fff" stopOpacity=".04" /><stop offset="1" stopColor="#000" stopOpacity=".3" /></radialGradient>
      <radialGradient id="d-yolk" cx=".35" cy=".3" r=".8"><stop stopColor="#ffd45c" /><stop offset="1" stopColor="#e8960f" /></radialGradient>
      <radialGradient id="d-ball" cx=".35" cy=".3" r=".8"><stop stopColor="#a5633a" /><stop offset="1" stopColor="#57290f" /></radialGradient>
      <radialGradient id="d-pan" cx=".4" cy=".35" r=".75"><stop stopColor="#c07a32" /><stop offset=".8" stopColor="#cf9147" /><stop offset="1" stopColor="#e0ac62" /></radialGradient>
      <radialGradient id="d-omelet" cx=".38" cy=".32" r=".8"><stop stopColor="#fbdc79" /><stop offset=".8" stopColor="#eab543" /><stop offset="1" stopColor="#bd7d24" /></radialGradient>
      <linearGradient id="d-kip"><stop stopColor="#efcf9b" /><stop offset="1" stopColor="#cf9450" /></linearGradient>
      <linearGradient id="d-pot" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#f6d583" /><stop offset="1" stopColor="#dc9a3a" /></linearGradient>
      <linearGradient id="d-wrap" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#f7e4bd" /><stop offset="1" stopColor="#cfa467" /></linearGradient>
    </defs>
  </svg>
);

/** `now` draws at once; in a list a dish is only drawn when it comes near the screen. */
export function Dish({ r, now }: { r: Recipe; now?: boolean }) {
  const box = useRef<SVGSVGElement>(null);
  const [near, setNear] = useState(!!now || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (near || !box.current) return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: '300px' });
    io.observe(box.current);
    return () => io.disconnect();
  }, [near]);
  return (
    <svg ref={box} className="dish" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice">
      <rect x="-200" y="-200" width="600" height="600" fill="url(#d-table)" />
      {near && <Plate r={r} />}
    </svg>
  );
}

function Plate({ r }: { r: Recipe }) {
  const rnd = rng(r.id);
  const names = r.ings.map((i) => i.label.toLowerCase());
  const l = lookOf(r.t.toLowerCase(), names);
  const pan = l.ware === 'pan', bowl = l.ware === 'bowl';
  // At most six kinds, so it stays a dish. Big pieces first, small garnish on top.
  const ks = [...new Set(names.map(pieceOf))].filter((k): k is string => !!k && !l.skip?.includes(k)).slice(0, 6).sort((a, b) => Number(!!PIECE[a].flat) - Number(!!PIECE[b].flat));
  const bare = !ks.length && !l.ware && !l.strands && !l.extra;
  return (
    <>
      <g stroke="#1d130d" strokeWidth="1.3" opacity=".45" fill="none"><path d="M-200 34Q60 26 400 38M-200 98Q90 106 400 94M-200 166Q80 158 400 170" /></g>
      <ellipse cx="106" cy="111" rx="90" ry="88" fill="#000" opacity=".34" />
      {pan && <rect x="92" y="180" width="17" height="60" rx="8" fill="#2a2625" />}
      <circle cx="100" cy="100" r="88" fill={pan ? 'url(#d-iron)' : 'url(#d-plate)'} />
      <circle cx="100" cy="100" r={bowl ? 78 : pan ? 80 : 66} fill={pan ? '#191615' : 'url(#d-well)'} />
      {l.sauce && <><circle cx="100" cy="100" r={bowl ? 74 : pan ? 77 : 62} fill={l.sauce} /><circle cx="100" cy="100" r={bowl ? 74 : pan ? 77 : 62} fill="url(#d-gloss)" /></>}
      {l.strands && <Strands rnd={rnd} c={l.strands} w={l.w} />}
      {l.top && <><path d="M62 96Q64 64 98 64Q138 62 139 98Q138 136 102 137Q64 136 62 96Z" fill={l.top} /><path d="M62 96Q64 64 98 64Q138 62 139 98Q138 136 102 137Q64 136 62 96Z" fill="url(#d-gloss)" /></>}
      {l.rice && <Rice rnd={rnd} />}
      {l.extra?.(rnd)}
      {bare && CUTLERY}
      {ks.map((k) => {
        const q = PIECE[k];
        const ps = l.rice && !q.flat ? spread(rnd, Math.ceil(q.n * 0.75), 40, 118, 118) : spread(rnd, q.n, q.r ?? 48);
        return <g key={k}>{ps.map((p) => at(p, q.d(p.i), p.i, !q.flat))}</g>;
      })}
      {names.some((n) => /pindakaas|peanut butter/.test(n)) && <path d="M58 92Q74 72 84 96T112 96T142 104" stroke="#a5662b" strokeWidth="5.5" fill="none" strokeLinecap="round" />}
    </>
  );
}
