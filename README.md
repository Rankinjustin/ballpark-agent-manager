# Brewers Ballpark

A 3D ballpark in your browser that shows what your Claude Code sessions are doing. Every Claude Code session on
your computer becomes a baseball player on the field, and every helper agent (subagent) it starts becomes another
player next to it. You can see at a glance who is working, who is running tests, who is waiting for you, and who is
done. You can also hand a player a job yourself. If you prefer football, one click turns the park into Lambeau Field: see
[Football instead of baseball](#football-instead-of-baseball).

![The ballpark with demo sessions on the field](docs/ballpark.png)

It runs only on your own computer. Nothing is sent anywhere except to a small server on `127.0.0.1`.

> **Before you install:** setup adds a hook to your **user-level** Claude Code settings, so *every* Claude Code
> session on this computer reports to the ballpark (only to `127.0.0.1`, and only while the server runs; if it
> isn't running the hook does nothing). A backup of your settings is made first, and `npm run hook:uninstall`
> removes only the Ballpark entries. See [The hook](#the-hook).

It works with any project, in any folder or language, on Windows, macOS and Linux. It does not care what you are
building: the app only listens to what Claude Code reports about itself.

## What you need

- **Node.js 22.13 or newer** (`node --version`).
- **Claude Code** installed and logged in (`claude --version` works in a terminal). Manager mode uses your normal
  Claude Code login; no API key.
- A browser with WebGL (any current Chrome, Edge, Firefox or Safari).

## Quick start

```
git clone https://github.com/Rankinjustin/sports-agent-manager.git
cd sports-agent-manager
npm run setup      # installs packages, builds the helper tools, installs the Claude Code hook
npm start          # builds the page and starts the server
```

Then open **http://127.0.0.1:4410/** (type it into the address bar or use a bookmark: the page only gets its access
token on a direct page load, not when opened from a link on another site) and start (or keep using) Claude Code in
any terminal, in any project. A player walks onto the field for each session.

`npm run setup` asks nothing and changes one file outside this folder: your user-level Claude Code settings
(`~/.claude/settings.json`, or `%USERPROFILE%\.claude\settings.json` on Windows). It makes a backup first (see
[The hook](#the-hook)). Sessions that were already running pick the hook up by themselves in recent versions of Claude Code (seen with
2.1.358); restart one that doesn't show up.

**A shortcut (Windows).** After `npm start` has worked once, open PowerShell in this folder and paste this. It puts a **Brewers Ballpark**
shortcut on your desktop:

```powershell
$s = (New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop') + '\Brewers Ballpark.lnk')
$s.TargetPath = $env:ComSpec
$s.Arguments = '/c npm run open || pause'
$s.WorkingDirectory = "$PWD"
$s.IconLocation = "$PWD\server\ballpark.ico"
$s.Save()
```

It opens the page. If the ballpark isn't running, it starts it first, in a window that stays open: closing that window stops the
ballpark. The shortcut doesn't build the page, so after an update stop the ballpark and run `npm start` once. If you move this folder,
make the shortcut again. On macOS and Linux, use `npm start` and a bookmark.

To try it without Claude Code, run `npm run demo` while the server is running: it plays fake sessions.

## How the app knows what your agents are doing

Claude Code can run a small program at fixed moments ("hook events"): when a session starts, when you send a
prompt, before and after each tool call, when it needs your attention, when a helper agent starts or stops, and
when it finishes. The setup step registers one tiny script for those events, and a second one that lets you answer a
terminal session from the ballpark. That is the only connection between Claude Code and the ballpark.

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
3. **The server turns events into players.** A new session gets a free player from the roster (with all 25
   regulars taken, the rest of the 40-man roster comes in, then made-up players, up to 100 in all); a prompt or tool
   call makes him *working*; a test command (npm test, pytest, go test, ...) makes him *testing*; a notification
   ("Claude needs your permission") makes him *waiting*; the end of a turn makes him *done*; a closed session frees
   the player. A helper agent becomes its own player, linked to its parent. The server also writes a one-line
   "goal" for each player, such as *"Fixing priceLabel.ts for WEB-42"*, from the latest real prompt, the files the
   tools touched, and the ticket key in the prompt or git branch.
4. **The page gets the new state over a WebSocket** and moves the players: fielding drills while working, batting
   practice (pitchers: the bullpen) while testing, and in line in front of the manager when he needs you or has a result.
   Each player in line has a card on the left, where you answer him. Hover or click a player to read his goal and latest
   activity.
5. **Sessions in a terminal can be answered.** When a turn ends, `ballpark-wait.mjs` waits in the background with Claude's
   reply, and a message from the ballpark wakes the session. Beside a permission prompt it waits for Allow or Deny, while the
   terminal's own prompt keeps working. It leaves at once when the app isn't running, and anywhere that isn't a terminal
   (VS Code panel, headless runs).

The full table of events and what each one changes is in [docs/how-it-works.md](docs/how-it-works.md).

### What is read, and what is kept

- **Read:** event names, session ids, the working folder and its git branch, tool names, short summaries of tool
  inputs (a file name, the first words of a command or search), the first words of your prompts, and Claude Code's
  notification text. The hook script drops file contents, tool output and everything else the server doesn't use
  (and cuts long text to 500 characters) before it sends the event.
- **Read in terminal sessions only:** your prompts and Claude's final replies in full, and everything a permission prompt asks
  for (the whole command, or the content of a file to write), so that you can see what you allow.
- **Redacted:** common secret formats (tokens, passwords, API keys, `Authorization`/`Bearer` headers, URLs with a
  password, well-known provider key shapes) are masked before anything is stored or shown. This is pattern matching,
  so an unusual secret can slip through.
- **Kept:** the field state is saved to `data/state.json` in this folder, so the field survives a restart. Sessions
  silent for 30 minutes leave the field. What you and Claude said in terminal sessions and jobs, and the names of the files edited, are in
  `data/conversations/` and are deleted after 30 days. The content of a permission prompt is not saved once it is answered.
- **Nothing leaves your machine**, unless you link a project to its GitHub repo. Then the app reads that repo's issues and, if you allow it
  for that project, pushes its own branch and opens a pull request. The server only listens on `127.0.0.1`, refuses requests from other web sites,
  and needs a fresh random token (made on every start) for the live state and for anything that changes something.

## Handing a player a job

Click the manager (or **New job**), pick a play (Research, Review or Free task), type the job, choose a project or a
folder, and press Start. The server then:

1. starts `claude -p` (headless Claude Code) in that folder with your normal settings, its output streamed back as
   JSON lines, plus a small rules file for the play and a few hard blocks (no `git push`, `commit`, `reset`,
   `restore`, `clean`, `stash`, `checkout`, `switch`, and no changing git's remotes or settings; no reading the app's own token or other jobs' files; no editing this app's
   folder; no shell commands that name the app's address or data folder);
2. gives the job the **ballpark tools** (an MCP server in `mcp/`): `ask_manager` for questions, `submit_plan` to
   get a plan approved, `report_step` for progress, and `permission` for any action Claude Code would normally ask
   you about. Except for progress, each of these sends the player to the manager and waits for your answer on his card;
3. gives each job its **own secret**, which only opens that job's own ballpark routes. A job can never answer its own
   permission prompt or steer another job;
4. when the job finishes, the player goes to the manager and his card shows the result: **Reply** sends him back to work,
   **Dismiss** sends him to the dugout.

A Free task shows you its plan before it changes files, unless you turn off **Show me the plan first**.

At most 6 jobs work at once (change it with `maxJobs`). Jobs use your Claude Code subscription like any other
session. Details: [docs/how-it-works.md](docs/how-it-works.md#manager-mode-one-job).

> **Jobs are not sandboxed.** A job runs as you, with your files, network and tools. The blocks above are Claude Code
> permission rules plus a best-effort shell-command guard: defence in depth, not a security boundary, and a
> determined command can get around them. Don't run manager-mode jobs on untrusted repos (or with untrusted task
> text) in the default `auto` permission mode. A GitHub issue is task text too: read it before you label it. Any program running as you can also read `data/token` and drive the
> app, just as it could read your other files.

## Projects, checks and copies

Add a project under **All work** or in the job form: a name, a folder and, if you like, a **check command** (such as `npm test`).
The check runs by itself each time a Free task finishes, and its result is on the card. **All work** lists players and earlier work
by project.

Two Free tasks can't share a folder. If a project allows it, a job can work **in its own copy**: a git worktree on its own branch,
in `ballpark-copies` in your home folder (`BALLPARK_COPIES` picks another place).

- A copy starts from the last commit. Uncommitted and git-ignored files (`.env`, `node_modules`) aren't in it; the project's
  **setup command** (such as `npm install`) runs in every new copy and can bring them.
- **Save to branch** commits everything in the copy to its local branch, with your git hooks. It pushes nothing; merging is up
  to you.
- **Dismiss** keeps the copy. To remove it, open the dismissed job under **All work** and choose **Remove his copy**. It asks first
  when there is work you haven't saved. The branch stays, unless the branch you have checked out already contains all of it.
- While a job works in a copy, its edit tools can't change the real folder, and your read-only and protected folders are protected
  in the copy too. Like the other blocks this is not a sandbox: a shell command can still reach the real folder.

Claude Code uses the allow rules in a project's own `.claude/settings.json` only after you have opened that folder in a terminal once and
trusted it. Until then players may ask you more often.

The check and setup commands run as you. The check runs code a player has just changed.

## Working on GitHub issues

Link a project to its GitHub repo, and an issue that gets the label `ballpark` becomes a Free task by itself: a player reads it and comes
to the manager with a plan. After you approve it he works in his own copy, and if you allow it for the project, the app opens a pull
request once he says the issue is solved and the project's check passes. You merge it on GitHub; the app never does.

1. Under **All work**, open the project with **Change**. Allow jobs to work in their own copy, and give it a check command.
2. Tick **Work on its GitHub issues**. The repo is filled in from the folder's git remote.
3. Make a key on GitHub: Settings → Developer settings → Personal access tokens → Fine-grained tokens. Choose **Only select repositories**,
   and under Repository permissions **Issues: Read-only**, **Contents: Read-only** and **Pull requests: Read and write**. Let it expire. Paste it on the page and
   save it. One key serves all projects.
4. Make a label called `ballpark` in the repo and put it on an issue.

Pushing uses the git login that already works on your computer, not the key.

- The app looks once a minute. Two issues are worked on at the same time, oldest first, and each one is picked up only once.
  **Start again** under **All work** gives it another try. **Pause** stops new ones.
- These jobs get only the app's own tools, not your connectors (mail, chat, GitHub) or other MCP servers.
- The app pushes only to the address the project had when you saved it. If you change the git remote, save the project again.
- A copy starts from the newest state on GitHub, on the branch `ballpark/issue-<number>`. Your folder and branches stay as they are.
- **Reply** on the result card sends him back to work; the next commit goes to the same pull request. If something refuses the commit, the
  push or the pull request, the card says why and has **Try again**.
- Every issue starts from the state on GitHub at that moment. Pull requests that change the same lines conflict with each other, and
  after merging one you solve that for the next on GitHub, as with any branch.
- **Work without showing me the plan** counts only for issues you labelled yourself, with the account of the key, that nobody changed since.
- Until the plan is approved, his edit tools and the usual file-changing commands are refused.

> **Issues are written by other people.** A player gets the issue and the comments of the repo's owner, members and collaborators, marked as
> text from GitHub. That is not a sandbox (see above): read an issue before you label it, and link only repos where you trust everyone
> who can label. Everything in the copy that git doesn't ignore goes into the pull request; known forms of secrets and paths of your
> computer are taken out of its text, not out of the files.

## Moving a session between a terminal and the ballpark

- **Terminal to ballpark:** close the session in its terminal, then pick it under **All work → Continue earlier work**. A player
  goes on with everything the session knows.
- **Ballpark to terminal:** open the player and choose **Continue in a terminal instead**. The page shows the two lines to run. The
  ballpark's blocks (commit, push and so on) don't apply there.

A session runs in one place at a time: the ballpark asks Claude Code which sessions are open and refuses one that still is.

## Your own settings: `ballpark.local.json`

Optional. Copy `ballpark.local.example.json` to `ballpark.local.json` (it is git-ignored, so it stays on your
machine) and keep only the keys you need:

| Key | What it does | Default |
|---|---|---|
| `defaultCwd` | Folder the job form starts with | your home folder |
| `readOnlyDirs` | Folders where jobs may look but not change anything. A job started inside one gets edit blocks there, a best-effort guard that blocks file-changing shell commands, and asks you (on his card) before anything Claude Code would normally prompt for | none |
| `protectedDirs` | Folders no job may edit | none |
| `extraDeny` | Extra Claude Code permission rules every job is denied, e.g. `"Bash(*deploy.sh*)"` | none |
| `roster` | The team, and with it the sport. Baseball: `"brewers2026"` (real 2026 Brewers names) or `"fictional"`. Football: `"packers2026"` (real 2026 Packers names) or `"fictional-football"`. Counts until you [switch on the page](#football-instead-of-baseball) | `brewers2026` |
| `port` | Server port (the hook script and the dev page read it too) | `4410` |
| `maxJobs` | Most players working at once on jobs from the app | `6` |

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
the server after editing. Projects are not in this file; add them on the page. Environment variables `BALLPARK_PORT`, `BALLPARK_ROSTER` and `BALLPARK_MAX_JOBS` override
the file.

## Football instead of baseball

Click **🏈 Football** beside **New job**. The page becomes Lambeau Field, and everything works the same with other words. **⚾ Baseball** goes
back.

| | Baseball | Football |
|---|---|---|
| Working | fielding drills | drills of his position: throws, routes, the sled, the dummy, kicks |
| Testing | batting practice, or the bullpen | field goals, throws into the net, catches in the end zone |
| Needs you, or has a result | in line at the manager | in line at the head coach |
| Free, or done | the dugout | the bench |
| Broke down | the trainer's room | the blue medical tent |

Open sessions, jobs and cards stay when you switch, and running jobs keep running; each gets a player of the other team. The app remembers the choice for the next start, and it counts more than `roster` in `ballpark.local.json`.
`BALLPARK_ROSTER` wins over both.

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
- It adds two scripts: one that reports events, and one that waits for your answer to a terminal session.
- The hook commands contain this folder's full path. **Run `npm run hook:install` again after you move or rename this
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
  hook installed (`npm run hook:install` prints "Already installed")? If a session started before the
  install doesn't show up, restart it. If you changed `port`, restart your Claude Code sessions too.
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
- **"Port 4410 is in use" on start.** The ballpark is probably already running (open its page; **All work → Stop the ballpark** stops it). To run a second
  one, set `port` in `ballpark.local.json` or `BALLPARK_PORT`.

## Credits

Rosters: MLB's Milwaukee Brewers 40-man roster, fetched 2026-12-29, and the Green Bay Packers from
[nflverse-data](https://github.com/nflverse/nflverse-data) (CC BY 4.0), fetched 2026-12-30, cut down to names, numbers and position groups
(see `_source` in the files in `shared/data/`). The players' faces are made up: they show nobody. Use `"fictional"` or
`"fictional-football"` for made-up names.

This is an unofficial, non-commercial fan project, not affiliated with or endorsed by Major League Baseball, the Milwaukee Brewers, the
National Football League or the Green Bay Packers. The football look shows the Packers' name and logo, which are their trademarks and
not covered by this repo's license. The baseball look uses no team logos.

The grass, clay, brick, concrete and sky are public-domain (CC0) photos from [ambientCG](https://ambientcg.com) and
[Poly Haven](https://polyhaven.com). The players' bodies, skin and clothes are made from the public-domain (CC0) files of
[MakeHuman](https://static.makehumancommunity.org) by the scripts in `client/tools/player/`. Every file and its source is listed in
`client/public/look/SOURCES.txt`. They are part of this repo; the page fetches nothing from the internet.

## Status and what's next

Everything described above is built. GitHub runs all tests on Windows, macOS and Linux for every change, but the app hasn't been used for
real on macOS and Linux yet. Next is support for coding agents other than Claude Code; see [docs/NEXT.md](docs/NEXT.md) for the plan and the
known gaps.

## License

[MIT](LICENSE).
