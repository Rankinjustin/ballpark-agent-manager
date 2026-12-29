const MAX = 80;

const MASK = '•••';

/** Masks credentials in free text (flags, name=value, auth headers, URL passwords, well-known token shapes). */
export function redact(text: string): string {
  return text
    .replace(/Authorization:\s*\S+(\s+\S+)?/gi, 'Authorization: ' + MASK)
    .replace(/(--?(?:[\w-]*-)?(?:token|password|passwd|pwd|secret|api[-_]?key|auth[\w-]*)[=\s]+)\S+/gi, '$1' + MASK)
    .replace(/(\b\w*(?:token|secret|password|passwd|key)\w*=)\S+/gi, '$1' + MASK)
    .replace(/(\bapi[_-]?key["']?\s*[:=]\s*)(?!•••)\S+/gi, '$1' + MASK)
    .replace(/(\b(?:token|secret|password|passwd)["']?\s*=\s*)(?!•••)\S+/gi, '$1' + MASK)
    // `name: value` is common in prose ("token: 3 left", "secret: santa list"), so after a colon only a quoted value,
    // one with a digit or symbol (4+ chars), or a long run (16+ chars) is masked.
    .replace(/(\b(?:token|secret|password|passwd)["']?\s*:\s*)(?!•••)(?:"[^"]*"|'[^']*'|(?=[\w.~+/=-]*[\d.~+/=-])[\w.~+/=-]{4,}|[\w.~+/=-]{16,})/gi,
      '$1' + MASK)
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer ' + MASK)
    .replace(/:\/\/[^/\s:@]+:[^@\s]+@/g, '://' + MASK + '@')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, MASK)
    .replace(/\b[sr]k_(?:live|test)_[A-Za-z0-9]{8,}/g, MASK)
    .replace(/\bgh[pousr]_[A-Za-z0-9]{8,}/g, MASK)
    .replace(/\bgithub_pat_[A-Za-z0-9_]{8,}/g, MASK)
    .replace(/\bglpat-[A-Za-z0-9_-]{8,}/g, MASK)
    .replace(/\bnpm_[A-Za-z0-9]{36}\b/g, MASK)
    .replace(/\bAIza[0-9A-Za-z_-]{35}/g, MASK)
    .replace(/\bxox[abprs]-[A-Za-z0-9-]{8,}/g, MASK)
    .replace(/\bAKIA[0-9A-Z]{12,}/g, MASK)
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, MASK);
}

const clip = (s: string, n: number): string => {
  const t = redact(s.replace(/\s+/g, ' ')).trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const base = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
const firstLine = (s: string): string => s.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';

function hostOf(url: string): string {
  try { return new URL(url).hostname; } catch { return clip(url, 40); }
}

/** Short, human-readable description of a tool call. Never includes file contents; max 80 chars. */
export function describeActivity(toolName: string, input?: Record<string, unknown>): string {
  if (input === undefined) return clip(toolName, MAX);
  const i = input;
  let out: string;
  switch (toolName) {
    case 'Read': out = 'Reading ' + base(str(i.file_path)); break;
    case 'Edit': case 'MultiEdit': out = 'Editing ' + base(str(i.file_path)); break;
    case 'Write': out = 'Writing ' + base(str(i.file_path)); break;
    case 'NotebookEdit': out = 'Editing notebook ' + base(str(i.notebook_path || i.file_path)); break;
    case 'Bash': case 'PowerShell': {
      const d = str(i.description);
      out = d ? 'Running: ' + d : 'Running ' + clip(firstLine(str(i.command)), 60);
      break;
    }
    case 'Grep': out = 'Searching for ' + str(i.pattern); break;
    case 'Glob': out = 'Finding files ' + str(i.pattern); break;
    case 'WebFetch': out = 'Fetching ' + hostOf(str(i.url)); break;
    case 'WebSearch': out = 'Searching the web: ' + str(i.query); break;
    case 'Agent': case 'Task':
      out = 'Sending a helper: ' + (str(i.description) || str(i.subagent_type)); break;
    case 'Skill': out = 'Using skill ' + str(i.skill); break;
    case 'TodoWrite': out = 'Updating the to-do list'; break;
    default: {
      const m = /^mcp__(.+?)__(.+)$/.exec(toolName);
      out = m ? `${m[2]} (${m[1]})` : toolName;
    }
  }
  return clip(out, MAX);
}

/** A prompt that Claude Code wrote itself (a background task is done, a hook woke the session, a helper reports), not the owner. */
export const isNotification = (prompt: string | undefined): boolean => /^\s*<(task-notification|agent-message)\b/.test(prompt ?? '');

/** A permission request in full, as the owner reads it before allowing it: the tool, then every input. */
export function describeRequest(tool: string, input: Record<string, unknown>): string {
  return [tool, ...Object.entries(input).map(([k, v]) => {
    const t = typeof v === 'string' ? v : JSON.stringify(v);
    return `${k}:${t.includes('\n') ? '\n' : ' '}${t}`;
  })].join('\n');
}
