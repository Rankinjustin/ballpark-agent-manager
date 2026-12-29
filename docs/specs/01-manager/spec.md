# Spec 01: The manager

Status: Replaced by [spec 02](../02-report-to-the-manager/spec.md) (2026-12-29). Kept as a record.

## In plain words

The owner tells the manager what they want. The manager is a head agent: it splits the goal into jobs, shows the
owner the lineup, assigns the jobs to players, answers their questions, checks their work, and reports back. The
players practice on the field while they work.

This spec covers how the manager works and the least UI needed to use it. The full screens (lineup card, owner's desk,
player page) are the next spec. Worktrees and local commits come after that.

## Who decides what

| Decision | Who |
|---|---|
| The goal, and any change to it | Owner |
| The lineup, before any job starts | Owner approves; manager proposes |
| Jobs added after approval | Owner approves the addition |
| A player's plan | Manager |
| A player's question | Manager; it asks the owner when it doesn't know or it's the owner's call |
| Permission prompts | Owner only |
| Accepting or sending back a player's job | Manager |
| Accepting the finished goal | Owner |
| Pull, Talk, stop everyone | Owner at any time; the manager may pull its own players |

## Scenarios

1. **A goal gets done.** The owner gives a goal covering two folders. The manager proposes two jobs. The owner
   approves. Two players go out and work at the same time. The manager checks each result, and reports to the owner,
   who accepts it.
2. **The owner changes the lineup.** The owner replies with a change instead of approving. The manager proposes a new
   lineup. Nothing starts in between.
3. **A player asks something the manager knows.** The manager answers; the owner isn't interrupted.
4. **A player asks something only the owner can decide.** The manager passes it up. The other player keeps working.
   The owner answers, and the manager relays it.
5. **The work isn't good enough.** The manager calls the player out with feedback, and the player goes back to work.
6. **The owner chats.** While players work, the owner asks how it's going and gets an answer right away.
7. **A player breaks.** The manager is told, and resumes the player or reports the problem.
8. **The manager breaks.** Players finish their current turn. Their open questions go to the owner. The owner can
   resume the manager, which picks up the same goal.
9. **The server restarts.** The goal, lineup and jobs are still there, shown as stopped, and can be resumed.
10. **Stop everyone.** One button stops the manager and all its players.

## How it works

- The manager is a headless Claude Code session that stays open for the life of a goal. It ends its turn when nothing
  can move. The server wakes it with a message when a player asks, finishes or breaks, or when the owner writes.
- It has read, search and manager tools only. It has no edit, shell or subagent tools, so all work goes to players.
- **Manager tools:** propose a lineup, assign a job, answer a player, talk to a player, call safe, call out, pull,
  resume, run a job's check, ask the owner, report the goal. All of them return at once; decisions and check results
  arrive later as messages, so the manager is always free to answer the owner.
- **Changing the lineup:** a new proposal replaces the jobs that haven't started; an empty one drops them. If the lineup
  changes while the owner is reading it, the owner has to look again before Approve works.
- **Order:** a job in the lineup can name jobs it waits for. It can start only when those are safe. Jobs beyond the cap
  on working players wait their turn.
- **Checks:** each job in the lineup can name one check command, such as the project's tests. The owner approves it as
  part of the lineup. The server runs exactly that command in the job's folder and gives the manager the real output.

## What the owner sees

- **The field stays the main view.** Working players practice their position's drills. Players running tests take
  batting practice or throw in the bullpen. Waiting or finished players are in the dugout, and broken ones in the
  trainer's room.
- **The manager stands in the dugout.** It is not a roster player and doesn't take a player's spot, even though its
  session fires the same hook as any other.
- **One simple panel beside the field:** a box to give the goal and chat, the lineup with Approve or a reply,
  questions and permissions passed up, Accept or Send back for the finished goal, and Stop everyone.

## Limits the server enforces

- The manager can act only on jobs under its own goal, and can't start a job that isn't in an approved lineup.
- It can answer questions and plans, never permission prompts.
- It has its own secret for its own routes. It never gets the app's main token or another job's secret.
- It can't loosen permissions. Players keep today's hard blocks, including no push and no commit.
- A job that edits is refused while another editing job is active in the same folder, or in one above or below it. A
  job is active until it is called safe or pulled, because "out" can send a finished player back to work.
- A research or review job gets no edit tools, and its shell commands go through the read-only guard (best effort), so
  it can share a folder with an editing job.
