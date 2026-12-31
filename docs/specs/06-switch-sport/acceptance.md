# Acceptance 06: Switch the sport on the page

All on 2026-12-31. "Trial" is the real app on its own port and data folder, with two open pages, real clicks on the button and the real `claude`.

| Check | Result | How |
|---|---|---|
| G1 | Passed | `switchSport.test.ts`: with a terminal session, a running job, an open question and a result, four switches keep everything but the players the same, and the running job is the same process all the time. Trial: the same through three switches. |
| G2 | Passed | Test for the order (`BALLPARK_ROSTER`, then the page's choice, then the file). Trial: a restart shows football although the file says `brewers2026`, and baseball with `BALLPARK_ROSTER=brewers2026`. |
| G3 | Passed | Trial: both pages changed, 1 to 4 seconds after the click, with software drawing. |
| G4 | Passed | Trial: `ballpark.local.json` had the same text before and after. |
| G5 | Passed | Test: 401 without the page's token and with a job's own secret, 400 for an unknown sport. |
| G6 | Passed | Trial: a Research job was at work during the first switch and had its question open during the next two. It got its answer and finished with the right result. |

The owner approved it on 2026-12-31.
