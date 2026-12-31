import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, win32 } from 'node:path';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import readline from 'node:readline';
import { redact, WORDS } from '@bb/shared';
import type { Job, JobCopy, JobEvent, Play, Sport } from '@bb/shared';
import { parseStreamLine, feedLine } from './streamParse';
import { runCheck } from './check';
import { copyConfig, makeCopy } from './copies';
import { DEFAULT_CONFIG, jobPaths, listJobRecords, loadJobRecord, saveJobRecord, underAny, writeJobFiles,
  type JobRecord, type LocalConfig } from './jobFiles';

export { parseStreamLine } from './streamParse';
export { playPrompt } from './plays';
export { jobSettings } from './jobFiles';

export const DEFAULT_CLAUDE_BIN = process.env.BALLPARK_CLAUDE || 'claude';
export const DEFAULT_MAX_JOBS = Number(process.env.BALLPARK_MAX_JOBS) || 6;

/**
 * The global API token is deliberately not an option: it never reaches a job. Each job gets its own secret
 * (`JobRecord.secret`, env `BALLPARK_JOB_SECRET`) that only opens its own `/api/mcp/<id>/*` routes.
 */
export interface JobManagerOpts { dataDir: string; claudeBin: string; maxJobs: number;
  baseUrl: string; emit: (ev: JobEvent) => void;
  /** Defaults to env BALLPARK_PERMISSION_MODE, else `auto`. */
  permissionMode?: string;
  /** Whose words the messages use, default baseball. */
  sport?: Sport;
  /** Path of the ballpark MCP server script written into mcp.json. */
  mcpScript?: string;
  /** Machine-local safety rules (`ballpark.local.json`); defaults to none. */
  config?: LocalConfig;
  /** Watchdog period for the process liveness check (ms). */
  livenessMs?: number;
  /** How long a result waits for the turn that follows the last helper (tests), default 5 s. */
  heldMs?: number;
  /** Process lookup for the startup orphan check (tests); defaults to `readProcInfo`. */
  procInfo?: (pid: number) => ProcInfo | undefined }

export class LimitError extends Error {
  constructor(max: number, sport: Sport = 'baseball') { super(`${WORDS[sport].full}: ${max} players working`); this.name = 'LimitError'; }
}

const STDERR_KEEP = 2000;
/** How long an ended process may take to be gone. */
const EXIT_WAIT_MS = 10_000;

const newSecret = () => randomBytes(32).toString('hex');

/**
 * Splits `claudeBin` into program + args without a shell. Double quotes group words; unquoted, the longest run
 * of words that names an existing path is kept whole, so `node C:\a b\fake.mjs` works.
 */
export function splitCommand(cmd: string): string[] {
  if (cmd.includes('"')) {
    return [...cmd.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]!);
  }
  const words = cmd.trim().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length;) {
    let j = words.length;
    while (j > i + 1 && !existsSync(words.slice(i, j).join(' '))) j--;
    out.push(words.slice(i, j).join(' '));
    i = j;
  }
  return out;
}

const NOT_FOUND_HINT = 'set BALLPARK_CLAUDE to the full path of claude.exe, or to "node <path to cli.js>"';

/**
 * Windows only: turns a command into something `spawn` can run without a shell. A bare name is looked up on PATH
 * (PATHEXT order; never the job's cwd, which Windows would otherwise search first). Node can't spawn a `.cmd`/`.bat`
 * npm shim without a shell, so a shim becomes `node <its script>`: the package's
 * `node_modules/@anthropic-ai/claude-code/cli.js` next to the shim, else the `%dp0%` target named in the shim.
 * Throws with a hint about BALLPARK_CLAUDE when the command can't be found or the shim can't be read.
 */
