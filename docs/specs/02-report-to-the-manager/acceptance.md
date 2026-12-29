# Acceptance 02: Players report to the manager

Checks from [spec.md](spec.md), with the real `claude` unless marked (test). Claude Code 2.1.358 on Windows, Haiku, in throwaway
terminals driven by a script, against a server on a spare port with its own data folder and settings file.

| Check | Result | What was seen |
|---|---|---|
| C4 | Passed (2026-12-29) | The card named the subagent's player and its lead. Allow reached it, it finished, and the lead reported once. |
| C5 | Passed, except the hour | A message woke an idle session in 0.4 s and Claude treated it as a normal request. After an hour: see below. |
| C6 | Passed | Sent during a 6 s command, it arrived after that turn. |
| C7 | Passed | Allow and Deny from the card. In the terminal: no (Esc or menu) cleared the card in 0.5 s, yes to a 9 s command in 5 s. |
| C8 | Passed | 8 messages arrived one after the other. The 9th stayed queued and went out after typing in the terminal. |
| C9 | Passed | With nothing listening on the port, a session started, worked and asked permission as usual. |
| C11 | Passed | No card after 25 s, a card at 30 s. Typing removes it (test). |
| C13 | Terminals passed | App killed and started again: the idle terminal was reachable again, and nothing was lost or repeated. |

Also seen:

- A question dialog with two questions, one of them with several choices, was answered from outside.
- A plan can be approved from outside. The session goes back to the permission mode it had before planning: from manual mode it still
  asked before the first edit.
- After the window was closed, the session was no longer shown as reachable.

Found and fixed in this run:

- A reply was recorded twice when the app was killed within half a second of it.
- Approving a plan did nothing: Claude Code wants the plan sent back with the yes.

Not tried: a subagent asking a question (not a permission), the VS Code panel and desktop app, macOS and Linux.
