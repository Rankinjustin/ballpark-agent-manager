# Plan 06: Switch the sport on the page

Status: Approved with the spec (2026-12-31)

- **A new team for everyone** exists already: `loadState` in `persist.ts` gives players of another roster to the saved sessions at a start.
  That part becomes a function, and the switch uses it on the running state.
- **Server:** `POST /api/sport` changes roster and sport, saves the choice in a small file of its own (`data/roster`), and sends the new state to every
  page. Jobs and terminal messages ask for the sport when they need it, instead of getting it once at the start.
- **Page:** the state says which sport is on. A page that was loaded for the other one loads again. The button is one line beside the two
  that are there.