- A job can't start before the jobs it waits for are safe.
- Safe ends the player's process at once, so nothing edits a folder after it is released. Safe work can't be pulled.
- The manager can't read the app's token or job files, the same as players today.
- The manager does not count toward the cap on working players (default 6). Otherwise six players waiting on it would
  block it from waking.
- Per goal: at most 12 jobs, and at most 3 "out" calls per job. Past that, it must go to the owner.

## What changes in the existing app

- "The manager" now means the head agent, and "the owner" means the person. The player tools and play text say
  otherwise today.
- Players' questions and plans go to the manager when the job belongs to a goal. Jobs the owner starts by hand still
  go to the owner.
- A finished turn means "waiting for the umpire" for a player. For the manager it only means "listening", so the
  manager needs its own states.
- The ballpark's own player tools are allowed up front (see the findings below).
- A message to a finished player puts it back to working, and Safe is refused while a player is mid-turn.
- A player leaves batting practice or the bullpen when its test run ends.
- Once this spec is approved, `docs/design.md`, `docs/NEXT.md` and `docs/how-it-works.md` are updated to match. They
  still describe the ticket plan and call the owner "the manager".

## Acceptance checks

Checked with the real `claude` unless marked (test).

- [x] A1. A two-folder goal runs from request to accepted report, with both players working at the same time.
- [x] A2. No job starts before the lineup is approved, even if the manager tries. (test)
- [x] A3. The manager answers a question it knows without interrupting the owner.
- [x] A4. The manager passes an owner's decision up, and the other player keeps working meanwhile.
- [x] A5. A result with a failing check is sent back, not accepted.
- [x] A6. The owner gets a chat reply within 10 seconds while the manager waits on players or on a running check.
- [x] A7. The manager is refused when it answers a permission prompt or touches another goal's job. (test)
- [x] A8. With six players waiting on it, the manager still wakes and answers. (test)
- [x] A9. A second editing job in the same or a nested folder is refused. (test)
- [x] A10. After the manager is killed, open questions reach the owner, and resuming continues the same goal.
- [x] A11. After a server restart, the goal, lineup and jobs are intact and can be resumed.
- [x] A12. Stop everyone leaves no agent processes running.
- [x] A13. The final report separates what the manager checked from what players only reported.
- [x] A14. A job that waits for another can't start until that one is safe. (test)
- [ ] A15. On the field, working players practice, testing players bat or throw in the bullpen and stop when the tests
      end, waiting players are in the dugout, and the manager is visible there without taking a player's spot.
- [x] A16. The existing Research, Review and Free task jobs still work without a manager. (test)

## Not in this spec

Full screens, a backlog across goals, worktrees and commits, managing sessions started in a terminal, other coding
agents, cloud sessions.

## Trial findings (2026-12-22)

A throwaway script ran the existing job controls, then a bare-bones manager with two players, against the real
`claude` (version 2.1.356, Windows, Sonnet). A script stood in for the owner. No app code was changed.

**Job controls**

- **Allow, Deny, Out, Safe, Resume:** all work. Resume kept the same session and remembered an earlier answer.
- **Talk:** a message sent mid-turn was seen in the same turn, after the running command finished. The player changed
  course. In another run the message landed just as the turn ended: the player did a second turn, but the app still
  showed it as finished.
- **Pull:** no processes left within a second in four runs. An earlier run counted one of three processes still alive
  after three seconds; it didn't happen again and wasn't explained.

**Bare-bones manager**

- It proposed two jobs, waited for approval, assigned both, approved one plan and changed the other. It answered what
  it knew, passed up the one decision it didn't have, checked the files and reported. This took about 95 seconds.
- Waking it with messages works, both between turns and during one. The owner's chat got a reply in about a second.
- Both projects' tests passed when run again separately afterwards.
- The manager's own session reported a cost of $0.14. The players' cost was not measured.

**What the trial changed in this spec**

1. The manager could read files but not run tests, and said so in its report. That is why the check command exists.
2. In the stricter permission mode, which the app uses for read-only folders, each player call to the ballpark's own
   tools asked for permission. Questions and plans needed an extra approval first. In the normal mode it didn't happen.
3. The manager approved a plan "with one change", and the player went ahead without resubmitting. The tool should have
   a clear "approved with changes" answer.

4. A direct check of the field logic showed that a player the app runs stays in "testing" after its tests end, until
   it next asks something or finishes.

**Not tried:** the manager calling a player out, a player or the manager breaking, a server restart, more than two
players, long goals, macOS and Linux.

## Decided with the owner (2026-12-22)

1. The server runs a job's check command for the manager. The owner approves the command with the lineup.
2. The manager runs on Sonnet by default, with a setting to change it.
3. One goal at a time to start.
