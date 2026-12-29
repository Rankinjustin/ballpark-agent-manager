// Stand-in for `claude -p --input-format stream-json --output-format stream-json --verbose`.
// Writes its argv/env/cwd to fake-argv.json next to the --settings file, prints a system/init line, then answers
// each stdin user message. Cues in the message text: CRASH (stderr + exit 3), EXIT0 (silent exit 0),
// HANG (no answer), FAIL (result with is_error), HELPER (a background helper `ag1` makes tool call `h1`, and the turn ends while
// it still works, until HELPER-DONE or HELPER-SILENT). Anything else: two assistant lines and a success result.
import { renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import readline from 'node:readline';

const argv = process.argv.slice(2);
// `claude agents --json`: no session is open.
if (argv[0] === 'agents') { console.log('[]'); process.exit(0); }
const at = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
const settings = at('--settings');
if (settings) {
  const env = Object.fromEntries(['BALLPARK_JOB', 'BALLPARK_JOB_SECRET', 'BALLPARK_TOKEN', 'BALLPARK_URL',
    'MCP_TOOL_TIMEOUT']
    .map((k) => [k, process.env[k]]));
  const claudeEnv = Object.keys(process.env).filter((k) => /^CLAUDE/i.test(k));
  // Write then rename, so a reader never sees a half-written file.
  const f = join(dirname(settings), 'fake-argv.json');
  writeFileSync(f + '.tmp', JSON.stringify({ argv, env, claudeEnv, cwd: process.cwd(), pid: process.pid }));
  // On Windows the rename fails while a test is reading the old file; retry briefly.
  for (let i = 0; ; i++) {
    try { renameSync(f + '.tmp', f); break; } catch (e) {
      if (i > 100) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
}
const sid = at('--resume') ?? 'sess-' + process.pid;
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const result = (text, isError) => out({ type: 'result', subtype: isError ? 'error_during_execution' : 'success',
  is_error: isError, result: text, session_id: sid });

out({ type: 'system', subtype: 'init', session_id: sid, cwd: process.cwd(), tools: [], mcp_servers: [] });

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  let m;
  try { m = JSON.parse(line); } catch { result('bad input json', true); return; }
  if (m.type !== 'user' || m.message?.role !== 'user' || typeof m.message?.content !== 'string') {
    result('bad message shape: ' + line, true);
    return;
  }
  const text = m.message.content;
  if (text.includes('CRASH')) { process.stderr.write('boom: connection reset\n'); process.exit(3); }
  if (text.includes('EXIT0')) process.exit(0);
  if (text.includes('HANG')) return;
  const tasks = (...list) => out({ type: 'system', subtype: 'background_tasks_changed',
    tasks: [{ task_id: 'sh1', task_type: 'local_bash' }, ...list] });
  if (text.includes('HELPER-SILENT')) { tasks(); return; }
  if (text.includes('HELPER-DONE')) {
    tasks();
    out({ type: 'system', subtype: 'init', session_id: sid });
    result('late', false);
    return;
  }
  if (text.includes('HELPER')) {
    out({ type: 'system', subtype: 'task_started', task_id: 'ag1', tool_use_id: 'call1', task_type: 'local_agent' });
    tasks({ task_id: 'ag1', task_type: 'local_agent' });
    out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'h1', name: 'Bash', input: {} }] },
      parent_tool_use_id: 'call1', session_id: sid });
    result('early', false);
    return;
  }
  if (text.includes('FAIL')) { result('model overloaded', true); return; }
  out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'echo: ' + text }] },
    parent_tool_use_id: null, session_id: sid });
  out({ type: 'assistant', message: { role: 'assistant',
    content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'x.ts' } }] },
    parent_tool_use_id: null, session_id: sid });
  result('done: ' + text, false);
});
rl.on('close', () => process.exit(0));
