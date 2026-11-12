# Brewers Ballpark — Plan 1: Ballpark and Watch Mode

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a running 3D Brewers ballpark that shows your own terminal Claude
Code sessions (watch mode) as players doing position-correct drills.

**Architecture:** An npm-workspaces monorepo with three packages:
- `shared`: types, roster, drill rules, pure functions.
- `server`: Node/TS, an HTTP endpoint for hook events, a WebSocket that pushes state, and state saved to disk.
- `client`: React + React Three Fiber.

A tiny hook script, installed in `~/.claude/settings.json`, posts each Claude Code hook event to the server. Pure
reducers turn events into player state. The client renders that state.

**Tech Stack:**
- Node 24 (engines `>=22`), TypeScript 5.6+, npm workspaces, `concurrently`, Vitest 3.
- Server: `ws`.
- Client: Vite + React 18 + `@react-three/fiber`, `@react-three/drei`, `zustand`.

**Spec:** `docs/design.md`

**Scope:** The design covers three subsystems. This is Plan 1 of 3:
- **Plan 1:** design sections 3, 4.1, 5, 7 and 9.
- **Plan 2:** manager mode: headless sessions, plays, dugout, umpire, trainer's room, MCP tools; design 4.2 and 6.
- **Plan 3:** worktrees, branches and the Work-a-ticket play (needs a generic redesign).

Plans 2 and 3 get written after this one ships, using what the live app teaches.

## Global Constraints

- Project root: `brewersBallpark/`. Layout: root
  `package.json` with workspaces `shared`, `server`, `client`; scripts `dev`, `test`, `typecheck`.
- **No git writes** unless asked, so skip every "commit" step; the rule is no git writes unless
  asked.
- Runs only on localhost. No accounts, no cloud, no API key.
- The server listens on `127.0.0.1:4410` and the client dev server on `5173`. Nothing binds to `0.0.0.0`.
- **The hook must never slow or break a Claude Code session.** It always exits 0, writes nothing to stdout, and
  gives up after 500 ms.
- No official Brewers logos and no player photos. Real names and numbers are allowed (local only). Setting
  `BALLPARK_ROSTER=fictional` swaps in look-alike fictional players.
- Pitchers never take batting practice. A pitcher's test station is the bullpen; a position player's is the cage.
  copy.

## Review Focus

1. **The app is off or crashed while you work.** The hook must return within 500 ms, exit 0 and print nothing.
   Covered by a test in Task 3.
2. **Hook install on a settings file that already has many hooks**. All existing hooks stay, a second install is a no-op, and a backup is written. Tests in Task 4.
3. **A terminal closed without `SessionEnd`.** Its player must not stay "working" forever; after 30 minutes with no
   events it goes back to the dugout. Test in Task 2.
4. **More live sessions than free players.** Extra sessions are tracked as unassigned and counted on the
   scoreboard; nothing crashes. Test in Task 2.
5. **A corrupt or missing `data/state.json`.** The server starts with fresh state, keeps the bad file as
   `state.json.bad`, and doesn't crash. Test in Task 2.

---

### Task 1: Workspace scaffold, shared types, roster and drill rules

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `shared/package.json`, `shared/tsconfig.json`, `shared/src/types.ts`,
  `shared/src/drills.ts`, `shared/src/roster.ts`, `shared/data/roster.brewers2026.json`,
  `shared/data/roster.fictional.json`, `shared/test/drills.test.ts`, `shared/test/roster.test.ts`
- Also create the empty `server/` and `client/` workspace `package.json`s, so `npm install` works once for all.

**Interfaces (Produces):**
```ts
// shared/src/types.ts
export type Position = 'P' | 'C' | '1B' | '2B' | '3B' | 'SS' | 'LF' | 'CF' | 'RF' | 'DH';
export interface RosterEntry { id: string; name: string; number: number; position: Position;
  bats: 'L' | 'R' | 'S'; throws: 'L' | 'R'; speed: boolean }
export type PlayerStatus = 'idle' | 'working' | 'waiting' | 'testing' | 'done' | 'error';
export type Drill = 'longToss' | 'partnerCatch' | 'pitcherStretch' | 'pitcherFielding' | 'shagFlies' | 'bullpen'
  | 'grounders' | 'doublePlay' | 'flyBalls' | 'baserunning' | 'blocking' | 'framing' | 'battingPractice';
export interface Assignment { playerId: string; source: 'watch' | 'manager'; sessionId: string; label: string;
  status: PlayerStatus; lastActivity: string; cwd: string; startedAt: number; updatedAt: number }
export interface BallparkState { roster: RosterEntry[]; assignments: Assignment[]; unassigned: string[] }
export interface HookEvent { hook_event_name: string; session_id: string; cwd?: string; tool_name?: string;
  prompt?: string; message?: string }
// shared/src/drills.ts
export function drillsFor(p: RosterEntry): Drill[];          // working drills, excludes test stations
export function testStation(p: RosterEntry): 'cage' | 'bullpen';
export function pickDrill(p: RosterEntry, seed: number): Drill; // deterministic choice from drillsFor
// shared/src/roster.ts
export function loadRoster(kind: 'brewers2026' | 'fictional'): RosterEntry[];
```

