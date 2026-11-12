import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'Stop', 'SessionEnd',
  'SubagentStart', 'SubagentStop', 'PostToolUseFailure'] as const;

const MATCHER_EVENTS: ReadonlySet<string> = new Set(['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'SubagentStart', 'SubagentStop']);
const HOOK_TIMEOUT_SECONDS = 5;

type Json = Record<string, unknown>;
type Entry = { matcher?: string; hooks?: Array<{ type?: string; command?: string; timeout?: number; async?: boolean }> };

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
const isOurCommand = (c: unknown): boolean => {
  if (typeof c !== 'string') return false;
  const n = c.toLowerCase().split(String.fromCharCode(92)).join("/");
  return n.endsWith('/hooks/ballpark-hook.mjs"') || n.includes('/brewersballpark/hooks/ballpark-hook.mjs');
};

const hasOurs = (entry: Entry) =>
  Array.isArray(entry?.hooks) && entry.hooks.some((h) => isOurCommand(h?.command));

export function installHook(settingsFile: string, command: string): { changed: boolean; backup?: string } {
  const { settings, existed } = load(settingsFile);
  if (settings.hooks !== undefined
    && (settings.hooks === null || typeof settings.hooks !== 'object' || Array.isArray(settings.hooks))) {
    throw new Error(`"hooks" in ${settingsFile} is not an object; fix it by hand, nothing was changed`);
  }
  const hooks = (settings.hooks ?? {}) as Record<string, Entry[]>;
  for (const event of HOOK_EVENTS) {
    if (hooks[event] !== undefined && !Array.isArray(hooks[event])) {
      throw new Error(`"hooks.${event}" in ${settingsFile} is not an array; fix it by hand, nothing was changed`);
    }
  }
  let changed = false;
  for (const event of HOOK_EVENTS) {
    const list = hooks[event] ?? [];
    if (list.some((e) => hasOurs(e))) {
      // Keep the entry where it is; refresh the command if it differs (e.g. other path casing).
      hooks[event] = list.map((e) => {
        const upToDate = (h: NonNullable<Entry['hooks']>[number]) =>
          !isOurCommand(h?.command) || (h.command === command && h.async === true);
        if (!hasOurs(e) || e.hooks!.every(upToDate)) return e;
        changed = true;
        return { ...e, hooks: e.hooks!.map((h) => (isOurCommand(h?.command) ? { ...h, command, async: true } : h)) };
      });
      continue;
    }
    const entry: Entry = MATCHER_EVENTS.has(event) ? { matcher: '*', hooks: [] } : { hooks: [] };
    entry.hooks!.push({ type: 'command', command, timeout: HOOK_TIMEOUT_SECONDS, async: true });
    hooks[event] = [...list, entry];
    changed = true;
  }
  if (!changed) return { changed: false };
  settings.hooks = hooks;
  const bak = existed ? backup(settingsFile) : undefined;
  save(settingsFile, settings);
  return bak ? { changed: true, backup: bak } : { changed: true };
}

export function uninstallHook(settingsFile: string, _command?: string): { changed: boolean; backup?: string } {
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
      const rest = e.hooks!.filter((h) => !isOurCommand(h?.command));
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
