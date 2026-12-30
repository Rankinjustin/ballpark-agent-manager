// Everything by project: who is at work, and earlier work that can go on. Projects are added and changed here.
import { useState } from 'react';
import type { Project } from '@bb/shared';
import { ALL_WORK, apiPost, NEW_PROJECT, projectKey, useBallpark } from '../store';
import { STATUS_COLOR } from '../scene/PlayerFigure';
import { statusText } from '../scene/drillLabels';
import { GitHubPart } from './GitHubPart';
import { Issues } from './Issues';
import { workByProject } from './jobView';

export function AllWork() {
  const state = useBallpark((s) => s.state);
  const select = useBallpark((s) => s.select);
  if (!state) return null;
  return (
    <>
      <div className="jp-title">All work</div>
      {workByProject(state).map(({ project, live, earlier }) => (
        <section key={project?.id ?? ''} className="group" aria-label={project?.name ?? 'Other folders'}>
          <div className="group-name">
            <b>{project?.name ?? 'Other folders'}</b>
            {project && <button className="card-link" onClick={() => select(projectKey(project.id))}>Change</button>}
          </div>
          {live.map((a) => {
            const p = state.roster.find((r) => r.id === a.playerId);
            return (
              <button key={a.sessionId} className="card-who sp-row" onClick={() => select(a.playerId)}>
                <i style={{ background: STATUS_COLOR[a.status] }} title={a.status} /><b>#{p?.number} {p?.name}</b> {statusText(a)}
              </button>
            );
          })}
          {project?.github && <Issues project={project} />}
          {earlier.length > 0 && <div className="group-sub">Continue earlier work</div>}
          {earlier.map((w) => (
            <button key={w.key} className="card-who sp-row" onClick={() => select(w.key)}><b>{w.title}</b> {!project && w.folder}</button>
          ))}
          {!live.length && !earlier.length && !project?.github && <div className="jp-dim">Nothing yet.</div>}
        </section>
      ))}
      <button className="jp-btn" onClick={() => select(NEW_PROJECT)}>Add a project</button>
      <ThisApp atLogin={state.startAtLogin} atWork={state.jobs.filter((j) => j.phase === 'working' || j.phase === 'waiting').length} />
    </>
  );
}

function ThisApp({ atLogin, atWork }: { atLogin?: boolean; atWork: number }) {
  const [error, setError] = useState('');
  const [stopped, setStopped] = useState(false);
  const post = async (path: string, body = {}) => {
    const r = await apiPost(path, body);
    setError(r.ok ? '' : r.error || `Failed (${r.status})`);
    return r.ok;
  };
  const stop = () => {
    const jobs = atWork ? `${atWork === 1 ? 'The unfinished job' : `The ${atWork} unfinished jobs`} can be resumed later. ` : '';
    if (window.confirm(`Stop the ballpark? ${jobs}Your terminal sessions go on. Start it again with npm start.`)) void post('/api/quit').then(setStopped);
  };
  if (stopped) return <div className="card-note" role="status">The ballpark is stopped. Start it again with npm start.</div>;
  return (
    <section className="group" aria-label="This app">
      <div className="group-name"><b>This app</b></div>
      {atLogin === undefined ? <div className="jp-dim">Starting when you sign in isn't available on this system yet.</div> : (
        <label className="jp-check">
          <input type="checkbox" checked={atLogin} onChange={(e) => void post('/api/login', { on: e.target.checked })} />Start when I sign in to Windows, without a window
        </label>
      )}
      <button className="jp-btn" onClick={stop}>Stop the ballpark</button>
      {error && <div className="jp-error" role="alert">{error}</div>}
    </section>
  );
}

export function ProjectForm({ project }: { project?: Project }) {
  const select = useBallpark((s) => s.select);
  const [p, setP] = useState({ name: '', folder: '', check: '', setup: '', copies: false, github: undefined as Project['github'], ...project });
  const [error, setError] = useState('');
  const send = async (path: string, body: unknown, next: string) => {
    const r = await apiPost(path, body);
    if (r.ok) select(next); else setError(r.error || `Failed (${r.status})`);
  };
  const field = (k: 'name' | 'folder' | 'check' | 'setup', label: string, placeholder: string) => (
    <label>{label}
      <input value={p[k]} onChange={(e) => setP({ ...p, [k]: e.target.value })} aria-label={label} placeholder={placeholder} spellCheck={false} />
    </label>
  );
  const sent = () => {
    const g = p.copies ? p.github : undefined, tested = !!p.check.trim();
    return { ...p, github: g && { ...g, noPlan: g.noPlan && tested, pr: g.pr && tested } };
  };
  return (
    <form className="jp-form" onSubmit={(e) => { e.preventDefault(); void send('/api/projects', sent(), ALL_WORK); }}>
      <div className="jp-title">{project ? 'Change project' : 'Add a project'}</div>
      {field('name', 'Name', 'My shop')}
      {field('folder', 'Folder', 'Full path of the project folder')}
      {field('check', 'Check command (optional)', 'npm test')}
      <div className="card-note">Runs by itself each time a Free task finishes; the result is on the card.</div>
      <label className="jp-check"><input type="checkbox" checked={p.copies} onChange={(e) => setP({ ...p, copies: e.target.checked })} />Jobs may work in their own copy</label>
      {p.copies && field('setup', 'Setup command for a new copy (optional)', 'npm install')}
      {p.copies && <div className="card-note">A copy starts from the last commit. Uncommitted and git-ignored files (.env, local settings) aren't in it; the setup command can bring them.</div>}
      {p.copies && <GitHubPart p={p} setP={setP} />}
      <button className="jp-btn primary" disabled={!p.name.trim() || !p.folder.trim()}>Save</button>
      {project && (
        <button type="button" className="jp-btn" onClick={() => {
          if (window.confirm(`Take ${project.name} off the list? Its folder and its copies stay as they are.`)) void send(`/api/projects/${project.id}/remove`, {}, ALL_WORK);
        }}>Take off the list</button>
      )}
      {error && <div className="jp-error" role="alert">{error}</div>}
    </form>
  );
}