export function resolveWindowsCommand(cmd: string, env: NodeJS.ProcessEnv = process.env): string[] {
  const exts = (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase());
  const withExts = (p: string) => (exts.includes(extname(p).toLowerCase()) ? [p] : exts.map((e) => p + e));
  const named = /[\\/]/.test(cmd);
  const dirs = named ? [''] : (env.PATH ?? env.Path ?? '').split(';').filter((d) => d && win32.isAbsolute(d));
  const file = dirs.flatMap((d) => withExts(d ? win32.join(d, cmd) : cmd)).find((f) => {
    try { return statSync(f).isFile(); } catch { return false; }
  });
  if (!file) throw new Error(`could not find "${cmd}" on PATH; ${NOT_FOUND_HINT}`);
  // Absolute, so spawn (which resolves a relative path against the job's cwd) runs the file found here.
  const found = win32.resolve(file);
  if (!/\.(cmd|bat)$/i.test(found)) return [found];
  const dir = win32.dirname(found);
  const cli = win32.join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');
  if (existsSync(cli)) return [process.execPath, cli];
  let target: string | undefined;
  try {
    const m = /"%~?dp0%?\\?([^"%]+\.(?:c?js|mjs|exe))"/i.exec(readFileSync(found, 'utf8'));
    if (m) target = win32.join(dir, m[1]!);
  } catch { /* reported below */ }
  if (!target || !existsSync(target)) throw new Error(`can't run the npm shim ${found} directly; ${NOT_FOUND_HINT}`);
  return /\.exe$/i.test(target) ? [target] : [process.execPath, target];
}

const hardKill = (pid: number) => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } };

/** Jobs start in their own process group on macOS/Linux (`detached`), so the whole tree can be killed at once. */
const OWN_GROUP = process.platform !== 'win32';

/**
 * Kills a process tree by pid. Windows: `taskkill /T /F`, then a direct kill of the root in case taskkill failed
 * (seen under heavy load); `sync` waits for it (exit handlers, startup cleanup). macOS/Linux: SIGKILL to the job's
 * process group (`-pid`), then to the pid itself in case it is not a group leader.
 */
export function killPid(pid: number, sync: boolean, child?: ChildProcess): void {
  if (process.platform !== 'win32') {
    try { process.kill(-pid, 'SIGKILL'); } catch { /* no such group */ }
    hardKill(pid);
    return;
  }
  const args = ['/PID', String(pid), '/T', '/F'];
  const opts = { windowsHide: true, stdio: 'ignore' as const };
  if (sync) { spawnSync('taskkill', args, opts); hardKill(pid); return; }
  // By the time taskkill is done the child may have exited and its pid been reused: only kill a child still running.
  const fallback = () => { if (!child || (child.exitCode === null && child.signalCode === null)) hardKill(pid); };
  spawn('taskkill', args, opts).on('error', fallback).on('exit', fallback);
}

/** Kills a child process and its children. */
function killTree(p: ChildProcess, sync = false): void {
  if (p.pid === undefined || p.exitCode !== null || p.signalCode !== null) return;
  killPid(p.pid, sync, p);
}

function pidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

function alive(p: ChildProcess): boolean {
  return p.pid !== undefined && p.exitCode === null && p.signalCode === null && pidAlive(p.pid);
}

/** What identifies a running process beyond its (reusable) pid. */
export interface ProcInfo { startTime: string; commandLine: string }

/** Start time (Windows FILETIME UTC; `ps lstart` elsewhere) and command line of a pid, as `[cmd, args]`. */
function procInfoCommand(pid: number): [string, string[]] {
  if (process.platform === 'win32') {
    const ps = `$p = Get-Process -Id ${pid} -ErrorAction Stop; `
      + `$c = (Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" -ErrorAction Stop).CommandLine; `
      + 'Write-Output $p.StartTime.ToFileTimeUtc(); Write-Output $c';
    return ['powershell', ['-NoProfile', '-NonInteractive', '-Command', ps]];
  }
  return ['ps', ['-o', 'lstart=,command=', '-p', String(pid)]];
}

function parseProcInfo(out: string | undefined): ProcInfo | undefined {
  const text = (out ?? '').trim();
  if (process.platform === 'win32') {
    const [start, ...rest] = text.split(/\r?\n/);
    const commandLine = rest.join(' ').trim();
    return start && /^\d+$/.test(start.trim()) && commandLine ? { startTime: start.trim(), commandLine } : undefined;
  }
  const m = /^(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)\s+(.+)$/.exec(text);
  return m ? { startTime: m[1]!, commandLine: m[2]! } : undefined;
}

/** `ps` prints `lstart` in the C locale only when told to; the saved and re-read start times must match. */
const PS_ENV = { ...process.env, LC_ALL: 'C', LANG: 'C' };

/** Synchronous lookup (startup orphan check). Undefined on any failure. */
export function readProcInfo(pid: number): ProcInfo | undefined {
  const [cmd, args] = procInfoCommand(pid);
  const r = spawnSync(cmd, args, { windowsHide: true, encoding: 'utf8', timeout: 15_000, env: PS_ENV });
  return r.status === 0 ? parseProcInfo(r.stdout) : undefined;
}

