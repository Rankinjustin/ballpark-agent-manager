import { describeActivity, describeGoal, GOAL_TOOLS, isMeaningfulPrompt, isNotification, isTestCommand, redact, testTarget } from '@bb/shared';
import type {
  Assignment, BallparkState, GoalMemo, GoalTool, HookEvent, Job, JobEvent, PlayerStatus, RosterEntry, Terminal,
} from '@bb/shared';

export type { JobEvent };

export const STALE_MS = 30 * 60 * 1000;
const FEED_MAX = 200;
export const TOMBSTONE_MS = 60 * 1000;

export function initialState(roster: RosterEntry[]): BallparkState {
  return { roster, assignments: [], unassigned: [], jobs: [] };
}

/** Injected effects: `rng` picks seats (default Math.random); `branchOf` is a synchronous, non-blocking cache lookup. */
export interface HookDeps { rng?: () => number; branchOf?: (cwd: string) => string | undefined }

const childKey = (sessionId: string, agentId: string) => `${sessionId}#${agentId}`;

/** Players nobody works with. With every regular taken, the next call-up: the real ones come before the made-up ones. */
export function freePlayers(s: Pick<BallparkState, 'roster' | 'assignments'>): RosterEntry[] {
  const taken = new Set(s.assignments.map((a) => a.playerId));
  const open = s.roster.filter((r) => !taken.has(r.id));
  const regulars = open.filter((r) => !r.callUp);
  return regulars.length ? regulars : open.slice(0, 1);
}

/** The sessions with this roster. A player who isn't on it hands his session to a free one, and it keeps its place in the list. */
export function reseat(saved: Assignment[], roster: RosterEntry[]): Assignment[] {
  const ids = new Set(roster.map((r) => r.id));
  let assignments = saved;
  for (const a of saved.filter((x) => !ids.has(x.playerId))) {
    const free = freePlayers({ roster, assignments }), to = free[Math.floor(Math.random() * free.length)];
    assignments = assignments.flatMap((x) => (x !== a ? [x] : to ? [{ ...a, playerId: to.id }] : []));
  }
  return assignments;
}

/** Seats a session (or subagent child) on a uniformly random free player, or queues it as unassigned. */
function seat(
  s: BallparkState, key: string, now: number, rng: () => number, make: (playerId: string) => Assignment,
): BallparkState {
  if (s.assignments.some((a) => a.sessionId === key)) return s;
  const queued = s.unassigned.some((u) => u.id === key);
  const open = freePlayers(s);
  const free = open[Math.min(open.length - 1, Math.floor(rng() * open.length))];
  if (!free) {
    const unassigned = queued
      ? s.unassigned.map((u) => (u.id === key ? { ...u, updatedAt: now } : u))
      : [...s.unassigned, { id: key, updatedAt: now }];
    return { ...s, unassigned };
  }
  return { ...s, assignments: [...s.assignments, make(free.id)], unassigned: s.unassigned.filter((u) => u.id !== key) };
}

function startSession(s: BallparkState, ev: HookEvent, now: number, rng: () => number): BallparkState {
  return seat(s, ev.session_id, now, rng, (playerId) => ({
    playerId, source: 'watch', sessionId: ev.session_id, label: '', status: 'idle',
    lastActivity: '', cwd: ev.cwd ?? '', startedAt: now, updatedAt: now,
  }));
}

function startChild(s: BallparkState, ev: HookEvent, parent: string, now: number, rng: () => number): BallparkState {
  const key = childKey(ev.session_id, ev.agent_id!);
  return seat(s, key, now, rng, (playerId) => ({
    playerId, source: 'watch', sessionId: key, label: ev.agent_type ?? '', status: 'working',
    lastActivity: '', cwd: ev.cwd ?? '', startedAt: now, updatedAt: now,
    parentSessionId: parent, ...(ev.agent_type ? { agentType: ev.agent_type } : {}),
  }));
}

function patch(s: BallparkState, sessionId: string, p: Partial<Assignment>): BallparkState {
  return { ...s, assignments: s.assignments.map((a) => (a.sessionId === sessionId ? { ...a, ...p } : a)) };
}

