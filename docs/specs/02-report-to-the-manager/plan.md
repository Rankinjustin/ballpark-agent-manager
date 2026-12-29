# Plan 02: Players report to the manager

Status: Approved (2026-12-29). Implements [spec.md](spec.md).

## In plain words

First the AI manager comes out. Then every request and result becomes a card, for jobs started in the app. After that come the two
new hooks that let the ballpark answer terminal sessions, tested on real terminals before any page is built on them. Projects,
separate copies and starting at login come last.

It is built in a separate folder. The hook installed on this computer runs straight from the normal project folder, so
half-finished work there would reach every open terminal.

## Small changes to the spec

Approved with this plan and now part of the spec. They came up while reading the code and running the trial.

1. **Save to branch is its own button.** The spec says the server commits "when the owner accepts", but a card only has Reply and
   Dismiss. Dismiss never commits and never deletes a copy.
2. **A "Show me the plan first" box on the job form,** on by default. Today every editing job stops for plan approval. Without the AI
   manager that would be an extra card each time, so it can be turned off per job.
3. **Terminal sessions only.** Sessions in the VS Code panel or the desktop app are shown as today, but can't be answered yet.
   A terminal inside VS Code does work.
4. **Interrupted sessions can't be reached.** After Esc, Claude Code runs no hook, so a message waits until that session's next turn
   ends. The page says so.
5. **Conversations are deleted after 30 days.**
6. **Start at login is for Windows first.** On macOS and Linux the setting says it isn't available yet.

## Design

**1. Cards come from saved state.** Each has a player, a kind (permission, question, plan, result, broke down), its text and a
time. One shared function (`shared/src/cards.ts`) makes the list from the saved jobs and sessions. The page draws that list, and the
line at the manager comes from the same list, so the two can't disagree. Cards from terminals have a "show after" time for the 30
seconds.

**2. A job's life gets simpler:** working, waiting, finished, resting, broken. The umpire step goes away.

- A result card is held back while the job's helpers are still working. Claude Code's own output says which are; a shell command
  left running in the background doesn't hold it back.
- **Dismiss** ends the idle process, frees the folder and the player, and keeps the session.
- **Call back** gives the session a player again, after checking the folder and the limit of six.

**3. The watching hook stays quick.** The waiting hook brings Claude's final reply. Replies and prompts go into one file per session in the
app's data folder, behind the page's token and blocked for jobs. They are not part of the state sent to the page on every change.

**4. A new hook file waits for the owner,** at two moments.

| | After a turn | Beside a permission prompt |
|---|---|---|
| Waits for | A message | Allow, Deny, or a picked option |
| Leaves at once | Not a terminal, a ballpark job, or the app is off | The same |
| Stops waiting | Newer turn, owner types, terminal closed | Answered in the terminal, terminal closed |

- A message counts as delivered only when the session shows it received it. Until then it stays queued and visible.
- Claude Code reports a delivered message as if the owner had typed. The server recognizes these, so they don't clear cards or reset
  the count of 8.
- Saying no in the terminal ends the waiting hook, so its card goes at once. After a yes, the card goes when the tool is done. For slow
  tools the server asks Claude Code every few seconds whether that session is still waiting. That doesn't work while a subagent asks:
  its card stays until the tool is done.
- The full command or change is sent and shown. If it is too long to show, the card has no Allow and points to the terminal.
- A session that is waiting for a message is no longer dropped after 30 minutes without activity.

**5. Subagents.** Terminal hooks already name the subagent. For app jobs, Claude Code's output says which subagent made
the tool call that asks. Subagents without a request go to the dugout as today.

**6. Hand-over.** Terminal to app: allowed once Claude Code no longer lists the session as open. Recently closed sessions stay listed
under their project for this. App to terminal: the app stops its process and shows the command to paste. In the terminal, the
ballpark's blocks on commit and push no longer apply, and the page says so.

**7. Projects** are added on the page and saved in the data folder. The check runs by itself when an editing job finishes, and the
result shows on the card.

**8. Copies** live in a `ballpark-copies` folder in the user's home folder, because jobs can't edit inside the app's own folder. A copy
starts from the last commit in the real folder; the form says that uncommitted work isn't in it. Protected and read-only
folders are protected in the copy too.

**9. Old installs keep working.** A saved goal and the `managerModel` setting are ignored, not errors. The hook installer learns to
recognize the new hooks, so reinstalling doesn't double them and uninstalling removes all of them.

## What comes out

`team.ts`, the lineup rules, the manager's MCP tools, its panel, its prompt and its role in the job runner, the unused `ticket/` types,
and the umpire's panel and figure. The check runner, the folder rule, message handling and the git runner stay.

## Risks

- **Claude Code can change.** The hook tells terminals apart by a value Claude Code sets but doesn't document. If that changes, replying
  from the ballpark stops working; terminals themselves are not affected.
- **One small waiting process per idle terminal.** It ends with the terminal.
- **A wrong Allow is a real Allow.** Cards name the session, project and full command, and only the page can answer.
- **Checks run code a player just changed,** as they do today. Jobs are not sandboxed.

## Testing

Server tests drive the real routes and the real hook files with the fake `claude`. Terminal behavior is checked with real terminal
sessions, driven by a script as in the trial, on a spare port with its own data folder and settings file. The owner's settings and
running ballpark are not touched until the last task, and only with the owner's OK.
