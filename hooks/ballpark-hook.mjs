// Claude Code hook: forwards the hook event JSON (stdin) to the Brewers Ballpark server.
// No dependencies, no output, always exits 0, and never outlives its 500 ms deadline.
const DEADLINE_MS = 500;
const started = Date.now();

// Hard stop: a pending stdin read or socket must not keep the process alive.
setTimeout(() => process.exit(0), DEADLINE_MS - 20);

// Without BALLPARK_URL, the port is `port` in ../ballpark.local.json (the app folder), else 4410.
let port = 4410;
if (!process.env.BALLPARK_URL) {
  try {
    const { readFileSync } = await import('node:fs');
    const p = JSON.parse(readFileSync(new URL('../ballpark.local.json', import.meta.url), 'utf8')).port;
    if (Number.isInteger(p) && p > 0 && p < 65536) port = p;
  } catch { /* no config file: default port */ }
}
// BALLPARK_URL is the server's base URL (what manager jobs get); a value already ending in /hook is used as is.
const base = (process.env.BALLPARK_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, '');
const url = /\/hook$/.test(base) ? base : base + '/hook';

async function main() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  let body = Buffer.concat(chunks);
  if (body.length === 0) return;
  // Jobs started by the manager tag every event so the server can tell them from watched sessions.
  if (process.env.BALLPARK_JOB) {
    try {
      const o = JSON.parse(body.toString('utf8'));
      if (o && typeof o === 'object') body = Buffer.from(JSON.stringify({ ...o, ballpark_job: process.env.BALLPARK_JOB }));
    } catch { /* send the original body untouched */ }
  }
  const left = Math.max(50, DEADLINE_MS - 40 - (Date.now() - started));
  await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    signal: AbortSignal.timeout(left),
  });
}

main().catch(() => {}).finally(() => process.exit(0));
