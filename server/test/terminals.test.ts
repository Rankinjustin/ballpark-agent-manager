// Sessions in a terminal: the real hook files against the real server. Claude Code's part (starting the hooks) is played here.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { cards, loadRoster, MAX_WAKES } from '@bb/shared';
import type { BallparkState } from '@bb/shared';
import { createServer } from '../src/app';
import { sweepStale } from '../src/state';
import type { SessionInfo } from '../src/terminals';

vi.setConfig({ testTimeout: 30_000 });
const HOOKS = resolve(__dirname, '../../hooks');
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|BALLPARK)/.test(k)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const srvs = new Set<Awaited<ReturnType<typeof createServer>>>();
const procs: ChildProcess[] = [];
afterEach(async () => {
  for (const p of procs.splice(0)) p.kill();
  for (const s of srvs) await s.close();
  srvs.clear();
});

async function until<T>(f: () => Promise<T> | T, what = f.toString()): Promise<NonNullable<T>> {
  for (let i = 0; i < 400; i++) { const v = await f(); if (v) return v as NonNullable<T>; await sleep(25); }
  throw new Error('never: ' + what);
}

/** Runs a hook file as Claude Code does in a terminal session. */
function hook(file: string, env: Record<string, string>, ev: object) {
  const p = spawn('node', [join(HOOKS, file)], { env: { ...clean, CLAUDE_CODE_ENTRYPOINT: 'cli', ...env } });
  procs.push(p);
  let out = '';
  let err = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (err += d));
  p.stdin.end(JSON.stringify(ev));
  const t = Date.now();
  return { p, done: new Promise<{ code: number | null; out: string; err: string; ms: number }>((r) => p.on('close', (code) => r({ code, out, err, ms: Date.now() - t }))) };
}

