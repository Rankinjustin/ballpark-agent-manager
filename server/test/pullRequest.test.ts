// From a solved issue to a pull request.
import { describe, expect, it } from 'vitest';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { forGitHub } from '../src/github/pullRequest';
import { git, KEY, repo, setup } from './fixtures/github';

const CHECK = 'node check.cjs';
const SOLVED = { solved: true, summary: 'The cart keeps its items.' };

/** A project with pull requests on, and a player with an approved plan for issue 12. */
async function atWork(github: object = { pr: true }) {
  const t = await setup(), r = repo();
  t.gh.sha = (b) => git(r.remote, 'rev-parse', b);
  t.gh.issue(12, 1);
  await t.link(r.folder, { check: CHECK }, github);
  const job = await t.approved(12);
  const write = (name: string, text: string) => writeFileSync(join(job.cwd, name), text);
  /** The commits of his branch on GitHub. */
  const there = () => git(r.remote, 'log', '--format=%s', 'main..ballpark/issue-12').split('\n');
  const branches = () => git(r.remote, 'for-each-ref', '--format=%(refname:short)').split('\n');
  const posts = () => t.gh.asked.filter((a) => a.method === 'POST');
  return { t, ...r, job, write, there, branches, posts };
}

describe('a solved issue', () => {
  it('becomes one pull request, and more work on it a second commit; nothing after it is merged', async () => {
    const { t, folder, remote, job, write, there, branches, posts } = await atWork();
    const mine = () => [git(folder, 'rev-parse', 'HEAD'), git(folder, 'status', '--porcelain', '-uall'),
      git(folder, 'for-each-ref', '--format=%(refname) %(objectname)').split('\n').filter((x) => !x.includes('ballpark/'))];
    const was = mine();
    write('main.txt', 'two\n');
    const path = join(homedir(), 'x', 'notes.txt');
    let j = await t.finish(12, { solved: true, summary: `Fixed ${join(job.cwd, 'main.txt')} with ${KEY}, see ${path}` });
    expect(j).toMatchObject({ out: { state: 'sent' }, pr: 101, check: { state: 'passed' } });
    expect((await t.state()).issues).toMatchObject([{ number: 12, pr: 101 }]);
    const { title, body, head, base } = posts()[0]!.body as Record<string, string>;
    expect({ title, head, base }).toEqual({ title: '#12 Issue 12', head: 'ballpark/issue-12', base: 'main' });
    expect(body).toMatch(/^Fixes #12\n\nFixed \.[\\/]main\.txt with •••/);
    expect(body).toContain(`Check passed: \`${CHECK}\``);
    expect(body).not.toContain(KEY);
    expect(body).not.toContain(homedir());
    expect(there()).toEqual(['#12 Issue 12']);
    expect(git(remote, 'show', 'ballpark/issue-12:main.txt')).toBe('two');

    const again = async (text: string) => { expect((await t.post(`/api/jobs/${job.id}/reply`, { text })).status).toBe(200); };
    await again('HANG');
    write('more.txt', 'more\n');
    j = await t.finish(12, SOLVED);
    expect(j).toMatchObject({ out: { state: 'sent' }, pr: 101 });
    expect(there()).toHaveLength(2);
    // His old report doesn't count for a new turn.
    await again('HANG');
    write('more.txt', 'even more\n');
    j = await t.finish(12);
    expect(j.out).toEqual({ state: 'kept', text: expect.stringContaining("didn't say") });
    t.gh.pulls[0]!.state = 'closed';
    t.gh.pulls[0]!.merged_at = '2026-12-30T10:00:00Z';
    await again('HANG');
    j = await t.finish(12, SOLVED);
    expect(j.out).toEqual({ state: 'kept', text: expect.stringContaining('#101 is already merged') });
    expect(there()).toHaveLength(2);
    expect(posts()).toHaveLength(1);
    expect(branches()).toEqual(['ballpark/issue-12', 'main']);
    expect(mine()).toEqual(was);
  });

  it('goes all the way by itself on the label of the owner, where that is turned on', async () => {
    const t = await setup(), { folder } = repo();
    t.gh.issue(12, 1);
    t.gh.answers['/graphql'] = { data: { viewer: { login: 'owner' }, repository: { issue: { createdAt: '2026-12-11T10:00:00Z', lastEditedAt: null, author: { login: 'owner' },
      timelineItems: { nodes: [{ createdAt: '2026-12-11T10:00:00Z', actor: { login: 'owner' }, label: { name: 'ballpark' } }] }, comments: { nodes: [] } } } } };
    await t.link(folder, { check: CHECK }, { pr: true, noPlan: true });
    const job = await t.until(async () => { const j = (await t.at())[12]; return !!j?.sessionId && j; }, 'at work');
    writeFileSync(join(job.cwd, 'main.txt'), 'two\n');
    expect(await t.finish(12, SOLVED)).toMatchObject({ out: { state: 'sent' }, pr: 101 });
  });

  it('nothing goes out when it is not solved, the check fails, nothing changed, or pull requests are off', async () => {
    const { t, folder, job, write, branches, posts } = await atWork();
    const turn = async (report: typeof SOLVED) => {
      expect((await t.post(`/api/jobs/${job.id}/reply`, { text: 'HANG' })).status).toBe(200);
      return (await t.finish(12, report)).out;
    };
    expect((await t.finish(12, SOLVED)).out).toEqual({ state: 'kept', text: expect.stringContaining('changed nothing') });
    write('main.txt', 'two\n');
    expect(await turn({ solved: false, summary: 'I could not find it.' })).toEqual({ state: 'kept', text: "He says the issue isn't solved." });
    write('bad.txt', '');
    expect(await turn(SOLVED)).toEqual({ state: 'kept', text: expect.stringContaining('check failed') });
    rmSync(join(job.cwd, 'bad.txt'));
    const p = (await t.state()).projects![0]!;
    await t.post('/api/projects', { ...p, folder, github: { repo: 'acme/shop' } });
    expect(await turn(SOLVED)).toBeUndefined();
    expect(posts()).toEqual([]);
    expect(branches()).toEqual(['main']);
  });

  it('before the plan is approved he can say it is not solved, but not that it is', async () => {
    const t = await setup(), { folder } = repo();
    t.gh.issue(12, 1);
    await t.link(folder, { check: CHECK }, { pr: true });
    const { id } = await t.until(async () => { const j = (await t.at())[12]; return !!j?.sessionId && j; }, 'at work');
    expect((await t.tool(id, 'report', SOLVED)).text).toContain("isn't approved yet");
    expect((await t.at())[12]!.report).toBeUndefined();
    expect(await t.tool(id, 'report', { solved: false, summary: 'no' })).toEqual({ text: 'ok' });
    const rules = JSON.parse(readFileSync(join(t.dir, 'jobs', id, 'settings.json'), 'utf8')).permissions.deny;
    expect(rules).toEqual(expect.arrayContaining(['Bash(gh:*)', 'PowerShell(gh:*)', 'Bash(git push:*)']));
    // Nor do his owner's mail, chat or GitHub connectors go along.
    expect(JSON.parse(readFileSync(join(t.dir, 'jobs', id, 'fake-argv.json'), 'utf8')).argv).toContain('--strict-mcp-config');
  });

  it('a refused push and a lost answer: Try again finishes the job once', async () => {
    const { t, remote, job, write, there } = await atWork();
    const hook = join(remote, 'hooks', 'update');
    writeFileSync(hook, '#!/bin/sh\necho "no entry today" >&2\nexit 1\n', { mode: 0o755 });
    write('main.txt', 'two\n');
    expect((await t.finish(12, SOLVED)).out).toEqual({ state: 'failed', text: expect.stringContaining('no entry today') });
    const retry = async () => {
      expect((await t.post(`/api/jobs/${job.id}/send`)).status).toBe(200);
      return t.until(async () => { const j = (await t.at())[12]!; return j.out?.state !== 'sending' && j; }, 'the end');
    };
    rmSync(hook);
    // What GitHub says to a key that can't read the repo's contents.
    t.gh.refuse = { message: 'Validation Failed', errors: [{ message: 'not all refs are readable' }] };
    expect((await retry()).out!.text).toMatch(/not all refs are readable.*Contents read/);
    t.gh.refuse = undefined;
    t.gh.lose = true;
    expect((await retry()).out).toEqual({ state: 'failed', text: "GitHub can't be reached" });
    expect(await retry()).toMatchObject({ out: { state: 'sent' }, pr: 101 });
    expect((await t.post(`/api/jobs/${job.id}/send`)).status).toBe(409);
    expect(there()).toEqual(['#12 Issue 12']);
    expect(t.gh.pulls).toHaveLength(1);
  });

  it('a restart halfway sends nothing by itself; Try again does, also after he was dismissed', async () => {
    const { t, job, write, there, branches, posts } = await atWork();
    write('main.txt', 'two\n');
    write('slow.txt', '');
    await t.tool(job.id, 'report', SOLVED);
    await t.until(async () => (await t.post(`/api/jobs/${job.id}/reply`, { text: 'go on' })).status === 200, 'the message');
    await t.until(async () => { const j = (await t.at())[12]!; return j.check?.state === 'running' && j.out?.state === 'sending'; }, 'the check');
    await t.s.close();
    const b = await setup({ dir: t.dir, gh: t.gh });
    await b.rounds();
    expect((await b.at())[12]).toMatchObject({ phase: 'finished', out: { state: 'failed', text: expect.stringContaining('stopped') } });
    expect(branches()).toEqual(['main']);
    rmSync(join(job.cwd, 'slow.txt'));
    expect((await b.post(`/api/jobs/${job.id}/dismiss`)).status).toBe(200);
    expect((await b.post(`/api/jobs/${job.id}/send`)).status).toBe(200);
    await b.until(async () => (await b.at())[12]!.pr === 101, 'the pull request');
    expect(there()).toEqual(['#12 Issue 12']);
    expect(posts()).toHaveLength(1);
  });

  it('only to the linked repo, and on a branch that is not taken there', async () => {
    const t = await setup(), { folder, remote } = repo(), other = repo();
    git(remote, 'branch', 'ballpark/issue-12', 'main');
    t.gh.issue(12, 1);
    await t.link(folder, { check: CHECK }, { pr: true });
    const job = await t.approved(12);
    expect(job.copy!.branch).toBe('ballpark/issue-12-2');
    writeFileSync(join(job.cwd, 'main.txt'), 'two\n');
    git(folder, 'remote', 'set-url', '--push', 'origin', other.remote.replace('acme', 'elsewhere').replace(/\\/g, '/'));
    expect((await t.finish(12, SOLVED)).out).toEqual({ state: 'failed', text: "the git remote origin doesn't push to acme/shop" });
    // The same owner and name on another host, alone or beside the right address: only the full address gives that away.
    const again = async () => {
      expect((await t.post(`/api/jobs/${job.id}/send`)).status).toBe(200);
      return t.until(async () => { const j = (await t.at())[12]!; return j.out?.state !== 'sending' && j; }, 'the end');
    };
    const pushTo = (...args: string[]) => git(folder, 'remote', 'set-url', ...args.map((x) => x.replace(/\\/g, '/')));
    const refused = { state: 'failed', text: expect.stringContaining('pushes to another address') };
    pushTo('--push', 'origin', other.remote);
    expect((await again()).out).toEqual(refused);
    pushTo('--push', 'origin', remote);
    pushTo('--add', '--push', 'origin', 'https://elsewhere.example/x');
    expect((await again()).out).toEqual(refused);
    expect(git(other.remote, 'for-each-ref', '--format=%(refname:short)')).toBe('main');
    expect(git(remote, 'for-each-ref', '--format=%(refname:short)').split('\n')).toEqual(['ballpark/issue-12', 'main']);
    git(folder, 'config', '--unset-all', 'remote.origin.pushurl');
    expect(await again()).toMatchObject({ out: { state: 'sent' }, pr: 101 });
  });
});

describe('text for GitHub', () => {
  it('has no paths of this computer, however they are written', () => {
    const text = (s: string) => forGitHub(s, 'C:\\Users\\Ann Lee\\ballpark-copies\\shop-1a2b3c', ['C:\\Users\\Ann Lee', 'D:\\work\\shop']);
    expect(text('see C:\\Users\\Ann Lee\\ballpark-copies\\shop-1a2b3c\\src\\cart.ts and /c/users/ann lee/ballpark-copies/shop-1a2b3c/a.ts')).toBe('see ./src\\cart.ts and ./a.ts');
    for (const p of ['C:\\Users\\Ann Lee\\x.txt', 'c:/users/ann lee/x.txt', '/c/Users/Ann Lee/x.txt', '/mnt/c/Users/Ann Lee/x.txt', 'C:\\\\Users\\\\Ann Lee\\\\x.txt', 'D:\\work\\shop\\a.ts', 'E:\\other\\b.ts']) {
      expect(text(`"${p}" is gone`)).toBe('"(a path on my computer)" is gone');
    }
    expect(forGitHub('in /home/ann/x.txt', '/home/ann/ballpark-copies/shop-1', ['/home/ann'])).toBe('in (a path on my computer)');
    expect(text('see https://github.com/acme/shop, src/cart.ts and 12:30')).toBe('see https://github.com/acme/shop, src/cart.ts and 12:30');
  });
});
