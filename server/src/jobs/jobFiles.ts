import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix, resolve, win32 } from 'node:path';
import type { Job, JobCopy, Play, RosterKind, Sport } from '@bb/shared';
import { playPrompt } from './plays';

/**
 * Machine-local settings from `ballpark.local.json` (see `server/src/config.ts`). All lists default to empty, so a
 * fresh checkout has no special rules.
 */
export interface LocalConfig {
  /** A job whose cwd is at or under one of these gets edit denies there, the readonly-guard hook and default mode. */
  readOnlyDirs: string[];
  /** Edit/Write-denied for every job. */
  protectedDirs: string[];
  /** Extra permission deny rules appended for every job, e.g. `Bash(*deploy.sh*)`. */
  extraDeny: string[];
  /** Working folder the job form starts with (default: the user's home folder). */
  defaultCwd?: string;
  /** Who plays, and with that which sport the page shows: real names or invented ones (env BALLPARK_ROSTER wins). */
  roster?: RosterKind;
  /** Server port, default 4410 (env BALLPARK_PORT wins). The hook script also reads BALLPARK_URL. */
  port?: number;
  /** Most manager jobs working at once, default 6 (env BALLPARK_MAX_JOBS wins). */
  maxJobs?: number;
}

export const DEFAULT_CONFIG: LocalConfig = { readOnlyDirs: [], protectedDirs: [], extraDeny: [] };

/**
 * Built-in blocks for every job: git commands that publish the user's checkout, change it or throw work away.
 */
export const HARD_DENY = ['push', 'stash', 'reset', 'checkout', 'switch', 'commit', 'restore', 'clean']
  .flatMap((verb) => [`Bash(git ${verb}:*)`, `PowerShell(git ${verb}:*)`]);

/** The player's own ballpark tools: without this, `default` mode asks permission to ask a question. */
const PLAYER_TOOLS = ['ask_manager', 'submit_plan', 'report_step', 'report_issue'].map((t) => `mcp__ballpark__${t}`);

/** An issue's text comes from others: GitHub's own command would act there as the owner. */
const ISSUE_DENY = ['Bash(gh:*)', 'PowerShell(gh:*)'];

/** The shell-command guard (repo `hooks/readonly-guard.mjs`): full for read-only jobs, `--git-only` for the rest. */
export const READONLY_GUARD = resolve(import.meta.dirname, '../../../hooks/readonly-guard.mjs');

/** This app's own folder (server, hooks, MCP script): no job may edit it. */
export const APP_ROOT = resolve(import.meta.dirname, '../../..');

/** A Windows drive path (`C:\x`, `c:/x`), or on Windows also the Git Bash form `/c/x`, as a drive path. */
function asDrivePath(p: string): string | undefined {
  if (/^[a-z]:([\\/]|$)/i.test(p)) return p;
  if (process.platform === 'win32' && /^\/[a-z](\/|$)/i.test(p)) return p.replace(/^\/([a-z])\/?/i, '$1:\\');
  return undefined;
}

/**
 * Comparable form of an absolute path, plus its separator. Drive paths compare case-insensitively (Windows); POSIX
 * paths compare exactly, except on macOS whose default file system ignores case.
 */
function normDir(p: string): { path: string; sep: string } {
  const w = asDrivePath(p);
  if (w !== undefined) return { path: win32.resolve(w).toLowerCase().replace(/\\+$/, ''), sep: '\\' };
  const x = posix.resolve(p).replace(/\/+$/, '');
  return { path: process.platform === 'darwin' ? x.toLowerCase() : x, sep: '/' };
}

/** True when cwd is one of `dirs` or below it. */
export function underAny(cwd: string, dirs: string[]): boolean {
  const c = normDir(cwd);
  return dirs.some((d) => {
    const n = normDir(d);
    return c.sep === n.sep && (c.path === n.path || c.path.startsWith(n.path + n.sep));
  });
}

/**
 * The absolute-path prefixes permission rules use for a folder, without a trailing slash. Windows `C:\a b\c` gives
 * `//c/a b/c` and `//C/a b/c` (Claude Code matches `C:\Users\alice` as `/c/Users/alice`; the docs don't say whether
 * the drive letter's case matters, so both are emitted). POSIX `/home/sam/x` gives `//home/sam/x`. Spaces stay as
 * they are (gitignore syntax only treats trailing spaces specially). Empty for a relative path.
 */
