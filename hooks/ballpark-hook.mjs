// Claude Code hook: forwards a trimmed copy of the hook event JSON (stdin) to the Brewers Ballpark server.
// No dependencies, no output, always exits 0, and never outlives its 500 ms deadline.
import { appUrl, callHash, readEvent, stillRunning, terminalSecret } from './ballpark-lib.mjs';

const DEADLINE_MS = 500;
const started = Date.now();

// Hard stop: a pending stdin read or socket must not keep the process alive.
setTimeout(() => process.exit(0), DEADLINE_MS - 20);

// Only what the server reads is sent: no tool_response, no file contents (Write/Edit content, old/new strings), and
// long strings are cut. Keep these lists in step with HookEvent (shared/src/types.ts) and the tool_input fields that
// describeActivity, the goal bookkeeping (server/src/state.ts) and the test-command check read.
const EVENT_KEYS = ['hook_event_name', 'session_id', 'cwd', 'tool_name', 'prompt', 'message', 'notification_type',
  'agent_id', 'agent_type', 'tool_use_id', 'permission_mode', 'prompt_id'];
const INPUT_KEYS = ['file_path', 'notebook_path', 'path', 'pattern', 'query', 'url', 'command', 'description',
  'subagent_type', 'skill', 'run_in_background'];
const MAX_STR = 500;
const MAX_PROMPT = 50_000;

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
  const o = await readEvent();
  if (!o) return;
  const ev = pick(o, EVENT_KEYS);
  if (o.hook_event_name === 'Stop') ev.background = stillRunning(o);
  const secret = terminalSecret();
  if (secret) {
    // The page shows this session's conversation, and clears a permission card when its tool is done.
    if (typeof o.prompt === 'string') ev.prompt = o.prompt.slice(0, MAX_PROMPT);
    // A message from the ballpark comes back as a notification: its id proves that it arrived.
    const wake = /^\s*<task-notification>[^]*?\((?:ballpark|stadium) message ([0-9a-f]{8})\)/.exec(o.prompt ?? '')?.[1];
    if (wake) ev.wake = wake;
    if (/^PostToolUse/.test(o.hook_event_name)) ev.call = callHash(o);
  }
  if (o.tool_input && typeof o.tool_input === 'object') ev.tool_input = pick(o.tool_input, INPUT_KEYS);
  // Jobs started by the manager tag every event so the server can tell them from watched sessions.
  if (process.env.BALLPARK_JOB) ev.ballpark_job = process.env.BALLPARK_JOB;
  const body = JSON.stringify(ev);
  const left = Math.max(50, DEADLINE_MS - 40 - (Date.now() - started));
  await fetch(appUrl() + '/hook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(secret ? { 'x-ballpark-hook-secret': secret } : {}) },
    body,
    signal: AbortSignal.timeout(left),
  });
}

main().catch(() => {}).finally(() => process.exit(0));
