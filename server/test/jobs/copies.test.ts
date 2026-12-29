// Projects and jobs in their own copies: the real routes on real throwaway git repositories, with the fake claude.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadRoster } from '@bb/shared';
import type { BallparkState, Job } from '@bb/shared';
import { createServer } from '../../src/app';
import { copyConfig } from '../../src/jobs/copies';
import { ruleRoots, type LocalConfig } from '../../src/jobs/jobFiles';

vi.setConfig({ testTimeout: 40_000 });
const FAKE = resolve(__dirname, '../fixtures/fake-claude.mjs');
const srvs = new Set<Awaited<ReturnType<typeof createServer>>>();
afterEach(async () => { for (const s of srvs) await s.close(); srvs.clear(); });
// Not rmSync: it gave EPERM here on Windows.
afterAll(async () => { for (const d of temps) await rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const node = (js: string) => `node -e "${js}"`;
const temps: string[] = [];
const temp = () => {
  temps.push(realpathSync.native(mkdtempSync(join(tmpdir(), 'bb copy-'))));
  return temps.at(-1)!;
};

/** A repository with the project in its `app` folder. */
function repo(): string {
  const dir = temp();
  mkdirSync(join(dir, 'app'));
  mkdirSync(join(dir, 'keep'));
  for (const f of ['app/main.txt', 'keep/a.txt']) writeFileSync(join(dir, f), 'one\n');
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'core.autocrlf', 'false');
  git(dir, 'config', 'status.showUntrackedFiles', 'no'); // must not hide unsaved work
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'first');
  return dir;
}

