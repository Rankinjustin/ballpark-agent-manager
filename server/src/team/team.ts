// The team: one goal of the owner, the manager agent that runs it, and what each may do. Goal state lives in
// BallparkState.goal; the agents' processes belong to the JobManager.
import { randomBytes } from 'node:crypto';
import { redact } from '@bb/shared';
import type { BallparkState, Job, JobEvent, LineupJob, TeamGoal, TeamNote } from '@bb/shared';
import { LimitError, type JobManager } from '../jobs/manager';
import type { Dugout } from '../jobs/dugout';
import { runCheck, type RunningCheck } from './check';
import { MAX_OUTS, blocker, localFolder, mergeLineup } from './rules';

const NOTES_MAX = 200;
const NOTE_LEN = 20_000;
const CHAT_KEPT = 20;
const newId = () => randomBytes(6).toString('hex');
const running = (g: TeamGoal | undefined): boolean => g?.phase === 'active' || g?.phase === 'review';

/** An agent's own words: every line is quoted, so nothing in them can pass for a message from the owner. */
const quote = (s: string) => s.split(/\r\n|[\r\n\u2028\u2029]/).map((l) => '> ' + l).join('\n');

export interface TeamOpts { state: () => BallparkState; setGoal: (g: TeamGoal) => void; jobs: () => JobManager; dugout: Dugout;
  checkMs?: number }

export class Team {
  private checks = new Map<string, RunningCheck>();
  /** Set while a manager tool runs: the manager needs no message about what it just did itself. */
  private byManager = false;
  /** Starting a job emits events before its id is in the lineup; nothing else may start until it is. */
  private starting = false;

  constructor(private o: TeamOpts) {}

  get goal(): TeamGoal | undefined { return this.o.state().goal; }

  private set(p: Partial<TeamGoal>): void {
    this.o.setGoal({ ...this.goal!, ...p, updatedAt: Date.now() });
  }

  private setJob(key: string, p: Partial<LineupJob>): void {
    this.set({ lineup: this.goal!.lineup.map((j) => (j.key === key ? { ...j, ...p } : j)) });
  }

  private note(from: TeamNote['from'], text: string, open = false): void {
    const n: TeamNote = { id: newId(), from, text: redact(text).slice(0, NOTE_LEN), at: Date.now(), ...(open ? { open } : {}) };
    this.set({ notes: [...this.goal!.notes, n].slice(-NOTES_MAX) });
  }

  // ---- messages to the manager ----

  /** Queues a message and writes the queue to the manager's session when it is running. */
  private tell(text: string): void {
    this.set({ queue: [...this.goal!.queue, text] });
    this.flush();
  }

  private flush(): void {
    const g = this.goal!;
    if (!g.queue.length || !running(g) || !this.o.jobs().isLive(g.managerId)) return;
    this.set({ queue: [], busy: true });
    this.o.jobs().talk(g.managerId, g.queue.join('\n\n'));
  }

  // ---- owner ----

  start(text: string, rawCwd: string): TeamGoal {
    const old = this.goal;
    if (old && old.phase !== 'accepted' && old.phase !== 'stopped') throw new Error('a goal is already running');
    const cwd = localFolder(rawCwd);
    // Leftovers of a stopped goal would keep their players and folders.
    for (const j of this.players(old)) this.o.jobs().pull(j.id);
    const now = Date.now();
    const goal: TeamGoal = { id: newId(), text: redact(text), cwd, phase: 'active', managerId: newId(), busy: true, lineup: [],
      lineupVersion: 0, notes: [], queue: [], startedAt: now, updatedAt: now };
    this.o.setGoal(goal);
    this.o.jobs().startManager(goal.managerId, cwd, `[owner] The goal:\n${text}`);
    return this.goal!;
  }

  /** Approves the lineup version the owner saw. */
  approve(version: unknown): void {
    const g = this.need();
    if (version !== g.lineupVersion) throw new Error('the lineup changed; look at it again');
    const fresh = g.lineup.filter((j) => !j.approved).map((j) => j.key);
    if (!fresh.length) throw new Error('nothing to approve');
    this.set({ lineup: g.lineup.map((j) => ({ ...j, approved: true })) });
    this.note('owner', `Approved: ${fresh.join(', ')}`);
    this.tell(`[owner] Lineup approved (${fresh.join(', ')}). Go.`);
  }

