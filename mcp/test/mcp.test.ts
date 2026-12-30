import { describe, it, expect, afterEach, vi } from 'vitest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

vi.setConfig({ testTimeout: 20_000 });

const DIST = resolve(__dirname, '../dist/index.js');
const SECRET = 'sec-' + 'x'.repeat(10);

/** A stand-in for the ballpark server's MCP routes: answers each item after two `pending` polls. */
function fakeApp(answers: Record<string, string>, refuse?: { status: number; route: 'ask' | 'wait' | 'step' }) {
  const items = new Map<string, { kind: string; text?: string; polls: number }>();
  const seen: { method: string; url: string; token: string | undefined; body?: any }[] = [];
  let n = 0;
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    let raw = '';
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : undefined;
    const token = req.headers['x-ballpark-job-secret'] as string | undefined;
    seen.push({ method: req.method!, url: req.url!, token, body });
    const json = (code: number, o: unknown) => { res.statusCode = code; res.end(JSON.stringify(o)); };
    if (token !== SECRET || req.headers['x-ballpark-token'] !== undefined) return json(401, { error: 'unauthorized' });
    if (refuse && req.url!.includes(`/${refuse.route}`)) return json(refuse.status, { error: 'refused' });
    let m = /^\/api\/mcp\/job1\/ask$/.exec(req.url!);
    if (m) { const id = 'i' + ++n; items.set(id, { ...body, polls: 0 }); return json(200, { itemId: id }); }
    m = /^\/api\/mcp\/job1\/wait\/(\w+)$/.exec(req.url!);
    if (m) {
      const it = items.get(m[1]!)!;
      if (++it.polls < 3) return json(200, { pending: true });
      return json(200, { answer: answers[it.kind] ?? '?' });
    }
    if (req.url === '/api/mcp/job1/step') return json(200, { ok: true });
    if (req.url === '/api/mcp/job1/report') return json(200, { text: 'noted' });
    json(404, { error: 'not found' });
  });
  return { server, items, seen };
}

const listen = (s: Server, port = 0) =>
  new Promise<number>((r) => s.listen(port, '127.0.0.1', () => r((s.address() as { port: number }).port)));

const open: { client: Client; server?: Server }[] = [];
afterEach(async () => {
  for (const o of open.splice(0)) { await o.client.close(); o.server?.close(); }
});

async function connect(port: number, server?: Server, env: Record<string, string> = {}) {
  const transport = new StdioClientTransport({ command: process.execPath, args: [DIST], stderr: 'pipe',
    env: { ...process.env as Record<string, string>, BALLPARK_JOB: 'job1', BALLPARK_JOB_SECRET: SECRET,
      BALLPARK_URL: `http://127.0.0.1:${port}`, BALLPARK_MCP_BACKOFF_MS: '100', ...env } });
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(transport);
  open.push({ client, server });
  return client;
}

const textOf = (r: any) => (r.content as { type: string; text: string }[])[0]!.text;

