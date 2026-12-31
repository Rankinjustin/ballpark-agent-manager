// PreToolUse hook (matcher "Bash|PowerShell") for manager jobs. Full mode: jobs whose working folder is inside a
// read-only folder (`readOnlyDirs` in ballpark.local.json). `--git-only` mode (every other job): only the git verbs
// every job is denied (push, stash, reset, checkout, switch, commit), in any form (`git -C . push`,
// `git -c k=v commit`).
// Reads the hook JSON on stdin and exits 2 (block, reason on stderr) for shell commands that write or delete files,
// change git state, re-enter a shell, download or unpack files, install packages, or run interpreter one-liners. It
// fails closed: bad input or any error also exits 2. Exit 0 only for a valid event without a shell command, or an
// allowed command.
// Best effort, not a sandbox: it pattern-matches the raw command text, so a determined command can get past it. Strict
// by design: quoted text such as `rg "a > b"` is blocked too.
// No imports, so nothing can fail to load before the error handling below is in place.

const GIT_ONLY = process.argv.includes('--git-only');

const block = (why) => {
  process.stderr.write(GIT_ONLY
    ? `Blocked (${why}): jobs of this app may not push, commit, stash, reset, checkout or switch. `
      + 'Report what you would do instead.\n'
    : `Blocked (${why}): this job is read-only in its working folder. `
      + 'Report the change you would make instead of making it.\n');
  process.exit(2);
};

try {
  const CMD = String.raw`(?:^|[;&|({\n])\s*(?:sudo\s+|xargs\s+(?:-\S+\s+)*)?`;
  // `-\S+`, not `--?\S+`: each option matches one way only, so a long option list that fails stays fast.
  const GIT_OPTS = String.raw`\bgit(?:\.exe)?\s+(?:(?:-C|-c)\s+\S+\s+|-\S+\s+)*`;
  const GIT_WRITES = 'apply|restore|clean|rm|mv|add|commit|checkout|switch|reset|stash|push|pull|merge|rebase'
    + String.raw`|cherry-pick|revert|am|init|config|tag|branch\s+(?:-d|-D|--delete)|worktree\s+(?:add|remove|move)`;
  const GIT_HARD = 'push|stash|reset|checkout|switch|commit';

  const GIT_RULES = [['git command blocked for every job', new RegExp(CMD + GIT_OPTS + `(?:${GIT_HARD})\\b`, 'i')]];

  const RULES = [
    ['output redirection', />/],
    ['shell re-entry', /\$\(|`/],
    ['shell re-entry',
      /\b(?:bash|sh|zsh|dash|cmd|powershell|pwsh)(?:\.exe)?\s+(?:-c|\/c|-Command|-EncodedCommand|-enc)\b/i],
    ['shell re-entry', /\beval\b|\bInvoke-Expression\b|\biex\b/i],
    ['tee / content cmdlets', /\|\s*tee\b|\b(?:Out-File|Set-Content|Add-Content|Clear-Content)\b/i],
    ['file-changing command',
      new RegExp(CMD + String.raw`(?:rm|del|erase|rmdir|mv|move|cp|copy|ren|mkdir|touch)(?:\.exe)?(?=\s|$|[;&|)])`,
        'i')],
    ['file-changing cmdlet',
      /\b(?:New-Item|Remove-Item|Move-Item|Copy-Item|Rename-Item|Set-Item|Expand-Archive|Compress-Archive)\b/i],
    // PowerShell aliases (sc = Set-Content, ac = Add-Content, ni/ri/mi/cpi/rni/si = *-Item), at command position only.
    ['file-changing cmdlet', new RegExp(CMD + String.raw`(?:sc|ac|ni|ri|mi|cpi|rni|si)(?=\s|$|[;&|)])`, 'i')],
    ['.NET file write',
      /\[(?:System\.)?IO\.(?:File|Directory)\]::(?!(?:Read|Exists|Get|Enumerate))|\bIO\.StreamWriter\b/i],
    ['download to file',
      /\bcurl(?:\.exe)?\b[^;&|\n]*\s(?:-[a-zA-Z]*[oO][a-zA-Z]*|--output(?:-dir)?|--remote-name(?:-all)?)(?=[\s=]|$)/],
    ['download to file', /\bwget(?:\.exe)?\b|\s-OutFile\b/i],
    // tar: x/c/r/u/A in the dashless first argument or in a flag cluster, or the long forms.
    ['archive extract or create', /\btar(?:\.exe)?\s+[a-zA-Z]*[xcruA]/],
    ['archive extract or create',
      new RegExp(String.raw`\btar(?:\.exe)?\b[^;&|\n]*\s(?:-[a-zA-Z]*[xcruA][a-zA-Z]*`
        + String.raw`|--(?:extract|get|create|append|update|delete))(?=[\s=]|$)`)],
    ['archive extract', /\bunzip(?:\.exe)?\b/i],
    ['package install or build',
      new RegExp(String.raw`\b(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+`
        + String.raw`(?:install|i|ci|add|update|upgrade|uninstall|remove|publish|link|run\s+build|build)\b`, 'i')],
    ['package install', /\bpip3?(?:\.exe)?\s+(?:install|uninstall)\b/i],
    ['git write', new RegExp(GIT_OPTS + `(?:${GIT_WRITES})\\b`, 'i')],
    ['sed -i', /\bsed\b[^;&|\n]*\s(?:-i|--in-place)/i],
    ['find -delete', /\bfind\b[^;&|\n]*\s-delete\b/i],
    ['interpreter one-liner', /\bnode(?:\.exe)?\s+(?:-e|--eval|-p|--print)\b|\bpython3?(?:\.exe)?\s+-c\b/i],
    ['interpreter one-liner', /\b(?:perl|ruby)(?:\.exe)?\s+-e\b/i],
  ];

  /** Removes only the exact fd duplications 2>&1, 1>&2 and >&2 (as whole tokens); every other `>` stays. */
  const dropFdDups = (c) => c.replace(/(^|\s)(?:2>&1|1>&2|>&2)(?=\s|$)/g, '$1');

  /** The reason a command is blocked, or undefined when it is allowed. */
  const blockReason = (command) => {
    const c = dropFdDups(command);
    for (const [name, re] of GIT_ONLY ? GIT_RULES : RULES) if (re.test(c)) return name;
    return undefined;
  };

  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => { raw += chunk; });
  process.stdin.on('error', (e) => block('stdin error: ' + e.message));
  process.stdin.on('end', () => {
    try {
      const ev = JSON.parse(raw);
      if (!ev || typeof ev !== 'object' || Array.isArray(ev)) return block('unreadable hook input');
      const command = ev.tool_input?.command;
      if (typeof command !== 'string') process.exit(0);
      const why = blockReason(command);
      if (why) return block(why);
      process.exit(0);
    } catch (e) {
      block('guard error: ' + (e instanceof Error ? e.message : String(e)));
    }
  });
} catch (e) {
  block('guard error: ' + (e instanceof Error ? e.message : String(e)));
}