  /** A chat message, or the answer to the manager's open question `noteId`. */
  say(text: string, noteId?: string): void {
    const g = this.need();
    const q = noteId === undefined ? undefined : g.notes.find((n) => n.id === noteId && n.open);
    if (noteId !== undefined && !q) throw new Error('that question is not open');
    if (q) this.set({ notes: g.notes.map((n) => (n === q ? { ...n, open: false } : n)) });
    this.note('owner', text);
    this.tell(q ? `[owner] Answer to your question:\n${quote(q.text)}\n${text}` : `[owner] ${text}`);
    this.wakeIfDown();
  }

  accept(): void {
    const g = this.need();
    if (g.phase !== 'review') throw new Error('there is no report to accept');
    this.set({ phase: 'accepted', busy: false, queue: [] });
    this.o.jobs().pull(g.managerId);
  }

  sendBack(feedback: string): void {
    if (this.need().phase !== 'review') throw new Error('there is no report to send back');
    this.set({ phase: 'active' });
    this.note('owner', feedback);
    this.tell(`[owner] The goal is not done yet: ${feedback}`);
    this.wakeIfDown();
  }

  /** Stops the manager, every player and every check. All of them can be resumed. */
  stop(): void {
    const g = this.goal;
    if (!g || g.phase === 'accepted' || g.phase === 'stopped') throw new Error('no goal is running');
    this.set({ phase: 'stopped', busy: false });
    this.killChecks();
    this.o.jobs().stop(g.managerId, 'stopped by the owner');
    for (const j of this.players(g)) this.o.jobs().stop(j.id, 'stopped by the owner');
  }

  resume(): void {
    const g = this.goal;
    if (!g || (g.phase !== 'broken' && g.phase !== 'stopped')) throw new Error('the manager is not stopped');
    this.restart();
  }

  private restart(): void {
    const g = this.goal!;
    const { error: _e, ...rest } = g;
    const first = ['[owner] I restarted you. Call read_goal to see where things stand and what I told you (you may not have seen the last of it), resume every player that stopped '
      + 'or broke down, and go on.', ...g.queue].join('\n\n');
    const before = g.phase;
    this.o.setGoal({ ...rest, phase: before === 'review' ? 'review' : 'active', busy: true, queue: [] });
    try {
      if (g.sessionId) this.o.jobs().resume(g.managerId, first);
      // It died before its session started: nothing to resume, so it starts over with the goal.
      else this.o.jobs().startManager(g.managerId, g.cwd, `[owner] The goal:\n${g.text}\n\n${first}`);
    } catch (e) {
      this.set({ phase: before, busy: false, queue: g.queue, ...(g.error ? { error: g.error } : {}) });
      throw e;
    }
    this.startWaiting();
  }

  /** After a server restart a goal in review has no manager process until the owner writes. */
  private wakeIfDown(): void {
    if (this.goal!.queue.length && !this.o.jobs().isLive(this.goal!.managerId)) this.restart();
  }

  private need(): TeamGoal {
    const g = this.goal;
    if (!g || !running(g)) throw new Error(g?.phase === 'broken' ? 'the manager broke down; resume it first' : 'no goal is running');
    return g;
  }

  /** The goal's jobs that still have a player. */
  private players(g: TeamGoal | undefined): Job[] {
    return g ? this.o.state().jobs.filter((j) => j.goal === g.id && j.phase !== 'safe' && j.phase !== 'pulled') : [];
  }

  // ---- manager tools ----

  /** Runs one tool of the manager agent `managerId`. Returns the text it reads; a refusal is thrown. */
  tool(managerId: string, name: string, a: Record<string, unknown>): string {
    const g = this.goal;
    if (!g || g.managerId !== managerId) throw new Error('only the manager of the current goal can do this');
    if (!running(g)) throw new Error('the goal is stopped');
    if (name === 'read_goal') return this.overview();
    if (g.phase === 'review' && name !== 'ask_owner') throw new Error('the owner is looking at your report; wait for their answer');
    this.byManager = true;
    try { return this.run(name, a); } finally { this.byManager = false; }
  }