describe('ballpark MCP server', () => {
  it('lists the four tools', async () => {
    const app = fakeApp({});
    const client = await connect(await listen(app.server), app.server);
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(['ask_manager', 'permission', 'report_step', 'submit_plan']);
  });

  it('a job for an issue can also report whether it is solved', async () => {
    const app = fakeApp({});
    const client = await connect(await listen(app.server), app.server, { BALLPARK_ISSUE: '1' });
    const report = { solved: true, summary: 'The cart keeps its items.' };
    expect(textOf(await client.callTool({ name: 'report_issue', arguments: report }))).toBe('noted');
    expect(app.seen.at(-1)!.body).toMatchObject(report);
  });

  it('ask_manager returns the answer', async () => {
    const app = fakeApp({ question: 'Use Postgres.' });
    const client = await connect(await listen(app.server), app.server);
    const r = await client.callTool({ name: 'ask_manager', arguments: { question: 'Which database?' } });
    expect(textOf(r)).toBe('Use Postgres.');
    expect([...app.items.values()][0]).toMatchObject({ kind: 'question', text: 'Which database?', polls: 3 });
    expect(app.seen.every((s) => s.token === SECRET)).toBe(true);
  });

  it('permission maps allow and deny to the prompt-tool JSON', async () => {
    const allowApp = fakeApp({ permission: 'allow' });
    const a = await connect(await listen(allowApp.server), allowApp.server);
    const input = { command: 'npm test', description: 'run tests' };
    const r1 = await a.callTool({ name: 'permission', arguments: { tool_name: 'Bash', input, tool_use_id: 't1' } });
    expect(JSON.parse(textOf(r1))).toEqual({ behavior: 'allow', updatedInput: input });
    expect([...allowApp.items.values()][0]).toMatchObject({ kind: 'permission', tool: 'Bash', input, toolUseId: 't1' });

    const denyApp = fakeApp({ permission: 'deny' });
    const d = await connect(await listen(denyApp.server), denyApp.server);
    const r2 = await d.callTool({ name: 'permission', arguments: { tool_name: 'Write',
      input: { file_path: 'C:/x/a.txt', content: 'hi' } } });
    const deny = JSON.parse(textOf(r2));
    expect(deny.behavior).toBe('deny');
    expect(typeof deny.message).toBe('string');
    expect(deny.updatedInput).toBeUndefined();

    const stopApp = fakeApp({ permission: '__stopped__' });
    const s = await connect(await listen(stopApp.server), stopApp.server);
    const r3 = await s.callTool({ name: 'permission', arguments: { tool_name: 'Bash', input: { command: 'ls' } } });
    expect(JSON.parse(textOf(r3))).toEqual({ behavior: 'deny', message: 'This job was stopped.' });
  });

  it('submit_plan returns approved', async () => {
    const app = fakeApp({ plan: 'approved' });
    const client = await connect(await listen(app.server), app.server);
    const r = await client.callTool({ name: 'submit_plan', arguments: { plan: '1. read 2. write' } });
    expect(textOf(r)).toBe('approved');
  });

  it('submit_plan returns feedback, report_step ok, and a stopped job', async () => {
    const app = fakeApp({ plan: 'Do step 2 first.', question: '__stopped__' });
    const client = await connect(await listen(app.server), app.server);
    expect(textOf(await client.callTool({ name: 'submit_plan', arguments: { plan: 'p' } }))).toBe('Do step 2 first.');
    expect(textOf(await client.callTool({ name: 'report_step', arguments: { step: 'Reading' } }))).toBe('ok');
    expect(app.seen.find((s) => s.url === '/api/mcp/job1/step')?.body).toEqual({ step: 'Reading' });
    expect(textOf(await client.callTool({ name: 'ask_manager', arguments: { question: 'q' } })))
      .toBe('This job was stopped.');
  });

  it.each([401, 403, 404])('a %i from the server means the job is stopped', async (status) => {
    for (const route of ['ask', 'wait'] as const) {
      const app = fakeApp({ question: 'x', permission: 'allow' }, { status, route });
      const client = await connect(await listen(app.server), app.server);
      const q = await client.callTool({ name: 'ask_manager', arguments: { question: 'q' } });
      expect(q.isError).toBeFalsy();
      expect(textOf(q)).toBe('This job was stopped.');
      const p = await client.callTool({ name: 'permission', arguments: { tool_name: 'Bash', input: { command: 'ls' } } });
      expect(JSON.parse(textOf(p))).toEqual({ behavior: 'deny', message: 'This job was stopped.' });
    }
    const app = fakeApp({}, { status, route: 'step' });
    const client = await connect(await listen(app.server), app.server);
    const r = await client.callTool({ name: 'report_step', arguments: { step: 's' } });
    expect(r.isError).toBeFalsy();
    expect(textOf(r)).toBe('This job was stopped.');
  });

  it('retries a refused connection until the server comes up', async () => {
    const probe = createServer();
    const port = await listen(probe);
    await new Promise((r) => probe.close(r));
    const app = fakeApp({ question: 'back' });
    const client = await connect(port, app.server);
    const call = client.callTool({ name: 'ask_manager', arguments: { question: 'anyone?' } });
    await new Promise((r) => setTimeout(r, 1000));
    await listen(app.server, port);
    expect(textOf(await call)).toBe('back');
  });
});
