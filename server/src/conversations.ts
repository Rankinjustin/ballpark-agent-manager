import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { redact, type ConversationLine } from '@bb/shared';

/** Session ids become file names. */
const SESSION_ID = /^[\w-]{1,100}$/;
export const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
/** Lines of talk the page gets. */
const TALK_MAX = 200;

/**
 * What was said in each Claude session since the app first saw it, and the files its edit tools changed. One file per session id,
 * which stays the same when a session moves between a terminal and the app.
 */
export class Conversations {
  private readonly dir: string;
  constructor(dataDir: string) { this.dir = join(dataDir, 'conversations'); }

  private file(sid: string): string { return join(this.dir, sid + '.jsonl'); }

  add(sid: string | undefined, who: ConversationLine['who'], raw: string): void {
    if (!sid || !SESSION_ID.test(sid) || !raw.trim()) return;
    const line: ConversationLine = { at: Date.now(), who, text: redact(raw) };
    try {
      mkdirSync(this.dir, { recursive: true });
      appendFileSync(this.file(sid), JSON.stringify(line) + '\n', { mode: 0o600 });
    } catch (e) { console.error('conversation not saved', e); }
  }

  /** Each changed file once, then the talk. */
  read(sid: string): ConversationLine[] {
    if (!SESSION_ID.test(sid) || !existsSync(this.file(sid))) return [];
    const all = readFileSync(this.file(sid), 'utf8').split('\n')
      .flatMap((l) => { try { return [JSON.parse(l) as ConversationLine]; } catch { return []; } });
    const files = new Map(all.filter((l) => l.who === 'file').map((l) => [l.text, l]));
    return [...files.values(), ...all.filter((l) => l.who !== 'file').slice(-TALK_MAX)];
  }

  /** Forgets conversations that were quiet for 30 days. */
  prune(): void {
    for (const f of existsSync(this.dir) ? readdirSync(this.dir) : []) {
      try { if (statSync(join(this.dir, f)).mtimeMs < Date.now() - KEEP_MS) rmSync(join(this.dir, f)); } catch { /* next day */ }
    }
  }
}