async function setup(o: { dir?: string; port?: number; cardDelayMs?: number; list?: SessionInfo[]; sessions?: () => Promise<SessionInfo[]> } = {}) {
  const dir = o.dir ?? mkdtempSync(join(tmpdir(), 'bb term-'));
  const s = await createServer({ stateFile: join(dir, 'state.json'), dataDir: dir, roster: loadRoster('fictional'), port: o.port ?? 0,
    cardDelayMs: o.cardDelayMs ?? 50, checkMs: 300, sessions: o.sessions ?? (async () => o.list ?? []), claudeBin: `node ${resolve(__dirname, 'fixtures/fake-claude.mjs')}` });
  srvs.add(s);
  const env = { BALLPARK_URL: `http://127.0.0.1:${s.port}`, BALLPARK_DATA: dir };
  const call = async (method: string, path: string, body?: object) => {
    const r = await fetch(env.BALLPARK_URL + path, { method, headers: { 'x-ballpark-token': s.token }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : undefined };
  };
  const state = async (): Promise<BallparkState> => (await call('GET', '/state')).body;
  /** One terminal session. */
  const session = (sid = randomUUID() as string) => {
    const base = { session_id: sid, cwd: '/work' };
    const term = async () => (await state()).terminals?.[sid];
    return {
      sid, term,
      watch: (ev: object) => hook('ballpark-hook.mjs', env, { ...base, ...ev }).done,
      types: (prompt: string, prompt_id = randomUUID()) => hook('ballpark-hook.mjs', env, { ...base, hook_event_name: 'UserPromptSubmit', prompt, prompt_id }).done,
      /** Ends a turn; resolves when the hook waits. */
      ends: async (reply: string, ev: object = {}, extra: Record<string, string> = {}) => {
        const before = (await term())?.turn;
        const h = hook('ballpark-wait.mjs', { ...env, ...extra }, { ...base, hook_event_name: 'Stop', last_assistant_message: reply, background_tasks: [], ...ev });
        await until(async () => { const t = await term(); return t && t.turn !== before && (t.waiting || t.queue.some((m) => m.sent)); }, 'the hook waits');
        return h;
      },
      asks: async (tool_name: string, tool_input: object, ev: object = {}) => {
        const n = (await term())?.asks.length ?? 0;
        const h = hook('ballpark-wait.mjs', env, { ...base, hook_event_name: 'PermissionRequest', tool_name, tool_input, ...ev });
        const ask = await until(async () => (await term())?.asks[n], 'the request is there');
        return { ...h, ask };
      },
      message: (text: string) => call('POST', `/api/terminals/${sid}/message`, { text }),
      answer: (id: string, body: object) => call('POST', `/api/terminals/${sid}/asks/${id}`, body),
      said: async () => ((await call('GET', `/api/terminals/${sid}/conversation`)).body as { who: string; text: string }[]).map((l) => `${l.who}: ${l.text}`),
      status: async (key = sid) => (await state()).assignments.find((a) => a.sessionId === key)?.status,
    };
  };
  return { s, dir, env, call, state, session, cards: async () => cards(await state()) };
}
const wakeOf = (err: string) => /ballpark message ([0-9a-f]{8})/.exec(err)![0];
/** The prompt Claude Code makes of a hook that woke the session. */
const notification = (err: string) => `<task-notification>\n<summary>${'x'.repeat(600)}</summary>\n${err}\n</task-notification>`;

describe('messages to a terminal session', () => {
  it('a reply gets its card after the delay; an answer wakes the session with it', async () => {
    const t = await setup({ cardDelayMs: 600 });
    const a = t.session();
    await a.types('please fix the scoreboard');
    const h = await a.ends('All fixed.');
    expect(await a.status()).toBe('done');
    expect(await t.cards()).toEqual([]);
    await until(async () => (await t.cards()).length);
    const player = (await t.state()).assignments[0]!.playerId;
    expect(await t.cards()).toMatchObject([{ kind: 'result', sessionId: a.sid, playerId: player, text: 'All fixed.' }]);

    expect((await a.message('now the "bases" & é')).status).toBe(200);
    expect(await t.cards()).toEqual([]);
    const r = await h.done;
    expect(r.code).toBe(2);
    expect(r.out).toBe('');
    expect(r.err).toContain('now the "bases" & é');
    // Handed over, but not there until the session shows it.
    expect((await a.term())!.queue).toMatchObject([{ text: 'now the "bases" & é', sent: expect.any(String) }]);
    await a.types(notification(r.err));
    expect(await a.term()).toMatchObject({ queue: [], wakes: 1 });
    expect(await a.status()).toBe('working');
    expect((await t.state()).assignments[0]!.label).toBe('please fix the scoreboard');
    expect(await a.said()).toEqual(['owner: please fix the scoreboard', 'player: All fixed.', 'owner: now the "bases" & é']);
  });

  it('typing in the terminal takes the card away and lets the hook go; Dismiss keeps it waiting', async () => {
    const t = await setup();
    const a = t.session();
    const h = await a.ends('Done. ' + 'long '.repeat(200));
    await until(async () => (await t.cards()).length);
    // The card has the start; the page gets the rest from the conversation.
    expect((await t.cards())[0]).toMatchObject({ cut: true, text: expect.stringMatching(/^Done\. long/) });
    expect((await a.said())[0]!.length).toBeGreaterThan(1000);
    expect((await t.call('POST', `/api/terminals/${a.sid}/dismiss`)).status).toBe(200);
    expect(await t.cards()).toEqual([]);
    expect((await a.term())!.waiting).toBe(true);
    await a.types('next thing');
    expect(await h.done).toMatchObject({ code: 0, out: '', err: '' });
    expect((await a.term())!.waiting).toBe(false);
  });

  it('a message sent while it works goes out after the turn, and again when the owner typed at the same moment', async () => {
    const t = await setup();
    const a = t.session();
    await a.types('a long job');
    await a.message('and this');
    await a.message('and that');
    const first = await (await a.ends('Turn 1.')).done;
    expect(first.err).toMatch(/and this\n\nand that/);
    await a.types('something else'); // not our message: it was lost in the middle of this turn
    const second = await (await a.ends('Turn 2.')).done;
    expect(second.err).toMatch(/and this\n\nand that/);
    // This time the event that proves it gets lost; the turn it started is proof enough.
    await a.ends('Turn 3.');
    expect((await a.term())!.queue).toEqual([]);
    expect((await a.said()).filter((l) => l === 'owner: and this')).toHaveLength(1);
  });

  it('after 8 in a row a message waits until the owner types there', async () => {
    const t = await setup();
    const a = t.session();
    for (let i = 1; i <= MAX_WAKES; i++) {
      const h = await a.ends(`Turn ${i}.`);
      await a.message(`message ${i}`);
      expect((await h.done).code).toBe(2);
    }
    const h = await a.ends('Turn 9.');
    await a.message('one too many');
    await sleep(200);
    expect(await a.term()).toMatchObject({ wakes: MAX_WAKES, waiting: true, queue: [{ text: 'one too many' }] });
    await a.types('hello');
    expect((await h.done).code).toBe(0);
    expect((await (await a.ends('Hello.')).done).err).toContain('one too many');
  });

  it('no card while a helper still works in the background: Claude goes on by itself', async () => {
    const t = await setup();
    const a = t.session();
    await a.ends('Started a helper.', { background_tasks: [{ type: 'subagent', status: 'running' }] });
    await sleep(200);
    expect(await t.cards()).toEqual([]);
    await a.types('<task-notification>\n<status>completed</status>');
    await a.types('<agent-message from="a1">\n[Subagent hand-back] ...');
    await a.ends('The helper is done.');
    await until(async () => (await t.cards()).length);
    expect((await t.cards()).map((c) => c.text)).toEqual(['The helper is done.']);
    // What Claude Code wrote itself is not the owner's line.
    expect(await a.said()).toEqual(['player: Started a helper.', 'player: The helper is done.']);
  });

  // Both hooks report the end of a turn, and either can be first.
  it.each(['waiting', 'watching'])('a command still runs in the background: he stays at work and his card says so (the %s hook first)', async (first) => {
    const sid = randomUUID();
    const t = await setup({ list: [{ sessionId: sid, status: 'busy' }] });
    const a = t.session(sid);
    const shell = { type: 'shell', status: 'running', description: 'Run all tests', command: 'npm test' };
    const tasks = { background_tasks: [{ id: 'b1', ...shell }, { id: 'b2', type: 'monitor', status: 'running', description: 'Watch the log' }, { id: 'b3', ...shell }] };
    const watching = () => a.watch({ hook_event_name: 'Stop', last_assistant_message: 'Started.', ...tasks });
    await a.types('run the tests');
    if (first === 'watching') await watching();
    await a.ends('Started.', tasks);
    if (first === 'waiting') await watching();
    await a.watch({ hook_event_name: 'Notification', notification_type: 'idle_prompt', message: 'Claude is waiting for your input' });
    expect((await t.state()).assignments[0]).toMatchObject({ status: 'working', lastActivity: 'Running: Run all tests (2×), Watch the log' });
    await until(async () => (await t.cards()).length);
    expect(await t.cards()).toMatchObject([{ kind: 'result', text: 'Started.', background: 'Run all tests (2×), Watch the log' }]);

    await a.types('<task-notification>\n<status>completed</status>');
    await a.ends('All passed.');
    await a.watch({ hook_event_name: 'Stop', background_tasks: [] });
    expect(await a.status()).toBe('done');
    await until(async () => (await t.cards())[0]?.text === 'All passed.');
    expect((await t.cards())[0]!.background).toBeUndefined();
  });

  it('a background command that the owner stops in the terminal: nothing says so, but Claude Code calls the session idle', async () => {
    const list: SessionInfo[] = [];
    const t = await setup({ list });
    const a = t.session();
    list.push({ sessionId: a.sid, status: 'busy' });
    await a.ends('Started.', { background_tasks: [{ type: 'shell', status: 'running', description: 'Dev server' }] });
    await until(async () => (await t.cards())[0]?.background);
    await sleep(4000); // longer than one check
    expect(await a.status()).toBe('working');
    list[0]!.status = 'idle';
    await until(async () => (await a.status()) === 'done');
    expect(await t.cards()).toMatchObject([{ kind: 'result', text: 'Started.' }]);
    expect((await t.cards())[0]!.background).toBeUndefined();
  });

  it('a window with a background command that closes while no hook waits there leaves the field', async () => {
    const list: SessionInfo[] = [];
    const t = await setup({ list });
    const a = t.session();
    list.push({ sessionId: a.sid, status: 'busy' });
    await a.watch({ hook_event_name: 'Stop', background_tasks: [{ type: 'shell', status: 'running', description: 'Dev server' }] });
    expect(await a.status()).toBe('working');
    list.pop();
    await until(async () => (await a.term())?.ended);
    expect(await a.status()).toBeUndefined();
  });
});

it('a terminal that was taken for closed is back as soon as it does something', async () => {
  const t = await setup();
  const a = t.session();
  await a.types('go on for hours');
  await a.watch({ hook_event_name: 'SessionEnd' });
  expect((await a.term())!.ended).toBe(true);
  await a.watch({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: 'x' } });
  expect((await a.term())!.ended).toBe(false);
});

