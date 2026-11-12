# How Brewers Ballpark works

The README gives the short version. This page has the details: every hook event and what it changes, how manager
mode runs a job, the security model, and exactly what data is read and stored.

## The pieces

| Piece | Where | Job |
|---|---|---|
| Hook script | `hooks/ballpark-hook.mjs` | Run by Claude Code for each hook event; forwards the event JSON to the server |
| Hook installer | `server/src/installHook.ts`, `server/src/cli/hook.ts` | Adds/removes the hook in the user-level Claude Code `settings.json` |
| Server | `server/src/app.ts`, `index.ts` | HTTP + WebSocket on `127.0.0.1`; owns the field state |
| Reducer | `server/src/state.ts`, `shared/src/activity.ts`, `shared/src/goal.ts` | Pure functions: event + old state -> new state |
| Job manager | `server/src/jobs/*` | Starts and watches headless `claude -p` jobs (manager mode) |
| Ballpark MCP server | `mcp/` | The tools a job uses to talk to the dugout |
| Page | `client/` | React Three Fiber scene; draws whatever state the server sends |
| Local config | `ballpark.local.json` (git-ignored) | Optional machine rules; see the README |

## Watch mode: from hook event to player

Claude Code runs the hook command for each registered event and writes one JSON object to its stdin. The hook script
reads it, adds nothing (except a `ballpark_job` tag for jobs the app started), and POSTs it to
`http://127.0.0.1:<port>/hook`. The port is `BALLPARK_URL` if set (manager jobs get it), else `port` from
`ballpark.local.json`, else 4410. The script has a hard 500 ms deadline, prints nothing and always exits 0. The
installer registers it with `"async": true` and a 5 s timeout, so Claude Code never waits for it.

The server checks the body (valid JSON, a `hook_event_name` and a `session_id`, at most 1 MB), runs the reducer,
answers 204, saves the state (debounced) and sends the new state to every open page over `/ws`.

### Events and what they change

A "player" is one assignment: a roster player seated for a session (or for one helper agent inside a session).

| Hook event | Effect on the field |
|---|---|
| `SessionStart` | A free roster player (picked at random) is seated for the session, status **idle**, with its folder (`cwd`) |
| `UserPromptSubmit` | Status **working**; the label is the prompt's first 80 characters (redacted). A meaningful prompt (12+ characters, not just "yes"/"ok"/"continue") becomes the session's purpose for its goal sentence |
| `PreToolUse` | Status **working**; "doing now" = a short description of the tool call (e.g. `Editing state.ts`, `Running: npm run build`). A shell command that runs tests (npm/pnpm/yarn test, vitest, jest, pytest, go test, cargo test, dotnet test, mvn/gradle test, playwright, rspec, phpunit, Python `*test*.py` scripts) sets **testing**. An `Agent`/`Task` call queues its description for the helper it will start |
| `PostToolUse`, `PostToolUseFailure` | Status back to **working** (a test run in the background stays **testing** until the next stop or edit) |
| `Notification` | Status **waiting** (Claude Code needs you, e.g. a permission prompt); "doing now" = the notification text (redacted) |
| `Stop` | Status **done**: the turn is over |
| `SubagentStart` | A helper agent starts: a new player is seated, linked to its parent session, status **working**. Its purpose is the description its parent gave the `Agent` call |
| `SubagentStop` | The helper leaves the field. Late events for it (async hooks can arrive out of order) are ignored for a while |
| `SessionEnd` | The session's player and all its helpers leave the field |
| (no events for 30 minutes) | The player leaves the field |

Tool events from inside a helper agent carry an `agent_id`; they update the helper's player, not the parent's.

### Goal sentences

Each player also gets a one-line **goal** (90 characters at most), for example *"Researching checkoutRoute.ts for
ABC-123"* or *"Fixing priceLabel.ts for WEB-42"*. It is built from:

- **phase**, from the last few tool calls: reading/searching -> Researching, editing -> Fixing (or Building),
  tests -> Testing, review prompts or reviewer agents -> Reviewing, `Agent` calls -> Coordinating helpers, plan
  prompts -> Planning;
- **subject**: the file (or folder) the recent tools touched most, else a few words of the purpose;
- **ticket**: the first key like `ABC-123` in the purpose, else in the git branch of the session's folder. The
  branch is read with `git -C <cwd> rev-parse --abbrev-ref HEAD` (1 s timeout, cached for 60 s, never blocking
  `/hook`).

The page shows the goal, or the latest activity when there is no goal yet.

### Where players go

The page maps status to a spot: **working** players run fielding drills, **testing** players take batting practice
(pitchers throw in the bullpen), and **idle**, **waiting**, **done** and **error** players sit in the dugout.

## Manager mode

