# Brewers Ballpark — Plan 2: Manager Mode

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the user clicks a player in the dugout, picks a play, types the job, and the app runs it as a headless Claude
Code session. The player drills while it works and returns to the dugout to ask questions or get the plan OK'd. At
the end, the umpire makes the safe/out call. Dead sessions go to the trainer's room and can be resumed.

**Architecture:**
- **Job runner.** A `JobManager` in the server spawns `claude -p --input-format stream-json --output-format
  stream-json --verbose` per job, on the user's login. Talk, dugout answers and "out" feedback are written to the
  process's stdin as user messages, and stdout is parsed into a live feed.
- **Ballpark tools.** A small stdio MCP server (`ballpark-mcp`) that the app passes via `--mcp-config` gives the
  player four tools: `ask_manager`, `submit_plan`, `report_step`, and `permission` (wired up through
  `--permission-prompt-tool`). The MCP server forwards each tool call to the app over HTTP with the per-start token
  and blocks until the user answers in the dugout.
- **Hook events from players.** The watch hook (Plan 1) also fires inside player sessions. It tags those events with
  the job id (env `BALLPARK_JOB`), so the reducer updates the job's own player and doesn't create a second watch
  player.

**Tech Stack:** Plan 1's stack, plus `@modelcontextprotocol/sdk` (stdio server) in a new `mcp` workspace.

**Spec:** `docs/design.md`. This plan covers §4.2 and §6; branches
and worktrees (Work-a-ticket) are Plan 3 (§8).

## Global Constraints

- All Plan 1 Global Constraints still hold (`docs/plan.md`).
- **Token before launch.** Before any route that starts, steers or stops a job exists, the server requires a
  per-start random token (`X-Ballpark-Token`) on every `/api/*` route. The token is written to `data/token`
  (overwritten each start). The Vite dev server injects it into the page via a plugin that reads the file. The MCP
  server reads it from env `BALLPARK_TOKEN`. Requests to `/api/*` without the right token get 401.
- **Exact spawn command** for every job, with `<cwd>` from the job form:
  `claude -p --input-format stream-json --output-format stream-json --verbose --permission-mode <mode>
  --permission-prompt-tool mcp__ballpark__permission --mcp-config <data/jobs/<id>/mcp.json>
  --settings <data/jobs/<id>/settings.json> --append-system-prompt-file <data/jobs/<id>/play.md>`
  - `<mode>` defaults to `auto` and can be set with env `BALLPARK_PERMISSION_MODE`.
  - The process gets env `BALLPARK_JOB=<id>`, `BALLPARK_TOKEN`, `BALLPARK_URL` and `MCP_TOOL_TIMEOUT=86400000`
    (24 h, so dugout tools can wait for the user).
  - Resume adds `--resume <sessionId>`.
- **Hard blocks** go in the job's `settings.json` as `permissions.deny`, whatever your other settings say:
  `Bash(git push:*)`, `Bash(git stash:*)`, `Bash(git reset:*)`, `Bash(git checkout:*)`, `Bash(git switch:*)`,
  `Bash(git commit:*)`, plus whatever `ballpark.local.json` adds: `protectedDirs` (no edits or writes there) and
  `extraDeny` (extra rules).
- **Read-only folders come from config.** Any job whose `cwd` is under one of the `readOnlyDirs` in
  `ballpark.local.json` also denies `Edit`, `Write` and `NotebookEdit` there. Elsewhere, Free task may edit under
  your normal mode.
- **At most 6 jobs** in `running`/`waiting` at once (env `BALLPARK_MAX_JOBS`). A 7th start gets a 409 response, and
  the UI says "Bullpen's full: 6 players working".
- **Nothing is pushed or committed** by the app itself.

## Review Focus

1. **The `claude` process dies mid-job** (network error, crash, killed). The player goes to the trainer's room with
   the last error. Resume restarts with `--resume <sessionId>` and nothing is lost. Test in Task 3.
2. **the user answers a dugout question after a long time** (hours), or the server restarts while a question is open.
   The MCP tool keeps waiting or re-polls. After a server restart, open questions are reloaded from disk and still
   answerable. Tests in Tasks 2 and 4.
3. **A web page or local process without the token** tries to start a job. It gets 401. Test in Task 1.
4. **Pull the player while a dugout question is open.** The process is killed, the pending MCP call is released with
   a "job stopped" result, and the player goes back to the dugout idle. Test in Task 3.
5. **Hook events from a player's own session** must not create a second (watch) player. Test in Task 2.

---

### Task 1: Per-start token and job API skeleton

**Files:**
- Modify: `server/src/app.ts`, `server/src/index.ts`, `client/vite.config.ts`, `client/src/store.ts`
- Create: `server/src/token.ts`, `server/test/token.test.ts`