it('text the owner pasted shows without the tags around it', async () => {
  const t = await setup();
  const a = t.session();
  await a.types('<pasted_content id="1a2b">\nThe scoreboard is stuck\n</pasted_content id="1a2b">');
  expect((await t.state()).assignments[0]!.label).toBe('The scoreboard is stuck');
  expect((await a.term())!.title).toBe('The scoreboard is stuck');
  expect(await a.said()).toEqual(['owner: The scoreboard is stuck']);
});

describe('permission prompts in a terminal', () => {
  it('allow and deny from the page; a helper is named; the whole command is shown', async () => {
    const t = await setup();
    const a = t.session();
    await a.types('clean up');
    const one = await a.asks('Bash', { command: 'rm -r build\n&& ls' });
    expect(await a.status()).toBe('waiting');
    expect(await t.cards()).toMatchObject([{ kind: 'permission', id: one.ask.id, text: 'Bash\ncommand:\nrm -r build\n&& ls' }]);
    expect((await a.answer(one.ask.id, { answer: 'allow' })).status).toBe(200);
    expect(JSON.parse((await one.done).out)).toEqual({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } });
    expect(await t.cards()).toEqual([]);
    expect(await a.status()).toBe('working');
    expect((await a.answer(one.ask.id, { answer: 'allow' })).status).toBe(404);

    await a.watch({ hook_event_name: 'SubagentStart', agent_id: 'x1', agent_type: 'Explore' });
    const two = await a.asks('Bash', { command: 'curl example.com' }, { agent_id: 'x1', agent_type: 'Explore' });
    const helper = (await t.state()).assignments.find((x) => x.parentSessionId === a.sid)!;
    expect(await t.cards()).toMatchObject([{ helper: true, playerId: helper.playerId, sessionId: a.sid }]);
    expect([await a.status(), await a.status(helper.sessionId)]).toEqual(['working', 'waiting']);
    await a.answer(two.ask.id, { answer: 'deny', message: 'not that site' });
    expect(JSON.parse((await two.done).out).hookSpecificOutput.decision).toEqual({ behavior: 'deny', message: 'not that site' });
    expect(await a.status(helper.sessionId)).toBe('working');
    const plan = await a.asks('ExitPlanMode', { plan: '1. Look\n2. Fix', planFilePath: '/x' });
    expect(plan.ask).toMatchObject({ kind: 'plan', text: '1. Look\n2. Fix' });
    await a.answer(plan.ask.id, { answer: 'allow' });
    expect(JSON.parse((await plan.done).out).hookSpecificOutput.decision).toEqual({ behavior: 'allow', updatedInput: { plan: '1. Look\n2. Fix', planFilePath: '/x' } });
  });

  it('a question is answered with its options, never with a bare allow', async () => {
    const t = await setup();
    const a = t.session();
    const questions = [{ question: 'Which color?', header: 'Color', multiSelect: false, options: [{ label: 'Red', description: 'r' }, { label: 'Blue', description: 'b' }] }];
    const q = await a.asks('AskUserQuestion', { questions });
    expect(await t.cards()).toMatchObject([{ kind: 'question', text: 'Which color?', questions: [{ options: [{ label: 'Red' }, { label: 'Blue' }] }] }]);
    expect((await a.answer(q.ask.id, { answer: 'allow' })).status).toBe(400);
    expect((await a.answer(q.ask.id, { answers: { 'Which color?': 'Blue' } })).status).toBe(200);
    expect(JSON.parse((await q.done).out).hookSpecificOutput.decision).toEqual({ behavior: 'allow',
      updatedInput: { questions, answers: { 'Which color?': 'Blue' } } });
  });

  it('what is too long to show can only be denied; masked secrets are pointed out', async () => {
    const t = await setup();
    const a = t.session();
    const big = await a.asks('Write', { file_path: '/work/a.txt', content: 'x '.repeat(600_000) });
    expect((await a.answer(big.ask.id, { answer: 'allow' })).status).toBe(409);
    expect((await a.answer(big.ask.id, { answer: 'deny' })).status).toBe(200);
    const masked = await a.asks('Bash', { command: 'TOKEN=abc123 deploy' });
    expect(masked.ask.text).toMatch(/TOKEN=•••[^]*look like secrets/);
  });

  it('an answer in the terminal clears the card', async () => {
    const list: SessionInfo[] = [];
    const t = await setup({ list });
    const a = t.session();
    // No: Claude Code ends the hook.
    const no = await a.asks('Bash', { command: 'one' });
    no.p.kill();
    await until(async () => (await t.cards()).length === 0);
    expect(await a.status()).toBe('idle');
    // Yes: the tool is done. Another call that finishes says nothing about this one.
    const yes = await a.asks('Bash', { command: 'two' });
    await a.watch({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'other' }, tool_use_id: 'u0' });
    expect(await t.cards()).toHaveLength(1);
    await a.watch({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'two' }, tool_use_id: 'u1' });
    expect(await yes.done).toMatchObject({ code: 0, out: '', err: '' });
    expect(await t.cards()).toEqual([]);
    // Yes to something slow: Claude Code says the session is busy. That says nothing about a helper's request.
    await a.asks('Bash', { command: 'helper' }, { agent_id: 'x1' });
    const slow = await a.asks('Bash', { command: 'slow' });
    list.push({ sessionId: a.sid, status: 'waiting' });
    await sleep(700);
    expect(await t.cards()).toHaveLength(2);
    list[0]!.status = 'busy';
    expect((await slow.done).code).toBe(0);
    await sleep(500);
    expect(await t.cards()).toMatchObject([{ helper: true }]);
  });
});

