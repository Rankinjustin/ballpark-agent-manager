### Task F3: Portability, `npm start`, and the "how it works" README
**Files:** `server/src/jobs/*`, `server/src/installHook.ts`, `server/src/cli/hook.ts`, `hooks/readonly-guard.mjs`,
`server/src/index.ts`, `server/src/app.ts` (static serving), new `ballpark.local.example.json`,
`server/src/config.ts`, root `package.json`, `README.md`, `docs/how-it-works.md`. Starts after F1 and Task 5.

1. **No machine-specific paths in code.** Remove every hard-coded user-folder or project path from runtime code; derive
   the app root from `import.meta.url`. Machine specifics (read-only folders, protected folders, extra deny rules)
   move to an optional config: `ballpark.local.json` at the app root (git-ignored; `ballpark.local.example.json`
   shipped) with `{ "readOnlyDirs": [...], "protectedDirs": [...], "extraDeny": [...], "defaultCwd": "..." }`.
   Defaults with no config: no protected paths beyond the app's own `data/`, default job folder = the user's home
   directory. Any personal preset lives only in the git-ignored local file.
2. **Cross-platform.** Process-tree kill and orphan check work on macOS/Linux (`process.kill(-pid)` with
   `detached` spawn groups; `ps -o lstart=,command= -p <pid>`), keep the Windows path (`taskkill`, PowerShell
   lookup). Permission-rule path forms for POSIX (`//abs/path`). Node scripts only in npm scripts (no `cmd`/PS-only
   syntax). Tests that are OS-specific use `skipIf` with a comment.
3. **Any project, any user.** The hook is installed in the user-level `~/.claude/settings.json`, so every Claude Code
   session on the machine shows up, in any folder or language — document this. `npm run setup` = install deps,
   build `mcp`, install the hook. `npm start` = build the client and serve it from the server on one port
   (token injected server-side), so users don't need the Vite dev server. `npm run dev` stays for development.
4. **README.md** (rewrite, plain language) + `docs/how-it-works.md` (detail): what it is; quick start for a new
   user (Node ≥ 22, Claude Code installed and logged in, `npm run setup`, `npm start`, open the page); how the app
   learns what agents do — a diagram and step-by-step: Claude Code fires hook events → the tiny hook script posts
   the JSON to `127.0.0.1:4410/hook` in the background → the server's reducer turns events into players, statuses,
   goal sentences, subagent helpers → WebSocket → the 3D page; what data is read (event names, tool names, short
   tool inputs, prompts' first words, cwd/branch), redaction, nothing leaves the machine; manager mode — the app
   starts `claude -p` with stream-json, the ballpark MCP tools (`ask_manager`, `submit_plan`, `report_step`,
   `permission`) carry questions to the dugout, per-job secrets; config file; uninstall (`npm run hook:uninstall`);
   troubleshooting (no players → is the hook installed / server running; subagents → re-run `hook:install`).
## Global Constraints
- All Plan 1 and Plan 2 Global Constraints still hold (localhost only; the hook never slows or breaks a session;
  per-start token; per-job secrets; no logos/photos).
- **Interface contract shared by F1 and F2:** `Assignment` gains `goal?: string` — one human sentence about the
  session's long-running purpose, e.g. `"Researching cartTotals.ts for ABC-123"`, ≤ 90 chars, already redacted.
  Status `testing` (already in `PlayerStatus`) is now produced by the server (F1). The client shows
  `goal ?? lastActivity` as the main status line.

---
