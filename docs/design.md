# Brewers Ballpark — Design

Status: the look, watch mode and hand-started jobs below are built. The head agent that runs the team is specified in
[specs/01-manager](specs/01-manager/spec.md), and the project's rules are in [constitution.md](constitution.md). Where this
page says you are the manager, that now holds only for jobs you hand out yourself.

## 1. What this is and why

A local app that shows your Claude Code agents as Milwaukee Brewers players in a 3D ballpark. It also lets you hand
them work. Each player on the field is one agent session on your PC. While an agent works, its player runs a
baseball drill that fits his real position.

**Why:** running 6-8 Claude agents in parallel on tickets is common, and the same pain shows up over and over:
- you lose track of which task is uncommitted, untested or waiting on a check;
- agents die on network errors and need resuming;
- agents working at once need to be kept apart.

A ballpark view makes the state of every agent readable at a glance, and handing out work becomes fun.

**Inspirations (prior art):**
- Agents in the Office (github.com/gukosowa/agents-in-the-office): watches self-started sessions through Claude Code
  hooks and shows them as pixel NPCs.
- Agent HQ (game.swarms.world): assigns tasks to agents from inside the game, and managers delegate.
- AgentCraft (github.com/blendi-remade/agentcraft): a Node/TS "Foreman" runs the agents and talks to the game client
  over a local connection; detail scales with camera distance.
- getagentcraft.com: RTS hotkeys, approvals and notifications.

This app is an original baseball take, not a copy of any of them.

## 2. Goals, non-goals, anti-goals

**Goals**
1. Jobs handed out in the ballpark are done **as well as jobs you run yourself in a terminal**: same CLAUDE.md,
   memory, agents, skills, hooks and workflow. This is the top goal.
2. Every agent's state is readable at a glance (working, waiting on you, testing, done, error).
3. Both ways of running agents appear on the field (section 4).
4. A detailed 3D ballpark with a 2026 Brewers feel that you can orbit with the camera.

**Non-goals (v1)**
- Not a hosted or shared product. It runs on your PC only, with no accounts or cloud.
- No API-key billing. It runs on the existing Claude Code login.
- No pushing, merge requests or ticket-tracker writes from the app.

**Anti-goal (what makes it a failure even if it works):** agents in the ballpark that don't do the job you expect.
That includes scope creep, skipped or faked tests, silent deaths, and "done" claims while things are unverified. A
pretty field with untrustworthy work is a failure.

## 3. The ballpark (look and feel)

- **3D stadium** in the style of the Brewers' home park: retractable roof, navy and gold, ball-and-glove motif. Real
  team logos, photos and the park's real name stay out (see section 7 on likeness).
- **Camera:** orbit, zoom and pan with the mouse. Clicking a player flies the camera to him.
- **Detail by distance:** far away, each player has a status light (working / waiting on you / testing / done /
  error). Up close, a nameplate shows his name, number and current job.
- **Side panel** for the selected player: job, play and current step, live feed of what the agent is doing, result
  report, plus the **Talk** and **Pull the player** buttons (section 6).
- **Scoreboard** (outfield): a line per job showing its stage, plus active and finished counts.
- **Places on the field and what they mean:**

| Place | Meaning |
|---|---|
| Dugout | Available (idle), or waiting on you and talking with the manager |
| Field positions / drill areas | Working |
| Batting practice at home plate for hitters / Bullpen for pitchers | Tests running |
| Trainer's room (by the dugout) | Agent died or errored; can be resumed with one click |

## 4. Two ways onto the field

1. **Watch mode: sessions you start yourself.** You run Claude Code in a terminal as usual. A hook installed in your
   Claude Code settings reports session events to the app. A player comes out of the dugout and drills while the
   session works. When the session waits for approval or input, the player shows it (e.g. the umpire calls time over
   him). You keep driving that session from your terminal; the app only shows it. Subagents appear as extra
   players.
2. **Manager mode: jobs handed out in the ballpark.** You click a player in the dugout, pick a play (section 6),
   give the details, and the app runs the job.

On the field the two look the same. A small marker shows which kind each player is.

## 5. Players and drills

- **Roster:** the 2026 Milwaukee Brewers, as a data file (name, number, position, bats/throws, and a "speed guy"
  flag). You can edit it.