export function ruleRoots(p: string): string[] {
  const w = asDrivePath(p);
  if (w !== undefined) {
    const m = /^([a-z]):\\(.*?)\\*$/i.exec(win32.resolve(w));
    if (!m) return [];
    const tail = m[2] ? '/' + m[2].replace(/\\/g, '/') : '';
    return [`//${m[1]!.toLowerCase()}${tail}`, `//${m[1]!.toUpperCase()}${tail}`];
  }
  if (!posix.isAbsolute(p)) return [];
  return ['/' + posix.resolve(p).replace(/\/+$/, '')];
}

/** `Tool(<root>/<sub>)` for each tool and each rule form of `dir`. */
const pathRules = (tools: string[], dir: string, sub: string) =>
  tools.flatMap((t) => ruleRoots(dir).map((r) => `${t}(${r}/${sub})`));

/**
 * Edit deny rules for everything under each dir. Claude Code matches only `Edit(path)` rules for file changes (they
 * cover Write and NotebookEdit too) and warns about `Write(path)`/`NotebookEdit(path)` rules, so none are emitted.
 */
function dirDeny(dirs: string[]): string[] {
  return dirs.flatMap((d) => pathRules(['Edit'], d, '**'));
}

/**
 * Read and Edit denies for the ballpark data dir: it holds the page's token, the hooks' secret, every job's MCP secret and the
 * conversations of terminal sessions. A Read deny also blocks Edit and Write on the path; Edit is listed for NotebookEdit.
 */
export function dataDirDeny(dataDir: string): string[] {
  return pathRules(['Read', 'Edit'], dataDir, '**');
}

/**
 * Best-effort Bash/PowerShell denies for commands that name the server (`127.0.0.1:<port>`, `localhost:<port>`) or
 * the data dir (as written natively, with forward slashes, and in the Git Bash `/c/...` form). A command can still
 * reach either indirectly (env vars, relative paths): jobs are not sandboxed.
 */
