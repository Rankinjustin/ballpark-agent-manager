#!/usr/bin/env node
// Ballpark MCP server (stdio). A job's `claude` process starts it from the job's mcp.json; it relays the player's
// questions, plans, steps and permission prompts to the ballpark server and waits for the answers. Questions and plans go
// to the manager agent when the job belongs to a goal, else to the owner; permission prompts always go to the owner.
// Stdout carries MCP frames only: every log line goes to stderr.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

console.log = console.error;
console.info = console.error;
console.warn = console.error;
console.debug = console.error;

const JOB = process.env.BALLPARK_JOB ?? '';
/** This job's own secret; it opens only this job's /api/mcp routes (the global API token never reaches a job). */
const SECRET = process.env.BALLPARK_JOB_SECRET ?? '';
const BASE = (process.env.BALLPARK_URL ?? 'http://127.0.0.1:4410').replace(/\/+$/, '');
/** Longer than the server's 25 s long poll, so a normal poll never hits it. */
const REQUEST_TIMEOUT_MS = 40_000;
const BACKOFF_MIN_MS = Number(process.env.BALLPARK_MCP_BACKOFF_MS) || 500;
const BACKOFF_MAX_MS = 10_000;
const STOPPED = '__stopped__';
const STOPPED_TEXT = 'This job was stopped.';

const log = (msg: string) => process.stderr.write(`[ballpark-mcp ${JOB}] ${msg}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A refusal from the server (4xx) that retrying won't fix. */
class Refused extends Error {
  constructor(readonly status: number, msg: string) { super(msg); }
}

/**
 * One call to the ballpark server. Network errors (connection refused), timeouts and 5xx are retried with backoff;
 * 4xx is thrown as `Refused`.
 */
async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let delay = BACKOFF_MIN_MS;
  for (;;) {
    try {
      const res = await fetch(BASE + path, {
        method,
        headers: { 'x-ballpark-job-secret': SECRET, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const text = await res.text();
      if (res.ok) return (text ? JSON.parse(text) : {}) as T;
      if (res.status < 500) throw new Refused(res.status, `${method} ${path}: ${res.status} ${text}`);
      log(`${method} ${path}: ${res.status}, retrying`);
    } catch (e) {
      if (e instanceof Refused) throw e;
      log(`${method} ${path}: ${(e as Error).message}, retrying in ${delay} ms`);
    }
    await sleep(delay);
    delay = Math.min(delay * 2, BACKOFF_MAX_MS);
  }
}

const jobPath = (rest: string) => `/api/mcp/${encodeURIComponent(JOB)}/${rest}`;

/**
 * Refusals that mean this job is over: 401/403 (its secret is no longer accepted), 404 (the job or item is gone,
 * e.g. after a server restart, which ends every job) and 409 (pulled, safe or died).
 */
const isStopped = (e: unknown) => e instanceof Refused && [401, 403, 404, 409].includes(e.status);

/** Puts an item in the dugout and waits (long-poll loop) for the manager's answer; `__stopped__` when the job is gone. */
async function askAndWait(kind: 'question' | 'plan' | 'permission', text: string): Promise<string> {
  let itemId: string;
  try {
    ({ itemId } = await call<{ itemId: string }>('POST', jobPath('ask'), { kind, text }));
  } catch (e) {
    if (isStopped(e)) return STOPPED;
    throw e;
  }
  for (;;) {
    try {
      const r = await call<{ answer?: string; pending?: boolean }>('GET', jobPath(`wait/${encodeURIComponent(itemId)}`));
      if (typeof r.answer === 'string') return r.answer;
    } catch (e) {
      if (isStopped(e)) return STOPPED;
      throw e;
    }
  }
}

const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] });

/** A one-line summary of a tool call for the dugout (the server redacts it). */
export function summarize(toolName: string, input: Record<string, unknown>): string {
  const pick = ['command', 'file_path', 'notebook_path', 'path', 'url', 'pattern', 'description']
    .map((k) => input[k]).find((v) => typeof v === 'string') as string | undefined;
  const raw = pick ?? JSON.stringify(input);
  const one = raw.replace(/\s+/g, ' ').trim();
  return `${toolName}: ${one.length > 300 ? one.slice(0, 299) + '…' : one}`;
}

const server = new McpServer({ name: 'ballpark', version: '0.1.0' });

server.registerTool('ask_manager', {
  description: 'Ask the manager, who runs the team, a question and wait for the answer. Use this for every question; '
    + 'never ask in plain text.',
  inputSchema: { question: z.string().min(1) },
}, async ({ question }) => {
  const a = await askAndWait('question', question);
  return text(a === STOPPED ? STOPPED_TEXT : a);
});

server.registerTool('submit_plan', {
  description: 'Submit your plan to the manager before changing anything. Returns "approved", '
    + '"approved with changes: ..." (go ahead and apply them), or what has to change (revise the plan and submit it again).',
  inputSchema: { plan: z.string().min(1) },
}, async ({ plan }) => {
  const a = await askAndWait('plan', plan);
  if (a === STOPPED) return text(STOPPED_TEXT);
  return text(/^\s*approved\s*$/i.test(a) ? 'approved' : a);
});

server.registerTool('report_step', {
  description: 'Tell the ballpark which step of the job you are on (a short phrase).',
  inputSchema: { step: z.string().min(1) },
}, async ({ step }) => {
  try {
    await call('POST', jobPath('step'), { step });
  } catch (e) {
    if (isStopped(e)) return text(STOPPED_TEXT);
    throw e;
  }
  return text('ok');
});

server.registerTool('permission', {
  description: 'Permission prompt handler (used by --permission-prompt-tool). Asks the owner to allow or deny.',
  inputSchema: {
    tool_name: z.string(),
    input: z.record(z.string(), z.unknown()),
    tool_use_id: z.string().optional(),
  },
}, async ({ tool_name, input }) => {
  const a = await askAndWait('permission', summarize(tool_name, input));
  const allow = /^\s*allow\s*$/i.test(a);
  const result = allow ? { behavior: 'allow', updatedInput: input }
    : { behavior: 'deny',
      message: a === STOPPED ? STOPPED_TEXT
        : /^\s*deny\s*$/i.test(a) ? 'The owner denied this action.' : `The owner denied this action: ${a}` };
  return text(JSON.stringify(result));
});

process.on('unhandledRejection', (e) => log(`unhandled: ${(e as Error)?.message ?? e}`));
await server.connect(new StdioServerTransport());
log(`connected (server ${BASE})`);
