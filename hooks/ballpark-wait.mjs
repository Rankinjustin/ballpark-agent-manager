// Claude Code hook that waits for the owner's answer from the ballpark, in terminal sessions only:
// - Stop: in the background beside an idle session. A message ends it with exit code 2, which wakes the session.
// - PermissionRequest: beside the terminal's own prompt, which keeps working. Allow, Deny or picked answers go to stdout.
// With the app off, or when there is nothing to say, it exits 0 without output and the session goes on as if it weren't there.
import { request } from 'node:http';
import { randomUUID } from 'node:crypto';
import { appUrl, callHash, readEvent, stillRunning, terminalSecret } from './ballpark-lib.mjs';

const RETRY_MS = 2000;
const CONNECT_MS = 5000;
const MAX_STR = 50_000;

process.on('uncaughtException', () => process.exit(0));
const secret = terminalSecret();
if (!secret) process.exit(0);
// Claude Code doesn't end a waiting hook when its window closes.
const parent = process.ppid;
setInterval(() => { try { process.kill(parent, 0); } catch { process.exit(0); } }, RETRY_MS);
const ev = await readEvent();
if (!ev) process.exit(0);

const stop = ev.hook_event_name === 'Stop';
const { hook_event_name, session_id, cwd, prompt_id, agent_id, agent_type, tool_name, tool_input } = ev;
// The id stays the same after a reconnect, so the app doesn't take an old reply or request for a new one.
const body = JSON.stringify({ id: randomUUID(), at: Date.now(), hook_event_name, session_id, cwd, prompt_id,
  ...(stop ? { reply: ev.last_assistant_message, background: stillRunning(ev),
    helpers: (ev.background_tasks ?? []).some((t) => t.type === 'subagent' && t.status === 'running') }
    : { agent_id, agent_type, call: callHash(ev), tool_name, tool_input }) },
(_, v) => (typeof v === 'string' ? v.slice(0, MAX_STR) : v));

function finish(text) {
  if (!text) process.exit(0);
  const a = JSON.parse(text);
  if (stop) return void process.stderr.write(a.message, () => process.exit(2));
  const decision = a.answers ? { behavior: 'allow', updatedInput: { ...tool_input, answers: a.answers } }
    // Claude Code takes a yes to a plan only together with its input, as with a question.
    : a.allow === true ? { behavior: 'allow', ...(tool_name === 'ExitPlanMode' ? { updatedInput: tool_input } : {}) }
      : { behavior: 'deny', message: a.message || 'The owner said no from the ballpark.' };
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } }), () => process.exit(0));
}

/** One request stays open until the app has an answer. An app that was never there is not waited for; one that restarts is. */
let known = false;
function connect() {
  let over = false;
  const lost = () => {
    if (over) return;
    over = true;
    if (!known) process.exit(0);
    setTimeout(connect, RETRY_MS);
  };
  const req = request(appUrl() + '/hook/wait', { method: 'POST', agent: false,
    headers: { 'content-type': 'application/json', 'x-ballpark-hook-secret': secret } });
  const slow = setTimeout(() => req.destroy(new Error('no answer')), CONNECT_MS);
  req.on('error', lost);
  req.on('response', async (res) => {
    clearTimeout(slow);
    if (res.statusCode !== 200) process.exit(0);
    known = true;
    let text = '';
    res.setEncoding('utf8');
    try { for await (const c of res) text += c; } catch { return lost(); }
    finish(text);
  });
  req.end(body);
}
connect();
