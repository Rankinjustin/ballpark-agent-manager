import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import type { BallparkState, DugoutItem, HookEvent, JobEvent, Play, RosterEntry, TeamGoal } from '@bb/shared';
import { applyHookEvent, applyJobEvent, initialState, isPlayerFree, refreshGoals, sweepStale } from './state';
import { createGitInfo, type GitInfo } from './gitInfo';
import { DEFAULT_CLAUDE_BIN, DEFAULT_MAX_JOBS, JobManager, LimitError } from './jobs/manager';
import { DUGOUT_KINDS, Dugout, DugoutError } from './jobs/dugout';
import { Team } from './team/team';
import { folderHolder, localFolder } from './team/rules';
import type { LocalConfig } from './jobs/jobFiles';
import { loadState, saveState } from './persist';
import { sendStatic, staticPath } from './static';
import { checkHeader, checkSecret, checkToken, createToken } from './token';

const MAX_BODY = 1024 * 1024;
const SWEEP_MS = 60_000;
const SAVE_DEBOUNCE_MS = 500;

/** The Vite dev page (`npm run dev`); trusted only when this server does not serve the page itself. */
const DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];
const DEV_HOSTS = ['localhost:5173', '127.0.0.1:5173'];

class TooLarge extends Error {}

/** What clients may see: the state without the server-side goal bookkeeping (prompt text, descriptions, tool targets). */
function clientState(s: BallparkState, defaultCwd?: string): Omit<BallparkState, 'goalMemo'> {
  const { goalMemo: _memo, ...rest } = s;
  return defaultCwd ? { ...rest, defaultCwd } : rest;
}

/** A request the route refuses; answered as `{"error": message}` with `status`. */
class HttpError extends Error {
  constructor(readonly status: number, msg: string) { super(msg); }
}

const PLAYS: Play[] = ['research', 'review', 'free'];

/**
 * True for a real browser page load (typed URL, bookmark, reload): `Sec-Fetch-Mode: navigate`,
 * `Sec-Fetch-Dest: document`, and `Sec-Fetch-Site` none or same-origin when sent. Only these get the token in
 * index.html. This stops casual and automated grabs (curl, scripts, a fetch from a job), not a determined local
 * process, which can send these headers itself or read `data/token`.
 */
function pageNavigation(req: IncomingMessage): boolean {
  const h = req.headers;
  const site = h['sec-fetch-site'];
  return h['sec-fetch-mode'] === 'navigate' && h['sec-fetch-dest'] === 'document'
    && (site === undefined || site === 'none' || site === 'same-origin');
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let over = false;
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      if (over) return; // drain the rest so the 413 can be delivered
      size += c.length;
      if (size > MAX_BODY) { over = true; parts.length = 0; reject(new TooLarge()); return; }
      parts.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}

function isHookEvent(v: unknown): v is HookEvent {
  const o = v as Record<string, unknown> | null;
  return !!o && typeof o === 'object'
    && typeof o.hook_event_name === 'string' && typeof o.session_id === 'string' && o.session_id !== '';
}

/** Reads a JSON object body; 400/413 as HttpError. */
async function readJson(req: IncomingMessage, res: ServerResponse): Promise<Record<string, unknown>> {
  let v: unknown;
  try { v = JSON.parse(await readBody(req)); } catch (e) {
    if (e instanceof TooLarge) { res.setHeader('connection', 'close'); throw new HttpError(413, 'body too large'); }
    throw new HttpError(400, 'bad body');
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'bad body');
  return v as Record<string, unknown>;
}

function str(body: Record<string, unknown>, key: string): string {
  const v = body[key];
  if (typeof v !== 'string' || v.trim() === '') throw new HttpError(400, `missing ${key}`);
  return v;
}

export interface ServerOpts { stateFile: string; roster: RosterEntry[]; port: number; dataDir?: string;
  /** Job options (tests); default to env `BALLPARK_CLAUDE` / `BALLPARK_MAX_JOBS` and the built mcp/dist. */
  claudeBin?: string; maxJobs?: number; mcpScript?: string; permissionMode?: string;
  /** Long-poll period of the MCP `wait` route (ms), default 25 s. */
  waitMs?: number;
  /** Time limit of a check command (tests), default 10 min. */
  checkMs?: number;
  /** Machine-local safety rules and default working folder, from `ballpark.local.json`. */
  config?: LocalConfig;
  /** Built client folder (`client/dist`) to serve on this port (`npm start`); unset in dev, where Vite serves it. */
  clientDir?: string;
  /** Branch lookup for goal tickets (tests); defaults to real `git`. */
  gitInfo?: (onChange: () => void) => GitInfo }

