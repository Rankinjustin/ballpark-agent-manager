import { describe, it, expect, afterEach } from 'vitest';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer as createHttpServer, request } from 'node:http';
import { loadRoster, type BallparkState, type HookEvent, type RosterEntry, type RosterKind } from '@bb/shared';
import { loadLocalConfig, runSettings } from '../src/config';
import { APP_ROOT, DEFAULT_CONFIG, jobSettings, ruleRoots, underAny, type LocalConfig } from '../src/jobs/jobFiles';
import { applyHookEvent, initialState } from '../src/state';
import { createServer } from '../src/app';

const tmp = (p = 'bb-port-') => mkdtempSync(join(tmpdir(), p));
const deny = (cwd: string, config?: LocalConfig, dataDir?: string) =>
  (jobSettings(cwd, dataDir, config) as { permissions: { deny: string[] } }).permissions.deny;

describe('ballpark.local.json', () => {
  const file = (body: unknown) => {
    const f = join(tmp(), 'ballpark.local.json');
    writeFileSync(f, typeof body === 'string' ? body : JSON.stringify(body));
    return f;
  };

  it('missing file: no rules, job form starts in the home folder, default port/roster/limit', () => {
    const c = loadLocalConfig(join(tmp(), 'ballpark.local.json'));
    expect(c).toEqual({ ...DEFAULT_CONFIG, defaultCwd: homedir() });
    expect(runSettings(c, {})).toEqual({ port: 4410, roster: 'brewers2026', maxJobs: 6 });
  });

  it('roster, port and maxJobs come from the file; env vars win', () => {
    // managerModel: a setting of an older version.
    const c = loadLocalConfig(file({ roster: 'fictional', port: 4420, maxJobs: 3, _comment: 'ignored', managerModel: 'opus' }));
    expect(runSettings(c, {})).toEqual({ port: 4420, roster: 'fictional', maxJobs: 3 });
    expect(runSettings(c, {}, 'packers2026').roster).toBe('packers2026'); // chosen on the page
    expect(runSettings(c, { BALLPARK_ROSTER: 'brewers2026' }, 'packers2026').roster).toBe('brewers2026');
    expect(runSettings(c, { BALLPARK_PORT: '4499', BALLPARK_ROSTER: 'brewers2026', BALLPARK_MAX_JOBS: '2' }))
      .toEqual({ port: 4499, roster: 'brewers2026', maxJobs: 2 });
  });

  it('a broken file fails loudly and names the file', () => {
    expect(() => loadLocalConfig(file('{"readOnlyDirs": ["C:\\Projects\\x"]}'))).toThrow(/ballpark\.local\.json.*JSON/);
    expect(() => loadLocalConfig(file({ readonlyDirs: ['/x'] }))).toThrow(/unknown key "readonlyDirs"/);
    expect(() => loadLocalConfig(file({ protectedDirs: ['relative/dir'] }))).toThrow(/absolute/);
    expect(() => loadLocalConfig(file({ roster: 'yankees' }))).toThrow(/roster/);
    expect(() => loadLocalConfig(file({ port: 'x' }))).toThrow(/port/);
    expect(() => loadLocalConfig(file({ maxJobs: 0 }))).toThrow(/maxJobs/);
  });

  it('the shipped example is valid', () => {
    expect(() => loadLocalConfig(join(__dirname, '../../ballpark.local.example.json'))).not.toThrow();
  });
});

