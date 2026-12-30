// A job's own copy of its project: a git worktree of the whole repository, on its own branch.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';
import type { JobCopy } from '@bb/shared';
import { overlap, real } from './folders';
import { underAny, type LocalConfig } from './jobFiles';
import { runGit, type GitResult } from './runGit';

const SLOW_MS = 10 * 60_000;
const out = (r: GitResult) => (r.stderr.trim() || r.stdout.trim()).slice(-1000);

async function git(cwd: string, ...args: string[]): Promise<string> {
  const r = await runGit(['-c', 'core.longpaths=true', ...args], cwd, { timeoutMs: SLOW_MS });
  if (r.code !== 0) throw new Error(`git ${args[0]} failed: ${out(r)}`);
  return r.stdout.replace(/\r?\n$/, '');
}

/** Runs git in the copy. Without its own .git, git would take a repository further up (a home folder can be one). */
export async function inCopy(c: JobCopy, ...args: string[]): Promise<string> {
  if (!hasGit(c)) throw new Error(`${c.root} is no longer a git copy`);
  return git(c.root, ...args);
}
const hasGit = (c: JobCopy) => existsSync(join(c.root, '.git'));

/** The repository a folder is in, and the folder's path inside it. Says why when there can't be copies. */
export async function repoOf(folder: string, copiesDir: string): Promise<{ repo: string; prefix: string }> {
  const top = await runGit(['rev-parse', '--show-toplevel', '--show-prefix'], folder);
  if (top.code !== 0) throw new Error("no copies: that folder isn't in a git repository");
  const [repo, prefix = ''] = top.stdout.split(/\r?\n/);
  if ((await runGit(['rev-parse', '--verify', '-q', 'HEAD'], folder)).code !== 0) throw new Error('no copies: that repository has no commit yet');
  if (overlap(repo!, copiesDir)) throw new Error('no copies: that repository contains the folder where copies go');
  return { repo: resolve(repo!), prefix };
}

/** Where a new copy goes, and the project's folder in it. Nothing is made yet. `issue`: a copy for an issue, from its remote. */
export async function planCopy(name: string, folder: string, copiesDir: string, issue?: { number: number; remote: string }): Promise<{ copy: JobCopy; cwd: string }> {
  const { repo, prefix } = await repoOf(folder, copiesDir);
  // Short, because Windows has a limit on the whole path.
  const id = (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'copy') + '-' + randomBytes(3).toString('hex');
  const root = join(copiesDir, id);
  if (!issue) return { copy: { root, branch: 'ballpark/' + id, repo }, cwd: resolve(root, prefix) };
  // Also not one that is only on GitHub: it can't be pushed to.
  const there = await git(repo, 'ls-remote', '--heads', issue.remote, `ballpark/issue-${issue.number}*`);
  let branch = `ballpark/issue-${issue.number}`;
  for (let n = 2; there.split('\n').some((l) => l.endsWith('refs/heads/' + branch)) || await hasBranch(repo, branch); n++) branch = `ballpark/issue-${issue.number}-${n}`;
  return { copy: { root, branch, repo, remote: issue.remote }, cwd: resolve(root, prefix) };
}
const hasBranch = async (repo: string, branch: string) => (await runGit(['show-ref', '--verify', '--quiet', 'refs/heads/' + branch], repo)).code === 0;

/** Where a copy for an issue started, kept as long as the copy is. */
export const baseOf = (c: JobCopy) => 'refs/ballpark/' + basename(c.root);

const making = new Map<string, Promise<void>>();
/** One at a time in a repository: git can't fetch there while another copy is half made. */
export function makeCopy(c: JobCopy): Promise<void> {
  const next = (making.get(c.repo) ?? Promise.resolve()).catch(() => { /* its own job reports it */ }).then(() => make(c));
  making.set(c.repo, next);
  return next;
}

/** Makes the copy, from the last commit or from the default branch of its remote. Nobody has worked in it yet, so a half-made one is completed. */
async function make(c: JobCopy): Promise<void> {
  if (hasGit(c)) { await inCopy(c, 'reset', '--hard'); return; }
  if (await hasBranch(c.repo, c.branch)) { await git(c.repo, 'worktree', 'add', c.root, c.branch); return; }
  // Fetched under a name of its own: the owner's branches and remote-tracking branches stay as they are.
  const from = c.remote ? baseOf(c) : 'HEAD';
  if (c.remote) await git(c.repo, 'fetch', '--no-tags', c.remote, `+HEAD:${from}`);
  await git(c.repo, 'worktree', 'add', '--no-track', '-b', c.branch, c.root, from);
}

/** Commits everything in the copy to its branch; the commit, or undefined when there is nothing new. */
export async function saveCopy(c: JobCopy, message: string): Promise<string | undefined> {
  await inCopy(c, 'add', '-A');
  if ((await runGit(['diff', '--cached', '--quiet'], c.root)).code === 0) return undefined;
  await inCopy(c, 'commit', '-m', message);
  return inCopy(c, 'rev-parse', '--short', 'HEAD');
}

/** How many files in the copy are changed and not saved to its branch. */
export async function unsaved(c: JobCopy): Promise<number> {
  return (await inCopy(c, 'status', '--porcelain', '--untracked-files=all')).split('\n').filter(Boolean).length;
}

/**
 * Removes the copy, also with unsaved work in it. Its branch stays, unless the real folder's branch has all of it.
 * Git doesn't delete the files: on Windows it follows a linked folder (node_modules) and empties the real one, and it
 * stops halfway when a program still has the copy open. A rename works completely or not at all.
 */
export async function removeCopy(c: JobCopy): Promise<void> {
  const gone = c.root + '.removed';
  for (let i = 0; existsSync(c.root); i++) {
    try { await rename(c.root, gone); } catch (e) {
      if (i === 15) throw new Error(`a program still has the copy open: ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  await rm(gone, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await runGit(['worktree', 'remove', '--force', c.root], c.repo);
  if (c.remote) await runGit(['update-ref', '-d', baseOf(c)], c.repo);
  if ((await runGit(['merge-base', '--is-ancestor', c.branch, 'HEAD'], c.repo)).code === 0) await runGit(['branch', '-d', c.branch], c.repo);
}

/** The rules for the real folders also hold in the copy, and the real repository can't be edited from it. */
export function copyConfig(config: LocalConfig, c?: JobCopy): LocalConfig {
  if (!c) return config;
  const repo = real(c.repo);
  const both = (dirs: string[]) => dirs.flatMap((d) => (underAny(repo, [real(d)]) ? [d, c.root]
    : underAny(real(d), [repo]) ? [d, join(c.root, relative(repo, real(d)))] : [d]));
  return { ...config, readOnlyDirs: both(config.readOnlyDirs), protectedDirs: [...both(config.protectedDirs), c.repo] };
}
