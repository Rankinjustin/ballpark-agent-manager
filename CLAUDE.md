# Brewers Ballpark: notes for Claude

A local web app that shows every Claude Code session on this computer as a baseball player in a 3D ballpark, or a football player at Lambeau Field
("watch mode"), and can hand players headless `claude -p` jobs ("manager mode"). Start with
`README.md` (what it does, setup) and `docs/how-it-works.md` (architecture, security model). **What to work on next
is in `docs/NEXT.md`.**

## Layout

npm workspaces, TypeScript everywhere, Node >= 22.13, vitest.

| Folder | What it is |
|---|---|
| `shared/` | Types (`types.ts`), roster, drills, goal sentences (`goal.ts`), activity text + secret redaction (`activity.ts`), test-command detection |
| `server/` | HTTP + WebSocket server on 127.0.0.1 (`app.ts`), hook-event reducer (`state.ts`), persistence, token, hook installer, config (`config.ts`), terminal sessions (`terminals.ts`), what was said per session (`conversations.ts`) |
| `server/src/jobs/` | Manager mode: spawns/kills `claude -p` (`manager.ts`), per-job settings and deny rules (`jobFiles.ts`), plays (`plays.ts`), dugout questions/permissions (`dugout.ts`), one editing job per folder (`folders.ts`), check and setup commands (`check.ts`), a job's own copy (`copies.ts`), git (`runGit.ts`) |
| `client/` | React + React Three Fiber page: `scene/` (stadium, players, drills; `sport.ts` picks baseball or `scene/football/`), `ui/` (cards, player panel, job form) |
| `mcp/` | `index.ts`: the players' MCP server (`ask_manager`, `submit_plan`, `report_step`, `permission`) |
| `hooks/` | Installed into the user's Claude Code settings: `ballpark-hook.mjs` (reports events), `ballpark-wait.mjs` (waits for the owner's answer to a terminal session). `readonly-guard.mjs` is the job shell guard |
| `docs/` | `design.md` (product design), `plan*.md` (finished plans 1, 2, 2b), `history/` (build ledger and task briefs) |

## Commands

- `npm test` and `npm run typecheck` from the root run every workspace. Both must pass before calling work done.
  One workspace: `npm test -w server`. GitHub runs them on Windows, macOS and Linux too (`.github/workflows/tests.yml`).
- `client/test/page.test.tsx` drives the real page against the real app, without a browser: a change of what a button or a card does
  belongs there. It has no 3D; look at the players themselves in a browser.
- `npm run dev`: server with auto-reload on 4410 + Vite page on http://localhost:5173. `npm start`: built page on 4410.
- `npm run demo` posts fake sessions to a running server (`BALLPARK_URL` picks the server).

## Who is who

The **owner** is the person. **Players** are the agents. The **manager** is only a figure on the field that players report to:
there is no AI behind him. In code, `source: 'manager'` and "manager job" mean any job the app runs.

## Rules for working here

- **`docs/constitution.md` applies to every change.** New features start with a spec in `docs/specs/`, approved by the
  owner before code.

- **Never run `npm run setup` or `npm run hook:install` from a scratch clone or test folder.** They rewrite the hook in
  the user's real `~/.claude/settings.json` to point at that folder. Ask before running them at all.
- **The app never starts by itself or without a window**: nothing in the sign-in list, no hidden script. Security software flags that, and tests
  don't touch the registry either.
- **Throwaway servers:** use `BALLPARK_PORT=<other port>` and `BALLPARK_DATA=<scratch folder>` so the user's running
  ballpark and its `data/` (token, state, jobs) are untouched, and `BALLPARK_COPIES=<scratch folder>` for jobs' copies. Stop every process you start.
- **Portability check before a release:** clone into an empty folder, `npm ci`, `npm run typecheck`, `npm test`,
  `BALLPARK_PORT=4499 npm start`, load the page. A file ignored by mistake only shows up this way.
- **Keep the repo generic.** It is public. Examples in code, tests and docs use made-up tickets, paths and names
  (`ABC-123`, `C:\Projects\...`, `/home/you/...`). Machine-specific rules belong in the git-ignored
  `ballpark.local.json` (see `ballpark.local.example.json`), never in tracked files.
- Ignored and local-only: `data/`, `ballpark.local.json`, `docs/screenshots/`, `.sdd2/`, `.remember/`.
- Write tests with the change. Keep diffs small and in the existing style; plays and config are data, not one-offs.

## Things that have bitten before

- `git worktree remove` on Windows (seen with git 2.20) follows a linked folder in the copy and empties the real one, and it stops
  halfway when a program has the copy open. `copies.ts` renames and deletes the copy itself.
- Git run in a folder without its own `.git` uses a repository further up, such as a home folder. `copies.ts` checks first.
- Claude Code only honours `Edit(path)` permission rules for file changes (they cover Write and NotebookEdit) and
  prints a warning for `Write(path)`/`NotebookEdit(path)` rules. Emit Edit rules only.
- The UI token changes on every server start. The page gets it only on a real browser navigation (`Sec-Fetch-*`
  headers) and reloads itself when the server refuses it. `/state` and `/ws` need it; `/hook` does not.
- The watching hook must never slow or break a Claude Code session: it is async, exits within ~0.5 s, prints nothing, and
  sends only the fields the server reads (no file contents or tool output).
- The waiting hook may wait for the owner: in the background after a turn, and beside a permission prompt. It must exit 0 without
  output at once unless `CLAUDE_CODE_ENTRYPOINT` is `cli` and the app answers. In a headless run it would hang the run.
- Facts about Claude Code that `terminals.ts` relies on (2.1.358): a no in the terminal kills the permission hook, a yes doesn't;
  `claude agents --json` says `busy`, not `waiting`, while a helper asks; hook events can arrive late or not at all.
- Tests that run hooks must strip `CLAUDE*` and `BALLPARK*` from the environment: they may run inside a Claude session.
- `JobManager` calls emit their events synchronously, before they return. Code that reacts to an event must not start or
  stop jobs based on state the caller hasn't saved yet (one assignment once started 21 agents this way).
- Regexes in `readonly-guard.mjs` run on every job command: keep them linear-time (no ambiguous repeats like
  `(--?\S+\s+)*`) and anchor command matches so quoted text isn't blocked.
- Headless Chrome/Edge could not render the WebGL scene for screenshots on the Windows dev machine; take
  screenshots from a real browser window.
- On Windows, npm-installed Claude Code is a `claude.cmd` shim that `spawn` can't run directly;
  `resolveWindowsCommand` in `manager.ts` handles it.
