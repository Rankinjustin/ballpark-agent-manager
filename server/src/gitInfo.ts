import { execFile } from 'node:child_process';

export const BRANCH_TTL_MS = 60_000;
export const BRANCH_TIMEOUT_MS = 1000;
export const BRANCH_FAIL_TTL_MS = 10_000;
export const BRANCH_CACHE_MAX = 200;

/** Runs `git` with the arguments and resolves to stdout; rejects on failure or timeout. */
export type GitRun = (args: string[]) => Promise<string>;

const defaultRun: GitRun = (args) => new Promise((resolve, reject) => {
  // No shell: cwd is passed as one argument and never interpreted.
  execFile('git', args, { timeout: BRANCH_TIMEOUT_MS, windowsHide: true, maxBuffer: 64 * 1024 }, (err, out) =>
    (err ? reject(err) : resolve(String(out))));
});

export interface GitInfoOpts {
  /** Called when a lookup finds a different branch than the cache held (so goals can be refreshed). */
  onChange?: (cwd: string, branch: string | undefined) => void;
  run?: GitRun; now?: () => number; ttlMs?: number;
}

export interface GitInfo {
  /**
   * The cached branch of `cwd`, or undefined if unknown. Never waits: a missing or stale (> 60 s) entry starts
   * one background lookup and the old value is returned meanwhile; `onChange` fires when the answer differs.
   */
  branchOf(cwd: string): string | undefined;
}

/** Branch lookup (`git -C <cwd> rev-parse --abbrev-ref HEAD`, 1 s timeout), cached per cwd; failures mean "no branch". */
export function createGitInfo(opts: GitInfoOpts = {}): GitInfo {
  const run = opts.run ?? defaultRun;
  const now = opts.now ?? Date.now;
  const ttl = opts.ttlMs ?? BRANCH_TTL_MS;
  const cache = new Map<string, { branch: string | undefined; at: number; ttl: number }>();
  const inflight = new Set<string>();

  function lookup(cwd: string): void {
    inflight.add(cwd);
    run(['-C', cwd, 'rev-parse', '--abbrev-ref', 'HEAD']).then(
      (out) => out.trim(), () => '',
    ).then((raw) => {
      // A detached HEAD prints "HEAD"; that carries no ticket.
      const branch = raw === '' || raw === 'HEAD' ? undefined : raw;
      const before = cache.get(cwd)?.branch;
      // Failures (and detached HEADs) are retried sooner; the oldest entry goes when the cache is full.
      cache.delete(cwd);
      cache.set(cwd, { branch, at: now(), ttl: branch === undefined && raw === '' ? Math.min(ttl, BRANCH_FAIL_TTL_MS) : ttl });
      if (cache.size > BRANCH_CACHE_MAX) cache.delete(cache.keys().next().value!);
      inflight.delete(cwd);
      if (branch !== before) opts.onChange?.(cwd, branch);
    });
  }

  return {
    branchOf(cwd) {
      if (!cwd) return undefined;
      const hit = cache.get(cwd);
      if ((!hit || now() - hit.at > hit.ttl) && !inflight.has(cwd)) lookup(cwd);
      return hit?.branch;
    },
  };
}