async function setup(o: { dir?: string; copiesDir?: string; config?: Partial<LocalConfig> } = {}) {
  const dir = o.dir ?? temp();
  const s = await createServer({ stateFile: join(dir, 'state.json'), dataDir: dir, roster: loadRoster('fictional'), port: 0, claudeBin: `node ${FAKE}`,
    copiesDir: o.copiesDir ?? join(dir, 'copies'), config: { readOnlyDirs: [], protectedDirs: [], extraDeny: [], ...o.config } });
  srvs.add(s);
  const call = async (method: string, path: string, body?: object) => {
    const r = await fetch(`http://127.0.0.1:${s.port}${path}`, { method, headers: { 'x-ballpark-token': s.token }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : undefined };
  };
  const post = (path: string, body: object = {}) => call('POST', path, body);
  const state = async (): Promise<BallparkState> => (await call('GET', '/state')).body;
  const job = async (id: string) => (await state()).jobs.find((j) => j.id === id);
  const until = async (id: string, f: (j: Job) => unknown): Promise<Job> => {
    for (let i = 0; i < 600; i++) { const j = await job(id); if (j && f(j)) return j; await new Promise((r) => setTimeout(r, 25)); }
    throw new Error('never: ' + f + ' ' + JSON.stringify(await job(id)));
  };
  const project = async (p: object): Promise<string> => {
    const r = await post('/api/projects', { name: 'My Shop', copies: true, ...p });
    if (r.status !== 200) throw new Error(r.body.error);
    return (await state()).projects!.at(-1)!.id;
  };
  const start = (projectId: string, more: object = {}) => post('/api/jobs', { play: 'free', task: 'Add a cart\nand more', projectId, copy: true, plan: false, ...more });
  return { s, dir, post, state, job, until, project, start };
}
const checked = (j: Job) => j.phase === 'finished' && j.check && j.check.state !== 'running';

describe('copies', () => {
  it('two editing jobs work side by side, are checked and saved, and the real folder stays as it was', async () => {
    const real = repo();
    writeFileSync(join(real, 'app', 'main.txt'), 'not committed\n');
    const before = () => [git(real, 'rev-parse', 'HEAD'), git(real, 'status', '--porcelain', '-uall'), git(real, 'rev-parse', '--abbrev-ref', 'HEAD'), readFileSync(join(real, 'app', 'main.txt'), 'utf8')];
    const was = before();
    const t = await setup({ config: { protectedDirs: [join(real, 'keep')] } });
    const p = await t.project({ folder: join(real, 'app'), setup: node("require('fs').writeFileSync('setup.txt','x')"), check: node("console.log('checked');process.exit(require('fs').existsSync('bad.txt')?1:0)") });
    const [a, b] = await Promise.all([t.start(p), t.start(p)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const [one, two] = [await t.until(a.body.id, checked), await t.until(b.body.id, checked)];
    expect(one.cwd).not.toBe(two.cwd);
    expect(one.cwd).toBe(join(one.copy!.root, 'app'));
    expect(one.check).toEqual({ state: 'passed', output: 'checked' });
    // From the last commit, with the setup done.
    expect(readFileSync(join(one.cwd, 'main.txt'), 'utf8')).toBe('one\n');
    expect(existsSync(join(one.cwd, 'setup.txt'))).toBe(true);
    const deny = JSON.parse(readFileSync(join(t.dir, 'jobs', one.id, 'settings.json'), 'utf8')).permissions.deny as string[];
    for (const d of [real, join(real, 'keep'), join(one.copy!.root, 'keep')]) expect(deny).toContain(`Edit(${ruleRoots(d)[0]}/**)`);

    const save = () => t.post(`/api/jobs/${one.id}/copy/save`);
    const saved = await save();
    expect(saved).toMatchObject({ status: 200, body: { branch: one.copy!.branch, commit: expect.any(String) } });
    expect((await t.job(one.id))!.saved).toBe(saved.body.commit);
    expect(git(real, 'log', '--format=%s', one.copy!.branch)).toBe('Add a cart\nfirst');
    expect((await save()).body.commit).toBeUndefined();
    expect(before()).toEqual(was);

    // More work: the check runs again, and its result is about the new turn.
    writeFileSync(join(one.cwd, 'bad.txt'), '');
    expect((await t.post(`/api/jobs/${one.id}/reply`, { text: 'more' })).status).toBe(200);
    const again = await t.until(one.id, checked);
    expect(again.check).toEqual({ state: 'failed', output: 'checked\n(exit code 1)' });
    expect(again.saved).toBeUndefined();

    // Dismiss keeps the copy; removing it asks first, and the branch stays.
    const remove = (force?: boolean) => t.post(`/api/jobs/${one.id}/copy/remove`, { force });
    expect((await remove()).status).toBe(409);
    await t.post(`/api/jobs/${one.id}/dismiss`);
    expect(await remove()).toEqual({ status: 200, body: { unsaved: 1 } });
    expect(existsSync(join(one.cwd, 'bad.txt'))).toBe(true);
    // A folder linked into the copy is not emptied.
    symlinkSync(join(real, 'keep'), join(one.cwd, 'linked'), 'junction');
    expect(await remove(true)).toEqual({ status: 200, body: { removed: true } });
    expect(readdirSync(join(real, 'keep'))).toEqual(['a.txt']);
    expect(git(real, 'worktree', 'list')).not.toContain(one.copy!.branch);
    expect(existsSync(one.copy!.root)).toBe(false);
    expect(await t.job(one.id)).toBeUndefined();
    expect(git(real, 'log', '-1', '--format=%s', one.copy!.branch)).toBe('Add a cart');
    // Nothing was ever saved in the other one: no empty branch is left.
    await t.post(`/api/jobs/${two.id}/dismiss`);
    await t.post(`/api/jobs/${two.id}/copy/remove`, { force: true });
    expect(git(real, 'branch', '--list', two.copy!.branch)).toBe('');
    expect(before()).toEqual(was);
  });

  it('a setup that fails or is cut off by a restart is done again on Resume', async () => {
    const real = repo();
    const flag = join(temp(), 'ok').replace(/\\/g, '/');
    const t = await setup();
    const p = await t.project({ folder: real, setup: node(`if(!require('fs').existsSync('${flag}')){console.log('no database');process.exit(3)}`) });
    const id = (await t.start(p)).body.id as string;
    const broken = await t.until(id, (j) => j.phase === 'broken');
    expect(broken.error).toMatch(/setup command failed:\nno database/);
    // Also after Dismiss: he starts with his task and what the owner adds.
    await t.post(`/api/jobs/${id}/dismiss`);
    writeFileSync(flag, '');
    expect((await t.post(`/api/jobs/${id}/reply`, { text: 'now it works' })).status).toBe(200);
    await t.until(id, (j) => j.phase === 'finished');

    const once = join(temp(), 'once').replace(/\\/g, '/');
    const q = await t.project({ name: 'Zoo', folder: real, setup: node(`const f=require('fs');if(!f.existsSync('${once}')){f.writeFileSync('${once}','');setTimeout(()=>{},60000)}`) });
    const slow = (await t.start(q)).body.id as string;
    await t.until(slow, (j) => j.step === 'Setting up his copy' && existsSync(once));
    expect(await t.post(`/api/jobs/${slow}/resume`)).toMatchObject({ status: 409, body: { error: expect.stringMatching(/still being made/) } });
    await t.s.close();
    srvs.delete(t.s);
    const u = await setup({ dir: t.dir });
    expect(await u.job(slow)).toMatchObject({ phase: 'broken', error: 'server restarted' });
    expect((await u.state()).projects!.map((x) => x.name)).toEqual(['My Shop', 'Zoo']);
    expect((await u.post(`/api/jobs/${slow}/resume`)).status).toBe(200);
    await u.until(slow, (j) => j.phase === 'finished');
  });

  it('shows why a commit failed, and never touches a repository around the copies', async () => {
    const real = repo();
    const outer = repo(); // a home folder can be a repository too
    const t = await setup({ copiesDir: join(outer, 'copies') });
    const p = await t.project({ folder: real });
    const id = (await t.start(p)).body.id as string;
    const { copy } = await t.until(id, (j) => j.phase === 'finished');
    writeFileSync(join(real, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\necho "lint: 2 problems" >&2\nexit 1\n', { mode: 0o755 });
    writeFileSync(join(copy!.root, 'new.txt'), 'x');
    const save = () => t.post(`/api/jobs/${id}/copy/save`);
    expect(await save()).toMatchObject({ status: 409, body: { error: expect.stringMatching(/lint: 2 problems/) } });
    rmSync(join(copy!.root, '.git'));
    const was = git(outer, 'status', '--porcelain', '-uall');
    expect(await save()).toMatchObject({ status: 409, body: { error: expect.stringMatching(/no longer a git copy/) } });
    await t.post(`/api/jobs/${id}/dismiss`);
    expect((await t.post(`/api/jobs/${id}/copy/remove`)).status).toBe(409);
    expect(git(outer, 'status', '--porcelain', '-uall')).toBe(was);
    expect(existsSync(join(copy!.root, 'new.txt'))).toBe(true);
  });

  it('a job in a folder inside the project is checked in the project folder', async () => {
    const real = repo();
    const t = await setup();
    await t.project({ folder: real, check: node('console.log(process.cwd())') });
    const { body } = await t.post('/api/jobs', { play: 'free', task: 'x', cwd: join(real, 'app') });
    expect((await t.until(body.id, checked)).check).toEqual({ state: 'passed', output: real });
  });

  it('a kill right after the start loses neither the project nor the job', async () => {
    const real = repo();
    const t = await setup();
    const p = await t.project({ folder: real });
    const { body } = await t.start(p);
    const saved = JSON.parse(readFileSync(join(t.dir, 'state.json'), 'utf8')) as BallparkState;
    expect([saved.projects?.map((x) => x.id), saved.jobs.map((j) => j.id)]).toEqual([[p], [body.id]]);
  });

  it('says why a project can\'t have copies', async () => {
    const t = await setup();
    const add = (folder: string) => t.post('/api/projects', { name: 'x', folder, copies: true });
    expect((await add(temp())).body.error).toMatch(/isn't in a git repository/);
    const empty = temp();
    git(empty, 'init', '-q');
    expect((await add(empty)).body.error).toMatch(/no commit yet/);
    const real = repo();
    const p = await t.project({ folder: real, copies: false });
    expect((await t.start(p)).status).toBe(400);
    expect((await t.start(p, { copy: false })).body.cwd).toBe(real);
    await t.post(`/api/projects/${p}/remove`);
    expect((await t.state()).projects).toEqual([]);
    expect(existsSync(join(real, 'app'))).toBe(true);
  });

  it('rules on a folder inside, equal to or above the repository hold in the copy', () => {
    const base = resolve('/work');
    const copy = { root: resolve('/copies/x'), branch: 'b', repo: join(base, 'shop') };
    const at = (d: string) => copyConfig({ readOnlyDirs: [d], protectedDirs: [d], extraDeny: [] }, copy);
    expect(at(join(base, 'shop', 'libs')).readOnlyDirs).toEqual([join(base, 'shop', 'libs'), join(copy.root, 'libs')]);
    for (const d of [join(base, 'shop'), base]) expect(at(d).readOnlyDirs).toEqual([d, copy.root]);
    expect(at(resolve('/other'))).toMatchObject({ readOnlyDirs: [resolve('/other')], protectedDirs: [resolve('/other'), copy.repo] });
  });
});
