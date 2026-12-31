// Brings a solved issue's work to GitHub: commit, push, pull request. Never merges and never pushes with force.
import { homedir } from 'node:os';
import { redact, sameRepo } from '@bb/shared';
import type { Job, Project } from '@bb/shared';
import { baseOf, inCopy, saveCopy } from '../jobs/copies';
import type { GitHub } from './api';
import { pushTarget, remotesOf } from './repo';

const SUMMARY_MAX = 4000;

export type Sent = { out: NonNullable<Job['out']>; pr?: number };
interface Pull { number: number; state: string; merged_at?: string | null; head: { label: string; sha: string } }

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A folder in every way it is written: either slash, doubled, and Git Bash's /c/ for C:. */
const written = (dir: string) => dir.split(/[\\/]+/).filter(Boolean)
  .map((part, i) => (i === 0 && /^[a-z]:$/i.test(part) ? `(?:${part}|[\\\\/](?:mnt[\\\\/])?${part[0]})` : (i === 0 ? '[\\\\/]+' : '') + escaped(part))).join('[\\\\/]+');

/** Text for GitHub: without secrets of a known form, and without paths on this computer. Paths in his copy become relative. */
export function forGitHub(text: string, copy: string, dirs: string[]): string {
  const rest = '[^\\s"\'`<>|)]*';
  let t = redact(text).replace(new RegExp(written(copy) + '(?:[\\\\/]+|(?![\\w-]))', 'gi'), './');
  for (const d of [...dirs].sort((a, b) => b.length - a.length)) t = t.replace(new RegExp(written(d) + `(?![\\w-])${rest}`, 'gi'), '(a path on my computer)');
  return t.replace(new RegExp(`(?<![\\w])[a-z]:[\\\\/]${rest}`, 'gi'), '(a path on my computer)');
}

/**
 * One turn's work. Each step looks first at what is there already, so it can be repeated after any failure. `still` throws when the
 * player has gone back to work in the meantime.
 */
export async function sendWork(github: GitHub, job: Job, project: Project, dataDir: string, still: () => void): Promise<Sent> {
  const { repo, number } = job.issue!, copy = job.copy!, pulls = `/repos/${repo}/pulls`;
  const clean = (s: string) => forGitHub(s, copy.root, [copy.repo, dataDir, homedir()]);
  const title = clean(job.task.split('\n')[0]!);
  if (job.pr) {
    const p = await github.call<Pull>('GET', `${pulls}/${job.pr}`);
    if (p.state !== 'open') return { out: { state: 'kept', text: `Pull request #${job.pr} is already ${p.merged_at ? 'merged' : 'closed'}, so nothing was pushed. His work is in his copy.` } };
  }
  still();
  await saveCopy(copy, title);
  const head = await inCopy(copy, 'rev-parse', 'HEAD');
  if (!await inCopy(copy, 'diff', '--name-only', baseOf(copy), head)) return { out: { state: 'kept', text: 'He changed nothing, so there is nothing to send.' } };

  // The address it pushes to can differ from the one it fetches from, and can have changed since the project was linked.
  if (!(await remotesOf(copy.root, 'push')).some((r) => r.remote === copy.remote && sameRepo(r.repo, repo))) {
    throw new Error(`the git remote ${copy.remote} doesn't push to ${repo}`);
  }
  if (await pushTarget(copy.root, copy.remote!) !== project.github?.pushTo) {
    throw new Error(`${copy.remote} pushes to another address than when the project was saved. Look at "git remote -v"; if it is right, save the project again under All work`);
  }
  still();
  await inCopy(copy, 'push', '--no-follow-tags', '--no-recurse-submodules', copy.remote!, `HEAD:refs/heads/${copy.branch}`);
  if (job.pr) return { out: { state: 'sent' }, pr: job.pr };

  const from = `${repo.split('/')[0]}:${copy.branch}`;
  const there = (await github.call<Pull[]>('GET', `${pulls}?state=all&head=${encodeURIComponent(from)}`))
    .find((p) => p.head.label.toLowerCase() === from.toLowerCase() && (p.state === 'open' || p.head.sha === head));
  if (there) return { out: { state: 'sent' }, pr: there.number };
  const base = /^ref: refs\/heads\/(.+)\tHEAD$/m.exec(await inCopy(copy, 'ls-remote', '--symref', copy.remote!, 'HEAD'))?.[1];
  if (!base) throw new Error(`${repo} doesn't say what its default branch is`);
  const summary = clean(job.report!.summary).trim();
  const body = `Fixes #${number}\n\n${summary.length > SUMMARY_MAX ? summary.slice(0, SUMMARY_MAX) + '…' : summary}\n\nCheck passed: \`${clean(project.check!)}\``;
  return { out: { state: 'sent' }, pr: (await github.call<Pull>('POST', pulls, { title, body, head: copy.branch, base })).number };
}