/** Removes the given sessions and all of their subagent children (assigned or queued). */
export function freeSessions(s: BallparkState, parents: Set<string>): BallparkState {
  const gone = (key: string, parent?: string) =>
    parents.has(key) || (parent !== undefined && parents.has(parent))
    || [...parents].some((p) => key.startsWith(p + '#'));
  return {
    ...s,
    assignments: s.assignments.filter((a) => !gone(a.sessionId, a.parentSessionId)),
    unassigned: s.unassigned.filter((u) => !gone(u.id)),
  };
}

function removeKey(s: BallparkState, key: string): BallparkState {
  return {
    ...s,
    assignments: s.assignments.filter((a) => a.sessionId !== key),
    unassigned: s.unassigned.filter((u) => u.id !== key),
  };
}

/** Subagent events (agent_id set) drive a child player; returns null when the event is not one of those. */
function applySubagent(
  s: BallparkState, ev: HookEvent, parent: string, now: number, rng: () => number,
): BallparkState | null {
  const name = ev.hook_event_name;
  if (!ev.agent_id) return null;
  const key = childKey(ev.session_id, ev.agent_id);
  // Handing in his report is the last thing a helper does. One that ran in the foreground sends no SubagentStop after it.
  if (name === 'SubagentStop' || (name === 'PostToolUse' && ev.tool_name === 'SubagentHandback')) {
    const live = (s.stoppedChildren ?? []).filter((x) => x.until > now && x.key !== key);
    return removeKey({ ...s, stoppedChildren: [...live, { key, until: now + TOMBSTONE_MS }] }, key);
  }
  // Async hooks can deliver events after the child's SubagentStop; they must not revive it.
  if ((s.stoppedChildren ?? []).some((x) => x.key === key && x.until > now)) return s;
  if (name === 'SubagentStart') {
    s = startChild(s, ev, parent, now, rng);
    return patch(s, key, { status: 'working', updatedAt: now });
  }
  if (name === 'PreToolUse' || name === 'PostToolUse' || name === 'PostToolUseFailure') {
    s = startChild(s, ev, parent, now, rng);
    return patch(s, key, {
      status: 'working', lastActivity: describeActivity(ev.tool_name ?? '', ev.tool_input), updatedAt: now });
  }
  return null;
}

function applyCore(s: BallparkState, ev: HookEvent, now: number, rng: () => number): BallparkState {
  const id = ev.session_id;
  const name = ev.hook_event_name;
  const activity = () => describeActivity(ev.tool_name ?? '', ev.tool_input);
  if (ev.ballpark_job) {
    // Tagged events belong to a manager job: they never create a watch player.
    const jobKey = 'job:' + ev.ballpark_job;
    if (!s.assignments.some((a) => a.sessionId === jobKey)) return s;
    const sub = applySubagent(s, ev, jobKey, now, rng);
    if (sub) return sub;
    if ((name === 'PreToolUse' || name === 'PostToolUse' || name === 'PostToolUseFailure') && !ev.agent_id) {
      return patch(s, jobKey, { lastActivity: activity(), updatedAt: now });
    }
    return s;
  }
  if (name === 'SessionEnd') return freeSessions(s, new Set([id]));
  // A stop for a session we never saw must not seat a parent player.
  if (name === 'SubagentStop' && ev.agent_id) return applySubagent(s, ev, id, now, rng)!;
  s = startSession(s, ev, now, rng);
  const sub = applySubagent(s, ev, id, now, rng);
  if (sub) return sub;
  switch (name) {
    case 'UserPromptSubmit':
      if (isNotification(ev.prompt)) return patch(s, id, { status: 'working', updatedAt: now });
      return patch(s, id, { status: 'working',
        label: redact((ev.prompt ?? '').replace(/\s+/g, ' ')).trim().slice(0, 80), updatedAt: now });
    case 'PreToolUse':
      return patch(s, id, { status: 'working', lastActivity: activity(), updatedAt: now });
    case 'PostToolUse':
    case 'PostToolUseFailure':
      return patch(s, id, { status: 'working', lastActivity: activity(), updatedAt: now });
    case 'Notification': {
      // Claude Code's ~60 s idle reminder after Stop is not a request for attention.
      const cur = s.assignments.find((a) => a.sessionId === id);
      const idle = ev.notification_type === 'idle_prompt' || /waiting for your input/i.test(ev.message ?? '');
      // And while a helper asks, it is the helper who waits.
      if (((cur?.status === 'done' || cur?.background) && idle) || s.terminals?.[id]?.asks.some((x) => x.helper)) return patch(s, id, { updatedAt: now });
      const msg = redact((ev.message ?? '').replace(/\s+/g, ' ')).trim().slice(0, 80);
      return patch(s, id, { status: 'waiting', lastActivity: msg, updatedAt: now });
    }
    case 'Stop': {
      // With a command still running in the background he isn't done: Claude Code wakes him when it ends.
      const background = redact(ev.background ?? '');
      return patch(s, id, background ? { status: 'working', lastActivity: 'Running: ' + background, background, updatedAt: now }
        : { status: 'done', background: undefined, updatedAt: now });
    }
    default:
      return patch(s, id, { updatedAt: now });
  }
}

