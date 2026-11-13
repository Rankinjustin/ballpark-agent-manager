// Config and helper types for Work-a-ticket jobs (Plan 3): repos, test benches and the git runner.

/** One repo a Work-a-ticket job can work in (`repos` in ballpark.local.json). */
export interface RepoConfig {
  /** Short unique id, e.g. "web"; also the prefix of the job's worktree folder. */
  name: string;
  /** The real checkout (absolute). The app never edits it, except to copy finished test folders back. */
  path: string;
  /** Ticket key prefixes that map to this repo, e.g. ["ABC"] for ABC-123. */
  prefixes: string[];
  /** Branch name template; `{key}` is the ticket key. Default "{key}". */
  branch: string;
  /**
   * Base for a new branch: a ref such as "origin/main", or "highest:<glob>" for the remote branch with the highest
   * version number matching the glob, e.g. "highest:origin/version/*\/develop". Default "origin/main".
   */
  base: string;
  /** Folder the player's Claude session starts in, so it loads that project's CLAUDE.md, skills and memory. Default `path`. */
  sessionCwd?: string;
  /** The test bench for this repo; without one, request_test is refused for its tickets. */
  bench?: BenchConfig;
}

/** A permanent test-bench checkout of a repo, used only by the cage and bullpen. */
export interface BenchConfig {
  /** The bench's own checkout of the repo (absolute); the app checks the ticket branch out here, detached. */
  path: string;
  /**
   * Test command template, run through the shell with cwd = `path`. Placeholders: {package} {testDir} {report}
   * {bench} {key}. Values are validated (package, testDir) or app-made (report, bench), and are wrapped in double
   * quotes when they contain a space.
   * Not wired up yet. When it is: every placeholder value (here and in `precheck`) must be shell-escaped for the
   * target shell, or the command split and run with execFile; quoting on spaces alone is not enough.
   */
  command: string;
  /** Optional check run before the test for each changed file. Placeholders: {file} (bench-relative) and {bench}. */
  precheck?: string;
  /** Kill a test run after this many minutes. Default 30. */
  timeoutMinutes?: number;
}

export interface GitResult { code: number; stdout: string; stderr: string }

/** Runs git with `args` in `cwd`. Never throws: a non-zero exit is in `code` (-1 when git could not run or timed out). */
export type Git = (args: string[], cwd: string, opts?: { timeoutMs?: number }) => Promise<GitResult>;
