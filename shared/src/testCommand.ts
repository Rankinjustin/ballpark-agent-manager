const SEGMENT_SPLIT = /&&|\|\||[;|\n]/;
const ENV_PREFIX = /^(?:[\w$:]+=\S*\s+)*/;
const RUNNERS: RegExp[] = [
  // A Python test-runner script: scripts/test_all.py, tools/mytest.py, ...
  /^(?:python3?|py)(?:\s+-\S+)*\s+\S*test\w*\.py\b/i,
  /^(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b/,
  /^npx\s+(?:--?\S+\s+)*(?:vitest|jest|playwright\s+test)\b/,
  /^(?:vitest|jest)\b/,
  /^(?:(?:python3?|py)(?:\s+-\S+)*\s+-m\s+)?pytest\b/,
  /^go\s+test\b/,
  /^cargo\s+test\b/,
  /^dotnet\s+test\b/,
  /^(?:\S*[/\x5c])?mvnw?(?:\.cmd)?\s+(?:\S+\s+)*test\b/,
  /^(?:\S*[/\x5c])?gradlew?(?:\.bat)?\s+(?:\S+\s+)*test\b/,
  /^playwright\s+test\b/,
  /^(?:bundle\s+exec\s+)?rspec\b/,
  /^(?:\S*[/\x5c])?phpunit\b/,
];

/** The command segments (split on && || ; | and newlines) that run a test runner, with the runner match. */
function runnerSegments(cmd: string): { seg: string; end: number }[] {
  const out: { seg: string; end: number }[] = [];
  for (const raw of cmd.split(SEGMENT_SPLIT)) {
    const seg = raw.trim().replace(ENV_PREFIX, '');
    for (const re of RUNNERS) {
      const m = re.exec(seg);
      if (m) { out.push({ seg, end: m[0].length }); break; }
    }
  }
  return out;
}

/** True when a shell command runs a known test runner (python test scripts, npm test, vitest, jest, pytest, ...). */
export function isTestCommand(cmd: string): boolean {
  return runnerSegments(cmd).length > 0;
}

/** Short target of a test command: the first non-flag argument after the runner (basename), else the runner. */
export function testTarget(cmd: string): string {
  const hit = runnerSegments(cmd)[0];
  if (!hit) return '';
  const arg = hit.seg.slice(hit.end).split(/\s+/).find((a) => a !== '' && !a.startsWith('-'));
  const name = arg ? arg.replace(/^["']|["']$/g, '').split(/[/\x5c]/).filter(Boolean).pop() : undefined;
  const t = name ?? hit.seg.slice(0, hit.end).split(/\s+/).filter((w) => !/^-/.test(w)).slice(-2).join(' ');
  return t.length > 40 ? t.slice(0, 39) + '…' : t;
}
