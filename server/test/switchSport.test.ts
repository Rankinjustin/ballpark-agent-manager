// The switch between baseball and football while the app runs: nobody is lost, and nothing stops.
import { afterEach, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { cards, loadRoster, otherSport, ROSTERS, withCallUps, type BallparkState } from '@bb/shared';
import { createServer } from '../src/app';
import { chosenRoster } from '../src/config';

vi.setConfig({ testTimeout: 30_000 });
let srv: Awaited<ReturnType<typeof createServer>> | undefined;
afterEach(async () => { await srv?.close(); srv = undefined; });

it('with a terminal session, a running job, a question and a result: a switch and back keep them all, and the job goes on', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bb switch-'));
  srv = await createServer({ stateFile: join(dir, 'state.json'), dataDir: dir, roster: withCallUps(loadRoster('brewers2026')), kind: 'brewers2026', port: 0,
    claudeBin: `node ${resolve(__dirname, 'fixtures/fake-claude.mjs')}`, waitMs: 300 });
  const base = `http://127.0.0.1:${srv.port}`, headers = { 'x-ballpark-token': srv.token };
  const post = (path: string, body: object, h: Record<string, string> = headers) => fetch(base + path, { method: 'POST', headers: h, body: JSON.stringify(body) });
  const state = async (): Promise<BallparkState> => (await fetch(base + '/state', { headers })).json();
  const until = (what: (s: BallparkState) => boolean) => vi.waitFor(async () => { const s = await state(); expect(what(s)).toBe(true); return s; }, 10_000);
  const start = async (task: string) => (await (await post('/api/jobs', { play: 'research', task, cwd: dir })).json()).id as string;
  const phase = (s: BallparkState, id: string) => s.jobs.find((j) => j.id === id)!.phase;

  await post('/hook', { hook_event_name: 'SessionStart', session_id: 'term', cwd: dir });
  const [done, busy, asks] = [await start('look around'), await start('HANG'), await start('HANG too')];
  await until((s) => phase(s, done) === 'finished' && [busy, asks].every((id) => s.jobs.find((j) => j.id === id)!.sessionId));
  const secret = JSON.parse(readFileSync(join(dir, 'jobs', asks, 'job.json'), 'utf8')).secret as string;
  await post(`/api/mcp/${asks}/ask`, { kind: 'question', text: 'which one?' }, { 'x-ballpark-job-secret': secret });
  const proc = srv.jobs.procOf(busy)!, before = await state();
  /** Everything but the players. */
  const rest = (s: BallparkState) => [s.jobs, s.assignments.map(({ playerId: _, ...a }) => a), cards(s).map(({ playerId: _, ...c }) => c)];

  expect((await post('/api/sport', { sport: 'football' }, {})).status).toBe(401);
  expect((await post('/api/sport', { sport: 'football' }, { 'x-ballpark-job-secret': secret })).status).toBe(401);
  expect((await post('/api/sport', { sport: 'chess' })).status).toBe(400);
  expect(existsSync(join(dir, 'roster'))).toBe(false);

  for (const [sport, kind] of [['football', 'packers2026'], ['football', 'packers2026'], ['baseball', 'brewers2026'], ['football', 'packers2026']] as const) {
    expect((await post('/api/sport', { sport })).status).toBe(200);
    const s = await state(), players = s.assignments.map((a) => a.playerId);
    expect([s.sport, chosenRoster(dir)]).toEqual([sport, kind]);
    expect(rest(s)).toEqual(rest(before));
    expect(new Set(players).size).toBe(4);
    for (const id of players) expect(loadRoster(kind).some((r) => r.id === id), id).toBe(true);
    for (const c of cards(s)) expect(players).toContain(c.playerId);
  }

  expect(proc.exitCode ?? proc.signalCode).toBeNull(); // the same process, all the time
  expect((await post(`/api/jobs/${busy}/reply`, { text: 'enough' })).status).toBe(200);
  await until((s) => phase(s, busy) === 'finished' && s.jobs.find((j) => j.id === busy)!.result === 'done: enough');
  expect((await post(`/api/jobs/${done}/reply`, { text: 'and this' })).status).toBe(200);
  await until((s) => s.jobs.find((j) => j.id === done)!.result === 'done: and this');
  // Who comes next gets a player of the new team, and the words of its sport.
  const next = await start('one more'), s = await until((x) => phase(x, next) === 'finished');
  expect(s.assignments.find((a) => a.sessionId === 'job:' + next)!.playerId).toMatch(/^gb-/);
  expect(readFileSync(join(dir, 'jobs', next, 'play.md'), 'utf8')).toContain('at Lambeau Field');
});

it('real names go to real names, made-up ones to made-up ones', () => {
  expect(ROSTERS.map((k) => [k, otherSport(k)])).toEqual([['brewers2026', 'packers2026'], ['fictional', 'fictional-football'],
    ['packers2026', 'brewers2026'], ['fictional-football', 'fictional']]);
});
