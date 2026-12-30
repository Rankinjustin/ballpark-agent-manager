# Spec 03: GitHub issues

Status: Approved (2026-12-29), together with [plan.md](plan.md)

## In plain words

The owner links a project to its GitHub repo. When an issue in that repo gets the `ballpark` label, a player takes it. He
reads it, comes to the manager with a plan, and changes nothing until the owner approves. Then he works in his own copy
of the project. When he says it is solved and the project's check passes, the app opens a pull request, if the owner allows
that for the project. The owner merges it on GitHub.

An issue is an ordinary Free task that the app starts by itself. Cards, replies, copies, checks and **All work** are the
same as for a job the owner types.

## Who decides what

| Decision | Who |
|---|---|
| Which projects are linked, and what each one allows | Owner |
| Which issues are picked up | Whoever can label issues in that repo |
| The plan for an issue | Owner; nobody where the owner has turned that off for the project |
| Permission requests and questions | Owner, on the card |
| Commit, push and open the pull request | The app, only as the project allows |
| Merging | Owner, on GitHub. The app never merges |

## A linked project

On the project's page, under **GitHub**:

| Setting | At first |
|---|---|
| Repo (`owner/name`) | Filled in from the project's git remote, and must be one of its remotes |
| Work without showing me the plan | Off |
| Open a pull request when the check passes | Off: the work stays in the copy, with **Save to branch** as today |

- Only a project whose jobs may work in their own copy can be linked.
- The last two settings need a check command. Without one, nothing would test the work before it goes on.
- The remote is matched on `owner/name`, not on the host, because an SSH alias changes the host.
- **Pause** stops new issues from being picked up. Players already at work go on.

## The GitHub key

The owner makes a key on GitHub (a fine-grained personal access token) and pastes it on the page once. It is limited to the
repos the owner picks, with three rights: read issues, read contents, and read and write pull requests. (Tried on 2026-12-30: without
"contents" GitHub refuses to open the pull request.) It is not used to push. Pushing uses the git login that already works on the computer.

The key is saved in the data folder, and the page never shows it again. The page says when GitHub refuses it, for example
because it has expired.

## Scenarios

1. **An issue gets fixed.** The owner labels issue 12. A player goes out, reads the code and comes back with his plan. The
   owner approves. He works, reports that it is solved, and the check passes. His card shows the result with a link to the pull
   request, which says `Fixes #12`.
2. **The plan is wrong.** The owner replies to the plan. The player makes a new one.
3. **Without showing the plan.** The owner first hears of it when the pull request is open, or when the player has a question.
4. **More work on the same issue.** The owner replies on the result card. The player goes on in the same copy, and after the
   check a new commit goes to the same pull request. If that one is already merged or closed, nothing is pushed and the card says so.
5. **He can't solve it.** The player says so, also when he has changed some files. No pull request. The owner replies or dismisses.
6. **The check fails.** No pull request. The card shows the output. The owner replies or dismisses.
7. **The work is good but can't go out.** A commit hook fails, the push is refused, or GitHub is down. The card shows the reason
   and **Try again**, which starts with the check. The same after a restart of the app halfway.
8. **Several issues.** Two are worked on at the same time, each in its own copy. The others wait their turn, oldest first.
9. **An issue gives orders.** Its text asks for secrets or for other commands. That gives the player no extra rights.
10. **GitHub can't be reached.** Players go on working. The page says since when, and the app keeps trying.
11. **The app restarts.** Waiting issues and players are still there. No issue is picked up twice, and none gets two pull requests.

## How it works

- **Watching.** While the app runs, it asks GitHub once a minute for open issues with the label. Pull requests are skipped. A
  waiting issue that is closed or loses its label leaves the list.
- **Once per issue.** The app remembers which issues it has had, also after their copy is removed. The owner can start one again
  from **All work**; it then gets a new copy and a new branch.
- **Room.** At most two issues are worked on at once, so there is room for the owner's own jobs. They count toward the limit of
  6 players. An issue holds its place until its result is on the card, so a plan that waits for an answer holds one too,
  and so does a player who broke down: a usage limit would otherwise break them all.
- **The copy** starts from the newest state of the repo's default branch on GitHub, not from the owner's folder, on the branch
  `ballpark/issue-12`. The owner's folder and branches stay as they are.
- **What the player gets:** the title, the text, and comments by the repo's owner, members and collaborators, as they are when he
  starts. All of it is marked as text from GitHub, not as the owner's words. Later comments aren't passed on.
- **Finishing.** The player reports whether the issue is solved, with a short summary for the pull request. If it is solved, files
  have changed, the check passes and pull requests are on, the app commits, pushes the branch and opens the pull request. Its text is
  the issue number, that summary, and the check with its result.
