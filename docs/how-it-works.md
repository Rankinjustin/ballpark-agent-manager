# How Brewers Ballpark works

The README gives the short version. This page has the details: every hook event and what it changes, how manager
mode runs a job, the security model, and exactly what data is read and stored.

## The pieces

| Piece | Where | Job |
|---|---|---|
| Hook script | `hooks/ballpark-hook.mjs` | Run by Claude Code for each hook event; forwards the event JSON to the server |
| Waiting hook | `hooks/ballpark-wait.mjs` | In terminal sessions: waits for the owner's message or permission answer |
| Terminal sessions | `server/src/terminals.ts` | Their replies, messages, permission prompts and conversation files |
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

### Answering a terminal session

A second hook, `ballpark-wait.mjs`, runs on `Stop` (registered with `asyncRewake`, so in the background) and on `PermissionRequest`
(beside the terminal's own prompt). It works only in a terminal session (`CLAUDE_CODE_ENTRYPOINT` is `cli`) that isn't a job, and only
with the secret in `data/hook-secret`. It keeps one request to `/hook/wait` open; the server ends that request with an answer, or
without one to let the hook go. If the app isn't there the hook exits at once. If the app restarts, the hook connects again.

- **After a turn** it brings Claude's reply. The card appears after 30 seconds, unless the owner types in the terminal first, or a
  helper still works in the background (Claude then goes on by itself).
  With a shell command or anything else still running in the background, the card says **Still running** and what: he stays at work on
  the field and doesn't count as waiting on you. When it ends, Claude goes on by itself, and that turn's reply gets the usual card.
  Stopping it in the terminal gives no event, so once a minute the server asks `claude agents --json`, which calls the session idle then.
- **A message** ends the hook with exit code 2 and the text on stderr, which wakes the session. It counts as delivered when its id comes
  back in the session's next prompt, or when the turn it started has ended. If the owner typed at the same moment, it goes again after
  that turn. Claude Code takes 8 of these in a row; then the owner has to type in the terminal once.
- **A permission prompt,** a plan or a question can be answered on either side. An approved plan puts the session back in the
  permission mode it had before planning. A no in the terminal ends the hook. After a yes, the card goes when the tool is
  done; for slow ones the server asks `claude agents --json` now and then whether the session still waits. It can't do that for a
  helper's request, because Claude Code then calls the session busy.
- The hook ends with its terminal: it checks every 2 seconds whether Claude Code is still there.

### Events and what they change

A "player" is one assignment: a roster player seated for a session (or for one helper agent inside a session).
When all regulars are taken (25, or 21 with made-up baseball names), call-ups come in: the rest of the real roster first, then
made-up players, one for every jersey number that is still free. So up to 100 agents have a player. A call-up is in the park only while he has a session. Beyond 100 the scoreboard counts them as unassigned.

| Hook event | Effect on the field |
|---|---|
| `SessionStart` | A free roster player (picked at random) is seated for the session, status **idle**, with its folder (`cwd`) |
| `UserPromptSubmit` | Status **working**; the label is the prompt's first 80 characters (redacted). A meaningful prompt (12+ characters, not just "yes"/"ok"/"continue") becomes the session's purpose for its goal sentence |
| `PreToolUse` | Status **working**; "doing now" = a short description of the tool call (e.g. `Editing state.ts`, `Running: npm run build`). A shell command that runs tests (npm/pnpm/yarn test, vitest, jest, pytest, go test, cargo test, dotnet test, mvn/gradle test, playwright, rspec, phpunit, Python `*test*.py` scripts) sets **testing**. An `Agent`/`Task` call queues its description for the helper it will start |
| `PostToolUse`, `PostToolUseFailure` | Status back to **working** (a test run in the background stays **testing** until it ends or the next edit) |
| `Notification` | Status **waiting** (Claude Code needs you, e.g. a permission prompt); "doing now" = the notification text (redacted) |
| `Stop` | Status **done**: the turn is over. With a command still running in the background: **working**, or **testing** when it runs tests |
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

A player with a card stands in line in front of the manager instead, or in the trainer's room when his job broke down. The cards
on the left and the line are drawn from the same list (`shared/src/cards.ts`), in the same order: requests first, then results,
oldest first. A session that can't be answered from the page (VS Code panel, desktop app) has no card and waits in the dugout.

The page draws only when something moves: about 30 pictures a second while a player is working or walking, more while you move the
view, and practically none when everyone stands still (`client/src/scene/keepDrawing.ts`). Anything new that moves by itself must call
`keepDrawing()` from its `useFrame`. Shadows of buildings are drawn once, at the start (`SkyLight.tsx`), so something that moves can't cast
one; figures have a soft spot under their feet instead.

Every figure is a set of joints (`Rig.tsx`) that the drills turn, with one smooth body over them (`playerBody.ts`). There are three
bodies and five skin tones, picked by the player's id. The body comes from `client/public/look/player.bin`, which the scripts in
`client/tools/player/` make. A drill that moves a joint or a ball needs no change to it. A bat is aimed at `HIT` in `drillMotion.ts`, so a
batting drill whose ball is somewhere else needs its own entry there.

**Baseball or football.** The button on the page posts to `/api/sport`: the server changes the roster, gives every session a player of it
(`reseat` in `state.ts`), keeps the choice in `data/roster`, and sends the new state. A page that shows the other sport loads again. Jobs
aren't touched.

Every roster file says its sport. The server writes it into the page, and `client/src/scene/sport.ts` picks
`baseball.ts` or `football/football.ts`: the words, camera, places, drills, ball and clothes. The rest of the page asks `SPORT` and knows no
sport by name. The words that the server also needs are in `shared/src/roster.ts` (`WORDS`). In the code the places keep their baseball
names: `dugout` is also the bench, `trainer` the medical tent. A football drill is one entry in `football/drills.ts` (movement, ball, gear)
and one in `football/layout.ts` (where). `footballDrills.test.ts` checks that ball, hands and foot meet.

### Moving a session

`data/conversations/<session id>.jsonl` belongs to the Claude session, not to the terminal or the job, and Claude Code keeps the id
when a session is resumed. So a session that moves keeps one conversation.

- `POST /api/jobs` with a `sessionId` starts a Free task that resumes that session, in the folder the terminal was started in. If a job
  already has that session, that job goes on instead.
- Before any job is started again, the server runs `claude agents --json`. If the session is in that list, or there is no list, it
  refuses.
- A terminal window that is just closed sends nothing. The waiting hook's connection drops, and the same list then shows that the
  session is gone.

## One editing job per folder

A Free task job holds its folder, and everything above and below it, until it is dismissed. Research and review jobs may
share a folder: they get no edit tools, and the shell guard blocks the usual file-changing commands (best effort).

A job in its own copy holds only the copy, so it never blocks another one.

### Projects and copies

Projects are in `state.json` (`POST /api/projects`, `POST /api/projects/<id>/remove`). A job or session belongs to the project it was
started for, else to the closest project around its folder. When a Free task finishes, the project's check runs in the project's folder,
or in the copy (10 minutes at most), and its result goes on the card; a reply, Dismiss or closing the app stops it.

A job with a copy goes out first; then the server runs `git worktree add` from the last commit, runs the setup command, and starts
Claude Code. The copy is of the whole repository, also when the project is a folder inside it. If making the copy or the setup fails or
is cut off, **Resume** does it again. In the job's settings the real repository can't be edited, and every `readOnlyDirs` and
`protectedDirs` entry in or around the repository also holds at the same place in the copy.

`POST /api/jobs/<id>/copy/save` commits to the copy's branch and is refused while the player works.
`POST /api/jobs/<id>/copy/remove` needs a dismissed job; with unsaved work it only answers how many files that is, until the page
sends `force`. Jobs that still have a copy never drop off the list of earlier work.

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
 card       <--WS------ dugout item (question/plan/permission)                              (job secret)
 Answer     --POST .../dugout/<item>/answer (token)-->                                      long-poll /wait
                         answer ---------------------------------------------------------> tool result
                                                             ... works ... final result
 card       <--WS------ phase "finished"
 Reply      --POST /api/jobs/<id>/reply (token)-->           sent as a new turn
 Dismiss    --POST /api/jobs/<id>/dismiss (token)-->         process ends, the session is kept
```

- **Plays.** Research (read-only), Review (read-only code review of a branch or the working tree), Free task (must `submit_plan` before changing files, unless the job was started without "Show me the plan first").
  The play rules go in `play.md`, appended to Claude Code's system prompt.
- **Hard blocks** (every job, in its `settings.json` `permissions.deny`): `git push`, `stash`, `reset`, `checkout`,
  `switch`, `commit`, `restore`, `clean`; reading or editing the app's `data/token` and `data/jobs/**`; editing anything in the app's
  own folder (server, hooks, MCP script); Bash/PowerShell commands that name the server (`127.0.0.1:<port>`,
  `localhost:<port>`) or the data folder; plus your `protectedDirs` and `extraDeny`. Because prefix rules miss forms
  like `git -C "my folder" push` or `/usr/bin/git -c k=v commit`, every job also runs `hooks/readonly-guard.mjs --git-only` as a
  PreToolUse hook. It reads the words of a command as a shell does and blocks those git verbs, and changes to remotes, git's settings and
  aliases. A job started inside one of your `readOnlyDirs` instead gets the full guard
  (file writes, deletes, downloads, archive extraction, package installs and builds, git writes), edit denies there
  and permission mode `default`, so anything unusual becomes a permission card. The guard matches
  command text: it is best effort, not a sandbox.
- **Permissions.** Other jobs run in permission mode `auto` (override with `BALLPARK_PERMISSION_MODE`). Anything
  Claude Code would ask you about goes through the `permission` tool to a card, and you allow or deny it. What looks like a secret is masked on
  the card, but never a piece that the shell would run (`--token=$(...)`): that is shown.
- **Stop the player** ends a job in the middle of its work (kills its process tree). **Resume** restarts a job that broke down
  from its saved session id.
- **Limits.** At most `maxJobs` (default 6) jobs mid-turn at once. If the server stops, its jobs are stopped too;
  on the next start they show in the trainer's room and can be resumed. A leftover process is only killed when its
  start time and command line prove it is that job's (process ids get reused).
- **Processes.** Jobs start without a shell. On Windows the `claude` command is looked up on `PATH` (never in the
  job's folder); an npm `claude.cmd` shim runs as `node <its cli.js>`, since Node can't start a `.cmd` without a shell.
  The server stops its jobs on Ctrl+C, `SIGTERM`, and when its terminal closes (`SIGHUP`).
  Windows: `taskkill /T /F` and a PowerShell lookup for the orphan check. macOS/Linux: each job runs in
  its own process group, killed with `kill(-pid)`; the orphan check uses `ps -o lstart=,command=`.

## Starting and stopping

`npm start` builds the page and runs the server in its terminal. `npm run open` skips the build and opens the page in the browser; if the
port is taken it only opens the page. The app never starts by itself and always has a window. `POST /api/quit` stops it the way Ctrl+C does.

## Security model

- **Localhost only.** The server binds `127.0.0.1`. Requests whose `Host` or `Origin` is not the app's own
  (`127.0.0.1:<port>`, `localhost:<port>`, and in `npm run dev` only the Vite dev page on 5173) get 403, which blocks
  other web sites and DNS-rebinding tricks. The hook sends no `Origin` and needs no token: it can only report events.
- **Hook secret.** `data/hook-secret` stays the same across restarts. Only a hook that sends it can wait for messages or permission
  answers, or add to a conversation. Answers themselves come only from the page, with its token.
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
  denied reading anything in the data folder, editing the app folder, and shell commands that name the server
  or the data folder.
- **Jobs are not sandboxed.** A job runs as you, with your files, network and tools. Every rule above is Claude Code
  permission rules plus a pattern-matching hook: defence in depth, not a boundary. A command can reach the token or
  the server indirectly (an environment variable, a relative path, a script it writes elsewhere). Don't run
  manager-mode jobs on untrusted repos or untrusted task text in `auto` mode. Any local program running as you can
  read `data/token` and drive the app.
- **Static files** (`npm start`) come only from `client/dist`: undecodable paths, `..`, backslashes, NUL and dot-files
  are refused, and nothing under `data/` is ever served.
- **The hooks are harmless when the app is off:** they print nothing and exit 0 within half a second.

## Privacy: what is read, redacted and stored

| Data | Read | Stored (`data/state.json`) | Shown on the page |
|---|---|---|---|
| Session id, event names, timestamps | yes | yes | no (ids only internally) |
| Working folder (`cwd`) and its git branch | yes | folder yes, branch only inside the goal | in the player panel |
| Tool names and a short summary of tool inputs (file name, first words of a command, search pattern, host of a URL) | yes | the latest summary per player | "doing now" |
| Prompts | the text, to pick a purpose | first 80 characters as the label; a purpose (up to 300 characters) kept server-side only | label and goal sentence |
| Notification text | yes | first 80 characters | "doing now" |
| File contents, tool output (watch mode) | **no**: the hook drops them before sending | no | no |
| Terminal sessions and jobs: what was said, and the names of files edited | in full | in `data/conversations/`, 30 days; the start of the last reply in the state | card and player page |
| Terminal sessions: what a permission prompt asks for, including file contents | yes | only while the prompt is open | card |
| Manager jobs: task, stream output, questions and answers | yes | task and job state in `data/`, last feed lines | job panel |

The hook sends only the event fields the server uses and these tool-input fields: file/notebook path, path,
pattern, query, URL, command, description, subagent type, skill and the background flag, and the descriptions of what still runs when a turn ends; every string is cut to 500
characters, except the prompt in a terminal session. Everything that is stored or shown passes through `redact()` first, which masks common secret formats:
`Authorization` and `Bearer` headers, `--token=`/`--password`/`--api-key`-style flags, `name_token=...`/`secret=...`
and `api_key: ...`/`password: ...` pairs, `x-api-key` headers, passwords in URLs, and well-known key shapes
(`sk-...`, `sk_live_...`, `ghp_`/`gho_`/`github_pat_...`, `glpat-...`, `npm_...`, `AIza...`, `xoxb-`/`xoxp-...`,
`AKIA...`, JWTs). It is pattern matching: an unusual secret can slip through.

**Nothing leaves the machine unless you link a project to its GitHub repo.** Then the server asks `api.github.com` for that repo's issues with your
key (`data/github-key`), and pushes a job's branch and opens a pull request if you allow that. It compares the address the remote pushes to with a
fingerprint from when you saved the project, since a job could change the remote. A job for an issue starts with `--strict-mcp-config`, so it has only
the app's own tools. The server makes no other outgoing connections; the only other programs it runs are `git`, your check and setup
commands, `claude` (your manager jobs, which talk to Anthropic exactly like any Claude Code session you start
yourself, and `claude agents --json`, which lists the open sessions) and the process lookups above. Delete `data/` to forget everything; `npm run hook:uninstall` removes the
hook.
