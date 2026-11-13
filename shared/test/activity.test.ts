import { describe, it, expect } from 'vitest';
import { describeActivity as d, redact } from '../src/activity';

describe('describeActivity', () => {
  it('file tools use the basename', () => {
    expect(d('Read', { file_path: 'C:\\a\\b\\foo.ts' })).toBe('Reading foo.ts');
    expect(d('Edit', { file_path: '/a/b/foo.ts' })).toBe('Editing foo.ts');
    expect(d('MultiEdit', { file_path: '/a/foo.ts' })).toBe('Editing foo.ts');
    expect(d('Write', { file_path: '/a/new.md' })).toBe('Writing new.md');
    expect(d('NotebookEdit', { notebook_path: '/a/n.ipynb' })).toBe('Editing notebook n.ipynb');
  });
  it('Bash/PowerShell use description or first command line', () => {
    expect(d('Bash', { command: 'npm test\nrm -rf x' })).toBe('Running npm test');
    expect(d('PowerShell', { command: 'ls', description: 'List files' })).toBe('Running: List files');
    expect(d('Bash', { command: 'x'.repeat(200) }).length).toBeLessThanOrEqual(80);
    expect(d('Bash', { command: 'x'.repeat(200) })).toMatch(/^Running x+\u2026$/);
  });
  it('search and web tools', () => {
    expect(d('Grep', { pattern: 'foo' })).toBe('Searching for foo');
    expect(d('Glob', { pattern: '**/*.ts' })).toBe('Finding files **/*.ts');
    expect(d('WebFetch', { url: 'https://example.com/a/b?q=1' })).toBe('Fetching example.com');
    expect(d('WebSearch', { query: 'hooks docs' })).toBe('Searching the web: hooks docs');
  });
  it('agents, skills, mcp, todo', () => {
    expect(d('Agent', { description: 'map the repo', subagent_type: 'Explore' })).toBe('Sending a helper: map the repo');
    expect(d('Task', { subagent_type: 'Plan' })).toBe('Sending a helper: Plan');
    expect(d('Skill', { skill: 'review' })).toBe('Using skill review');
    expect(d('mcp__github__create_issue', {})).toBe('create_issue (github)');
    expect(d('TodoWrite', { todos: [] })).toBe('Updating the to-do list');
  });
  it('unknown tool, missing input, newlines and truncation', () => {
    expect(d('Whatever')).toBe('Whatever');
    expect(d('Grep', { pattern: 'a\nb' })).toBe('Searching for a b');
    expect(d('Grep', { pattern: 'y'.repeat(500) }).length).toBe(80);
    expect(d('Read')).toBe('Read');
    expect(d('Read', {})).toBe('Reading');
  });
});

describe('redact', () => {
  const M = '•••';
  it('masks flag values, keeping the flag', () => {
    expect(redact('curl --token abc123 x')).toBe('curl --token ' + M + ' x');
    expect(redact('run --password=hunter2')).toBe('run --password=' + M);
    expect(redact('x --api-key K1 y')).toBe('x --api-key ' + M + ' y');
    expect(redact('x -secret s3 y')).toBe('x -secret ' + M + ' y');
  });
  it('masks hyphen-prefixed flags', () => {
    expect(redact('x --access-token abc y')).toBe('x --access-token ' + M + ' y');
    expect(redact('x --client-secret abc y')).toBe('x --client-secret ' + M + ' y');
    expect(redact('x --db-password abc y')).toBe('x --db-password ' + M + ' y');
    expect(redact('x --auth-header foo y')).toBe('x --auth-header ' + M + ' y');
  });
  it('masks name=value, keeping the name', () => {
    expect(redact('GITHUB_TOKEN=abc npm publish')).toBe('GITHUB_TOKEN=' + M + ' npm publish');
    expect(redact('DB_PASSWORD=pw ./go')).toBe('DB_PASSWORD=' + M + ' ./go');
  });
  it('masks Authorization headers', () => {
    expect(redact('curl -H Authorization: Bearer abc.def')).toBe('curl -H Authorization: ' + M);
  });
  it('masks URL credentials', () => {
    expect(redact('git clone https://bob:pw123@host.com/r')).toBe('git clone https://' + M + '@host.com/r');
  });
  it('masks bare tokens', () => {
    for (const tok of ['sk-abcdefgh12345', 'ghp_abcdefgh1234', 'xoxb-1234567890-abc', 'AKIAABCDEFGHIJKLMNOP',
      'eyJhbGciOiJIUzI1.NiJ9abc']) expect(redact('see ' + tok + ' ok')).toBe('see ' + M + ' ok');
  });
  it('masks more provider token shapes (fake values built at runtime)', () => {
    const r = (n: number, c = 'A') => c.repeat(n);
    for (const tok of ['glpat-' + r(20), 'github_pat_' + r(30, 'B'), 'gho_' + r(20), 'ghu_' + r(20), 'ghs_' + r(20),
      'ghr_' + r(20), 'sk_live_' + r(20, 'z'), 'sk_test_' + r(20, 'z'), 'rk_live_' + r(20, 'z'), 'npm_' + r(36, 'q'),
      'AIza' + r(35, 'X'), 'xoxp-' + r(20, '1'), 'xoxa-' + r(20, '1')]) {
      expect(redact('see ' + tok + ' ok'), tok).toBe('see ' + M + ' ok');
    }
    expect(redact('curl -H "Bearer ' + r(24, 'k') + '" x')).toBe('curl -H "Bearer ' + M + '" x');
    expect(redact('curl -H "x-api-key: ' + r(12, 'v') + '" x')).toBe('curl -H "x-api-key: ' + M + ' x');
    expect(redact('api_key: v123456')).toBe('api_key: ' + M);
    expect(redact('token = abcdef')).toBe('token = ' + M);
    expect(redact('{"password": "hunter2"}')).toBe('{"password": ' + M + '}');
    expect(redact('token: ' + r(20, 'q'))).toBe('token: ' + M);
    expect(redact('Secret:s3cr3t and more')).toBe('Secret:' + M + ' and more');
  });

  it('leaves look-alikes alone', () => {
    for (const t of ['npm_lifecycle_event', 'npm run build', 'token counts', 'the password field', 'Bearer of news',
      'sk_live_x', 'token: 3 left', 'Explain the token: what is it', 'secret: santa list', 'password reset flow'])
      expect(redact(t)).toBe(t);
  });

  it('leaves ordinary text alone and is applied by describeActivity', () => {
    expect(redact('Reading foo.ts')).toBe('Reading foo.ts');
    expect(d('Bash', { command: 'deploy --token abc123' })).toBe('Running deploy --token ' + M);
    expect(d('Grep', { pattern: 'sk-abcdefgh12345' })).toBe('Searching for ' + M);
  });
});
