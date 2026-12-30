# Spec 02: Players report to the manager

Status: Done; closed by the owner on 2026-12-30. Results: [acceptance.md](acceptance.md)

## In plain words

The manager becomes a figure on the field, with no AI behind him. The owner sends players out through him. When a player
finishes or needs something, they come and stand in front of him, and their reply appears as a card on the left. The owner
dismisses it (dugout) or replies (back to work).

Claude sessions in a terminal work the same way: the owner can read their replies and answer them from the ballpark.

This replaces the AI manager of spec 01.

## Where players go

| What's happening | Player | Left side |
|---|---|---|
| Working | On the field | Nothing |
| Asks something or needs permission | In line in front of the manager | Card, at the top |
| Finished | In line in front of the manager | Card with the reply, below those |
| Ended a turn in a terminal with a command still running in the background | On the field | Card with the reply that says what still runs |
| Broke down | Trainer's room | Card with the reason and Resume |
| Owner dismisses the card | Dugout | Card goes away |
| Owner replies | Back on the field | Card goes away |
| Subagent finishes | Straight to the dugout | Nothing; its result goes to its lead |
| Subagent needs the owner | In line in front of the manager | Card naming the subagent and its lead |

## Scenarios

1. **A simple job.** The owner clicks the manager, picks a project and types the job. A player goes out, comes back with a
   result, and the owner dismisses it.
2. **Redirect.** The owner replies to a result with more work. The same player goes back out and remembers everything.
3. **A job that needs more players.** The player becomes the lead and sends out subagents, who appear on the field as players.
   They go to the dugout when done. The lead puts the work together and reports. One job, one result card.
4. **Several jobs.** The owner starts more jobs while others run, in the same project or in others.
5. **A terminal session finishes.** The owner is away from that terminal. A card shows the reply. The owner answers it from
   the ballpark, and the session goes on in its terminal.
6. **A terminal session needs permission.** The owner allows or denies it from the card or in the terminal. The first answer
   counts, and the card goes away.
7. **Hand-over.** The owner closes a terminal and continues that session as a player, or opens a player in a terminal.
8. **The app isn't running.** Terminal sessions work exactly as they do without the ballpark.

## Cards

- A card shows the player, project, job, the start of the reply, and whether the project's check passed, if it has one.
- **Reply** and **Dismiss** are on the card. Permission cards have **Allow** and **Deny**, with the full command or change shown.
- Dismiss never ends a session. The player waits in the dugout and can be called back.
- A terminal session "finishes" after every reply, so its card appears only after 30 seconds without the owner typing there.
  Typing in the terminal removes the card.
- Cards survive a restart of the app.
- The job form has a **Show me the plan first** box, on by default. With it on, an editing job brings its plan as a card before
  it changes anything.

## Player page

Clicking a card or a player opens the conversation, the files changed, the subagents and a message box. Players and sessions
can also be listed by project.

For terminal sessions the conversation holds the prompts and final replies seen since the app started watching. Claude Code's
own session files aren't used, because their format changes between versions. Conversations are deleted after 30 days.

## Messages to a terminal session

- Only sessions in a terminal can be answered, including a terminal inside VS Code. Sessions in the VS Code panel or the desktop
  app are shown, but can't be answered yet.
- A message is delivered when the session is idle. One sent while it works waits until it finishes its turn, and the page says so.
- Claude Code allows 8 messages in a row this way. Then the owner has to type something in that terminal, or close it and hand
  the session over. The page shows how many are left.
- In the terminal, the message appears as hook feedback, not as the owner's typing.
- After Esc in the terminal, a session can't be reached until its next turn ends. The page says so.
- Players started in the app have none of these limits.

## Projects and folders

- A project is a folder with a name, an optional check command and an optional setup command. It is added on the page; no
  config file has to be edited.
- A job can run in the real folder or in **its own copy** (a git worktree on its own branch). Two editing jobs can't share a
  folder, so a second one in the same project needs its own copy. Not every project can use copies; it is a project setting.
- **Save to branch** commits the work in a copy to that copy's local branch. Dismiss never commits. Nothing is pushed.
- Dismiss never removes a copy, and a copy with uncommitted work is never removed without asking.

## Starting at login

Built, then taken out on 2026-12-30: security software flags a script that starts a program without a window at sign-in. The app starts
only when the owner starts it, in a window. The page can still stop it.

## What goes away

The AI manager session, goals, lineups, lineup approval, its tools (`mcp/src/manager.ts`) and its panel. What stays: the check
runner, one editing job per folder, the read-only guard, message handling fixes, and the manager figure. The hand-started
Research, Review and Free task jobs stay.

## Limits the server enforces

- Players still can't commit, push or switch branches. This doesn't apply to terminal sessions, which keep the owner's own rules.
- Messages and permission answers for a terminal session are accepted only from the ballpark page, with its token. Each waiting
  hook gets answers only for its own session.
