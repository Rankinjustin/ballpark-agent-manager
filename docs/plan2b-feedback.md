# Brewers Ballpark — Plan 2b: Feedback round (2026-11-03)

> For agentic workers: run with superpowers:subagent-driven-development. No git (not a repo). Test-first.
> Spec: `docs/design.md`. Builds on Plan 1 (`docs/plan.md`) and Plan 2 (`docs/plan2.md`).

## Global Constraints
- All Plan 1 and Plan 2 Global Constraints still hold (localhost only; the hook never slows or breaks a session;
  per-start token; per-job secrets; no logos/photos).
- **Interface contract shared by F1 and F2:** `Assignment` gains `goal?: string` — one human sentence about the
  session's long-running purpose, e.g. `"Researching cartTotals.ts for ABC-88"`, ≤ 90 chars, already redacted.
  Status `testing` (already in `PlayerStatus`) is now produced by the server (F1). The client shows
  `goal ?? lastActivity` as the main status line.

---

### Task F1: Server — fair player picks, roster, testing status, goal sentences
**Files:** `server/src/state.ts`, `shared/src/activity.ts` (+ new `shared/src/goal.ts`), `shared/src/types.ts`,
`shared/data/roster.*.json`, new `server/src/gitInfo.ts`, `server/src/app.ts` (only the `/hook` route), tests.

1. **Fair picks.** Seat a new session/child on a *uniformly random* free player (inject an `rng` for tests), not
   the first free one (the roster lists 10 pitchers first, so pitchers always came out). Test: with a seeded rng,
   over 200 seatings on an empty field the pitcher share is within 0.35–0.60.
2. **Roster.** Remove Antonio Senzatela from `roster.brewers2026.json`, and the fictional pitcher that mirrors him
   from `roster.fictional.json`; update roster tests (21 players).
3. **Testing status.** A `PreToolUse` for `Bash`/`PowerShell` whose command runs a test runner sets status
   `testing` (lastActivity `"Running tests: <short target>"`). Runners: `npm (run )?test`,
   `npx vitest`, `vitest`, `jest`, `pytest`, `python -m pytest`, `go test`, `cargo test`, `dotnet test`,
   `mvn test`, `gradle test`, `playwright test`, `rspec`, `phpunit`. The matching `PostToolUse` (same
   `tool_use_id`) returns to `working` — unless `tool_input.run_in_background` is true, in which case `testing`
   lasts until the session's/child's next `Stop`/`SubagentStop`, or an `Edit`/`Write`. Applies to subagent
   children too (e.g. a `test-runner` helper). Export the matcher as a pure `isTestCommand(cmd)` with tests.
4. **Goal sentences** (`goal` on Assignment). Pure `describeGoal(ctx)` in `shared/src/goal.ts`:
   - **Purpose text:** the session's latest *meaningful* `UserPromptSubmit` prompt (ignore prompts < 12 chars and
     affirmations like "yes", "ok", "continue", "go ahead"); for a subagent child, the parent's matching `Agent`/`Task`
     `PreToolUse` `tool_input.description` (queue pending descriptions per parent; `SubagentStart` pops the oldest
     whose `subagent_type` matches `agent_type`, else the oldest).
   - **Ticket:** first `\b[A-Z][A-Z0-9]{1,9}-\d+\b` in the purpose text, else in the git branch of `cwd`
     (`gitInfo.ts`: `git -C <cwd> rev-parse --abbrev-ref HEAD`, 1 s timeout, cached per cwd for 60 s, never
     blocks the `/hook` response, failures → no ticket).
   - **Phase** from the last ~8 tool calls: Read/Grep/Glob/WebFetch/WebSearch → "Researching"; Edit/Write/MultiEdit
     → "Fixing" (or "Building" if no ticket and the prompt says build/add/create/implement); testing → "Testing";
     agent type or prompt containing review → "Reviewing"; Agent tool → "Coordinating helpers"; Plan mode or
     prompt starting "plan"/"design" → "Planning".
   - **Subject:** the most-touched file basename (or folder) in those calls, else a 4–6 word summary of the
     purpose text.
   - **Sentence:** `"<Phase> <subject> for <TICKET>"`, or `"<Phase> <subject>"` with no ticket, ≤ 90 chars, passed
     through `redact()`. Examples to test: prompt "/fix ABC-123" + Grep/Read of checkoutRoute.ts →
     `"Researching checkoutRoute.ts for ABC-123"`; branch `feature/WEB-42` + Edit priceLabel.ts →
     `"Fixing priceLabel.ts for WEB-42"`; no ticket, prompt "add a dark mode toggle", Edit App.tsx →
     `"Building App.tsx"`… (choose and document the exact rule).
   - Recomputed on every event for that assignment; stored in `goal`.

