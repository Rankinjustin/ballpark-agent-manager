import { describe, it, expect } from 'vitest';
import { describeGoal, findTicket } from '../src/goal';
import { isTestCommand, testTarget } from '../src/testCommand';

describe('F1 fixes (shared)', () => {
  it('Windows backslash test target', () => {
    expect(testTarget('python C:\\x\\test_all.py tests\\unit')).toBe('unit');
    expect(testTarget('pytest C:\\proj\\tests\\test_a.py')).toBe('test_a.py');
    expect(isTestCommand('python C:\\x\\test_all.py tests')).toBe(true);
    expect(isTestCommand('C:\\tools\\vendor\\bin\\phpunit')).toBe(true);
  });
  it('rejects greps that merely mention test', () => {
    expect(isTestCommand('cat package.json | grep test')).toBe(false);
    expect(isTestCommand('git log --grep test')).toBe(false);
  });
  it('ticket stop-list on the prefix', () => {
    for (const w of ['UTF-8', 'ISO-8601', 'SHA-256', 'MD-5', 'GPT-4', 'COVID-19', 'AES-256', 'RSA-2048', 'HTTP-2', 'X-1',
      'TLS-1', 'SSL-3', 'IPV-6', 'CVE-2024', 'RFC-7231', 'PDF-1', 'USB-3', 'LLM-4', 'GMT-5', 'UTC-8', 'ES-6',
      'ECMA-262', 'WIN-32', 'AVX-512']) {
      expect(findTicket('encode as ' + w + ' please')).toBeUndefined();
    }
    expect(findTicket('use UTF-8 for ABC-12')).toBe('ABC-12');
    expect(findTicket('use UTF-8 and SHA-256 here')).toBeUndefined();
  });
  it('branch ticket beats prompt ticket', () => {
    expect(describeGoal({ purpose: 'look at ABC-1 please', branch: 'x/ABC-2', tools: [{ name: 'Read', target: 'a.ts' }] }))
      .toBe('Researching a.ts for ABC-2');
  });
});
