import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { loadRoster } from '@bb/shared';
import { createServer } from '../src/app';

it('the page can stop the app, after its answer; nobody else can', async () => {
  const quit = vi.fn();
  const dir = mkdtempSync(join(tmpdir(), 'bb-quit-'));
  const s = await createServer({ stateFile: join(dir, 'state.json'), dataDir: dir, roster: loadRoster('fictional'), port: 0, quit });
  const call = (token: string) => fetch(`http://127.0.0.1:${s.port}/api/quit`, { method: 'POST', headers: { 'x-ballpark-token': token }, body: '{}' });
  try {
    expect((await call('wrong')).status).toBe(401);
    expect(quit).not.toHaveBeenCalled();
    expect((await call(s.token)).status).toBe(200);
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce());
  } finally { await s.close(); }
});
