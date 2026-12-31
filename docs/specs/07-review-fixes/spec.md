# Spec 07: Fixes from a review of the whole project

Status: Built (2026-12-31)

The owner asked for a second look at the whole project, and chose these fixes from the list. They are small and separate, so this page is
spec, plan and results in one.

## What changed, and how it was checked

"Trial" is the real app on its own port and data folder, with real clicks in a real browser that draws in software. Since then,
`client/test/page.test.tsx` repeats most of it on every test run, with the real page and the real app but without a browser.

| | Now | Checked |
|---|---|---|
| G1 | The guard on jobs reads a command's words as a shell does. A path with spaces, a full path to git or a word in front no longer gets `push`, `commit` or `reset` past it. `restore`, `clean`, and changes to remotes, settings and aliases are blocked too. | `readonlyGuard.test.ts`: every blocked command in every form. A real `claude` job was told to push from a folder with a space in its path: blocked, and nothing arrived. |
| G2 | Without 3D the page says so, and the buttons and cards still work. | Trial with WebGL switched off: a plan was approved. |
| G3 | A task, a reply, an answer or a message that is typed stays until it is sent or cleared: after a click on the field, another panel, a reload and a switch of the sport. A click on the field doesn't close **New job** or a project form. **Approve**, **Answer** and **Dismiss** wait while there is text on the card that they wouldn't send. | Trial. The GitHub key is not kept. |
| G4 | A permission card masks secrets, but never a piece of the command that the shell would run. | `dugout.test.ts` |
| G5 | The tab's title starts with the number of cards that wait. | Trial |
| G6 | The page says when saved data can't be read or changes can't be saved. An unexpected error is printed in the app's window. | `app.test.ts`, trial |
| G7 | The app pushes only to the address a project had when it was saved. | `pullRequest.test.ts`: the same owner and name elsewhere, and a second address beside the right one. |
| G8 | A job for an issue has only the app's own tools. | Real `claude`: 1 tool server with the flag, 41 without. |
| G9 | Enter in the GitHub key box saves the key. | Trial, with a made-up key that was stopped before it was sent. |

## Limits

- The project form keeps its fields after a click on the field, but not after another panel or a reload.
- The guard is still best effort, not a sandbox: a script or an unusual way to start git can get past it.
- The automatic tests of the page have no 3D: the players, and a click on the field, were only tried by hand.
- A project that was linked before this has to be saved once more before the app pushes for it.

## Left for later

- Narrow windows: the panel covers the cards. Screen readers: focus, and the status in **All work**.
- Old jobs are never cleaned up.