- [ ] **Step 1: Write the failing tests** in `shared/test/drills.test.ts`:
  - `pitchers never get battingPractice`: for every `P` in both rosters, `drillsFor(p)` doesn't contain
    `'battingPractice'` and `testStation(p) === 'bullpen'`.
  - `pitcher drills are pitcher things`: `drillsFor(P)` is a subset of
    `['longToss','partnerCatch','pitcherStretch','pitcherFielding','shagFlies']`.
  - `catchers block and frame`: `drillsFor(C)` includes `'blocking'` and `'framing'`.
  - `infielders take grounders`: each of 1B, 2B, 3B, SS includes `'grounders'`, and 2B/SS also include
    `'doublePlay'`.
  - `outfielders shag flies`: LF, CF, RF include `'flyBalls'`.
  - `speed guys run bases`: a non-pitcher with `speed: true` includes `'baserunning'`; with `speed: false` it
    doesn't.
  - `position players hit in the cage`: `testStation` of any non-P is `'cage'`.
  - `pickDrill is deterministic`: the same `(p, seed)` gives the same drill, and the result is in `drillsFor(p)`.

  In `roster.test.ts`: both rosters load, ids are unique, numbers are 0–99, and the fictional roster shares no
  `name` with the real one.
- [ ] **Step 2: Run** `npm test -w shared`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** `types.ts`, `drills.ts` and `roster.ts`.
- [ ] **Step 4: Fill `roster.brewers2026.json`** with the current 2026 Milwaukee Brewers active roster. Look up a
  current source on the web, and put the source URL and date in a `"_source"` field. Mark `speed: true` for known
  base-stealers. **Fill `roster.fictional.json`** with the same positions and invented names.
- [ ] **Step 5: Run** `npm test -w shared` and `npm run typecheck -w shared`. Expected: PASS, no errors.

### Task 2: Server state reducer and persistence

**Files:**
- Create: `server/src/state.ts`, `server/src/persist.ts`, `server/test/state.test.ts`, `server/test/persist.test.ts`

**Interfaces:**
- Consumes: Task 1 types and `loadRoster`.
- Produces:
```ts
export const STALE_MS = 30 * 60 * 1000;
export function initialState(roster: RosterEntry[]): BallparkState;
export function applyHookEvent(s: BallparkState, ev: HookEvent, now: number): BallparkState; // pure
export function sweepStale(s: BallparkState, now: number): BallparkState;                     // pure
export function loadState(file: string, roster: RosterEntry[]): BallparkState;
export function saveState(file: string, s: BallparkState): void; // atomic: write tmp, rename
```

**Event mapping** (source is always `'watch'`):

| Event | Effect |
|---|---|
| `SessionStart` | Assign the first roster player with no assignment, in roster order: status `idle`, `cwd` from the event. If no player is free, push `session_id` onto `unassigned`. |
| `UserPromptSubmit` | `working`, `label` = prompt's first 80 chars. |
| `PreToolUse` | `working`, `lastActivity` = `tool_name`. |
| `Notification` | `waiting`, `lastActivity` = message. |
| `Stop` | `done`. |
| `SessionEnd` | Remove the assignment (player back to the dugout), or drop it from `unassigned`. |
| Unknown `session_id` on any non-`SessionStart` event | Treat it as `SessionStart` first. This covers sessions that were running before the app started. |
| Any event | Sets `updatedAt = now`. |

- [ ] **Step 1: Write the failing tests:**
  - `SessionStart assigns first free player`.
  - `prompt sets working and truncated label` (100-char prompt → `label.length === 80`).
  - `Notification sets waiting`; `Stop sets done`; `SessionEnd frees the player`.
  - `late-joined session is auto-assigned` (a `PreToolUse` with an unknown id).
  - `more sessions than players go to unassigned` (roster of 2, 3 SessionStarts → `unassigned.length === 1`, no
    throw).
  - `sweepStale frees players idle past 30 min` (`updatedAt = now - STALE_MS - 1` is removed;
    `now - STALE_MS + 1000` is kept).
  - `applyHookEvent does not mutate its input`.
  - persist: `round trip`, `missing file gives initialState`, and
    `corrupt file gives initialState and renames to state.json.bad`.
- [ ] **Step 2: Run** `npm test -w server`. Expected: FAIL.
- [ ] **Step 3: Implement** `state.ts` and `persist.ts`.
- [ ] **Step 4: Run** `npm test -w server`. Expected: PASS.

