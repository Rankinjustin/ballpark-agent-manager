import { execFile } from 'node:child_process';
import type { Git } from './types';

/**
 * The real git runner. Credential prompts are turned off (a headless server can't answer them): HTTPS via
 * GIT_TERMINAL_PROMPT=0, SSH via BatchMode unless the user already set GIT_SSH_COMMAND.
 */
export const runGit: Git = (args, cwd, opts = {}) => new Promise((done) => {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  if (!env.GIT_SSH_COMMAND) env.GIT_SSH_COMMAND = 'ssh -o BatchMode=yes';
  execFile('git', args, {
    cwd, env, encoding: 'utf8', windowsHide: true, timeout: opts.timeoutMs ?? 120_000, maxBuffer: 32 * 1024 * 1024,
  }, (err, stdout, stderr) => {
    const raw = (err as NodeJS.ErrnoException & { code?: unknown } | null)?.code;
    const code = err ? (typeof raw === 'number' ? raw : -1) : 0;
    done({ code, stdout: stdout ?? '', stderr: stderr || (code === -1 && err ? err.message : '') });
  });
});
