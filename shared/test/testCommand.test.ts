import { describe, it, expect } from 'vitest';
import { isTestCommand, testTarget } from '../src/testCommand';

describe('isTestCommand', () => {
  const yes = [
    'python scripts/test_all.py tests/pricing --verbose',
    'python3 C:/x/test_all.py tests', 'npm test', 'npm run test', 'npm test -w server', 'npm run test:unit',
    'npx vitest run', 'vitest', 'npx jest --watch=false', 'jest', 'pytest -q', 'python -m pytest tests/', 'py -3 -m pytest',
    'go test ./...', 'cargo test', 'dotnet test', 'mvn test', 'mvn -q clean test', './gradlew test', 'gradle test',
    'npx playwright test', 'playwright test e2e', 'rspec spec/', 'bundle exec rspec', 'vendor/bin/phpunit',
    'cd server && npm test', 'FOO=1 pytest', 'make && pytest | tail -5', 'pnpm test',
  ];
  const no = ['npm install', 'npm run build', 'git commit -m "add pytest"', 'echo pytest', 'ls tests', 'cat jest.config.js',
    'node scripts/testify.js', 'grep -r "go test" .', 'python app.py', 'npm run testdata'];
  for (const c of yes) it(`matches: ${c}`, () => expect(isTestCommand(c)).toBe(true));
  for (const c of no) it(`rejects: ${c}`, () => expect(isTestCommand(c)).toBe(false));
});

describe('testTarget', () => {
  it('uses the first non-flag argument, else the runner', () => {
    expect(testTarget('python scripts/test_all.py tests/pricing --verbose'))
      .toBe('pricing');
    expect(testTarget('pytest tests/test_a.py -q')).toBe('test_a.py');
    expect(testTarget('npm test')).toBe('npm test');
    expect(testTarget('cd s && go test ./...')).toBe('...');
    expect(testTarget('npx vitest run')).toBe('run');
  });
});
