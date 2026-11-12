# SDD ledger — plan: docs/plan2.md

Spec: docs/design.md. Not a git repo (no commits). Review packages via snapshot diffs. The review files themselves are not kept in the repo; git history replaces them.

## Pre-flight scan
| Pair / task | Produces vs consumes | Finding |
|---|---|---|
| T1 → T4,T5 | token, checkToken, apiFetch | consistent |
| T2 → T3,T4,T5 | Job, JobEvent, applyJobEvent, DugoutItem | consistent names |
| T3 → T4 | JobManager.pull releases MCP waiters | T3 says pull "release pending MCP waits" but waiters live in T4 dugout.ts — Ruling 1 |
| T4 → T5 | routes /api/jobs..., answer route | consistent |
| T2 | hook adds ballpark_job | hook (Plan 1 file) modified; Plan 1 hook constraints still apply |
| T5 | modifies layout.ts / Ballpark.tsx | conflicts with parallel Miller Park restyle (Stadium/Field files) — Ruling 2 |
| each | tests vs code | agree |

## Rulings
- Ruling 1: T3 JobManager.pull emits `pulled`; releasing MCP waiters is T4's dugout module reacting to `pulled` (dugout subscribes) — keeps T3 independent — cost if wrong: one call site.
- Ruling 2: Miller Park restyle (user request 16:01) runs in parallel with T1–T4 as task "MP", restricted to client/src/scene/{Stadium,Field,textures,Facilities}.tsx/.ts (+ new scene files) and screenshots; must finish before T5 (which edits layout.ts/Ballpark.tsx) — cost if wrong: merge conflict in client scene.
- Ruling 3: Stadium is styled after Miller Park architecture (fan roof, arches, green seats, outfield windows, LF slide/chalet, dimensions); no team logos and no park/sponsor name text — Plan 1 likeness constraint — cost if wrong: text can be added locally later.

