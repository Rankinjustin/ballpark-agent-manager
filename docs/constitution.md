# Constitution

Status: Approved (2026-12-22), changed with spec 02 (2026-12-29) and spec 05 (2026-12-31)

The rules every spec, plan and change in this project must follow. If a feature needs to break one, change this page
first, on purpose, with the owner's approval.

## What this is

A ballpark where one person (the **owner**) runs a team of coding agents (the **players**). Players report back to the owner
through the **manager**, a figure on the field. It works for any project on the owner's computer.

## Principles

1. **The work comes first.** A job done here must be as good as one the owner runs in a terminal, with the same
   project rules, skills and tools. A pretty field with untrustworthy work is a failure.
2. **The field tells the truth.** What a player is doing on the field is what its agent is really doing: practicing
   means working, batting practice or the bullpen means testing, the line at the manager means he needs the owner or has a
   result, the dugout means free, done or waiting in a session the page can't answer, the trainer's room means it broke. The
   field never shows progress that isn't happening. In football the same places are the drills, the tests at the goal posts and
   nets, the line at the head coach, the bench and the medical tent.
3. **The owner is in charge.** The owner starts jobs, decides permissions and accepts results. The owner can talk to anyone
   or stop everything at any moment. In a project the owner has linked to GitHub, the label on an issue starts a job. The owner accepts
   the result by merging it.
4. **The server enforces limits, not the prompt.** Anything an agent must not do is refused by the server or by
   Claude Code's permission rules. Asking an agent nicely is never the only protection.
5. **Reports are honest.** Every report says what was checked, by whom, and what was not. "Done" is never claimed for
   something unverified.
6. **Nothing leaves the computer unless the owner turned it on for that project.** Then the app may push its own branch and open a
   pull request. It never merges. The server listens only on `127.0.0.1`.
7. **Agents don't collide.** Two players never edit the same folder, or one inside the other, at the same time.
8. **Nothing is lost.** Jobs, cards and waiting messages survive a restart. A dead agent is shown and can be
   resumed.
9. **No project is special.** Project rules come from that project's own files and the git-ignored local config. The
   app and this public repo contain no client names, private paths or real ticket numbers.

## How features get built

1. **Specify:** `docs/specs/<nn-name>/spec.md` holds scenarios, limits, acceptance checks and open questions.
2. **Clarify:** settle the open questions with the owner. The owner sets `Status: Approved`.
3. **Plan and tasks:** `plan.md` and `tasks.md` in the same folder, approved the same way.
4. **Implement:** one task at a time, with tests. `npm test` and `npm run typecheck` pass before a task is done.
5. **Validate:** check every acceptance item in the running app, against the real `claude` where agents are involved,
   and record the results in the spec folder.

When behavior changes, its spec changes in the same commit. Small fixes that don't change behavior skip these steps.
