import { describe, it, expect, afterEach, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { JobEvent } from '@bb/shared';
import { JobManager, LimitError, killPid, resolveWindowsCommand, splitCommand, readProcInfo,
  type ProcInfo } from '../../src/jobs/manager';
import { APP_ROOT, DEFAULT_CONFIG, jobSettings, ruleRoots, shellDeny, type LocalConfig } from '../../src/jobs/jobFiles';

/** Example machine rules: a monorepo whose vendor folder jobs may only read, and a protected platform folder. */
const MONO: LocalConfig = { readOnlyDirs: ['C:\\Mono\\vendor'], protectedDirs: ['C:\\Mono\\platform'],
  extraDeny: ['Bash(*deploy.sh*)'] };

// Each test spawns real node processes; a loaded machine needs more than the 5 s default.
vi.setConfig({ testTimeout: 20_000 });

const FAKE = resolve(__dirname, '../fixtures/fake-claude.mjs');
const managers: JobManager[] = [];
afterEach(() => { for (const m of managers.splice(0)) m.dispose(); });

function setup(extra: { maxJobs?: number; livenessMs?: number; claudeBin?: string; dataDir?: string;
  procInfo?: (pid: number) => ProcInfo | undefined; config?: LocalConfig } = {}) {
  const dataDir = extra.dataDir ?? mkdtempSync(join(tmpdir(), 'bb jobs-'));
  const cwd = mkdtempSync(join(tmpdir(), 'bb cwd-'));
  const events: JobEvent[] = [];
  const m = new JobManager({ dataDir, claudeBin: extra.claudeBin ?? `node ${FAKE}`, maxJobs: extra.maxJobs ?? 6,
    baseUrl: 'http://127.0.0.1:4410', emit: (e) => events.push(e), livenessMs: extra.livenessMs,
    procInfo: extra.procInfo, config: extra.config });
  managers.push(m);
  const start = (task: string) => m.start({ playerId: 'p1', play: 'research', task, cwd });
  return { m, dataDir, cwd, events, start };
}

async function waitFor<T>(f: () => T | undefined | false, ms = 15000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = f();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
}
const of = <K extends JobEvent['type']>(evs: JobEvent[], type: K, id: string) =>
  evs.filter((e): e is Extract<JobEvent, { type: K }> => e.type === type && 'id' in e && e.id === id);
const fakeRun = (dataDir: string, id: string) => {
  const f = join(dataDir, 'jobs', id, 'fake-argv.json');
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : undefined;
};

describe('JobManager', () => {
  it('start spawns with the exact argument list', async () => {
    const { dataDir, cwd, events, start } = setup();
    const job = start('look around');
    expect(events[0]).toMatchObject({ type: 'created', job: { id: job.id, phase: 'starting', playerId: 'p1' } });
    const run = await waitFor(() => fakeRun(dataDir, job.id));
    const dir = join(dataDir, 'jobs', job.id);
    expect(run.argv).toEqual(['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--permission-mode', process.env.BALLPARK_PERMISSION_MODE || 'auto',
      '--permission-prompt-tool', 'mcp__ballpark__permission',
      '--mcp-config', join(dir, 'mcp.json'), '--settings', join(dir, 'settings.json'),
      '--append-system-prompt-file', join(dir, 'play.md')]);
    // The global API token never reaches a job; it gets its own secret for the MCP routes only.
    const secret = JSON.parse(readFileSync(join(dir, 'job.json'), 'utf8')).secret;
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(run.env).toEqual({ BALLPARK_JOB: job.id, BALLPARK_JOB_SECRET: secret, BALLPARK_URL: 'http://127.0.0.1:4410',
      MCP_TOOL_TIMEOUT: '86400000' });
    expect(job).not.toHaveProperty('secret');
    expect(resolve(run.cwd).toLowerCase()).toBe(resolve(cwd).toLowerCase());
    const mcp = JSON.parse(readFileSync(join(dir, 'mcp.json'), 'utf8'));
    expect(mcp.mcpServers.ballpark.command).toBe('node');
    expect(readFileSync(join(dir, 'play.md'), 'utf8')).toMatch(/read-only/i);
  });

  it('init line sets sessionId', async () => {
    const { events, start } = setup();
    const job = start('look around');
    const ev = await waitFor(() => of(events, 'session', job.id)[0]);
    expect(ev.sessionId).toMatch(/^sess-\d+$/);
  });

  it('assistant lines feed', async () => {
    const { events, start } = setup();
    const job = start('look around');
    await waitFor(() => of(events, 'feed', job.id).length >= 2);
    expect(of(events, 'feed', job.id).map((e) => e.line)).toEqual(['echo: look around', 'Read']);
  });

  it('result → finished', async () => {
    const { events, start } = setup();
    const job = start('look around');
    const ev = await waitFor(() => of(events, 'finished', job.id)[0]);
    expect(ev.result).toBe('done: look around');
    expect(of(events, 'died', job.id)).toHaveLength(0);
  });

  it('safe is refused mid-turn; a turn that starts after the result is reported as working', async () => {
    const { m, events, start } = setup();
    const busy = start('HANG');
    expect(() => m.safe(busy.id)).toThrow(/still working/);
    const job = start('look around');
    await waitFor(() => of(events, 'finished', job.id)[0]);
    // A message that landed as the turn ended: Claude Code runs it as another turn on its own.
    m.procOf(job.id)!.stdin!.write(JSON.stringify({ type: 'user', message: { role: 'user', content: 'late' } }) + '\n');
    await waitFor(() => of(events, 'finished', job.id)[1]);
    expect(of(events, 'working', job.id)).toHaveLength(1);
    m.safe(job.id);
    expect(of(events, 'safe', job.id)).toHaveLength(1);
  });

  it('result with is_error → died', async () => {
    const { events, start } = setup();
    const job = start('please FAIL');
    const ev = await waitFor(() => of(events, 'died', job.id)[0]);
    expect(ev.error).toContain('model overloaded');
    await new Promise((r) => setTimeout(r, 300));
    expect(of(events, 'died', job.id)).toHaveLength(1);
  });

  it('crash → died → trainer', async () => {
    const { events, start } = setup();
    const job = start('CRASH now');
    const ev = await waitFor(() => of(events, 'died', job.id)[0]);
    expect(ev.error).toContain('boom: connection reset');
    expect(of(events, 'finished', job.id)).toHaveLength(0);
  });

  it('silent exit without safe/pulled → died', async () => {
    const { events, start } = setup();
    const job = start('EXIT0');
    const ev = await waitFor(() => of(events, 'died', job.id)[0]);
    expect(ev.error).toMatch(/exited/);
  });

  it('watchdog: a vanished process without an exit event is caught by the liveness check', async () => {
    const { m, events, start } = setup({ livenessMs: 100 });
    const job = start('HANG');
    await waitFor(() => of(events, 'session', job.id)[0]);
    const proc = m.procOf(job.id)!;
    proc.removeAllListeners('exit');
    proc.removeAllListeners('close');
    proc.kill('SIGKILL');
    const ev = await waitFor(() => of(events, 'died', job.id)[0]);
    expect(ev.error).toMatch(/gone/);
  });

  it('resume passes --resume <sessionId>', async () => {
    const { m, dataDir, events, start } = setup();
    const job = start('CRASH now');
    const sid = (await waitFor(() => of(events, 'session', job.id)[0])).sessionId;
    await waitFor(() => of(events, 'died', job.id)[0]);
    m.resume(job.id);
    expect(of(events, 'resumed', job.id)).toHaveLength(1);
    const run = await waitFor(() => { const r = fakeRun(dataDir, job.id); return r?.argv.includes('--resume') && r; });
    expect(run.argv.slice(-2)).toEqual(['--resume', sid]);
    expect(run.env.BALLPARK_JOB_SECRET).toBe(JSON.parse(readFileSync(join(dataDir, 'jobs', job.id, 'job.json'),
      'utf8')).secret);
    expect(run.env.BALLPARK_JOB_SECRET).toMatch(/^[0-9a-f]{64}$/);
    const ev = await waitFor(() => of(events, 'finished', job.id)[0]);
    expect(ev.result).toMatch(/^done: /);
    expect(of(events, 'session', job.id).at(-1)!.sessionId).toBe(sid);
  });

  it('resume works from disk for a job this manager never started (server restart)', async () => {
    const a = setup();
    const job = a.start('CRASH now');
    await waitFor(() => of(a.events, 'died', job.id)[0]);
    await waitFor(() => of(a.events, 'session', job.id)[0]);
    const events: JobEvent[] = [];
    const b = new JobManager({ dataDir: a.dataDir, claudeBin: `node ${FAKE}`, maxJobs: 6,
      baseUrl: 'http://x', emit: (e) => events.push(e) });
    managers.push(b);
    b.resume(job.id);
    await waitFor(() => of(events, 'finished', job.id)[0]);
  });

  it('talk writes a user message the fake echoes back', async () => {
    const { m, events, start } = setup();
    const job = start('look around');
    await waitFor(() => of(events, 'finished', job.id)[0]);
    m.talk(job.id, 'also check the tests');
    const ev = await waitFor(() => of(events, 'finished', job.id)[1]);
    expect(ev.result).toBe('done: also check the tests');
    expect(of(events, 'feed', job.id).map((e) => e.line)).toContain('echo: also check the tests');
  });

  it('out talks and emits out', async () => {
    const { m, events, start } = setup();
    const job = start('look around');
    await waitFor(() => of(events, 'finished', job.id)[0]);
    m.out(job.id, 'missed a file');
    expect(of(events, 'out', job.id)[0]!.feedback).toBe('missed a file');
    const ev = await waitFor(() => of(events, 'finished', job.id)[1]);
    expect(ev.result).toContain('missed a file');
  });

  it('safe closes stdin and emits safe, with no died after exit', async () => {
    const { m, events, start } = setup();
    const job = start('look around');
    await waitFor(() => of(events, 'finished', job.id)[0]);
    const proc = m.procOf(job.id)!;
    m.safe(job.id);
    expect(of(events, 'safe', job.id)).toHaveLength(1);
    await waitFor(() => proc.exitCode !== null || proc.signalCode !== null);
    await new Promise((r) => setTimeout(r, 200));
    expect(of(events, 'died', job.id)).toHaveLength(0);
  });

  it('pull kills the process and emits pulled', async () => {
    const { m, events, start } = setup();
    const job = start('HANG');
    await waitFor(() => of(events, 'session', job.id)[0]);
    const proc = m.procOf(job.id)!;
    m.pull(job.id);
    expect(of(events, 'pulled', job.id)).toHaveLength(1);
    await waitFor(() => proc.exitCode !== null || proc.signalCode !== null);
    await new Promise((r) => setTimeout(r, 200));
    expect(of(events, 'died', job.id)).toHaveLength(0);
  });

  it('7th start throws LimitError', async () => {
    const { start } = setup({ maxJobs: 6 });
    for (let i = 0; i < 6; i++) start('HANG ' + i);
    expect(() => start('HANG 7')).toThrow(LimitError);
  });

  it('a finished job does not count toward the limit', async () => {
    const { events, start } = setup({ maxJobs: 1 });
    const job = start('look around');
    await waitFor(() => of(events, 'finished', job.id)[0]);
    expect(() => start('HANG')).not.toThrow();
  });
});

describe('JobManager review fixes', () => {
  it('child env drops Claude Code session variables and keeps the rest', async () => {
    const saved = { ...process.env };
    Object.assign(process.env, { CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_SSE_PORT: '1',
      CLAUDE_AGENT_SDK_VERSION: '1', CLAUDE_CODE_SESSION_ID: 'x', CLAUDE_SESSION_X: 'y',
      CLAUDE_CONFIG_DIR: 'C:\cfg', CLAUDE_CODE_GIT_BASH_PATH: 'C:\bash.exe' });
    try {
      const { dataDir, start } = setup();
      const job = start('look around');
      const run = await waitFor(() => fakeRun(dataDir, job.id));
      for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT', 'CLAUDE_AGENT_SDK_VERSION',
        'CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_X']) expect(run.claudeEnv).not.toContain(k);
      expect(run.claudeEnv).toEqual(expect.arrayContaining(['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_GIT_BASH_PATH']));
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    }
  });

  /** Starts a HANG job and waits until job.json holds its pid and start time (what a restart sees). */
  async function orphan() {
    const a = setup();
    const job = a.start('HANG');
    await waitFor(() => of(a.events, 'session', job.id)[0]);
    const rec = await waitFor(() => {
      const r = JSON.parse(readFileSync(join(a.dataDir, 'jobs', job.id, 'job.json'), 'utf8'));
      return r.startTime && r;
    });
    return { a, job, rec, proc: a.m.procOf(job.id)! };
  }
  const gone = (p: { exitCode: number | null; signalCode: unknown }) => p.exitCode !== null || p.signalCode !== null;

  it('restart: exact start time and command line match → orphan killed, died emitted', async () => {
    const { a, job, proc } = await orphan();
    const b = setup({ dataDir: a.dataDir });
    expect(of(b.events, 'died', job.id)[0]).toMatchObject({ error: 'server restarted' });
    // Watch the old child object, not the pid: Windows reuses pids quickly while other tests spawn processes.
    await waitFor(() => gone(proc));
    const rec = JSON.parse(readFileSync(join(a.dataDir, 'jobs', job.id, 'job.json'), 'utf8'));
    expect(rec.pid).toBeUndefined();
    expect(rec.startTime).toBeUndefined();
  });

  it.each([
    ['mismatched start time', (real: ProcInfo) => ({ ...real, startTime: '1' })],
    ['mismatched command line', (real: ProcInfo) => ({ ...real, commandLine: 'claude.exe --resume other' })],
    ['lookup failure', () => undefined],
  ])('restart: %s → not killed, died emitted', async (_name, fake) => {
    const { a, job, rec, proc } = await orphan();
    const real = readProcInfo(rec.pid)!;
    expect(real.startTime).toBe(rec.startTime);
    const b = setup({ dataDir: a.dataDir, procInfo: () => fake(real) });
    expect(of(b.events, 'died', job.id)[0]).toMatchObject({ error: 'server restarted' });
    await new Promise((r) => setTimeout(r, 500));
    expect(gone(proc)).toBe(false);
  });

  it('killAllSync kills every live child', async () => {
    const { m, events, start } = setup();
    const job = start('HANG');
    await waitFor(() => of(events, 'session', job.id)[0]);
    const proc = m.procOf(job.id)!;
    m.killAllSync();
    await waitFor(() => proc.exitCode !== null || proc.signalCode !== null);
  });

  it('jobs in a readOnlyDirs folder run with --permission-mode default', async () => {
    const { m, dataDir, events } = setup({ config: { ...MONO, readOnlyDirs: [tmpdir()] } });
    const job = m.start({ playerId: 'p1', play: 'research', task: 'look around', cwd: tmpdir() });
    const run = await waitFor(() => fakeRun(dataDir, job.id));
    expect(run.argv[run.argv.indexOf('--permission-mode') + 1]).toBe('default');
    await waitFor(() => of(events, 'finished', job.id)[0]);
  });

  it('talk and out on a finished job respect the limit', async () => {
    const { m, events, start } = setup({ maxJobs: 1 });
    const job = start('look around');
    await waitFor(() => of(events, 'finished', job.id)[0]);
    start('HANG');
    expect(() => m.talk(job.id, 'more')).toThrow(LimitError);
    expect(() => m.out(job.id, 'redo')).toThrow(LimitError);
    expect(of(events, 'out', job.id)).toHaveLength(0);
  });

  it('the final result text is redacted', async () => {
    const { events, start } = setup();
    const job = start('use --token=supersecretvalue123');
    const ev = await waitFor(() => of(events, 'finished', job.id)[0]);
    expect(ev.result).not.toContain('supersecretvalue123');
  });

  it('a claudeBin that cannot spawn emits died', async () => {
    const bad = setup({ claudeBin: '' });
    const j1 = bad.start('x');
    expect(bad.events[0]!.type).toBe('created');
    await waitFor(() => of(bad.events, 'died', j1.id)[0]);
    const missing = setup({ claudeBin: 'C:\nope\claude-missing.exe' });
    const j2 = missing.start('x');
    await waitFor(() => of(missing.events, 'died', j2.id)[0]);
  });
});

