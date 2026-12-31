// The real page against the real app: clicks and typing on one side, what a job or a terminal session gets on the other. There is no 3D
// here, as in a browser without graphics, so the players themselves aren't tested.
import { jsdom } from './dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import WebSocket from 'ws';
import type { BallparkState } from '@bb/shared';

vi.setConfig({ testTimeout: 40_000 });
configure({ asyncUtilTimeout: 10_000 });
const ROOT = resolve(__dirname, '../..');
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|BALLPARK)/.test(k)));
const plainFetch = globalThis.fetch;
const exited = (p: ChildProcess) => new Promise<void>((r) => { if (p.exitCode !== null) r(); else p.on('exit', () => r()); });

let dir: string, app: ChildProcess, base: string, token: string;
let sockets: WebSocket[] = [];
const logged = vi.spyOn(console, 'error');

/** Starts the app. `saved`: what is in its data file. */
async function start(saved?: string) {
  if (saved) writeFileSync(join(dir, 'state.json'), saved);
  app = spawn('node', ['--import', 'tsx', 'test/fixtures/app.ts', dir], { cwd: join(ROOT, 'server'), env: clean, stdio: ['pipe', 'pipe', 'ignore'] });
  const line = await new Promise<string>((r, no) => { app.stdout!.once('data', (d) => r(String(d))); app.once('exit', () => no(new Error('the app did not start'))); });
  const said = JSON.parse(line) as { port: number; token: string };
  token = said.token;
  base = `http://127.0.0.1:${said.port}`;
}
const post = async (path: string, body: object, headers: Record<string, string> = { 'x-ballpark-token': token }) =>
  JSON.parse(await (await plainFetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) })).text());
const state = async (): Promise<BallparkState> => (await plainFetch(base + '/state', { headers: { 'x-ballpark-token': token } })).json();

function leavePage() {
  cleanup();
  for (const s of sockets.splice(0)) { s.onclose = null; s.close(); }
}
/** Loads the page as a browser does, also again: only the tab's own storage stays. */
async function openPage() {
  leavePage();
  vi.resetModules();
  jsdom.reconfigure({ url: base + '/' });
  Object.assign(window, { __BALLPARK_TOKEN__: token, __BALLPARK_SPORT__: (await state()).sport });
  const { App } = await import('../src/App'), { connectBallpark } = await import('../src/store');
  render(<App />);
  connectBallpark();
  await screen.findByRole('button', { name: 'New job' });
}

/** A job that asks for something with his ballpark tools. `answer`: what he gets. */
async function asks(kind: 'plan' | 'question', text: string) {
  const { id } = await post('/api/jobs', { play: 'research', task: 'HANG', cwd: dir });
  const secret = { 'x-ballpark-job-secret': JSON.parse(readFileSync(join(dir, 'jobs', id, 'job.json'), 'utf8')).secret as string };
  const { itemId } = await post(`/api/mcp/${id}/ask`, { kind, text }, secret);
  return { answer: async () => (await (await plainFetch(`${base}/api/mcp/${id}/wait/${itemId}`, { headers: secret })).json()).answer as string };
}
/** A terminal session's permission prompt, through the real hook. Resolves with what Claude Code hears. */
function prompt(tool_name: string, tool_input: object): Promise<unknown> {
  const p = spawn('node', [join(ROOT, 'hooks/ballpark-wait.mjs')], { env: { ...clean, CLAUDE_CODE_ENTRYPOINT: 'cli', BALLPARK_URL: base, BALLPARK_DATA: dir } });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stdin.end(JSON.stringify({ session_id: randomUUID(), cwd: dir, hook_event_name: 'PermissionRequest', tool_name, tool_input }));
  return exited(p).then(() => JSON.parse(out).hookSpecificOutput.decision);
}

