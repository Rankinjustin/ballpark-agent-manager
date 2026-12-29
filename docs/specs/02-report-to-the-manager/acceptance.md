# Acceptance 02: Players report to the manager

Checks from [spec.md](spec.md), with the real `claude` unless marked (test). Claude Code 2.1.358 on Windows, Haiku, in throwaway
terminals driven by a script, against a server on a spare port with its own data folder and settings file. "In the page" means
clicked in a browser on the built page; the rest went through the app's routes.

| Check | Result | What was seen |
|---|---|---|
| C1 | Passed (2026-12-29) | In the page: clicked the manager, started a Free task, approved its plan, got the result card, dismissed it. |
| C2 | Passed (2026-12-29) | In the page: the same player answered a question about the job he had just done. |
| C3 | Passed (2026-12-29) | A Research job started two subagents: both were on the field at once, both were gone when done, and there was one result card. |
| C4 | Passed (2026-12-29) | The card named the subagent's player and its lead. Allow reached it, it finished, and the lead reported once. |
| C5 | Passed (2026-12-29) | A message woke an idle session in 0.4 s and Claude treated it as a normal request. After 62 idle minutes it was answered in 1.7 s, with what was said before still known. |
| C6 | Passed | Sent during a 6 s command, it arrived after that turn. |
| C7 | Passed | Allow in the page, Deny through the route. In the terminal: no (Esc or menu) cleared the card within 1 s, yes to a 9 s command in 5 s. |
| C8 | Passed | 8 messages arrived one after the other. The page said to type in the terminal; the 9th went out after that. |
| C9 | Passed | With nothing listening on the port, a session started, worked and asked permission as usual. |
| C10 | Passed (2026-12-29) | In the page: refused while open; after `/exit` and after closing the window he knew the code word as a player, then in a terminal again, then called back as the same job. Refused again while the terminal was open. |
| C11 | Passed | No card after 25 s, a card at 30 s. Typing in the terminal took it off the page. |
| C12 | Passed (2026-12-29) | In the page: a project with a check and a setup command, whose real folder had uncommitted work. Two Free tasks ran side by side, each in its own copy, and both checks passed. Commit, branch, status and files of the real folder were the same after every step. |
| C15 | Open: the owner looks | The line and the cards come from one list (test). In screenshots with 1, 6 and 21 players they agreed. |
| C13 | Passed (2026-12-29) | App killed and started again: the idle terminal was reachable again, and nothing was lost or repeated. A job killed while its copy was being set up came back with Resume, and finished. A finished job's result, a job's open question and a message waiting for a busy terminal were all still there; the answer finished the job and the message arrived after the turn. |
| C14 | Passed (2026-12-29) | A search of the page, server, tools and hooks found only the lines that let old settings and old saved jobs still load. |
| C16 | Passed (2026-12-29), except `npm run setup` as one command | From a fresh clone of the local branch: install, typecheck, all tests and the build passed, `npm start` came up, and in the page a project was added and a Free task planned, approved, finished and checked. `npm run setup` changes the real Claude Code settings, so the hook installer was run on a scratch settings file that had other hooks in it: installed, installed again without changes, and after uninstalling the settings were the same as before. |
| C17 | Open: a real sign-in | The setting was clicked on and off in the page, against a scratch registry key. The exact command it registers was then run by hand, with only the program paths Windows has at sign-in: the app answered within 2 s, ran a job with a shell command, and no window appeared. Starting it twice changed nothing. Stop the ballpark ended every process. Signing in to Windows with it on has not been tried. |

Also seen:

- A question dialog with two questions, one of them with several choices, was answered in the page.
- A long reply is shortened on its card; Show all gives the whole text.
- A plan can be approved from outside. The session goes back to the permission mode it had before planning: from manual mode it still
  asked before the first edit.
- After the window was closed, the session was under "Continue earlier work" within 2 s.
- A 9th message that never got there was filled in as the first message when the session went on as a player.
- A player told to overwrite a file in the real folder by its full path was refused.
- Save to branch put one commit on the copy's branch. After Dismiss the copy was still there, and calling the player back used it again.
  Removing a copy with unsaved work asked first.
- Claude Code ignores the allow rules in a project's own `.claude/settings.json` until its folder has been trusted in a terminal, in the
  real folder and in a copy alike; plain `claude -p` says so. The player then asks on his card, or the `auto` mode decides.

Found and fixed in this run:

- A reply was recorded twice when the app was killed within half a second of it.
- Approving a plan did nothing: Claude Code wants the plan sent back with the yes.
- `git worktree remove` emptied a real folder that was linked into the copy. The app now deletes copies itself.
- With changes coming in all the time, the state wasn't saved to disk. It is now, within half a second.
- In daily use after the switch: a helper that ran in the foreground stayed on the field when done, and a helper's report was shown as
  something the owner had said. Pasted text was shown with the tags Claude Code puts around it.

Known limit, seen once and explained from the code: when the app restarts while a terminal's helper works in the background, Claude Code
calls that session busy, so the app can't reach it until its next turn ends. A message sent meanwhile waits.

After the switch to the normal folder (2026-12-29), with the owner's real settings: the app started hidden, two jobs saved by the old
version opened as earlier work, and a new terminal showed up and answered a message from the ballpark in 1.8 s.

Security updates (2026-12-29): `npm audit` named seven packages. The four with a small update were updated (ws, hono, cross-spawn, vite),
and all tests passed again. What is left is vitest and its parts, used only for the tests; that needs its next major version.

Not tried: the clone address in the README, because this version hasn't been pushed; whether a copy of a trusted project counts as trusted, a subagent asking a question (not a permission), the VS Code panel and desktop app, macOS and Linux.
