// The git side of a linked project.
import { createHash } from 'node:crypto';
import { runGit } from '../jobs/runGit';

/** The remotes of a folder's repository as `owner/name`, whatever their host: an SSH alias changes it. */
export async function remotesOf(folder: string, way: 'fetch' | 'push' = 'fetch'): Promise<{ remote: string; repo: string }[]> {
  const r = await runGit(['remote', '-v'], folder);
  return r.stdout.split(/\r?\n/).flatMap((line) => {
    const m = /^(\S+)\t.*[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/? \((fetch|push)\)$/.exec(line);
    return m && m[3] === way ? [{ remote: m[1]!, repo: m[2]! }] : [];
  });
}

/**
 * A fingerprint of every address a remote pushes to. Anyone who can run git in the folder can change them, and `owner/name` looks the same
 * on another host. Not the address itself: it can hold a password.
 */
export async function pushTarget(folder: string, remote: string): Promise<string> {
  const r = await runGit(['remote', 'get-url', '--push', '--all', remote], folder);
  if (r.code !== 0) throw new Error(`git doesn't know where ${remote} pushes to`);
  return createHash('sha256').update(r.stdout.trim()).digest('hex');
}