**Interfaces (Produces):**
- `createToken(dataDir: string): string` (writes `data/token`, 32 random hex bytes) and
  `checkToken(req: IncomingMessage, token: string): boolean`.
- `/api/*` routes return 401 without a valid `X-Ballpark-Token`.
- The client's `apiFetch(path: string, init?: RequestInit): Promise<Response>` adds the header. It reads the token
  from `window.__BALLPARK_TOKEN__`, which the Vite plugin injects via `transformIndexHtml` from `../data/token`.

- [ ] **Step 1: Failing tests:**
  - `POST /api/jobs without token → 401`,
  - `with wrong token → 401`,
  - `with token → not 401` (the route can be a 501 stub for now),
  - `token file rewritten each start` (two `createServer` calls give different tokens),
  - `/hook and /state still work without a token` (the Plan 1 feed is unchanged).
- [ ] **Step 2: Run** `npm test -w server`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS,
  and `npm run typecheck` is clean.

### Task 2: Job model, reducer integration and hook tagging

**Files:**
- Modify: `shared/src/types.ts`, `server/src/state.ts`, `hooks/ballpark-hook.mjs`, `server/src/persist.ts`
- Create: `server/test/jobs-state.test.ts`

**Interfaces (Produces):**
```ts
export type Play = 'research' | 'review' | 'free';
export type JobPhase = 'starting' | 'running' | 'dugout' | 'umpire' | 'trainer' | 'safe' | 'pulled';
export interface DugoutItem { id: string; kind: 'question' | 'plan' | 'permission'; text: string;
  createdAt: number; answer?: string }
export interface Job { id: string; playerId: string; play: Play; task: string; cwd: string; sessionId?: string;
  phase: JobPhase; step?: string; dugout: DugoutItem[]; feed: string[]; result?: string; error?: string;
  startedAt: number; updatedAt: number }
// BallparkState gains: jobs: Job[]
// HookEvent gains: ballpark_job?: string
export function applyJobEvent(s: BallparkState, ev: JobEvent, now: number): BallparkState; // pure
export type JobEvent =
  | { type: 'created'; job: Job } | { type: 'session'; id: string; sessionId: string }
  | { type: 'feed'; id: string; line: string } | { type: 'step'; id: string; step: string }
  | { type: 'dugout'; id: string; item: DugoutItem } | { type: 'answered'; id: string; itemId: string; answer: string }
  | { type: 'finished'; id: string; result: string } | { type: 'died'; id: string; error: string }
  | { type: 'safe'; id: string } | { type: 'out'; id: string; feedback: string } | { type: 'pulled'; id: string }
  | { type: 'resumed'; id: string };
```

**Rules:**
- **Player status for a manager job:**

| Phase | Status |
|---|---|
| `running` | `working` |
| `dugout` | `waiting` (dugout) |
| `umpire` | `done` |
| `trainer` | `error` |
| `safe` / `pulled` | the player is freed |

  Assignments for manager jobs have `source: 'manager'` and `sessionId = 'job:' + id`.
- **Feed** keeps the last 200 lines.
- **Phase changes:**
  - A `dugout` item moves the job to phase `dugout`.
  - Answering the last open item moves it back to `running`.
  - `out` moves it to `running`; `safe` moves it to `safe`.
- **Tagged hook events** (with `ballpark_job`) never create a watch assignment. A `PreToolUse` or `PostToolUse` sets
  the job player's `lastActivity`; other tagged events are ignored. The hook adds `ballpark_job` from
  `process.env.BALLPARK_JOB` when it's set.
- **Jobs persist** in `state.json`. On load, jobs in `starting`/`running` become `trainer` with
  error "server restarted". Jobs in `dugout`/`umpire` stay as they are, and their open items are still answerable.

- [ ] **Step 1: Failing tests:**
  - `created job assigns its player as manager/working`,
  - `dugout item → waiting, answer → working`,
  - `finished → done at umpire`, `safe frees player`,
  - `out returns to running with feedback in feed`,
  - `died → error`,
  - `tagged PreToolUse updates job player lastActivity and creates no watch player`,
  - `feed capped at 200`,
  - `reload turns running jobs into trainer, keeps dugout items`,
  - hook: `BALLPARK_JOB env adds ballpark_job to the posted body`.
- [ ] **Step 2: Run** the tests. Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.

### Task 3: JobManager (spawn, stream, talk, pull, resume, limit)

**Files:**
- Create: `server/src/jobs/manager.ts`, `server/src/jobs/streamParse.ts`, `server/src/jobs/jobFiles.ts`,
  `server/src/jobs/plays.ts`, `server/test/jobs/manager.test.ts`, `server/test/jobs/streamParse.test.ts`,
  `server/test/fixtures/fake-claude.mjs`

