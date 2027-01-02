import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNutrition, NutritionError, openNutrition } from './nutrition.mjs';
import { AhError, ahServing, searchAh } from './ah.mjs';
import { lookupBarcode } from './barcode.mjs';
import { cleanEan } from './off.mjs';
import { CounterError, createCounter } from './counter.mjs';
import { migrate } from './migrations.mjs';
import { backup } from './backup.mjs';
import { createNotify, createWatch } from './notify.mjs';
import { DatabaseSync } from 'node:sqlite';

const required = (name) => {
  const v = process.env[name];
  if (!v) {
    console.error(`${name} is required`);
    process.exit(1);
  }
  return v.replace(/\/+$/, '');
};

const MEALIE = new URL(required('MEALIE_URL'));
const MEALIE_PUBLIC_URL = required('MEALIE_PUBLIC_URL');
const PORT = Number(process.env.PORT ?? 8080);
const DATA_DIR = resolve(process.env.DATA_DIR ?? '/data');
const STATIC_DIR = resolve(process.env.STATIC_DIR ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'dist'));

const BACKUP_DIR = resolve(process.env.BACKUP_DIR ?? join(DATA_DIR, 'backups'));
const notify = createNotify(process.env.NOTIFY_URL);

const PROXY_LIMIT = 2 * 1024 * 1024;
const STATE_LIMIT = 256 * 1024;
const SELF_TTL = 60_000;

const upstream = MEALIE.protocol === 'https:' ? https : http;
const basePath = MEALIE.pathname.replace(/\/+$/, '');

mkdirSync(DATA_DIR, { recursive: true });

const NUTRITION_DB = resolve(process.env.NUTRITION_DB ?? join(DATA_DIR, 'foods.db'));
let nutrition = null;
let appDb = null;
try {
  const db = openNutrition(NUTRITION_DB);
  if (db) {
    // App migrations first: they add columns that the nutrition queries read.
    const applied = migrate(db);
    if (applied.length) console.log(`migrations applied: ${applied.join(', ')}`);
    nutrition = createNutrition(db);
    appDb = db;
    console.log(`nutrition database: ${NUTRITION_DB}`);
  } else {
    console.log(`no nutrition database at ${NUTRITION_DB}; the macro screen stays hidden`);
  }
} catch (e) {
  console.error(`nutrition database at ${NUTRITION_DB} could not be opened:`, e.message);
  void notify('De voedingsdatabase kan niet worden geopend.');
}

