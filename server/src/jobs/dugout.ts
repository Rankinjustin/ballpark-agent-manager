import { randomBytes } from 'node:crypto';
import { redact } from '@bb/shared';
import type { BallparkState, DugoutItem, Job, JobEvent } from '@bb/shared';

export const WAIT_MS = 25_000;
export const STOPPED = '__stopped__';
const TEXT_MAX = 20_000;
const STEP_MAX = 200;

/** A refused request; `status` is the HTTP code the route answers with. */
export class DugoutError extends Error {
  constructor(readonly status: number, msg: string) { super(msg); this.name = 'DugoutError'; }
}

export type WaitResult = { answer: string } | { pending: true };
export const DUGOUT_KINDS: DugoutItem['kind'][] = ['question', 'plan', 'permission'];

/** Where another command, or the first word of one (`TOKEN= rm x`), can begin. */
const BEGINS = /([;&|<>()`$\n]|=\s+)/;

/**
 * A request as its card shows it: what looks like a secret is masked (and the card says so), and a very long one is cut. A mask may not
 * hide a piece of a command (`--token=$(...)`) from the owner who allows it, so what he allows is masked piece by piece.
 */
export function cardText(raw: string, kind?: DugoutItem['kind']): { text: string; cut?: boolean } {
  const full = kind === 'permission' ? raw.split(BEGINS).map(redact).join('') : redact(raw);
  const note = full === raw ? '' : '\n\n(Parts that look like secrets are shown as •••.)';
  return full.length > TEXT_MAX ? { text: full.slice(0, TEXT_MAX) + '\n… (too long to show in full)' + note, cut: true } : { text: full + note };
}

/** A job whose process is gone (until a resume); its MCP calls get `__stopped__`. */
const stopped = (j: Job) => j.phase === 'resting' || j.phase === 'broken';

/**
 * The dugout: questions, plans and permission prompts from a job's MCP server, and the owner's answers. Items live in
 * the job state (persisted with it); this module only adds the long-poll waiters. Feed it every JobEvent through
 * `onJobEvent` after the state has applied it.
 */
export class Dugout {
  private waiters = new Map<string, Set<(r: WaitResult) => void>>();

  constructor(private o: { state: () => BallparkState; emit: (ev: JobEvent) => void; waitMs?: number }) {}

  private job(jobId: string): Job {
    const j = this.o.state().jobs.find((x) => x.id === jobId);
    if (!j) throw new DugoutError(404, 'unknown job');
    return j;
  }

  /** Opens an item, from the job's own player or from `helper` (its session key). A stopped job is refused with 409. */
  ask(jobId: string, kind: DugoutItem['kind'], text: string, helper?: string): string {
    const j = this.job(jobId);
    if (stopped(j)) throw new DugoutError(409, 'job stopped');
    const id = randomBytes(6).toString('hex');
    const item: DugoutItem = { id, kind, ...cardText(text, kind), createdAt: Date.now(), ...(helper ? { helper } : {}) };
    this.o.emit({ type: 'dugout', id: jobId, item });
    return id;
  }

  /** The item, when it can take this answer. */
  open(jobId: string, itemId: string, answer: string): DugoutItem {
    const item = this.job(jobId).dugout.find((d) => d.id === itemId);
    if (!item) throw new DugoutError(404, 'unknown item');
    if (item.answer !== undefined) throw new DugoutError(409, 'already answered');
    if (item.cut && item.kind === 'permission' && /^\s*allow\s*$/i.test(answer)) {
      throw new DugoutError(409, 'this is too long to show in full, so it can\'t be allowed');
    }
    return item;
  }

  answer(jobId: string, itemId: string, answer: string): void {
    this.open(jobId, itemId, answer);
    this.o.emit({ type: 'answered', id: jobId, itemId, answer });
  }

  step(jobId: string, step: string): void {
    this.job(jobId);
    this.o.emit({ type: 'step', id: jobId, step: redact(step.replace(/\s+/g, ' ')).trim().slice(0, STEP_MAX) });
  }

  /**
   * The answer if there is one, else waits up to `waitMs` for it and then reports `pending`. `onClose` lets the
   * caller drop the waiter when its HTTP request goes away.
   */
  wait(jobId: string, itemId: string, onClose?: (drop: () => void) => void): Promise<WaitResult> {
    const j = this.job(jobId);
    const item = j.dugout.find((d) => d.id === itemId);
    if (!item) return Promise.reject(new DugoutError(404, 'unknown item'));
    if (item.answer !== undefined) return Promise.resolve({ answer: item.answer });
    if (stopped(j)) return Promise.resolve({ answer: STOPPED });
    const key = `${jobId}/${itemId}`;
    return new Promise((resolve) => {
      let set = this.waiters.get(key);
      if (!set) this.waiters.set(key, (set = new Set()));
      const done = (r: WaitResult) => { clearTimeout(timer); drop(); resolve(r); };
      const drop = () => {
        set!.delete(done);
        if (set!.size === 0 && this.waiters.get(key) === set) this.waiters.delete(key);
      };
      const timer = setTimeout(() => done({ pending: true }), this.o.waitMs ?? WAIT_MS);
      set.add(done);
      onClose?.(() => { clearTimeout(timer); drop(); });
    });
  }

  /**
   * Releases waiters on answers. A job that ended its work answers its open items with `__stopped__`, so nothing waits
   * forever and a resume starts with an empty dugout.
   */
  onJobEvent(ev: JobEvent): void {
    if (ev.type === 'answered') {
      for (const w of [...(this.waiters.get(`${ev.id}/${ev.itemId}`) ?? [])]) w({ answer: ev.answer });
      return;
    }
    if (ev.type === 'dismissed' || ev.type === 'died' || ev.type === 'finished') {
      const j = this.o.state().jobs.find((x) => x.id === ev.id);
      for (const d of j?.dugout ?? []) {
        if (d.answer === undefined) this.o.emit({ type: 'answered', id: ev.id, itemId: d.id, answer: STOPPED });
      }
    }
  }

  /** Answers every waiter `pending` (server shutdown); the MCP servers re-poll. */
  close(): void {
    for (const set of [...this.waiters.values()]) for (const w of [...set]) w({ pending: true });
  }
}
