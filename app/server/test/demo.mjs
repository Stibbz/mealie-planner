// `npm run demo`: the app's server with a made-up Mealie and a few products, for development.
// Its data is thrown away when it stops. Run `npm run dev` beside it.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildFoods } from './fixture.mjs';
import { fakeMealie } from './fake-mealie.mjs';

const dir = mkdtempSync(join(tmpdir(), 'foodplanner-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
buildFoods(join(dir, 'foods.db'));
fakeMealie().server.listen(9191, '127.0.0.1', () => console.log('fake Mealie on http://localhost:9191 (any username and password)'));
Object.assign(process.env, { MEALIE_URL: 'http://127.0.0.1:9191', MEALIE_PUBLIC_URL: 'http://localhost:9191', DATA_DIR: dir, NUTRITION_DB: join(dir, 'foods.db') });
await import('../server.mjs');
