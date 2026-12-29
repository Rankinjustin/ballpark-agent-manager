import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'Stop', 'SessionEnd',
  'SubagentStart', 'SubagentStop', 'PostToolUseFailure'] as const;

const MATCHER_EVENTS: ReadonlySet<string> = new Set(['PermissionRequest', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'SubagentStart', 'SubagentStop']);
type Json = Record<string, unknown>;
type Hook = { type?: string; command?: string; args?: string[]; timeout?: number; async?: boolean; asyncRewake?: boolean };
type Entry = { matcher?: string; hooks?: Hook[] };

const WATCH = 'ballpark-hook.mjs';
const WAIT = 'ballpark-wait.mjs';
const DAY_SECONDS = 24 * 60 * 60;

/** Every entry the ballpark adds. The waiting hook runs without a shell, so Claude Code is its parent and can end it. */
function entries(dir: string): { event: string; script: string; hook: Hook }[] {
  const wait: Hook = { type: 'command', command: 'node', args: [`${dir}/${WAIT}`], timeout: DAY_SECONDS };
  return [...HOOK_EVENTS.map((event) => ({ event, script: WATCH,
    hook: { type: 'command', command: `node "${dir}/${WATCH}"`, timeout: 5, async: true } })),
  { event: 'Stop', script: WAIT, hook: { ...wait, asyncRewake: true } }, { event: 'PermissionRequest', script: WAIT, hook: wait }];
}

function load(file: string): { settings: Json; existed: boolean } {
  if (!existsSync(file)) return { settings: {}, existed: false };
  const text = readFileSync(file, 'utf8');
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch (e) {
    throw new Error(`Invalid JSON in ${file}: ${(e as Error).message}`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Settings file ${file} is not a JSON object`);
  }
  return { settings: parsed as Json, existed: true };
}

function backup(file: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let path = `${file}.ballpark-bak-${stamp}`;
  for (let i = 1; existsSync(path); i++) path = `${file}.ballpark-bak-${stamp}-${i}`;
  copyFileSync(file, path);
  return path;
}

function save(file: string, settings: Json): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.ballpark-tmp-${process.pid}`;
  try {
    writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n');
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** Ownership is path-casing and slash-style insensitive. */
const isOurs = (h: Hook | undefined, scripts = [WATCH, WAIT]): boolean =>
  [h?.command, ...(Array.isArray(h?.args) ? h.args : [])].some((c) => {
    if (typeof c !== 'string') return false;
    const n = c.toLowerCase().split(String.fromCharCode(92)).join('/');
    return scripts.some((s) => n.endsWith(`/hooks/${s}`) || n.endsWith(`/hooks/${s}"`) || n.includes(`/brewersballpark/hooks/${s}`));
  });

const hasOurs = (entry: Entry, scripts?: string[]) => Array.isArray(entry?.hooks) && entry.hooks.some((h) => isOurs(h, scripts));

/** Adds the ballpark's hooks; `hooksDir` is this app's hooks folder, with forward slashes. */
export function installHook(settingsFile: string, hooksDir: string): { changed: boolean; backup?: string } {
  const { settings, existed } = load(settingsFile);
  if (settings.hooks !== undefined
    && (settings.hooks === null || typeof settings.hooks !== 'object' || Array.isArray(settings.hooks))) {
    throw new Error(`"hooks" in ${settingsFile} is not an object; fix it by hand, nothing was changed`);
  }
  const hooks = (settings.hooks ?? {}) as Record<string, Entry[]>;
  const ours = entries(hooksDir);
  for (const { event } of ours) {
    if (hooks[event] !== undefined && !Array.isArray(hooks[event])) {
      throw new Error(`"hooks.${event}" in ${settingsFile} is not an array; fix it by hand, nothing was changed`);
    }
  }
  let changed = false;
  for (const { event, script, hook } of ours) {
    const list = hooks[event] ?? [];
    if (list.some((e) => hasOurs(e, [script]))) {
      // Keep the entry where it is; refresh the hook if it differs (e.g. other path casing).
      const upToDate = (h: Hook) => Object.entries(hook).every(([k, v]) => JSON.stringify(h[k as keyof Hook]) === JSON.stringify(v));
      hooks[event] = list.map((e) => {
        if (!hasOurs(e, [script]) || e.hooks!.every((h) => !isOurs(h, [script]) || upToDate(h))) return e;
        changed = true;
        return { ...e, hooks: e.hooks!.map((h) => (isOurs(h, [script]) ? { ...h, ...hook } : h)) };
      });
      continue;
    }
    hooks[event] = [...list, { ...(MATCHER_EVENTS.has(event) ? { matcher: '*' } : {}), hooks: [hook] }];
    changed = true;
  }
  if (!changed) return { changed: false };
  settings.hooks = hooks;
  const bak = existed ? backup(settingsFile) : undefined;
  save(settingsFile, settings);
  return bak ? { changed: true, backup: bak } : { changed: true };
}

export function uninstallHook(settingsFile: string): { changed: boolean; backup?: string } {
  const { settings, existed } = load(settingsFile);
  const hooks = settings.hooks as Record<string, Entry[]> | undefined;
  if (!existed || !hooks || typeof hooks !== 'object') return { changed: false };
  let changed = false;
  for (const event of Object.keys(hooks)) {
    const list = hooks[event];
    if (!Array.isArray(list) || !list.some((e) => hasOurs(e))) continue;
    changed = true;
    const kept: Entry[] = [];
    for (const e of list) {
      if (!hasOurs(e)) { kept.push(e); continue; }
      const rest = e.hooks!.filter((h) => !isOurs(h));
      if (rest.length > 0) kept.push({ ...e, hooks: rest });
    }
    if (kept.length > 0) hooks[event] = kept; else delete hooks[event];
  }
  if (!changed) return { changed: false };
  if (Object.keys(hooks).length === 0) delete settings.hooks;
  const bak = backup(settingsFile);
  save(settingsFile, settings);
  return { changed: true, backup: bak };
}
