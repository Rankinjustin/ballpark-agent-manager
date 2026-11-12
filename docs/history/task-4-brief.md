### Task 4: Ballpark MCP server and dugout HTTP routes

**Files:**
- Create: `mcp/package.json`, `mcp/src/index.ts`, `mcp/test/mcp.test.ts`, `server/src/jobs/dugout.ts`,
  `server/test/jobs/dugout.test.ts`
- Modify: `server/src/app.ts` (routes), root `package.json` (workspace `mcp`)

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - **Server routes** (all need the token):
    - `POST /api/jobs` with `{playerId, play, task, cwd}` → `Job` (409 at the limit);
    - `POST /api/jobs/:id/talk {text}`;
    - `POST /api/jobs/:id/pull`, `/resume`, `/safe`;
    - `POST /api/jobs/:id/out {feedback}`;
    - `POST /api/jobs/:id/dugout/:itemId/answer {answer}`.
  - **MCP-facing routes** (token too):
    - `POST /api/mcp/:jobId/ask {kind, text}` returns `{itemId}`;
    - `GET /api/mcp/:jobId/wait/:itemId` long-polls up to 25 s and returns `{answer}` or `{pending:true}`;
    - `POST /api/mcp/:jobId/step {step}`.
  - **MCP tools** (server name `ballpark`):
    - `ask_manager({question})` returns the answer text;
    - `submit_plan({plan})` returns `"approved"` or the feedback text;
    - `report_step({step})` returns `"ok"`;
    - `permission({tool_name, input})` returns the permission-prompt result
      `{"behavior":"allow","updatedInput":input}` or `{"behavior":"deny","message":...}`. It's asked in the dugout
      as kind `permission` with the tool and a short input summary, and the user answers allow or deny.
  - The tools loop on `wait` until they get an answer, so they survive long waits and server restarts. A `pulled` job
    answers `{answer: "__stopped__"}`, and the tool then returns "Job stopped by the manager." (deny for
    `permission`).
- `mcp.json` for a job is `{ "mcpServers": { "ballpark": { "command": "node", "args":
  ["<abs>/mcp/dist/index.js"] } } }`. The env passes through from the parent. Build `mcp` with `tsc` to `dist`; the
  root `postinstall`/`build` builds it.

- [ ] **Step 1: Failing tests:**
  - dugout: `ask creates an open item and moves the job to dugout`,
  - `wait returns pending then the answer after answer route`,
  - `answer persists across a server restart (reload from disk)`,
  - `pull releases waiters with __stopped__`.
  - MCP (spawn the built server over stdio with a fake app on a test port):
    - `ask_manager returns the answer`,
    - `permission maps allow and deny to the prompt-tool JSON`,
    - `submit_plan returns approved`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.

