# Tasks 01: The manager

Status: Approved (2026-12-22). Follows [plan.md](plan.md). One task at a time, in order. Each ends with `npm test` and
`npm run typecheck` passing and one local commit on the `manager` branch. Nothing is pushed until the owner asks.

- [x] **1. Make the field tell the truth.** A player leaves "testing" when its tests end. A message to a finished player
      puts it back to working. Safe is refused mid-turn. The ballpark's own tools never ask for permission.
      *Done when:* tests reproduce both field bugs from the trial and pass. (part of A15)
- [x] **2. Goal and lineup state.** Types, reducer, saving and loading.
      *Done when:* a goal survives a server restart in a test. (part of A11)
- [x] **3. The rules.** Approved lineup, waiting jobs, folder conflicts, cap, per-goal limits.
      *Done when:* each refusal is tested through the real routes. (A2, A9, A14)
- [x] **4. The manager's session.** The manager role in the job runner, its secret, its model setting, resume.
      *Done when:* the fake manager starts, dies and resumes on the same goal, and wakes with six players waiting. (A8)
- [x] **5. The manager's tools and new wording.** The second MCP server, "owner" and "manager" used correctly
      everywhere, and the three plan answers.
      *Done when:* the manager is refused on permissions and on other jobs, in a test. (A7)
- [x] **6. Messages and routing.** Waking the manager, sending items to the right person, handing them to the owner when
      the manager breaks.
      *Done when:* a full goal runs with fake agents, from request to accepted.
- [x] **7. Checks.** Run the approved command, report the result, block Safe on a failed or missing check.
      *Done when:* a failing check stops Safe in a test. (part of A5)
- [x] **8. First real run.** Two players and the real `claude`, through the routes, before building the page.
      *Done when:* A1, A3, A4, A5, A6 and A13 are recorded. Problems are fixed here, not after the page is built.
- [x] **9. The panel.** Goal box, chat, lineup, owner's items, report, Stop everyone.
      *Done when:* a goal can be run start to finish from the page.
- [x] **10. The manager on the field.** Click to open the panel, and a speech bubble when the owner is needed.
      *Done when:* A15 is checked by eye in a real browser. (Done headless; the owner's look on a real screen is open.)
- [x] **11. Full check and docs.** Every acceptance item recorded in `acceptance.md`, including a crash (A10), a
      restart (A11), Stop everyone (A12) and the existing jobs (A16). Update `README.md`, `CLAUDE.md`,
      `docs/design.md`, `docs/NEXT.md` and `docs/how-it-works.md`.
      *Done when:* A1 to A16 are recorded, with anything unverified said plainly.
