import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import { createServer as httpServer } from 'node:http';
import { resolve } from 'node:path';

const hook = resolve(__dirname, '../../hooks/ballpark-hook.mjs');
function run(url: string, stdin: string | null, extra: Record<string, string> = {}) {
  return new Promise<{ code: number | null; out: string; ms: number }>((res) => {
    const t = Date.now();
    const p = spawn('node', [hook], { env: { ...process.env, BALLPARK_URL: url, ...extra } });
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