/** Async lookup (right after spawn, so a job start never blocks the server). */
function readProcInfoAsync(pid: number): Promise<ProcInfo | undefined> {
  const [cmd, args] = procInfoCommand(pid);
  return new Promise((done) => {
    execFile(cmd, args, { windowsHide: true, encoding: 'utf8', timeout: 15_000, env: PS_ENV },
      (err, stdout) => done(err ? undefined : parseProcInfo(stdout)));
  });
}

const DROP_ENV = new Set(['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT',
  'BALLPARK_TOKEN', 'BALLPARK_JOB_SECRET']);

/**
 * The server's env minus Claude Code session variables (so a job never thinks it is nested in another session) and
 * any ballpark credentials the server itself was started with.
 */
export function childEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) {
    const K = k.toUpperCase();
    const drop = DROP_ENV.has(K) || K.startsWith('CLAUDE_AGENT_SDK_') || (K.startsWith('CLAUDE_') && K.includes('SESSION'));
    if (!drop) env[k] = v;
  }
  return env;
}

const userMessage = (text: string) =>
  JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n';

/** One spawned `claude` process for a job. `settled` = its end is already reported. */
interface Run { proc: ChildProcess; settled: boolean; stderr: string;
  /** Helpers running in the background. */
  background: number;
  /** A result that came while helpers still worked; reported when they are done, unless a new turn replaces it. */
  held?: string; heldTimer?: NodeJS.Timeout;
  /** Agent call -> agent id, and tool call -> id of the helper that made it. */
  agents: Map<string, string>; callers: Map<string, string> }

interface Entry { rec: JobRecord; run?: Run; turnDone: boolean;
  /** His copy is being made; `kill` ends a setup command that runs. */
  prep?: { stopped: boolean; kill?: (sync?: boolean) => void } }

/** Runs each job as a headless `claude -p` stream-json session and turns its output into JobEvents. */
export class JobManager {
  private jobs = new Map<string, Entry>();
  private watchdog: NodeJS.Timeout;
  private readonly mode: string;

  constructor(private o: JobManagerOpts) {
    this.mode = o.permissionMode ?? (process.env.BALLPARK_PERMISSION_MODE || 'auto');
    this.reapOrphans();
    this.watchdog = setInterval(() => this.checkLiveness(), o.livenessMs ?? 5000);
    this.watchdog.unref();
  }

  /** `sessionId`: a Claude session that goes on as this job. `copy` is made first, then `setup` runs in it. `first`: his first message, instead of the task. */
  start(req: { playerId: string; play: Play; task: string; cwd: string; noPlan?: boolean; locked?: boolean; sessionId?: string;
    projectId?: string; copy?: JobCopy; setup?: string; issue?: Job['issue']; first?: string }): Job {
    this.checkLimit();
    const id = randomBytes(6).toString('hex');
    const base = { id, playerId: req.playerId, play: req.play, task: req.task, cwd: req.cwd,
      ...(req.sessionId ? { sessionId: req.sessionId } : {}), ...(req.projectId ? { projectId: req.projectId } : {}),
      ...(req.copy ? { copy: req.copy } : {}), ...(req.issue ? { issue: req.issue } : {}) };
    const rec: JobRecord = { ...base, secret: newSecret(), ...(req.noPlan ? { noPlan: true } : {}), ...(req.locked ? { locked: true } : {}),
      ...(req.setup ? { setup: req.setup } : {}), ...(req.first ? { first: req.first } : {}) };
    const now = Date.now();
    const job: Job = { ...base, phase: 'working', dugout: [], feed: [], startedAt: now, updatedAt: now };
    this.writeFiles(rec);
    const entry: Entry = { rec, turnDone: false };
    this.jobs.set(id, entry);
    this.o.emit({ type: 'created', job });
    this.begin(entry, req.first ?? req.task);
    return job;
  }

  private config(rec: JobRecord): LocalConfig { return copyConfig(this.o.config ?? DEFAULT_CONFIG, rec.copy); }

  private writeFiles(rec: JobRecord): void {
    writeJobFiles(this.o.dataDir, rec, this.o.mcpScript, this.config(rec), this.o.baseUrl, this.o.sport);
  }