## Progress
- Task 1: review Not approved — Vite cors default lets other localhost apps read injected token; /@fs may serve data/token; /api prefix match gap
- Task 1: fix round 1/5 (3 addressed — verified by implementer against a throwaway Vite on 5199: foreign Origin gets no ACAO, /@fs data/token 403; controller accepted inline, config-only change)
- Task 1: complete (server 57/57)
- User feedback 16:05: (a) only one player for 3 subagents — subagents should be separate players; (b) drills read as "just moving" — need ball/partner/glove actions
- Ruling 4: fold subagent-players into Task 2 (same files: types/state/hook) once hook field facts are confirmed; drill-animation rework runs now in parallel as task "DR" restricted to client/src/scene/{drillMotion.ts,PlayerFigure.tsx} + new scene files (not Stadium/Field/textures/Facilities = MP, not layout.ts unless only adding anchors) — cost if wrong: small merge
- Ruling 5: Task 2 also adds subagent players — hook inputs carry agent_id/agent_type inside subagents (docs: code.claude.com/docs/en/hooks); add SubagentStart/SubagentStop to HOOK_EVENTS; child assignment keyed session_id+agent_id, linked to parent, freed on SubagentStop; hook entries get "async": true (documented) so they never block tools — requires re-running hook:install (user approved install 15:42; same hook, more events) — cost if wrong: uninstall restores
- Task 2: review Approved-conditional — fix: secret redaction in describeActivity; ghost child after reordered async events (tombstones); job creation drops evicted watch session; SubagentStop for unknown session seats a parent
- Task 2: minor (deferred to Task 3): job process dying without `died` → need watchdog/24h TTL for starting/running manager players
- Task 2: fix round 1/5 (4 addressed); fix round 2 in progress (hyphenated flag redaction)
- Task 2: note — API must call isPlayerFree before spawning and answer 409 (carry into Task 4 routes)
- Hook re-install blocked by auto-mode classifier (self-modification) — asked user to run `! npm --prefix ... run hook:install`
- Task 2: fix round 2/5 (1 addressed — controller verified inline: activity tests pass, 4 new flag tests present)
- Task 2: complete (shared 23, server 86)
- Task 3: implementer DONE (server 115/115); doc departures: deny paths use //c/... form; Write/NotebookEdit path rules never match (Edit covers all)
- Task 3: review Approved-conditional — Important: env leak (CLAUDECODE etc.), orphaned claude processes on server restart, read-only under extensions bypassable via Bash in auto mode; Minor: limit via talk/out from umpire, result not redacted, plain-text questions end turn, spawn-throw cleanup
- Ruling 6: jobs whose cwd is under a read-only work folder (now `readOnlyDirs` in ballpark.local.json) run with --permission-mode default (not auto) + a job-level PreToolUse guard hook blocking write-ish shell commands; permission prompts then flow to the dugout (Task 4 tool) — spec: no edits to live checkout in Plan 2 — cost if wrong: more dugout prompts for read-only jobs
- MP (Miller Park restyle): complete — controller reviewed screenshots (overview, aerial: fan roof, green seats, glass outfield wall, LF slide/chalet, 344/371/400/374/345); client 12/12, build ok; perf +1.5% tris; code review deferred to Plan 2 final review (visual task, user is judge)
- MP: deferred → Task 5: move home bullpen behind the left-center wall (layout.ts change in mp-report.md); client/test/panel.test.ts fixtures need `jobs: []` (typecheck); removed glove emblem (looked like the team logo); roof open/closed only via ?roof=closed
- Task 3: fix round 1/5 (7 addressed, 2 new Important: orphan killer pid-reuse can kill user's own claude.exe; readonly guard fails open)
- Task 3: fix round 2/5 ((a) addressed; (b) new Important: quote-aware > check lets bash -c "... > f" / $(...) through)
- Task 3: fix round 3/5 (guard regression addressed — controller verified inline: bash -c redirect, $(…), >&2.txt, GIT.EXE add, garbage input all exit 2; git log / rg / ls exit 0; server 229/229)
- Ruling 7: stop tightening the regex guard here — primary protection for extensions jobs is --permission-mode default (prompts go to the dugout); the guard is defence in depth and deliberately over-blocks some reads (git tag -l, git config --get, $(…)) — cost if wrong: occasional extra dugout prompt or a blocked harmless read
- Task 3: complete (server 229/229; killAllSync must be wired to process exit/signals in Task 4)
- Task 4: review Approved-conditional — Important: MCP can't survive restart (token rotates); job env carries the global token so a player could approve its own permission prompt / steer other jobs
- Ruling 8: restart = jobs die → Resume (option a): MCP treats 401 as __stopped__; tool descriptions drop "survives restart" — consistent with killAllSync — cost if wrong: the user resumes jobs after a server restart
- Ruling 9: per-job secret (fix now): global token removed from job env; each job gets its own random secret accepted ONLY on /api/mcp/<own id>/*; manager/UI routes reject it — spec: permission prompts must be the user's call — cost if wrong: none
- Task 4: minor folded into fix: cwd must be absolute, non-UNC, resolved; open dugout items answered __stopped__ when the job dies. Parked: ask idempotency (rare, crash also kills job)
- DR (drill animations + labels): complete — controller reviewed screenshots (balls in flight w/ trails, fungo coaches, hover label "Fly ball practice · Editing state.ts"); client 32/32, typecheck all ok, build ok; code review deferred to Plan 2 final review
- DR: minor (deferred): crowding at home plate (≤6 coaches) / first base (≤4 receivers); tee ball static; helper sync by name; far balls drawn large; real-GPU fps unmeasured; hover tooltip can overlap the bottom legend
- Task 4: fix round 1/5 (4 addressed, 0 new) — complete (server 241, mcp 9)
- Ruling 10: fold into Task 5 — job settings deny Read/Edit of the ballpark data dir (data/token, other jobs' job.json) — closes the remaining credential-read path — cost if wrong: none
- 2026-11-03 09:21 PAUSED by user (usage). Task 5 implementer stopped mid-work (last status 'Final verification run'); resume via new dispatch reading task-5-report.md if present + on-disk state
- 2026-11-03 15:45 RESUMED. User feedback → docs/plan2b-feedback.md (F1 server picks/roster/testing/goal; F2 field+goal display; F3 portability+README)
- Ruling 11: order — T5 resumes (finish verification, no new real jobs) ∥ F1 now; T5 review → F2; F1+T5 done → F3 — F2 shares client files with T5, F3 shares app.ts/jobFiles with F1/T5 — cost if wrong: idle time
- Ruling 12: "dugout" for throwing area = our home dugout on the first-base side (matches user "right field closest to the dugout") — cost if wrong: mirror the zone
- Task 5: implementer DONE (shared 23, server 242, mcp 9, client 51); E2E research+free both safe, no real-CLI fixes needed; bullpen moved to r=124.5 θ=0.37; concerns: Doing-now '—' for manager jobs (tagged events not reaching job player?), Allow/Deny/Talk/Pull/Out/Resume not live-tested
- Task 5: review Approved-conditional — Important: job hook events posted to BALLPARK_URL base (no /hook) → dropped; breaks Doing-now + helper players for manager jobs (Task 3 origin)
- F1: review Not approved — 's'-stripping regex; Windows backslash basenames; goalMemo (prompt text) broadcast to clients; persist shape check; PostToolUseFailure; ticket stop-list
- Task 5: fix round 1/5 (hook URL addressed — controller verified inline: hook builds base+/hook, hook tests 5/5; DrillScene re-indent; folder screenshot ok) — complete
- F1: fix round 1/5 (8 addressed — controller verified inline: \s+ regex, [/\x5c] splits, clientState strips goalMemo on /state+WS (live check: not leaked); shared 80, server 275) — complete
- F1: minor (folded into F3): Assignment.label = raw prompt slice(0,80) not passed through redact() (Plan 1 behaviour) — redact it
- Server (tsx watch) had died mid-edit at ~16:03; controller restarted `npm run dev -w server`
- F3: implementer DONE (shared 81, server 287, mcp 9, client 59); git grep clean; concerns: POSIX kill untested
- 2026-11-04 09:36 STOPPED by user. F3 built (436 tests), its review stopped before reporting → re-run review. F2 stopped mid-work (last: 'Now Nameplate, HoverTip, SidePanel') → resume via SendMessage. Then final review, then tell the peer session to run publish check.
- 2026-11-05 16:55 RESUMED by user. F2 found complete on disk (rulebook on-deck 5 ft circles 37 ft each side/10 ft back, coach's boxes 20x10 ft 15 ft off the line ending at the base; right-field throwing area, long toss 56 m; BP-only shagging via drillsFor(p,{bpActive}); goal ?? lastActivity in nameplate/hover/side panel GOAL row/scoreboard). Tests shared 81, server 287, mcp 9, client 59 = 436; typecheck clean. (User declined re-dispatching an agent; controller verified inline.)
- F3 review (controller inline): static serving traversal-safe (decode, dot-segments, root/dataDir checks, Host/Origin guard); POSIX kill = process-group SIGKILL + start-time/cmdline check (reads correct, untested off Windows); README commands match package.json. Fix: hook:install refuses app paths containing " $ ` % (shell quoting). Open: docs/screenshots/f2-*.png (untracked) and older drill screenshots show real ticket/file names → exclude or retake before publish. The peer session no longer running → publish check handed back to the user.
