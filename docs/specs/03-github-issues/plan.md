# Plan 03: GitHub issues

Status: Approved (2026-12-29). Implements [spec.md](spec.md).

## In plain words

The riskiest part comes first: a player who really can't change files before his plan is approved. Then a project is linked to its
repo, the app watches for labelled issues, and each one becomes a job in its own copy. Opening the pull request comes after that, and
working without showing the plan last. Until the trial in the owner's test repo, everything runs against a stand-in for GitHub.

## Design

**1. No changes before the plan is approved.** A job for an issue starts *locked*: with the rules of a read-only job, which refuse the
edit tools and the usual file-changing commands, also for his helpers. Those rules are fixed when a session starts. So on approval the
app ends the process and starts the same session again with the rules of a normal editing job. The approval is saved first: after a
crash in between he is still locked. Tried with the real `claude` on 2026-12-30: nothing was written before, by him or a helper;
afterwards both could write, and he still knew what was said before.

**2. Linking.** A project gets a GitHub part: the repo, the two permissions and Pause. The key is one file in the data folder, which
players are refused already. The page can set or remove it, never read it.

**3. Watching.** One module talks to GitHub and one keeps the list of issues, saved with the rest of the state. An issue is remembered
with its number, title, link and job. A timer asks once a minute, project by project. An error is shown with the time it began, and
the next round tries again.

**4. The copy.** `git fetch` from the linked remote, then a worktree on `ballpark/issue-<number>` from what was fetched. The owner's
folder, branches and remote-tracking branches stay as they are.

**5. Finishing.** A new tool lets the player report whether it is solved, with a summary. Without that report nothing goes out. The steps
are check, commit, push, pull request. Each looks first whether it was done already, so **Try again** and a restart can't do it twice.

**6. Without showing the plan.** Asked right before the start: who put the label on last, whose key it is, and whether anything was
changed after that. Any doubt or error means the plan comes first.

**7. Text from GitHub** goes to the player between marks that say where it comes from. It never becomes part of a command.

## Risks

- **Jobs are not sandboxed.** The lock refuses the usual ways to change files, not every possible one.
- **The rights of the key** come from GitHub's documentation and are confirmed in the trial.
- **GitHub or Claude Code can change.** Jobs the owner starts by hand don't depend on any of this.

## Testing

Server tests drive the real routes with the fake `claude`, a stand-in GitHub on this computer, and real git repos in scratch folders,
with a plain folder as the remote. The trial with the real `claude` and the owner's private test repo covers D1 to D16.
