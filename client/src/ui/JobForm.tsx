// "Hand him a job": play, task and folder for an idle player; Start posts /api/jobs.
import { useState } from 'react';
import type { Play } from '@bb/shared';
import { apiPost, useBallpark } from '../store';
import { startErrorText } from './jobView';

const PLAYS: [Play, string][] = [['research', 'Research'], ['review', 'Review'], ['free', 'Free task']];

export function JobForm({ playerId }: { playerId: string }) {
  const [play, setPlay] = useState<Play>('research');
  const [task, setTask] = useState('');
  const defaultCwd = useBallpark((s) => s.state?.defaultCwd);
  const [typed, setCwd] = useState<string | undefined>(undefined);
  const cwd = typed ?? defaultCwd ?? '';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const start = async () => {
    setBusy(true);
    setError('');
    const r = await apiPost('/api/jobs', { playerId, play, task: task.trim(), cwd: cwd.trim() });
    setBusy(false);
    if (!r.ok) setError(startErrorText(r.status, r.error));
  };
  return (
    <form className="jp-form" onSubmit={(e) => { e.preventDefault(); void start(); }}>
      <div className="jp-title">Hand him a job</div>
      <div className="jp-plays" role="radiogroup" aria-label="Play">
        {PLAYS.map(([k, label]) => (
          <button type="button" key={k} role="radio" aria-checked={play === k}
            className={play === k ? 'jp-play on' : 'jp-play'} onClick={() => setPlay(k)}>{label}</button>
        ))}
      </div>
      <label>Task
        <textarea value={task} onChange={(e) => setTask(e.target.value)} rows={4} aria-label="Task"
          placeholder={play === 'review' ? 'Branch or ticket to review' : 'What should he do?'} />
      </label>
      <label>Working folder
        <input value={cwd} onChange={(e) => setCwd(e.target.value)} aria-label="Working folder" spellCheck={false}
          placeholder="Full path of the project folder" />
      </label>
      <button type="submit" className="jp-btn primary" disabled={busy || !task.trim() || !cwd.trim()}>
        {busy ? 'Starting…' : 'Start'}
      </button>
      {error && <div className="jp-error" role="alert">{error}</div>}
    </form>
  );
}
