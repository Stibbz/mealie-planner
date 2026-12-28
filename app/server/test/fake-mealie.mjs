// A small stand-in for Mealie, to develop and test without touching a real one: any username and
// password work and every token is its own account. It forgets everything when it stops.
import http from 'node:http';

const RECIPES = [
  ['Kipcurry met spinazie', 'Kipfilet,Spinazie,Kokosmelk,Currypoeder,Basmatirijst,Ui', 'Diner'],
  ['Spaghetti bolognese', 'Spaghetti,Rundergehakt,Tomatenblokjes,Ui,Wortel', 'Diner'],
  ['Shakshuka met feta', 'Eieren,Tomaten,Paprika,Ui,Feta', 'Lunch,Vegetarisch'],
  ['Havermout met banaan', 'Havermout,Melk,Banaan,Pindakaas', 'Ontbijt,Vegetarisch'],
  ['Tomatensoep', 'Tomaat,Ui,Groentebouillon,Basilicum', 'Lunch,Vegetarisch'],
  ['Linzen dahl', 'Rode linzen,Kokosmelk,Kerriepoeder,Ui,Rijst', 'Diner,Vegetarisch'],
  ['Boterham met ei', 'Volkoren brood,Ei,Bieslook', 'Lunch'],
];
const slug = (t) => t.toLowerCase().replace(/\W+/g, '-');
const named = (n) => ({ id: slug(n), name: n, slug: slug(n) });
const recipes = RECIPES.map(([name, ings, tags], i) => ({
  id: `${String(i + 1).padStart(8, '0')}-0000-0000-0000-000000000000`, slug: slug(name), name, image: null, dateUpdated: '2026-12-01T00:00:00',
  totalTime: '30 minuten', recipeServings: 2, tags: tags.split(',').map(named),
  recipeIngredient: ings.split(',').map((n) => ({ quantity: 200, unit: { id: 'g', name: 'gram', abbreviation: 'g', useAbbreviation: true }, food: named(n), note: '' })),
  recipeInstructions: [{ title: '', text: 'Snijd alles.' }, { title: '', text: 'Bak het 10 minuten.' }],
}));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const idOf = (s) => Buffer.from(s).toString('hex').padStart(12, '0').slice(-12);

export function fakeMealie() {
  const revoked = new Set();
  const tokens = []; // { id, name, token, user }
  const plans = {};
  let next = 1;
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const url = req.url.split('?')[0];
    const json = (body, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (url === '/api/app/about') return json({ version: 'fake' });
    if (url === '/api/auth/token') return json({ access_token: `session-${new URLSearchParams(raw).get('username')}` });
    const token = (req.headers.authorization ?? '').replace('Bearer ', '');
    if (!token || revoked.has(token)) return json({ detail: 'Unauthorized' }, 401);
    const user = tokens.find((t) => t.token === token)?.user ?? token.replace('session-', '');
    if (url === '/api/users/self') {
      return json({ id: `aaaaaaaa-0000-0000-0000-${idOf(user)}`, householdId: `cccccccc-0000-0000-0000-${idOf(user)}`, groupSlug: 'home', username: user, fullName: user,
        tokens: tokens.filter((t) => t.user === user).map(({ id, name }) => ({ id, name })) });
    }
    if (url === '/api/users/api-tokens' && req.method === 'POST') {
      const { name } = JSON.parse(raw);
      const t = { id: next++, name, user, token: `${b64({ alg: 'HS256' })}.${b64({ long_token: true, name, n: next })}.x` };
      tokens.push(t);
      return json({ id: t.id, name, token: t.token }, 201);
    }
    const del = /^\/api\/users\/api-tokens\/(\d+)$/.exec(url);
    if (del && req.method === 'DELETE') {
      const i = tokens.findIndex((t) => t.id === Number(del[1]) && t.user === user);
      if (i < 0) return json({}, 404);
      revoked.add(tokens.splice(i, 1)[0].token);
      return json({ tokenDelete: 'ok' });
    }
    if (url === '/api/users/self/ratings') return json({ ratings: [] });
    if (url === '/api/recipes') return json({ items: recipes.map(({ recipeIngredient: _, recipeInstructions: __, ...r }) => r) });
    if (url.startsWith('/api/recipes/')) {
      const r = recipes.find((x) => x.slug === url.split('/')[3]);
      return r ? json(r) : json({}, 404);
    }
    const mine = (plans[user] ??= []);
    if (url === '/api/households/mealplans') {
      if (req.method !== 'POST') return json({ items: mine });
      const e = { id: next++, ...JSON.parse(raw) };
      mine.push(e);
      return json(e, 201);
    }
    if (url.startsWith('/api/households/mealplans/')) {
      plans[user] = mine.filter((e) => e.id !== Number(url.split('/').pop()));
      return json({});
    }
    return json({ items: [] });
  });
  return { server, tokens, revoked, plans };
}
