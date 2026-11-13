import { readFileSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import type { ServerResponse } from 'node:http';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.map': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * The file under `clientDir` a URL path names, or `bad` (400) / `undefined` (404). Refuses anything that could
 * leave the folder or reach hidden files: undecodable `%`, NUL, backslashes, `.`/`..` and dot-file segments, and
 * any result outside `clientDir` or inside `dataDir` (which holds the token and job secrets).
 */
export function staticPath(clientDir: string, dataDir: string, urlPath: string): string | 'bad' | undefined {
  let p: string;
  try { p = decodeURIComponent(urlPath); } catch { return 'bad'; }
  if (!p.startsWith('/') || p.includes('\0') || p.includes('\\')) return 'bad';
  const segs = p.slice(1).split('/');
  if (segs.some((s) => s.startsWith('.'))) return 'bad';
  const root = resolve(clientDir);
  const file = resolve(root, p === '/' ? 'index.html' : p.slice(1));
  const data = resolve(dataDir);
  if (!file.startsWith(root + sep) || file === data || file.startsWith(data + sep)) return 'bad';
  try { return statSync(file).isFile() ? file : undefined; } catch { return undefined; }
}

/**
 * Sends a built client file. index.html gets the per-start token as `window.__BALLPARK_TOKEN__` (what the Vite
 * plugin does in dev) and is never cached, since the token changes on every server start. With `token` undefined
 * (not a browser page load) the page is sent without any token.
 */
export function sendStatic(res: ServerResponse, file: string, token: string | undefined, head: boolean): void {
  const ext = extname(file).toLowerCase();
  let body = readFileSync(file);
  res.setHeader('x-content-type-options', 'nosniff');
  if (ext === '.html') {
    const tag = token === undefined ? '' : `<script>window.__BALLPARK_TOKEN__=${JSON.stringify(token)}</script>`;
    // Drop a token baked in by an old build, so only the live one is on the page.
    const html = body.toString('utf8').replace(/<script>window\.__BALLPARK_TOKEN__=[^<]*<\/script>/g, '');
    const at = /<head[^>]*>/i.exec(html);
    body = Buffer.from(at ? html.slice(0, at.index + at[0].length) + tag + html.slice(at.index + at[0].length)
      : tag + html);
    res.setHeader('cache-control', 'no-store');
  }
  res.statusCode = 200;
  res.setHeader('content-type', TYPES[ext] ?? 'application/octet-stream');
  res.setHeader('content-length', body.length);
  res.end(head ? undefined : body);
}
