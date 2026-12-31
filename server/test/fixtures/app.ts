// The app for the tests of the page, in a process of its own: `node --import tsx app.ts <data folder>`. It has the fake claude and a
// stand-in for GitHub, so nothing leaves this computer. It prints its port and token, and stops when its stdin ends.
import { createServer as httpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRoster, withCallUps } from '@bb/shared';
import { createServer } from '../../src/app';

const dir = process.argv[2]!, here = dirname(fileURLToPath(import.meta.url));
const github = httpServer((_, res) => { res.end('{"login":"owner"}'); });
await new Promise<void>((r) => github.listen(0, '127.0.0.1', r));
const s = await createServer({ stateFile: join(dir, 'state.json'), dataDir: dir, port: 0, kind: 'brewers2026', roster: withCallUps(loadRoster('brewers2026')),
  cardDelayMs: 50, sessions: async () => [], claudeBin: `node ${resolve(here, 'fake-claude.mjs')}`, copiesDir: join(dir, 'copies'),
  githubApi: `http://127.0.0.1:${(github.address() as AddressInfo).port}` });
console.log(JSON.stringify({ port: s.port, token: s.token }));
process.stdin.resume().on('end', () => void s.close().finally(() => process.exit(0)));
