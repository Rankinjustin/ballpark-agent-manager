#!/usr/bin/env node
// MCP server (stdio) of a goal's manager agent. Every tool is one POST to the ballpark server, which decides whether it
// is allowed; the reply, or the refusal, is the tool's text. Stdout carries MCP frames only.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const BASE = (process.env.BALLPARK_URL ?? 'http://127.0.0.1:4410').replace(/\/+$/, '');
const ROUTE = `${BASE}/api/mcp/${encodeURIComponent(process.env.BALLPARK_JOB ?? '')}/team/`;

const server = new McpServer({ name: 'manager', version: '0.1.0' });

function tool(name: string, description: string, inputSchema: z.ZodRawShape = {}): void {
  server.registerTool(name, { description, inputSchema }, async (args: Record<string, unknown>) => {
    let text: string;
    let isError = true;
    try {
      const r = await fetch(ROUTE + name, { method: 'POST', body: JSON.stringify(args), signal: AbortSignal.timeout(30_000),
        headers: { 'content-type': 'application/json', 'x-ballpark-job-secret': process.env.BALLPARK_JOB_SECRET ?? '' } });
      const v = await r.json() as { text?: string; error?: string };
      isError = !r.ok;
      text = v.text ?? `Refused: ${v.error ?? r.status}`;
    } catch (e) { text = `The ballpark server did not answer: ${(e as Error).message}`; }
    return { content: [{ type: 'text' as const, text }], isError };
  });
}

const job = z.string().describe('The job\'s key in your lineup');
const item = z.string().describe('The item id from the player\'s message');

tool('propose_lineup', 'Show the owner the jobs you want to hand out. Send the whole lineup each time; jobs that already '
  + 'started stay as they are. No job can start before the owner approves it.', {
  jobs: z.array(z.object({
    key: z.string().describe('Short unique name, e.g. fix-slug'),
    title: z.string(),
    folder: z.string().describe('Absolute path of the project folder the player works in'),
    task: z.string().describe('Everything the player needs to know'),
    play: z.enum(['free', 'research', 'review']).default('free').describe('free may change files; the others are read-only'),
    after: z.array(z.string()).default([]).describe('Keys of jobs that must be safe first'),
    check: z.string().optional().describe('One command the server runs in the folder to check the result, e.g. npm test'),
  })).describe('Jobs that have started stay as they are; the rest of the lineup becomes this list. Empty drops the rest.'),
});
tool('assign_job', 'Hand an approved job to a player. It starts when the jobs it waits for are safe and a player is free.', { job });
tool('answer_player', 'Answer a player\'s question.', { job, item, answer: z.string() });
tool('decide_plan', 'Decide on a player\'s plan. "approved with changes" lets him go ahead with your notes applied; '
  + '"changes needed" makes him submit a new plan. Both need notes.',
  { job, item, decision: z.enum(['approved', 'approved with changes', 'changes needed']), notes: z.string().optional() });
tool('talk_player', 'Send a player a message while he works.', { job, text: z.string() });
tool('run_check', 'Run a finished job\'s approved check command. The result arrives as a [check] message.', { job });
tool('call_safe', 'Accept a finished job. Refused while its check has not passed.', { job });
tool('call_out', 'Send a finished job back to the player.', { job, feedback: z.string() });
tool('pull_player', 'Take a player off a job for good.', { job });
tool('resume_player', 'Continue a job whose player broke down.', { job });
tool('ask_owner', 'Ask the owner something you don\'t know or can\'t decide. The answer arrives as an [owner] message.',
  { question: z.string() });
tool('report_goal', 'Final report to the owner, once every job is safe or pulled.', { report: z.string() });
tool('read_goal', 'The goal, the lineup, each job\'s status and what is still open.');

await server.connect(new StdioServerTransport());
