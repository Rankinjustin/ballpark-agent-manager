# Plan 04: A new look

Status: Step 1 follows from the approved [spec.md](spec.md). Step 2 gets its plan after the owner has seen the finished player.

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

## Testing

A script in a real browser with software drawing counts pictures and triangles, takes the four views, blocks the photos (E8) and
lists every request (E5). Small tests cover the list of photos and the length of a scoreboard line.