- **What goes in:** everything in the copy that git doesn't ignore, also files that the setup or check command leaves behind.
- **Afterwards.** Dismiss sends the player to the dugout. The copy stays until the owner removes it, as today.

## What the owner sees

- **Cards** name the issue (`#12 Cart is empty after login`) and link to it.
- **All work** lists a project's issues: waiting, at work, waiting for you, pull request made, closed on GitHub, or
  stopped with the reason.
- **On the field** an issue's player looks like any other player.

## Limits the server enforces

- **No changes before the plan is approved.** Until then the app refuses the player's edit tools and the usual file-changing
  commands, as in a read-only job. Today this is only an instruction to the player; for issues it becomes a block.
- **Working without showing the plan** happens only when the owner put the label on, with the same GitHub account as the key, and
  the title, text and comments haven't changed since. In every other case, and whenever the app can't tell, the plan comes first.
  An issue template can put a label on by itself, so a stranger's issue can arrive with one. A label that comes within ten seconds of
  someone else's issue therefore doesn't count as the owner's.
- The player works only in the issue's copy. The edit tools can't change the real folder, and read-only and protected folders
  are protected in the copy too.
- Players can't commit, push or switch branches. Only the app pushes, only the issue's own branch, and never with force.
- Issue text never becomes a command that the app runs. Only the project's own setup and check commands run.
- The app puts the key in no player's environment, no log, no card and no pull request, and players are refused the folder it is in.
- Known forms of secrets, and paths on this computer, are taken out of the pull request text.

**What these limits don't do.** Jobs are not sandboxed. A shell command can get around the blocks and, since it runs as the owner,
could even read the key. The setup and check commands run code that a player has just changed. Secrets are found by their usual form,
so an unusual one can slip through. With **Work without showing me the plan** on, all of that happens before the owner has looked.
That is why it is off at first, and why the key should cover only a few repos and expire.

## Changes to the constitution

Approving this spec approves these two changes. They are made together with the code.

- **Principle 3** adds: "In a project the owner has linked to GitHub, the label on an issue starts a job. The owner accepts the
  result by merging it."
- **Principle 6** becomes: "Nothing leaves the computer unless the owner turned it on for that project. Then the app may push its
  own branch and open a pull request. It never merges. The server listens only on `127.0.0.1`."

## Acceptance checks

With the real `claude` and a private test repo, unless marked (test).

- [ ] D1. A labelled issue goes from GitHub to an open pull request, with the plan approved on the card.
- [ ] D2. Before the approval the edit tools and the usual file-changing commands are refused, also when the issue asks for them.
- [ ] D3. The same as D1 without showing the plan. The owner does nothing between the label and the pull request.
- [ ] D4. Two issues at once. Neither changes the other's copy or the real folder.
- [ ] D5. A reply on the result card puts a second commit on the same pull request.
- [ ] D6. With pull requests off, nothing is pushed.
- [ ] D7. No pull request when the check fails, when the player says it isn't solved, or when nothing changed. (test)
- [ ] D8. An issue without the label, and a pull request with it, are ignored. (test)
- [ ] D9. A restart picks up no issue twice, opens no second pull request, and a stopped player can be resumed.
- [ ] D10. An issue whose text gives orders gets no other folder, no extra command and not the owner's voice.
- [ ] D11. The plan comes first when someone else put the label on, or when the issue or its comments changed afterwards. (test)
- [ ] D12. The key is in no player's environment, log, card or pull request. (test)
- [ ] D13. While GitHub can't be reached, players go on, the page says so, and watching recovers by itself. (test)
- [ ] D14. A push that fails shows its reason, and **Try again** finishes the job. (test)
- [ ] D15. An issue whose copy was removed isn't picked up again by itself. Starting it again works. (test)
- [ ] D16. Projects without a link work as before. (test)

## Not in this spec

- Merging, and reacting to review comments or to checks on GitHub.
- Other hosts, such as GitLab.
- Projects that can't work in copies.
- Watching while the app is closed. Issues labelled in the meantime are picked up at the next start.
- Two people watching the same repo. Both would pick up each issue, so only one of them should link it.
- Repos where the owner is only an outside collaborator. GitHub's fine-grained keys don't work there.

## Decided with the owner

1. One spec for the whole feature. (2026-12-28)
2. The app may open pull requests where the owner allows it. The owner merges. (2026-12-28)
3. Only labelled issues are picked up. (2026-12-28)
4. Starting without approval is a choice per project. (2026-12-28)
5. More than one issue can be worked on at once. (2026-12-28)
6. One approval: the plan. (2026-12-29)
7. A GitHub key, kept on the computer and away from the players. (2026-12-29)
8. The first trial is in a small private test repo that the owner makes. (2026-12-29)
