# Plan 04: A new look

Status: Both steps are built (2026-12-30).

## In plain words

The buildings and the field keep their shapes. They get other light and other surfaces. Then the fans get two shapes, one for close
by and one for far away, and the shadows of the buildings are drawn once instead of with every picture.

## Design

1. **Photos** are files in `client/public/look/`. Each one only adds detail to a painted colour: the shader divides it by its own
   average. Until a photo is there, or when it can't be loaded, the plain colour shows.
2. **Ground.** The painted canvas becomes a map of what is where (clay, warning track, grass, mowing). The shader makes sharp, slightly
   ragged edges from it. Chalk lines and on-deck circles become thin shapes on the ground, so they stay sharp close up.
3. **Light.** The sky photo is the background, its high-contrast version is the light from all sides, and one sun gives the shadows.
   A plain sky light stands in when the photo is missing.
4. **Shadows.** The shadow map is drawn once, with everything that stands still. Figures get a soft spot under their feet: the sun is
   so high that their real shadow is hardly more.
5. **Fans and seats** are split into sections. A section out of view isn't drawn, and only one close to the camera gets the finer shape.
6. **A lost graphics driver.** Everything drawn once would be gone, so the page reloads itself when the browser gives the drawing area
   back.

## The players (step 2)

1. **Source.** The body, outfit, shoes and skin come from MakeHuman's public-domain (CC0) files. Scripts in `client/tools/player/` dress
   them and write `player.bin` (shapes), one picture per look (uniform, skin, hair) and one for the folds. Nobody needs the
   scripts to run the app.
2. **One skin over the drills' joints.** `applyPose` turns the same joints as before; new are only the ankles, so that a foot stays flat.
   The shoulders move from 0.29 to 0.20 m, where a real body has them, in the figure and in `handPoint` alike.
3. **Three looks** (athletic, lean, heavy; each with its own face and hair) times five skin tones. Faces belong to nobody.
4. **Two levels of detail** share one set of points: about 10,000 triangles close by, 2,000 far away.
5. **Bat.** The arms reach for the handle, with closed fists, instead of being posed next to it. The swing points at the place where the
   ball is at contact (`HIT`); before, it passed 25 to 60 cm beside it.
6. **Clicks** hit a simple invisible shape, not the skin.

## Testing

A script in a real browser with software drawing counts pictures and triangles, takes the four views, blocks the photos (E8) and
lists every request (E5). Small tests cover the list of photos and the length of a scoreboard line. For the players a test checks that
the body's joints are where the drills have theirs, that the bat meets the ball and that both hands stay on it; a script takes
pictures of every drill (E6).