export function shellDeny(dataDir: string | undefined, baseUrl: string | undefined): string[] {
  const words: string[] = [];
  const port = baseUrl ? /:(\d+)\/*$/.exec(baseUrl)?.[1] : undefined;
  if (port) words.push(`127.0.0.1:${port}`, `localhost:${port}`);
  const w = dataDir === undefined ? undefined : asDrivePath(dataDir);
  if (w !== undefined) {
    const abs = win32.resolve(w).replace(/\\+$/, '');
    const fwd = abs.replace(/\\/g, '/');
    words.push(abs, fwd, '/' + fwd[0]!.toLowerCase() + fwd.slice(2));
  } else if (dataDir !== undefined && posix.isAbsolute(dataDir)) {
    words.push(posix.resolve(dataDir).replace(/\/+$/, ''));
  }
  return [...new Set(words)].flatMap((x) => [`Bash(*${x}*)`, `PowerShell(*${x}*)`]);
}

/**
 * The job's settings.json: hard blocks, edit denies on this app's own folder, the config's protected dirs and extra
 * denies, the data-dir and server-URL denies, and a PreToolUse shell guard. A job inside a read-only dir also gets
 * edit denies there and the full guard (file-changing commands); a research or review job gets no edit tools and the
 * full guard, because it may share a folder with an editing job; every other job gets the guard in `--git-only` mode,
 * which catches the hard-blocked git verbs in forms the prefix rules miss (`git -C . push`, `git -c k=v commit`).
 */
export function jobSettings(cwd: string, dataDir?: string, config: LocalConfig = DEFAULT_CONFIG,
  baseUrl?: string, play?: Play): { permissions: { allow: string[]; deny: string[] }; hooks: object } {
  const deny = [...HARD_DENY, ...config.extraDeny, ...dirDeny([APP_ROOT]),
    ...dirDeny(config.protectedDirs), ...(dataDir ? dataDirDeny(dataDir) : []), ...shellDeny(dataDir, baseUrl)];
  const readOnly = underAny(cwd, config.readOnlyDirs);
  if (readOnly) deny.push(...dirDeny(config.readOnlyDirs));
  const looksOnly = play === 'research' || play === 'review';
  if (looksOnly) deny.push('Edit', 'Write', 'NotebookEdit');
  const command = `node "${READONLY_GUARD.replace(/\\/g, '/')}"${readOnly || looksOnly ? '' : ' --git-only'}`;
  return { permissions: { allow: PLAYER_TOOLS, deny },
    hooks: { PreToolUse: [{ matcher: 'Bash|PowerShell|Monitor', hooks: [{ type: 'command', command }] }] } };
}

/** The job record kept on disk so a job can be resumed after a server restart. */
export interface JobRecord { id: string; playerId: string; play: Play; task: string; cwd: string; sessionId?: string;
  /** A Free task that may change files without showing its plan first. */
  noPlan?: boolean;
  /** Has the rules of a read-only job until the owner approves his plan. */
  locked?: boolean;
  projectId?: string; copy?: JobCopy;
  /** The GitHub issue it is for, and the first message with its text. That text must not get into the system prompt. */
  issue?: Job['issue']; first?: string;
  /** Command that has to run in the copy before the job starts, and whether the copy is ready. */
  setup?: string; ready?: boolean;
  /** The job's own MCP secret (env BALLPARK_JOB_SECRET); kept on disk so a resume reuses it. Never in state. */
  secret?: string;
  /** Pid of the job's claude process while it runs unsettled; used to clean up orphans after a restart. */
  pid?: number;
  /** That process's start time (`ProcInfo.startTime`), saved right after spawn; required before an orphan kill. */
  startTime?: string }

export interface JobPaths { dir: string; mcp: string; settings: string; play: string; record: string }

export function jobPaths(dataDir: string, id: string): JobPaths {
  const dir = join(dataDir, 'jobs', id);
  return { dir, mcp: join(dir, 'mcp.json'), settings: join(dir, 'settings.json'), play: join(dir, 'play.md'),
    record: join(dir, 'job.json') };
}

/** The ballpark MCP server built by the `mcp` workspace (Task 4). */
export const DEFAULT_MCP_SCRIPT = resolve(import.meta.dirname, '../../../mcp/dist/index.js');

/** Writes mcp.json, settings.json, play.md and job.json for a job; returns their paths. */
export function writeJobFiles(dataDir: string, rec: JobRecord, mcpScript = DEFAULT_MCP_SCRIPT,
  config: LocalConfig = DEFAULT_CONFIG, baseUrl?: string, sport?: Sport): JobPaths {
  const p = jobPaths(dataDir, rec.id);
  mkdirSync(p.dir, { recursive: true });
  writeFileSync(p.mcp, JSON.stringify({ mcpServers: { ballpark: { command: 'node', args: [mcpScript],
    ...(rec.issue ? { env: { BALLPARK_ISSUE: '1' } } : {}) } } }, null, 2));
  writeFileSync(p.settings, JSON.stringify(jobSettings(rec.cwd, dataDir,
    rec.issue ? { ...config, extraDeny: [...config.extraDeny, ...ISSUE_DENY] } : config, baseUrl, rec.locked ? 'research' : rec.play), null, 2));
  writeFileSync(p.play, playPrompt(rec.play, rec.issue ? `issue #${rec.issue.number} of ${rec.issue.repo}` : rec.task, rec.noPlan, rec.locked, !!rec.issue, sport));
  saveJobRecord(dataDir, rec);
  return p;
}

export function saveJobRecord(dataDir: string, rec: JobRecord): void {
  writeFileSync(jobPaths(dataDir, rec.id).record, JSON.stringify(rec, null, 2));
}

export function loadJobRecord(dataDir: string, id: string): JobRecord | undefined {
  if (!/^[\w-]+$/.test(id)) return undefined;
  const f = jobPaths(dataDir, id).record;
  if (!existsSync(f)) return undefined;
  try { return JSON.parse(readFileSync(f, 'utf8')) as JobRecord; } catch { return undefined; }
}

/** Every job record on disk. */
export function listJobRecords(dataDir: string): JobRecord[] {
  const dir = join(dataDir, 'jobs');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((id) => loadJobRecord(dataDir, id) ?? []);
}