  /** Starts the session, after `first`, or after making the job's copy if it has none yet. */
  private begin(e: Entry, message: string, first?: Promise<unknown>): void {
    if (!first && (!e.rec.copy || e.rec.ready)) { this.spawnRun(e, message, e.rec.sessionId); return; }
    const prep: NonNullable<Entry['prep']> = { stopped: false };
    e.prep = prep;
    const over = () => { if (e.prep === prep) e.prep = undefined; return !prep.stopped; };
    (first ?? this.prepare(e.rec, prep)).then(() => {
      if (!over()) return;
      e.rec.ready = true;
      this.spawnRun(e, message, e.rec.sessionId);
    }).catch((err: Error) => { if (over()) this.o.emit({ type: 'died', id: e.rec.id, error: redact(err.message) }); });
  }

  private async prepare({ id, copy, cwd, setup }: JobRecord, prep: NonNullable<Entry['prep']>): Promise<void> {
    this.o.emit({ type: 'step', id, step: 'Making his own copy' });
    await makeCopy(copy!);
    if (!setup || prep.stopped) return;
    this.o.emit({ type: 'step', id, step: 'Setting up his copy' });
    const run = runCheck(setup, cwd);
    prep.kill = run.kill;
    const { passed, output } = await run.done;
    if (!passed) throw new Error(`the setup command failed:\n${output}`);
  }

  private stopPrep(e: Entry, sync = false): void {
    if (!e.prep) return;
    e.prep.stopped = true;
    e.prep.kill?.(sync);
    e.prep = undefined;
  }

  /** True while the job's process can take a message. */
  isLive(id: string): boolean {
    try { this.live(id); return true; } catch { return false; }
  }

  talk(id: string, text: string): void {
    const e = this.live(id);
    if (e.turnDone) this.checkLimit();
    this.turnStarted(e);
    e.run!.proc.stdin!.write(userMessage(text));
  }

  private turnStarted(e: Entry): void {
    if (!e.turnDone) return;
    e.turnDone = false;
    this.o.emit({ type: 'working', id: e.rec.id });
  }

  /** Ends the job's process, also in the middle of a turn. The session stays and can be resumed. */
  dismiss(id: string): void {
    const e = this.entry(id);
    this.stopPrep(e);
    if (e.run) this.settle(e, e.run, true);
    this.o.emit({ type: 'dismissed', id });
  }

  isLocked(id: string): boolean { return !!this.entry(id).rec.locked; }

  private free(rec: JobRecord): void {
    delete rec.locked;
    rec.noPlan = true;
  }

  /**
   * The owner approved the plan of a locked job at work. The rules are fixed while a process runs, so it ends, and the same session
   * goes on in a new one.
   */
  unlock(id: string, message: string): void {
    const e = this.live(id);
    const { proc } = e.run!;
    const ended = once(proc, 'exit', { signal: AbortSignal.timeout(EXIT_WAIT_MS) });
    this.settle(e, e.run!, true);
    this.free(e.rec);
    this.writeFiles(e.rec);
    this.o.emit({ type: 'resumed', id });
    this.begin(e, message, ended.catch(() => { throw new Error('he could not be started again after the approval'); }));
  }

  /**
   * `playerId`: who takes a job that had no player any more. A job that never got to its session starts with its task. `approved`: the
   * owner just approved his plan.
   */
  resume(id: string, message?: string, playerId?: string, approved = false): void {
    const e = this.entry(id);
    if (e.prep) throw new Error('his copy is still being made');
    if (e.run && !e.run.settled && alive(e.run.proc)) throw new Error('job is still running');
    this.checkLimit();
    if (e.run) this.settle(e, e.run, true);
    e.rec.secret ??= newSecret();
    if (approved) this.free(e.rec);
    this.writeFiles(e.rec);
    this.o.emit({ type: 'resumed', id, ...(playerId ? { playerId } : {}) });
    this.begin(e, e.rec.sessionId ? message ?? 'You were restarted. Continue the job where you left off.'
      : [e.rec.first ?? e.rec.task, message].filter(Boolean).join('\n\n'));
  }

  /** The job's MCP secret (in memory, else from job.json); undefined for an unknown job. */
  secretOf(id: string): string | undefined {
    try { return this.entry(id).rec.secret; } catch { return undefined; }
  }

  /** Session key of the helper that made a tool call; undefined when the job's own agent did. */
  helperOf(id: string, toolUseId: string): string | undefined {
    const e = this.jobs.get(id);
    const agent = e?.run?.callers.get(toolUseId);
    return agent && `${e!.rec.sessionId}#${agent}`;
  }

