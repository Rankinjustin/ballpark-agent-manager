// "New job": what the manager sends a player out with; Start posts /api/jobs. The server picks the player.
import { useState } from 'react';
import type { Play } from '@bb/shared';
import { apiPost, useBallpark } from '../store';
import { earlierWork, startErrorText } from './jobView';

const PLAYS: [Play, string][] = [['research', 'Research'], ['review', 'Review'], ['free', 'Free task']];

export function EarlierWork() {
  const state = useBallpark((s) => s.state);
  const select = useBallpark((s) => s.select);
  const list = state ? earlierWork(state) : [];
  if (!list.length) return null;
  return (
    <section className="earlier" aria-label="Continue earlier work">
      <div className="jp-title">Continue earlier work</div>
      {list.map((w) => (
        <button key={w.key} className="card-who sp-row" onClick={() => select(w.key)}><b>{w.title}</b> {w.folder}</button>
      ))}
    </section>
  );
}

export function JobForm() {
  const select = useBallpark((s) => s.select);
  const [play, setPlay] = useState<Play>('research');
  const [plan, setPlan] = useState(true);
  const [task, setTask] = useState('');
  const defaultCwd = useBallpark((s) => s.state?.defaultCwd);
  const [typed, setCwd] = useState<string | undefined>(undefined);
  const cwd = typed ?? defaultCwd ?? '';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const start = async () => {
    setBusy(true);
    setError('');
    const r = await apiPost('/api/jobs', { play, task: task.trim(), cwd: cwd.trim(), plan });
    setBusy(false);
    if (r.ok) select((r.data as { playerId: string }).playerId);
    else setError(startErrorText(r.status, r.error));
  };
  return (
    <form className="jp-form" onSubmit={(e) => { e.preventDefault(); void start(); }}>
      <div className="jp-title">New job</div>
      <div className="jp-plays" role="radiogroup" aria-label="Play">
        {PLAYS.map(([k, label]) => (
          <button type="button" key={k} role="radio" aria-checked={play === k}
            className={play === k ? 'jp-play on' : 'jp-play'} onClick={() => setPlay(k)}>{label}</button>
        ))}
      </div>
      <label>Task
        <textarea value={task} onChange={(e) => setTask(e.target.value)} rows={4} aria-label="Task" autoFocus
          placeholder={play === 'review' ? 'Branch or ticket to review' : 'What should he do?'} />
      </label>
      <label>Working folder
        <input value={cwd} onChange={(e) => setCwd(e.target.value)} aria-label="Working folder" spellCheck={false}
          placeholder="Full path of the project folder" />
      </label>
      {play === 'free' && (
        <label className="jp-check">
          <input type="checkbox" checked={plan} onChange={(e) => setPlan(e.target.checked)} />Show me the plan first
        </label>
      )}
      <button type="submit" className="jp-btn primary" disabled={busy || !task.trim() || !cwd.trim()}>
        {busy ? 'Starting…' : 'Start'}
      </button>
      {error && <div className="jp-error" role="alert">{error}</div>}
    </form>
  );
}
