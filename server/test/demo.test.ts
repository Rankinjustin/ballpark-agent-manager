import { describe, it, expect } from 'vitest';
import { demoEvents } from '../src/demo';

describe('demoEvents', () => {
  it('is deterministic for a seed', () => {
    expect(demoEvents(6, 42)).toEqual(demoEvents(6, 42));
    expect(demoEvents(6, 42)).not.toEqual(demoEvents(6, 43));
  });

  it('every demo session starts with SessionStart and ends with SessionEnd', () => {
    const evs = demoEvents(6, 7);
    const ids = new Set(evs.map((e) => e.event.session_id));
    expect(ids.size).toBe(6);
    for (const id of ids) {
      expect(id.startsWith('demo-')).toBe(true);
      const mine = evs.filter((e) => e.event.session_id === id);
      expect(mine[0]!.event.hook_event_name).toBe('SessionStart');
      expect(mine.at(-1)!.event.hook_event_name).toBe('SessionEnd');
    }
    for (let i = 1; i < evs.length; i++) expect(evs[i]!.atMs).toBeGreaterThanOrEqual(evs[i - 1]!.atMs);
  });

  it('includes at least one Notification, later followed by more activity', () => {
    const evs = demoEvents(4, 1);
    const n = evs.findIndex((e) => e.event.hook_event_name === 'Notification');
    expect(n).toBeGreaterThanOrEqual(0);
    const sid = evs[n]!.event.session_id;
    expect(evs.slice(n + 1).some((e) => e.event.session_id === sid && e.event.hook_event_name !== 'SessionEnd')).toBe(true);
  });

  it('runs a few minutes with a mix of tools', () => {
    const evs = demoEvents(6, 42);
    expect(evs.at(-1)!.atMs).toBeGreaterThan(100_000);
    expect(evs.at(-1)!.atMs).toBeLessThan(200_000);
    const tools = new Set(evs.map((e) => e.event.tool_name).filter(Boolean));
    expect(tools.size).toBeGreaterThanOrEqual(4);
  });

  it('uses well-formed Windows cwds with no control characters', () => {
    for (const { event } of demoEvents(6, 42)) {
      expect(event.cwd).toMatch(/^[A-Za-z]:[\/]/);
      expect(event.cwd).not.toMatch(/[\x00-\x1f]/);
    }
  });

  it('clamps a bad session count to at least one session', () => {
    for (const n of [0, -3, NaN]) {
      expect(new Set(demoEvents(n, 1).map((e) => e.event.session_id)).size).toBe(1);
    }
  });
  it('permission sequence is PreToolUse, Notification, PostToolUse; no fake approval prompt', () => {
    const evs = demoEvents(1, 42).map((e) => e.event);
    expect(evs.some((e) => e.prompt === 'yes, go ahead')).toBe(false);
    const n = evs.findIndex((e) => e.hook_event_name === 'Notification');
    expect(evs[n - 1]!.hook_event_name).toBe('PreToolUse');
    expect(evs[n + 1]!.hook_event_name).toBe('PostToolUse');
  });
});
