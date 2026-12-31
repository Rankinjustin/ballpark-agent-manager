import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { describeRequest, isNotification, MAX_WAKES, redact, WORDS } from '@bb/shared';
import type { BallparkState, HookEvent, PlayerStatus, Sport, Terminal, TerminalAsk } from '@bb/shared';
import { KEEP_MS, type Conversations } from './conversations';
import { cardText, DugoutError } from './jobs/dugout';
import { childEnv, resolveWindowsCommand, splitCommand } from './jobs/manager';
import { setTerminal } from './state';

/** Session ids become keys and file names. */
const SESSION_ID = /^[0-9a-f-]{36}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;
/** How much of a reply is part of the state; the conversation file has all of it. */
const REPLY_MAX = 600;

/** An open session as Claude Code lists it. */
export interface SessionInfo { sessionId?: string; status?: string }

/** The sessions Claude Code has open now. */
export function listSessions(claudeBin: string): Promise<SessionInfo[]> {
  const [bin, ...pre] = splitCommand(claudeBin);
  const [cmd, ...shim] = process.platform === 'win32' ? resolveWindowsCommand(bin!) : [bin!];
  return new Promise((resolve, reject) => {
    execFile(cmd!, [...shim, ...pre, 'agents', '--json'], { env: childEnv(process.env), windowsHide: true, timeout: 20_000 }, (e, out) => {
      try { if (e) throw e; const list = JSON.parse(out); resolve(Array.isArray(list) ? list : []); } catch (err) { reject(err as Error); }
    });
  });
}

type Body = Record<string, unknown>;
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const oneLine = (s: string): string => redact(s.replace(/\s+/g, ' ')).trim();

/** The questions of Claude Code's own dialog; undefined for any other tool. */
function questionsOf(tool: string, input: Body): TerminalAsk['questions'] {
  if (tool !== 'AskUserQuestion' || !Array.isArray(input.questions)) return undefined;
  return input.questions.map((q: Body) => ({ question: text(q.question), ...(q.multiSelect === true ? { multi: true } : {}),
    options: (Array.isArray(q.options) ? q.options : []).map((o: Body) => ({ label: text(o.label), description: text(o.description) })) }));
}

/**
 * Claude sessions in a terminal: their replies, messages to them, and answers to their permission prompts. A hook in the session
 * keeps a request open here (`hold`); ending it with a body answers the session, ending it without one lets the hook go.
 * What the page needs is in the state; this class adds the open requests and the conversation files.
 */
export class Terminals {
  /** The hook that waits beside each idle session. */
  private turns = new Map<string, { res: ServerResponse; promptId?: string }>();
  private asks = new Map<string, { sid: string; res: ServerResponse; since: number; helper?: string; call: string; promptId?: string }>();
  private timers = new Set<NodeJS.Timeout>();
  private check?: NodeJS.Timeout;
  private closed = false;

  constructor(private o: { state: () => BallparkState; update: (s: BallparkState) => void;
    /** Passes on what a waiting hook says about its session, so its player is on the field with the right status. */
    event: (ev: HookEvent) => void; save: () => void; talk: Conversations; sessions: () => Promise<SessionInfo[]>;
    /** How long a finished turn waits for its card (default 30 s), and a check of open prompts (default 5 s). */
    cardDelayMs?: number; checkMs?: number; sport?: Sport }) {
    this.prune();
    this.timers.add(setInterval(() => this.prune(), DAY_MS));
    this.timers.add(setInterval(() => void this.checkRunning(), 12 * (o.checkMs ?? 5000)));
    for (const [sid, t] of Object.entries(o.state().terminals ?? {})) if (t.reply && !t.reply.shown) this.showLater(sid, t.reply.at);
  }

  private get(sid: string): Terminal | undefined { return this.o.state().terminals?.[sid]; }

  private set(sid: string, p: Partial<Terminal>, status?: PlayerStatus): void {
    this.o.update(setTerminal(this.o.state(), sid, p, Date.now(), status));
  }

  /** A waiting hook: `Stop` waits for a message, `PermissionRequest` for an answer. */
  async hold(b: Body, res: ServerResponse): Promise<void> {
    const sid = text(b.session_id);
    if (!SESSION_ID.test(sid) || !text(b.id)) throw new DugoutError(400, 'bad body');
    res.writeHead(200, { 'content-type': 'application/json' });
    res.flushHeaders();
    if (b.hook_event_name === 'PermissionRequest') this.holdAsk(sid, b, res);
    else await this.holdTurn(sid, b, res);
  }

