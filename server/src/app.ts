import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { describeRequest, loadRoster, otherSport, projectOf, redact, sameRepo, sportOf, withCallUps, WORDS } from '@bb/shared';
import type { BallparkState, DugoutItem, GitHubLink, HookEvent, Issue, Job, JobCopy, JobEvent, Play, Project, RosterEntry, RosterKind } from '@bb/shared';
import { Conversations } from './conversations';
import { applyHookEvent, applyJobEvent, freePlayers, freeSessions, initialState, isPlayerFree, refreshGoals, reseat, sweepStale } from './state';
import { rosterFile } from './config';
import { createGitInfo, type GitInfo } from './gitInfo';
import { GitHub } from './github/api';
import { planFirst } from './github/ownLabel';
import { sendWork, type Sent } from './github/pullRequest';
import { pushTarget, remotesOf } from './github/repo';
import { issueText, IssueWatch } from './github/watch';
import { feedLine } from './jobs/streamParse';
import { DEFAULT_CLAUDE_BIN, DEFAULT_MAX_JOBS, JobManager, LimitError } from './jobs/manager';
import { runCheck, type RunningCheck } from './jobs/check';
import { planCopy, removeCopy, repoOf, saveCopy, unsaved } from './jobs/copies';
import { DUGOUT_KINDS, Dugout, DugoutError, STOPPED } from './jobs/dugout';
import { folderHolder, localFolder } from './jobs/folders';
import type { LocalConfig } from './jobs/jobFiles';
import { loadState, saveState } from './persist';
import { sendStatic, staticPath } from './static';
import { listSessions, Terminals, type SessionInfo } from './terminals';
import { checkHeader, checkSecret, checkToken, createToken, hookSecret } from './token';

const MAX_BODY = 1024 * 1024;
const SWEEP_MS = 60_000;
const SAVE_DEBOUNCE_MS = 500;
const SAVE_RETRY_MS = 1000;

/** The Vite dev page (`npm run dev`); trusted only when this server does not serve the page itself. */
const DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];
const DEV_HOSTS = ['localhost:5173', '127.0.0.1:5173'];

class TooLarge extends Error {}

/** Dismissed jobs and closed terminals the page can bring back. */
const EARLIER_MAX = 50;

/**
 * What clients may see: the state without the server-side goal bookkeeping (prompt text, descriptions, tool targets). Of what is
 * over, only the latest, and only what a list needs: this goes out on every change.
 */
