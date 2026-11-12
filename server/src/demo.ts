import { fileURLToPath } from 'node:url';
import type { HookEvent } from '@bb/shared';

export interface DemoEvent { atMs: number; event: HookEvent }

const STAGGER_MS = 20_000;
const TICKETS = ['SHOP-12', 'SHOP-9', 'SHOP-15', 'APP-88', 'APP-56', 'APP-101', 'APP-77', 'SHOP-33'];
const VERBS = ['Work', 'Review', 'Fix', 'Test', 'Investigate'];
const CWDS = [
  'C:/Projects/storefront',
  'C:/Projects/storefront/api',
  'C:/Projects/mobile-app',
  'C:/Projects/brewersBallpark',
];
const TOOLS = ['Read', 'Grep', 'Edit', 'Bash', 'Agent', 'Read', 'Grep', 'Edit'];

// Small deterministic PRNG so a seed always produces the same script.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A deterministic script of hook events for `sessions` fake sessions, sorted by time. */
export function demoEvents(sessions: number, seed: number): DemoEvent[] {
  sessions = Number.isFinite(sessions) ? Math.max(1, Math.floor(sessions)) : 1;
  const rnd = mulberry32(seed);
  const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
  const out: DemoEvent[] = [];

  for (let i = 0; i < sessions; i++) {
    const session_id = `demo-${i + 1}`;
    const cwd = pick(CWDS);
    const add = (atMs: number, e: Omit<HookEvent, 'session_id' | 'cwd'>) =>
      out.push({ atMs, event: { ...e, session_id, cwd } });
    const tools = (from: number, count: number): number => {
      let t = from;
      for (let k = 0; k < count; k++) {
        t += int(2_000, 7_000);
        add(t, { hook_event_name: 'PreToolUse', tool_name: pick(TOOLS) });
      }
      return t;
    };

    let t = sessions > 1 ? Math.round((i * STAGGER_MS) / (sessions - 1)) + int(0, 800) : 0;
    t = Math.min(t, STAGGER_MS);
    add(t, { hook_event_name: 'SessionStart' });
    t += 1_000;
    add(t, { hook_event_name: 'UserPromptSubmit', prompt: `${pick(VERBS)} ${pick(TICKETS)}` });
    t = tools(t, int(5, 8));
    if (i === 0 || rnd() < 0.6) {
      t += int(2_000, 4_000);
      add(t, { hook_event_name: 'PreToolUse', tool_name: 'Bash' });
      t += 500;
      add(t, { hook_event_name: 'Notification', message: 'Claude needs your permission to use Bash' });
      t += int(8_000, 15_000);
      add(t, { hook_event_name: 'PostToolUse', tool_name: 'Bash' });
      t = tools(t, int(3, 5));
    }
    t += int(2_000, 4_000);
    add(t, { hook_event_name: 'Stop' });
    t += int(6_000, 12_000);
    add(t, { hook_event_name: 'UserPromptSubmit', prompt: `${pick(VERBS)} ${pick(TICKETS)}` });
    t = tools(t, int(5, 9));
    t += int(2_000, 4_000);
    add(t, { hook_event_name: 'Stop' });
    t += int(8_000, 14_000);
    add(t, { hook_event_name: 'SessionEnd' });
  }
  // Array.sort is stable, so same-time events keep per-session order.
  return out.sort((a, b) => a.atMs - b.atMs);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function run(): Promise<void> {
  const base = process.env.BALLPARK_URL ?? 'http://127.0.0.1:4410';
  const args = process.argv.slice(2);
  const loop = args.includes('--loop') || process.env.BALLPARK_DEMO_LOOP === '1';
  const sessions = Number(process.env.BALLPARK_DEMO_SESSIONS ?? 6);
  const seed = Number(process.env.BALLPARK_DEMO_SEED ?? 42);

  for (let cycle = 0; ; cycle++) {
    const script = demoEvents(sessions, seed + cycle);
    // Later cycles get their own ids so a finished session is not reused.
    const suffix = cycle === 0 ? '' : `-c${cycle}`;
    const startedAt = Date.now();
    console.log(`demo cycle ${cycle + 1}: ${script.length} events, ~${Math.round(script.at(-1)!.atMs / 1000)}s`);
    for (const { atMs, event } of script) {
      const wait = startedAt + atMs - Date.now();
      if (wait > 0) await sleep(wait);
      try {
        const res = await fetch(`${base}/hook`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...event, session_id: event.session_id + suffix }),
        });
        if (!res.ok) console.error(`hook rejected: ${res.status}`);
      } catch (e) {
        console.error(`server not reachable at ${base}: ${(e as Error).message}`);
        process.exit(1);
      }
    }
    if (!loop) break;
    await sleep(5_000);
  }
  console.log('demo finished');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  void run();
}
