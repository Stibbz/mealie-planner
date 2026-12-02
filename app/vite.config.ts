import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Dev mirrors server/server.mjs: /mealie/* is proxied to VITE_MEALIE_URL and
// /config.json reports the public Mealie address.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const mealie = env.VITE_MEALIE_URL ?? 'http://localhost:9091';
  return {
    plugins: [react()],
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
        // `npm run server` provides the household state during development.
        '/api/state': { target: 'http://localhost:8080' },
        '/mealie': {
          target: mealie,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/mealie/, ''),
        },
      },
    },
  };
});