  private run(name: string, a: Record<string, unknown>): string {
    const str = (k: string): string => {
      const v = a[k];
      if (typeof v !== 'string' || !v.trim()) throw new Error(`missing ${k}`);
      return v;
    };
    if (name === 'propose_lineup') return this.propose(a.jobs);
    if (name === 'ask_owner') {
      this.note('manager', str('question'), true);
      return 'Asked. The answer arrives as an [owner] message.';
    }
    if (name === 'report_goal') return this.report(str('report'));
    const l = this.goal!.lineup.find((j) => j.key === a.job);
    if (!l) throw new Error(`no job "${String(a.job)}" in your lineup`);
    if (name === 'assign_job') return this.assign(l);
    const job = this.o.state().jobs.find((j) => j.id === l.jobId);
    if (!job) throw new Error(`${l.key} has not started`);
    const jobs = this.o.jobs();
    switch (name) {
      case 'answer_player': return this.answer(job, str('item'), 'question', str('answer'));
      case 'decide_plan': {
        const d = str('decision');
        if (d === 'approved') return this.answer(job, str('item'), 'plan', 'approved');
        if (d !== 'approved with changes' && d !== 'changes needed') throw new Error('bad decision');
        return this.answer(job, str('item'), 'plan', `${d}: ${str('notes')}`);
      }
      case 'talk_player':
        if (job.phase === 'umpire') throw new Error(`${l.key} is finished; use call_out to send it back`);
        jobs.talk(job.id, `[manager] ${str('text')}`);
        return 'Sent.';
      case 'call_out': {
        const feedback = str('feedback');
        if (job.phase !== 'umpire') throw new Error(`${l.key} is not finished`);
        if (l.outs >= MAX_OUTS) throw new Error(`${l.key} was sent back ${MAX_OUTS} times already; ask the owner how to go on`);
        if (!jobs.isLive(job.id)) jobs.resume(job.id, `The manager's feedback: ${feedback}`);
        else jobs.out(job.id, feedback);
        this.setJob(l.key, { outs: l.outs + 1 });
        return 'Sent back.';
      }
      case 'call_safe': {
        if (job.phase !== 'umpire') throw new Error(`${l.key} is not finished`);
        if (l.check && l.lastCheck?.state !== 'passed') {
          throw new Error(l.lastCheck ? `the check of ${l.key} is ${l.lastCheck.state}` : `run the check of ${l.key} first`);
        }
        jobs.safe(job.id);
        return 'Safe.';
      }
      case 'pull_player':
        if (job.phase === 'safe' || job.phase === 'pulled') throw new Error(`${l.key} is already ${job.phase}`);
        jobs.pull(job.id); return 'Pulled. Propose a new lineup if the work is still needed.';
      case 'resume_player':
        if (job.phase !== 'trainer') throw new Error(`${l.key} is not in the trainer's room`);
        jobs.resume(job.id);
        return 'Resumed.';
      case 'run_check': return this.check(l, job);
      default: throw new Error(`unknown tool ${name}`);
    }
  }

  private propose(proposed: unknown): string {
    const lineup = mergeLineup(this.goal!.lineup, proposed);
    this.set({ lineup, lineupVersion: this.goal!.lineupVersion + 1 });
    return lineup.every((j) => j.approved) ? 'Nothing new to approve; go on.'
      : 'Shown to the owner. End your turn; the decision arrives as an [owner] message.';
  }

  private assign(l: LineupJob): string {
    if (!l.approved) throw new Error(`the owner has not approved ${l.key} yet`);
    if (l.jobId || l.assigned) throw new Error(`${l.key} is already assigned`);
    this.setJob(l.key, { assigned: true });
    const why = this.tryStart(l.key);
    if (why?.startsWith('broke down')) return `${l.key} ${why}`;
    return why ? `${l.key} is assigned and starts by itself: ${why}.` : `${l.key} started.`;
  }

