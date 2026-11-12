### Task 5: Client: hand out a job, dugout conversation, umpire, trainer's room

**Files:**
- Create: `client/src/ui/JobForm.tsx`, `client/src/ui/DugoutPanel.tsx`, `client/src/ui/UmpirePanel.tsx`,
  `client/src/ui/jobView.ts`, `client/test/jobView.test.ts`, `client/src/scene/Umpire.tsx`,
  `client/src/scene/Manager.tsx`
- Modify: `client/src/ui/SidePanel.tsx`, `client/src/scene/layout.ts`, `client/src/scene/Ballpark.tsx`

**Behaviour (decided):**
- **Selecting an idle player** in the dugout shows **"Hand him a job"** in the side panel:
  - play picker (Research / Review / Free task),
  - task text,
  - working folder (default your home directory),
  - Start (POST `/api/jobs`); a 409 shows "Bullpen's full".
- **A manager job's player** shows the play, current step, the live feed (last 50 lines, auto-scroll), **Talk** (text
  box) and **Pull the player** (with confirm).
- **Dugout:**
  - A player with open dugout items stands next to the **manager figure** with a speech bubble.
  - His side panel lists the items:
    - questions get an answer box,
    - plans get Approve and Send feedback,
    - permissions get Allow and Deny.
  - The HUD shows a count of open dugout items. Clicking it flies to the dugout.
- **Umpire:**
  - A finished job's player walks to the **umpire figure** behind home plate.
  - The panel shows the final report, a **Safe** button (accept) and **Out** with a feedback box (send back).
- **Trainer's room:** players in phase `trainer` stand in `ZONES.trainer` with a red light. The panel shows the
  error and a **Resume** button.
- **Pure helpers** in `jobView.ts`: `jobActions(job): Array<'talk'|'pull'|'answer'|'safe'|'out'|'resume'>` and
  `openDugoutCount(state): number`. Components stay thin.

- [ ] **Step 1: Failing tests** (`jobView`):
  - `running → talk, pull`,
  - `dugout → answer, pull`,
  - `umpire → safe, out`,
  - `trainer → resume, pull`,
  - `openDugoutCount counts unanswered items across jobs`.
  - layout: `umpire anchor behind home plate`, `trainer players in trainer zone`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS, and typecheck and
  build are clean.
- [ ] **Step 5: End-to-end with a REAL session.** It runs on the user's login and uses a little usage. Start
  `npm run dev` and hand a player a **Research** job in a scratch folder:
  "List the files in hooks/ and say what the hook does, then call ask_manager to ask whether to also summarise
  server/; finish after the answer." Screenshot:
  - the player drilling,
  - the dugout question,
  - (after answering) the umpire panel with the report.

  LOOK at each. Then press Safe and confirm the player returns to the dugout. Also run a Free task in a temp folder
  that writes a file: it must stop for `submit_plan` in the dugout first.

---

## Design coverage

| Spec | Where |
|---|---|
| §4.2 manager mode | Tasks 3–5 |
| §6 plays (Research, Review, Free) | Task 3 `plays.ts`. The Work-a-ticket play is Plan 3 (needs branches and the cage). |
| §6 dugout plan OK and questions | Tasks 4–5 (`submit_plan`, `ask_manager`) |
| §6 no "done" without proof | Plan 3 (tests); Plan 2 prompts require an "unverified" section |
| §6 talk, pull, trainer's room, limit 6, permissions, hard blocks | Tasks 3–5, Global Constraints |
| §5 manager and umpire figures | Task 5 |
| §10 MCP tool server | Task 4 |
| Final-review Ruling 11 (token) | Task 1 |