### Task 3: Server HTTP and WebSocket, plus the hook script

**Files:**
- Create: `server/src/index.ts`, `server/src/app.ts`, `hooks/ballpark-hook.mjs`, `server/test/app.test.ts`,
  `server/test/hook.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces:
  - `createServer(opts: { stateFile: string; roster: RosterEntry[]; port: number }): Promise<{ close(): Promise<void>; port: number }>`.
  - Routes: `POST /hook` (body is a `HookEvent`; answers 204), `GET /state` (`BallparkState` JSON), and WebSocket
    `/ws`, which sends `{type:'state', state}` on connect and after every change.
  - `sweepStale` runs every 60 s, and state is saved after every change (debounced 500 ms).
  - Roster comes from `BALLPARK_ROSTER` (default `brewers2026`).
  - `hooks/ballpark-hook.mjs` uses no dependencies. It reads all of stdin, POSTs it to
    `http://127.0.0.1:4410/hook` with a 500 ms abort, swallows every error, writes nothing and exits 0.

- [ ] **Step 1: Write the failing tests:**
  - `POST /hook then GET /state shows the player working` (port 0).
  - `ws client receives state after a hook`.
  - `bad JSON body gives 400 and server keeps running`.
  - Hook tests spawn `node hooks/ballpark-hook.mjs` with a JSON stdin:
    - `server down: exits 0, empty stdout, under 1500 ms wall time`,
    - `server up: event arrives` (point the hook at the test port with env `BALLPARK_URL`, default as above).
- [ ] **Step 2: Run** `npm test -w server`. Expected: FAIL.
- [ ] **Step 3: Implement** `app.ts` (`node:http` + `ws`), `index.ts` (reads env, starts on 4410) and the hook.
- [ ] **Step 4: Run** `npm test -w server`. Expected: PASS.

### Task 4: Hook installer

**Files:**
- Create: `server/src/installHook.ts`, `server/src/cli/hook.ts` (scripts `hook:install` / `hook:uninstall` in the
  root `package.json`), `server/test/installHook.test.ts`

**Interfaces:**
- Produces:
  - `HOOK_EVENTS = ['SessionStart','UserPromptSubmit','PreToolUse','Notification','Stop','SessionEnd']`.
  - `installHook(settingsFile: string, command: string): { changed: boolean; backup?: string }`.
  - `uninstallHook(settingsFile: string, command: string): { changed: boolean }`.
- Format: `settings.hooks[event]` is an array of `{ matcher?: string, hooks: [{ type: 'command', command }] }`. Add
  one entry per event with `matcher: '*'` only where the event uses matchers (`PreToolUse`), and identify the entry
  by its exact `command` string. The command is
  `node "<app folder>/hooks/ballpark-hook.mjs"`. Before any change, write a backup
  `settings.json.ballpark-bak-<timestamp>`. Keep all other keys and formatting (2-space JSON).
- The CLI targets `%USERPROFILE%\.claude\settings.json` and prints what changed.

- [ ] **Step 1: Write the failing tests** (on temp files):
  - `install adds all six events`.
  - `install keeps existing hooks` (a fixture with existing `PreToolUse`/`SessionStart` hooks from other tools: all
    survive byte-for-byte as objects).
  - `second install is a no-op` (`changed === false`, no second backup).
  - `uninstall removes only ours`.
  - `missing settings file is created`.
  - `invalid JSON settings: throws, file untouched`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Real install (needs your OK at execution time, because it changes your global settings).** Run
  `npm run hook:install`, start a terminal `claude` session, then `GET http://127.0.0.1:4410/state` shows it
  assigned. Close the session and the player is freed.

### Task 5: Client scene: ballpark and players

**Files:**
- Create: `client/package.json` (Vite, React 18, `@react-three/fiber`, `@react-three/drei`, `zustand`),
  `client/index.html`, `client/src/main.tsx`, `client/src/App.tsx`, `client/src/store.ts`,
  `client/src/scene/Ballpark.tsx`, `client/src/scene/Field.tsx`, `client/src/scene/Stadium.tsx`,
  `client/src/scene/PlayerFigure.tsx`, `client/src/scene/layout.ts`, `client/src/scene/drillMotion.ts`,
  `client/test/layout.test.ts`, `client/test/drillMotion.test.ts`

**Interfaces:**
- Consumes: Task 1 types, `pickDrill` and `testStation`; WebSocket from Task 3. Vite proxies `/ws` and `/state` to
  `4410`.