**Interfaces:**
- Consumes: Task 2 `applyJobEvent`/types and Task 1's token.
- Produces:
```ts
export interface JobManagerOpts { dataDir: string; claudeBin: string; maxJobs: number; token: string;
  baseUrl: string; emit: (ev: JobEvent) => void }
export class JobManager {
  constructor(o: JobManagerOpts);
  start(req: { playerId: string; play: Play; task: string; cwd: string }): Job;   // throws LimitError at max
  talk(id: string, text: string): void;      // writes a stream-json user message to stdin
  pull(id: string): void;                    // kill tree, release pending MCP waits, emit pulled
  resume(id: string): void;                  // respawn with --resume sessionId
  out(id: string, feedback: string): void;   // talk + emit out
  safe(id: string): void;                    // close stdin, emit safe
}
export function parseStreamLine(line: string): { sessionId?: string; feed?: string; result?: string; error?: string };
export function playPrompt(play: Play, task: string): string;  // contents of play.md
export function jobSettings(cwd: string): object;               // permissions.deny per Global Constraints
```

**Decided:**
- **Spawn** exactly as Global Constraints says. `claudeBin` defaults to `claude` (env `BALLPARK_CLAUDE`).
- **First stdin message** is `{"type":"user","message":{"role":"user","content":"<task>"}}`.
- **Stream parsing:**
  - The `system`/`init` line gives `sessionId`.
  - `assistant` text and `tool_use` names become short feed lines (≤ 160 chars).
  - A `result` line means the turn finished. If the play's prompt says the job is complete, emit `finished` with the
    result text. A `result` with `is_error` emits `died`.
  - Process exit without a `safe`/`pulled` emits `died` (the trainer's room).
- **Play prompts** (`plays.ts`), appended to the system prompt. Each ends with: "You are a player in the Brewers
  Ballpark. Use ask_manager for any question for the user; never guess. Call report_step at each step. When finished,
  give a final report that states plainly what is unverified."
  - `research`: read-only. Never edit files; investigate and report.
  - `review`: read-only; review the changes on the given branch (or the working tree) for bugs and risky changes, and report findings with file:line.
  - `free`: do the task. Before any file change, call `submit_plan` and wait for approval.
- **Windows kill:** `pull` uses `taskkill /PID <pid> /T /F`.
- **Verify against the Claude Code docs** before relying on them (ask the `claude-code-guide` agent, or check
  `claude --help`):
  - the Windows absolute-path syntax for `permissions.deny` `Edit(...)` rules,
  - that `--append-system-prompt-file` exists,
  - the exact stream-json input message shape.

  Record what you found in the report.
- Tests use `fake-claude.mjs`, a script that speaks the stream-json protocol (init, a few assistant lines, then a
  result, or crash on cue), via `claudeBin: 'node fake-claude.mjs'`. No real `claude` runs in unit tests.

- [ ] **Step 1: Failing tests:**
  - `start spawns with the exact argument list` (the fake echoes argv),
  - `init line sets sessionId`,
  - `assistant lines feed`,
  - `result → finished`,
  - `crash → died → trainer`,
  - `resume passes --resume <sessionId>`,
  - `talk writes a user message the fake echoes back`,
  - `pull kills the process and emits pulled`,
  - `7th start throws LimitError`,
  - `job settings deny edits under a configured read-only folder and allow elsewhere`,
  - `deny list contains every Global Constraints entry`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.

### Task 4: Ballpark MCP server and dugout HTTP routes

**Files:**
- Create: `mcp/package.json`, `mcp/src/index.ts`, `mcp/test/mcp.test.ts`, `server/src/jobs/dugout.ts`,
  `server/test/jobs/dugout.test.ts`
- Modify: `server/src/app.ts` (routes), root `package.json` (workspace `mcp`)

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - **Server routes** (all need the token):
    - `POST /api/jobs` with `{playerId, play, task, cwd}` → `Job` (409 at the limit);
    - `POST /api/jobs/:id/talk {text}`;
    - `POST /api/jobs/:id/pull`, `/resume`, `/safe`;
    - `POST /api/jobs/:id/out {feedback}`;
    - `POST /api/jobs/:id/dugout/:itemId/answer {answer}`.
  - **MCP-facing routes** (token too):
    - `POST /api/mcp/:jobId/ask {kind, text}` returns `{itemId}`;
    - `GET /api/mcp/:jobId/wait/:itemId` long-polls up to 25 s and returns `{answer}` or `{pending:true}`;
    - `POST /api/mcp/:jobId/step {step}`.
  - **MCP tools** (server name `ballpark`):
    - `ask_manager({question})` returns the answer text;
    - `submit_plan({plan})` returns `"approved"` or the feedback text;
    - `report_step({step})` returns `"ok"`;
    - `permission({tool_name, input})` returns the permission-prompt result
      `{"behavior":"allow","updatedInput":input}` or `{"behavior":"deny","message":...}`. It's asked in the dugout
      as kind `permission` with the tool and a short input summary, and the user answers allow or deny.
  - The tools loop on `wait` until they get an answer, so they survive long waits and server restarts. A `pulled` job
    answers `{answer: "__stopped__"}`, and the tool then returns "Job stopped by the manager." (deny for
    `permission`).
- `mcp.json` for a job is `{ "mcpServers": { "ballpark": { "command": "node", "args":
  ["<abs>/mcp/dist/index.js"] } } }`. The env passes through from the parent. Build `mcp` with `tsc` to `dist`; the
  root `postinstall`/`build` builds it.

- [ ] **Step 1: Failing tests:**
  - dugout: `ask creates an open item and moves the job to dugout`,
  - `wait returns pending then the answer after answer route`,
  - `answer persists across a server restart (reload from disk)`,
  - `pull releases waiters with __stopped__`.
  - MCP (spawn the built server over stdio with a fake app on a test port):
    - `ask_manager returns the answer`,
    - `permission maps allow and deny to the prompt-tool JSON`,
    - `submit_plan returns approved`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.

### Task 5: Client: hand out a job, dugout conversation, umpire, trainer's room

**Files:**
- Create: `client/src/ui/JobForm.tsx`, `client/src/ui/DugoutPanel.tsx`, `client/src/ui/UmpirePanel.tsx`,
  `client/src/ui/jobView.ts`, `client/test/jobView.test.ts`, `client/src/scene/Umpire.tsx`,
  `client/src/scene/Manager.tsx`
- Modify: `client/src/ui/SidePanel.tsx`, `client/src/scene/layout.ts`, `client/src/scene/Ballpark.tsx`

**Behaviour (decided):**
- **Selecting an idle player** in the dugout shows **"Hand him a job"** in the side panel:
  - play picker (Research / Review / Free task),
  - task text,
  - working folder (default your home directory, or `defaultCwd` from `ballpark.local.json`),
  - Start (POST `/api/jobs`); a 409 shows "Bullpen's full".
- **A manager job's player** shows the play, current step, the live feed (last 50 lines, auto-scroll), **Talk** (text
  box) and **Pull the player** (with confirm).