function clientState(s: BallparkState, extra: Pick<BallparkState, 'defaultCwd' | 'github' | 'sport' | 'notice'>): Omit<BallparkState, 'goalMemo'> {
  const { goalMemo: _memo, ...all } = s;
  const latest = <T extends { updatedAt: number }>(list: T[]) => new Set(list.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, EARLIER_MAX));
  // A copy can hold work that isn't saved, so its job always stays in sight.
  const over = s.jobs.filter((j) => j.phase === 'resting');
  const resting = new Set([...latest(over), ...over.filter((j) => j.copy)]);
  const terminals = Object.entries(s.terminals ?? {});
  const closed = latest(terminals.map(([, t]) => t).filter((t) => t.ended));
  return { ...all, ...extra,
    jobs: s.jobs.filter((j) => j.phase !== 'resting' || resting.has(j)).map((j) => (resting.has(j) ? { ...j, feed: [], dugout: [], result: undefined } : j)),
    terminals: Object.fromEntries(terminals.filter(([, t]) => !t.ended || closed.has(t))) };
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
  try { v = JSON.parse(await readBody(req) || '{}'); } catch (e) {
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

export interface ServerOpts { stateFile: string; roster: RosterEntry[]; /** Which roster that is, and with it the sport; default baseball. */ kind?: RosterKind; port: number; dataDir?: string;
  /** Job options (tests); default to env `BALLPARK_CLAUDE` / `BALLPARK_MAX_JOBS` and the built mcp/dist. */
  claudeBin?: string; maxJobs?: number; mcpScript?: string; permissionMode?: string;
  /** Where GitHub is (tests: a stand-in). */
  githubApi?: string;
  /** How often it is asked for issues (ms), default one minute. */
  issuesMs?: number;
  /** Long-poll period of the MCP `wait` route (ms), default 25 s. */
  waitMs?: number;
  /** Machine-local safety rules and default working folder, from `ballpark.local.json`. */
  config?: LocalConfig;
  /** Built client folder (`client/dist`) to serve on this port (`npm start`); unset in dev, where Vite serves it. */
  clientDir?: string;
  /** Where jobs' own copies go; default `ballpark-copies` in the home folder. */
  copiesDir?: string;
  /** How the page stops the app. */
  quit?: () => void;
  /** Terminal sessions (tests): see `Terminals`. */
  cardDelayMs?: number; checkMs?: number; sessions?: () => Promise<SessionInfo[]>;
  /** Branch lookup for goal tickets (tests); defaults to real `git`. */
  gitInfo?: (onChange: () => void) => GitInfo }

export async function createServer(
  opts: ServerOpts,
): Promise<{ close(): Promise<void>; port: number; token: string; jobs: JobManager; killAllSync(): void }> {
  const dataDir = opts.dataDir ?? dirname(opts.stateFile);
  // Made only once the port is ours, so a second start that can't listen leaves the running server's token alone.
  let token = '';
  try { mkdirSync(dirname(opts.stateFile), { recursive: true }); } catch { /* save will report */ }
  let lost = '', saveError = '';
  let state: BallparkState = loadState(opts.stateFile, opts.roster, (text) => { lost = text; console.error(text); });
  const github = new GitHub(join(dataDir, 'github-key'), opts.githubApi);
  const watch = new IssueWatch({ github, state: () => state, everyMs: opts.issuesMs, start: (p, i) => sendOut(p, i),
    update: (issues) => { state = { ...state, issues }; changed(); } });
  let kind = opts.kind ?? 'brewers2026';
  const extra = { defaultCwd: opts.config?.defaultCwd, get sport() { return sportOf(kind); },
    get notice() { return saveError || lost || undefined; },
    get github() { return { login: github.login, problems: watch.problems }; } };
  const clients = new Set<WebSocket>();
  let closed = false;
  let saveTimer: NodeJS.Timeout | undefined;

  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    const before = saveError;
    try { saveState(opts.stateFile, state); saveError = ''; } catch (e) {
      if (!before) console.error('save failed', e);
      saveError = `Changes can't be saved right now (${(e as Error).message}). The app keeps trying.`;
      if (!closed) saveTimer = setTimeout(save, SAVE_RETRY_MS);
    }
    if (saveError !== before) tell();
  };
  const tell = () => {
    const msg = JSON.stringify({ type: 'state', state: clientState(state, extra) });
    for (const c of clients) if (c.readyState === c.OPEN) c.send(msg);
  };
  const changed = () => {
    tell();
    // Not restarted by the next change: with players at work there is always one.
    saveTimer ??= setTimeout(save, SAVE_DEBOUNCE_MS);
  };

  // Branch lookups never block /hook: branchOf answers from cache, and a lookup that finds a new branch
  // refreshes the goals and re-broadcasts (the 204 has long been sent by then).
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

  // Every job change: state, then broadcast + save, then the dugout (which may answer items that are still open).
  let jobs: JobManager | undefined;
  const dugout = new Dugout({ state: () => state, emit: (ev) => onJobEvent(ev), waitMs: opts.waitMs });
  const talk = new Conversations(dataDir);
  /** Keeps what a job and the owner say to each other; permissions are left out. */
  function noteTalk(ev: JobEvent): void {
    if (ev.type === 'created') { talk.add(ev.job.sessionId, 'owner', ev.job.task); return; }
    const job = state.jobs.find((j) => j.id === ev.id);
    if (!job) return;
    if (ev.type === 'session' && !job.sessionId) talk.add(ev.sessionId, 'owner', job.issue ? 'From GitHub: ' + job.task : job.task);
    if (ev.type === 'finished') talk.add(job.sessionId, 'player', ev.result);
    if (ev.type === 'answered' && ev.answer !== STOPPED) {
      const item = job.dugout.find((d) => d.id === ev.itemId);
      if (!item || item.kind === 'permission') return;
      talk.add(job.sessionId, 'player', item.text);
      talk.add(job.sessionId, 'owner', ev.answer);
    }
  }
  const checks = new Map<string, RunningCheck>();
  function stopCheck(id: string, sync = false): void {
    checks.get(id)?.kill(sync);
    checks.delete(id);
  }
  /** Runs the project's check after a turn of an editing job. */
  function startCheck(id: string): void {
    const job = state.jobs.find((j) => j.id === id);
    const project = job?.play === 'free' && projectOf(state.projects, job);
    if (!project || !project.check) return;
    stopCheck(id);
    // Started for a folder inside the project: the check still belongs in the project's own folder.
    const run = runCheck(project.check, job!.projectId ? job!.cwd : project.folder);
    checks.set(id, run);
    onJobEvent({ type: 'check', id, check: { state: 'running' } });
    void run.done.then(({ passed, output }) => {
      if (checks.get(id) !== run) return;
      checks.delete(id);
      onJobEvent({ type: 'check', id, check: { state: passed ? 'passed' : 'failed', output } });
      if (state.jobs.find((j) => j.id === id)?.out?.state !== 'sending') return;
      if (passed) void ship(id); else onJobEvent({ type: 'out', id, out: { state: 'kept', text: "The check failed, so nothing went out." } });
    });
  }
  /** What becomes of a finished turn's work for an issue, as its project is set now. Unset: it stays in his copy, as with any job. */
  function wayOut(job: Job): Job['out'] {
    if (job.report?.solved === false) return { state: 'kept', text: "He says the issue isn't solved." };
    const p = projectOf(state.projects, job);
    if (!job.issue || !p?.check || !p.github?.pr || !sameRepo(p.github.repo, job.issue.repo)) return undefined;
    return job.report ? { state: 'sending' } : { state: 'kept', text: "He didn't say whether the issue is solved, so nothing went out. Reply to ask him." };
  }
  /** After a passed check: his work goes to GitHub. */
  async function ship(id: string): Promise<void> {
    let end: Sent;
    try {
      end = await alone(id, () => {
        const job = state.jobs.find((j) => j.id === id)!;
        if (wayOut(job)?.state !== 'sending') throw new Error('pull requests are off for this project now');
        return sendWork(github, job, projectOf(state.projects, job)!, dataDir, () => {
          if (closed) throw new Error('the app stopped');
          if (state.jobs.find((j) => j.id === id)?.out?.state !== 'sending') throw new Error('he went back to work');
        });
      });
    } catch (e) { end = { out: { state: 'failed', text: redact((e as Error).message) } }; }
    // The next start finds it halfway, and it may already have this state file.
    if (closed) return;
    onJobEvent({ type: 'out', id, ...end });
    save();
  }
  function onJobEvent(ev: JobEvent): void {
    noteTalk(ev);
    if (['working', 'resumed', 'dismissed'].includes(ev.type) && 'id' in ev) stopCheck(ev.id);
    state = applyJobEvent(state, ev, Date.now());
    changed();
    dugout.onJobEvent(ev);
    if (ev.type === 'finished') {
      const job = state.jobs.find((j) => j.id === ev.id), out = job && wayOut(job);
      if (out) onJobEvent({ type: 'out', id: ev.id, out });
      startCheck(ev.id);
    }
    if (['created', 'gone'].includes(ev.type)) save();
    // There may be room for the next issue.
    if (['finished', 'died', 'dismissed'].includes(ev.type) && 'id' in ev && state.jobs.some((j) => j.id === ev.id && j.issue)) watch.run();
  }

  const onHook = (ev: HookEvent) => {
    state = applyHookEvent(state, ev, Date.now(), { branchOf: git.branchOf });
    changed();
  };
  let terminals: Terminals | undefined;
  const claudeBin = opts.claudeBin ?? DEFAULT_CLAUDE_BIN;
  const sessions = opts.sessions ?? (() => listSessions(claudeBin));
  let secret = '';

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

  /** What git said, as a refusal. */
  const attempt = async <T>(p: Promise<T>): Promise<T> => {
    try { return await p; } catch (e) { throw e instanceof HttpError ? e : new HttpError(409, (e as Error).message); }
  };

  const copiesDir = opts.copiesDir ?? join(homedir(), 'ballpark-copies');
  /** Jobs whose copy or process is being changed: one thing at a time. */
  const busy = new Set<string>();
  const alone = async <T>(id: string, f: () => Promise<T>): Promise<T> => {
    if (busy.has(id)) throw new HttpError(409, 'one moment, the last thing is still running');
    busy.add(id);
    try { return await f(); } finally { busy.delete(id); }
  };

  const freePlayer = (): string => {
    const free = freePlayers(state);
    if (!free.length) throw new HttpError(409, 'every player is busy');
    return free[Math.floor(Math.random() * free.length)]!.id;
  };

  /** A session runs in one place at a time. Claude Code lists what is open, also a session it was opened with by hand. */
  const mustBeClosed = async (sid: string): Promise<void> => {
    let open: SessionInfo[];
    try { open = await sessions(); } catch { throw new HttpError(409, "Claude Code didn't say which sessions are open, so this one can't be continued now"); }
    // Our own process for it is in that list too; it can have started while we asked.
    if (state.jobs.some((j) => j.sessionId === sid && jobs?.isLive(j.id))) throw new HttpError(409, 'he is already at work');
    if (open.some((x) => x.sessionId === sid)) throw new HttpError(409, 'that session is still open in a terminal: close it there first');
  };

  /** Takes a closed terminal session off the field; returns the player it had. */
  const leaveTerminal = (sid: string): string | undefined => {
    const seat = state.assignments.find((a) => a.sessionId === sid)?.playerId;
    if (seat) { state = freeSessions(state, new Set([sid])); changed(); }
    return seat;
  };

  /** Starts a job's session again, with `text` as the next message. A dismissed job first gets a player and its folder back. */
  const restart = async (id: string, text?: string, approved = false): Promise<void> => {
    const sid = state.jobs.find((j) => j.id === id)?.sessionId;
    if (sid) await mustBeClosed(sid);
    const job = state.jobs.find((j) => j.id === id);
    if (!job) throw new HttpError(404, 'unknown job');
    // Unless the copy was never made: then that happens now.
    if (job.sessionId && !existsSync(job.cwd)) throw new HttpError(409, 'his folder is gone: ' + job.cwd);
    if (job.play === 'free' && folderHolder(state, job.cwd, id)) throw new HttpError(409, 'another player is still working in that folder');
    const seat = sid && leaveTerminal(sid);
    let playerId = job.playerId;
    if (!state.assignments.some((a) => a.sessionId === 'job:' + id)) {
      if (seat) playerId = seat;
      else if (!isPlayerFree(state, playerId)) playerId = freePlayer();
    }
    manage((m) => m.resume(id, text, playerId, approved));
    if (sid && state.terminals?.[sid]) terminals?.forget(sid);
  };

  /** A session that was closed in its terminal goes on as a Free task, with everything it knows. */
  const continueTerminal = async (sid: string, task: string, noPlan: boolean): Promise<Job> => {
    const same = () => state.jobs.find((j) => j.sessionId === sid);
    if (!same()) {
      if (!state.terminals?.[sid]?.cwd) throw new HttpError(404, 'unknown session');
      await mustBeClosed(sid);
    }
    const t = state.terminals?.[sid];
    if (same() || !t?.cwd) {
      const job = same();
      if (!job) throw new HttpError(404, 'unknown session');
      await restart(job.id, task);
      talk.add(sid, 'owner', task);
      return state.jobs.find((j) => j.id === job.id)!;
    }
    const cwd = folder(t.cwd);
    if (folderHolder(state, cwd)) throw new HttpError(409, 'another player is still working in that folder');
    const playerId = leaveTerminal(sid) ?? freePlayer();
    const job = manage((m) => m.start({ playerId, play: 'free', task, cwd, noPlan, sessionId: sid }));
    terminals?.forget(sid);
    return job;
  };

  /** A project's GitHub part, checked. */
  const link = async (p: Project, b: Record<string, unknown>): Promise<GitHubLink> => {
    const repo = str(b, 'repo').trim();
    if (!p.copies) throw new HttpError(400, 'to pick up issues, its jobs must be allowed to work in their own copy');
    const remotes = await remotesOf(p.folder), has = remotes.map((r) => r.repo), remote = remotes.find((r) => sameRepo(r.repo, repo))?.remote;
    if (!remote) {
      throw new HttpError(400, `${repo} is not a remote of that folder${has.length ? '. It has: ' + has.join(', ') : ''}`);
    }
    const other = state.projects?.find((x) => x.id !== p.id && x.github && sameRepo(x.github.repo, repo));
    if (other) throw new HttpError(409, `${repo} is already linked to the project ${other.name}`);
    if (!p.check && (b.noPlan === true || b.pr === true)) throw new HttpError(400, 'without a check command nothing would test the work, so the plan is always shown and no pull request is opened');
    return { repo, pushTo: await pushTarget(p.folder, remote), ...(b.noPlan === true ? { noPlan: true } : {}), ...(b.pr === true ? { pr: true } : {}), ...(b.paused === true ? { paused: true } : {}) };
  };

  /** Sends a player out for an issue, in a copy of the newest state on GitHub; false when there is no room for him now. */
  const sendOut = async (project: Project, issue: Issue): Promise<boolean> => {
    const first = await issueText(github, issue);
    const why = project.github!.noPlan && project.check ? await planFirst(github, issue) : '';
    const remote = (await remotesOf(project.folder)).find((r) => sameRepo(r.repo, issue.repo))?.remote;
    if (!remote) throw new Error(`${issue.repo} is no longer a remote of ${project.folder}`);
    const { copy, cwd } = await planCopy(project.name, project.folder, copiesDir, { number: issue.number, remote });
    // Unlinked or paused in the meantime.
    const now = state.projects?.find((p) => p.id === project.id)?.github;
    if (closed || !now || now.paused) return false;
    const free = why === undefined && now.noPlan;
    try {
      const job = manage((m) => m.start({ playerId: freePlayer(), play: 'free', task: `#${issue.number} ${issue.title}`.slice(0, 200), cwd, copy, setup: project.setup,
        projectId: project.id, ...(free ? { noPlan: true } : { locked: true }), issue: { repo: issue.repo, number: issue.number }, first }));
      if (why) onJobEvent({ type: 'feed', id: job.id, line: feedLine('The plan comes first: ' + why) });
      return true;
    } catch (e) {
      if (e instanceof HttpError && e.status === 409) return false;
      throw e;
    }
  };

  /** The job and MCP routes; false when the path is not one of them. */
  const jobRoutes = async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    const ok = (body: unknown = { ok: true }) => send(res, 200, JSON.stringify(body));
    if (req.method === 'POST' && path === '/api/jobs') {
      const b = await readJson(req, res);
      const task = str(b, 'task');
      if (b.sessionId !== undefined) { ok(await continueTerminal(str(b, 'sessionId'), task, b.plan === false)); return true; }
      const project = b.projectId === undefined ? undefined : state.projects?.find((p) => p.id === b.projectId);
      if (b.projectId !== undefined && !project) throw new HttpError(404, 'unknown project');
      let cwd = folder(project?.folder ?? str(b, 'cwd'));
      const play = b.play as Play;
      if (!PLAYS.includes(play)) throw new HttpError(400, 'bad play');
      let copy: JobCopy | undefined;
      if (b.copy === true) {
        if (!project?.copies || play !== 'free') throw new HttpError(400, 'only a Free task in a project that allows copies gets its own copy');
        ({ copy, cwd } = await attempt(planCopy(project.name, project.folder, copiesDir)));
      }
      const playerId = b.playerId === undefined ? freePlayer() : str(b, 'playerId');
      // Checked before spawning: a busy or unknown player never gets a process.
      if (!isPlayerFree(state, playerId)) throw new HttpError(409, 'player busy');
      if (play === 'free' && folderHolder(state, cwd)) {
        throw new HttpError(409, 'another player is still working in that folder' + (project?.copies ? ': give this one his own copy' : ''));
      }
      ok(manage((m) => m.start({ playerId, play, task, cwd, noPlan: b.plan === false, projectId: project?.id,
        ...(copy ? { copy, setup: project?.setup } : {}) })));
      return true;
    }
    if (req.method === 'POST' && path === '/api/sport') {
      const { sport } = await readJson(req, res), other = otherSport(kind);
      if (sport !== sportOf(kind)) {
        if (sport !== sportOf(other)) throw new HttpError(400, 'bad sport');
        const roster = withCallUps(loadRoster(other), sportOf(other));
        writeFileSync(rosterFile(dataDir), other);
        kind = other;
        state = { ...state, roster, assignments: reseat(state.assignments, roster) };
        process.title = WORDS[sportOf(kind)].title; // the window's title
        changed();
      }
      ok();
      return true;
    }
    if (req.method === 'POST' && path === '/api/quit' && opts.quit) {
      res.on('finish', opts.quit);
      ok();
      return true;
    }
    let m = /^\/api\/jobs\/([\w-]+)\/copy\/(save|remove)$/.exec(path);
    if (req.method === 'POST' && m) {
      const id = m[1]!;
      const b = await readJson(req, res);
      const job = state.jobs.find((j) => j.id === id);
      if (!job?.copy) throw new HttpError(404, 'that job has no copy');
      const { copy, task, phase } = job;
      ok(await alone(id, async () => {
        if (m![2] === 'save') {
          if (phase === 'working' || phase === 'waiting') throw new HttpError(409, 'player is still working');
          const commit = await attempt(saveCopy(copy, task.split('\n')[0]!.slice(0, 72)));
          if (commit) onJobEvent({ type: 'saved', id, commit });
          return { commit, branch: copy.branch };
        }
        if (phase !== 'resting') throw new HttpError(409, 'dismiss him first');
        const n = b.force === true || !existsSync(copy.root) ? 0 : await attempt(unsaved(copy));
        if (n) return { unsaved: n };
        await attempt(removeCopy(copy));
        onJobEvent({ type: 'gone', id });
        return { removed: true };
      }));
      return true;
    }
    if (req.method === 'POST' && path === '/api/github/key') {
      const key = String((await readJson(req, res)).key ?? '').trim();
      if (key && !/^[\w-]{20,400}$/.test(key)) throw new HttpError(400, "that doesn't look like a GitHub key");
      if (key) await attempt(github.setKey(key)); else github.removeKey();
      changed();
      watch.run();
      ok();
      return true;
    }
    if (req.method === 'POST' && path === '/api/issues/again') {
      const b = await readJson(req, res);
      const issue = state.issues?.find((i) => i.repo === b.repo && i.number === b.number);
      if (!issue?.jobId) throw new HttpError(404, 'no such issue, or it is waiting already');
      if (state.jobs.some((j) => j.id === issue.jobId && j.phase !== 'resting')) throw new HttpError(409, 'dismiss its player first');
      const { jobId: _job, pr: _pr, ...rest } = issue;
      state = { ...state, issues: state.issues!.map((i) => (i === issue ? { ...rest, again: true } : i)) };
      changed();
      watch.run();
      ok();
      return true;
    }
    if (req.method === 'POST' && path === '/api/remotes') {
      ok({ repos: (await remotesOf(folder(str(await readJson(req, res), 'folder').trim()))).map((r) => r.repo) });
      return true;
    }
    m = /^\/api\/projects(?:\/([\w-]+)\/remove)?$/.exec(path);
    if (req.method === 'POST' && m) {
      const b = await readJson(req, res);
      const others = (id: unknown) => (state.projects ?? []).filter((p) => p.id !== id);
      let projects = others(m[1]);
      if (!m[1]) {
        const opt = (k: 'check' | 'setup') => (typeof b[k] === 'string' && b[k].trim() ? { [k]: b[k].trim() } : {});
        const p: Project = { id: typeof b.id === 'string' && state.projects?.some((x) => x.id === b.id) ? b.id : randomBytes(4).toString('hex'),
          name: str(b, 'name').trim().slice(0, 60), folder: folder(str(b, 'folder').trim()), ...opt('check'), ...opt('setup'), ...(b.copies === true ? { copies: true } : {}) };
        if (p.copies) await attempt(repoOf(p.folder, copiesDir));
        if (b.github) p.github = await link(p, b.github as Record<string, unknown>);
        projects = [...others(p.id), p].sort((x, y) => x.name.localeCompare(y.name));
      }
      state = { ...state, projects };
      changed();
      save();
      watch.run();
      ok();
      return true;
    }
    m = /^\/api\/jobs\/([\w-]+)\/send$/.exec(path);
    if (req.method === 'POST' && m) {
      const job = state.jobs.find((j) => j.id === m![1]);
      if (!job?.copy || job.out?.state !== 'failed') throw new HttpError(409, 'there is nothing to send again');
      if (!existsSync(job.copy.root)) throw new HttpError(409, 'his copy is gone');
      const out = wayOut(job);
      if (out?.state !== 'sending') throw new HttpError(409, 'pull requests are off for this project now');
      onJobEvent({ type: 'out', id: job.id, out });
      startCheck(job.id);
      ok();
      return true;
    }
    m = /^\/api\/jobs\/([\w-]+)\/(reply|resume|dismiss)$/.exec(path);
    if (req.method === 'POST' && m) {
      const id = m[1]!;
      const b = await readJson(req, res);
      if (m[2] === 'reply') {
        const text = str(b, 'text');
        if (busy.has(id)) throw new HttpError(409, 'one moment, the last thing is still running');
        if (jobs?.isLive(id)) manage((j) => j.talk(id, text)); else await alone(id, () => restart(id, text));
        talk.add(state.jobs.find((j) => j.id === id)?.sessionId, 'owner', text);
        onJobEvent({ type: 'feed', id, line: feedLine('You: ' + text) });
      } else if (m[2] === 'resume') await alone(id, () => restart(id));
      else {
        // A Dismiss for a result must not hit a player who is in the middle of a turn again; `stop` means it anyway.
        const phase = state.jobs.find((j) => j.id === id)?.phase;
        if (b.stop !== true && (phase === 'working' || phase === 'waiting')) throw new HttpError(409, 'player is still working');
        if (busy.has(id) && phase === 'finished') throw new HttpError(409, 'one moment, the last thing is still running');
        manage((j) => j.dismiss(id));
      }
      ok();
      return true;
    }
    m = /^\/api\/jobs\/([\w-]+)\/dugout\/([\w-]+)\/answer$/.exec(path);
    if (req.method === 'POST' && m) {
      const id = m[1]!;
      const itemId = m[2]!;
      const answer = str(await readJson(req, res), 'answer');
      await alone(id, async () => {
        const item = dugout.open(id, itemId, answer);
        const approved = item.kind === 'plan' && /^\s*approved\s*$/i.test(answer);
        const again = `You were restarted while you waited for an answer to this ${item.kind}:\n${item.text}\n\nThe answer:\n${answer}`;
        // After a restart nobody waits for the answer any more: the session starts again with it.
        if (!jobs?.isLive(id)) await restart(id, again, approved);
        dugout.answer(id, itemId, answer);
        if (approved && jobs?.isLive(id) && jobs.isLocked(id)) {
          save(); // the approval, before he gets the rules that go with it
          // His helpers end with him.
          for (const d of state.jobs.find((j) => j.id === id)!.dugout) if (d.answer === undefined) dugout.answer(id, d.id, STOPPED);
          manage((j) => j.unlock(id, again));
        }
      });
      ok();
      return true;
    }
    m = /^\/api\/mcp\/([\w-]+)\/report$/.exec(path);
    if (req.method === 'POST' && m) {
      const id = m[1]!;
      const b = await readJson(req, res);
      const report = { solved: b.solved === true, summary: str(b, 'summary').slice(0, 20_000) };
      if (!state.jobs.find((j) => j.id === id)?.issue) throw new HttpError(404, 'not a job for an issue');
      // Said, not refused: his tool takes a refusal for the end of the job.
      const no = typeof b.toolUseId === 'string' && jobs?.helperOf(id, b.toolUseId) ? 'Not recorded: only the player who leads the job reports.'
        : report.solved && jobs?.isLocked(id) ? "Not recorded: your plan isn't approved yet. Call submit_plan first." : '';
      if (!no) onJobEvent({ type: 'report', id, report });
      ok({ text: no || 'ok' });
      return true;
    }
    m = /^\/api\/mcp\/([\w-]+)\/(ask|step)$/.exec(path);
    if (req.method === 'POST' && m) {
      const b = await readJson(req, res);
      if (m[2] === 'step') { dugout.step(m[1]!, str(b, 'step')); ok(); return true; }
      const kind = b.kind as DugoutItem['kind'];
      if (!DUGOUT_KINDS.includes(kind)) throw new HttpError(400, 'bad kind');
      // A permission request comes with the tool's whole input: the owner sees all of what he allows.
      const text = kind === 'permission' ? describeRequest(str(b, 'tool'), (b.input ?? {}) as Record<string, unknown>) : str(b, 'text');
      const helper = typeof b.toolUseId === 'string' ? jobs?.helperOf(m[1]!, b.toolUseId) : undefined;
      ok({ itemId: dugout.ask(m[1]!, kind, text, helper) });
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

  /** The routes of terminal sessions; false when the path is not one of them. */
  const terminalRoutes = async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    if (!terminals) return false;
    if (req.method === 'POST' && path === '/hook/wait') {
      if (!checkHeader(req, 'x-ballpark-hook-secret', secret)) throw new HttpError(401, 'unauthorized');
      await terminals.hold(await readJson(req, res), res);
      return true;
    }
    const m = /^\/api\/terminals\/([\w-]+)\/(message|dismiss|conversation|asks\/([\w-]+))$/.exec(path);
    if (!m || req.method !== (m[2] === 'conversation' ? 'GET' : 'POST')) return false;
    const sid = m[1]!;
    if (m[2] === 'conversation') { send(res, 200, JSON.stringify(talk.read(sid))); return true; }
    const b = await readJson(req, res);
    if (m[3]) terminals.answer(sid, m[3], b);
    else if (m[2] === 'message') terminals.message(sid, str(b, 'text'));
    else terminals.dismiss(sid);
    send(res, 200, '{"ok":true}');
    return true;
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
        if (await jobRoutes(req, res, path) || await terminalRoutes(req, res, path)) return;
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
        // Claude Code puts tags around what the owner pasted.
        if (typeof ev.prompt === 'string') ev.prompt = ev.prompt.replace(/<\/?pasted_content\b[^>]*>/g, '').trim();
        onHook(ev);
        // Only the hook of a terminal session has the secret.
        const inTerminal = checkHeader(req, 'x-ballpark-hook-secret', secret);
        if (inTerminal) terminals?.onHook(ev);
        if (ev.hook_event_name === 'PostToolUse' && /^(Edit|Write|NotebookEdit)$/.test(ev.tool_name ?? '')) {
          const file = ev.tool_input?.file_path ?? ev.tool_input?.notebook_path;
          const sid = inTerminal ? ev.session_id : state.jobs.find((j) => j.id === ev.ballpark_job)?.sessionId;
          if (typeof file === 'string') talk.add(sid, 'file', file);
        }
        return send(res, 204);
      }
      if (req.method === 'GET' && path === '/state') {
        if (!checkToken(req, token)) return send(res, 401, '{"error":"unauthorized"}');
        return send(res, 200, JSON.stringify(clientState(state, extra)));
      }
      if (opts.clientDir && (req.method === 'GET' || req.method === 'HEAD')) {
        const file = staticPath(opts.clientDir, dataDir, path);
        if (file === 'bad') return send(res, 400, '{"error":"bad path"}');
        if (file) return sendStatic(res, file, { token: pageNavigation(req) ? token : undefined, sport: sportOf(kind) }, req.method === 'HEAD');
      }
      send(res, 404, '{"error":"not found"}');
    } catch (e) {
      console.error(`${req.method} ${(req.url ?? '').split('?')[0]} failed`, e);
      if (!res.headersSent) send(res, 500, '{"error":"something went wrong in the app: its window says what"}'); else res.destroy();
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
      ws.send(JSON.stringify({ type: 'state', state: clientState(state, extra) }));
    });
  });

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(opts.port, '127.0.0.1', () => resolve());
  });
  port = (http.address() as { port: number }).port;
  token = createToken(dataDir);
  secret = hookSecret(dataDir);
  terminals = new Terminals({ state: () => state, update: (s) => { state = s; changed(); }, event: onHook, save, talk, sessions,
    cardDelayMs: opts.cardDelayMs, checkMs: opts.checkMs, get sport() { return sportOf(kind); } });
  jobs = new JobManager({ dataDir, claudeBin, get sport() { return sportOf(kind); },
    maxJobs: opts.maxJobs ?? DEFAULT_MAX_JOBS, baseUrl: `http://127.0.0.1:${port}`, emit: onJobEvent,
    ...(opts.mcpScript ? { mcpScript: opts.mcpScript } : {}),
    ...(opts.config ? { config: opts.config } : {}),
    ...(opts.permissionMode ? { permissionMode: opts.permissionMode } : {}) });
  const manager = jobs;
  watch.run();
  const sweeper = setInterval(() => {
    const next = sweepStale(state, Date.now());
    if (next !== state) { state = next; changed(); }
  }, SWEEP_MS);

  return {
    port,
    token,
    jobs: manager,
    killAllSync() {
      for (const id of [...checks.keys()]) stopCheck(id, true);
      manager.killAllSync();
    },
    async close() {
      closed = true;
      clearInterval(sweeper);
      watch.close();
      dugout.close();
      terminals?.close();
      for (const id of [...checks.keys()]) stopCheck(id, true);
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
