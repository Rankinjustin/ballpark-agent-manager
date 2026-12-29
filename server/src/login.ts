// Starting the app when the owner signs in to Windows: one entry in the owner's own Run list, which needs no admin rights.
import { execFileSync } from 'node:child_process';

const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const NAME = 'Brewers Ballpark';
/** Windows ignores a longer Run entry. */
const MAX = 260;

export interface LoginStart { on(): boolean; set(on: boolean): void }

/** `script` is this app's `login.js`; `key` another registry key (tests). Undefined where it isn't available. */
export function loginStart(script: string, key = RUN): LoginStart | undefined {
  if (process.platform !== 'win32') return undefined;
  const command = `wscript.exe //B //E:JScript "${script}"`;
  const reg = (...args: string[]) => execFileSync('reg', args, { windowsHide: true, stdio: 'pipe' });
  // Searched for, not read: reg prints in the console's code page. An entry of another copy of the app isn't this one.
  const on = () => { try { reg('query', key, '/f', command, '/d', '/e'); return true; } catch { return false; } };
  return { on, set(want) {
    if (want && command.length > MAX) throw new Error("this folder's path is too long for Windows to start the app at sign-in");
    if (want) reg('add', key, '/v', NAME, '/t', 'REG_SZ', '/d', command, '/f');
    else if (on()) reg('delete', key, '/v', NAME, '/f');
  } };
}
