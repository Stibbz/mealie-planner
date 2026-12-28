import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Dev mirrors server/server.mjs: /mealie/* is proxied to VITE_MEALIE_URL and
// /config.json reports the public Mealie address. The default is the made-up Mealie
// of `npm run demo`, so trying something out never changes a real week plan.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const mealie = env.VITE_MEALIE_URL ?? 'http://localhost:9191';
  return {
    plugins: [react()],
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
