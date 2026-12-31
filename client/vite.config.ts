import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Injects the server's per-start token (data/token) and the sport into index.html; re-read on every dev page request. */
function ballparkToken(): Plugin {
  return {
    name: 'ballpark-token',
    // Dev server only: a built page must never carry a token; `npm start` injects the live one server-side.
    apply: 'serve',
    async transformIndexHtml() {
      let token = '';
      try { token = readFileSync(resolve(__dirname, '../data/token'), 'utf8').trim(); } catch { /* server not started */ }
      let sport = 'baseball';
      try {
        sport = ((await (await fetch(api + '/state', { headers: { 'x-ballpark-token': token } })).json()) as { sport?: string }).sport ?? sport;
      } catch { /* server not started: the page loads again when it hears the sport */ }
      const children = `window.__BALLPARK_TOKEN__=${JSON.stringify(token)};window.__BALLPARK_SPORT__=${JSON.stringify(sport)}`;
      return [{ tag: 'script', children, injectTo: 'head-prepend' }];
    },
  };
}

/** The API server's port: env BALLPARK_PORT, else `port` in ballpark.local.json, else 4410 (same as the server). */
function apiPort(): number {
  if (process.env.BALLPARK_PORT) return Number(process.env.BALLPARK_PORT);
  try {
    const p = JSON.parse(readFileSync(resolve(__dirname, '../ballpark.local.json'), 'utf8')).port;
    if (Number.isInteger(p) && p > 0) return p;
  } catch { /* no config file */ }
  return 4410;
}
const api = `http://127.0.0.1:${apiPort()}`;

export default defineConfig({
  plugins: [react(), ballparkToken()],
  server: {
    port: 5173,
    strictPort: true,
    // Only the app's own origins may read the page (it carries the token).
    cors: { origin: ['http://localhost:5173', 'http://127.0.0.1:5173'] },
    // fs.deny replaces Vite's default list, so the defaults are repeated; data/ holds the token.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/**'] },
    proxy: {
      '/ws': { target: api, ws: true },
      '/state': { target: api },
      '/api': { target: api },
    },
  },
  test: { environment: 'node', include: ['test/**/*.test.{ts,tsx}'] },
});
