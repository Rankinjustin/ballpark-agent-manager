// For the tests of GitHub issues: the real routes, real git repositories and the fake claude, against a stand-in for GitHub.
import { afterAll, afterEach, expect, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer as httpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadRoster } from '@bb/shared';
import type { BallparkState, Job } from '@bb/shared';
import { createServer } from '../../src/app';

vi.setConfig({ testTimeout: 40_000 });
const FAKE = resolve(__dirname, 'fake-claude.mjs');
export const KEY = 'github_pat_' + 'a1B2'.repeat(10);
export const temps: string[] = [];
export const temp = () => { temps.push(realpathSync.native(mkdtempSync(join(tmpdir(), 'bb gh-')))); return temps.at(-1)!; };
const open = new Set<{ close: () => unknown }>();
afterEach(async () => { for (const s of open) await s.close(); open.clear(); });
afterAll(async () => { for (const d of temps) await rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

export const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** A project's folder with one commit, and its remote `acme/shop`: a plain folder. */
export function repo(): { folder: string; remote: string } {
  const dir = temp(), folder = join(dir, 'work'), remote = join(dir, 'acme', 'shop.git');
  mkdirSync(folder);
  mkdirSync(remote, { recursive: true });
  git(remote, 'init', '-q', '--bare');
  git(remote, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  git(folder, 'init', '-q');
  for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['core.autocrlf', 'false']]) git(folder, 'config', k!, v!);
  writeFileSync(join(folder, 'main.txt'), 'one\n');
  // The project's check: bad.txt fails it, and it lasts as long as slow.txt is there.
  writeFileSync(join(folder, 'check.cjs'), "const { existsSync: is } = require('fs'); if (is('bad.txt')) process.exit(1); const t = setInterval(() => { if (!is('slow.txt')) clearInterval(t); }, 20);\n");
  git(folder, 'add', '-A');
  git(folder, 'commit', '-q', '-m', 'first');
  git(folder, 'remote', 'add', 'origin', remote.replace(/\\/g, '/'));
  git(folder, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  return { folder, remote };
}

/** A stand-in for GitHub: answers per path, and keeps what it was asked. */
export async function fakeGitHub() {
  const gh = { away: false, asked: [] as { method: string; path: string; auth?: string; body?: unknown }[],
    answers: { '/user': { login: 'owner' }, '/repos/acme/shop/issues': [] } as Record<string, unknown>, url: '',
    /** Pull requests. `lose`: the next one is made, but the answer gets lost. `sha`: what is on a branch there. */
    pulls: [] as { number: number; state: string; merged_at: string | null; title: string; body: string; base: string; head: { label: string; sha: string } }[],
    lose: false, refuse: undefined as object | undefined, sha: (_branch: string) => '',
    /** An open issue with the label. The fake claude stays at work on one with HANG in its text. */
    issue(number: number, day: number, body = 'HANG', more: object = {}) {
      const x = { number, title: `Issue ${number}`, body, user: { login: 'someone' }, created_at: `2026-12-${10 + day}T10:00:00Z`, ...more };
      (gh.answers['/repos/acme/shop/issues'] as object[]).push(x);
      gh.answers[`/repos/acme/shop/issues/${number}`] = x;
      gh.answers[`/repos/acme/shop/issues/${number}/comments`] = [];
    },
    /** Closed, or without its label. */
    drop(number: number) {
      gh.answers['/repos/acme/shop/issues'] = (gh.answers['/repos/acme/shop/issues'] as { number: number }[]).filter((x) => x.number !== number);
    } };
  const s: Server = httpServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; }).on('end', () => {
      const path = req.url!.split('?')[0]!;
      gh.asked.push({ method: req.method!, path: req.url!, auth: req.headers.authorization, ...(raw ? { body: JSON.parse(raw) } : {}) });
      if (gh.away) { req.socket.destroy(); return; }
      const key = req.headers.authorization === `Bearer ${KEY}`;
      const pull = /^\/repos\/acme\/shop\/pulls(?:\/(\d+))?$/.exec(path);
      if (pull && key && req.method === 'POST' && gh.refuse) { res.statusCode = 422; res.end(JSON.stringify(gh.refuse)); return; }
      if (pull && key && req.method === 'POST') {
        const { head, ...b } = JSON.parse(raw);
        gh.pulls.push({ number: 101 + gh.pulls.length, state: 'open', merged_at: null, ...b, head: { label: 'acme:' + head, sha: gh.sha(head) } });
        if (gh.lose) { gh.lose = false; req.socket.destroy(); return; }
      }
      const answer = gh.answers[path];
      const a = !pull ? typeof answer === 'function' ? answer(JSON.parse(raw)) : answer : pull[1] ? gh.pulls.find((p) => p.number === Number(pull[1])) : req.method === 'POST' ? gh.pulls.at(-1)
        : gh.pulls.filter((p) => p.head.label === new URL(req.url!, 'http://x').searchParams.get('head'));
      res.statusCode = !key ? 401 : a === undefined ? 404 : 200;
      res.end(JSON.stringify(!key ? { message: 'Bad credentials' } : a ?? { message: 'Not Found' }));
    });
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  gh.url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  open.add({ close: () => { s.closeAllConnections(); s.close(); } });
  return gh;
}

