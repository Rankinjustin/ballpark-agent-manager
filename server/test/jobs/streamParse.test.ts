import { describe, it, expect } from 'vitest';
import { parseStreamLine } from '../../src/jobs/streamParse';
import { LimitError } from '../../src/jobs/manager';
import { playPrompt } from '../../src/jobs/plays';

const J = (o: unknown) => JSON.stringify(o);

describe('parseStreamLine', () => {
  it('system/init gives the sessionId', () => {
    expect(parseStreamLine(J({ type: 'system', subtype: 'init', session_id: 'abc' }))).toEqual({ sessionId: 'abc' });
  });
  it('other system lines are ignored', () => {
    expect(parseStreamLine(J({ type: 'system', subtype: 'api_retry', session_id: 'abc' }))).toEqual({});
  });
  it('assistant text and tool_use names become one short feed line', () => {
    const r = parseStreamLine(J({ type: 'assistant', message: { content: [
      { type: 'text', text: 'Looking\n  at   files' }, { type: 'tool_use', name: 'Grep', input: {} }] } }));
    expect(r.feed).toBe('Looking at files · Grep');
  });
  it('feed lines are at most 160 chars and redacted', () => {
    const r = parseStreamLine(J({ type: 'assistant', message: { content: [
      { type: 'text', text: 'run --token=supersecretvalue ' + 'x'.repeat(400) }] } }));
    expect(r.feed!.length).toBeLessThanOrEqual(160);
    expect(r.feed).not.toContain('supersecretvalue');
  });
  it('success result gives result text', () => {
    expect(parseStreamLine(J({ type: 'result', subtype: 'success', is_error: false, result: 'all done' })))
      .toEqual({ result: 'all done' });
  });
  it('is_error result gives error', () => {
    const r = parseStreamLine(J({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'x' }));
    expect(r.error).toContain('x');
    expect(r.result).toBeUndefined();
  });
  it('non-JSON and unknown lines give nothing', () => {
    expect(parseStreamLine('not json')).toEqual({});
    expect(parseStreamLine(J({ type: 'user', message: { content: 'hi' } }))).toEqual({});
  });
});

describe('playPrompt', () => {
  const tail = 'You are a player in the Brewers Ballpark. Use ask_manager for any question: the person you work for answers it. Never guess. '
    + 'Call report_step at each step. When finished, give a final report that states plainly what is unverified. '
    + 'Only end your turn when the job is done. Ask questions only through ask_manager, never in plain text.';
  it('every play ends with the ballpark rules', () => {
    for (const p of ['research', 'review', 'free'] as const) expect(playPrompt(p, 't').trimEnd().endsWith(tail)).toBe(true);
  });
  it('in football a job is told where he plays in football words', () => {
    const text = playPrompt('free', 't', false, false, true, 'football');
    expect(text).toContain('You are a player at Lambeau Field. Use ask_manager');
    expect(text).not.toMatch(/ballpark|dugout|bullpen/i);
    expect(new LimitError(6, 'football').message).toBe("The practice field's full: 6 players working");
  });
  it('plays carry their own rule', () => {
    expect(playPrompt('research', 't')).toMatch(/read-only/i);
    expect(playPrompt('review', 't')).toContain('file:line');
    expect(playPrompt('free', 't')).toContain('submit_plan');
  });
});