  /** The current process of a job (tests and diagnostics). */
  procOf(id: string): ChildProcess | undefined { return this.jobs.get(id)?.run?.proc; }

  /** Watchdog: reports a job whose process vanished. */
  checkLiveness(): void {
    for (const e of this.jobs.values()) {
      if (e.run && !e.run.settled && !alive(e.run.proc)) this.die(e, e.run, 'claude process is gone');
    }
  }

  /**
   * Synchronously kills every live child (for a process `exit` handler). The pids are cleared, so the next server start
   * doesn't look for them.
   */
  killAllSync(): void {
    for (const e of this.jobs.values()) {
      this.stopPrep(e, true);
      if (!e.run || e.run.settled) continue;
      e.run.settled = true;
      killTree(e.run.proc, true);
      delete e.rec.pid;
      delete e.rec.startTime;
      try { saveJobRecord(this.o.dataDir, e.rec); } catch { /* next start still sees the pid */ }
    }
  }

  /** Stops the watchdog and kills every running job (server shutdown). */
  dispose(): void {
    clearInterval(this.watchdog);
    for (const e of this.jobs.values()) {
      this.stopPrep(e, true);
      if (e.run && !e.run.settled) this.settle(e, e.run, true);
    }
  }

  /**
   * Cleans up after a server that was killed (`loadState` decides what became of its jobs). A leftover process is killed only
   * when it is provably that job's child: same start time as saved after spawn AND a command line naming the job's
   * mcp.json. Any lookup failure or mismatch leaves the process alone (the pid may now be someone else's).
   */
  private reapOrphans(): void {
    const lookup = this.o.procInfo ?? readProcInfo;
    for (const rec of listJobRecords(this.o.dataDir)) {
      if (rec.pid === undefined) continue;
      if (rec.startTime && pidAlive(rec.pid)) {
        const info = lookup(rec.pid);
        const norm = (s: string) => s.toLowerCase().replace(/\//g, '\\');
        const mcp = norm(jobPaths(this.o.dataDir, rec.id).mcp);
        if (info && info.startTime === rec.startTime && norm(info.commandLine).includes(mcp)) {
          killPid(rec.pid, true);
        }
      }
      delete rec.pid;
      delete rec.startTime;
      try { saveJobRecord(this.o.dataDir, rec); } catch { /* looked up again next start */ }
    }
  }

  private entry(id: string): Entry {
    let e = this.jobs.get(id);
    if (!e) {
      const rec = loadJobRecord(this.o.dataDir, id);
      if (!rec) throw new Error('unknown job ' + id);
      e = { rec, turnDone: true };
      this.jobs.set(id, e);
    }
    return e;
  }

  private live(id: string): Entry {
    const e = this.entry(id);
    if (!e.run || e.run.settled || !e.run.proc.stdin?.writable) throw new Error('job is not running');
    return e;
  }

  /** Counts jobs with a process mid-turn (working or waiting for the owner). */
  private checkLimit(): void {
    let n = 0;
    for (const e of this.jobs.values()) if (e.prep || (e.run && !e.run.settled && !e.turnDone)) n++;
    if (n >= this.o.maxJobs) throw new LimitError(this.o.maxJobs, this.o.sport);
  }

  /** Marks a run finished, forgets its pid on disk and optionally kills it. */
  private settle(e: Entry, run: Run, kill: boolean): void {
    run.settled = true;
    if (kill) killTree(run.proc);
    clearTimeout(run.heldTimer);
    if (e.run === run && e.rec.pid !== undefined) {
      delete e.rec.pid;
      delete e.rec.startTime;
      try { saveJobRecord(this.o.dataDir, e.rec); } catch { /* orphan check never kills without a start time */ }
    }
  }

  private die(e: Entry, run: Run, error: string): void {
    if (run.settled) return;
    this.settle(e, run, true);
    this.o.emit({ type: 'died', id: e.rec.id, error: redact(error) });
  }

  private finish(e: Entry, run: Run, result: string | undefined): void {
    if (run.settled || result === undefined) return;
    run.held = undefined;
    e.turnDone = true;
    this.o.emit({ type: 'finished', id: e.rec.id, result: redact(result) });
  }

  private spawnRun(e: Entry, firstMessage: string, resumeId?: string): void {
    const id = e.rec.id;
    const p = jobPaths(this.o.dataDir, id);
    const [bin, ...pre] = splitCommand(this.o.claudeBin);
    // Jobs in a read-only dir always run in default mode so edits and unknown commands reach the permission tool.
    const mode = underAny(e.rec.cwd, this.config(e.rec).readOnlyDirs) ? 'default' : this.mode;
    const args = [...pre, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--permission-mode', mode, '--permission-prompt-tool', 'mcp__ballpark__permission',
      '--mcp-config', p.mcp,
      // An issue is written by others: that job gets the app's own tools, not the owner's mail, chat or GitHub connectors.
      ...(e.rec.issue ? ['--strict-mcp-config'] : []), '--settings', p.settings, '--append-system-prompt-file', p.play,
      ...(resumeId ? ['--resume', resumeId] : [])];
    const env = { ...childEnv(process.env), BALLPARK_JOB: id, BALLPARK_JOB_SECRET: e.rec.secret ?? '',
      BALLPARK_URL: this.o.baseUrl, MCP_TOOL_TIMEOUT: '86400000' };
    let proc: ChildProcess;
    try {
      const [cmd, ...shim] = process.platform === 'win32' && bin ? resolveWindowsCommand(bin) : [bin!];
      proc = spawn(cmd!, [...shim, ...args], { cwd: e.rec.cwd, env, shell: false, windowsHide: true,
        detached: OWN_GROUP, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
      e.run = undefined;
      this.o.emit({ type: 'died', id, error: redact('could not run claude: ' + (err as Error).message) });
      return;
    }
    const run: Run = { proc, settled: false, stderr: '', background: 0, agents: new Map(), callers: new Map() };
    e.run = run;
    e.turnDone = false;
    if (proc.pid !== undefined) {
      const pid = proc.pid;
      e.rec.pid = pid;
      delete e.rec.startTime;
      try { saveJobRecord(this.o.dataDir, e.rec); } catch { /* orphan cleanup is best effort */ }
      // We hold the child's handle, so this pid can't be reused yet: the start time read now is our child's.
      const lookup = this.o.procInfo ? Promise.resolve(this.o.procInfo(pid)) : readProcInfoAsync(pid);
      void lookup.then((info) => {
        if (!info || run.settled || e.run !== run || e.rec.pid !== pid) return;
        e.rec.startTime = info.startTime;
        try { saveJobRecord(this.o.dataDir, e.rec); } catch { /* then a restart never kills it */ }
      });
    }

    proc.on('error', (err) => this.die(e, run, 'could not run claude: ' + err.message));
    proc.stdin!.on('error', () => { /* exit handler reports the death */ });
    proc.stderr!.on('data', (c: Buffer) => { run.stderr = (run.stderr + c.toString('utf8')).slice(-STDERR_KEEP); });
    readline.createInterface({ input: proc.stdout! }).on('line', (line) => {
      if (run.settled) return;
      const r = parseStreamLine(line);
      if (r.helper) run.agents.set(r.helper.call, r.helper.agent);
      const agent = r.parent === undefined ? undefined : run.agents.get(r.parent);
      if (agent) for (const c of r.calls ?? []) run.callers.set(c, agent);
      // The job's own agent is at it again: Claude Code starts a turn by itself for a message that landed as the last one
      // ended, and when a background helper is done.
      if (r.sessionId || (r.feed && r.parent === undefined)) {
        run.held = undefined;
        this.turnStarted(e);
      }
      if (r.background !== undefined) {
        run.background = r.background;
        clearTimeout(run.heldTimer);
        if (!r.background && run.held !== undefined) run.heldTimer = setTimeout(() => this.finish(e, run, run.held), this.o.heldMs ?? 5000);
      }
      if (r.sessionId) {
        e.rec.sessionId = r.sessionId;
        try { saveJobRecord(this.o.dataDir, e.rec); } catch { /* resume falls back to memory */ }
        this.o.emit({ type: 'session', id, sessionId: r.sessionId });
      }
      if (r.feed) this.o.emit({ type: 'feed', id, line: r.feed });
      if (r.error !== undefined) this.die(e, run, r.error);
      else if (r.result !== undefined) {
        if (run.background) run.held = r.result;
        else this.finish(e, run, r.result);
      }
    });
    proc.on('close', (code, signal) => {
      const last = run.stderr.trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' | ');
      this.die(e, run, `claude exited (${signal ?? 'code ' + code})${last ? ': ' + feedLine(last) : ''}`);
    });

    proc.stdin!.write(userMessage(firstMessage));
  }
}
