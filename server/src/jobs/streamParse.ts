import { redact } from '@bb/shared';

export const FEED_MAX = 160;

/** Collapses whitespace, masks secrets and clips to the feed width. */
export function feedLine(s: string): string {
  const t = redact(s.replace(/\s+/g, ' ')).trim();
  return t.length > FEED_MAX ? t.slice(0, FEED_MAX - 1) + '…' : t;
}

type Block = { type?: string; text?: unknown; name?: unknown; id?: unknown };

export interface StreamInfo { sessionId?: string; feed?: string; result?: string; error?: string;
  /** Set on a helper's line: the Agent call that started it. */
  parent?: string;
  /** Ids of the tool calls in the line. */
  calls?: string[];
  /** A helper started: its Agent call and its agent id (the `agent_id` of its hook events). */
  helper?: { call: string; agent: string };
  /** How many helpers now run in the background (background shell commands don't count). */
  background?: number }

/**
 * Reads one stdout line of `claude --output-format stream-json --verbose`:
 * `system`/`init` carries `session_id`, `assistant` carries content blocks, `result` ends a turn. Helpers show up as tasks of
 * type `local_agent`.
 */
export function parseStreamLine(line: string): StreamInfo {
  let m: Record<string, any>;
  try { m = JSON.parse(line); } catch { return {}; }
  if (!m || typeof m !== 'object') return {};
  if (m.type === 'system' && m.subtype === 'init' && typeof m.session_id === 'string') return { sessionId: m.session_id };
  if (m.type === 'system' && m.subtype === 'task_started' && m.task_type === 'local_agent') {
    return { helper: { call: String(m.tool_use_id), agent: String(m.task_id) } };
  }
  if (m.type === 'system' && m.subtype === 'background_tasks_changed' && Array.isArray(m.tasks)) {
    return { background: m.tasks.filter((t: { task_type?: unknown } | null) => t?.task_type === 'local_agent').length };
  }
  if (m.type === 'assistant') {
    const blocks: Block[] = Array.isArray(m.message?.content) ? m.message.content : [];
    const parts = blocks.flatMap((b) => {
      if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) return [b.text];
      if (b.type === 'tool_use' && typeof b.name === 'string') return [b.name];
      return [];
    });
    const calls = blocks.flatMap((b) => (b.type === 'tool_use' && typeof b.id === 'string' ? [b.id] : []));
    return { ...(parts.length ? { feed: feedLine(parts.join(' · ')) } : {}), ...(calls.length ? { calls } : {}),
      ...(typeof m.parent_tool_use_id === 'string' ? { parent: m.parent_tool_use_id } : {}) };
  }
  if (m.type === 'result') {
    const text = typeof m.result === 'string' ? m.result : '';
    if (m.is_error === true) return { error: text || String(m.subtype ?? 'error') };
    return { result: text };
  }
  return {};
}
