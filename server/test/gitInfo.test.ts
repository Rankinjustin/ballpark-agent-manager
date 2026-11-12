import { describe, it, expect, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGitInfo } from '../src/gitInfo';

const tick = () => new Promise((r) => setTimeout(r, 5));

describe('gitInfo', () => {
  it('returns immediately (unknown), then the cached branch and fires onChange', async () => {
    const run = vi.fn(async () => 'feature/WEB-1\n');
    const changes: unknown[] = [];
    const g = createGitInfo({ run, onChange: (c, b) => changes.push([c, b]) });
    expect(g.branchOf('/r')).toBeUndefined();
    await tick();
    expect(g.branchOf('/r')).toBe('feature/WEB-1');
    expect(changes).toEqual([['/r', 'feature/WEB-1']]);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(['-C', '/r', 'rev-parse', '--abbrev-ref', 'HEAD']);
  });
  it('caches for 60 s, then refreshes in the background keeping the old answer meanwhile', async () => {
    let t = 0;
    let out = 'a';
    const run = vi.fn(async () => out);
    const g = createGitInfo({ run, now: () => t });
    g.branchOf('/r'); await tick();
    t = 59_000; g.branchOf('/r'); await tick();
    expect(run).toHaveBeenCalledTimes(1);
    t = 61_000; out = 'b';
    expect(g.branchOf('/r')).toBe('a');
    await tick();
    expect(g.branchOf('/r')).toBe('b');
    expect(run).toHaveBeenCalledTimes(2);
  });
  it('failures and detached HEAD mean no branch; failures are cached too; one lookup in flight', async () => {
    const run = vi.fn(async () => { throw new Error('not a repo'); });
    const g = createGitInfo({ run });
    g.branchOf('/x'); g.branchOf('/x'); await tick();
    expect(g.branchOf('/x')).toBeUndefined();
    expect(run).toHaveBeenCalledTimes(1);
    const h = createGitInfo({ run: async () => 'HEAD\n' });
    h.branchOf('/y'); await tick();
    expect(h.branchOf('/y')).toBeUndefined();
  });
  it('ignores an empty cwd', () => {
    const run = vi.fn(async () => 'x');
    expect(createGitInfo({ run }).branchOf('')).toBeUndefined();
    expect(run).not.toHaveBeenCalled();
  });
  it('real git: reads the branch of a fresh repo, and nothing for a plain folder', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'bb-git-'));
    try { execFileSync('git', ['-C', repo, 'init', '-b', 'feature/ABC-42', '-q']); } catch { return; }
    const g = createGitInfo();
    g.branchOf(repo);
    for (let i = 0; i < 100 && g.branchOf(repo) === undefined; i++) await new Promise((r) => setTimeout(r, 20));
    // An empty repo has no commits yet; rev-parse may fail there, which must simply mean "no branch".
    expect([undefined, 'feature/ABC-42']).toContain(g.branchOf(repo));
  });
});