export async function createServer(
  opts: ServerOpts,
): Promise<{ close(): Promise<void>; port: number; token: string; jobs: JobManager; killAllSync(): void }> {
  const dataDir = opts.dataDir ?? dirname(opts.stateFile);
  // Made only once the port is ours, so a second start that can't listen leaves the running server's token alone.
  let token = '';
  try { mkdirSync(dirname(opts.stateFile), { recursive: true }); } catch { /* save will report */ }
  let state: BallparkState = loadState(opts.stateFile, opts.roster) ?? initialState(opts.roster);
  const clients = new Set<WebSocket>();
  let saveTimer: NodeJS.Timeout | undefined;

  const save = () => {
    try { saveState(opts.stateFile, state); } catch (e) { console.error('save failed', e); }
  };
  const changed = () => {
    const msg = JSON.stringify({ type: 'state', state: clientState(state, opts.config?.defaultCwd) });
    for (const c of clients) if (c.readyState === c.OPEN) c.send(msg);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_DEBOUNCE_MS);
  };

  // Branch lookups never block /hook: branchOf answers from cache, and a lookup that finds a new branch
  // refreshes the goals and re-broadcasts (the 204 has long been sent by then).
  let closed = false;
  const onBranch = () => {
    if (closed) return;
    const next = refreshGoals(state, git.branchOf);
    if (next !== state) { state = next; changed(); }
  };
  const git = opts.gitInfo ? opts.gitInfo(onBranch) : createGitInfo({ onChange: onBranch });

  let port = 0;
  // Blocks cross-site requests (Origin) and DNS rebinding (Host). Requests without Origin (the hook) pass.
  const devHosts = opts.clientDir ? [] : DEV_HOSTS;
  const devOrigins = opts.clientDir ? [] : DEV_ORIGINS;
  const allowed = (req: IncomingMessage): boolean => {
    const host = req.headers.host;
    if (host !== undefined && ![...devHosts, `127.0.0.1:${port}`, `localhost:${port}`].includes(host)) return false;
    const origin = req.headers.origin;
    if (origin === undefined) return true;
    return [...devOrigins, `http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(origin);
  };

  const send = (res: ServerResponse, code: number, body?: string) => {
    res.statusCode = code;
    if (body !== undefined) res.setHeader('content-type', 'application/json');
    res.end(body);
  };

  // Every job change: state, then broadcast + save, then the dugout (which may answer open items on `pulled`).
  let jobs: JobManager | undefined;
  const dugout = new Dugout({ state: () => state, emit: (ev) => onJobEvent(ev), waitMs: opts.waitMs });
  const team = new Team({ state: () => state, dugout, checkMs: opts.checkMs,
    setGoal: (goal: TeamGoal) => { state = { ...state, goal }; changed(); },
    jobs: () => { if (!jobs) throw new HttpError(503, 'starting up'); return jobs; } });
  function onJobEvent(ev: JobEvent): void {
    // The manager agent runs in the job runner too, but its events belong to the goal, not to a player.
    if (state.goal && 'id' in ev && ev.id === state.goal.managerId) { team.onManagerEvent(ev); return; }
    state = applyJobEvent(state, ev, Date.now());
    changed();
    dugout.onJobEvent(ev);
    if (jobs) team.onJobEvent(ev);
  }

  /** Runs a JobManager call; LimitError and "not running" are 409, an unknown job 404. */
  const manage = <T>(f: (m: JobManager) => T): T => {
    if (!jobs) throw new HttpError(503, 'starting up');
    try { return f(jobs); } catch (e) {
      if (e instanceof HttpError || e instanceof DugoutError) throw e;
      if (e instanceof LimitError) throw new HttpError(409, e.message);
      const msg = (e as Error).message;
      throw new HttpError(msg.startsWith('unknown job') ? 404 : 409, msg);
    }
  };

  const folder = (raw: string): string => {
    try { return localFolder(raw); } catch (e) { throw new HttpError(400, (e as Error).message); }
  };

  /** The job, goal and MCP routes; false when the path is not one of them. */
  const jobRoutes = async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    const ok = (body: unknown = { ok: true }) => send(res, 200, JSON.stringify(body));
    if (req.method === 'POST' && path === '/api/jobs') {
      const b = await readJson(req, res);
      const playerId = str(b, 'playerId');
      const task = str(b, 'task');
      const cwd = folder(str(b, 'cwd'));
      const play = b.play as Play;
      if (!PLAYS.includes(play)) throw new HttpError(400, 'bad play');
      // Checked before spawning: a busy or unknown player never gets a process.
      if (!isPlayerFree(state, playerId)) throw new HttpError(409, 'player busy');
      if (play === 'free' && folderHolder(state, cwd)) throw new HttpError(409, 'another player is still working in that folder');
      ok(manage((m) => m.start({ playerId, play, task, cwd })));
      return true;
    }
    if (req.method === 'POST' && path === '/api/goal') {
      const b = await readJson(req, res);
      const text = str(b, 'text');
      const cwd = folder(str(b, 'cwd'));
      ok(manage(() => team.start(text, cwd)));
      return true;
    }
    const act = /^\/api\/goal\/(approve|say|accept|back|stop|resume)$/.exec(path)?.[1];
    if (req.method === 'POST' && act) {
      const b = await readJson(req, res);
      manage(() => {
        if (act === 'approve') team.approve(b.version);
        else if (act === 'say') team.say(str(b, 'text'), b.note === undefined ? undefined : str(b, 'note'));
        else if (act === 'back') team.sendBack(str(b, 'feedback'));
        else team[act as 'accept' | 'stop' | 'resume']();
      });
      ok();
      return true;
    }
    const tool = /^\/api\/mcp\/([\w-]+)\/team\/(\w+)$/.exec(path);
    if (req.method === 'POST' && tool) {
      const b = await readJson(req, res);
      ok({ text: manage(() => team.tool(tool[1]!, tool[2]!, b)) });
      return true;
    }
    let m = /^\/api\/jobs\/([\w-]+)\/(talk|pull|resume|safe|out)$/.exec(path);
    if (req.method === 'POST' && m) {
      const id = m[1]!;
      const action = m[2]!;
      const b = action === 'talk' || action === 'out' ? await readJson(req, res) : {};
      if (action === 'talk') { const text = str(b, 'text'); manage((j) => j.talk(id, text)); }
      else if (action === 'out') { const fb = str(b, 'feedback'); manage((j) => j.out(id, fb)); }
      else if (action === 'pull') manage((j) => j.pull(id));
      else if (action === 'resume') manage((j) => j.resume(id));
      else manage((j) => j.safe(id));
      ok();
      return true;
    }
    m = /^\/api\/jobs\/([\w-]+)\/dugout\/([\w-]+)\/answer$/.exec(path);
    if (req.method === 'POST' && m) {
      const answer = str(await readJson(req, res), 'answer');
      dugout.answer(m[1]!, m[2]!, answer);
      ok();
      return true;
    }
    m = /^\/api\/mcp\/([\w-]+)\/(ask|step)$/.exec(path);
    if (req.method === 'POST' && m) {
      const b = await readJson(req, res);
      if (m[2] === 'step') { dugout.step(m[1]!, str(b, 'step')); ok(); return true; }
      const kind = b.kind as DugoutItem['kind'];
      if (!DUGOUT_KINDS.includes(kind)) throw new HttpError(400, 'bad kind');
      ok({ itemId: dugout.ask(m[1]!, kind, str(b, 'text')) });
      return true;
    }
    m = /^\/api\/mcp\/([\w-]+)\/wait\/([\w-]+)$/.exec(path);
    if (req.method === 'GET' && m) {
      const r = await dugout.wait(m[1]!, m[2]!, (drop) => res.on('close', drop));
      if (!res.destroyed) ok(r);
      return true;
    }
    return false;
  };

  const http = createHttpServer(async (req, res) => {
    try {
      const path = (req.url ?? '').split('?')[0] ?? '';
      if (!allowed(req)) return send(res, 403, '{"error":"forbidden"}');
      if (path === '/api' || path.startsWith('/api/')) {
        if (path.includes('%') || path.includes('..')) return send(res, 400, '{"error":"bad path"}');
        // /api/mcp/<job>/* takes only that job's own secret; every other /api route only the global token.
        const mcpJob = /^\/api\/mcp\/([\w-]+)\//.exec(path)?.[1];
        const authed = path.startsWith('/api/mcp/')
          ? mcpJob !== undefined && checkHeader(req, 'x-ballpark-job-secret', jobs?.secretOf(mcpJob))
          : checkToken(req, token);
        if (!authed) return send(res, 401, '{"error":"unauthorized"}');
      }
      try {
        if (await jobRoutes(req, res, path)) return;
      } catch (e) {
        if (e instanceof HttpError || e instanceof DugoutError) {
          return send(res, e.status, JSON.stringify({ error: e.message }));
        }
        throw e;
      }
      if (req.method === 'POST' && path === '/hook') {
        let ev: unknown;
        try { ev = JSON.parse(await readBody(req)); } catch (e) {
          if (e instanceof TooLarge) res.setHeader('connection', 'close');
          return send(res, e instanceof TooLarge ? 413 : 400, '{"error":"bad body"}');
        }
        if (!isHookEvent(ev)) return send(res, 400, '{"error":"not a hook event"}');
        state = applyHookEvent(state, ev, Date.now(), { branchOf: git.branchOf });
        changed();
        return send(res, 204);
      }
      if (req.method === 'GET' && path === '/state') {
        if (!checkToken(req, token)) return send(res, 401, '{"error":"unauthorized"}');
        return send(res, 200, JSON.stringify(clientState(state, opts.config?.defaultCwd)));
      }
      if (opts.clientDir && (req.method === 'GET' || req.method === 'HEAD')) {
        const file = staticPath(opts.clientDir, dataDir, path);
        if (file === 'bad') return send(res, 400, '{"error":"bad path"}');
        if (file) return sendStatic(res, file, pageNavigation(req) ? token : undefined, req.method === 'HEAD');
      }
      send(res, 404, '{"error":"not found"}');
    } catch {
      if (!res.headersSent) send(res, 500, '{"error":"server error"}'); else res.destroy();
    }
  });

  const wss = new WebSocketServer({ noServer: true });
  http.on('upgrade', (req, socket, head) => {
    const [wsPath, query] = (req.url ?? '').split('?');
    if (wsPath !== '/ws') { socket.destroy(); return; }
    if (!allowed(req)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    // The feed carries the same state as /state, so it needs the token too; a browser WebSocket can't set headers.
    if (!checkSecret(new URLSearchParams(query ?? '').get('token') ?? undefined, token)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      clients.add(ws);
      ws.on('close', () => clients.delete(ws));
      ws.on('error', () => clients.delete(ws));
      ws.send(JSON.stringify({ type: 'state', state: clientState(state, opts.config?.defaultCwd) }));
    });
  });

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(opts.port, '127.0.0.1', () => resolve());
  });
  port = (http.address() as { port: number }).port;
  token = createToken(dataDir);
  jobs = new JobManager({ dataDir, claudeBin: opts.claudeBin ?? DEFAULT_CLAUDE_BIN,
    maxJobs: opts.maxJobs ?? DEFAULT_MAX_JOBS, baseUrl: `http://127.0.0.1:${port}`, emit: onJobEvent,
    ...(opts.mcpScript ? { mcpScript: opts.mcpScript } : {}),
    ...(opts.config ? { config: opts.config } : {}),
    ...(opts.permissionMode ? { permissionMode: opts.permissionMode } : {}) });
  const manager = jobs;
  const sweeper = setInterval(() => {
    const next = sweepStale(state, Date.now());
    if (next !== state) { state = next; changed(); }
    // A terminal session that left may have freed a player.
    team.startWaiting();
  }, SWEEP_MS);

  return {
    port,
    token,
    jobs: manager,
    killAllSync() { team.killChecks(true); manager.killAllSync(); },
    async close() {
      closed = true;
      clearInterval(sweeper);
      dugout.close();
      team.killChecks(true);
      manager.dispose();
      clearTimeout(saveTimer);
      save();
      for (const c of clients) c.terminate();
      wss.close();
      http.closeAllConnections();
      await new Promise<void>((r) => http.close(() => r()));
    },
  };
}