- **Dugout:**
  - A player with open dugout items stands next to the **manager figure** with a speech bubble.
  - His side panel lists the items:
    - questions get an answer box,
    - plans get Approve and Send feedback,
    - permissions get Allow and Deny.
  - The HUD shows a count of open dugout items. Clicking it flies to the dugout.
- **Umpire:**
  - A finished job's player walks to the **umpire figure** behind home plate.
  - The panel shows the final report, a **Safe** button (accept) and **Out** with a feedback box (send back).
- **Trainer's room:** players in phase `trainer` stand in `ZONES.trainer` with a red light. The panel shows the
  error and a **Resume** button.
- **Pure helpers** in `jobView.ts`: `jobActions(job): Array<'talk'|'pull'|'answer'|'safe'|'out'|'resume'>` and
  `openDugoutCount(state): number`. Components stay thin.

- [ ] **Step 1: Failing tests** (`jobView`):
  - `running → talk, pull`,
  - `dugout → answer, pull`,
  - `umpire → safe, out`,
  - `trainer → resume, pull`,
  - `openDugoutCount counts unanswered items across jobs`.
  - layout: `umpire anchor behind home plate`, `trainer players in trainer zone`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS, and typecheck and
  build are clean.
- [ ] **Step 5: End-to-end with a REAL session.** It runs on the user's login and uses a little usage. Start
  `npm run dev` and hand a player a **Research** job in `the brewersBallpark folder`:
  "List the files in hooks/ and say what the hook does, then call ask_manager to ask whether to also summarise
  server/; finish after the answer." Screenshot:
  - the player drilling,
  - the dugout question,
  - (after answering) the umpire panel with the report.

  LOOK at each. Then press Safe and confirm the player returns to the dugout. Also run a Free task in a temp folder
  that writes a file: it must stop for `submit_plan` in the dugout first.

---

## Design coverage

| Spec | Where |
|---|---|
| §4.2 manager mode | Tasks 3–5 |
| §6 plays (Research, Review, Free) | Task 3 `plays.ts`. The Work-a-ticket play is Plan 3 (needs branches and the cage). |
| §6 dugout plan OK and questions | Tasks 4–5 (`submit_plan`, `ask_manager`) |
| §6 no "done" without proof | Plan 3 (tests); Plan 2 prompts require an "unverified" section |
| §6 talk, pull, trainer's room, limit 6, permissions, hard blocks | Tasks 3–5, Global Constraints |
| §5 manager and umpire figures | Task 5 |
| §10 MCP tool server | Task 4 |
| Final-review Ruling 11 (token) | Task 1 |
