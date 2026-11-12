import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOOK_EVENTS, installHook, uninstallHook } from '../installHook';

// The hook command points at this checkout's hooks/ folder, wherever it is; re-run install after moving the folder.
const here = dirname(fileURLToPath(import.meta.url));
const hookScript = resolve(here, '../../../hooks/ballpark-hook.mjs').split(sep).join('/');
const COMMAND = `node "${hookScript}"`;

const args = process.argv.slice(2);
const action = args[0];
const si = args.indexOf('--settings');
const settingsFile = si >= 0 && args[si + 1]
  ? resolve(args[si + 1]!)
  // User-level settings, so every Claude Code session on this machine (any folder) reports to the ballpark.
  // CLAUDE_CONFIG_DIR is Claude Code's own override of ~/.claude.
  : join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json');

if (action !== 'install' && action !== 'uninstall') {
  console.error('usage: hook <install|uninstall> [--settings <path>]');
  process.exit(2);
}

if (action === 'install' && !existsSync(hookScript)) {
  console.error(`Hook script not found: ${hookScript}`);
  process.exit(1);
}

// The command runs through a shell, where these characters inside the quoted path would be expanded or end the quote.
if (action === 'install' && /["$`%]/.test(hookScript)) {
  console.error(`The app folder path contains one of " $ \` %, which a shell would misread: ${hookScript}\n`
    + 'Move the app to a folder without those characters and run the install again.');
  process.exit(1);
}

try {
  const r = action === 'install' ? installHook(settingsFile, COMMAND) : uninstallHook(settingsFile);
  console.log(`settings: ${settingsFile}`);
  console.log(`command:  ${COMMAND}`);
  if (!r.changed) console.log(action === 'install' ? 'Already installed; no changes.' : 'Not installed; no changes.');
  else {
    console.log(action === 'install' ? `Installed Ballpark hook for ${HOOK_EVENTS.length} events.` : 'Removed Ballpark hook entries.');
    if (r.backup) console.log(`backup:   ${r.backup}`);
  }
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