- If the app is down, slow or gives no answer, the hook does nothing, and the terminal's own prompt still works.
- Nothing is ever allowed automatically. No answer is not a yes.
- A session runs in one place at a time. The app refuses to continue one that is still open in a terminal.
- Replies are kept only on this computer, with known secret formats removed.

## Changes to the constitution

- **What this is:** "A ballpark where one person (the **owner**) runs a team of coding agents (the **players**). Players report
  back to the owner through the **manager**, a figure on the field."
- **Principle 2:** the line at the manager means the player needs the owner or has a result; the dugout means free, done or
  waiting in a session the page can't answer.
- **Principle 3:** "The owner is in charge. The owner starts jobs, decides permissions and accepts results. The owner can talk to
  anyone or stop everything at any moment." Lineup approval goes away.
- **Principle 8:** "Jobs, cards and waiting messages survive a restart" instead of goals and lineups.
- **The hook rule in `CLAUDE.md`:** the watching hook still never slows a session. Two new hooks may wait for the owner: one in
  the background after a turn, one beside a permission prompt. The hook also starts sending Claude's final replies to the app.

## Acceptance checks

Checked with the real `claude` unless marked (test).

- [ ] C1. A job goes from the manager to the field, back in line with a card, and to the dugout on Dismiss.
- [ ] C2. Reply sends the same player back to work with its memory intact.
- [ ] C3. A job with subagents shows them on the field and gives one result card.
- [ ] C4. A subagent's permission prompt gives a card naming it and its lead, and the answer reaches it.
- [ ] C5. A reply from the page wakes an idle terminal session, also after an hour.
- [ ] C6. A message sent while a terminal session works arrives after its turn.
- [ ] C7. A permission can be answered from the card or the terminal, and the other one clears.
- [ ] C8. After 8 messages in a row the page says what to do, and no message is lost.
- [ ] C9. With the app stopped, terminal sessions start, work and ask permission as normal.
- [ ] C10. A session moves from terminal to app and back, and is refused while open in both.
- [ ] C11. Typing in the terminal removes its card. No card appears within 30 seconds. (test)
- [ ] C12. Two editing jobs in one project run in separate copies, and the real folder is unchanged.
- [ ] C13. Cards, jobs and waiting messages survive a restart.
- [ ] C14. Nothing of the AI manager is left in the page, server or tools. (test)
- [ ] C15. The line in front of the manager and the cards always agree. (owner's eye)
- [ ] C16. From a fresh clone, following only the README, someone can set it up, add a project and run a job. Uninstalling removes
      every hook it added.
- C17. Taken out with starting at login.

## Not in this spec

GitHub issues (spec 03), polishing the drills, other coding agents, an AI that checks or assigns work.

## Trial findings (2026-12-29)

Throwaway terminal sessions with Claude Code 2.1.358 on Windows and Haiku, driven by a script. No app code was changed.

- **Waking an idle session works.** A background `Stop` hook (`asyncRewake`) waited for a message and woke the session,
  also after 13 minutes idle. Longer waits are untested.
- **8 in a row, then no more.** The 9th was held with "background hooks hit their wake limit". Once, Claude also remarked that the
  messages looked like a misconfigured hook.
- **A message injected mid-turn was not trusted.** Claude said it came from tool output and ignored it. Hence the wait.
- **Permissions work from outside, also for subagents.** The terminal's own prompt stayed usable while the hook waited. The hook
  gets the subagent's id and type.
- **Replies are in the `Stop` event** (`last_assistant_message`), so no session files need reading.
- **Background sessions (`claude --bg`) don't help:** `claude -p --resume` refuses to send to one that is running.

- **When the permission hook gives up, the terminal's own prompt stays and works.** An Allow that arrives after the owner already
  said no in the terminal does nothing.
- **Claude's own question dialog can be answered from outside** too, by picking one of its options.
- **A waiting hook makes `claude -p` hang.** So it must leave at once unless it runs in a terminal session. With that check, a
  headless run finished normally.
- **A waiting hook outlives its terminal** unless it watches for that itself. With that check, it stopped after `/exit` and after the
  window was closed.
- **"Finished" can come too early.** A job reported a result while its background helper was still working, and a second one after.
- **Hand-over works both ways,** terminal to headless to terminal, with its memory intact.

**Not tried:** waits longer than 13 minutes, a subagent asking the owner a question (not a permission), sessions in the VS Code panel
or the desktop app, macOS and Linux.

## Decided with the owner (2026-12-29)

1. The manager is a figure. There is no AI manager or coach.
2. Results and requests are cards on the left, with the player in front of the manager until dismissed or redirected.
3. A job that needs more agents puts more players on the field.
4. Subagents go to the dugout when done, and come to the manager when they need something.
5. Terminal sessions are part of this: read, reply and send messages.
6. This comes before GitHub issues.
7. Every agent at work has a player, also when all 25 regulars are taken: the rest of the 40-man roster comes in, then
   made-up players, up to 100 in all. Until then only the regulars are in the park.
