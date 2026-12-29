import { describe, it, expect } from 'vitest';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_EVENTS, installHook, uninstallHook } from '../src/installHook';

const DIR = 'C:/My Apps/brewersBallpark/hooks';
const CMD = `node "${DIR}/ballpark-hook.mjs"`;
const WAIT = { type: 'command', command: 'node', args: [`${DIR}/ballpark-wait.mjs`], timeout: 86400 };
const tmp = () => mkdtempSync(join(tmpdir(), 'bb-hook-'));
const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
const backups = (dir: string) => readdirSync(dir).filter((n) => n.includes('.ballpark-bak-'));

const otherPre = { matcher: 'Bash', hooks: [{ type: 'command', command: 'other-tool pre', timeout: 10 }] };
const otherStart = { hooks: [{ type: 'command', command: 'other-tool start' }] };
const fixture = () => ({
  model: 'opus',
  permissions: { allow: ['Bash(ls:*)'] },
  hooks: { PreToolUse: [otherPre], SessionStart: [otherStart], PostToolUse: [otherPre], Stop: [otherStart], PermissionRequest: [otherPre] },
});
const write = (dir: string, obj: unknown) => {
  const f = join(dir, 'settings.json');
  writeFileSync(f, JSON.stringify(obj, null, 2) + '\n');
  return f;
};