const card = (kind: string) => screen.findByRole('article', { name: new RegExp(`^${kind}: `) });
const button = (name: string, where: HTMLElement = document.body) => within(where).getByRole<HTMLButtonElement>('button', { name });
const box = (name: string, where: HTMLElement = document.body) => within(where).getByLabelText<HTMLTextAreaElement>(name, { selector: 'input, textarea' });
const type = (where: HTMLElement, value: string) => fireEvent.change(where, { target: { value } });
const noCards = () => waitFor(() => expect(screen.queryAllByRole('article')).toEqual([]));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bb page-'));
  logged.mockReset().mockImplementation(() => {});
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => plainFetch(new URL(path, location.href), init));
  // Not the one of jsdom: it can't live with vitest's globals.
  vi.stubGlobal('WebSocket', class extends WebSocket { constructor(url: string) { super(url, { origin: location.origin }); sockets.push(this); } });
  // Sizes, which jsdom doesn't have: with them the 3D view gets as far as asking for WebGL.
  vi.stubGlobal('ResizeObserver', class { constructor(private tell: () => void) {} observe() { this.tell(); } unobserve() {} disconnect() {} });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 800, height: 600, left: 0, top: 0, right: 800, bottom: 600, x: 0, y: 0 } as DOMRect);
});
afterEach(async () => {
  leavePage();
  sessionStorage.clear();
  app.stdin!.end();
  await exited(app);
  // Not rmSync: that one doesn't try again while a git of the app still stands in the folder.
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

it('without 3D the page says so, and a plan can be approved', async () => {
  await start();
  const job = await asks('plan', '1. Look 2. Fix');
  await openPage();
  expect((await screen.findByText(/^The 3D view can't start/)).getAttribute('role')).toBe('alert');
  expect(logged.mock.calls.flat().join()).toContain('WebGL');
  await screen.findByText(/^Live/);

  const plan = await card('Plan for approval');
  within(plan).getByText('1. Look 2. Fix');
  await waitFor(() => expect(document.title).toBe('(1) Brewers Ballpark'));
  // Approve wouldn't send what is typed, so it waits.
  type(box('Send feedback', plan), 'and the tests?');
  expect(button('Approve', plan).disabled).toBe(true);
  type(box('Send feedback', plan), '');
  fireEvent.click(button('Approve', plan));
  await noCards();
  expect(await job.answer()).toBe('approved');
  expect(document.title).toBe('Brewers Ballpark');
});

it('typed text stays through another panel, a reload and a switch of the sport, until it is sent', async () => {
  await start();
  const job = await asks('plan', 'the plan');
  await openPage();
  type(box('Send feedback', await card('Plan for approval')), 'first the tests');
  fireEvent.click(button('New job'));
  type(box('Task'), 'look at the prices');
  fireEvent.click(button('All work'));
  expect(screen.queryByLabelText('Task')).toBeNull();
  fireEvent.click(button('New job'));
  expect(box('Task').value).toBe('look at the prices');

  await openPage();
  expect(box('Send feedback', await card('Plan for approval')).value).toBe('first the tests');
  fireEvent.click(screen.getByRole('button', { name: /Football/ }));
  // The page loads again by itself; jsdom can't, and says so.
  await waitFor(() => expect(logged.mock.calls.flat().join()).toContain('navigation'));
  await openPage();
  const plan = await card('Plan for approval');
  await waitFor(() => expect(document.title).toBe('(1) Lambeau Field'));
  expect(box('Send feedback', plan).value).toBe('first the tests');
  fireEvent.click(button('Send feedback', plan));
  await noCards();
  expect(await job.answer()).toBe('first the tests');
  expect(Object.keys(sessionStorage).filter((k) => k.startsWith('draft:'))).toEqual(['draft:new-job']);
});

it('a job from the form: result, reply, breakdown, resume and dismiss', async () => {
  await start();
  await openPage();
  fireEvent.click(button('New job'));
  expect(button('Start').disabled).toBe(true);
  type(box('Task'), 'look around');
  type(box('Working folder'), dir);
  fireEvent.click(button('Start'));
  const result = await card('Finished');
  within(result).getByText('done: look around');
  expect(sessionStorage.getItem('draft:new-job')).toBeNull();

  type(box('Reply', result), 'now FAIL');
  expect(button('Dismiss', result).disabled).toBe(true);
  fireEvent.click(button('Reply', result));
  const broke = await card('Broke down');
  fireEvent.click(button('Resume', broke));
  await waitFor(() => expect(screen.queryByRole('article', { name: /^Broke down/ })).toBeNull());
  await waitFor(async () => expect((await state()).jobs[0]!.phase).not.toBe('broke'));
  fireEvent.click(button('Dismiss', await card('Finished')));
  await noCards();
  expect((await state()).jobs[0]!.phase).toBe('resting');
});

it('a terminal session hears what its card was answered: allow, deny and a picked answer', async () => {
  await start();
  await openPage();
  for (const [name, behavior] of [['Allow', 'allow'], ['Deny', 'deny']] as const) {
    const heard = prompt('Bash', { command: 'npm publish --token=$(rm -r build)' });
    const ask = await card('Permission');
    // What the shell would run is never masked.
    expect(ask.textContent).toContain('$(rm -r build)');
    fireEvent.click(button(name, ask));
    expect(await heard).toMatchObject({ behavior });
    await noCards();
  }
  const heard = prompt('AskUserQuestion', { questions: [{ question: 'Which color?', header: 'Color', multiSelect: false,
    options: [{ label: 'Red', description: 'r' }, { label: 'Blue', description: 'b' }] }] });
  const ask = await card('Question');
  expect(button('Answer', ask).disabled).toBe(true);
  fireEvent.click(within(ask).getByRole('radio', { name: /Blue/ }));
  fireEvent.click(button('Answer', ask));
  expect(await heard).toMatchObject({ behavior: 'allow', updatedInput: { answers: { 'Which color?': 'Blue' } } });
});

it('damaged data is told', async () => {
  await start('{"assignments":[');
  await openPage();
  expect((await screen.findByText(/couldn't be read/)).textContent).toContain('state.json.bad');
});

it('Enter in the box for the GitHub key saves the key, not the project', async () => {
  await start();
  await openPage();
  fireEvent.click(button('New job'));
  fireEvent.click(button('Add a project'));
  type(box('Name'), 'Shop');
  type(box('Folder'), dir);
  fireEvent.click(screen.getByLabelText('Jobs may work in their own copy'));
  fireEvent.click(screen.getByLabelText(/^Work on its GitHub issues/));
  type(box('GitHub key'), 'a-made-up-key-for-this-test');
  // False: the browser's own Enter, which would send the form, is off.
  expect(fireEvent.keyDown(box('GitHub key'), { key: 'Enter' })).toBe(false);
  await screen.findByText(/^GitHub key: saved, for owner/);
  expect(box('Name').value).toBe('Shop');
  expect((await state()).projects ?? []).toEqual([]);
  expect(JSON.stringify({ ...sessionStorage })).not.toContain('made-up');
});
