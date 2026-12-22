import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, win32 } from 'node:path';
import { randomBytes } from 'node:crypto';
import readline from 'node:readline';
import { redact } from '@bb/shared';
import type { Job, JobEvent, Play } from '@bb/shared';
import { parseStreamLine, feedLine } from './streamParse';
import { MANAGER_TOOLS, jobPaths, listJobRecords, loadJobRecord, saveJobRecord, underAny, writeJobFiles,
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
  /** Path of the ballpark MCP server script written into mcp.json. */
  mcpScript?: string;
  /** Machine-local safety rules (`ballpark.local.json`); defaults to none. */
  config?: LocalConfig;
  /** Watchdog period for the process liveness check (ms). */
  livenessMs?: number;
  /** Process lookup for the startup orphan check (tests); defaults to `readProcInfo`. */
  procInfo?: (pid: number) => ProcInfo | undefined }

export class LimitError extends Error {
  constructor(max: number) { super(`Bullpen's full: ${max} players working`); this.name = 'LimitError'; }
}

const STDERR_KEEP = 2000;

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

/** One spawned `claude` process for a job. `settled` = a terminal event (died/safe/pulled) is already out. */
interface Run { proc: ChildProcess; settled: boolean; stderr: string }

interface Entry { rec: JobRecord; run?: Run; turnDone: boolean }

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

  start(req: { playerId: string; play: Play; task: string; cwd: string; goal?: string }): Job {
    this.checkLimit();
    const id = randomBytes(6).toString('hex');
    const base = { id, playerId: req.playerId, play: req.play, task: req.task, cwd: req.cwd };
    const rec: JobRecord = { ...base, secret: newSecret() };
    const now = Date.now();
    const job: Job = { ...base, ...(req.goal ? { goal: req.goal } : {}), phase: 'starting', dugout: [], feed: [], startedAt: now, updatedAt: now };
    writeJobFiles(this.o.dataDir, rec, this.o.mcpScript, this.o.config, this.o.baseUrl);
    const entry: Entry = { rec, turnDone: false };
    this.jobs.set(id, entry);
    this.o.emit({ type: 'created', job });
    this.spawnRun(entry, req.task);
    return job;
  }

  /** Starts a goal's manager agent under an id the caller made (its events can arrive before this returns). */
  startManager(id: string, cwd: string, firstMessage: string): void {
    const rec: JobRecord = { id, playerId: '', play: 'research', task: '', cwd, role: 'manager', secret: newSecret() };
    writeJobFiles(this.o.dataDir, rec, this.o.mcpScript, this.o.config, this.o.baseUrl);
    const entry: Entry = { rec, turnDone: false };
    this.jobs.set(id, entry);
    this.spawnRun(entry, firstMessage);
  }

  /** True while the job's process can take a message. */
  isLive(id: string): boolean {
    try { this.live(id); return true; } catch { return false; }
  }

  /**
   * Kills a job so it can be resumed later: one that is mid-turn goes to the trainer's room with `why`; a finished one
   * keeps its result and only loses its process.
   */
  stop(id: string, why: string): void {
    const e = this.entry(id);
    if (!e.run || e.run.settled) return;
    if (e.turnDone) this.settle(e, e.run, true);
    else this.die(e, e.run, why);
  }

  talk(id: string, text: string): void {
    const e = this.live(id);
    if (e.turnDone) this.checkLimit(e);
    this.turnStarted(e);
    e.run!.proc.stdin!.write(userMessage(text));
  }

  private turnStarted(e: Entry): void {
    if (!e.turnDone) return;
    e.turnDone = false;
    this.o.emit({ type: 'working', id: e.rec.id });
  }

  pull(id: string): void {
    const e = this.entry(id);
    if (e.run) this.settle(e, e.run, true);
    this.o.emit({ type: 'pulled', id });
  }

  resume(id: string, message = 'You were restarted. Continue the job where you left off.'): void {
    const e = this.entry(id);
    if (!e.rec.sessionId) throw new Error('job has no session to resume');
    if (e.run && !e.run.settled && alive(e.run.proc)) throw new Error('job is still running');
    this.checkLimit(e);
    if (e.run) this.settle(e, e.run, true);
    e.rec.secret ??= newSecret();
    writeJobFiles(this.o.dataDir, e.rec, this.o.mcpScript, this.o.config, this.o.baseUrl);
    this.o.emit({ type: 'resumed', id });
    this.spawnRun(e, message, e.rec.sessionId);
  }

  out(id: string, feedback: string): void {
    const e = this.live(id);
    if (e.turnDone) this.checkLimit();
    this.o.emit({ type: 'out', id, feedback });
    this.talk(id, 'The umpire called you out. The manager\'s feedback: ' + feedback);
  }

  safe(id: string): void {
    const e = this.entry(id);
    const run = e.run;
    if (run && !run.settled && !e.turnDone) throw new Error('player is still working');
    if (run) {
      this.settle(e, run, false);
      // At once: a message that landed as his turn ended could start another turn after the folder is released.
      killTree(run.proc);
    }
    this.o.emit({ type: 'safe', id });
  }

  /** The job's MCP secret (in memory, else from job.json); undefined for an unknown job. */
  secretOf(id: string): string | undefined {
    try { return this.entry(id).rec.secret; } catch { return undefined; }
  }

  /** The current process of a job (tests and diagnostics). */
  procOf(id: string): ChildProcess | undefined { return this.jobs.get(id)?.run?.proc; }

  /** Watchdog: a job whose process vanished without a terminal event goes to the trainer's room. */
  checkLiveness(): void {
    for (const e of this.jobs.values()) {
      if (e.run && !e.run.settled && !alive(e.run.proc)) this.die(e, e.run, 'claude process is gone');
    }
  }

  /**
   * Synchronously kills every live child (for a process `exit` handler). The pids are cleared but `live` stays
   * set in job.json, so the next server start reports those jobs as died without trying to kill anything.
   */
  killAllSync(): void {
    for (const e of this.jobs.values()) {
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
    for (const e of this.jobs.values()) if (e.run && !e.run.settled) this.settle(e, e.run, true);
  }

  /**
   * Jobs that were running when the server stopped are reported as died. A leftover process is killed only when
   * it is provably that job's child: same start time as saved after spawn AND a command line naming the job's
   * mcp.json. Any lookup failure or mismatch leaves the process alone (the pid may now be someone else's).
   */
  private reapOrphans(): void {
    const lookup = this.o.procInfo ?? readProcInfo;
    for (const rec of listJobRecords(this.o.dataDir)) {
      if (rec.pid === undefined && !rec.live) continue;
      if (rec.pid !== undefined && rec.startTime && pidAlive(rec.pid)) {
        const info = lookup(rec.pid);
        const norm = (s: string) => s.toLowerCase().replace(/\//g, '\\');
        const mcp = norm(jobPaths(this.o.dataDir, rec.id).mcp);
        if (info && info.startTime === rec.startTime && norm(info.commandLine).includes(mcp)) {
          killPid(rec.pid, true);
        }
      }
      delete rec.pid;
      delete rec.startTime;
      delete rec.live;
      try { saveJobRecord(this.o.dataDir, rec); } catch { /* reported again next start */ }
      this.o.emit({ type: 'died', id: rec.id, error: 'server restarted' });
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

  /** Jobs with a process mid-turn (running or waiting in the dugout); a finished turn awaits the umpire. */
  private checkLimit(starting?: Entry): void {
    if (starting?.rec.role === 'manager') return;
    let n = 0;
    for (const e of this.jobs.values()) if (e.rec.role !== 'manager' && e.run && !e.run.settled && !e.turnDone) n++;
    if (n >= this.o.maxJobs) throw new LimitError(this.o.maxJobs);
  }

  /** Marks a run finished, forgets its pid on disk and optionally kills it. */
  private settle(e: Entry, run: Run, kill: boolean): void {
    run.settled = true;
    if (kill) killTree(run.proc);
    if (e.run === run && (e.rec.pid !== undefined || e.rec.live)) {
      delete e.rec.pid;
      delete e.rec.startTime;
      delete e.rec.live;
      try { saveJobRecord(this.o.dataDir, e.rec); } catch { /* orphan check never kills without a start time */ }
    }
  }

  private die(e: Entry, run: Run, error: string): void {
    if (run.settled) return;
    this.settle(e, run, true);
    this.o.emit({ type: 'died', id: e.rec.id, error: redact(error) });
  }

  private spawnRun(e: Entry, firstMessage: string, resumeId?: string): void {
    const id = e.rec.id;
    const p = jobPaths(this.o.dataDir, id);
    const [bin, ...pre] = splitCommand(this.o.claudeBin);
    // Jobs in a read-only dir always run in default mode so edits and unknown commands reach the permission tool.
    const mode = underAny(e.rec.cwd, this.o.config?.readOnlyDirs ?? []) ? 'default' : this.mode;
    const args = [...pre, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      // Without a prompt tool, Claude Code refuses whatever the manager agent's settings don't allow.
      ...(e.rec.role === 'manager'
        ? ['--permission-mode', 'default', '--model', this.o.config?.managerModel ?? 'sonnet',
          '--tools', MANAGER_TOOLS.join(','), '--strict-mcp-config']
        : ['--permission-mode', mode, '--permission-prompt-tool', 'mcp__ballpark__permission']),
      '--mcp-config', p.mcp, '--settings', p.settings, '--append-system-prompt-file', p.play,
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
    const run: Run = { proc, settled: false, stderr: '' };
    e.run = run;
    e.turnDone = false;
    if (proc.pid !== undefined) {
      const pid = proc.pid;
      e.rec.pid = pid;
      e.rec.live = true;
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
      // A message that landed as the turn ended makes Claude Code run one more turn on its own.
      if (r.sessionId || r.feed) this.turnStarted(e);
      if (r.sessionId) {
        e.rec.sessionId = r.sessionId;
        try { saveJobRecord(this.o.dataDir, e.rec); } catch { /* resume falls back to memory */ }
        this.o.emit({ type: 'session', id, sessionId: r.sessionId });
      }
      if (r.feed) this.o.emit({ type: 'feed', id, line: r.feed });
      if (r.said && e.rec.role === 'manager') this.o.emit({ type: 'said', id, text: redact(r.said) });
      if (r.error !== undefined) this.die(e, run, r.error);
      else if (r.result !== undefined) {
        e.turnDone = true;
        this.o.emit({ type: 'finished', id, result: redact(r.result) });
      }
    });
    proc.on('close', (code, signal) => {
      const last = run.stderr.trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' | ');
      this.die(e, run, `claude exited (${signal ?? 'code ' + code})${last ? ': ' + feedLine(last) : ''}`);
    });

    proc.stdin!.write(userMessage(firstMessage));
  }
}
