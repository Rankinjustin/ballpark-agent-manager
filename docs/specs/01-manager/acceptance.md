# Acceptance 01: The manager

Checked 2026-12-22 on Windows with Claude Code 2.1.356 and Sonnet for every agent. "Real" means real `claude` sessions
through the app's own routes, with a script standing in for the owner. "Test" means `server/test/team/team.test.ts`.

| Check | Result | How |
|---|---|---|
| A1 two-folder goal, two players at once | Pass | Real: accepted after 100 to 135 seconds |
| A2 nothing starts before approval | Pass | Test and real |
| A3 the manager answers what it knows | Pass | Real: it gave the default name without asking the owner |
| A4 an owner's decision is passed up; the other player goes on | Pass | Real: the other player worked while the question was open |
| A5 a failing check is sent back | Pass | Real: failed check, sent back once, then passed. Test: Safe is refused until it passes |
| A6 chat reply within 10 s, also during a check | Pass | Real: 1.4 seconds, with a check running |
| A7 no permissions, no other jobs | Pass | Test |
| A8 wakes with every player slot taken | Pass | Test, with a cap of two instead of six |
| A9 one editing job per folder | Pass | Test, including hand-started jobs |
| A10 manager killed, then resumed | Pass | Real: same goal, question still open. That open questions move to the owner is tested in the page logic |
| A11 server restart | Pass | Real: resumed and finished correctly afterwards |
| A12 Stop everyone leaves nothing running | Pass | Real: no agent processes left after 2.5 seconds |
| A13 the report separates checked from reported | Pass | Real, in every report; the server also adds which checks passed |
| A14 jobs wait for other jobs | Pass | Test |
| A15 the field shows the truth | Partly | Statuses, places, the manager's bubble and clicking him were checked in a headless browser with slow software drawing. Smooth movement on a real screen still needs the owner's eye |
| A16 existing jobs work without a manager | Pass | Existing tests, with fake agents |

A whole goal was also run by clicking through the page: goal, question, approval, report, accept.

**Not checked:** macOS and Linux, more than two real players at once, goals that run for hours, and a real run of the
Research, Review and Free task jobs after this change.

## After an independent review

Fixed, each with a test or a run in the page: research and review jobs could edit files in a folder another player held
(a real research player was refused both the Write tool and a shell redirect afterwards); owner messages the manager
hadn't handled when it died were lost; a waiting job could stay stuck after a resume; a check could hang on a background
program; accepted work could be pulled; jobs that never started couldn't be dropped; and a lineup that changed while the
owner was reading it could be approved in one click. Safe now also ends the player's process at once (existing tests).

All the real runs in the table were repeated after these fixes and passed.

Known limits, left as they are:

- The shell guard for research and review jobs is best effort, not a sandbox.
- A player that asks something after its turn ended shows as working until someone talks to it. Not seen with real agents.
- On Windows, a program that a check leaves in the background isn't killed.
- A job started in a folder above one of `readOnlyDirs` can edit inside it. That is the documented rule, but the manager
  now picks folders, so look at them when approving a lineup.
