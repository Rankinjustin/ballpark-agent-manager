# Plan 05: Football

Status: Approved with the spec (2026-12-30)

## In plain words

First everything that is about baseball gets a name and one place where it is chosen. Then football is built beside it, in its own
folder, and the choice gets its second answer. The parts both sports use (figures, light, fans, cards, jobs) are not copied.

## Design

1. **Which sport.** Every roster belongs to a sport, so `roster` picks it. The server writes the sport into the page beside the token.
   A page that is still open reloads itself after a restart, because its token is refused, and so gets the new sport.
2. **One switch in the page.** `scene/sport.ts` says what a sport must answer: who works where, how a drill moves, where the ground is,
   where the camera starts, and the words. `scene/baseball.ts` answers for baseball, `scene/football/` for football. The buildings
   are chosen in `Ballpark.tsx`. Nothing else asks which sport it is.
3. **Shared movement.** What a body can do (joints, throwing arm, where a hand is) moves out of the baseball drills into `pose.ts`, and
   the shape of a scene (balls, helpers, frames) into `scene.ts`.
4. **Sessions survive the switch.** When the saved state is read, a session whose player isn't in the roster any more gets a free
   player. Jobs, cards and terminals hang on the session and not on the player, so they come along.
5. **Names inside the code stay** (`dugout`, `ask_manager`, `BALLPARK_PORT`): renaming them helps nobody and breaks settings.
6. **Football players** use the same skeleton, so that all the movement code works. The outfit is new: helmet, pads, jersey, pants.
   How outfits are chosen is decided when the first football player exists.

## Testing

- **Baseball didn't change (F1):** a script writes down every player's place, facing and movement in every drill as numbers, before and
  after each part of step 1. They must be the same to the last digit, and so must the pictures of all drills.
- **Switching (F2, F3):** a test starts the real server with a saved state of one roster and the other roster.
- **Football drills (F5):** the same kind of tests as in baseball: the ball is in the hands when it is caught, the foot meets it when it
  is kicked, sled and dummy are hit where they stand.
- **Load (F7):** the script from spec 04 counts triangles, still-page pictures and requests.
