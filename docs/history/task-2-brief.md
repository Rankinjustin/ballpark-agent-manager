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

