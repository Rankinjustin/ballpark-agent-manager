import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import { createServer as httpServer } from 'node:http';
import { resolve } from 'node:path';

const hook = resolve(__dirname, '../../hooks/ballpark-hook.mjs');
// These tests may themselves run inside a Claude session.
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|BALLPARK)/.test(k)));
function run(url: string, stdin: string | null, extra: Record<string, string> = {}) {
  return new Promise<{ code: number | null; out: string; ms: number }>((res) => {
    const t = Date.now();
    const p = spawn('node', [hook], { env: { ...clean, BALLPARK_URL: url, ...extra } });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    if (stdin === null) { /* leave stdin open */ } else p.stdin.end(stdin);
    p.on('close', (code) => res({ code, out, ms: Date.now() - t }));
  });
}
const body = JSON.stringify({ hook_event_name: 'Stop', session_id: 'h1' });

describe('hook script', () => {
  it('server down: exits 0, empty stdout, under 1500 ms wall time', async () => {
    const r = await run('http://127.0.0.1:1/hook', body);
    expect(r.code).toBe(0); expect(r.out).toBe(''); expect(r.ms).toBeLessThan(1500);
  });
  it('stdin never closes: still exits 0 quickly', async () => {
    const r = await run('http://127.0.0.1:1/hook', null);
    expect(r.code).toBe(0); expect(r.out).toBe(''); expect(r.ms).toBeLessThan(1500);
  });
  it('garbage stdin: exits 0, silent', async () => {
    const r = await run('http://127.0.0.1:1/hook', '\u0000not json');
    expect(r.code).toBe(0); expect(r.out).toBe('');
  });
  it('server up: event arrives', async () => {
    let got = '';
    const s = httpServer((req, rsp) => {
      req.on('data', (d) => (got += d));
      req.on('end', () => { rsp.statusCode = 204; rsp.end(); });
    });
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const port = (s.address() as any).port;
    const r = await run(`http://127.0.0.1:${port}/hook`, body);
    s.close();
    expect(r.code).toBe(0); expect(r.out).toBe('');
    expect(JSON.parse(got).session_id).toBe('h1');
  });

  it('sends only the fields the server reads: no tool_response, no file contents, long strings cut', async () => {
    const got: string[] = [];
    const s = httpServer((req, rsp) => {
      let b = '';
      req.on('data', (d) => (b += d));
      req.on('end', () => { got.push(b); rsp.statusCode = 204; rsp.end(); });
    });
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(s.address() as any).port}/hook`;
    const big = 'p'.repeat(2000);
    await run(url, JSON.stringify({ hook_event_name: 'PostToolUse', session_id: 'h2', cwd: '/r', tool_name: 'Write',
      tool_use_id: 't1', transcript_path: '/secret/transcript.jsonl',
      tool_input: { file_path: '/r/a.ts', content: 'FILE BODY', old_string: 'OLD', new_string: 'NEW',
        command: big, run_in_background: true, nested: { x: 1 } },
      tool_response: { stdout: 'RESPONSE BODY' } }));
    await run(url, JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'h3', prompt: big }));
    await run(url, 'not json at all');
    s.close();
    expect(got).toHaveLength(2);
    const [tool, prompt] = got.map((g) => JSON.parse(g));
    expect(tool).toEqual({ hook_event_name: 'PostToolUse', session_id: 'h2', cwd: '/r', tool_name: 'Write',
      tool_use_id: 't1', tool_input: { file_path: '/r/a.ts', command: 'p'.repeat(500), run_in_background: true } });
    expect(got[0]).not.toMatch(/FILE BODY|OLD|NEW|RESPONSE BODY|transcript/);
    expect(prompt.prompt).toHaveLength(500);
  });

  it('job env (base BALLPARK_URL, as manager.ts sets it) posts the tagged event to /hook', async () => {
    const hits: { url: string; body: string }[] = [];
    const s = httpServer((req, rsp) => {
      let b = '';
      req.on('data', (d) => (b += d));
      req.on('end', () => { hits.push({ url: req.url ?? '', body: b }); rsp.statusCode = 204; rsp.end(); });
    });
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const port = (s.address() as any).port;
    // Same variables and values JobManager.spawnRun passes (baseUrl is `http://127.0.0.1:${port}` in app.ts).
    const jobEnv = { BALLPARK_JOB: 'j1', BALLPARK_JOB_SECRET: 'sekrit', MCP_TOOL_TIMEOUT: '86400000' };
    const r1 = await run(`http://127.0.0.1:${port}`, body, jobEnv);
    const r2 = await run(`http://127.0.0.1:${port}/`, body, jobEnv);
    s.close();
    expect(r1.code).toBe(0); expect(r2.code).toBe(0);
    expect(hits.map((h) => h.url)).toEqual(['/hook', '/hook']);
    expect(JSON.parse(hits[0]!.body)).toMatchObject({ session_id: 'h1', ballpark_job: 'j1' });
  });
});
