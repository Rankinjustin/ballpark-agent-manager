# Spec 04: A new look

Status: Approved (2026-12-30): the park first, then the players

## In plain words

The ballpark gets a realistic look: light from a real sky, grass, clay, brick and concrete from photos, softer shadows and rounder
fans. The players follow in a second step. What the field shows and how the page works stay the same. The new look may not cost the
graphics card more than today's.

## What was tried first

A throwaway trial on 2026-12-30 changed the light, the ground, the stands and the shape of the fans, and nothing else.

- From the default view and from the field it looks like a different park, with the same buildings.
- Close up, the players are what looks fake: separate capsules and boxes on a real lawn.
- It drew 2.6 million triangles instead of 1.2 million. All of that is the rounder fans, so they need a simpler shape far away.

## The park (step 1)

- **Light:** a photographed sky as background and as light, one sun, shadows that aren't black.
- **Ground:** photographed grass and clay under the mowing pattern, worn edges, crisp chalk.
- **Buildings:** real brick and concrete, steel and glass that reflect the sky, seats that look like seats.
- **Fans:** rounder up close, simple far away.
- **Cleaner:** scoreboard text stays inside the board, on-deck circles and chalk have sharp edges.

## The players (step 2)

One smooth body with a uniform instead of separate parts, moved by the joints the drills use today, so the ball still meets the glove.
A picture of one finished player comes first; the owner decides on it before the rest is built.

## Limits

- **Graphics load:** per drawn picture no more triangles than today, and the shadows of the buildings, which never move, aren't drawn
  again each time. The page still stops drawing when nobody moves.
- **Nothing is fetched while the app runs.** Every photo and model is in the repo, at most 15 MB together.
- **Only public-domain (CC0) material**, listed with its source in the README.
- **No real faces, team logos or the park's name.** The players have real names, so their faces stay generic.
- **Status comes first:** status lights, name plates, bubbles, the line at the manager and the scoreboard are as easy to read as today.
- **What moves is true:** nothing new moves by itself (no waving fans, no drifting clouds).

## Acceptance checks

- [ ] E1. The owner compares before and after from four views and approves the park, then the player.
- [ ] E2. Triangles per picture are at or below today's in the same views, and the buildings' shadows are drawn once.
- [ ] E3. With everyone standing still, at most one picture in 5 seconds; with one working, about 30 a second.
- [ ] E4. The owner compares the graphics card's load in Task Manager, old and new, with players at work.
- [ ] E5. With the network off, the page looks the same. No request goes anywhere but `127.0.0.1`.
- [ ] E6. In every drill the ball meets the glove, the bat and the mitt as before.
- [ ] E7. All six status colours can be told apart from the default view, in sun and in shade. "Waiting" becomes orange; it was almost the yellow of "done".
- [ ] E8. A photo that can't be loaded leaves a plain surface, not a black one or an empty page.

## Not in this spec

- Night games, weather, sound, moving fans.
- Motion-captured animation. The drills keep their own.
- Effects over the whole picture, such as blur and glow. They cost the most on a laptop.

## Decided with the owner

1. The park is built and put live first. The players follow, after a picture of one finished player. (2026-12-30)
2. All players, coaches and the manager get the new body, and it goes live when it is checked. (2026-12-30)
