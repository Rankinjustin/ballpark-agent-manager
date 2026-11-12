import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const GUARD = resolve(__dirname, '../../../hooks/readonly-guard.mjs');
const runRaw = (input: string, script = GUARD) =>
  spawnSync(process.execPath, [script], { input, encoding: 'utf8' });
const run = (command: unknown, tool = 'Bash') =>
  runRaw(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: { command } }));

describe('readonly-guard hook', () => {
  it.each([
    'git log --oneline -5', 'git diff HEAD~1', 'git status', 'rg foo', 'ls -la', 'grep -rn add src',
    'git log --grep add', 'cat a.ts 2>&1', 'echo err >&2', 'ls 1>&2', 'cat a 2>&1 | head',
    'Get-ChildItem | Select-Object Name', 'node --version', 'python script_check.py --help', 'find . -name "*.ts"',
  ])('allows %s', (cmd) => {
    const r = run(cmd);
    expect(r.status, r.stderr).toBe(0);
  });

  it.each([
    // redirection, tested on the raw command (quotes don't hide it)
    'echo x > a.txt', 'echo x >> a.txt', 'echo hi=>x.txt', 'echo a->x.txt', 'rg foo 2>/dev/null', 'ls 2>err.txt',
    'echo x >&2.txt', 'rg "x => y"', "rg 'a > b'", 'git log --format=">"',
    // shell re-entry
    'bash -c "echo x > f"', 'sh -c ls', 'zsh -c ls', 'dash -c ls', 'bash.exe -c ls', 'echo "$(echo x > f)"',
    'echo $(ls)', 'echo `ls`', 'eval "rm a"', 'iex "x"', 'Invoke-Expression "x"', 'powershell -Command x',
    'powershell -EncodedCommand abc', 'pwsh.exe -c x', 'CMD /C dir',
    // file and content changes
    'ls | tee out.txt', 'Out-File -FilePath a.txt', 'Set-Content a.txt x',
    'Add-Content a.txt x', 'rm -rf build', 'cd x && del a.ts', 'erase a', 'rmdir d', 'mv a b', 'move a b',
    'cp a b', 'copy a b', 'ren a b', 'mkdir d', 'touch a.ts', 'New-Item a.txt', 'Remove-Item a', 'Move-Item a b',
    'Copy-Item a b', 'Rename-Item a b', 'Clear-Content a.txt', 'RM a', 'remove-item a',
    // git
    'git apply p.diff', 'git restore a', 'git clean -fd', 'git rm a', 'git mv a b', 'git add .',
    'git commit -m x', 'git checkout main', 'git switch dev', 'git reset --hard', 'git stash', 'git push',
    'git merge x', 'git rebase main', 'git cherry-pick abc', 'git -C repo add x', 'git pull', 'git branch -D x',
    'git branch -d x', 'git config user.name x', 'git tag v1', 'GIT.EXE add x', 'Git Commit -m x',
    // in-place edits and one-liners
    'sed -i s/a/b/ f.ts', 'find . -name x -delete', 'node -e "require(1)"', 'python -c "open(1)"',
    'python3 -c "x"', 'cmd /c del a', 'perl -e "unlink 1"', 'ruby -e "x"', 'ls; rm a', 'find . -name x | xargs rm',
  ])('blocks %s', (cmd) => {
    const r = run(cmd);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/Blocked/);
  });

  it('checks the PowerShell tool too', () => {
    expect(run('Remove-Item -Recurse x', 'PowerShell').status).toBe(2);
  });

  it('allows a valid event without a shell command', () => {
    expect(run(undefined, 'Read').status).toBe(0);
  });

  it.each(['not json', '', 'null', '42', '{"tool_input":'])('fails closed on bad input %j', (input) => {
    const r = runRaw(input);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/Blocked/);
  });

  it('runs whatever the script file is called', () => {
    // A name check on argv[1] must not decide whether main runs (a renamed copy used to exit 0 silently).
    const copy = join(mkdtempSync(join(tmpdir(), 'bb guard-')), 'guard-copy.mjs');
    copyFileSync(GUARD, copy);
    expect(runRaw(JSON.stringify({ tool_input: { command: 'rm a' } }), copy).status).toBe(2);
    expect(runRaw('not json', copy).status).toBe(2);
    expect(runRaw(JSON.stringify({ tool_input: { command: 'ls' } }), copy).status).toBe(0);
  });
});