  /** Starts an assigned job when nothing blocks it; else says what does. */
  private tryStart(key: string): string | undefined {
    const s = this.o.state();
    const l = s.goal!.lineup.find((j) => j.key === key)!;
    const why = blocker(s, s.goal!, l);
    if (why) return why;
    const taken = new Set(s.assignments.map((a) => a.playerId));
    const free = s.roster.filter((r) => !taken.has(r.id));
    const player = free[Math.floor(Math.random() * free.length)];
    if (!player) return 'every player is busy';
    this.starting = true;
    try {
      const { id } = this.o.jobs().start({ playerId: player.id, play: l.play, task: l.task, cwd: l.folder, goal: s.goal!.id });
      this.setJob(key, { jobId: id });
      const job = this.o.state().jobs.find((j) => j.id === id);
      return job?.phase === 'trainer' ? `broke down at the start: ${job.error}. Use resume_player to try again` : undefined;
    } catch (e) {
      if (e instanceof LimitError) return e.message;
      throw e;
    } finally { this.starting = false; }
  }

  /** Starts every assigned job that has become possible. */
  startWaiting(): void {
    if (this.goal?.phase !== 'active' || this.starting) return;
    for (const l of this.goal.lineup) {
      if (!l.assigned || l.jobId) continue;
      try {
        const why = this.tryStart(l.key);
        if (why?.startsWith('broke down')) this.tell(`[server] job ${l.key} ${why}`);
      } catch (e) { console.error(`could not start ${l.key}`, e); }
    }
  }

  private answer(job: Job, itemId: string, kind: 'question' | 'plan', answer: string): string {
    const item = job.dugout.find((d) => d.id === itemId);
    if (!item) throw new Error('unknown item');
    if (item.kind === 'permission') throw new Error('permissions are the owner\'s decision');
    if (item.kind !== kind) throw new Error(`that item is a ${item.kind}; use ${item.kind === 'plan' ? 'decide_plan' : 'answer_player'}`);
    this.o.dugout.answer(job.id, itemId, answer);
    return 'Sent.';
  }

  private check(l: LineupJob, job: Job): string {
    if (!l.check) throw new Error(`${l.key} has no check in the approved lineup`);
    if (job.phase !== 'umpire') throw new Error(`${l.key} is not finished`);
    if (this.checks.has(l.key)) throw new Error('that check is already running');
    const goal = this.goal!.id;
    const run = runCheck(l.check, l.folder, this.o.checkMs);
    this.checks.set(l.key, run);
    this.setJob(l.key, { lastCheck: { state: 'running', output: '' } });
    void run.done.then(({ passed, output }) => {
      // The player went back to work, or the goal stopped: this result no longer describes his work.
      if (this.checks.get(l.key) !== run) return;
      this.checks.delete(l.key);
      if (this.goal?.id !== goal) return;
      const state = passed ? 'passed' as const : 'failed' as const;
      this.setJob(l.key, { lastCheck: { state, output } });
      this.tell(`[check ${l.key}] ${state}: ${l.check}\n${quote(output || '(no output)')}`);
    });
    return 'Running. The result arrives as a [check] message.';
  }

  private dropCheck(key: string): void {
    this.checks.get(key)?.kill();
    this.checks.delete(key);
    if (this.goal!.lineup.find((j) => j.key === key)?.lastCheck) this.setJob(key, { lastCheck: undefined });
  }

  killChecks(sync = false): void {
    for (const [key, c] of this.checks) {
      c.kill(sync);
      if (!sync) this.setJob(key, { lastCheck: undefined });
    }
    this.checks.clear();
  }

