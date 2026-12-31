# The players' body

Makes `player.bin` and the pictures `player-*.jpg` in `client/public/look/`, and the same for football (`football.bin`, `football-*.jpg`), from MakeHuman's public-domain (CC0) files.
You only need this to change how the players look.

1. `node fetch.mjs` downloads the source files (about 25 MB) into `source/`, which git ignores.
2. `node make.mjs` writes `player.bin` and four PNG files into `out/` (about 20 seconds). `node make.mjs football` writes the
   football players, `node make.mjs coach` the picture `coach.png` that turns the ballplayer into a football coach.
3. Save the PNG files as JPEG (quality 90) under the same names, and copy everything to `client/public/look/`.

| File | What it does |
|---|---|
| `makehuman.mjs` | reads MakeHuman's files and mixes a body for each look |
| `shape.mjs` | dresses it: jersey, pants, belt, socks, shoes, cap; finds the joints |
| `paint.mjs` | paints uniform, skin and hair from the 3D shape |
| `football.mjs` | the football outfit: shoulder pads, tight pants, helmet, colours, and where numbers and logo go; the coach's colours |
| `glove.mjs` | makes the glove |
| `make.mjs` | takes out triangles and packs everything |
