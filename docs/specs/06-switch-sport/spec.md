# Spec 06: Switch the sport on the page

Status: Built and approved by the owner (2026-12-31)

## In plain words

A button on the page changes between baseball and football. The app keeps running, and so does everyone in it.

## What the owner sees

- Beside **New job** and **All work** there is a third button with the other sport: **🏈 Football** or **⚾ Baseball**.
- One click: the page loads again and shows the other place. Every session, job and card is still there, with a player of the other team.
- **Running jobs keep running.** Nothing is stopped or restarted.
- The choice is remembered: the next start shows the same sport.

## Rules

- Real names go to real names (`brewers2026` and `packers2026`), made-up names to made-up names (`fictional` and `fictional-football`).
- What was chosen on the page counts more than `roster` in `ballpark.local.json`. The file counts until the first switch. The app doesn't
  write to that file, because it also holds the owner's protections. `BALLPARK_ROSTER` still wins at every start.
- Every open page switches, not only the one that was clicked.

## Limits

- Text that is typed but not sent stays when the page loads again (since spec 07).
- A job that is running was told at its start where it plays. It keeps those words until it ends; that changes nothing about its work.
- No choice of single teams or rosters on the page, only of the sport.

## Checks

- [x] G1. With a terminal session, a running job, an open question and a finished card: a switch and a switch back keep them all, and the job
      finishes by itself.
- [x] G2. After a restart the app shows the sport chosen last, and `BALLPARK_ROSTER` wins over it. (test)
- [x] G3. A second open page switches too.
- [x] G4. `ballpark.local.json` is the same before and after.
- [x] G5. Only the page can switch: without its token the server refuses. (test)
- [x] G6. With the real `claude`: a job that runs during a switch finishes with a good result.
