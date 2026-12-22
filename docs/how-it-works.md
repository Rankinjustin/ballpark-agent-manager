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

## The manager and its team

A goal lives in the field state (`goal` in `data/state.json`): its text, the lineup, the chat, the report and its phase
(`active`, `review`, `accepted`, `broken`, `stopped`). `server/src/team/team.ts` owns it.

- **The manager agent** is a job of the same job runner as the players, with a different role: its own instructions, its
  own MCP server (`mcp/src/manager.ts`), only the built-in tools Read, Grep and Glob, no MCP servers of yours, and no
  permission prompts (anything not allowed is refused). It has no player on the field and doesn't count toward
  `maxJobs`, so it can always be woken.
- **Messages wake it.** Its session stays open. When a player asks, finishes or breaks, a check ends, or the owner
  writes, the server sends it a message. A player's words are quoted line by line, so they can't pass for the owner's.
  Messages wait in the goal's queue while the manager is down.
- **The server decides, not the prompt.** Every tool call is a POST to `/api/mcp/<manager id>/team/<tool>` with the
  manager's own secret. It is refused when: the job isn't in an approved lineup; the item is a permission; the job
  belongs to someone else; the job's check hasn't passed (Safe); the job was sent back three times; or the lineup has
  more than 12 jobs. The owner approves a numbered version, so a lineup that changed meanwhile isn't approved unseen.
- **One editing job per folder.** A job holds its folder, and everything above and below it, until it is safe or pulled.
  This also applies to jobs you start by hand. Research and review jobs may share a folder: they get no edit tools, and
  the shell guard blocks the usual file-changing commands (best effort). An assigned job that is blocked starts by itself when it can.
- **Checks** run the approved command through the shell in the job's folder, only while its player is finished, for at
  most 10 minutes. A program that a check leaves running in the background is killed on macOS and Linux, but not on
  Windows. They get none of the app's secrets. If the player goes back to work, the result is dropped.
- **Stop everyone** kills the manager, its players and its checks. Players that were working go to the trainer's room;
  finished ones keep their result. After a server restart the goal shows as broken down until you resume it.

## Manager mode: one job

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
  `switch`, `commit`; reading or editing the app's `data/token` and `data/jobs/**`; editing anything in the app's
  own folder (server, hooks, MCP script); Bash/PowerShell commands that name the server (`127.0.0.1:<port>`,
  `localhost:<port>`) or the data folder; plus your `protectedDirs` and `extraDeny`. Because prefix rules miss forms
  like `git -C . push` or `git -c k=v commit`, every job also runs `hooks/readonly-guard.mjs --git-only` as a
  PreToolUse hook for those git verbs. A job started inside one of your `readOnlyDirs` instead gets the full guard
  (file writes, deletes, downloads, archive extraction, package installs and builds, git writes), edit denies there
  and permission mode `default`, so anything unusual becomes a permission question in the dugout. The guard matches
  command text: it is best effort, not a sandbox.
- **Permissions.** Other jobs run in permission mode `auto` (override with `BALLPARK_PERMISSION_MODE`). Anything
  Claude Code would ask you about goes through the `permission` tool to the dugout, and you allow or deny it.
- **Pull** stops a job (kills its process tree). **Resume** restarts a stopped job from its saved session id.
- **Limits.** At most `maxJobs` (default 6) jobs mid-turn at once. If the server stops, its jobs are stopped too;
  on the next start they show in the trainer's room and can be resumed. A leftover process is only killed when its
  start time and command line prove it is that job's (process ids get reused).
- **Processes.** Jobs start without a shell. On Windows the `claude` command is looked up on `PATH` (never in the
  job's folder); an npm `claude.cmd` shim runs as `node <its cli.js>`, since Node can't start a `.cmd` without a shell.
  The server stops its jobs on Ctrl+C, `SIGTERM`, and when its terminal closes (`SIGHUP`).
  Windows: `taskkill /T /F` and a PowerShell lookup for the orphan check. macOS/Linux: each job runs in
  its own process group, killed with `kill(-pid)`; the orphan check uses `ps -o lstart=,command=`.

## Security model

- **Localhost only.** The server binds `127.0.0.1`. Requests whose `Host` or `Origin` is not the app's own
  (`127.0.0.1:<port>`, `localhost:<port>`, and in `npm run dev` only the Vite dev page on 5173) get 403, which blocks
  other web sites and DNS-rebinding tricks. The hook sends no `Origin` and needs no token: it can only report events.
- **Per-start token.** Each server start writes a new random 32-byte token to `data/token`, once it has the port (a
  second start on a busy port leaves the running server's token alone). Every `/api/*` route except the MCP routes,
  and `GET /state`, need it in `X-Ballpark-Token`; the `/ws` feed takes it as `?token=` (browsers can't set
  WebSocket headers). With `npm start` the server injects it into `index.html` only for a real browser page load
  (`Sec-Fetch-Mode: navigate`, `Sec-Fetch-Dest: document`, `Sec-Fetch-Site` none or same-origin), so `curl` or a
  script fetching `/` gets the page without it. That stops casual and automated grabs, not a determined local
  process, which can send those headers or read `data/token`. In `npm run dev` the Vite plugin injects it into every
  page request. No CORS headers are sent, so other sites can't read the page.
- **Per-job secrets.** A job never sees the global token. It gets its own random secret that opens only
  `/api/mcp/<its id>/*`, so it can't answer its own permission prompts, start jobs or touch other jobs. Jobs are
  denied reading `data/token` and `data/jobs/**`, editing the app folder, and shell commands that name the server
  or the data folder.
- **Jobs are not sandboxed.** A job runs as you, with your files, network and tools. Every rule above is Claude Code
  permission rules plus a pattern-matching hook: defence in depth, not a boundary. A command can reach the token or
  the server indirectly (an environment variable, a relative path, a script it writes elsewhere). Don't run
  manager-mode jobs on untrusted repos or untrusted task text in `auto` mode. Any local program running as you can
  read `data/token` and drive the app.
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
| File contents, tool output, Claude's replies (watch mode) | **no**: the hook drops them before sending | no | no |
| Manager jobs: task, stream output, questions and answers | yes | task and job state in `data/`, last feed lines | job panel |

The hook sends only the event fields the server uses and these tool-input fields: file/notebook path, path,
pattern, query, URL, command, description, subagent type, skill and the background flag; every string is cut to 500
characters. Everything that is stored or shown passes through `redact()` first, which masks common secret formats:
`Authorization` and `Bearer` headers, `--token=`/`--password`/`--api-key`-style flags, `name_token=...`/`secret=...`
and `api_key: ...`/`password: ...` pairs, `x-api-key` headers, passwords in URLs, and well-known key shapes
(`sk-...`, `sk_live_...`, `ghp_`/`gho_`/`github_pat_...`, `glpat-...`, `npm_...`, `AIza...`, `xoxb-`/`xoxp-...`,
`AKIA...`, JWTs). It is pattern matching: an unusual secret can slip through.

**Nothing leaves the machine.** The server makes no outgoing connections; the only other programs it runs are `git`
(branch names), `claude` (your manager jobs, which talk to Anthropic exactly like any Claude Code session you start
yourself) and the process lookups above. Delete `data/` to forget everything; `npm run hook:uninstall` removes the
hook.