describe('the waiting hook stays out of the way', () => {
  const stop = { hook_event_name: 'Stop', session_id: randomUUID(), last_assistant_message: 'x', background_tasks: [] };

  it('leaves at once in a headless run, in a job, with the app off, and before the app ever ran', async () => {
    const t = await setup();
    const off = { ...t.env, BALLPARK_URL: 'http://127.0.0.1:1' };
    const runs = await Promise.all([
      hook('ballpark-wait.mjs', { ...t.env, CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' }, stop).done,
      hook('ballpark-wait.mjs', { ...t.env, CLAUDE_CODE_ENTRYPOINT: 'claude-vscode' }, stop).done,
      hook('ballpark-wait.mjs', { ...t.env, BALLPARK_JOB: 'j1' }, stop).done,
      hook('ballpark-wait.mjs', off, stop).done,
      hook('ballpark-wait.mjs', off, { ...stop, hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: {} }).done,
      hook('ballpark-wait.mjs', { ...t.env, BALLPARK_DATA: join(t.dir, 'nothing') }, stop).done,
    ]);
    for (const r of runs) { expect(r).toMatchObject({ code: 0, out: '', err: '' }); expect(r.ms).toBeLessThan(4000); }
    expect((await t.state()).terminals).toEqual({});
  });

  it('only a hook with the secret counts as a terminal session', async () => {
    const t = await setup();
    const other = mkdtempSync(join(tmpdir(), 'bb other-'));
    writeFileSync(join(other, 'hook-secret'), 'f'.repeat(64));
    expect(await hook('ballpark-wait.mjs', { ...t.env, BALLPARK_DATA: other }, stop).done).toMatchObject({ code: 0, out: '', err: '' });
    await hook('ballpark-hook.mjs', { ...t.env, BALLPARK_DATA: other }, { hook_event_name: 'UserPromptSubmit', session_id: stop.session_id, prompt: 'secret plan' }).done;
    expect((await t.state()).terminals).toEqual({});
    expect(existsSync(join(t.dir, 'conversations'))).toBe(false);
    expect((await t.state()).assignments).toHaveLength(1); // still seen, as before
    const bad = await fetch(t.env.BALLPARK_URL + '/hook/wait', { method: 'POST', headers: { 'x-ballpark-hook-secret':
      readFileSync(join(t.dir, 'hook-secret'), 'utf8') }, body: JSON.stringify({ ...stop, id: 'a', session_id: '../../evil' }) });
    expect(bad.status).toBe(400);
  });

  it('ends with its terminal, also when the window is just closed', async () => {
    const t = await setup();
    const sid = randomUUID();
    // A stand-in for claude: starts the hook and lives until it is killed.
    const js = `const p = require('child_process').spawn('node', [process.argv[1]], { stdio: ['pipe', 'ignore', 'ignore'] });
      p.stdin.end(process.argv[2]); console.log(p.pid); setInterval(() => {}, 1000);`;
    const claude = spawn('node', ['-e', js, join(HOOKS, 'ballpark-wait.mjs'), JSON.stringify({ ...stop, session_id: sid })],
      { env: { ...clean, CLAUDE_CODE_ENTRYPOINT: 'cli', ...t.env } });
    procs.push(claude);
    const pid = Number(await new Promise((r) => claude.stdout.once('data', (d) => r(String(d)))));
    await until(async () => (await t.state()).terminals?.[sid]?.waiting);
    claude.kill('SIGKILL');
    await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 'the hook ends');
    await until(async () => (await t.state()).terminals?.[sid]?.waiting === false);
  });

  it('comes back after a restart of the app: messages, requests and dismissed cards are as they were', async () => {
    const list: SessionInfo[] = [];
    const a = await setup();
    const idle = a.session();
    const gone = a.session();
    const busy = a.session();
    const h = await idle.ends('Ready.');
    // A crash right now would not lose or repeat anything.
    expect(JSON.parse(readFileSync(join(a.dir, 'state.json'), 'utf8')).terminals[idle.sid]).toMatchObject({ turn: expect.any(String), reply: { text: 'Ready.' } });
    await until(async () => (await a.cards()).length);
    await a.call('POST', `/api/terminals/${idle.sid}/dismiss`);
    const p = await gone.asks('Bash', { command: 'ls' });
    const typing = await busy.ends('Ready too.');
    await busy.types('off I go');
    await busy.message('for later');
    const again = await busy.ends('Turn 2.'); // gets the message
    await again.done;
    const last = await busy.ends('Turn 3.');
    srvs.delete(a.s);
    await a.s.close();
    list.push({ sessionId: idle.sid, status: 'idle' }, { sessionId: busy.sid, status: 'busy' }, { sessionId: gone.sid, status: 'waiting' });
    await sleep(300);

    const b = await setup({ dir: a.dir, port: a.s.port, list });
    const [i2, g2] = [b.session(idle.sid), b.session(gone.sid)];
    await until(async () => (await i2.term())?.waiting && (await g2.term())?.asks.length);
    expect((await b.cards()).filter((c) => c.sessionId !== busy.sid)).toMatchObject([{ kind: 'permission', id: p.ask.id }]);
    // The owner typed there while the app was off, so a message would land in the middle of a turn.
    expect((await last.done).code).toBe(0);
    await i2.message('still there?');
    expect((await h.done).err).toContain('still there?');
    await g2.answer(p.ask.id, { answer: 'allow' });
    expect(JSON.parse((await p.done).out).hookSpecificOutput.decision.behavior).toBe('allow');
    expect((await typing.done).code).toBe(0);
    expect(await i2.said()).toEqual(['player: Ready.']);
  });

  it('a closed terminal has no cards and takes no messages', async () => {
    const t = await setup();
    const a = t.session();
    const h = await a.ends('Bye.');
    await until(async () => (await t.cards()).length);
    await a.watch({ hook_event_name: 'SessionEnd' });
    expect((await h.done).code).toBe(0);
    expect(await t.cards()).toEqual([]);
    expect((await a.message('hello?')).status).toBe(409);
    expect((await t.call('POST', `/api/terminals/${randomUUID()}/message`, { text: 'x' })).status).toBe(404);
  });

  it('a session with a hook that waits stays on the field; a silent one leaves', async () => {
    const t = await setup();
    const [a, b] = [t.session(), t.session()];
    await a.ends('Waiting.');
    await b.types('work');
    const later = sweepStale(await t.state(), Date.now() + 60 * 60 * 1000);
    expect(later.assignments.map((x) => x.sessionId)).toEqual([a.sid]);
    expect(later.terminals![b.sid]!.ended).toBe(true);
  });
});

describe('a session moves between a terminal and the app', () => {
  it('goes on as a job once its terminal is closed, and back, as one conversation', async () => {
    const list: SessionInfo[] = [];
    const t = await setup({ list });
    const cwd = mkdtempSync(join(tmpdir(), 'bb work-'));
    const a = t.session();
    const go = (body: object = {}) => t.call('POST', '/api/jobs', { sessionId: a.sid, task: 'now the tests', ...body });
    expect((await go()).status).toBe(404);
    await a.watch({ hook_event_name: 'SessionStart', cwd });
    await a.types('fix the scoreboard');
    const file = join(cwd, 'src', 'board.ts');
    for (let i = 0; i < 2; i++) await a.watch({ hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: file }, cwd: join(cwd, 'src') });
    const h = await a.ends('Fixed.');
    list.push({ sessionId: a.sid, status: 'idle' });
    expect(await go()).toMatchObject({ status: 409, body: { error: expect.stringMatching(/still open in a terminal/) } });
    // The window is closed without a word: only Claude Code's list says so.
    list.length = 0;
    h.p.kill();
    await until(async () => (await a.term())?.ended);
    expect((await t.state()).assignments).toEqual([]);
    const two = await Promise.all([go({ plan: false }), go({ plan: false })]);
    expect(two.map((r) => r.status).sort()).toEqual([200, 409]);
    const job = two.find((r) => r.status === 200)!.body as { id: string };
    const s = await t.state();
    expect(s.assignments).toMatchObject([{ sessionId: 'job:' + job.id, cwd }]);
    expect(s.terminals).toEqual({});
    expect(JSON.parse(readFileSync(join(t.dir, 'jobs', job.id, 'job.json'), 'utf8'))).toMatchObject({ sessionId: a.sid, noPlan: true, cwd });
    const done = () => until(async () => (await t.state()).jobs[0]!.phase === 'finished');
    await done();
    const said = await a.said();
    expect(said.slice(0, 4)).toEqual([`file: ${file}`, 'owner: fix the scoreboard', 'player: Fixed.', 'owner: now the tests']);
    expect(said).toHaveLength(5);

    // Back in a terminal: the job can't be called back until that is closed, and stays the same job.
    await t.call('POST', `/api/jobs/${job.id}/dismiss`);
    await a.watch({ hook_event_name: 'SessionStart', cwd });
    await a.types('typed in the terminal');
    list.push({ sessionId: a.sid, status: 'idle' });
    const back = () => t.call('POST', `/api/jobs/${job.id}/reply`, { text: 'and the docs' });
    expect(await back()).toMatchObject({ status: 409 });
    list.length = 0;
    expect(await back()).toMatchObject({ status: 200 });
    expect((await t.state()).assignments).toHaveLength(1);
    await done();
    await t.call('POST', `/api/jobs/${job.id}/dismiss`);
    expect((await go()).body.id).toBe(job.id);
    expect((await t.state()).jobs).toHaveLength(1);
  });

  it('keeps a message that never got there, and refuses when Claude Code gives no list', async () => {
    const t = await setup({ sessions: () => Promise.reject(new Error('no such command')) });
    const a = t.session();
    await a.types('long work');
    await a.message('one more thing');
    await a.watch({ hook_event_name: 'SessionEnd' });
    const closed = await until(async () => { const x = await a.term(); return x?.ended && x; });
    expect(closed).toMatchObject({ title: 'long work', cwd: '/work', queue: [{ text: 'one more thing' }] });
    expect(await t.call('POST', '/api/jobs', { sessionId: a.sid, task: 'one more thing' })).toMatchObject({ status: 409 });
    expect((await a.term())!.queue).toHaveLength(1);
  });

  it('sends the page only the latest finished work, without its details', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bb term-'));
    const jobs = Array.from({ length: 60 }, (_, i) => ({ id: 'j' + i, playerId: 'x', play: 'free', task: 't', cwd: '/w', sessionId: 's' + i, phase: 'resting',
      feed: ['line'], dugout: [], result: 'long', startedAt: 0, updatedAt: i }));
    writeFileSync(join(dir, 'state.json'), JSON.stringify({ roster: [], assignments: [], unassigned: [], jobs }));
    const sent = (await (await setup({ dir })).state()).jobs;
    expect(sent.map((j) => j.id)).toEqual(jobs.slice(10).map((j) => j.id));
    expect(sent[0]).toMatchObject({ feed: [], task: 't' });
    expect(sent[0]!.result).toBeUndefined();
  });
});
