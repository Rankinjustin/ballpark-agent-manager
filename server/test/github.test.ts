// GitHub issues: the real routes, real git repositories and the fake claude, against a stand-in for GitHub.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer as httpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadRoster } from '@bb/shared';
import type { BallparkState } from '@bb/shared';
import { createServer } from '../src/app';

vi.setConfig({ testTimeout: 40_000 });
const FAKE = resolve(__dirname, 'fixtures/fake-claude.mjs');
const KEY = 'github_pat_' + 'a1B2'.repeat(10);
const temps: string[] = [];
const temp = () => { temps.push(realpathSync.native(mkdtempSync(join(tmpdir(), 'bb gh-')))); return temps.at(-1)!; };
const open = new Set<{ close: () => unknown }>();
afterEach(async () => { for (const s of open) await s.close(); open.clear(); });
afterAll(async () => { for (const d of temps) await rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** A project's folder with one commit, and its remote `acme/shop`: a plain folder. */
function repo(): { folder: string; remote: string } {
  const dir = temp(), folder = join(dir, 'work'), remote = join(dir, 'acme', 'shop.git');
  mkdirSync(folder);
  mkdirSync(remote, { recursive: true });
  git(remote, 'init', '-q', '--bare');
  git(folder, 'init', '-q');
  for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['core.autocrlf', 'false']]) git(folder, 'config', k!, v!);
  writeFileSync(join(folder, 'main.txt'), 'one\n');
  git(folder, 'add', '-A');
  git(folder, 'commit', '-q', '-m', 'first');
  git(folder, 'remote', 'add', 'origin', remote.replace(/\\/g, '/'));
  git(folder, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  return { folder, remote };
}

/** A stand-in for GitHub: answers per path, and keeps what it was asked. */
async function fakeGitHub() {
  const gh = { away: false, asked: [] as { method: string; path: string; auth?: string; body?: unknown }[],
    answers: { '/user': { login: 'owner' } } as Record<string, unknown>, url: '' };
  const s: Server = httpServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; }).on('end', () => {
      const path = req.url!.split('?')[0]!;
      gh.asked.push({ method: req.method!, path: req.url!, auth: req.headers.authorization, ...(raw ? { body: JSON.parse(raw) } : {}) });
      if (gh.away) { req.socket.destroy(); return; }
      const key = req.headers.authorization === `Bearer ${KEY}`;
      const a = gh.answers[path];
      res.statusCode = !key ? 401 : a === undefined ? 404 : 200;
      res.end(JSON.stringify(!key ? { message: 'Bad credentials' } : a ?? { message: 'Not Found' }));
    });
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  gh.url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  open.add({ close: () => { s.closeAllConnections(); s.close(); } });
  return gh;
}

async function setup(o: { dir?: string; gh?: Awaited<ReturnType<typeof fakeGitHub>> } = {}) {
  const dir = o.dir ?? temp(), gh = o.gh ?? await fakeGitHub();
  const s = await createServer({ stateFile: join(dir, 'state.json'), dataDir: dir, roster: loadRoster('fictional'), port: 0, claudeBin: `node ${FAKE}`,
    copiesDir: join(dir, 'copies'), githubApi: gh.url });
  open.add(s);
  const call = async (method: string, path: string, body?: object) => {
    const r = await fetch(`http://127.0.0.1:${s.port}${path}`, { method, headers: { 'x-ballpark-token': s.token }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : undefined };
  };
  const post = (path: string, body: object = {}) => call('POST', path, body);
  const state = async (): Promise<BallparkState> => (await call('GET', '/state')).body;
  return { s, dir, gh, post, state };
}

describe('linking a project', () => {
  it('only with own copies, a remote of that folder, one project per repo, and a check for what goes out by itself', async () => {
    const t = await setup(), { folder } = repo();
    const save = (p: object) => t.post('/api/projects', { name: 'Shop', folder, ...p });
    expect((await t.post('/api/remotes', { folder })).body).toEqual({ repos: ['acme/shop'] });
    expect(await save({ github: { repo: 'acme/shop' } })).toMatchObject({ status: 400, body: { error: expect.stringContaining('own copy') } });
    expect(await save({ copies: true, github: { repo: 'acme/other' } })).toMatchObject({ status: 400, body: { error: 'acme/other is not a remote of that folder. It has: acme/shop' } });
    for (const what of ['pr', 'noPlan']) expect((await save({ copies: true, github: { repo: 'acme/shop', [what]: true } })).status).toBe(400);
    expect((await t.state()).projects ?? []).toEqual([]);
    expect((await save({ copies: true, check: 'npm test', github: { repo: 'acme/shop', pr: true, paused: true } })).status).toBe(200);
    expect((await t.state()).projects![0]!.github).toEqual({ repo: 'acme/shop', pr: true, paused: true });
    expect((await save({ name: 'Twin', copies: true, github: { repo: 'Acme/Shop' } })).status).toBe(409);
    // Unlinked again.
    expect((await save({ id: (await t.state()).projects![0]!.id, copies: true })).status).toBe(200);
    expect((await t.state()).projects![0]!.github).toBeUndefined();
  });

  it('finds owner/name in every form of a remote', async () => {
    const t = await setup(), { folder } = repo();
    const forms = ['https://github.com/a/one.git', 'git@github.com:b/two.git', 'git@my-alias:c/three', 'ssh://git@github.com/d/four.git/'];
    forms.forEach((url, i) => git(folder, 'remote', 'add', 'r' + i, url));
    expect((await t.post('/api/remotes', { folder })).body.repos.sort()).toEqual(['a/one', 'acme/shop', 'b/two', 'c/three', 'd/four']);
  });
});

describe('the GitHub key', () => {
  it('is kept once GitHub takes it, survives a restart, and never comes back out', async () => {
    const t = await setup();
    const key = (k: string) => t.post('/api/github/key', { key: k });
    expect((await key('two words')).status).toBe(400);
    const wrong = await key('github_pat_' + 'x'.repeat(40));
    expect(wrong).toMatchObject({ status: 409, body: { error: expect.stringContaining('refuses the key') } });
    t.gh.away = true;
    expect(await key(KEY)).toMatchObject({ status: 409, body: { error: "GitHub can't be reached" } });
    t.gh.away = false;
    expect((await t.state()).github).toBeUndefined();
    expect((await key(` ${KEY}\n`)).status).toBe(200);
    expect((await t.state()).github).toEqual({ login: 'owner' });
    await t.s.close();
    const b = await setup({ dir: t.dir, gh: t.gh });
    expect((await b.state()).github).toEqual({ login: 'owner' });
    expect(JSON.stringify(await b.state())).not.toContain(KEY);
    expect(readFileSync(join(t.dir, 'state.json'), 'utf8')).not.toContain(KEY);
    expect((await b.post('/api/github/key', { key: '' })).status).toBe(200);
    expect((await b.state()).github).toBeUndefined();
    expect(() => readFileSync(join(t.dir, 'github-key'))).toThrow();
  });
});
