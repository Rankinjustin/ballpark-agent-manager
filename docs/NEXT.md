# Where the project stands, and what's next

Last updated 2026-12-22. Read `CLAUDE.md` first for layout and rules.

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

- **The manager** (`docs/specs/01-manager/`): a head agent that turns the owner's goal into a lineup, runs the players,
  checks their work and reports. What was verified, and what was not, is in `acceptance.md` there.

## Next

Write the next spec with the owner before any code. Candidates, roughly in order of value:

1. **Working side by side safely:** each job in its own git worktree with one local commit to review. Never a push.
   Some projects can't use worktrees and need their real checkout. `server/src/ticket/` holds unused groundwork (a git
   runner and repo config): reuse or delete it there.
2. **Fuller screens:** a player page with the conversation and changed files, and the projects grouped in one view.
3. **Always on:** start at login.
4. **Sessions started in a terminal:** they are watch-only today.
5. **Other coding agents** besides Claude Code.

## Known gaps and backlog

Not blocking, roughly in order of value:

1. **macOS/Linux never run for real.** The process-group kill, orphan check (`ps`), hook install paths and permission
   rule forms have unit tests only.
2. **Goals are only proven small:** two real players at once, a few minutes. Longer goals and bigger teams are untested.
3. **Jobs are not sandboxed** (documented). Shell commands can still write into the app folder; only the Edit tool is
   denied there. A job whose working folder is the app folder can't edit anything, and nothing warns about it.
4. The data-dir shell deny rule is a prefix, so it also matches sibling folders (`data-old`).
5. `npm run dev` injects the token into every page request (only `npm start` checks for a real navigation).
6. `resolveWindowsCommand` skips quoted PATH entries (`"C:\x"`).
7. Drills polish: crowding at home plate (up to 6 coaches) and first base (up to 4 receivers); tee ball is static;
   far balls drawn large; hover tooltip can overlap the bottom legend; real-GPU frame rate never measured.
8. The README screenshot (`docs/ballpark.png`) is from 2026-11-02; retake it from a real browser after visual changes.

## Picking it up on another computer

1. Install Node 22+ and Claude Code, and log in.
2. `git clone https://github.com/Rankinjustin/ballpark-agent-manager.git`, then `cd ballpark-agent-manager`.
3. `npm run setup` (installs, builds the MCP tools, installs the hook into that computer's `~/.claude/settings.json`),
   then `npm start` and open http://127.0.0.1:4410/.
4. Optional: copy `ballpark.local.example.json` to `ballpark.local.json` for machine-specific folders and rules.
5. Start Claude Code in the repo folder and ask it to read `docs/NEXT.md` and start
   the next spec.