describe('installHook', () => {
  it('install adds the watching hook to every event, and the waiting one to Stop and PermissionRequest', () => {
    const dir = tmp();
    const f = write(dir, fixture());
    const r = installHook(f, DIR);
    expect(r.changed).toBe(true);
    expect(r.backup).toBeTruthy();
    const s = read(f);
    for (const e of HOOK_EVENTS) {
      const mine = s.hooks[e].filter((x: any) => x.hooks.some((h: any) => h.command === CMD));
      expect(mine).toHaveLength(1);
      expect(mine[0].hooks[0]).toMatchObject({ type: 'command', command: CMD });
      expect(mine[0].hooks[0].timeout).toBeGreaterThan(0);
      expect(mine[0].hooks[0].async).toBe(true);
      expect(mine[0].matcher).toBe(['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'SubagentStart', 'SubagentStop'].includes(e) ? '*' : undefined);
    }
    expect(s.hooks.Stop).toContainEqual({ hooks: [{ ...WAIT, asyncRewake: true }] });
    expect(s.hooks.PermissionRequest).toEqual([otherPre, { matcher: '*', hooks: [WAIT] }]);
    expect(readFileSync(f, 'utf8').endsWith('}\n')).toBe(true);
  });

  it('install keeps existing hooks', () => {
    const dir = tmp();
    const f = write(dir, fixture());
    installHook(f, DIR);
    const s = read(f);
    expect(s.model).toBe('opus');
    expect(s.permissions).toEqual(fixture().permissions);
    expect(s.hooks.PreToolUse[0]).toEqual(otherPre);
    expect(s.hooks.SessionStart[0]).toEqual(otherStart);
    expect(s.hooks.PostToolUse[0]).toEqual(otherPre);
  });

  it('second install is a no-op', () => {
    const dir = tmp();
    const f = write(dir, fixture());
    installHook(f, DIR);
    const before = readFileSync(f, 'utf8');
    const r = installHook(f, DIR);
    expect(r.changed).toBe(false);
    expect(r.backup).toBeUndefined();
    expect(readFileSync(f, 'utf8')).toBe(before);
    expect(backups(dir)).toHaveLength(1);
  });

  it('uninstall removes only ours', () => {
    const dir = tmp();
    const f = write(dir, fixture());
    installHook(f, DIR);
    const r = uninstallHook(f);
    expect(r.changed).toBe(true);
    expect(read(f)).toEqual(fixture());
    expect(uninstallHook(f).changed).toBe(false);
  });

  it('missing settings file is created', () => {
    const dir = tmp();
    const f = join(dir, 'sub', 'settings.json');
    const r = installHook(f, DIR);
    expect(r.changed).toBe(true);
    expect(r.backup).toBeUndefined();
    expect(Object.keys(read(f).hooks).sort()).toEqual([...HOOK_EVENTS, 'PermissionRequest'].sort());
  });

  it('invalid JSON settings: throws, file untouched', () => {
    const dir = tmp();
    const f = join(dir, 'settings.json');
    writeFileSync(f, '{ "hooks": ');
    expect(() => installHook(f, DIR)).toThrow();
    expect(() => uninstallHook(f)).toThrow();
    expect(readFileSync(f, 'utf8')).toBe('{ "hooks": ');
    expect(backups(dir)).toHaveLength(0);
    expect(existsSync(f)).toBe(true);
  });
});

describe('installHook malformed settings', () => {
  it('throws and leaves the file untouched when hooks is an array', () => {
    const dir = tmp();
    const f = write(dir, { hooks: [] });
    const before = readFileSync(f, 'utf8');
    expect(() => installHook(f, DIR)).toThrow(/hooks/);
    expect(readFileSync(f, 'utf8')).toBe(before);
    expect(backups(dir)).toHaveLength(0);
  });

  it('throws and leaves the file untouched when hooks[event] is not an array', () => {
    const dir = tmp();
    const f = write(dir, { hooks: { Stop: { hooks: [] } } });
    const before = readFileSync(f, 'utf8');
    expect(() => installHook(f, DIR)).toThrow(/Stop/);
    expect(readFileSync(f, 'utf8')).toBe(before);
    expect(backups(dir)).toHaveLength(0);
  });

  // Windows refuses to rename over a read-only file, which makes save() fail after the tmp file is written.
  it.skipIf(process.platform !== 'win32')('cleans up the tmp file when the rename fails', () => {
    const dir = tmp();
    const f = write(dir, fixture());
    chmodSync(f, 0o444);
    try {
      expect(() => installHook(f, DIR)).toThrow();
    } finally {
      chmodSync(f, 0o666);
    }
    expect(readdirSync(dir).filter((n) => n.includes('ballpark-tmp'))).toHaveLength(0);
  });
});

describe('installHook path casing and new events', () => {
  const UP_DIR = DIR.toUpperCase();
  const UP = CMD.replace(DIR, UP_DIR);
  const countOurs = (s: any, e: string) =>
    (s.hooks[e] ?? []).filter((x: any) => x.hooks.some((h: any) => /ballpark-hook\.mjs/i.test(h.command))).length;
  it('reinstall with different casing updates in place, no duplicates', () => {
    const f = write(tmp(), fixture());
    installHook(f, DIR);
    const r = installHook(f, UP_DIR);
    expect(r.changed).toBe(true);
    const s = read(f);
    for (const e of HOOK_EVENTS) {
      expect(countOurs(s, e)).toBe(1);
      const cmds = s.hooks[e].flatMap((x: any) => x.hooks.map((h: any) => h.command));
      expect(cmds).toContain(UP);
      expect(cmds).not.toContain(CMD);
    }
  });
  it('uninstall removes entries installed under another casing; foreign untouched', () => {
    const f = write(tmp(), fixture());
    installHook(f, DIR);
    uninstallHook(f);
    const s = read(f);
    for (const e of HOOK_EVENTS) expect(countOurs(s, e)).toBe(0);
    expect(s.hooks.PreToolUse).toEqual([otherPre]);
    expect(s.hooks.SessionStart).toEqual([otherStart]);
    expect(s.hooks.PostToolUse).toEqual([otherPre]);
  });
  it('re-install adds PostToolUse to an install that lacks it', () => {
    const f = write(tmp(), fixture());
    installHook(f, DIR);
    const s0 = read(f);
    s0.hooks.PostToolUse = [otherPre];
    writeFileSync(f, JSON.stringify(s0));
    const r = installHook(f, DIR);
    expect(r.changed).toBe(true);
    expect(countOurs(read(f), 'PostToolUse')).toBe(1);
    expect(read(f).hooks.PostToolUse).toContainEqual(otherPre);
  });
});

describe('installHook upgrade', () => {
  it('upgrades an old install (no async, no subagent events) in place', () => {
    const f = write(tmp(), fixture());
    installHook(f, DIR);
    const s0 = read(f);
    delete s0.hooks.SubagentStart; delete s0.hooks.SubagentStop; delete s0.hooks.PermissionRequest;
    s0.hooks.Stop = s0.hooks.Stop.filter((x: any) => !x.hooks[0].args);
    for (const e of Object.keys(s0.hooks)) for (const x of s0.hooks[e]) for (const h of x.hooks) delete h.async;
    writeFileSync(f, JSON.stringify(s0));
    const r = installHook(f, DIR);
    expect(r.changed).toBe(true);
    const s = read(f);
    for (const e of HOOK_EVENTS) {
      const mine = s.hooks[e].filter((x: any) => x.hooks.some((h: any) => h.command === CMD));
      expect(mine).toHaveLength(1);
      expect(mine[0].hooks[0]).toMatchObject({ async: true, timeout: 5 });
    }
    expect(s.hooks.PreToolUse[0]).toEqual(otherPre);
    expect(s.hooks.Stop).toContainEqual({ hooks: [{ ...WAIT, asyncRewake: true }] });
    expect(s.hooks.PermissionRequest).toEqual([{ matcher: '*', hooks: [WAIT] }]);
    expect(installHook(f, DIR).changed).toBe(false);
  });
});
