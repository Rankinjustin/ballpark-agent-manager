import { redact } from '@bb/shared';

export const FEED_MAX = 160;

/** Collapses whitespace, masks secrets and clips to the feed width. */
export function feedLine(s: string): string {
  const t = redact(s.replace(/\s+/g, ' ')).trim();
  return t.length > FEED_MAX ? t.slice(0, FEED_MAX - 1) + '…' : t;
}

type Block = { type?: string; text?: unknown; name?: unknown };

/**
 * Reads one stdout line of `claude --output-format stream-json --verbose`:
 * `system`/`init` carries `session_id`, `assistant` carries content blocks, `result` ends a turn.
 */
export function parseStreamLine(line: string): { sessionId?: string; feed?: string; result?: string; error?: string;
  /** Full text blocks of an assistant message. */
  said?: string } {
  let m: Record<string, any>;
  try { m = JSON.parse(line); } catch { return {}; }
  if (!m || typeof m !== 'object') return {};
  if (m.type === 'system' && m.subtype === 'init' && typeof m.session_id === 'string') return { sessionId: m.session_id };
  if (m.type === 'assistant') {
    const blocks: Block[] = Array.isArray(m.message?.content) ? m.message.content : [];
    const parts = blocks.flatMap((b) => {
      if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) return [b.text];
      if (b.type === 'tool_use' && typeof b.name === 'string') return [b.name];
      return [];
    });
    const said = blocks.flatMap((b) => (b.type === 'text' && typeof b.text === 'string' && b.text.trim() ? [b.text] : []));
    return parts.length ? { feed: feedLine(parts.join(' · ')), ...(said.length ? { said: said.join('\n') } : {}) } : {};
  }
  if (m.type === 'result') {
    const text = typeof m.result === 'string' ? m.result : '';
    if (m.is_error === true) return { error: text || String(m.subtype ?? 'error') };
    return { result: text };
  }
  return {};
}
