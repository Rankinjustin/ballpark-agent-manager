// Shared by the ballpark's hooks: where the app is, and what a terminal session needs to be answered from it. No dependencies.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The app's address: BALLPARK_URL (what jobs get), else `port` in ../ballpark.local.json (the app folder), else 4410. */
export function appUrl() {
  if (process.env.BALLPARK_URL) return process.env.BALLPARK_URL.replace(/\/+$/, '').replace(/\/hook$/, '');
  let port = 4410;
  try {
    const p = JSON.parse(readFileSync(new URL('../ballpark.local.json', import.meta.url), 'utf8')).port;
    if (Number.isInteger(p) && p > 0 && p < 65536) port = p;
  } catch { /* no config file: default port */ }
  return `http://127.0.0.1:${port}`;
}

/**
 * The secret that proves to the app that this is a hook of a terminal session; undefined anywhere else. Only a session in a
 * terminal can be answered: a headless run would hang on a hook that waits, and a job has its own way to ask.
 */
export function terminalSecret() {
  if (process.env.CLAUDE_CODE_ENTRYPOINT !== 'cli' || process.env.BALLPARK_JOB) return undefined;
  const data = process.env.BALLPARK_DATA;
  try {
    return readFileSync(data ? join(data, 'hook-secret') : new URL('../data/hook-secret', import.meta.url), 'utf8').trim() || undefined;
  } catch { return undefined; } // the app has never run
}

/** The hook event on stdin; undefined when it can't be read. */
export async function readEvent() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  try {
    const o = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return o && typeof o === 'object' && !Array.isArray(o) ? o : undefined;
  } catch { return undefined; }
}

/** What goes on in the background after a turn, by its descriptions. Helpers are left out: they have their own players. */
export function stillRunning(ev) {
  if (!Array.isArray(ev.background_tasks)) return '';
  const all = ev.background_tasks.filter((t) => t?.type !== 'subagent' && t?.status === 'running').map((t) => t.description || t.type);
  return [...new Set(all)].map((d) => {
    const n = all.filter((x) => x === d).length;
    return n > 1 ? `${d} (${n}×)` : d;
  }).join(', ').slice(0, 300);
}

/**
 * Names a tool call, the same in its permission request and when it is done (a permission request has no tool_use_id).
 * Claude Code adds the picked answers to a question's input, so a question goes by its name alone.
 */
export function callHash(ev) {
  const input = ev.tool_name === 'AskUserQuestion' ? '' : JSON.stringify(ev.tool_input ?? {});
  return createHash('sha256').update(`${ev.agent_id ?? ''}\n${ev.tool_name}\n${input}`).digest('hex').slice(0, 32);
}