// ---- Goal sentences and testing status -------------------------------------------------------------------------
// applyCore handles seating and the basic status; the pass below layers the per-assignment memo (purpose, recent
// tools, pending Agent descriptions, test run in flight), the testing status and the goal sentence on top of it.

const PENDING_MAX = 20;
const PURPOSE_MAX = 300;
const SHELLS = new Set(['Bash', 'PowerShell']);
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const strOf = (v: unknown): string => (typeof v === 'string' ? v : '');
const baseName = (p: string): string => p.split(/[/\x5c]/).filter(Boolean).pop() ?? '';

/** The file or folder (basename) a tool call touches, if it names one. */
function targetOf(input: Record<string, unknown> | undefined): string | undefined {
  const p = strOf(input?.file_path) || strOf(input?.notebook_path) || strOf(input?.path);
  return p ? baseName(p) || undefined : undefined;
}

function goalOf(a: Assignment, memo: GoalMemo | undefined, branchOf: HookDeps['branchOf']): string {
  const purpose = memo?.purpose ?? (a.source === 'manager' ? a.label : undefined);
  const branch = a.cwd && branchOf ? branchOf(a.cwd) : undefined;
  return describeGoal({
    ...(purpose ? { purpose } : {}), ...(a.agentType ? { agentType: a.agentType } : {}),
    ...(branch ? { branch } : {}), ...(memo?.plan ? { plan: true } : {}), tools: memo?.tools ?? [],
  });
}

/** Recomputes every assignment's goal (used when a git branch arrives after the event that asked for it). */
export function refreshGoals(s: BallparkState, branchOf: HookDeps['branchOf']): BallparkState {
  let changed = false;
  const assignments = s.assignments.map((a) => {
    const goal = goalOf(a, s.goalMemo?.[a.sessionId], branchOf);
    if (goal === a.goal) return a;
    changed = true;
    return { ...a, goal };
  });
  return changed ? { ...s, assignments } : s;
}

/** Drops memo entries whose assignment is gone. */
function pruneMemo(s: BallparkState): BallparkState {
  if (!s.goalMemo) return s;
  const live = new Set(s.assignments.map((a) => a.sessionId));
  const keys = Object.keys(s.goalMemo);
  if (keys.every((k) => live.has(k))) return s;
  return { ...s, goalMemo: Object.fromEntries(keys.filter((k) => live.has(k)).map((k) => [k, s.goalMemo![k]!])) };
}

/** Pops the oldest pending Agent description whose subagent_type matches, else the oldest. */
function popPending(m: GoalMemo, agentType: string | undefined): { description: string } | undefined {
  const list = m.pending ?? [];
  const i = agentType ? list.findIndex((p) => p.subagentType === agentType) : -1;
  const at = i >= 0 ? i : 0;
  const hit = list[at];
  m.pending = list.filter((_, j) => j !== at);
  return hit;
}