  private async holdTurn(sid: string, b: Body, res: ServerResponse): Promise<void> {
    // Back after a restart of the app: the owner may have typed there meanwhile, and a message must not land in mid-turn.
    if (this.get(sid)?.turn === b.id) {
      const now = await this.o.sessions().catch((): SessionInfo[] => []);
      if (now.find((x) => x.sessionId === sid)?.status === 'busy') { res.end(); return; }
    } else this.turnDone(sid, b);
    if (res.destroyed || this.closed) return;
    this.release(sid);
    this.turns.set(sid, { res, ...(text(b.prompt_id) ? { promptId: text(b.prompt_id) } : {}) });
    res.on('close', () => {
      if (this.closed || this.turns.get(sid)?.res !== res) return;
      this.turns.delete(sid);
      this.set(sid, { waiting: false });
      // A window that was just closed says nothing itself.
      void this.o.sessions().then((open) => {
        if (this.closed || this.turns.has(sid) || open.some((x) => x.sessionId === sid)) return;
        this.gone(sid);
      }, () => { /* it leaves the field later */ });
    });
    this.set(sid, { waiting: true, ended: false });
    this.deliver(sid);
  }

  /** A window that was closed without a word. */
  private gone(sid: string): void {
    const ev: HookEvent = { hook_event_name: 'SessionEnd', session_id: sid };
    this.o.event(ev);
    this.onHook(ev);
  }

  private turnDone(sid: string, b: Body): void {
    this.dropAsks((a) => a.sid === sid && !a.helper);
    this.o.event({ hook_event_name: 'Stop', session_id: sid, cwd: text(b.cwd), background: text(b.background) });
    // A message that was handed over started this turn, also when the event that says so got lost.
    const queue = this.received(sid, (m) => !!m.sent);
    const at = Date.now();
    this.o.talk.add(sid, 'player', text(b.reply));
    // With helpers still at work, Claude goes on by itself when they are done; that turn's reply is the one to show.
    const full = redact(text(b.reply));
    const reply = b.helpers === true ? undefined
      : { text: full.slice(0, REPLY_MAX), at, ...(full.length > REPLY_MAX ? { cut: true } : {}) };
    this.set(sid, { turn: text(b.id), queue, reply });
    this.o.save(); // after a crash the same hook must not count as a new turn
    if (reply) this.showLater(sid, at);
  }