### Task F2: Client — field layout and drills, goal display
**Files:** `client/src/scene/layout.ts`, `client/src/scene/DrillScene.tsx`, `client/src/scene/drillMotion.ts`,
`client/src/scene/Field.tsx`, `shared/src/drills.ts`, `client/src/scene/PlayerFigure.tsx`, `client/src/ui/SidePanel.tsx`,
`client/src/scene/scoreboardLines.ts`, tests. Starts after Plan 2 Task 5 is reviewed.

1. **Throwing area.** Long toss, partner catch and pitcher stretching happen in **right field near our dugout**
   (first-base side), not left field. Long toss pairs spread farther apart (target ≈ 55–70 m between partners,
   staying inside the right-field grass and clear of the warning track).
2. **Pitchers shag fly balls only during BP**, i.e. while at least one hitter is `testing` at the turtle. Otherwise
   `shagFlies` is not in a pitcher's drill rotation (`drillsFor(p, { bpActive })`). Test both.
3. **On-deck circles and coaches' boxes**: place them per the Official Baseball Rules field diagram (research the
   exact offsets: on-deck circle size and position relative to home plate and the dugouts; coaches' box size and
   distance from the foul lines/bases). Layout tests assert the documented numbers (convert feet → our metres).
4. **Goal display.** Main status line = `goal ?? lastActivity` in the nameplate, hover tooltip, side panel (new
   top row "GOAL"; keep DRILL and DOING NOW) and scoreboard rows. `testing` players show "Testing ..." text and go
   to the turtle/bullpen as before.

### Task F3: Portability, `npm start`, and the "how it works" README
**Files:** `server/src/jobs/*`, `server/src/installHook.ts`, `server/src/cli/hook.ts`, `hooks/readonly-guard.mjs`,
`server/src/index.ts`, `server/src/app.ts` (static serving), new `ballpark.local.example.json`,
`server/src/config.ts`, root `package.json`, `README.md`, `docs/how-it-works.md`. Starts after F1 and Task 5.

1. **No machine-specific paths in code.** Remove every hard-coded user-folder or project path from runtime code; derive
   the app root from `import.meta.url`. Machine specifics (read-only folders, protected folders, extra deny rules)
   move to an optional config: `ballpark.local.json` at the app root (git-ignored; `ballpark.local.example.json`
   shipped) with `{ "readOnlyDirs": [...], "protectedDirs": [...], "extraDeny": [...], "defaultCwd": "..." }`.
   Defaults with no config: no protected paths beyond the app's own `data/`, default job folder = the user's home
   directory. Any personal preset lives only in the git-ignored local file.
2. **Cross-platform.** Process-tree kill and orphan check work on macOS/Linux (`process.kill(-pid)` with
   `detached` spawn groups; `ps -o lstart=,command= -p <pid>`), keep the Windows path (`taskkill`, PowerShell
   lookup). Permission-rule path forms for POSIX (`//abs/path`). Node scripts only in npm scripts (no `cmd`/PS-only
   syntax). Tests that are OS-specific use `skipIf` with a comment.
3. **Any project, any user.** The hook is installed in the user-level `~/.claude/settings.json`, so every Claude Code
   session on the machine shows up, in any folder or language — document this. `npm run setup` = install deps,
   build `mcp`, install the hook. `npm start` = build the client and serve it from the server on one port
   (token injected server-side), so users don't need the Vite dev server. `npm run dev` stays for development.
4. **README.md** (rewrite, plain language) + `docs/how-it-works.md` (detail): what it is; quick start for a new
   user (Node ≥ 22, Claude Code installed and logged in, `npm run setup`, `npm start`, open the page); how the app
   learns what agents do — a diagram and step-by-step: Claude Code fires hook events → the tiny hook script posts
   the JSON to `127.0.0.1:4410/hook` in the background → the server's reducer turns events into players, statuses,
   goal sentences, subagent helpers → WebSocket → the 3D page; what data is read (event names, tool names, short
   tool inputs, prompts' first words, cwd/branch), redaction, nothing leaves the machine; manager mode — the app
   starts `claude -p` with stream-json, the ballpark MCP tools (`ask_manager`, `submit_plan`, `report_step`,
   `permission`) carry questions to the dugout, per-job secrets; config file; uninstall (`npm run hook:uninstall`);
   troubleshooting (no players → is the hook installed / server running; subagents → re-run `hook:install`).
