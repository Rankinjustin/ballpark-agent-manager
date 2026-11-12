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
     through `redact()`. Examples to test: prompt "/fix ABC-123" + Grep/Read of cartTotals.ts →
     `"Researching cartTotals.ts for ABC-123"`; branch `feature/WEB-212` + Edit checkout.ts →
     `"Fixing checkout.ts for WEB-212"`; no ticket, prompt "add a dark mode toggle", Edit App.tsx →
     `"Building App.tsx"`… (choose and document the exact rule).
   - Recomputed on every event for that assignment; stored in `goal`.

## Global Constraints
- All Plan 1 and Plan 2 Global Constraints still hold (localhost only; the hook never slows or breaks a session;
  per-start token; per-job secrets; no logos/photos).
- **Interface contract shared by F1 and F2:** `Assignment` gains `goal?: string` — one human sentence about the
  session's long-running purpose, e.g. `"Researching cartTotals.ts for ABC-123"`, ≤ 90 chars, already redacted.
  Status `testing` (already in `PlayerStatus`) is now produced by the server (F1). The client shows
  `goal ?? lastActivity` as the main status line.

---