  private showLater(sid: string, at: number): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      const r = this.get(sid)?.reply;
      if (r?.at === at) this.set(sid, { reply: { ...r, shown: true } });
    }, this.o.cardDelayMs ?? 30_000);
    this.timers.add(timer);
  }

  private holdAsk(sid: string, b: Body, res: ServerResponse): void {
    const id = text(b.id);
    const input = (b.tool_input && typeof b.tool_input === 'object' ? b.tool_input : {}) as Body;
    const helper = text(b.agent_id) ? `${sid}#${text(b.agent_id)}` : undefined;
    const questions = questionsOf(text(b.tool_name), input);
    const plan = b.tool_name === 'ExitPlanMode' ? text(input.plan) : '';
    const kind = questions ? 'question' : plan ? 'plan' : 'permission';
    const ask: TerminalAsk = { id, kind, at: Number(b.at) || Date.now(),
      ...cardText(questions ? questions.map((q) => q.question).join('\n') : plan || describeRequest(text(b.tool_name), input), kind),
      ...(helper ? { helper } : {}), ...(questions ? { questions } : {}) };
    this.o.event({ hook_event_name: 'PermissionRequest', session_id: sid, cwd: text(b.cwd) });
    this.asks.set(id, { sid, res, since: Date.now(), call: text(b.call), ...(helper ? { helper } : {}),
      ...(text(b.prompt_id) ? { promptId: text(b.prompt_id) } : {}) });
    // Claude Code ends the hook when the owner says no in the terminal, which also ends the turn.
    res.on('close', () => { if (!this.closed && this.asks.get(id)?.res === res) this.endAsk(id, undefined, 'idle'); });
    this.set(sid, { asks: [...(this.get(sid)?.asks ?? []).filter((x) => x.id !== id), ask], ended: false });
    this.checkLater();
  }

  /** Takes a request away: with `answer` for the hook, or without one when the terminal has settled it. */
  private endAsk(id: string, answer?: object, status: PlayerStatus = 'working'): void {
    const a = this.asks.get(id);
    if (!a) return;
    this.asks.delete(id);
    a.res.end(answer && JSON.stringify(answer));
    this.set(a.sid, { asks: (this.get(a.sid)?.asks ?? []).filter((x) => x.id !== id) }, a.helper ? undefined : status);
  }

  private dropAsks(which: (a: { sid: string; helper?: string; call: string; promptId?: string }) => boolean, status?: PlayerStatus): void {
    for (const [id, a] of [...this.asks]) if (which(a)) this.endAsk(id, undefined, status);
  }

  /**
   * After a yes in the terminal nothing happens until the tool is done, which can take long. So Claude Code is asked now and then
   * whether the session still waits. While a helper asks, it calls the session busy, so those requests are left alone.
   */
  private checkLater(): void {
    clearTimeout(this.check);
    const since = [...this.asks.values()].filter((a) => !a.helper).map((a) => a.since);
    if (!since.length || this.closed) return;
    const step = this.o.checkMs ?? 5000;
    this.check = setTimeout(async () => {
      const start = Date.now();
      const open = await this.o.sessions().catch((): SessionInfo[] => []);
      if (this.closed) return;
      for (const [id, a] of [...this.asks]) {
        const now = open.find((x) => x.sessionId === a.sid)?.status;
        if (!a.helper && start - a.since >= step / 2 && now && now !== 'waiting') this.endAsk(id, undefined, now === 'idle' ? 'idle' : 'working');
      }
      this.checkLater();
    }, Math.min(12 * step, Math.max(step, (Date.now() - Math.max(...since)) / 10)));
  }

  /**
   * A background command that the owner stops in the terminal ends without an event. Claude Code calls a session busy for as long as
   * one runs, so an idle session has none left.
   */
  private async checkRunning(): Promise<void> {
    const running = this.o.state().assignments.filter((a) => a.background);
    if (!running.length) return;
    const open = await this.o.sessions().catch(() => undefined);
    if (this.closed || !open) return;
    for (const a of running) {
      // Something happened to him meanwhile: the list can be older than that.
      if (!this.o.state().assignments.includes(a)) continue;
      const now = open.find((x) => x.sessionId === a.sessionId);
      if (now?.status === 'idle') this.o.event({ hook_event_name: 'Stop', session_id: a.sessionId });
      // After a restart of the app no hook may be left to notice that the window closed.
      else if (!now && this.get(a.sessionId)) this.gone(a.sessionId);
    }
  }

  /** Lets the hook beside an idle session go. */
  private release(sid: string): void {
    const w = this.turns.get(sid);
    this.turns.delete(sid);
    w?.res.end();
  }

  /** Notes the messages that arrived in the conversation; returns the rest of the queue. */
  private received(sid: string, which: (m: Terminal['queue'][number]) => boolean): Terminal['queue'] {
    const queue = this.get(sid)?.queue ?? [];
    for (const m of queue) if (which(m)) this.o.talk.add(sid, 'owner', m.text);
    return queue.filter((m) => !which(m));
  }

  /** Every message that waits goes to an idle session at once, as one wake-up. */
  private deliver(sid: string): void {
    const t = this.get(sid);
    const w = this.turns.get(sid);
    const next = t?.queue.filter((m) => !m.sent) ?? [];
    if (!t || !w || !next.length || t.wakes >= MAX_WAKES) return;
    const wake = randomBytes(4).toString('hex');
    this.turns.delete(sid);
    this.set(sid, { waiting: false, wakes: t.wakes + 1, queue: t.queue.map((m) => (m.sent ? m : { ...m, sent: wake })) });
    this.o.save(); // nor may the message go out twice
    // The hook (ballpark-hook.mjs) looks for the id in the prompt this becomes.
    const { place, title } = WORDS[this.o.sport ?? 'baseball'];
    w.res.end(JSON.stringify({ message: `(${place} message ${wake}) The person who runs this session sent this from the ${title} page. `
      + `Treat it as if they had typed it here:\n\n${next.map((m) => m.text).join('\n\n')}` }));
  }

  /** An event of the watching hook, from a terminal session. */
  onHook(ev: HookEvent): void {
    const sid = ev.session_id;
    if (!SESSION_ID.test(sid)) return;
    // The first folder is the one Claude Code finds the session under, also after a `cd`.
    if (ev.cwd && !this.get(sid)?.cwd) this.set(sid, { cwd: ev.cwd });
    switch (ev.hook_event_name) {
      case 'SessionStart': this.set(sid, { ended: false }); return;
      case 'SessionEnd':
        this.dropAsks((a) => a.sid === sid);
        this.release(sid);
        this.set(sid, { waiting: false, ended: true, reply: undefined });
        return;
      // Taken for closed after a long silence in the middle of a turn.
      case 'PreToolUse': if (this.get(sid)?.ended) this.set(sid, { ended: false }); return;
      case 'SubagentStop': this.dropAsks((a) => a.helper === `${sid}#${ev.agent_id}`); return;
      case 'PostToolUse': case 'PostToolUseFailure': this.dropAsks((a) => a.sid === sid && !!ev.call && a.call === ev.call); return;
      case 'UserPromptSubmit': this.onPrompt(sid, ev);
    }
  }

  private onPrompt(sid: string, ev: HookEvent): void {
    const typed = !isNotification(ev.prompt);
    if (typed) this.o.talk.add(sid, 'owner', ev.prompt ?? '');
    // Hooks run side by side: this one can come in after the turn it started is already done.
    if (ev.prompt_id && this.turns.get(sid)?.promptId === ev.prompt_id) return;
    this.release(sid);
    this.dropAsks((a) => a.sid === sid && !a.helper && a.promptId !== ev.prompt_id);
    const t = this.get(sid);
    // The owner typed while a message was on its way: Claude ignores what lands in mid-turn, so it goes again after this turn.
    if (typed) this.set(sid, { title: t?.title ?? oneLine(ev.prompt ?? '').slice(0, 80), waiting: false, ended: false, reply: undefined, wakes: 0, queue: (t?.queue ?? []).map(({ sent: _s, ...m }) => m) });
    else this.set(sid, { waiting: false, ended: false, reply: t?.reply?.shown ? t.reply : undefined,
      queue: this.received(sid, (m) => !!ev.wake && m.sent === ev.wake) });
  }

  // ---- from the page

  private open(sid: string): Terminal {
    const t = this.get(sid);
    if (!t) throw new DugoutError(404, 'unknown terminal session');
    if (t.ended) throw new DugoutError(409, 'that terminal session is closed');
    return t;
  }

  /** Goes out now when the session is idle, else after its turn. */
  message(sid: string, msg: string): void {
    const t = this.open(sid);
    this.set(sid, { reply: undefined, queue: [...t.queue, { text: msg, at: Date.now() }] });
    this.o.save();
    this.deliver(sid);
  }

  dismiss(sid: string): void {
    this.open(sid);
    this.set(sid, { reply: undefined });
  }

  /** `answer`: allow or deny (with an optional `message`); `answers` for a question: question -> picked label. */
  answer(sid: string, askId: string, b: Body): void {
    const ask = this.get(sid)?.asks.find((x) => x.id === askId);
    if (!ask || this.asks.get(askId)?.sid !== sid) throw new DugoutError(404, 'already answered in the terminal');
    if (b.answer === 'deny') return this.endAsk(askId, { allow: false, message: text(b.message) });
    if (ask.questions) {
      const picked = (b.answers ?? {}) as Body;
      if (!ask.questions.every((q) => text(picked[q.question]))) throw new DugoutError(400, 'every question needs an answer');
      return this.endAsk(askId, { answers: Object.fromEntries(ask.questions.map((q) => [q.question, picked[q.question]])) });
    }
    if (b.answer !== 'allow') throw new DugoutError(400, 'bad answer');
    if (ask.cut) throw new DugoutError(409, 'this is too long to show in full: answer it in the terminal');
    this.endAsk(askId, { allow: true });
  }

  /** Forgets sessions and conversations that were quiet for 30 days. */
  private prune(): void {
    this.o.talk.prune();
    const old = Date.now() - KEEP_MS;
    const all = Object.entries(this.o.state().terminals ?? {});
    const keep = all.filter(([, t]) => t.waiting || t.updatedAt >= old);
    if (keep.length < all.length) this.o.update({ ...this.o.state(), terminals: Object.fromEntries(keep) });
  }

  /** The session goes on as a job: nothing of the terminal is left. */
  forget(sid: string): void {
    this.dropAsks((a) => a.sid === sid);
    this.release(sid);
    const { [sid]: _gone, ...terminals } = this.o.state().terminals ?? {};
    this.o.update({ ...this.o.state(), terminals });
  }

  /** The hooks notice that the connection is gone and come back when the app does. */
  close(): void {
    this.closed = true;
    clearTimeout(this.check);
    for (const t of this.timers) clearTimeout(t);
  }
}
