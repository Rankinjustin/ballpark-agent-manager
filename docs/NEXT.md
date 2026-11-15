# Where the project stands, and what's next

Last updated 2026-11-15. Read `CLAUDE.md` first for layout and rules.

## Done

- **Plan 1** (`docs/plan.md`): the 3D ballpark, roster, drills, watch mode (Claude Code hook -> server -> page),
  demo mode, hook installer.
- **Plan 2** (`docs/plan2.md`): manager mode with the **Research**, **Review** and **Free task** plays; dugout
  questions and plan approval; umpire end-of-job call; trainer's room with Resume; Talk and Pull; per-job secrets.
- **Plan 2b** (`docs/plan2b-feedback.md`): goal sentences, testing status, field layout and drills, portability
  (`ballpark.local.json`, `npm start`, macOS/Linux code paths), README.
- **Release pass** (commit `01c98ab`): MIT license, two security/robustness reviews and their fixes (token gating,
  job deny rules, guard, hook trimming, redaction, Windows `claude.cmd`), fresh-clone check. 532 tests pass.

The build log with every decision is in `docs/history/progress.md`.

## Next: Plan 3, the Work-a-ticket play

The play exists only as a stub (`server/src/jobs/plays.ts`: `ticket: 'This is a Work-a-ticket play.'`). The first
design for it was tied to one machine's work setup and was removed, so it needs a fresh, generic design before any
code. Start with a design conversation, not code.

**The intent that carries over:** a player takes a ticket; reads it and plans; gets the plan approved in the dugout;
works on **its own branch in its own worktree**, so the user's checkout is never touched; runs the tests (the batting
cage / bullpen drills show this); finishes with an honest report and **one local WIP commit for the user to review.
Never a push**, never an MR.

**The open question that decides the design:** what is a "ticket" and where does it come from? For example a GitHub
issue (fetched with `gh`), a ticket key plus text the user types into the job form, or both. Then:

- Repo mapping: how a ticket picks a repo (key prefix per repo in `ballpark.local.json`? the job's folder?).
- Branch naming and base branch (template per repo, default `origin/main`).
- Where worktrees live (outside the repo, cleaned up after the WIP commit) and what happens on Pull / failure.
- Tests: run in the job's worktree with the repo's own test command, or queued one at a time? (The old design had a
  separate "bench" checkout and a test queue; that may be more than a home setup needs.)
- What the umpire shows at the end (diff summary, test results, the WIP commit).

**Groundwork already in the code (unwired; reuse or replace):**

- `server/src/ticket/types.ts`: `RepoConfig` (name, path, key prefixes, branch template, base, optional
  `sessionCwd`), `BenchConfig` (separate test checkout + command template), and the `Git` runner type. The bench
  command placeholders must be shell-escaped or run via `execFile` when wired up (comment in the file).
- `server/src/ticket/runGit.ts`: git runner with credential prompts turned off.
- `shared/src/types.ts`: `Play` includes `'ticket'`; `Job.ticket?: TicketInfo`; `Job.tests?: TestRun[]`; job events
  `ticket` and `test`; `BallparkState.ticketRepos` for the job form.
- The job form, dugout and umpire panels already handle the other plays; the ticket play plugs into the same flow.

## Known gaps and backlog

Not blocking, roughly in order of value:

1. **macOS/Linux never run for real.** The process-group kill, orphan check (`ps`), hook install paths and permission
   rule forms have unit tests only.
2. **Manager-mode buttons not live-tested against the real CLI:** Allow / Deny / Talk / Pull / Out / Resume work in
   tests with a fake `claude`; the Research and Free plays were run end to end.
3. **Jobs are not sandboxed** (documented). Shell commands can still write into the app folder; only the Edit tool is
   denied there. A job whose working folder is the app folder can't edit anything, and nothing warns about it.
4. The data-dir shell deny rule is a prefix, so it also matches sibling folders (`data-old`).
5. `npm run dev` injects the token into every page request (only `npm start` checks for a real navigation).
6. `resolveWindowsCommand` skips quoted PATH entries (`"C:\x"`).
7. Drills polish: crowding at home plate (up to 6 coaches) and first base (up to 4 receivers); tee ball is static;
   far balls drawn large; hover tooltip can overlap the bottom legend; real-GPU frame rate never measured.
8. The README screenshot (`docs/ballpark.png`) is from 2026-11-02; retake it from a real browser after visual changes.

**Later, not v1:** the manager as a lead agent that splits a batch of tasks across the roster.

## Picking it up on another computer

1. Install Node 22+ and Claude Code, and log in.
2. `git clone https://github.com/Rankinjustin/ballpark-agent-manager.git`, then `cd ballpark-agent-manager`.
3. `npm run setup` (installs, builds the MCP tools, installs the hook into that computer's `~/.claude/settings.json`),
   then `npm start` and open http://127.0.0.1:4410/.
4. Optional: copy `ballpark.local.example.json` to `ballpark.local.json` for machine-specific folders and rules.
5. Start Claude Code in the repo folder and ask it to read `docs/NEXT.md` and start the Plan 3 design conversation.
