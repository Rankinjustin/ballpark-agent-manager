# Brewers Ballpark

A 3D ballpark in your browser that shows what your Claude Code sessions are doing. Every Claude Code session on
your computer becomes a baseball player on the field, and every helper agent (subagent) it starts becomes another
player next to it. You can see at a glance who is working, who is running tests, who is waiting for you, and who is
done. You can also give the **manager**, a head agent, a goal: it splits up the work, hands it to players, checks their
results and reports back. Or hand a player a single job yourself.

![The ballpark with demo sessions on the field](docs/ballpark.png)

It runs only on your own computer. Nothing is sent anywhere except to a small server on `127.0.0.1`.

> **Before you install:** setup adds a hook to your **user-level** Claude Code settings, so *every* Claude Code
> session on this computer reports to the ballpark (only to `127.0.0.1`, and only while the server runs; if it
> isn't running the hook does nothing). A backup of your settings is made first, and `npm run hook:uninstall`
> removes only the Ballpark entries. See [The hook](#the-hook).

It works with any project, in any folder or language, on Windows, macOS and Linux. It does not care what you are
building: the app only listens to what Claude Code reports about itself.

## What you need

- **Node.js 22 or newer** (`node --version`).
- **Claude Code** installed and logged in (`claude --version` works in a terminal). Manager mode uses your normal
  Claude Code login; no API key.
- A browser with WebGL (any current Chrome, Edge, Firefox or Safari).

## Quick start

```
git clone https://github.com/Rankinjustin/ballpark-agent-manager.git
cd ballpark-agent-manager
npm run setup      # installs packages, builds the helper tools, installs the Claude Code hook
npm start          # builds the page and starts the server
```

Then open **http://127.0.0.1:4410/** (type it into the address bar or use a bookmark: the page only gets its access
token on a direct page load, not when opened from a link on another site) and start (or keep using) Claude Code in
any terminal, in any project. A player walks onto the field for each session.

`npm run setup` asks nothing and changes one file outside this folder: your user-level Claude Code settings
(`~/.claude/settings.json`, or `%USERPROFILE%\.claude\settings.json` on Windows). It makes a backup first (see
[The hook](#the-hook)). Sessions that were already running before the install only show up after you restart them.

To try it without Claude Code, run `npm run demo` while the server is running: it plays fake sessions.

## How the app knows what your agents are doing

Claude Code can run a small program at fixed moments ("hook events"): when a session starts, when you send a
prompt, before and after each tool call, when it needs your attention, when a helper agent starts or stops, and
when it finishes. The setup step registers one tiny script for those events. That is the only connection between
Claude Code and the ballpark.

```
 Your terminal(s)                         This app (all on 127.0.0.1)                      Your browser
 ----------------                         ---------------------------                      ------------

 Claude Code session ----.
 (any folder, any repo)   |  hook event   +------------------+  POST /hook  +------------------------+
 Claude Code session -----+-------------> | ballpark-hook.mjs| -----------> |  server (port 4410)    |
 helper agents (subagents)|  (JSON on     | (runs ~once per  |  (in the     |  reducer: events ->    |
                          |   stdin)      |  event, < 0.5 s) |  background) |  players, statuses,    |
                          '               +------------------+              |  goal sentences,       |
                                                                            |  helper players        |
                                                                            +-----------+------------+
                                                                                        |  WebSocket /ws
                                                                                        v  (full state on
                                                                             +---------------------+ every change)
                                                                             | 3D ballpark page    |
                                                                             | (React Three Fiber) |
                                                                             +---------------------+
```

Step by step:

1. **Claude Code fires a hook event** and hands the hook script a small JSON message: which session it is, the
   event name, the folder it runs in, and for tool events the tool name and its input (for example the file being
   read or the command being run).
2. **The hook script posts that JSON to `http://127.0.0.1:4410/hook`** and exits. It never prints anything, always
   exits successfully, and gives up after half a second, so the app being closed or slow can never slow down or
   break a Claude Code session. The hook is registered as `async`, so Claude Code does not even wait for it.
3. **The server turns events into players.** A new session gets a free player from the roster; a prompt or tool
   call makes him *working*; a test command (npm test, pytest, go test, ...) makes him *testing*; a notification
   ("Claude needs your permission") makes him *waiting*; the end of a turn makes him *done*; a closed session frees
   the player. A helper agent becomes its own player, linked to its parent. The server also writes a one-line
   "goal" for each player, such as *"Fixing priceLabel.ts for WEB-42"*, from the latest real prompt, the files the
   tools touched, and the ticket key in the prompt or git branch.
4. **The page gets the new state over a WebSocket** and moves the players: fielding drills while working, batting
   practice (pitchers: the bullpen) while testing, and back to the dugout when waiting for you or done. Hover or
   click a player to read his goal and latest activity.

The full table of events and what each one changes is in [docs/how-it-works.md](docs/how-it-works.md).

### What is read, and what is kept

- **Read:** event names, session ids, the working folder and its git branch, tool names, short summaries of tool
  inputs (a file name, the first words of a command or search), the first words of your prompts, and Claude Code's
  notification text. The hook script drops file contents, tool output and everything else the server doesn't use
  (and cuts long text to 500 characters) before it sends the event, so file contents and Claude's replies never
  reach the server in watch mode.
- **Redacted:** common secret formats (tokens, passwords, API keys, `Authorization`/`Bearer` headers, URLs with a
  password, well-known provider key shapes) are masked before anything is stored or shown. This is pattern matching,
  so an unusual secret can slip through.
- **Kept:** the field state is saved to `data/state.json` in this folder, so the field survives a restart. Sessions
  silent for 30 minutes leave the field.
- **Nothing leaves your machine.** The server only listens on `127.0.0.1`, refuses requests from other web sites,
  and needs a fresh random token (made on every start) for the live state and for anything that changes something.

## The manager: give a goal, get a team

Open the page and type a goal in the **Manager** panel (or click the manager by the dugout). The manager is a head
agent, a Claude Code session of its own, that runs the players for you:

1. It looks at the projects and shows you a **lineup**: the jobs, their folders, what waits for what, and one check
   command per job (usually the project's tests). Nothing starts until you approve it.
2. It hands the jobs to players, who practice on the field while they work. It answers their questions and decides on
   their plans.
3. When a player finishes, it reads the changes and has the server run the approved check. A failed check goes back to
   the player. The server refuses to accept a job whose check hasn't passed.
4. It reports back, saying what was checked and what wasn't. You **accept** it or **send it back**.

You still decide every permission prompt, and anything the manager can't. You can chat with it at any time, and **Stop
everyone** stops the manager and all its players; you can resume them later. If the manager breaks down, the players'
questions come to you until you resume it.

The manager only has tools to read files and run its team. One goal runs at a time. It uses Sonnet unless you set
`managerModel`. Every agent uses your Claude subscription, so a goal with several players uses several times as much.

> **A check runs project code on your computer,** including code a player just wrote, exactly as you approved the
> command. See the sandbox warning below.

## Handing a player a job yourself

Click a player in the dugout, pick a play (Research, Review or Free task), type the job and a working folder, and
press Start. The server then:

1. starts `claude -p` (headless Claude Code) in that folder with your normal settings, its output streamed back as
   JSON lines, plus a small rules file for the play and a few hard blocks (no `git push`, `commit`, `reset`,
   `stash`, `checkout`, `switch`; no reading the app's own token or other jobs' files; no editing this app's
   folder; no shell commands that name the app's address or data folder);
2. gives the job the **ballpark tools** (an MCP server in `mcp/`): `ask_manager` for questions, `submit_plan` to
   get a plan approved, `report_step` for progress, and `permission` for any action Claude Code would normally ask
   you about. Each of these walks the player back to the dugout and waits for your answer there (in a goal, the
   manager answers questions and plans, and you decide permissions);
3. gives each job its **own secret**, which only opens that job's own ballpark routes. A job can never answer its own
   permission prompt or steer another job;
4. when the job finishes, the player walks to the umpire: you call him *safe* (done) or *out* (with feedback, and he
   goes back to work).

At most 6 jobs work at once (change it with `maxJobs`). Jobs use your Claude Code subscription like any other
session. Details: [docs/how-it-works.md](docs/how-it-works.md#manager-mode).

> **Jobs are not sandboxed.** A job runs as you, with your files, network and tools. The blocks above are Claude Code
> permission rules plus a best-effort shell-command guard: defence in depth, not a security boundary, and a
> determined command can get around them. Don't run manager-mode jobs on untrusted repos (or with untrusted task
> text) in the default `auto` permission mode. Any program running as you can also read `data/token` and drive the
> app, just as it could read your other files.

## Your own settings: `ballpark.local.json`

Optional. Copy `ballpark.local.example.json` to `ballpark.local.json` (it is git-ignored, so it stays on your
machine) and keep only the keys you need:

| Key | What it does | Default |
|---|---|---|
| `defaultCwd` | Folder the job form starts with | your home folder |
| `readOnlyDirs` | Folders where jobs may look but not change anything. A job started inside one gets edit blocks there, a best-effort guard that blocks file-changing shell commands, and asks you (in the dugout) before anything Claude Code would normally prompt for | none |
| `protectedDirs` | Folders no job may edit | none |
| `extraDeny` | Extra Claude Code permission rules every job is denied, e.g. `"Bash(*deploy.sh*)"` | none |
| `roster` | `"brewers2026"` (real 2026 Brewers names) or `"fictional"` | `brewers2026` |
| `port` | Server port (the hook script and the dev page read it too) | `4410` |
| `maxJobs` | Most players working at once on jobs from the app (the manager doesn't count) | `6` |
| `managerModel` | Model of the manager agent, e.g. `"opus"` | `sonnet` |

Example: a large monorepo whose vendor folder jobs may read but never change:

```json
{
  "readOnlyDirs": ["C:\\Projects\\monorepo\\vendor"],
  "protectedDirs": ["C:\\Projects\\monorepo\\infra"],
  "extraDeny": ["Bash(*deploy.sh*)"],
  "defaultCwd": "C:\\Projects\\monorepo"
}
```

In JSON, Windows paths need double backslashes. On macOS/Linux write `/home/you/monorepo/vendor`. A typo in a key or
a broken file stops the server with a message naming the file, so a protection is never dropped silently. Restart
the server after editing. Environment variables `BALLPARK_PORT`, `BALLPARK_ROSTER` and `BALLPARK_MAX_JOBS` override
the file.

## The hook

```
npm run hook:install     # add the Ballpark hook to your user-level Claude Code settings
npm run hook:uninstall   # remove it again (only the Ballpark entries)
```

- It goes into your **user-level** settings, so every Claude Code session on this computer reports to the ballpark,
  whatever folder or project it runs in. (If you set `CLAUDE_CONFIG_DIR`, that folder's `settings.json` is used.)
  Use `--settings <file>` to install into a different settings file instead.
- Before each change it writes a backup next to the file: `settings.json.ballpark-bak-<time>`.
- Installing twice changes nothing; your other hooks and settings are left as they are.
- The hook command contains this folder's full path. **Run `npm run hook:install` again after you move or rename this
  folder, or after updating the app** (new versions may listen to more events, e.g. for helper agents).

## Commands

| Command | What it does |
|---|---|
| `npm run setup` | First-time setup: install packages, build the MCP tools, install the hook |
| `npm start` | Build the page and serve everything on http://127.0.0.1:4410/ |
| `npm run dev` | Development: server with auto-reload on 4410 plus the Vite dev page on http://localhost:5173 |
| `npm run demo` | Fake sessions for a look around (`BALLPARK_DEMO_LOOP=1` loops forever) |
| `npm test` / `npm run typecheck` | Tests and type checks for all packages |
| `npm run hook:install` / `hook:uninstall` | Add or remove the Claude Code hook |

In the ballpark: drag to orbit, right-drag to pan, scroll to zoom, click a player to see what he is doing, Esc to
deselect.

## Troubleshooting

- **No players appear.** Is the server running (the `npm start` window says "Brewers Ballpark server on ...")? Is the
  hook installed (`npm run hook:install` prints "Already installed")? Sessions started before the install must be
  restarted. If you changed `port`, restart your Claude Code sessions too.
- **Helper agents don't get their own players, or a new event seems ignored.** Run `npm run hook:install` again; an
  older install may not listen to the newer events.
- **Players stopped updating after moving the folder.** The hook still points at the old path: run
  `npm run hook:install` again.
- **"No built client" when starting.** Run `npm start` (it builds the page) rather than `npm run serve -w server`.
- **A job fails right away.** Check that `claude` runs in a terminal and is logged in. Set `BALLPARK_CLAUDE` to the
  full path of the `claude` program if it is not on your `PATH`. On Windows the app finds `claude.exe` or the npm
  `claude.cmd` on your `PATH` itself (an npm install runs as `node <its cli.js>`); if it reports it can't, set
  `BALLPARK_CLAUDE` to the full path of `claude.exe`, or to `node "<npm folder>\node_modules\@anthropic-ai\claude-code\cli.js"`.
- **The field stops updating, or buttons fail with "unauthorized", after a server restart.** Reload the page: its
  token changes on every start. If it still doesn't connect, type the address into the address bar instead of
  following a link (a page opened from another site gets no token).
- **"Port 4410 is in use" on start.** The ballpark is probably already running (open its page). To run a second
  one, set `port` in `ballpark.local.json` or `BALLPARK_PORT`.

## Credits

Roster source: MLB.com Milwaukee Brewers active roster, fetched 2026-11-02 (see `_source` in
`shared/data/roster.brewers2026.json`). The app uses no team logos or photos. Use `"roster": "fictional"` for made-up
names. This is an unofficial fan project, not affiliated with or endorsed by Major League Baseball or the Milwaukee
Brewers.

## Status and what's next

Watch mode and the Research, Review and Free-task plays are done. The Work-a-ticket play is not built yet; see
[docs/NEXT.md](docs/NEXT.md) for the plan and the known gaps.

## License

[MIT](LICENSE).
