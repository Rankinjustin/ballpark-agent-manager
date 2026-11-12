### Task 1: Per-start token and job API skeleton

**Files:**
- Modify: `server/src/app.ts`, `server/src/index.ts`, `client/vite.config.ts`, `client/src/store.ts`
- Create: `server/src/token.ts`, `server/test/token.test.ts`

**Interfaces (Produces):**
- `createToken(dataDir: string): string` (writes `data/token`, 32 random hex bytes) and
  `checkToken(req: IncomingMessage, token: string): boolean`.
- `/api/*` routes return 401 without a valid `X-Ballpark-Token`.
- The client's `apiFetch(path: string, init?: RequestInit): Promise<Response>` adds the header. It reads the token
  from `window.__BALLPARK_TOKEN__`, which the Vite plugin injects via `transformIndexHtml` from `../data/token`.

- [ ] **Step 1: Failing tests:**
  - `POST /api/jobs without token → 401`,
  - `with wrong token → 401`,
  - `with token → not 401` (the route can be a 501 stub for now),
  - `token file rewritten each start` (two `createServer` calls give different tokens),
  - `/hook and /state still work without a token` (the Plan 1 feed is unchanged).
- [ ] **Step 2: Run** `npm test -w server`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS,
  and `npm run typecheck` is clean.