function enrich(s: BallparkState, ev: HookEvent, now: number, deps: HookDeps): BallparkState {
  const name = ev.hook_event_name;
  const own = ev.ballpark_job ? 'job:' + ev.ballpark_job : ev.session_id;
  const key = ev.agent_id ? childKey(ev.session_id, ev.agent_id) : own;
  const cur = s.assignments.find((a) => a.sessionId === key);
  if (!cur) return pruneMemo(s);
  const memos = { ...(s.goalMemo ?? {}) };
  const m: GoalMemo = { ...(memos[key] ?? { tools: [] }) };
  const input = ev.tool_input;
  const toolName = ev.tool_name ?? '';
  const p: Partial<Assignment> = {};
  if (!cur.cwd && ev.cwd) p.cwd = ev.cwd;
  if (ev.permission_mode !== undefined) m.plan = ev.permission_mode === 'plan';

  if (name === 'SubagentStart' && ev.agent_id) {
    const pm = memos[own];
    if (pm) {
      const mine: GoalMemo = { ...pm };
      const hit = popPending(mine, ev.agent_type);
      memos[own] = mine;
      if (hit) m.purpose = redact(hit.description).slice(0, PURPOSE_MAX);
    }
  } else if (name === 'UserPromptSubmit' && !ev.agent_id) {
    delete m.testing;
    if (isMeaningfulPrompt(ev.prompt) && !isNotification(ev.prompt)) {
      m.purpose = redact((ev.prompt ?? '').replace(/\s+/g, ' ').trim()).slice(0, PURPOSE_MAX);
      m.tools = [];
    }
  } else if (name === 'Stop' && !ev.agent_id) {
    if (m.testing?.bg && cur.background) p.status = 'testing';
    else delete m.testing;
  } else if (name === 'PreToolUse') {
    const cmd = strOf(input?.command);
    const isTest = SHELLS.has(toolName) && isTestCommand(cmd);
    const tool: GoalTool = { name: toolName, ...(targetOf(input) ? { target: targetOf(input)! } : {}),
      ...(isTest ? { test: true } : {}) };
    m.tools = [...m.tools, tool].slice(-GOAL_TOOLS);
    if (toolName === 'Agent' || toolName === 'Task') {
      const description = strOf(input?.description) || strOf(input?.subagent_type);
      const subagentType = strOf(input?.subagent_type);
      m.pending = [...(m.pending ?? []), { description, ...(subagentType ? { subagentType } : {}) }]
        .slice(-PENDING_MAX);
    }
    if (isTest) {
      m.testing = { ...(ev.tool_use_id !== undefined ? { id: ev.tool_use_id } : {}),
        bg: input?.run_in_background === true };
      p.lastActivity = 'Running tests: ' + redact(testTarget(cmd));
    } else if (EDITS.has(toolName)) {
      delete m.testing;
    }
  } else if (name === 'PostToolUse' || name === 'PostToolUseFailure') {
    if (m.testing && !m.testing.bg && m.testing.id === ev.tool_use_id) delete m.testing;
  }
  if (name === 'PreToolUse' || name === 'PostToolUse' || name === 'PostToolUseFailure') {
    if (m.testing) p.status = 'testing';
    else if (cur.status === 'testing') p.status = 'working';
  }

  memos[key] = m;
  const next = { ...cur, ...p };
  next.goal = goalOf(next, m, deps.branchOf);
  return pruneMemo({
    ...s, goalMemo: memos, assignments: s.assignments.map((a) => (a === cur ? next : a)),
  });
}

/**
 * Applies one hook event. Pure: seating uses `deps.rng` and the ticket-from-branch lookup `deps.branchOf`
 * (a synchronous cache read; the caller refreshes goals with refreshGoals when a branch arrives later).
 */
export function applyHookEvent(s: BallparkState, ev: HookEvent, now: number, deps: HookDeps = {}): BallparkState {
  return markAsking(enrich(applyCore(s, ev, now, deps.rng ?? Math.random), ev, now, deps));
}

