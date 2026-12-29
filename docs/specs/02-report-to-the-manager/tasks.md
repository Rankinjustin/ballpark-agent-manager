# Tasks 02: Players report to the manager

Status: Approved (2026-12-29). Follows [plan.md](plan.md). One task at a time, in order. Each ends with
`npm test` and `npm run typecheck` passing and one local commit on a new `rework` branch, in its own folder. Nothing is pushed until
the owner asks.

- [x] **1. Take out the AI manager.** Constitution, server, tools and panel. Saved goals and the old setting are ignored.
      *Done when:* an old saved state loads, hand-started jobs still work, and a search finds nothing of it. (C14)
- [x] **2. Cards for app jobs.** Requests, results, Reply, Dismiss, Call back, waiting for helpers, saving and loading.
      *Done when:* tests cover the round trip, a result held back for a helper, and a restart. (C2, part of C1, C3, C13)
- [x] **3. The hooks and their routes.** Final replies, the two waiting hooks, message queue, installer.
      *Done when:* tests with the real hook files show: headless runs and a stopped app aren't delayed, a waiting hook ends with its
      session, no message is lost, and install and uninstall leave other hooks alone. (part of C6, C7, C8, C9, C11, C16)
- [x] **4. First real terminal run,** before building the page.
      *Done when:* C4 to C10 are recorded with real sessions, including a reply after an hour. Problems are fixed here.
- [x] **5. The left side and the line.** Cards, the job form on the manager, players lining up in front of him, no umpire.
      *Done when:* a job and a terminal session can be run from the page alone. (C1, C11, C15)
- [x] **6. Player page.** Conversation, files changed, helpers, message box, messages left, hand-over.
      *Done when:* a session goes terminal to app and back from the page. (C10)
- [x] **7. Projects and copies.** Add a project, check and setup commands, own copy, Save to branch, list by project.
      *Done when:* two editing jobs run side by side in one project and the real folder is unchanged. (C12)
- [ ] **8. Start at login** on Windows, off by default. Built and tried by hand; the box waits for a real sign-in after task 10.
      *Done when:* the app is running after signing in, with no window, and turning it off removes it. (C17)
- [x] **9. Full check and docs.** README, `CLAUDE.md`, `docs/`, a fresh clone, and every check recorded in `acceptance.md`.
      *Done when:* C1 to C17 are recorded, with anything unverified said plainly.
- [ ] **10. Switch over, with the owner's OK.** Switched on 2026-12-29, before task 9, at the owner's request; the owner's own look is open.
      Bring it to the normal folder, reinstall the hook, restart the app and the terminals.
      *Done when:* the owner has used it on a real terminal session and looked at the field.
