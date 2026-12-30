// The git side of a linked project.
import { runGit } from '../jobs/runGit';

/** The remotes of a folder's repository as `owner/name`, whatever their host: an SSH alias changes it. */
export async function remotesOf(folder: string, way: 'fetch' | 'push' = 'fetch'): Promise<{ remote: string; repo: string }[]> {
  const r = await runGit(['remote', '-v'], folder);
  return r.stdout.split(/\r?\n/).flatMap((line) => {
    const m = /^(\S+)\t.*[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/? \((fetch|push)\)$/.exec(line);
    return m && m[3] === way ? [{ remote: m[1]!, repo: m[2]! }] : [];
  });
}
