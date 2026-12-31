// "New job": what the manager sends a player out with; Start posts /api/jobs. The server picks the player.
import { useState } from 'react';
import { projectOf, type Play } from '@bb/shared';
import { apiPost, NEW_PROJECT, useBallpark } from '../store';
import { startErrorText } from './jobView';
import { useDraft } from './useDraft';

const PLAYS: [Play, string][] = [['research', 'Research'], ['review', 'Review'], ['free', 'Free task']];

export function JobForm() {
  const select = useBallpark((s) => s.select);
  const [play, setPlay] = useState<Play>('research');
  const [plan, setPlan] = useState(true);
  const projects = useBallpark((s) => s.state?.projects) ?? [];
  const jobs = useBallpark((s) => s.state?.jobs) ?? [];
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  // No project: a folder typed below.
  const project = projects.find((p) => p.id === (chosen ?? projects[0]?.id));
  const taken = !!project && jobs.some((j) => j.play === 'free' && j.phase !== 'resting' && !j.copy && projectOf(projects, j)?.id === project.id);
  const [ownCopy, setOwnCopy] = useState<boolean | undefined>(undefined);
  const copy = play === 'free' && !!project?.copies && (ownCopy ?? taken);
  const [task, setTask] = useDraft('new-job');
  const defaultCwd = useBallpark((s) => s.state?.defaultCwd);
  const [typed, setCwd] = useState<string | undefined>(undefined);
  const cwd = typed ?? defaultCwd ?? '';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const start = async () => {
    setBusy(true);
    setError('');
    const r = await apiPost('/api/jobs', { play, task: task.trim(), ...(project ? { projectId: project.id, copy } : { cwd: cwd.trim() }), plan });
    setBusy(false);
    if (r.ok) { setTask(''); select((r.data as { playerId: string }).playerId); }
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
      {projects.length > 0 && (
        <label>Project
          <select value={project?.id ?? ''} onChange={(e) => { setChosen(e.target.value); setOwnCopy(undefined); }} aria-label="Project">
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value="">Another folder…</option>
          </select>
        </label>
      )}
      {!project && (
        <label>Working folder
          <input value={cwd} onChange={(e) => setCwd(e.target.value)} aria-label="Working folder" spellCheck={false}
            placeholder="Full path of the project folder" />
        </label>
      )}
      <button type="button" className="card-link" onClick={() => select(NEW_PROJECT)}>Add a project</button>
      {play === 'free' && (
        <label className="jp-check">
          <input type="checkbox" checked={plan} onChange={(e) => setPlan(e.target.checked)} />Show me the plan first
        </label>
      )}
      {play === 'free' && project?.copies && (
        <label className="jp-check">
          <input type="checkbox" checked={copy} onChange={(e) => setOwnCopy(e.target.checked)} />In his own copy
        </label>
      )}
      {copy && <div className="card-note">{taken && 'Another player is working in the real folder. '}A copy starts from the last commit, without uncommitted work.</div>}
      <button type="submit" className="jp-btn primary" disabled={busy || !task.trim() || !(project || cwd.trim())}>
        {busy ? 'Starting…' : 'Start'}
      </button>
      {error && <div className="jp-error" role="alert">{error}</div>}
    </form>
  );
}
