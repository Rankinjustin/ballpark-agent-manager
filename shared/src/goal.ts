import { redact } from './activity';
import type { GoalTool } from './types';

export const GOAL_MAX = 90;
/** How many recent tool calls the phase and subject look at. */
export const GOAL_TOOLS = 8;

export interface GoalContext {
  /** Latest meaningful prompt, or for a subagent the parent's Agent description. */
  purpose?: string;
  /** Subagent type (children only). */
  agentType?: string;
  /** Git branch of the working folder, if known. */
  branch?: string;
  /** Session is in plan mode. */
  plan?: boolean;
  /** Oldest first; only the last GOAL_TOOLS are used. */
  tools: GoalTool[];
}

const TICKET_RE = /\b[A-Z][A-Z0-9]{1,9}-\d+\b/;
const AFFIRM_RE =
  /^((yes|yep|yeah|ok|okay|continue|go ahead|proceed|sure|do it|go on|looks good|lgtm)\b[\s,.!]*)+(please|thanks|now)?[\s.!]*$/i;
const BUILD_RE = /\b(build|add|create|implement)/i;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const READ_TOOLS = new Set(['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch']);

/** Prefixes that look like ticket keys but are standards, products or units (UTF-8, SHA-256, HTTP-2, ...). */
const NOT_TICKETS = new Set(['UTF', 'ISO', 'SHA', 'MD', 'GPT', 'COVID', 'AES', 'RSA', 'HTTP', 'HTTPS', 'X', 'TLS',
  'SSL', 'IPV', 'CVE', 'RFC', 'PDF', 'USB', 'LLM', 'GMT', 'UTC', 'ES', 'ECMA', 'WIN', 'AVX']);

/** First ticket key (like ABC-123 or WEB-42) in the text, if any; known non-ticket prefixes are skipped. */
export function findTicket(text: string | undefined): string | undefined {
  if (!text) return undefined;
  for (const m of text.matchAll(new RegExp(TICKET_RE.source, 'g'))) {
    if (!NOT_TICKETS.has(m[0].slice(0, m[0].lastIndexOf('-')))) return m[0];
  }
  return undefined;
}

/** A prompt worth remembering as the session's purpose: 12+ characters and not just "yes", "ok", "continue"... */
export function isMeaningfulPrompt(prompt: string | undefined): boolean {
  const t = (prompt ?? '').trim();
  return t.length >= 12 && !AFFIRM_RE.test(t);
}

/** The most recent classified tool decides the phase; plain Bash, skills and the like are neutral. */
function toolPhase(t: GoalTool, ticket: string | undefined, purpose: string): string | undefined {
  if (t.test) return 'Testing';
  if (EDIT_TOOLS.has(t.name)) return !ticket && BUILD_RE.test(purpose) ? 'Building' : 'Fixing';
  if (t.name === 'Agent' || t.name === 'Task') return 'Coordinating helpers on';
  if (READ_TOOLS.has(t.name)) return 'Researching';
  return undefined;
}

/** Four-to-six word summary of a prompt: the leading slash command and any ticket key are dropped, 5 words kept. */
function summarize(purpose: string): string {
  const words = purpose.replace(/^\s*\/\S+\s*/, '').replace(new RegExp(TICKET_RE.source, 'g'), ' ')
    .split(/\s+/).filter((w) => /[\w]/.test(w));
  return words.slice(0, 5).join(' ');
}

/** The file or folder touched most in `tools` (ties go to the most recent). */
function mostTouched(tools: GoalTool[]): string | undefined {
  const counts = new Map<string, number>();
  for (const t of tools) if (t.target) counts.set(t.target, (counts.get(t.target) ?? 0) + 1);
  let best: string | undefined;
  let n = 0;
  for (const t of tools) {
    const c = t.target ? counts.get(t.target)! : 0;
    if (t.target && c >= n) { best = t.target; n = c; }
  }
  return best;
}

/**
 * One sentence about what a player is doing for the long run: "<Phase> <subject> for <TICKET>", or
 * "<Phase> <subject>" with no ticket; at most 90 chars and already redacted.
 *
 * Phase, first match wins: Planning (plan mode, or purpose starts with "plan"/"design"); Reviewing (agent type or
 * purpose mentions "review"); then the phase of the newest classified tool in the last 8 calls: test run =
 * Testing, Edit/Write = Fixing (Building when there is no ticket and the purpose says build/add/create/implement),
 * Agent/Task = "Coordinating helpers on", Read/Grep/Glob/Web = Researching. With no such tool: Building if the
 * purpose says build/add/create/implement and there is no ticket, else "Working on".
 * Subject: the file or folder touched most in those calls, else the first five words of the purpose, else "the task".
 * Ticket: first ticket key in the git branch, else in the purpose.
 */
export function describeGoal(ctx: GoalContext): string {
  const purpose = ctx.purpose ?? '';
  const ticket = findTicket(ctx.branch) ?? findTicket(purpose);
  const tools = ctx.tools.slice(-GOAL_TOOLS);
  let phase: string | undefined;
  if (ctx.plan || /^\s*\/?(plan|design)/i.test(purpose)) phase = 'Planning';
  else if (/(review)/i.test(ctx.agentType ?? '') || /(review)/i.test(purpose)) phase = 'Reviewing';
  else {
    for (let i = tools.length - 1; i >= 0 && !phase; i--) phase = toolPhase(tools[i]!, ticket, purpose);
    phase ??= !ticket && BUILD_RE.test(purpose) ? 'Building' : 'Working on';
  }
  const subject = mostTouched(tools) ?? (summarize(purpose) || 'the task');
  const sentence = redact(`${phase} ${subject}${ticket ? ' for ' + ticket : ''}`);
  return sentence.length > GOAL_MAX ? sentence.slice(0, GOAL_MAX - 1) + '…' : sentence;
}
