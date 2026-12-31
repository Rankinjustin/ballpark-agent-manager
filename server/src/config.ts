import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, win32 } from 'node:path';
import { ROSTERS, type RosterKind } from '@bb/shared';
import { DEFAULT_CONFIG, type LocalConfig } from './jobs/jobFiles';

const LIST_KEYS = ['readOnlyDirs', 'protectedDirs', 'extraDeny'] as const;
// `managerModel` did something in older versions; a file that still has it keeps working.
const KEYS: readonly string[] = [...LIST_KEYS, 'defaultCwd', 'roster', 'port', 'maxJobs', 'managerModel'];

const absolute = (p: string) => isAbsolute(p) || win32.isAbsolute(p);

/**
 * Reads the machine-local config file (`ballpark.local.json` at the repo root); every key is optional. A missing
 * file gives the defaults (no extra rules, job form starts in the home folder). Unreadable JSON, an unknown key (a
 * typo must not silently drop a protection) or a wrongly typed value throws an error that names the file. Keys
 * starting with `_` are comments.
 */
export function loadLocalConfig(file: string): LocalConfig {
  const cfg: LocalConfig = { ...DEFAULT_CONFIG, defaultCwd: homedir() };
  if (!existsSync(file)) return cfg;
  const fail = (msg: string): never => { throw new Error(`${file}: ${msg}`); };
  let v: unknown;
  try { v = JSON.parse(readFileSync(file, 'utf8')); } catch (e) {
    fail(`not valid JSON (write Windows paths with double backslashes): ${(e as Error).message}`);
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail('must hold a JSON object');
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!k.startsWith('_') && !KEYS.includes(k)) fail(`unknown key "${k}"`);
  for (const k of LIST_KEYS) {
    const x = o[k];
    if (x === undefined) continue;
    if (!Array.isArray(x) || x.some((i) => typeof i !== 'string' || i.trim() === '')) {
      fail(`"${k}" must be an array of non-empty strings`);
    }
    if (k !== 'extraDeny' && (x as string[]).some((p) => !absolute(p))) fail(`"${k}" entries must be absolute paths`);
    cfg[k] = x as string[];
  }
  if (o.defaultCwd !== undefined) {
    if (typeof o.defaultCwd !== 'string' || !absolute(o.defaultCwd)) fail('"defaultCwd" must be an absolute path');
    cfg.defaultCwd = o.defaultCwd as string;
  }
  if (o.roster !== undefined) {
    if (!ROSTERS.includes(o.roster as RosterKind)) fail(`"roster" must be "${ROSTERS.join('" or "')}"`);
    cfg.roster = o.roster as RosterKind;
  }
  if (o.port !== undefined) {
    const n = o.port as number;
    if (!Number.isInteger(n) || n < 0 || n > 65535) fail('"port" must be a whole number 0-65535');
    cfg.port = n;
  }
  if (o.maxJobs !== undefined) {
    const n = o.maxJobs as number;
    if (!Number.isInteger(n) || n < 1) fail('"maxJobs" must be a whole number of at least 1');
    cfg.maxJobs = n;
  }
  return cfg;
}

/** Holds the roster that was chosen last on the page. */
export const rosterFile = (dataDir: string) => join(dataDir, 'roster');
export function chosenRoster(dataDir: string): RosterKind | undefined {
  try { const k = readFileSync(rosterFile(dataDir), 'utf8').trim() as RosterKind; return ROSTERS.includes(k) ? k : undefined; } catch { return undefined; }
}

/** Port, roster and job limit: env `BALLPARK_PORT` / `BALLPARK_ROSTER` / `BALLPARK_MAX_JOBS` win, then the roster chosen on the page, then the file. */
export function runSettings(cfg: LocalConfig, env: NodeJS.ProcessEnv = process.env, chosen?: RosterKind):
  { port: number; roster: RosterKind; maxJobs: number } {
  const r = env.BALLPARK_ROSTER as RosterKind;
  return {
    port: env.BALLPARK_PORT ? Number(env.BALLPARK_PORT) : cfg.port ?? 4410,
    roster: ROSTERS.includes(r) ? r : chosen ?? cfg.roster ?? 'brewers2026',
    maxJobs: Number(env.BALLPARK_MAX_JOBS) || cfg.maxJobs || 6,
  };
}