// The Caloriënteller keeps its data in the same database. Without the nutrition
// data the file is still created for it, and products are simply unavailable.
let counter = null;
try {
  appDb ??= new DatabaseSync(NUTRITION_DB);
  appDb.exec('PRAGMA foreign_keys = ON');
  const applied = migrate(appDb);
  if (applied.length) console.log(`migrations applied: ${applied.join(', ')}`);
  counter = createCounter(appDb, nutrition);
} catch (e) {
  console.error('caloriënteller storage unavailable:', e.message);
  void notify('De Caloriënteller kan niets opslaan.');
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

// ---------- who is asking ----------

const selves = new Map();

async function whoAmI(authorization) {
  if (!authorization?.startsWith('Bearer ')) throw new HttpError(401, 'missing token');
  const key = createHash('sha256').update(authorization).digest('hex');
  const hit = selves.get(key);
  if (hit && hit.until > Date.now()) return hit.self;

  let res;
  try {
    res = await fetch(`${MEALIE.origin}${basePath}/api/users/self`, {
      headers: { Authorization: authorization, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new HttpError(502, 'mealie unreachable');
  }
  if (res.status === 401 || res.status === 403) throw new HttpError(401, 'invalid token');
  if (!res.ok) throw new HttpError(502, `mealie answered ${res.status}`);
  const user = await res.json();
  // These become file names.
  const safe = (v) => typeof v === 'string' && /^[0-9a-f-]{8,64}$/i.test(v);
  if (!safe(user.id) || !safe(user.householdId)) throw new HttpError(502, 'unexpected user response');

  const self = { userId: user.id, householdId: user.householdId };
  for (const [k, v] of selves) if (v.until <= Date.now()) selves.delete(k);
  selves.set(key, { self, until: Date.now() + SELF_TTL });
  return self;
}

// ---------- state ----------

const isFlag = (v) => v === true;
const isNumber = (v) => Number.isFinite(v);

const HOUSEHOLD = {
  staples: { map: isFlag },
  have: { map: isNumber },
  out: { map: isFlag },
  usage: { map: isNumber },
  life: { map: isNumber },
  extra: { map: isNumber },
  gone: { map: isNumber },
  bought: { map: isFlag },
  dismissed: { map: isFlag },
  added: { map: isNumber },
  picked: { value: (v) => v === null || typeof v === 'string' },
  onboarded: { value: (v) => typeof v === 'boolean' },
};
const USER = {
  shownF: { value: (v) => v === null || (Array.isArray(v) && v.every((x) => typeof x === 'string')) },
};

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function read(file) {
  try {
    return JSON.parse(readFileSync(join(DATA_DIR, file), 'utf8'));
  } catch (e) {
    // A damaged file must fail loudly rather than be overwritten with an empty one.
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

function write(file, data) {
  const target = join(DATA_DIR, file);
  writeFileSync(target + '.tmp', JSON.stringify(data), { flush: true });
  renameSync(target + '.tmp', target);
}

// Map fields merge per key (null removes), so two people changing different
// items never overwrite each other.
function merge(file, schema, patch) {
  const fields = Object.keys(schema).filter((f) => Object.hasOwn(patch, f));
  if (!fields.length) return;
  const data = read(file) ?? {};
  for (const f of fields) {
    const rule = schema[f];
    const v = patch[f];
    if (rule.value) {
      if (!rule.value(v)) throw new HttpError(400, `bad value for ${f}`);
      data[f] = v;
      continue;
    }
    if (!isObject(v)) throw new HttpError(400, `bad value for ${f}`);
    const map = { ...data[f] };
    for (const [k, x] of Object.entries(v)) {
      if (k === '__proto__') continue;
      if (x === null) delete map[k];
      else if (rule.map(x)) map[k] = x;
      else throw new HttpError(400, `bad value in ${f}`);
    }
    data[f] = map;
  }
  write(file, data);
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'body too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function state(req, res) {
  if (req.method !== 'GET' && req.method !== 'PATCH') throw new HttpError(405, 'method not allowed');
  const { userId, householdId } = await whoAmI(req.headers.authorization);
  const householdFile = `household-${householdId}.json`;
  const userFile = `user-${userId}.json`;
  if (req.method === 'PATCH') {
    let patch;
    try {
      patch = JSON.parse(await readBody(req, STATE_LIMIT));
    } catch (e) {
      throw e instanceof HttpError ? e : new HttpError(400, 'invalid json');
    }
    if (!isObject(patch)) throw new HttpError(400, 'invalid patch');
    merge(householdFile, HOUSEHOLD, patch);
    merge(userFile, USER, patch);
  }
  sendJson(res, 200, { userId, householdId, household: read(householdFile), user: read(userFile) });
}

// ---------- nutrition ----------

async function nutritionRoute(req, res, pathname, search) {
  if (!nutrition) throw new HttpError(503, 'no nutrition database');
  await whoAmI(req.headers.authorization);
  const rest = pathname.slice('/api/nutrition'.length);

  if (rest === '/summary') {
    if (req.method !== 'GET') throw new HttpError(405, 'method not allowed');
    return sendJson(res, 200, nutrition.summary());
  }

  if (rest === '/merges') {
    if (req.method !== 'GET') throw new HttpError(405, 'method not allowed');
    return sendJson(res, 200, nutrition.suggestions());
  }

  // Live AH lookup for a hand-made entry: the server asks, so the browser needs no AH token.
  if (rest === '/ah') {
    if (req.method !== 'GET') throw new HttpError(405, 'method not allowed');
    try {
      const r = await searchAh(new URLSearchParams(search).get('q'));
      return sendJson(res, 200, { ...r, items: counter ? counter.markOwn(r.items) : r.items });
    } catch (e) {
      if (e instanceof AhError) throw new HttpError(e.status, e.message);
      throw new HttpError(502, 'ah lookup failed');
    }
  }

  if (rest === '/queue') {
    if (req.method !== 'GET') throw new HttpError(405, 'method not allowed');
    const p = new URLSearchParams(search);
    return sendJson(res, 200, nutrition.queue({
      state: p.get('state') ?? 'pending',
      limit: p.get('limit'),
      offset: p.get('offset'),
    }));
  }

  const m = /^\/food\/(\d+)$/.exec(rest);
  if (m) {
    if (req.method === 'GET') return sendJson(res, 200, nutrition.detail(m[1]));
    if (req.method === 'POST') {
      let body;
      try {
        body = JSON.parse(await readBody(req, STATE_LIMIT));
      } catch (e) {
        throw e instanceof HttpError ? e : new HttpError(400, 'invalid json');
      }
      if (!isObject(body)) throw new HttpError(400, 'invalid body');
      return sendJson(res, 200, nutrition.act(m[1], body));
    }
    throw new HttpError(405, 'method not allowed');
  }

  throw new HttpError(404, 'not found');
}

// ---------- caloriënteller ----------

async function jsonBody(req) {
  let body;
  try {
    body = JSON.parse(await readBody(req, STATE_LIMIT));
  } catch (e) {
    throw e instanceof HttpError ? e : new HttpError(400, 'invalid json');
  }
  if (!isObject(body)) throw new HttpError(400, 'invalid body');
  return body;
}

async function counterRoute(req, res, pathname, search) {
  if (!counter) throw new HttpError(503, 'no counter storage');
  const { userId } = await whoAmI(req.headers.authorization);
  const rest = pathname.slice('/api/counter'.length);
  const p = new URLSearchParams(search);
  const only = (m) => {
    if (req.method !== m) throw new HttpError(405, 'method not allowed');
  };

  if (rest === '' || rest === '/') {
    only('GET');
    return sendJson(res, 200, counter.load(userId, p.get('from') ?? '', p.get('to') ?? ''));
  }
  if (rest === '/targets') {
    only('PUT');
    counter.putTargets(userId, await jsonBody(req));
    return sendJson(res, 200, { ok: true });
  }
  if (rest === '/entry') {
    only('PUT');
    counter.putEntry(userId, await jsonBody(req));
    return sendJson(res, 200, { ok: true });
  }
  const m = /^\/entry\/([\w-]{1,64})$/.exec(rest);
  if (m) {
    only('DELETE');
    counter.dropEntry(userId, m[1]);
    return sendJson(res, 200, { ok: true });
  }
  if (rest === '/recipe') {
    only('PUT');
    return sendJson(res, 200, counter.putRecipe(userId, await jsonBody(req)));
  }
  const own = /^\/recipe\/(own-[\w-]{1,60})$/.exec(rest);
  if (own) {
    only('DELETE');
    counter.dropRecipe(userId, own[1]);
    return sendJson(res, 200, { ok: true });
  }
  if (rest === '/day') {
    only('PUT');
    counter.putDay(userId, await jsonBody(req));
    return sendJson(res, 200, { ok: true });
  }
  if (rest === '/variants') {
    only('POST');
    const b = await jsonBody(req);
    return sendJson(res, 200, counter.variants(userId, b.items));
  }
  if (rest === '/search') {
    only('GET');
    return sendJson(res, 200, counter.search(p.get('q')));
  }
  if (rest === '/serving') {
    only('GET');
    return sendJson(res, 200, await counter.serving(p.get('key'), (id) => ahServing(id).catch(() => {
      throw new HttpError(502, 'ah lookup failed');
    })));
  }
  // A scanned or typed barcode: ah.nl first, other sources only when AH doesn't have it.
  if (rest === '/barcode') {
    only('GET');
    const ean = cleanEan(p.get('ean'));
    if (!ean) throw new HttpError(400, 'bad barcode');
    const r = await lookupBarcode(ean, counter.byBarcode(ean), (q) => counter.search(q).items);
    return sendJson(res, 200, { ...r, ah: counter.markOwn(r.ah), ahLike: counter.markOwn(r.ahLike) });
  }
  if (rest === '/product/move' && req.method === 'POST') return sendJson(res, 200, counter.moveProduct(await jsonBody(req)));
  if (rest === '/product') {
    if (req.method === 'PATCH') return sendJson(res, 200, counter.editProduct(await jsonBody(req)));
    only('POST');
    return sendJson(res, 200, counter.addProduct(userId, await jsonBody(req)));
  }
  throw new HttpError(404, 'not found');
}

// ---------- Mealie passthrough ----------

// The browser supplies its own Bearer token; this server holds no credentials. Mealie's login cookie is
// kept out both ways: it would still be a login after logging out here, and one any site could use.
// What Mealie serves (also files people uploaded there) comes from the app's own address, where the
// token is kept, so nothing in it may run: `sandbox`.
function proxy(req, res) {
  if (Number(req.headers['content-length'] ?? 0) > PROXY_LIMIT) throw new HttpError(413, 'body too large');
  const headers = { ...req.headers, host: MEALIE.host, 'x-real-ip': req.socket.remoteAddress ?? '' };
  delete headers.connection;
  delete headers.cookie;
  const out = upstream.request(
    {
      protocol: MEALIE.protocol,
      hostname: MEALIE.hostname,
      port: MEALIE.port,
      method: req.method,
      path: basePath + req.url.slice('/mealie'.length),
      headers,
      timeout: 60_000,
    },
    (from) => {
      // A token was withdrawn: whoever used it has to be looked up again at once.
      if (req.method === 'DELETE' && req.url.startsWith('/mealie/api/users/api-tokens/')) selves.clear();
      const { 'set-cookie': _, ...back } = from.headers;
      res.writeHead(from.statusCode ?? 502, { ...back, 'content-security-policy': "sandbox; default-src 'none'", 'x-content-type-options': 'nosniff' });
      from.pipe(res);
      from.on('error', () => res.destroy());
    },
  );
  out.on('timeout', () => out.destroy(new Error('timeout')));
  out.on('error', () => {
    if (res.headersSent) res.destroy();
    else if (size > PROXY_LIMIT) sendJson(res, 413, { error: 'body too large' });
    else sendJson(res, 502, { error: 'mealie unreachable' });
  });
  let size = 0;
  req.on('data', (c) => {
    size += c.length;
    if (size > PROXY_LIMIT) out.destroy(new Error('body too large'));
  });
  res.on('close', () => {
    if (!res.writableFinished) out.destroy();
  });
  req.pipe(out);
}

// ---------- static app ----------

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method not allowed');
  // An address with broken signs in it is no file; the app then opens on its first page.
  let file = STATIC_DIR;
  try {
    file = resolve(STATIC_DIR, '.' + decodeURIComponent(pathname));
  } catch {
    /* stays the folder, which is no file */
  }
  const asset = pathname.startsWith('/assets/');
  if (!file.startsWith(STATIC_DIR + sep) || !isFile(file)) {
    if (asset) throw new HttpError(404, 'not found');
    file = join(STATIC_DIR, 'index.html');
  }
  res.writeHead(200, {
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Content-Length': statSync(file).size,
    'Cache-Control': asset ? 'public, max-age=31536000, immutable' : 'no-store, no-cache, must-revalidate',
  });
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

// ---------- server ----------

/** Scripts only from the app itself. Pictures and connections are wider: the app may use another Mealie server. */
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; "
    + "img-src 'self' https: http: data: blob:; media-src 'self' blob:; connect-src 'self' https: http:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

const server = http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
  try {
    const pathname = (req.url ?? '/').split('?')[0];
    if (pathname.startsWith('/mealie/')) proxy(req, res);
    else if (pathname === '/api/state') await state(req, res);
    else if (pathname.startsWith('/api/nutrition')) {
      await nutritionRoute(req, res, pathname, (req.url ?? '').split('?')[1] ?? '');
    }
    else if (pathname.startsWith('/api/counter')) {
      await counterRoute(req, res, pathname, (req.url ?? '').split('?')[1] ?? '');
    }
    else if (pathname === '/config.json') sendJson(res, 200, { mealieUrl: MEALIE_PUBLIC_URL, counter: !!counter, nutrition: !!nutrition });
    else serveStatic(req, res, pathname);
  } catch (e) {
    const known = e instanceof HttpError || e instanceof NutritionError || e instanceof CounterError;
    const status = known ? e.status : 500;
    if (status === 500) {
      console.error(e);
      void notify(`Fout in Foodplanner bij ${req.method} ${(req.url ?? '').split('?')[0].split('/').slice(0, 4).join('/')}.`);
    }
    if (res.headersSent) res.destroy();
    else sendJson(res, status, {
      error: known ? e.message : 'internal error',
    });
  }
});

server.listen(PORT, () => console.log(`mealie-planner listening on :${PORT}`));

// ---------- looking after itself ----------

function daily() {
  try {
    const made = backup(appDb, DATA_DIR, BACKUP_DIR);
    if (made) console.log(`backup: ${made}`);
  } catch (e) {
    console.error('backup failed:', e.message);
    void notify('De dagelijkse back-up van Foodplanner is mislukt.');
  }
}
daily();
setInterval(daily, 3600_000).unref();

if (process.env.NOTIFY_URL) {
  const watch = createWatch(async () => {
    const r = await fetch(`${MEALIE.origin}${basePath}/api/app/about`, { signal: AbortSignal.timeout(10_000) });
    return r.status < 500;
  }, notify);
  void watch();
  setInterval(watch, 5 * 60_000).unref();
}

for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0));
