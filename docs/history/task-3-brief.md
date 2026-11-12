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
  - `job settings deny edits under a read-only folder and allow elsewhere`,
  - `deny list contains every Global Constraints entry`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.