  private report(text: string): string {
    const g = this.goal!;
    const jobs = this.o.state().jobs;
    const phase = (l: LineupJob) => jobs.find((j) => j.id === l.jobId)?.phase;
    const open = g.lineup.filter((l) => !['safe', 'pulled'].includes(phase(l) ?? ''));
    if (open.length) throw new Error(`not finished: ${open.map((l) => l.key).join(', ')}. Finish or pull them, or propose a lineup without them`);
    // Said by the server, so it is there whatever the manager writes.
    const list = (what: string, f: (l: LineupJob) => boolean) => {
      const keys = g.lineup.filter(f).map((l) => l.title);
      return keys.length ? `\n\n${what}: ${keys.join('; ')}` : '';
    };
    const facts = list('Check passed', (l) => phase(l) === 'safe' && l.lastCheck?.state === 'passed')
      + list('Accepted without a passed check', (l) => phase(l) === 'safe' && l.lastCheck?.state !== 'passed')
      + list('Pulled, not done', (l) => phase(l) === 'pulled');
    this.set({ phase: 'review', report: redact(text).slice(0, NOTE_LEN) + facts });
    return 'Delivered to the owner.';
  }

  /** Everything the manager needs to pick the goal up again. */
  private overview(): string {
    const g = this.goal!;
    const s = this.o.state();
    return JSON.stringify({ goal: g.text, phase: g.phase,
      lineup: g.lineup.map(({ jobId, ...l }) => {
        const j = s.jobs.find((x) => x.id === jobId);
        const phase = j?.phase;
        return { ...l, player: s.roster.find((r) => r.id === j?.playerId)?.name,
          status: phase === 'umpire' ? 'finished, waiting for your call' : phase === 'trainer' ? `broke down: ${j!.error}` : phase ?? 'not started',
          step: j?.step, result: j?.result,
          openItems: j?.dugout.filter((d) => d.answer === undefined)
            .map((d) => ({ item: d.id, kind: d.kind, text: d.text, ...(d.kind === 'permission' ? { waitsFor: 'the owner' } : {}) })) };
      }),
      // Messages the manager had not handled when it went down are only here.
      chat: g.notes.slice(-CHAT_KEPT).map((n) => ({ from: n.from, text: n.text })),
      unansweredQuestionsToOwner: g.notes.filter((n) => n.open).map((n) => n.text) }, null, 1);
  }

  // ---- events ----

  /** An event of the manager agent's own process. */
  onManagerEvent(ev: JobEvent): void {
    const g = this.goal!;
    if (ev.type === 'session') this.set({ sessionId: ev.sessionId });
    else if (ev.type === 'said') this.note('manager', ev.text);
    else if (ev.type === 'working') this.set({ busy: true });
    else if (ev.type === 'finished') this.set({ busy: false });
    else if (ev.type === 'died' && g.phase === 'active') this.set({ phase: 'broken', busy: false, error: ev.error });
    // The report is already with the owner; the manager is started again when the owner sends it back.
    else if (ev.type === 'died') this.set({ busy: false });
  }

  /** A player's event, after the state has applied it. */
  onJobEvent(ev: JobEvent): void {
    const g = this.goal;
    if (!g || !('id' in ev)) return;
    const job = this.o.state().jobs.find((j) => j.id === ev.id);
    const l = g.lineup.find((x) => x.jobId === ev.id);
    if (l && job) {
      if (['out', 'working', 'resumed', 'pulled', 'died'].includes(ev.type)) this.dropCheck(l.key);
      const text = this.describe(ev, job, l);
      // While the goal is stopped or the manager is down, read_goal tells it on resume.
      if (text && !this.byManager && running(this.goal)) this.tell(text);
    }
    if (['finished', 'died', 'safe', 'pulled'].includes(ev.type)) this.startWaiting();
  }

  private describe(ev: JobEvent, job: Job, l: LineupJob): string | undefined {
    const who = `[player ${this.o.state().roster.find((r) => r.id === job.playerId)?.name ?? job.playerId}, job ${l.key}]`;
    switch (ev.type) {
      case 'dugout':
        if (ev.item.kind === 'permission') return undefined;
        return `${who} ${ev.item.kind}, item ${ev.item.id}:\n${quote(ev.item.text)}`;
      case 'finished': return `${who} finished${l.check ? ' (check not run yet)' : ''}. Report:\n${quote(ev.result)}`;
      case 'died': return `${who} broke down: ${ev.error.replace(/\s+/g, ' ')}. Use resume_player to continue.`;
      case 'safe': return `${who} the owner called this job safe.`;
      case 'pulled': return `${who} the owner pulled this player.`;
      default: return undefined;
    }
  }
}