export async function setup(o: { dir?: string; gh?: Awaited<ReturnType<typeof fakeGitHub>> } = {}) {
  const dir = o.dir ?? temp(), gh = o.gh ?? await fakeGitHub();
  const s = await createServer({ stateFile: join(dir, 'state.json'), dataDir: dir, roster: loadRoster('fictional'), port: 0, claudeBin: `node ${FAKE}`,
    copiesDir: join(dir, 'copies'), githubApi: gh.url, issuesMs: 100 });
  open.add(s);
  const call = async (method: string, path: string, body?: object) => {
    const r = await fetch(`http://127.0.0.1:${s.port}${path}`, { method, headers: { 'x-ballpark-token': s.token }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : undefined };
  };
  const post = (path: string, body: object = {}) => call('POST', path, body);
  const state = async (): Promise<BallparkState> => (await call('GET', '/state')).body;
  /** The jobs for issues, by issue number. */
  const at = async () => Object.fromEntries((await state()).jobs.map((j) => [j.issue!.number, j])) as Record<number, Job>;
  const until = async <T>(f: () => Promise<T | false | undefined | null>, what: string): Promise<T> => {
    for (let i = 0; i < 600; i++) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); }
    throw new Error(`never: ${what} ${JSON.stringify((await state()).issues)} ${JSON.stringify((await state()).jobs)}`);
  };
  /** Enough time for a few looks at GitHub. */
  const rounds = async () => { const n = gh.asked.length; await until(async () => gh.asked.length > n + 3, 'more looks'); };
  const link = async (folder: string, more: object = {}, github: object = {}) => {
    expect((await post('/api/github/key', { key: KEY })).status).toBe(200);
    expect(await post('/api/projects', { name: 'Shop', folder, copies: true, ...more, github: { repo: 'acme/shop', ...github } })).toMatchObject({ status: 200 });
    return (await state()).projects!.find((p) => p.name === 'Shop')!.id;
  };
  /** What a player's ballpark tools send, with the secret of his job. */
  const tool = async (id: string, path: string, body: object) => {
    const { secret } = JSON.parse(readFileSync(join(dir, 'jobs', id, 'job.json'), 'utf8'));
    const r = await fetch(`http://127.0.0.1:${s.port}/api/mcp/${id}/${path}`, { method: 'POST', headers: { 'x-ballpark-job-secret': secret }, body: JSON.stringify(body) });
    return JSON.parse(await r.text());
  };
  /** Until the player on issue `n` is at work with an approved plan. */
  const approved = async (n: number) => {
    const { id } = await until(async () => { const j = (await at())[n]; return !!j?.sessionId && j; }, 'at work');
    const { itemId } = await tool(id, 'ask', { kind: 'plan', text: 'the plan: HANG' });
    expect((await post(`/api/jobs/${id}/dugout/${itemId}/answer`, { answer: 'approved' })).status).toBe(200);
    return (await at())[n]!;
  };
  /** Ends his turn, after a report if there is one, and waits for what becomes of his work. */
  const finish = async (n: number, report?: { solved: boolean; summary: string }) => {
    const { id } = (await at())[n]!;
    if (report) expect(await tool(id, 'report', report)).toEqual({ text: 'ok' });
    await until(async () => (await post(`/api/jobs/${id}/reply`, { text: 'go on' })).status === 200, 'the message');
    return until(async () => { const j = (await at())[n]!; return j.phase === 'finished' && j.check && j.check.state !== 'running' && j.out?.state !== 'sending' && j; }, 'the end of his turn');
  };
  return { s, dir, gh, post, state, at, until, rounds, link, tool, approved, finish };
}

