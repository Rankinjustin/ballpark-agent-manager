// PreToolUse hook (matcher "Bash|PowerShell") for manager jobs. Full mode: jobs whose working folder is inside a
// read-only folder (`readOnlyDirs` in ballpark.local.json). `--git-only` mode (every other job): only the git verbs
// every job is denied (push, stash, reset, checkout, switch, commit, restore, clean, and changes to remotes and git's settings),
// in any form (`git -C "a b" push`, `/usr/bin/git -c k=v commit`).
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
    ? `Blocked (${why}): jobs of this app may not push, commit, stash, reset, restore, clean, checkout or switch, or change git's settings. `
      + 'Report what you would do instead.\n'
    : `Blocked (${why}): this job is read-only in its working folder. `
      + 'Report the change you would make instead of making it.\n');
  process.exit(2);
};

try {
  const CMD = String.raw`(?:^|[;&|({\n])\s*(?:sudo\s+|xargs\s+(?:-\S+\s+)*)?`;
  // `-\S+`, not `--?\S+`: each option matches one way only, so a long option list that fails stays fast.
  const GIT_OPTS = String.raw`\bgit(?:\.exe)?\s+(?:-c\s+\S+\s+|-(?!c\s)\S+\s+)*`;
  const GIT_WRITES = 'apply|restore|clean|rm|mv|add|commit|checkout|switch|reset|stash|push|pull|merge|rebase'
    + String.raw`|cherry-pick|revert|am|init|config|tag|branch\s+(?:-[dfmc]|--(?:delete|force|move|copy))|worktree\s+(?:add|remove|move)`;
  const GIT_HARD = 'push|stash|reset|checkout|switch|commit|restore|clean|send-pack|update-ref|alias'
    + String.raw`|remote\s+(?:add|set-url|rename|remove|rm)|config(?!\s+(?:--\S+\s+)*(?:--get|--list|-l|get|list)\b)`;
  const FILE_COMMANDS = 'rm|del|erase|rmdir|rd|mv|move|cp|copy|ren|mkdir|md|touch';

  const GIT_RULES = [['git command blocked for every job', new RegExp(CMD + GIT_OPTS + `(?:${GIT_HARD})\\b`, 'i')]];

  const RULES = [
    ['output redirection', />/],
    ['shell re-entry', /\$\(|`/],
    ['shell re-entry',
      /\b(?:bash|sh|zsh|dash|cmd|powershell|pwsh)(?:\.exe)?\s+(?:-c|\/c|-Command|-EncodedCommand|-enc)\b/i],
    ['shell re-entry', /\beval\b|\bInvoke-Expression\b|\biex\b/i],
    ['tee / content cmdlets', /\|\s*tee\b|\b(?:Out-File|Set-Content|Add-Content|Clear-Content)\b/i],
    ['file-changing command',
      new RegExp(CMD + `(?:${FILE_COMMANDS})` + String.raw`(?:\.exe)?(?=\s|$|[;&|)])`, 'i')],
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

  // The patterns above see only the raw text. What follows reads the words as a shell does, so that quotes, a full path or a word
  // in front (`git -C "a b" push`, `/bin/rm`, `env git push`) hide nothing.

  /** Where a `$(...)`, `${...}` or Bash's `...` that starts at `i` ends. Never closed: at the end of the text. */
  const endOf = (text, i) => {
    if (text[i] === '`') return (text.indexOf('`', i + 1) + 1 || text.length) - 1;
    const [open, close] = text[i + 1] === '(' ? '()' : '{}';
    let depth = 0;
    for (let k = i + 1; k < text.length; k++) {
      if (text[k] === open) depth++;
      else if (text[k] === close && --depth === 0) return k;
    }
    return text.length - 1;
  };

  /**
   * The commands in a text, each as its words. The next character is hidden by a backslash in Bash, and by a backtick in PowerShell,
   * where a backslash is part of a path. What a shell fills in (`$(...)`, `${...}`) stays part of its word.
   */
  const commandsIn = (text, bash) => {
    const all = [[]];
    let word;
    let quote = '';
    const end = () => {
      if (/^-(?:exec|execdir|ok)$/.test(word ?? '')) all.push([]); // find's own way to run a command
      else if (word !== undefined) all.at(-1).push(word);
      word = undefined;
    };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      const next = text[i + 1];
      if (bash && c === '\\' && next !== undefined && quote !== "'" && (!quote || /["\\$`]/.test(next))) {
        i++;
        if (next !== '\n') word = (word ?? '') + next;
      } else if (!bash && c === '`' && next !== undefined && quote !== "'") {
        i++;
        if (next !== '\n') word = (word ?? '') + next;
      } else if (!quote && ((c === '$' && /[({]/.test(next ?? '')) || c === '`')) {
        const to = endOf(text, i);
        word = (word ?? '') + text.slice(i, to + 1);
        i = to;
      } else if (quote) { if (c === quote) quote = ''; else word += c; }
      else if (c === '"' || c === "'") { quote = c; word ??= ''; }
      else if (/[\n;|&(){}<>]/.test(c)) { end(); all.push([]); }
      else if (/\s/.test(c)) end();
      else word = (word ?? '') + c;
    }
    end();
    return all;
  };

  const base = (word) => word.split(/[\\/]/).pop().toLowerCase().replace(/\.(?:exe|cmd|bat)$/, '');
  const SHELL = /^(?:bash|sh|zsh|dash|cmd|powershell|pwsh|eval|iex|invoke-expression)$/;
  /** Words that can stand in front of a command: settings, options, numbers, and programs that start another one. */
  const BEFORE = /^(?:\w+=.*|-.*|\d+\w?|sudo|command|builtin|env|exec|nohup|time|timeout|nice|xargs|then|do|else|!)$/s;
  const FILE_COMMAND = new RegExp(`^(?:${FILE_COMMANDS}|sc|ac|ni|ri|mi|cpi|rni|si)$`);
  const GIT_BLOCKED = new RegExp(`^(?:${GIT_ONLY ? GIT_HARD : GIT_HARD + '|' + GIT_WRITES})(?![\\w])`, 'i');

  /** What git is told to do: its words without the options before the verb. An alias made on the spot can stand for any verb. */
  const gitLine = (words) => {
    let i = 0;
    for (; words[i]?.startsWith('-'); i++) {
      if (/^(?:-C|-c|--git-dir|--work-tree|--namespace|--config-env|--super-prefix|--attr-source)$/.test(words[i])) i++;
      if (/^(?:--config-env=)?alias\./i.test(words[i] ?? '')) return 'alias';
    }
    return words.slice(i).join(' ');
  };

  const reasonInWords = (text, bash, depth = 0) => {
    if (depth > 9) throw new Error('commands nested too deeply');
    for (const words of commandsIn(text, bash)) {
      const git = words.findIndex((w) => base(w) === 'git');
      if (git >= 0 && GIT_BLOCKED.test(gitLine(words.slice(git + 1)))) return 'git command';
      if (!GIT_ONLY && FILE_COMMAND.test(base(words.find((w) => !BEFORE.test(w)) ?? ''))) return 'file-changing command';
      const shell = words.findIndex((w) => SHELL.test(base(w)));
      const inner = words.filter((w) => /\$\(|`/.test(w)).map((w) => w.slice(w.search(/\$\(|`/) + 1));
      if (shell >= 0) inner.push(words.slice(shell + 1).join(' '));
      for (const t of inner) {
        const why = reasonInWords(t, bash, depth + 1);
        if (why) return why;
      }
    }
    return undefined;
  };

  /** The reason a command is blocked, or undefined when it is allowed. */
  const blockReason = (command) => {
    const c = dropFdDups(command);
    for (const [name, re] of GIT_ONLY ? GIT_RULES : RULES) if (re.test(c)) return name;
    // Each line also by itself: an apostrophe in a comment (`# don't`) or in a text would otherwise hide the lines after it.
    const text = command.replace(/\r\n/g, '\n');
    const lines = text.replace(/[\\`]\n/g, '').split('\n');
    for (const t of [text, ...lines]) {
      const why = reasonInWords(t, true) ?? reasonInWords(t, false);
      if (why) return why;
    }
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
