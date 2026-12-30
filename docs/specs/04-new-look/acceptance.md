# Acceptance 04: A new look

Checks from [spec.md](spec.md). Step 1, the park, on 2026-12-30: the built page in a real browser window with software drawing, on a
server with its own port and data folder, driven by a script.

| Check | Result | What was seen |
|---|---|---|
| E1 | The park: passed (2026-12-30). The player: open | The owner looked at the live park and approved it. |
| E2 | Passed (2026-12-30) | Triangles per picture, shadows included, old and new: default view 1.69 and 1.01 million, from the field 1.54 and 0.33, the stands 1.50 and 0.27, close to a player 1.50 and 0.50. Shadows were drawn in 1 of 26 pictures (before: in all 33). Not measured: each spot of ground and wall now takes more work, because it reads several photos. E4 decides whether the whole is lighter. |
| E3 | Passed (2026-12-30) | Everyone standing still: 1 or 2 pictures in 6 seconds. One at work: 30 a second. |
| E4 | The park: passed (2026-12-30) | The owner called the look and the graphics card's load fine; no numbers were noted. To be repeated with the new players. |
| E5 | Passed (2026-12-30) | The page asked only its own server. Every photo is in the repo (test). |
| E6 | Open: step 2 | The drills and the figures' joints weren't changed. |
| E7 | Passed (2026-12-30) | From the default view: working in sun and shade, testing at the cage, idle and waiting in the dugout, done in front of the manager, error (a stand-in job that crashed) by the dugout. Waiting and done were nearly the same yellow, also in the old look, so waiting is orange now; it is still clearly not the red of error. |
| E8 | Passed (2026-12-30) | With all photos blocked the park has plain colours and a plain sky, and everything works. |

The pictures, E2 and E8 were made again on Direct3D in software, the way a browser on Windows draws: the same look, no errors.

Also seen: after a simulated crash of the graphics driver the page reloads itself and is complete again.

Tests: all four suites and the type check pass. When all of them ran at the same moment, one server test
(`terminals.test.ts`, a reply wakes the session) failed once on timing; by itself it passed 3 of 3 times. Nothing in the server was changed.
