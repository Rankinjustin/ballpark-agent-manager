### Task F2: Client — field layout and drills, goal display
**Files:** `client/src/scene/layout.ts`, `client/src/scene/DrillScene.tsx`, `client/src/scene/drillMotion.ts`,
`client/src/scene/Field.tsx`, `shared/src/drills.ts`, `client/src/scene/PlayerFigure.tsx`, `client/src/ui/SidePanel.tsx`,
`client/src/scene/scoreboardLines.ts`, tests. Starts after Plan 2 Task 5 is reviewed.

1. **Throwing area.** Long toss, partner catch and pitcher stretching happen in **right field near our dugout**
   (first-base side), not left field. Long toss pairs spread farther apart (target ≈ 55–70 m between partners,
   staying inside the right-field grass and clear of the warning track).
2. **Pitchers shag fly balls only during BP**, i.e. while at least one hitter is `testing` at the turtle. Otherwise
   `shagFlies` is not in a pitcher's drill rotation (`drillsFor(p, { bpActive })`). Test both.
3. **On-deck circles and coaches' boxes**: place them per the Official Baseball Rules field diagram (research the
   exact offsets: on-deck circle size and position relative to home plate and the dugouts; coaches' box size and
   distance from the foul lines/bases). Layout tests assert the documented numbers (convert feet → our metres).
4. **Goal display.** Main status line = `goal ?? lastActivity` in the nameplate, hover tooltip, side panel (new
   top row "GOAL"; keep DRILL and DOING NOW) and scoreboard rows. `testing` players show "Testing ..." text and go
   to the turtle/bullpen as before.

## Global Constraints
- All Plan 1 and Plan 2 Global Constraints still hold (localhost only; the hook never slows or breaks a session;
  per-start token; per-job secrets; no logos/photos).
- **Interface contract shared by F1 and F2:** `Assignment` gains `goal?: string` — one human sentence about the
  session's long-running purpose, e.g. `"Researching cartTotals.ts for ABC-123"`, ≤ 90 chars, already redacted.
  Status `testing` (already in `PlayerStatus`) is now produced by the server (F1). The client shows
  `goal ?? lastActivity` as the main status line.

---