export function sweepStale(s: BallparkState, now: number): BallparkState {
  // Manager players live as long as their job; the job's own events free them.
  // So do terminal sessions that wait for a message or have something for the owner.
  const open = (t: Terminal | undefined) => !!t && (!!t.waiting || !!t.reply?.shown || t.asks.length + t.queue.length > 0);
  const fresh = (a: Assignment) => a.source === 'manager' || now - a.updatedAt <= STALE_MS || open(s.terminals?.[a.sessionId]);
  const stale = new Set(s.assignments.filter((a) => !fresh(a)).map((a) => a.sessionId));
  const assignments = s.assignments.filter((a) => fresh(a) && !(a.parentSessionId && stale.has(a.parentSessionId)));
  const unassigned = s.unassigned.filter((u) => now - u.updatedAt <= STALE_MS
    && ![...stale].some((p) => u.id.startsWith(p + '#')));
  // A terminal whose window was closed without a word is over too; if it wasn't, its next turn brings it back.
  const over = Object.entries(s.terminals ?? {}).filter(([sid, t]) => !t.ended && !open(t) && now - t.updatedAt > STALE_MS
    && !assignments.some((a) => a.sessionId === sid));
  const tombs = s.stoppedChildren?.filter((x) => x.until > now);
  const tombsSame = (tombs?.length ?? 0) === (s.stoppedChildren?.length ?? 0);
  if (assignments.length === s.assignments.length && unassigned.length === s.unassigned.length && tombsSame && !over.length) return s;
  return { ...s, assignments, unassigned, ...(over.length ? { terminals: { ...s.terminals, ...Object.fromEntries(over.map(([k, t]) => [k, { ...t, ended: true }])) } } : {}), ...(tombs ? { stoppedChildren: tombs } : {}) };
}

/** Player status for a job phase; a resting job has no player. */
const PHASE_STATUS: Partial<Record<Job['phase'], PlayerStatus>> = {
  working: 'working', waiting: 'waiting', finished: 'done', broken: 'error',
};

/**
 * Whoever has an open request waits, whatever late events say: a helper (its lead goes on), or a session in a terminal. A helper
 * without one works.
 */
function markAsking(s: BallparkState): BallparkState {
  const asking = new Set([...s.jobs.flatMap((j) => j.dugout.filter((d) => d.helper && d.answer === undefined).map((d) => d.helper!)),
    ...Object.entries(s.terminals ?? {}).flatMap(([sid, t]) => t.asks.map((x) => x.helper ?? sid))]);
  const wrong = (a: Assignment) => (asking.has(a.sessionId) ? a.status !== 'waiting' : !!a.parentSessionId && a.status === 'waiting');
  if (!s.assignments.some(wrong)) return s;
  return { ...s, assignments: s.assignments.map((a) => (wrong(a) ? { ...a, status: a.status === 'waiting' ? 'working' : 'waiting' } : a)) };
}

/** Changes what is known of a terminal session, and the status of its player. */
export function setTerminal(s: BallparkState, sid: string, p: Partial<Terminal>, now: number, status?: PlayerStatus): BallparkState {
  const cur = s.terminals?.[sid] ?? { asks: [], queue: [], wakes: 0 };
  const next = { ...s, terminals: { ...s.terminals, [sid]: { ...cur, ...p, updatedAt: now } } };
  return markAsking(status ? patch(next, sid, { status, updatedAt: now }) : next);
}

function setJob(s: BallparkState, id: string, p: Partial<Job>, now: number): BallparkState {
  const cur = s.jobs.find((j) => j.id === id);
  if (!cur) return s;
  const next: Job = { ...cur, ...p, updatedAt: now };
  if (next.phase === 'working' || next.phase === 'waiting') {
    next.phase = next.dugout.some((d) => d.answer === undefined && !d.helper) ? 'waiting' : 'working';
  }
  s = { ...s, jobs: s.jobs.map((j) => (j.id === id ? next : j)) };
  const key = 'job:' + id;
  const status = PHASE_STATUS[next.phase];
  if (!status) return freeSessions(s, new Set([key]));
  // Nothing of a finished or broken job runs any more, also when a helper's own stop event got lost.
  if (next.phase !== cur.phase && (next.phase === 'finished' || next.phase === 'broken')) {
    s = { ...s, assignments: s.assignments.filter((a) => a.parentSessionId !== key) };
  }
  return patch(s, key, { status, updatedAt: now });
}

const pushFeed = (feed: string[], line: string) => [...feed, line].slice(-FEED_MAX);

/** True when the roster player exists and has no assignment (job creation requires this). */
export function isPlayerFree(s: BallparkState, playerId: string): boolean {
  return s.roster.some((r) => r.id === playerId) && !s.assignments.some((a) => a.playerId === playerId);
}

