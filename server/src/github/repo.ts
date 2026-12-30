// The git side of a linked project.
import { runGit } from '../jobs/runGit';

/** The remotes of a folder's repository as `owner/name`, whatever their host: an SSH alias changes it. */
export async function remotesOf(folder: string): Promise<{ remote: string; repo: string }[]> {
  const r = await runGit(['remote', '-v'], folder);
  return r.stdout.split(/\r?\n/).flatMap((line) => {
    const m = /^(\S+)\t.*[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/? \(fetch\)$/.exec(line);
    return m ? [{ remote: m[1]!, repo: m[2]! }] : [];
  });
}
