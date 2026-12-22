# Plan 01: The manager

Status: Approved (2026-12-22). Implements [spec.md](spec.md).

## In plain words

The app already knows how to run, stop and resume a headless Claude session, and how to pass questions back and forth.
We reuse that for the manager instead of building a second runner. The new parts are the goal and its lineup, the
manager's own tools, the rules the server enforces, and one panel on the page.

## Design

**1. The goal is new state.** `BallparkState` gets one optional `goal`: its text, phase, the manager's session, the
lineup, the chat, what is waiting on the owner, and the final report. `server/src/team/` owns it. It is saved with the
rest of the state.

Goal phases: `active` -> `review` (owner accepts or sends back) -> `accepted`. It can also be `broken` (the manager
died) or `stopped`; both can be resumed. Each lineup job carries its own approval, so new jobs can wait for the owner
while approved ones go on.

**2. The manager runs in the existing job runner.** `JobManager` gets a role on its record: player or manager. The
manager role changes four things: its command-line tools and model, its instructions, it doesn't count toward the cap,
and its events go to the goal instead of a player. Starting, killing, resuming and orphan cleanup stay shared. Its hook
events are already ignored by the field, because they are tagged with a job that has no player.

**3. The manager's tools are a second small MCP server** next to the players' one. Its routes take only the manager's
secret. Every tool returns at once.

**4. Messages wake the manager.** The server writes a message to its session when:

- a player on the goal asks, submits a plan, finishes or breaks;
- a check finishes;
- the owner approves, answers, chats, or sends the goal back.

Messages are saved until written, so none is lost if the manager is down. Player text is marked as coming from a
player, so it can't pass for the owner.

**5. The goal decides who answers a dugout item.** Questions and plans from a goal's players go to the manager. Permissions,
and everything from jobs the owner started by hand, go to the owner. If the manager is broken, its open items switch to
the owner.

**6. Limits live in one place.** One module decides whether a job may start: approved lineup, jobs it waits for, folder
conflicts, the cap and the per-goal limits. Both the manager's route and the existing job form use its folder rule.
Folders are compared by their real path, so a link can't get around it.

**7. Checks run the exact approved command** in the job's folder, one per folder at a time, with a 10-minute limit and
the end of the output kept. They get none of the app's secrets, and stopping the goal kills them.

**8. The page gets one panel** beside the field with the goal box, chat, lineup, the owner's items, the final report and
Stop everyone. Clicking the manager in the dugout opens it.

## Choices worth knowing

- **Changing an approved lineup:** already approved jobs keep going; only the new or changed ones wait for approval.
- **Plan answers** become `approved`, `approved with changes` or `changes needed`, so a player knows whether to
  resubmit.
- **New setting:** `managerModel` in the local config, default `sonnet`.
- **The old ticket stubs stay untouched.** The later spec on worktrees decides whether to reuse or remove them.

## Risks

- **A check runs project code that a player may have just changed.** That is the same exposure as players running tests
  today, and jobs aren't sandboxed. The docs will say so.
- **Long goals may fill the manager's context.** Claude Code compacts it by itself. The manager also gets a tool to read
  the current goal and lineup, so it never relies on memory alone.
- **The manager may accept weak work.** The server refuses Safe on a job whose latest check failed or never ran, unless
  the lineup gave it no check. The final report must then say it wasn't checked.

## Testing

Server tests drive the real HTTP routes with the existing fake `claude`, extended so it can play a manager. They cover
the items marked (test) in the spec. The rest is checked with the real `claude`, using a script based on the trial. The
page gets logic tests plus a check by eye in a real browser.
