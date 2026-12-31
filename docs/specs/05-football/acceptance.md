# Acceptance 05: Football

| Check | Result | How |
|---|---|---|
| F1 | Passed (2026-12-30) | 6,367 entries (place, facing, name and movement of every player in every drill, for both baseball rosters) are the same to the last digit before and after step 1. Pictures of 16 drills are the same to the pixel. In the running page: the same triangles in four views, all six status colours, cards, bubble and board. Only import lines changed in the client's tests. All 605 tests pass. |
| F2 | Passed (2026-12-31) | Test with the real server: baseball, restart with `packers2026`, and back. The page gets the sport, and the open session gets a player of the new team each time. |
| F3 | Passed (2026-12-31) | Real server, switched from `brewers2026` to `packers2026` and back, with a working and an idle terminal session, a finished job and a running job (a stand-in for `claude`). All four were there each time, with a player of the right team, and the result card kept its text. The running job showed as broken, as after every restart, and Resume finished it in football. Also a test with a saved state. |
| F4 | Passed (2026-12-31) | The owner approved the pictures of the stadium (2026-12-30), the player and the whole (both 2026-12-31), with the sentence about football in the constitution. |
| F5 | Passed (2026-12-31) | `footballDrills.test.ts`: in every drill the ball is in the hands or at the foot at the moment it is caught, thrown, snapped or kicked, and sled and dummies are hit where they stand. It found a kicker whose foot was 31 cm beside the ball; that is fixed. Film strips of all 15 drills looked at. |
| F6 | Passed (2026-12-31) | One player in each state, default view, 1920 x 1080, judged at real size: all six can be told apart. Two changes were needed. An idle light over the grass looked green like a working one, because it was added to the color behind it; it now covers it, in baseball too. And in football the lights are drawn bigger from far away, because the camera is farther off. |
| F7 | Passed (2026-12-31) | Both sports with 29 agents, the same kinds of view, triangles football / baseball: start 578,065 / 909,601, close to the field 770,080 / 994,055, close to the fans 769,843 / 945,749, from a corner 669,145 / 748,765. Draw calls at the start 423 / 544, textures 108 / 102. When nobody moves, 2 pictures in 8 s in both. Every file comes from the app itself. `client/public/look` is 13 MB of at most 15. Measured with software drawing, not on a graphics card. |
| F8 | Passed (2026-12-31) | `footballDrills.test.ts` reads every sentence of the page and all football names. The messages of the server take their words from the same list (`WORDS`), with tests for the job instructions and the page title. A page opened from a link on another site first showed baseball, because it got no sport; now it does. A search through the server, the hooks and the tools found two more, now neutral. Kept on purpose: the GitHub label `ballpark`, branch names `ballpark/...`, and names of files and settings. |

With the real `claude` (2026-12-31): a Research job in football asked which of two labels was meant, got the answer from the page, finished with the right
result, and said it was "a player at Lambeau Field".

Baseball after step 4: the 6,367 entries of F1 are still the same to the last digit. Only the idle light looks different (F6).
