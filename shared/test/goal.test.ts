import { describe, it, expect } from 'vitest';
import { describeGoal, isMeaningfulPrompt, findTicket } from '../src/goal';

const t = (name: string, target?: string, test?: boolean) => ({ name, ...(target ? { target } : {}), ...(test ? { test } : {}) });

describe('describeGoal', () => {
  it('researching with a ticket from the prompt', () => {
    expect(describeGoal({ purpose: '/fix ABC-123', tools: [t('Grep', 'checkoutRoute.ts'), t('Read', 'checkoutRoute.ts')] }))
      .toBe('Researching checkoutRoute.ts for ABC-123');
  });
  it('fixing with a ticket from the branch', () => {
    expect(describeGoal({ purpose: 'fix the span label', branch: 'feature/WEB-42', tools: [t('Edit', 'priceLabel.ts')] }))
      .toBe('Fixing priceLabel.ts for WEB-42');
  });
  it('branch ticket beats prompt ticket', () => {
    expect(describeGoal({ purpose: 'look at ABC-1 please', branch: 'x/ABC-2', tools: [t('Read', 'a.ts')] })).toContain('ABC-2');
  });
  it('building when no ticket and the prompt says add', () => {
    expect(describeGoal({ purpose: 'add a dark mode toggle', tools: [t('Edit', 'App.tsx')] })).toBe('Building App.tsx');
  });
  it('fixing when no ticket and no build verb', () => {
    expect(describeGoal({ purpose: 'the header is crooked', tools: [t('Edit', 'App.tsx')] })).toBe('Fixing App.tsx');
  });
  it('testing, coordinating, reviewing, planning', () => {
    expect(describeGoal({ purpose: 'work on ABC-5 now', tools: [t('Edit', 'a.ts'), t('Bash', undefined, true)] }))
      .toBe('Testing a.ts for ABC-5');
    expect(describeGoal({ purpose: 'work on ABC-5 now', tools: [t('Agent')] })).toBe('Coordinating helpers on work on now for ABC-5');
    expect(describeGoal({ agentType: 'code-reviewer', purpose: 'Review the diff', tools: [t('Read', 'a.ts')] }))
      .toBe('Reviewing a.ts');
    expect(describeGoal({ purpose: 'plan the roster rework', tools: [t('Read', 'a.ts')] })).toBe('Planning a.ts');
    expect(describeGoal({ purpose: 'something big here', plan: true, tools: [] })).toBe('Planning something big here');
  });
  it('most-touched file wins, newest breaks ties; only the last 8 calls count', () => {
    expect(describeGoal({ tools: [t('Read', 'a.ts'), t('Read', 'b.ts'), t('Read', 'b.ts'), t('Read', 'c.ts')] }))
      .toBe('Researching b.ts');
    const old = Array.from({ length: 5 }, () => t('Read', 'old.ts'));
    const recent = Array.from({ length: 8 }, (_, i) => t('Read', i < 4 ? 'x.ts' : 'y.ts'));
    expect(describeGoal({ tools: [...old, ...recent] })).toBe('Researching y.ts');
  });
  it('no tools: summary of the purpose, slash command and ticket dropped', () => {
    expect(describeGoal({ purpose: '/fix ABC-123', tools: [] })).toBe('Working on the task for ABC-123');
    expect(describeGoal({ purpose: 'why does the baseline wander when snapping rows together', tools: [] }))
      .toBe('Working on why does the baseline wander');
  });
  it('is at most 90 chars and redacted', () => {
    const long = describeGoal({ tools: [t('Read', 'a'.repeat(200) + '.ts')] });
    expect(long.length).toBeLessThanOrEqual(90);
    expect(describeGoal({ tools: [t('Read', 'sk-abcdefgh12345.ts')] })).not.toContain('sk-abcdefgh');
  });
});

describe('prompt helpers', () => {
  it('ignores short prompts and affirmations', () => {
    for (const p of ['yes', 'ok', 'continue', 'go ahead', 'go ahead please', 'Yes, continue.', 'short one', undefined]) {
      expect(isMeaningfulPrompt(p)).toBe(false);
    }
    expect(isMeaningfulPrompt('fix the checkout route')).toBe(true);
    expect(isMeaningfulPrompt('/fix ABC-123')).toBe(true);
  });
  it('finds tickets', () => {
    expect(findTicket('see WEB-42 and ABC-1')).toBe('WEB-42');
    expect(findTicket('nothing')).toBeUndefined();
    expect(findTicket(undefined)).toBeUndefined();
  });
});