- Produces:
```ts
// store.ts — zustand
export const useBallpark: UseBoundStore<{ state: BallparkState | null; selected: string | null;
  select(id: string | null): void }>;
// layout.ts — field coordinates in metres, home plate at origin, +z toward centre field
export function anchorFor(drill: Drill | 'dugout' | 'cage' | 'bullpen', p: RosterEntry, slot: number): [number, number, number];
// drillMotion.ts — pure pose for animation
export interface Pose { root: [number, number, number]; yaw: number; armSwing: number; crouch: number; run: number }
export function drillPose(drill: Drill, t: number): Pose;
```

**Look (decided):**
- The stadium follows design section 3: retractable roof as fan-shaped segments over the stands, navy `#12284B` and
  gold `#FFC52F` palette, ball-in-glove styling on the scoreboard frame without any real logo, field grass, dirt
  infield, bases, mound, bullpen and cage areas, and a dugout on the first-base side.
- **Players are stylized figures built from primitives** (my call, chosen for detail from code without art assets):
  - navy jersey with a canvas-texture back showing the uniform number and surname,
  - gold trim and cap,
  - a glove or bat prop by drill.
- Camera: drei `OrbitControls` with damping and limits so the camera can't go under the field. Clicking a player
  calls `select(id)` and tweens the camera to him.
- Status and dugout:
  - **Status light:** a small glowing sphere above each player (idle grey, working green, waiting amber, testing
    blue, done gold, error red).
  - **Nameplate:** drei `Html`, shown only within 25 m of the camera (detail by distance).
  - **Dugout:** players with no assignment, plus those with status `waiting` or `done` (design section 6: waiting
    players return to the dugout).
  - **Placement:** `working` players are at `anchorFor(pickDrill(p, hash(sessionId)), p, slot)`; `testing` players
    are at the cage or bullpen.

- [ ] **Step 1: Write the failing tests:**
  - layout: `anchors are on the field` (every drill anchor for every roster player has |x| ≤ 100 and 0 ≤ z ≤ 125,
    except the dugout, cage and bullpen, which sit in their zones), and `slots do not overlap` (two slots for the
    same drill are ≥ 1.5 m apart).
  - motion: `drillPose is periodic` (`drillPose(d, t)` ≈ `drillPose(d, t + period)` for each drill) and
    `baserunning moves root` (root changes by > 5 m over a period).
- [ ] **Step 2: Run** `npm test -w client` (Vitest). Expected: FAIL. **Step 3: Implement.** **Step 4: Run.**
  Expected: PASS, and `npm run typecheck` is clean.
- [ ] **Step 5: Visual check.** Run `npm run dev` and `npm run demo` (Task 6), open `http://localhost:5173`, and
  take screenshots of the overview, a close-up with a nameplate, and the dugout. Review them; the look is
  a judgment call.

### Task 6: Side panel, scoreboard and demo mode

**Files:**
- Create: `client/src/ui/SidePanel.tsx`, `client/src/scene/Scoreboard.tsx`, `server/src/demo.ts` (root script
  `demo`), `server/test/demo.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 3 and 5.
- Produces:
  - `demoEvents(sessions: number, seed: number): Array<{ atMs: number; event: HookEvent }>`: a deterministic
    script of realistic hook events (start, prompts, tools, a notification, stop, end).
  - `npm run demo` posts the events to `/hook` on schedule. Its session ids start with `demo-` so they're easy to
    tell apart.

**UI:**
- **Side panel** for the selected player: name, number, position, source marker (watch/manager), status, label,
  last activity, `cwd`, time on the job.
- **Scoreboard** in the outfield (drei `Text` on a board mesh): one line per assignment
  (`#<number> <surname>  <label…>  <STATUS>`), plus counts of active, waiting, done and unassigned.

- [ ] **Step 1: Write the failing tests:** `demoEvents is deterministic for a seed`,
  `every demo session starts with SessionStart and ends with SessionEnd`, and
  `includes at least one Notification`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS, and
  `npm run typecheck` is clean.
- [ ] **Step 5: End-to-end check.** With `npm run dev` + `npm run demo`, watch players leave the dugout, drill,
  return amber when `waiting`, and go back at `SessionEnd`. Then run `BALLPARK_ROSTER=fictional` and confirm no real
  names show anywhere. Screenshot both.

---

## Design coverage (self-review)

| Design section | Where |
|---|---|
| §3 ballpark, camera, detail by distance, side panel, scoreboard, places | Tasks 5–6 (the trainer's room is reserved in the layout, used in Plan 2) |
| §4.1 watch mode | Tasks 2–4 |
| §4.2 manager mode, §6 plays, dugout talk, umpire, trainer's room, limits | Plan 2 |
| §5 roster, position-correct drills, test stations | Task 1 (rules), Task 5 (motion) |
| §8 Plan 3 (worktrees, branches, Work-a-ticket) | Plan 3, needs a generic redesign |
| §7 likeness swap | Tasks 1 and 6 |
| §9 stack | Global Constraints, Task 1 |
