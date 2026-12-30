# Acceptance 04: A new look

Checks from [spec.md](spec.md). Step 1, the park, on 2026-12-30: the built page in a real browser window with software drawing, on a
server with its own port and data folder, driven by a script.

| Check | Result | What was seen |
|---|---|---|
| E1 | The park: passed (2026-12-30). The players: open | The owner looked at the live park and approved it, and approved a picture of one finished player. Open: the owner's look at all of them on the live page. |
| E2 | Passed (2026-12-30) | Triangles per picture, shadows included, old and new: default view 1.69 and 1.01 million, from the field 1.54 and 0.33, the stands 1.50 and 0.27, close to a player 1.50 and 0.50. Shadows were drawn in 1 of 26 pictures (before: in all 33). Not measured: each spot of ground and wall now takes more work, because it reads several photos. E4 decides whether the whole is lighter. |
| E3 | Passed (2026-12-30) | Everyone standing still: 1 or 2 pictures in 6 seconds. One at work: 30 a second. |
| E4 | The park: passed (2026-12-30) | The owner called the look and the graphics card's load fine; no numbers were noted. To be repeated with the new players. |
| E5 | Passed (2026-12-30) | The page asked only its own server. Every photo is in the repo (test). |
| E6 | Passed (2026-12-30) | See step 2 below. |
| E7 | Passed (2026-12-30) | From the default view: working in sun and shade, testing at the cage, idle and waiting in the dugout, done in front of the manager, error (a stand-in job that crashed) by the dugout. Waiting and done were nearly the same yellow, also in the old look, so waiting is orange now; it is still clearly not the red of error. |
| E8 | Passed (2026-12-30) | With all photos blocked the park has plain colours and a plain sky, and everything works. |

The pictures, E2 and E8 were made again on Direct3D in software, the way a browser on Windows draws: the same look, no errors.

Also seen: after a simulated crash of the graphics driver the page reloads itself and is complete again.

## Step 2, the players, on 2026-12-30

The same way as step 1: the built page in a browser window, drawn in software on Direct3D.

- **E6.** Every drill, with its coaches, partners and receivers, was looked at as pictures of eight moments. A test goes through the
  throwing and catching drills: the glove and the throwing hand are exactly where the drill puts the ball. Another one goes through the
  batting drills: the bat's barrel is within 7 cm of the ball's middle at contact, and both hands stay on the handle. Before, the bat
  passed 25 to 60 cm beside the ball.
- **E2.** Triangles per picture, old look and now: default view 1.69 and 0.89 million, from the field 1.54 and 0.32, the stands 1.50 and
  0.27, close to a player 1.50 and 0.60. Fans are drawn in full up to 16 m now (8 m in step 1).
- **E3.** Everyone standing still: 1 or 2 pictures in 5 to 6 seconds. One at work: 30 a second.
- **E5.** Only the own server is asked. All pictures and shapes are in the repo, with their sources (test).
- **E7.** All six status colours again: working, testing, waiting, idle, done in line at the manager, error at the trainer's.
- **E8.** Without `player.bin` the figures are plain rounded shapes, without the pictures plain blue bodies. Clicking a player works in
  both cases, and nothing reports an error.
- **E4.** Open: the owner compares the graphics card's load with the new players.

One mistake was found on the real page and fixed: five of the 25 players had no body, because their look came out as a negative number.

## Tests

All four suites and the type check pass, after step 1 and after step 2. In step 1, when all of them ran at the same moment, one server
test (`terminals.test.ts`, a reply wakes the session) failed once on timing; by itself it passed 3 of 3 times, and it passed in step 2.
Nothing in the server was changed.
