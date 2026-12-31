# Where the project stands, and what's next

Last updated 2026-12-31. Read `CLAUDE.md` first for layout and rules.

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

- **The AI manager** (`docs/specs/01-manager/`) was built, then taken out again by spec 02.

## Next

1. **Players report to the manager** (`docs/specs/02-report-to-the-manager/`): done. See `acceptance.md`
   there. Starting at sign-in was taken out again on 2026-12-30.
2. **GitHub issues** (`docs/specs/03-github-issues/`): built, and tried with a real repo on 2026-12-30. See `acceptance.md` there.
3. **A new look** (`docs/specs/04-new-look/`): done: a realistic park and realistic players.
4. **Football** (`docs/specs/05-football/`): done: a stadium and football drills, picked by the `roster` setting. See
   `acceptance.md` there.
5. **Switch the sport on the page** (`docs/specs/06-switch-sport/`): done: a button beside **New job**. See `acceptance.md` there.
6. **Fixes from a review of the whole project** (`docs/specs/07-review-fixes/`): built 2026-12-31. The page lists what is left.
7. **Other coding agents** besides Claude Code.

## Known gaps and backlog

Not blocking, roughly in order of value:

1. **macOS/Linux never run for real.** The process-group kill, orphan check (`ps`), hook install paths and permission
   rule forms have unit tests only.
2. **Jobs are only proven small:** two real players at once, a few minutes. Longer jobs and more players are untested.
3. **Jobs are not sandboxed** (documented). Shell commands can still write into the app folder; only the Edit tool is
   denied there. A job whose working folder is the app folder can't edit anything, and nothing warns about it.
4. The data-dir shell deny rule is a prefix, so it also matches sibling folders (`data-old`).
5. `npm run dev` injects the token into every page request (only `npm start` checks for a real navigation).
6. `resolveWindowsCommand` skips quoted PATH entries (`"C:\x"`).
7. Drills polish: crowding at home plate (up to 6 coaches) and first base (up to 4 receivers); tee ball is static;
   far balls drawn large; hover tooltip can overlap the bottom legend; real-GPU frame rate never measured.
8. The read-only guard takes any `>` for writing to a file, so a Research or Review job can't run a harmless command such as
   `node -e "() => {}"`.

## Picking it up on another computer

1. Install Node 22+ and Claude Code, and log in.
2. `git clone https://github.com/Rankinjustin/sports-agent-manager.git`, then `cd sports-agent-manager`.
3. `npm run setup` (installs, builds the MCP tools, installs the hook into that computer's `~/.claude/settings.json`),
   then `npm start` and open http://127.0.0.1:4410/.
4. Optional: copy `ballpark.local.example.json` to `ballpark.local.json` for machine-specific folders and rules.
5. Start Claude Code in the repo folder and ask it to read `docs/NEXT.md` and start
   the next spec.