```
 You (page)              Server                              claude -p job                 Ballpark MCP (mcp/)
 ----------              ------                              -------------                 -------------------
 Start job  --POST /api/jobs (token)-->
                         write data/jobs/<id>/:
                          mcp.json, settings.json,
                          play.md, job.json (secret)
                         spawn claude -p ------------------> runs in your folder,
                           --input/output-format stream-json  your normal settings + the job's
                           --settings, --mcp-config,          settings.json (deny rules)
                           --append-system-prompt-file        starts the MCP server ------> BALLPARK_JOB,
                           --permission-prompt-tool                                         BALLPARK_JOB_SECRET
 feed / step <--WS------ stream-json lines -> feed <-------- output
                                                             calls ask_manager / ---------> POST /api/mcp/<id>/ask
 dugout item <--WS------ dugout item (question/plan/permission)                              (job secret)
 Answer     --POST .../dugout/<item>/answer (token)-->                                      long-poll /wait
                         answer ---------------------------------------------------------> tool result
                                                             ... works ... final result
 umpire     <--WS------ phase "umpire"
 Safe / Out --POST /api/jobs/<id>/safe|out (token)-->        Out: feedback sent as a new turn
```

- **Plays.** Research (read-only), Review (read-only code review of a branch or the working tree), Free task (must `submit_plan` before changing files).
  The play rules go in `play.md`, appended to Claude Code's system prompt.
- **Hard blocks** (every job, in its `settings.json` `permissions.deny`): `git push`, `stash`, `reset`, `checkout`,
  `switch`, `commit`; reading or editing the app's `data/token` and `data/jobs/**`; plus your `protectedDirs` and
  `extraDeny`. A job started inside one of your `readOnlyDirs` also gets edit denies there, a shell-command guard
  (`hooks/readonly-guard.mjs`) and permission mode `default`, so anything unusual becomes a permission question in
  the dugout.
- **Permissions.** Other jobs run in permission mode `auto` (override with `BALLPARK_PERMISSION_MODE`). Anything
  Claude Code would ask you about goes through the `permission` tool to the dugout, and you allow or deny it.
- **Pull** stops a job (kills its process tree). **Resume** restarts a stopped job from its saved session id.
- **Limits.** At most `maxJobs` (default 6) jobs mid-turn at once. If the server stops, its jobs are stopped too;
  on the next start they show in the trainer's room and can be resumed. A leftover process is only killed when its
  start time and command line prove it is that job's (process ids get reused).
- **Processes.** Windows: `taskkill /T /F` and a PowerShell lookup for the orphan check. macOS/Linux: each job runs in
  its own process group, killed with `kill(-pid)`; the orphan check uses `ps -o lstart=,command=`.

## Security model

- **Localhost only.** The server binds `127.0.0.1`. Requests whose `Host` or `Origin` is not the app's own
  (`127.0.0.1:<port>`, `localhost:<port>`, or the Vite dev page on 5173) get 403, which blocks other web sites and
  DNS-rebinding tricks. The hook sends no `Origin` and needs no token: it can only report events.
- **Per-start token.** Each server start writes a new random 32-byte token to `data/token`. Every `/api/*` route
  except the MCP routes needs it in `X-Ballpark-Token`. The page gets it injected into `index.html` by the server
  (`npm start`) or by the Vite plugin (`npm run dev`). No CORS headers are sent, so other sites can't read the page.
- **Per-job secrets.** A job never sees the global token. It gets its own random secret that opens only
  `/api/mcp/<its id>/*`, so it can't answer its own permission prompts, start jobs or touch other jobs. Jobs are
  denied reading `data/token` and `data/jobs/**`.
- **Static files** (`npm start`) come only from `client/dist`: undecodable paths, `..`, backslashes, NUL and dot-files
  are refused, and nothing under `data/` is ever served.
- **The hook is harmless when the app is off:** it times out in under half a second, prints nothing and exits 0.

## Privacy: what is read, redacted and stored

| Data | Read | Stored (`data/state.json`) | Shown on the page |
|---|---|---|---|
| Session id, event names, timestamps | yes | yes | no (ids only internally) |
| Working folder (`cwd`) and its git branch | yes | folder yes, branch only inside the goal | in the player panel |
| Tool names and a short summary of tool inputs (file name, first words of a command, search pattern, host of a URL) | yes | the latest summary per player | "doing now" |
| Prompts | the text, to pick a purpose | first 80 characters as the label; a purpose (up to 300 characters) kept server-side only | label and goal sentence |
| Notification text | yes | first 80 characters | "doing now" |
| File contents, Claude's replies (watch mode) | **no** | no | no |
| Manager jobs: task, stream output, questions and answers | yes | task and job state in `data/`, last feed lines | job panel |

Everything that is stored or shown passes through `redact()` first: `Authorization` headers, `--token=`/`--password`/
`--api-key`-style flags, `name_token=...`/`secret=...` pairs, passwords in URLs, and well-known key formats
(`sk-...`, `ghp_...`, `xoxb-...`, `AKIA...`, JWTs) are replaced by a mask.

**Nothing leaves the machine.** The server makes no outgoing connections; the only other programs it runs are `git`
(branch names), `claude` (your manager jobs, which talk to Anthropic exactly like any Claude Code session you start
yourself) and the process lookups above. Delete `data/` to forget everything; `npm run hook:uninstall` removes the
hook.
