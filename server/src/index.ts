import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRoster, withCallUps } from '@bb/shared';
import { createServer } from './app';
import { loadLocalConfig, runSettings } from './config';
import { loginStart } from './login';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
// BALLPARK_DATA moves the runtime folder (token, state, jobs), e.g. for a second server beside the usual one, and
// BALLPARK_COPIES the folder for jobs' own copies.
const dataDir = process.env.BALLPARK_DATA ? resolve(process.env.BALLPARK_DATA) : resolve(root, 'data');
const stateFile = process.env.BALLPARK_STATE ?? resolve(dataDir, 'state.json');
const config = loadLocalConfig(resolve(root, 'ballpark.local.json'));
const { port, roster: kind, maxJobs } = runSettings(config);
// `npm start` passes --serve-client: the built page is served on this port, so no Vite dev server is needed.
const serveClient = process.argv.includes('--serve-client');
const clientDir = resolve(root, 'client', 'dist');
if (serveClient && !existsSync(resolve(clientDir, 'index.html'))) {
  console.error(`No built client in ${clientDir}; run "npm run build -w client" (npm start does this).`);
  process.exit(1);
}

mkdirSync(dirname(stateFile), { recursive: true });
const srv = await createServer({ stateFile, roster: withCallUps(loadRoster(kind)), port, dataDir, config,
  copiesDir: process.env.BALLPARK_COPIES ? resolve(process.env.BALLPARK_COPIES) : undefined, maxJobs,
  login: loginStart(resolve(root, 'server', 'login.js')), quit: () => stop(), ...(serveClient ? { clientDir } : {}) }).catch((e: NodeJS.ErrnoException) => {
  if (e?.code !== 'EADDRINUSE') throw e;
  console.error(`Port ${port} is in use. Is the ballpark already running? Its page can stop it, under All work. `
    + 'To use another port, set "port" in ballpark.local.json or BALLPARK_PORT.');
  process.exit(1);
});
console.log(`Brewers Ballpark server on http://127.0.0.1:${srv.port} (roster ${kind}, state ${stateFile})`);
if (serveClient) console.log(`Open http://127.0.0.1:${srv.port}/ in your browser.`);

// Job processes must never outlive the server: kill them synchronously on any exit path.
const killAll = () => { try { srv.killAllSync(); } catch (e) { console.error('killAllSync failed', e); } };
process.on('exit', killAll);
let stopping = false;
const stop = () => {
  killAll();
  if (stopping) process.exit(0);
  stopping = true;
  void srv.close().then(() => process.exit(0), () => process.exit(1));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
// Closing the terminal: POSIX sends SIGHUP; Node also raises it on Windows when the console window closes.
process.on('SIGHUP', stop);
if (process.platform === 'win32') process.on('SIGBREAK', stop);
