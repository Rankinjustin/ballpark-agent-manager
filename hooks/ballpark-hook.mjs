// Claude Code hook: forwards a trimmed copy of the hook event JSON (stdin) to the Brewers Ballpark server.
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

// Only what the server reads is sent: no tool_response, no file contents (Write/Edit content, old/new strings), and
// long strings are cut. Keep these lists in step with HookEvent (shared/src/types.ts) and the tool_input fields that
// describeActivity, the goal bookkeeping (server/src/state.ts) and the test-command check read.
const EVENT_KEYS = ['hook_event_name', 'session_id', 'cwd', 'tool_name', 'prompt', 'message', 'notification_type',
  'agent_id', 'agent_type', 'tool_use_id', 'permission_mode'];
const INPUT_KEYS = ['file_path', 'notebook_path', 'path', 'pattern', 'query', 'url', 'command', 'description',
  'subagent_type', 'skill', 'run_in_background'];
const MAX_STR = 500;

/** The allowed keys of `o`: strings cut to MAX_STR, booleans kept, anything else dropped. */
function pick(o, keys) {
  const out = {};
  for (const k of keys) {
    const v = o[k];
    if (typeof v === 'string') out[k] = v.slice(0, MAX_STR);
    else if (typeof v === 'boolean') out[k] = v;
  }
  return out;
}

async function main() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  if (chunks.length === 0) return;
  // Unreadable input is not sent at all (the catch below exits 0).
  const o = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!o || typeof o !== 'object' || Array.isArray(o)) return;
  const ev = pick(o, EVENT_KEYS);
  if (o.tool_input && typeof o.tool_input === 'object') ev.tool_input = pick(o.tool_input, INPUT_KEYS);
  // Jobs started by the manager tag every event so the server can tell them from watched sessions.
  if (process.env.BALLPARK_JOB) ev.ballpark_job = process.env.BALLPARK_JOB;
  const body = JSON.stringify(ev);
  const left = Math.max(50, DEADLINE_MS - 40 - (Date.now() - started));
  await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    signal: AbortSignal.timeout(left),
  });
}

main().catch(() => {}).finally(() => process.exit(0));
