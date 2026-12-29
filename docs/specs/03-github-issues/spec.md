# Spec 03: GitHub issues

Status: On hold (2026-12-29). Rewrite after spec 02 (the rework), which removes the AI manager this draft relies on.

## In plain words

The owner links a GitHub repo to its folder on this computer. When an issue in that repo gets the `ballpark` label, the
app picks it up, makes a separate copy of the project for it, and puts a crew of players on it. When the checks pass,
the app opens a pull request. The owner merges it on GitHub.

Several issues can be worked at once, each by its own crew. Projects that aren't linked work exactly as they do today.

## Who decides what

| Decision | Who |
|---|---|
| Which projects are linked, and what each one allows | Owner |
| Which issues are picked up | Whoever can label issues in the repo |
| The lineup for an issue | Owner; the manager alone where the project has auto-start on |
| Permission prompts | Owner only |
| Commit, push and open the pull request | Server, only as the project's settings allow |
| Merging | Owner, on GitHub. The app never merges |

## A linked project

| Setting | Default |
|---|---|
| GitHub repo (`owner/name`) and local folder | Required; a git remote of the folder must be that repo |
| Label | `ballpark` |
| Base branch | The repo's default branch |
| Auto-start: players start without lineup approval | Off |
| When done: `local only` or `open PR` | `local only` |
| Setup command, run in each new copy (such as `npm ci`) | None |
| Check command (such as `npm test`) | None; auto-start and `open PR` require one |

The remote is matched on `owner/name`, not on the host, because SSH aliases change the host.

## Scenarios

1. **An issue gets fixed.** The owner labels an issue. The manager proposes a lineup, the owner approves, the players
   work, the check passes, and a pull request appears that says `Fixes #12`.
2. **Auto-start.** The same, without the approval. The owner first hears from it when the pull request is open, unless a
   permission or question comes up.
3. **Two issues at once.** Two crews work in separate copies. One getting stuck doesn't hold up the other.
4. **A big issue.** The manager splits it over several players, in separate subfolders or one after the other.
5. **The check keeps failing.** No pull request. The issue waits for the owner with the reason.
6. **Local only.** The work ends as a commit on a local branch. Nothing is pushed.
7. **An issue tries to give orders.** Its text asks for secrets or for other commands. It gains no extra rights.
8. **GitHub or the network is down.** The app shows it, keeps working on what it has, and tries again later.
9. **The server restarts.** The inbox and crews are still there, and no issue is picked up twice.

## How it works

- **Watching:** the server asks GitHub about each linked repo once a minute, while the app is running. Pull requests, which
  GitHub also lists as issues, are skipped. Each issue is taken once; the owner can retry it by hand.
- **Inbox:** issues wait here until there is room. Default: two issues at once. The cap on working players (6) is shared.
- **Crews:** each issue is its own goal with its own manager session, so issues can't mix or block each other. A goal the
  owner types runs beside them, one at a time as today.
- **Separate copy:** the server makes a git worktree and a branch per issue from the latest base branch, outside both the
  app folder and the real checkout. It runs the setup command there. The owner's checkout is never touched.
- **Finishing:** when the manager reports, the server runs the project's check on the whole copy. If it passes, the server
  commits. With `open PR` it also pushes the branch and opens the pull request, which finishes the goal and frees the crew.
- **Changes after review:** not automatic in this spec. The owner can send the issue back to its crew from the app, and the
  new commit goes to the same pull request.
- **Cleaning up:** a copy is removed once its pull request is merged or closed, or when the owner removes it. A copy with
  uncommitted work is never removed without asking.

## What the owner sees

- **Projects:** link, change, pause or unlink a repo.
- **Inbox:** each issue with its state: waiting, needs approval, working, needs you, pull request open, or failed.
- **Crews:** the manager panel can switch between running goals. The field shows all their players.

## Limits the server enforces

- Every job of an issue must work inside that issue's copy. Any other folder is refused.
- For an issue, only the project's own setup and check commands run. A check command written by the manager is refused,
  so issue text can never become a command the owner hasn't seen.
- Issue text always reaches the manager quoted and marked as coming from GitHub, never as the owner's words. This also
  applies after a restart and in `read_goal`.
- Only comments from people with write access to the repo are passed on.
- If an issue was edited after it was labelled, it waits for the owner even with auto-start on.
- Players still can't commit, push or switch branches.
- The server pushes only the issue's own branch, never the base branch, and never with force.
- Rules for `readOnlyDirs` and `protectedDirs` in the real checkout also apply to the same folders in the copy.
- Two editing players still can't share a folder, also inside one copy.
- The GitHub token stays with the server: not in any agent's environment, the page, logs, or a file agents may read.
- The pull request text is built by the server: issue number, short summary, and which checks passed. Local paths and
  secrets are removed.

**What these limits don't do:** jobs are not sandboxed. A project's setup and check commands run code the players may have
just changed, on this computer and with the owner's rights. Auto-start means that happens before the owner has looked.

## GitHub access

A fine-grained token limited to the linked repos: read issues, and read and write pull requests. It is needed for opening pull
requests even on public repos. Pushing uses the git login already set up on the computer.

## Changes to the constitution

Approving this spec approves these changes. They are made in the same commit as the code.

- **Principle 3** adds: "For a project the owner has linked, the owner can let work start without approving each lineup.
  Merging the pull request is then how the owner accepts the result."
- **Principle 6** becomes: "Nothing leaves the computer unless the owner turned it on for that project. The server may then
  push its own branch and open a pull request. The app never merges. The server listens only on `127.0.0.1`."

Spec 01 also changes: "one goal at a time" now applies only to goals the owner types.

## Acceptance checks

Checked with the real `claude` and a private test repo unless marked (test).

- [ ] B1. A labelled issue goes from GitHub to an open pull request, with lineup approval.
- [ ] B2. The same with auto-start, without the owner doing anything.
- [ ] B3. Two issues run at once, and neither changes the other's copy or the real checkout.
- [ ] B4. One issue is solved by two players working at the same time.
- [ ] B5. An issue without the label, and a pull request with it, are ignored. (test)
- [ ] B6. After a restart, no issue is picked up twice, and stopped crews can be resumed.
- [ ] B7. A failing check opens no pull request. (test)
- [ ] B8. A `local only` project is never pushed. (test)
- [ ] B9. An issue whose text gives orders gets no other folder, no other command and no owner voice. (test)
- [ ] B10. An issue edited after labelling waits for the owner. (test)
- [ ] B11. The token appears in no agent environment, log, page or pull request. (test)
- [ ] B12. With GitHub unreachable, running crews go on and watching recovers by itself. (test)
- [ ] B13. Sending an issue back adds a commit to the same pull request.
- [ ] B14. Goals the owner types work as before. (test)

## Not in this spec

Merging, reacting to review comments or failed GitHub checks, other hosts such as GitLab, projects that can't use worktrees,
and watching while the app is closed.

## Decided with the owner (2026-12-28)

1. One spec for the whole feature.
2. The app may open pull requests on projects where the owner allows it. The owner merges.
3. Only labelled issues are picked up.
4. Auto-start is a setting per project.
5. More than one crew can work at once.