describe('splitCommand', () => {
  it('keeps unquoted paths with spaces whole when they exist', () => {
    expect(splitCommand(`node ${FAKE}`)).toEqual(['node', FAKE]);
  });
  it('honours double quotes and plain words', () => {
    expect(splitCommand('"C:\\a b\\x.exe" --flag y')).toEqual(['C:\\a b\\x.exe', '--flag', 'y']);
    expect(splitCommand('claude')).toEqual(['claude']);
  });
});

describe('jobSettings', () => {
  const deny = (cwd: string, cfg: LocalConfig = MONO) =>
    (jobSettings(cwd, undefined, cfg) as { permissions: { deny: string[] } }).permissions.deny;
  const ext = 'Edit(//c/Mono/vendor/**)';
  const settings = (cwd: string) => jobSettings(cwd, undefined, MONO) as {
    permissions: { deny: string[] }; hooks?: { PreToolUse: { matcher: string; hooks: { command: string }[] }[] } };

  it('research and review jobs get no edit tools and the full shell guard', () => {
    for (const play of ['research', 'review', 'free'] as const) {
      const s = JSON.stringify(jobSettings('C:\\x', undefined, MONO, undefined, play));
      expect(s.includes('"Write"')).toBe(play !== 'free');
      expect(s.includes('--git-only')).toBe(play === 'free');
    }
  });

  it('job settings deny edits under a readOnlyDirs folder and allow elsewhere', () => {
    expect(deny('C:\\Mono\\vendor\\lib')).toContain(ext);
    expect(deny('c:/mono/vendor')).toContain(ext);
    expect(deny('C:\\Mono\\vendor\\lib')).toEqual(expect.arrayContaining([
      'Edit(//C/Mono/vendor/**)', 'Edit(//c/Mono/vendor/**)']));
    // Claude Code only matches Edit(path) for file changes and warns about Write/NotebookEdit path rules.
    expect(deny('C:\\Mono\\vendor\\lib').some((r) => /^(Write|NotebookEdit)\(/.test(r))).toBe(false);
    const guard = settings('C:\\Mono\\vendor\\lib').hooks!.PreToolUse[0]!;
    expect(guard.matcher).toBe('Bash|PowerShell');
    expect(guard.hooks[0]!.command).toMatch(/^node ".*hooks\/readonly-guard\.mjs"$/);
    expect(existsSync(guard.hooks[0]!.command.match(/"(.*)"/)![1]!)).toBe(true);
    // Elsewhere only the git-only guard (hard-blocked git verbs).
    expect(settings('C:\\Projects\\app').hooks!.PreToolUse[0]!.hooks[0]!.command)
      .toMatch(/^node ".*hooks\/readonly-guard\.mjs" --git-only$/);
    expect(deny('C:\\Projects\\app').some((r) => r.includes('vendor'))).toBe(false);
    expect(deny('C:\\Mono\\vendorOther').some((r) => r.includes('vendor'))).toBe(false);
    expect(deny('C:\\Mono').some((r) => r.includes('vendor'))).toBe(false);
  });

  it('deny list has the built-in git blocks plus the configured rules', () => {
    // Paths use the documented Windows form //c/... (docs: C:\Users\alice is matched as /c/Users/alice).
    expect(deny('C:\\x')).toEqual(expect.arrayContaining([
      'Bash(git push:*)', 'Bash(git stash:*)', 'Bash(git reset:*)', 'Bash(git checkout:*)', 'Bash(git switch:*)',
      'Bash(git commit:*)', 'Bash(*deploy.sh*)', 'Edit(//c/Mono/platform/**)',
      'Edit(//C/Mono/platform/**)']));
    expect(deny('C:\\x', { readOnlyDirs: [], protectedDirs: [], extraDeny: [] })
      .some((r) => r.includes('Mono') || r.includes('deploy'))).toBe(false);
  });

  it('every job is denied Read and Edit of the ballpark data dir (token, other jobs)', () => {
    const dataDir = 'C:\\My Apps\\brewersBallpark\\data';
    const rules = (jobSettings('C:\\x', dataDir) as { permissions: { deny: string[] } }).permissions.deny;
    const base = 'My Apps/brewersBallpark/data';
    for (const tool of ['Read', 'Edit']) {
      for (const d of ['c', 'C']) {
        expect(rules).toContain(`${tool}(//${d}/${base}/token)`);
        expect(rules).toContain(`${tool}(//${d}/${base}/jobs/**)`);
      }
    }
    // Same rules for a read-only job, alongside its folder's denies.
    expect((jobSettings('C:\\Mono\\vendor', dataDir, MONO) as { permissions: { deny: string[] } })
      .permissions.deny).toContain(`Read(//c/${base}/jobs/**)`);
    // Git Bash and forward-slash forms of the data dir give the same rules.
    expect((jobSettings('C:\\x', '/c/My Apps/brewersBallpark/data/') as {
      permissions: { deny: string[] } }).permissions.deny).toContain(`Read(//C/${base}/token)`);
  });

  it('every job is denied edits of the app folder itself', () => {
    const rules = deny('C:\\x', DEFAULT_CONFIG);
    for (const root of ruleRoots(APP_ROOT)) {
      expect(rules).toContain(`Edit(${root}/**)`);
    }
    expect(existsSync(join(APP_ROOT, 'hooks', 'readonly-guard.mjs'))).toBe(true);
  });

  it('shell commands naming the server URL or the data dir are denied (best effort)', () => {
    const rules = (jobSettings('C:\\x', 'C:\\My Apps\\bb\\data', DEFAULT_CONFIG, 'http://127.0.0.1:4497') as {
      permissions: { deny: string[] } }).permissions.deny;
    for (const w of ['127.0.0.1:4497', 'localhost:4497', 'C:\\My Apps\\bb\\data', 'C:/My Apps/bb/data',
      '/c/My Apps/bb/data']) {
      expect(rules).toContain(`Bash(*${w}*)`);
      expect(rules).toContain(`PowerShell(*${w}*)`);
    }
    expect(shellDeny('/home/sam/bb/data/', 'http://127.0.0.1:4410/')).toEqual(['Bash(*127.0.0.1:4410*)',
      'PowerShell(*127.0.0.1:4410*)', 'Bash(*localhost:4410*)', 'PowerShell(*localhost:4410*)',
      'Bash(*/home/sam/bb/data*)', 'PowerShell(*/home/sam/bb/data*)']);
    expect(shellDeny(undefined, undefined)).toEqual([]);
  });

  it('a started job writes the server URL denies into its settings.json', async () => {
    const { dataDir, start } = setup();
    const job = start('x');
    const rules = JSON.parse(readFileSync(join(dataDir, 'jobs', job.id, 'settings.json'), 'utf8')).permissions.deny;
    expect(rules).toContain('Bash(*127.0.0.1:4410*)');
  });
});

describe.runIf(process.platform === 'win32')('resolveWindowsCommand', () => {
  const env = (dir: string) => ({ PATH: `relative;;${dir}`, PATHEXT: '.COM;.EXE;.BAT;.CMD' });
  const dirWith = (files: Record<string, string>) => {
    const d = mkdtempSync(join(tmpdir(), 'bb shim-'));
    for (const [f, body] of Object.entries(files)) {
      mkdirSync(dirname(join(d, f)), { recursive: true });
      writeFileSync(join(d, f), body);
    }
    return d;
  };

  it('an npm .cmd shim runs as node <package cli.js>', () => {
    const d = dirWith({ 'claude.cmd': '@echo off\r\n', 'node_modules/@anthropic-ai/claude-code/cli.js': '' });
    expect(resolveWindowsCommand('claude', env(d))).toEqual([process.execPath,
      join(d, 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js')]);
    // A full .cmd path is resolved the same way.
    expect(resolveWindowsCommand(join(d, 'claude.cmd'), {})[0]).toBe(process.execPath);
  });

  it('a shim without the usual package folder is parsed for its %dp0% target', () => {
    const d = dirWith({ 'claude.cmd': '@ECHO off\r\n"%_prog%"  "%dp0%\\lib\\other\\cli.mjs" %*\r\n',
      'lib/other/cli.mjs': '' });
    expect(resolveWindowsCommand('claude', env(d))).toEqual([process.execPath, join(d, 'lib', 'other', 'cli.mjs')]);
  });

  it('a native .exe is used as is, with its full path; .exe wins over .cmd in PATHEXT order', () => {
    const d = dirWith({ 'claude.exe': '', 'claude.cmd': '' });
    expect(resolveWindowsCommand('claude', env(d))).toEqual([join(d, 'claude.exe')]);
  });

  it('an unknown command or an unreadable shim fails with a BALLPARK_CLAUDE hint', () => {
    const d = dirWith({ 'claude.cmd': '@echo off\r\n' });
    expect(() => resolveWindowsCommand('nope-not-here', env(d))).toThrow(/BALLPARK_CLAUDE/);
    expect(() => resolveWindowsCommand('claude', env(d))).toThrow(/BALLPARK_CLAUDE/);
  });

  it('a job whose claudeBin is a shim spawns node with the package script', async () => {
    const d = dirWith({ 'claude.cmd': '@echo off\r\n' });
    const pkg = join(d, 'node_modules', '@anthropic-ai', 'claude-code');
    mkdirSync(pkg, { recursive: true });
    copyFileSync(FAKE, join(pkg, 'cli.js'));
    writeFileSync(join(pkg, 'package.json'), '{"type":"module"}'); // the fake is an ES module
    const { dataDir, start } = setup({ claudeBin: join(d, 'claude.cmd') });
    const job = start('x');
    const run = await waitFor(() => fakeRun(dataDir, job.id));
    expect(run.argv[0]).toBe('-p');
  });
});

describe.runIf(process.platform === 'win32')('killPid (Windows, async)', () => {
  it('does not hard-kill the pid after taskkill when the child has already exited', async () => {
    const child = spawn(process.execPath, ['-e', '0']);
    await new Promise((r) => child.once('exit', r));
    const spy = vi.spyOn(process, 'kill');
    try {
      killPid(child.pid!, false, child);
      await new Promise((r) => setTimeout(r, 1500)); // taskkill finishes (and fails: no such process)
      expect(spy.mock.calls.filter(([pid, sig]) => pid === child.pid && sig === 'SIGKILL')).toEqual([]);
    } finally { spy.mockRestore(); }
  });
});
