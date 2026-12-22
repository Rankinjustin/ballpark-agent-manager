import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, win32 } from 'node:path';
import { DEFAULT_CONFIG, type LocalConfig } from './jobs/jobFiles';

const LIST_KEYS = ['readOnlyDirs', 'protectedDirs', 'extraDeny'] as const;
const KEYS: readonly string[] = [...LIST_KEYS, 'defaultCwd', 'roster', 'port', 'maxJobs', 'managerModel'];
const ROSTERS = ['brewers2026', 'fictional'] as const;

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
    if (!ROSTERS.includes(o.roster as never)) fail(`"roster" must be "${ROSTERS.join('" or "')}"`);
    cfg.roster = o.roster as LocalConfig['roster'];
  }
  if (o.port !== undefined) {
    const n = o.port as number;
    if (!Number.isInteger(n) || n < 0 || n > 65535) fail('"port" must be a whole number 0-65535');
    cfg.port = n;
  }
  if (o.managerModel !== undefined) {
    // No spaces or leading dash: it becomes a command-line argument.
    if (typeof o.managerModel !== 'string' || !/^\w[\w.[\]-]*$/.test(o.managerModel)) fail('"managerModel" must be a model name');
    cfg.managerModel = o.managerModel as string;
  }
  if (o.maxJobs !== undefined) {
    const n = o.maxJobs as number;
    if (!Number.isInteger(n) || n < 1) fail('"maxJobs" must be a whole number of at least 1');
    cfg.maxJobs = n;
  }
  return cfg;
}

/** Port, roster and job limit: env `BALLPARK_PORT` / `BALLPARK_ROSTER` / `BALLPARK_MAX_JOBS` win over the file. */
export function runSettings(cfg: LocalConfig, env: NodeJS.ProcessEnv = process.env):
  { port: number; roster: 'brewers2026' | 'fictional'; maxJobs: number } {
  const r = env.BALLPARK_ROSTER;
  return {
    port: env.BALLPARK_PORT ? Number(env.BALLPARK_PORT) : cfg.port ?? 4410,
    roster: r === 'fictional' || r === 'brewers2026' ? r : cfg.roster ?? 'brewers2026',
    maxJobs: Number(env.BALLPARK_MAX_JOBS) || cfg.maxJobs || 6,
  };
}