describe('job rules on any OS', () => {
  it('with no config, jobs get the built-in git blocks, app-folder edit denies and the data-dir denies', () => {
    const rules = deny('C:\\Projects\\app', undefined, 'C:\\bb\\data');
    const git = ['push', 'stash', 'reset', 'checkout', 'switch', 'commit', 'restore', 'clean'];
    expect(rules.filter((r) => /^\w+\(git/.test(r))).toEqual(git.flatMap((v) => [`Bash(git ${v}:*)`, `PowerShell(git ${v}:*)`]));
    const app = ruleRoots(APP_ROOT);
    const dataWords = ['C:\\bb\\data', 'C:/bb/data', '/c/bb/data'];
    expect(rules.every((r) => /^\w+\(git/.test(r) || r.includes('/bb/data/')
      || dataWords.some((w) => r === `Bash(*${w}*)` || r === `PowerShell(*${w}*)`)
      || app.some((root) => r.endsWith(`(${root}/**)`)))).toBe(true);
  });

  it('POSIX absolute paths use the //abs/path rule form', () => {
    expect(ruleRoots('/home/sam/work/')).toEqual(['//home/sam/work']);
    expect(ruleRoots('C:\\a b\\c')).toEqual(['//c/a b/c', '//C/a b/c']);
    expect(ruleRoots('relative')).toEqual([]);
    const cfg: LocalConfig = { readOnlyDirs: ['/home/sam/mono/vendor'], protectedDirs: ['/srv/platform'],
      extraDeny: ['Bash(*deploy.sh*)'] };
    const rules = deny('/home/sam/mono/vendor/lib', cfg, '/home/sam/brewersBallpark/data');
    expect(rules).toEqual(expect.arrayContaining(['Edit(//srv/platform/**)',
      'Edit(//home/sam/mono/vendor/**)', 'Bash(*deploy.sh*)',
      'Read(//home/sam/brewersBallpark/data/**)']));
    expect((jobSettings('/home/sam/mono/vendor/lib', undefined, cfg) as { hooks?: unknown }).hooks).toBeDefined();
    expect(underAny('/home/sam/mono/vendorX', cfg.readOnlyDirs)).toBe(false);
    expect(underAny('/home/sam/mono', cfg.readOnlyDirs)).toBe(false);
    expect(underAny('C:\\home\\sam\\mono\\vendor', cfg.readOnlyDirs)).toBe(false);
  });
});

describe('hook script port', () => {
  it('without BALLPARK_URL it posts to the port in ../ballpark.local.json', async () => {
    let got = '';
    const s = createHttpServer((req, rsp) => {
      req.on('data', (d) => (got += d));
      req.on('end', () => { rsp.statusCode = 204; rsp.end(); });
    });
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const port = (s.address() as { port: number }).port;
    const root = tmp('bb-hookport-');
    mkdirSync(join(root, 'hooks'));
    for (const f of ['ballpark-hook.mjs', 'ballpark-lib.mjs']) copyFileSync(join(__dirname, '../../hooks', f), join(root, 'hooks', f));
    writeFileSync(join(root, 'ballpark.local.json'), JSON.stringify({ port }));
    const env = { ...process.env };
    delete env.BALLPARK_URL;
    await new Promise<void>((done) => {
      const p = spawn('node', [join(root, 'hooks', 'ballpark-hook.mjs')], { env });
      p.stdin.end(JSON.stringify({ hook_event_name: 'Stop', session_id: 'h1' }));
      p.on('close', () => done());
    });
    s.close();
    expect(JSON.parse(got)).toMatchObject({ session_id: 'h1' });
  });
});

describe('UserPromptSubmit label', () => {
  const mk = (id: string): RosterEntry =>
    ({ id, name: id, number: 1, position: 'P', bats: 'R', throws: 'R', speed: false });
  const ev = (name: string, extra: Partial<HookEvent> = {}): HookEvent =>
    ({ hook_event_name: name, session_id: 's1', ...extra });

  it('is redacted and whitespace-collapsed', () => {
    let s = applyHookEvent(initialState([mk('a')]), ev('SessionStart'), 1);
    s = applyHookEvent(s, ev('UserPromptSubmit', { prompt: 'deploy\n\n  with --token=supersecretvalue123 now' }), 2);
    const label = s.assignments[0]!.label;
    expect(label).not.toContain('supersecretvalue123');
    expect(label).toMatch(/^deploy with --token=\S+ now$/);
  });
});

describe('npm start: the server serves the built client', () => {
  let srv: Awaited<ReturnType<typeof createServer>> | undefined;
  afterEach(async () => { await srv?.close(); srv = undefined; });

  const start = async (kind: RosterKind = 'brewers2026', root = tmp('bb-static-')) => {
    const clientDir = join(root, 'dist');
    const dataDir = join(root, 'data');
    mkdirSync(join(clientDir, 'assets'), { recursive: true });
    writeFileSync(join(clientDir, 'index.html'),
      '<!doctype html><html><head><script>window.__BALLPARK_TOKEN__="stale"</script><title>x</title></head>'
      + '<body></body></html>');
    writeFileSync(join(clientDir, 'assets', 'app.js'), 'console.log(1)');
    srv = await createServer({ stateFile: join(dataDir, 'state.json'), dataDir, roster: loadRoster(kind), kind,
      port: 0, clientDir });
    return { root, base: `http://127.0.0.1:${srv.port}`, port: srv.port };
  };
  /** Raw GET so the path goes out exactly as written (fetch normalizes `..`). */
  const raw = (port: number, path: string, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; body: string }>((done, fail) => {
      const r = request({ host: '127.0.0.1', port, path, headers }, (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => done({ status: res.statusCode ?? 0, body }));
      });
      r.on('error', fail);
      r.end();
    });

  /** The Sec-Fetch headers a browser sends when the user opens the page. */
  const NAV = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-site': 'none' };

  it('GET / is index.html with the token injected for a browser page load; assets are served', async () => {
    const { base, port } = await start();
    const r = await fetch(base + '/');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toMatch(/text\/html/);
    expect(r.headers.get('cache-control')).toBe('no-store');
    const page = await raw(port, '/', NAV);
    expect(page.body).toContain(`window.__BALLPARK_TOKEN__=${JSON.stringify(srv!.token)}`);
    expect(page.body.indexOf('__BALLPARK_TOKEN__')).toBeLessThan(page.body.indexOf('<title>'));
    expect(page.body).not.toContain('stale');
    expect((await raw(port, '/', { ...NAV, 'sec-fetch-site': 'same-origin' })).body).toContain(srv!.token);
    expect((await raw(port, '/', { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' })).body)
      .toContain(srv!.token);
    const js = await fetch(base + '/assets/app.js');
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toMatch(/javascript/);
  });

  it('another roster after a restart: the page gets its sport, and the open session gets one of its players', async () => {
    const seen = async (at: { base: string; port: number }) => {
      const state = await (await fetch(at.base + '/state', { headers: { 'x-ballpark-token': srv!.token } })).json() as BallparkState;
      const page = (await raw(at.port, '/', NAV)).body;
      return { sport: /__BALLPARK_SPORT__="(\w+)"/.exec(page)?.[1], title: /<title>([^<]*)/.exec(page)?.[1],
        who: state.assignments.map((a) => [a.sessionId, state.roster.some((p) => p.id === a.playerId), a.playerId.startsWith('gb-')]) };
    };
    const baseball = await start();
    await fetch(baseball.base + '/hook', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hook_event_name: 'SessionStart', session_id: 's1', cwd: baseball.root }) });
    expect(await seen(baseball)).toEqual({ sport: 'baseball', title: 'Brewers Ballpark', who: [['s1', true, false]] });
    await srv!.close();
    const football = await start('packers2026', baseball.root);
    expect(await seen(football)).toEqual({ sport: 'football', title: 'Lambeau Field', who: [['s1', true, true]] });
    await srv!.close();
    expect(await seen(await start('brewers2026', baseball.root))).toEqual({ sport: 'baseball', title: 'Brewers Ballpark', who: [['s1', true, false]] });
  });

  it('GET / without browser navigation headers gets the page of the right sport without any token', async () => {
    const { port } = await start('packers2026');
    for (const headers of [{}, { ...NAV, 'sec-fetch-site': 'cross-site' }, { ...NAV, 'sec-fetch-mode': 'cors' },
      { ...NAV, 'sec-fetch-dest': 'empty' }, { ...NAV, 'sec-fetch-site': 'same-site' }]) {
      const r = await raw(port, '/', headers);
      expect(r.status).toBe(200);
      expect(r.body, JSON.stringify(headers)).not.toContain('__BALLPARK_TOKEN__');
      expect(r.body).not.toContain(srv!.token);
      expect(r.body).toContain('__BALLPARK_SPORT__="football"');
      expect(r.body).toContain('<title>Lambeau Field</title>');
    }
    expect((await raw(port, '/index.html')).body).not.toContain(srv!.token);
  });

  it('serving the page itself, the Vite dev origin and host (5173) are refused', async () => {
    const { base, port } = await start();
    expect((await fetch(base + '/', { headers: { origin: 'http://localhost:5173' } })).status).toBe(403);
    expect((await raw(port, '/', { host: '127.0.0.1:5173' })).status).toBe(403);
    expect((await raw(port, '/', { host: `127.0.0.1:${port}` })).status).toBe(200);
  });

  it('same-origin page requests pass the Origin/Host guard; others do not', async () => {
    const { base, port } = await start();
    for (const origin of [`http://127.0.0.1:${port}`, `http://localhost:${port}`]) {
      const r = await fetch(base + '/api/jobs/nope/pull', { method: 'POST',
        headers: { origin, 'x-ballpark-token': srv!.token } });
      expect(r.status).toBe(404);
    }
    expect((await fetch(base + '/', { headers: { origin: 'http://evil.example' } })).status).toBe(403);
  });

  it('never serves files outside the client folder, and never data/', async () => {
    const { port } = await start();
    for (const p of ['/../data/token', '/..%2fdata%2ftoken', '/%2e%2e/data/token', '/assets/..%5c..%5cdata%5ctoken',
      '/data/token', '/%00', '/assets/../../data/state.json', '/%', '/assets/']) {
      const r = await raw(port, p);
      expect(r.body, p).not.toContain(srv!.token);
      expect([400, 404], p).toContain(r.status);
    }
  });

  it('without a client folder, / is a 404 (dev mode uses Vite)', async () => {
    srv = await createServer({ stateFile: join(tmp(), 'state.json'), roster: loadRoster('brewers2026'), port: 0 });
    expect((await fetch(`http://127.0.0.1:${srv.port}/`)).status).toBe(404);
  });
});
