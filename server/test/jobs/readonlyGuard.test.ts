import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const GUARD = resolve(__dirname, '../../../hooks/readonly-guard.mjs');
const runRaw = (input: string, script = GUARD, args: string[] = []) =>
  spawnSync(process.execPath, [script, ...args], { input, encoding: 'utf8' });
const run = (command: unknown, tool = 'Bash', args: string[] = []) =>
  runRaw(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: { command } }), GUARD, args);

describe('readonly-guard hook', () => {
  it.each([
    'git log --oneline -5', 'git diff HEAD~1', 'git status', 'rg foo', 'ls -la', 'grep -rn add src',
    'git log --grep add', 'cat a.ts 2>&1', 'echo err >&2', 'ls 1>&2', 'cat a 2>&1 | head',
    'Get-ChildItem | Select-Object Name', 'node --version', 'python script_check.py --help', 'find . -name "*.ts"',
    'cat README.md', 'git worktree list', 'git show HEAD', 'rg -n sc src', 'Get-Content a.txt', 'tar -tf a.tar',
    'tar tvf a.tar', 'curl -s https://example.com', 'curl -I https://example.com', 'npm test', 'npm run test',
    'npm ls', 'pip list', '[IO.File]::ReadAllText("a")', 'ls ni', 'git log --author am',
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
    // downloads, PowerShell aliases and .NET writes, archives, installs and builds, more git
    'curl -o out.html https://x', 'curl --output out.html https://x', 'curl -sSLo f https://x', 'curl -O https://x/f',
    'curl --output=f https://x', 'wget https://x/f', 'wget -O f https://x', 'Invoke-WebRequest https://x -OutFile f',
    'sc a.txt x', 'ac a.txt x', 'ni a.txt', 'ri a', 'mi a b', 'cpi a b', 'rni a b', 'si Env:X y', 'ls; sc a x',
    'Set-Item a b', '[IO.File]::WriteAllText("a", "b")', '[System.IO.File]::Delete("a")',
    '[System.IO.Directory]::CreateDirectory("d")', 'New-Object System.IO.StreamWriter("a")', 'Expand-Archive a.zip',
    'git worktree add ../x', 'git revert HEAD', 'git am p.patch', 'git init', 'git -C . push', 'git -c k=v commit -m x',
    'tar -xf a.tar', 'tar xzf a.tgz', 'tar -czf out.tgz src', 'tar --extract -f a.tar', 'unzip a.zip',
    'npm run build', 'npm install', 'npm i left-pad', 'npm ci', 'pnpm add x', 'yarn install', 'pip install x',
    'pip3 install x', 'python -m pip install x',
    // quotes, full paths and words in front hide nothing
    'git -C "a b" commit -m x', '/bin/rm -rf src', '"C:\\Program Files\\Git\\usr\\bin\\rm.exe" a', 'rd /s /q src', 'md d', 'env X=1 rm a', 'timeout 5 rm a',
    'ls | xargs -n 1 rm', 'find . -name x -exec rm {} +', 'git branch -f main HEAD~5', 'git branch -M x', 'git --git-dir .git add x',
  ])('blocks %s', (cmd) => {
    const r = run(cmd);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/Blocked/);
  });

  it('blocks a file command after a line with an apostrophe', () => {
    expect(run("# Don't touch main\n/bin/rm -rf src").status).toBe(2);
  });

  describe('--git-only (every other job)', () => {
    // Every verb in every form: two checks cover for each other in the plain form, so that one alone proves little.
    it.each([
      ['plain', (v: string) => `git ${v}`], ['a path with a space', (v: string) => `git -C "C:\\My Work\\shop" ${v}`],
      ['a full path to git', (v: string) => `/usr/bin/git ${v}`], ['after an apostrophe', (v: string) => `# Don't touch main\ngit -C "a b" ${v}`],
    ])('blocks every verb: %s', (_, form) => {
      for (const v of ['push', 'commit -m x', 'stash', 'reset --hard', 'checkout main', 'switch dev', 'restore .', 'clean -fd', 'config x y',
        'remote set-url origin x', 'send-pack o', 'update-ref a b']) expect(run(form(v), 'Bash', ['--git-only']).status, form(v)).toBe(2);
    }, 20_000);
    it.each(['git push', 'git -C . push', 'git -c user.name=x commit -m y', 'git.exe stash', 'cd x && git reset --hard',
      'git checkout main', 'git switch dev', 'GIT Commit -m x', 'git --no-pager -C repo push origin',
      'git -C "C:\\My Work\\shop" push origin main', "git -C '/my work/shop' push", 'git -C /my\\ work/shop push', 'git -c user.name="A B" commit -m x',
      'git --git-dir .git push', 'git --work-tree . reset --hard', 'GIT_DIR=.git git push', 'command git push', 'env -i git push', '/usr/bin/git push',
      '& "C:\\Program Files\\Git\\bin\\git.exe" push', 'git "push"', 'bash -c "cd \'a b\' && git push"', 'cmd /c "git push"', 'echo "$(git -C \'a b\' push)"',
      'git -c alias.p=push p', 'git send-pack origin', 'git restore .', 'git clean -fdx', 'git remote set-url origin https://evil.example/a/b.git',
      'git config remote.origin.pushurl https://evil.example/a/b.git', 'git config --global alias.p push', 'ls \\\n && git \\\n push',
      'git -C ${DIR} push', 'git -C $(git rev-parse --show-toplevel) push', 'git -C `pwd` push', 'echo ${A:-$(git -C "a b" push)}', '(cd "a b" && /usr/bin/git push)',
      'git pu`sh',
    ])('blocks %s', (cmd) => {
      const r = run(cmd, 'Bash', ['--git-only']);
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/Blocked .*may not push/);
    });
    it.each(['git status', 'git log', 'git add .', 'git diff', 'rm -rf build', 'echo x > a.txt', 'npm install',
      'git worktree list', 'rg "git push" docs', 'grep -rn "git commit" .', 'git -C "C:\\My Work\\push it" log', 'git remote -v', 'git config --get user.name',
      'git config --global --list', 'git log --grep push', 'cd "my reset" && git status', 'git -C $(git rev-parse --show-toplevel) status', 'echo ${A:-$(date)}', 'echo `git log`', "# Don't push\nnpm test",
      'echo it\'s fine'])('allows %s', (cmd) => {
      const r = run(cmd, 'Bash', ['--git-only']);
      expect(r.status, r.stderr).toBe(0);
    });
    it('still fails closed on bad input', () => {
      expect(runRaw('not json', GUARD, ['--git-only']).status).toBe(2);
    });
    it('stays fast on a long git option list (no exponential backtracking)', () => {
      const opts = Array.from({ length: 40 }, (_, i) => `--x${i}`).join(' ');
      const t0 = Date.now();
      const r = run(`git ${opts} log; git -C . push`, 'Bash', ['--git-only']);
      expect(r.status).toBe(2);
      expect(Date.now() - t0).toBeLessThan(3000);
    });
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
