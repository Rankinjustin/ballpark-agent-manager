// Runs a job's owner-approved check command and keeps the end of its output.
import { spawn } from 'node:child_process';
import { redact } from '@bb/shared';
import { childEnv, killPid } from '../jobs/manager';

const KEEP = 4000;
export const CHECK_MS = 10 * 60_000;
/** How long the output may stay open after the command itself ended. */
const DRAIN_MS = 1000;

export interface RunningCheck { done: Promise<{ passed: boolean; output: string }>; kill(sync?: boolean): void }

/** The command goes to the shell exactly as approved. It gets no ballpark secrets. */
export function runCheck(command: string, cwd: string, timeoutMs = CHECK_MS): RunningCheck {
  const proc = spawn(command, { cwd, env: childEnv(process.env), shell: true, windowsHide: true,
    detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let note = '';
  const add = (c: Buffer) => { out = (out + c.toString('utf8')).slice(-KEEP * 2); };
  proc.stdout.on('data', add);
  proc.stderr.on('data', add);
  const kill = (sync = false) => {
    if (proc.pid !== undefined && proc.exitCode === null && proc.signalCode === null) killPid(proc.pid, sync, proc);
  };
  const timer = setTimeout(() => {
    note = `\n(stopped after ${Math.round(timeoutMs / 1000)} s)`;
    kill();
  }, timeoutMs);
  const done = new Promise<{ passed: boolean; output: string }>((resolve) => {
    const end = (passed: boolean, extra: string) => {
      clearTimeout(timer);
      resolve({ passed: passed && !note, output: (redact(out).trim().slice(-KEEP) + note + extra).trim() });
    };
    proc.on('error', (e) => end(false, `\ncould not run it: ${e.message}`));
    const over = (code: number | null) => end(code === 0, code === 0 ? '' : `\n(exit code ${code})`);
    proc.on('close', over);
    // A program the command left in the background can hold the output open for good: don't wait for it. On
    // macOS/Linux it is killed with the process group; Windows can't find it once its parent is gone.
    proc.on('exit', (code) => {
      setTimeout(() => {
        proc.stdout.destroy();
        proc.stderr.destroy();
        over(code);
      }, DRAIN_MS).unref();
      if (process.platform !== 'win32' && proc.pid !== undefined) {
        try { process.kill(-proc.pid, 'SIGKILL'); } catch { /* nothing left */ }
      }
    });
  });
  return { done, kill };
}
