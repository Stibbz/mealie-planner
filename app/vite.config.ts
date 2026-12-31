import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** Writes `sw.js` (src/sw.js) with the files of this build in it; any change to them is a new version. */
const serviceWorker = (): Plugin => ({
  name: 'service-worker',
  apply: 'build',
  enforce: 'post',
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      const files = Object.keys(bundle).filter((f) => f.startsWith('assets/')).sort();
      const src = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8');
      const html = bundle['index.html'];
      const version = createHash('sha256').update(src).update(files.join()).update(html?.type === 'asset' ? String(html.source) : '').digest('hex').slice(0, 12);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src.replace('__FILES__', JSON.stringify(files.map((f) => `/${f}`))).replace('__VERSION__', version) });
    },
  },
});

// Dev mirrors server/server.mjs: /mealie/* is proxied to VITE_MEALIE_URL and
// /config.json reports the public Mealie address. The default is the made-up Mealie
// of `npm run demo`, so trying something out never changes a real week plan.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const mealie = env.VITE_MEALIE_URL ?? 'http://localhost:9191';
  return {
    plugins: [react(), serviceWorker()],
    // Older iPhones too; Vite's own default starts at Safari 16.4.
    build: { target: ['es2020', 'safari14'] },
    server: {
      proxy: {
        '/config.json': {
          target: 'http://localhost',
          bypass: (_req, res) => {
            if (!res) return;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ mealieUrl: env.VITE_MEALIE_PUBLIC_URL ?? mealie }));
            return false;
          },
        },
        // `npm run demo` or `npm run server`: the app's own server.
        '/api': { target: 'http://localhost:8080' },
        '/mealie': {
          target: mealie,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/mealie/, ''),
        },
      },
    },
  };
});