- Drills **must match the player's real role**:
  - **Pitchers** never take batting practice. Their drills are long toss, warm-up throwing with a partner,
    stretching and bands, fielding practice (comebackers, covering first), and shagging fly balls. Their **test
    step is a bullpen session.**
  - **Position players:** fielding drills for their position (infield grounders and double plays, outfield fly
    balls), baserunning for speed guys, and **on-field batting practice at home plate as their test step.**
  - **Catchers:** blocking and framing drills, and they may catch a pitcher's bullpen session (paired animation, nice
    to have).
- Players switch between drills of their role while a job runs, so the field looks alive.
- **The manager** stands in the dugout. Players with a question come back and talk with him (section 6).
- **The umpire** makes the call at the end of a job. When a player finishes, he goes to the umpire, and you review
  the result there. The call is **"safe"** (accept) or **"out"** (send back with feedback, and the player goes back
  to work). Players don't stop for the umpire mid-job (section 6, permissions).

## 6. How a job runs (manager mode)

### Plays

Jobs aren't free-form by default. Each job runs from a **play**, a scripted workflow:

| Play | Steps |
|---|---|
| **Research** | read-only investigation, then a report. No file changes. |
| **Review** | read-only review of a branch or the working tree, then a report. |
| **Free task** | anything you type; the player must submit a plan and get it approved before changing files |

Plays are data (not hard-coded one-offs), so more can be added later.

### Rules every job follows

- **Questions go to the dugout.** Any time a player needs info from you, he goes back to the dugout and talks with
  the manager until the question is answered, then returns to his drill.
- **The plan gets OK'd in the dugout** for plays that change files. You approve it or give feedback there, and then
  the player goes back out.
- **No "done" without an honest report.** The report states plainly what is still unverified.
- **Pull the player:** stops a job that's going off the rails. **Talk:** sends the player a message mid-job, like
  typing into a session.
- **Trainer's room:** if the agent process dies or errors (for example, network errors), the player goes to the
  trainer's room. **Resume** continues the same session.
- **Permissions:** players run with your normal Claude Code permission settings, plus a set of hard blocks that
  apply no matter the settings: no `git push`, no destructive git commands in your checkout, and the read-only and
  protected folders from your local config. If something your settings would normally prompt for still comes up in
  a headless session, it goes to the dugout as a question, not to the umpire.
- **Limit:** at most **6 players working at once** by default (adjustable). They share your subscription usage
  limits.

### Running the agent

- Each job runs as a **headless Claude Code session** (the `claude` CLI that is already installed), driven by the
  server, on **your existing Claude login**. No API key.
- A player's session gets your full setup, as a terminal session in the same folder would: CLAUDE.md, memory,
  agents, skills, hooks and MCP servers. This follows from goal 1.
- The live feed in the side panel comes from the session's streamed output.

## 7. Real players, names and likeness

Real 2026 Brewers names and numbers are fine because the app only runs on your PC. The app must not include
official team logos or photos of players. A single setting swaps the roster for **look-alike fictional players**
(navy/gold, uniform numbers, made-up names). That's needed if the app is ever shared or published.

## 8. The manager

Built: see [specs/01-manager](specs/01-manager/spec.md). The old "work a ticket" idea is dropped as a feature of its own; a
ticket is just one way to describe a goal. Worktrees and local commits per job are the next candidate spec.

## 9. How it's built

**Decided:**
- **Node + TypeScript** server; **React** front end; **React Three Fiber** (three.js) for the 3D ballpark.
- Runs entirely locally: the server is started with one command, and the ballpark opens in a browser at localhost.
  No desktop installer in v1.

**Design calls:**
- npm workspaces `shared` / `server` / `client` / `mcp`, `concurrently` for `npm run dev`, Vitest, Node >= 22.
- The server exposes a small **local tool server (MCP) to player sessions**, so a player can:
  - `ask_manager` (go to the dugout with a question),
  - `submit_plan` (dugout plan approval),
  - `report_step` (update the scoreboard).
- Watch-mode hooks send events to the server over a local HTTP endpoint. A setup screen installs the hook into
  Claude Code settings and merges it with existing hooks without clobbering them.
- Server state (players, jobs) is saved to disk, so a restart doesn't lose track of jobs in flight.
- Animation approach (rigged models vs. stylized procedural figures), asset sources (free/CC0 only, credited), and
  performance targets are left to the builder.

## 10. Suggested order of work

1. Ballpark scene + roster + drills, driven by fake events (so the look can be judged early).
2. Watch mode (hooks), so real sessions show up.
3. Manager mode with the Research, Review and Free-task plays.
4. The manager agent (specs/01-manager).
5. Trainer's room/resume, Talk, Pull, the likeness swap, and polish.