function seatJob(s: BallparkState, j: Job, now: number): BallparkState {
  const a: Assignment = {
    playerId: j.playerId, source: 'manager', sessionId: 'job:' + j.id, label: j.task.slice(0, 80),
    status: PHASE_STATUS[j.phase] ?? 'working', lastActivity: '', cwd: j.cwd, startedAt: now, updatedAt: now,
  };
  return { ...s, assignments: [...s.assignments, a] };
}

export function applyJobEvent(s: BallparkState, ev: JobEvent, now: number): BallparkState {
  return markAsking(applyJob(s, ev, now));
}

function applyJob(s: BallparkState, ev: JobEvent, now: number): BallparkState {
  if (ev.type === 'created') {
    const j = ev.job;
    // A busy player is never taken over; the API reports 409 "player busy" (see isPlayerFree).
    if (!isPlayerFree(s, j.playerId)) return s;
    // In one step with the job, so that no restart can pick the issue up a second time.
    const issues = j.issue && s.issues?.map(({ again, ...i }) => (i.repo === j.issue!.repo && i.number === j.issue!.number ? { ...i, jobId: j.id }
      : { ...i, ...(again ? { again } : {}) }));
    return seatJob({ ...s, jobs: [...s.jobs.filter((x) => x.id !== j.id), j], ...(issues ? { issues } : {}) }, j, now);
  }
  const cur = s.jobs.find((j) => j.id === ev.id);
  if (!cur) return s;
  switch (ev.type) {
    case 'session':
      return setJob(s, ev.id, { sessionId: ev.sessionId }, now);
    case 'feed': return setJob(s, ev.id, { feed: pushFeed(cur.feed, ev.line) }, now);
    case 'step': return setJob(s, ev.id, { step: ev.step }, now);
    case 'dugout':
      // A helper's request leaves its lead alone.
      return setJob(s, ev.id, { dugout: [...cur.dugout, ev.item], ...(ev.item.helper ? {} : { phase: 'waiting' }) }, now);
    case 'answered':
      return setJob(s, ev.id, { dugout: cur.dugout.map((d) => (d.id === ev.itemId ? { ...d, answer: ev.answer } : d)) }, now);
    case 'finished': return setJob(s, ev.id, { result: ev.result, phase: 'finished' }, now);
    case 'working': return setJob(s, ev.id, { phase: 'working', check: undefined, saved: undefined, report: undefined, out: undefined }, now);
    case 'check': return setJob(s, ev.id, { check: ev.check }, now);
    case 'saved': return setJob(s, ev.id, { saved: ev.commit }, now);
    case 'report': return setJob(s, ev.id, { report: ev.report }, now);
    case 'out': {
      // The number stays, whatever he does next; the rest belongs to a turn that is over.
      const atWork = cur.phase === 'working' || cur.phase === 'waiting';
      if (ev.pr && s.issues) s = { ...s, issues: s.issues.map((i) => (i.jobId === ev.id ? { ...i, pr: ev.pr } : i)) };
      return setJob(s, ev.id, { ...(ev.pr ? { pr: ev.pr } : {}), ...(atWork ? {} : { out: ev.out }) }, now);
    }
    case 'gone': return { ...s, jobs: s.jobs.filter((j) => j.id !== ev.id) };
    case 'died':
      // The result of a finished job stands without its idle process; a reply starts the session again.
      return cur.phase === 'finished' || cur.phase === 'resting' ? s : setJob(s, ev.id, { error: ev.error, phase: 'broken' }, now);
    case 'dismissed': return setJob(s, ev.id, { phase: 'resting', check: undefined,
      ...(cur.out?.state === 'sending' ? { out: { state: 'failed', text: 'He was dismissed before his work was on GitHub.' } } : {}) }, now);
    case 'resumed': {
      const { error: _e, check: _c, saved: _s, report: _r, out: _o, ...rest } = cur;
      const j: Job = { ...rest, playerId: ev.playerId ?? cur.playerId, phase: 'working' };
      // Helpers of the process before this one are gone.
      s = { ...s, jobs: s.jobs.map((x) => (x.id === ev.id ? j : x)), assignments: s.assignments.filter((a) => a.parentSessionId !== 'job:' + ev.id) };
      return setJob(s.assignments.some((a) => a.sessionId === 'job:' + ev.id) ? s : seatJob(s, j, now), ev.id, {}, now);
    }
  }
}
