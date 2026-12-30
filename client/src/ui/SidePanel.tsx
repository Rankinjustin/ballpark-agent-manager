// HTML overlay for the selected player, or for a job or session that has none any more.
import { useEffect, useRef, useState } from 'react';
import type { Job, Play } from '@bb/shared';
import { ALL_WORK, NEW_JOB, projectKey, useBallpark } from '../store';
import { STATUS_COLOR } from '../scene/PlayerFigure';
import { placements } from '../scene/placements';
import { drillLabel, statusText } from '../scene/drillLabels';
import { formatDuration } from './format';
import { helperBadge } from './jobView';
import { AllWork, ProjectForm } from './AllWork';
import { CopyBox } from './CopyBox';
import { JobForm } from './JobForm';
import { SessionPage } from './SessionPage';
import { useAction } from './useAction';

const PLAY_LABEL: Record<Play, string> = { research: 'Research', review: 'Review', free: 'Free task' };
const FEED_LINES = 50;

/** The live feed (last 50 lines, kept scrolled to the bottom) and Stop. */
function JobControls({ job }: { job: Job }) {
  const { busy, error, run } = useAction();
  const feedRef = useRef<HTMLDivElement>(null);
  const lines = job.feed.slice(-FEED_LINES);
  useEffect(() => {
    const f = feedRef.current;
    if (f) f.scrollTop = f.scrollHeight;
  }, [job.feed.length]);
  const stop = () => {
    if (window.confirm('Stop this player in the middle of his work?')) void run(`/api/jobs/${job.id}/dismiss`, { stop: true });
  };
  if (job.phase !== 'working' && job.phase !== 'waiting') return null;
  return (
    <>
      <div className="jp-feed" ref={feedRef} aria-label="Live feed">
        {lines.length ? lines.map((l, i) => <div key={job.feed.length - lines.length + i}>{l}</div>)
          : <div className="jp-dim">Nothing yet…</div>}
      </div>
      <button className="jp-btn danger" disabled={busy} onClick={stop}>Stop the player</button>
      {error && <div className="jp-error" role="alert">{error}</div>}
    </>
  );
}

export function SidePanel() {
  const selected = useBallpark((s) => s.selected);
  const state = useBallpark((s) => s.state);
  const select = useBallpark((s) => s.select);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Escape in a text box leaves the selection alone.
      if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        select(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [select]);

  if (!state || !selected) return null;
  const form = selected === NEW_JOB ? <JobForm /> : selected === ALL_WORK ? <AllWork />
    : selected.startsWith(projectKey('')) ? <ProjectForm key={selected} project={state.projects?.find((p) => projectKey(p.id) === selected)} /> : null;
  if (form) {
    return (
      <aside className="side-panel wide" aria-label="Jobs and projects">
        <button className="sp-close" onClick={() => select(null)} aria-label="Close">×</button>
        {form}
      </aside>
    );
  }
  // A dismissed job or a closed session is selected by its own key: it has no player.
  const a = state.assignments.find((x) => x.playerId === selected || x.sessionId === selected);
  const player = state.roster.find((p) => p.id === (a?.playerId ?? selected));
  const key = a?.sessionId ?? (player ? undefined : selected);
  const job = state.jobs.find((j) => 'job:' + j.id === key);
  const terminal = key ? state.terminals?.[key] : undefined;
  if (!player && !job && !terminal) return null;
  const helper = a ? helperBadge(state, a) : undefined;
  const folder = a?.cwd || job?.cwd || terminal?.cwd;
  // Same placement rule the field uses, so the drill shown matches what he is doing (rotates every 90 s).
  const target = placements(state, now).find((x) => x.player.id === player?.id)?.target;
  return (
    <aside className={key ? 'side-panel wide' : 'side-panel'} aria-label="Selected player">
      <button className="sp-close" onClick={() => select(null)} aria-label="Close">×</button>
      <div className="sp-head">
        {player && <span className="sp-num">{player.number}</span>}
        <div>
          <div className="sp-name">{player ? player.name : (job?.task ?? terminal?.title) || 'A closed session'}</div>
          <div className="sp-pos">{player ? player.position : job ? 'Dismissed' : 'Closed in the terminal'}</div>
        </div>
      </div>
      {helper && (
        <button className="sp-helper" disabled={!helper.parentId}
          onClick={() => helper.parentId && select(helper.parentId)}>{helper.text}</button>
      )}
      {a && (
        <div className="sp-row">
          <i style={{ background: STATUS_COLOR[a.status] }} /><b style={{ color: STATUS_COLOR[a.status] }}>{a.status.toUpperCase()}</b> {statusText(a)}
        </div>
      )}
      {folder && <div className="sp-cwd">{folder}</div>}
      {key && !a?.parentSessionId && <SessionPage key={key} sessionKey={key} state={state} />}
      {job && <CopyBox job={job} />}
      {job && <JobControls job={job} />}
      {a ? (
        <details>
          <summary>Details</summary>
          <dl>
            <dt>Source</dt>
            <dd><span className={`sp-src ${a.source}`}>{a.source}</span></dd>
            {job ? (
              <>
                <dt>Play</dt>
                <dd>{PLAY_LABEL[job.play]}</dd>
                <dt>Task</dt>
                <dd className="sp-task">{job.task}</dd>
                <dt>Step</dt>
                <dd>{job.step || '—'}</dd>
              </>
            ) : (
              <>
                <dt>Job</dt>
                <dd>{a.label || '—'}</dd>
              </>
            )}
            <dt>Drill</dt>
            <dd>{target ? drillLabel(target) : '—'}</dd>
            <dt>Doing now</dt>
            <dd>{a.lastActivity || '—'}</dd>
            <dt>Time on the job</dt>
            <dd>{formatDuration(now - a.startedAt)}</dd>
          </dl>
        </details>
      ) : !key && <p className="sp-free">{drillLabel('dugout')} — available</p>}
    </aside>
  );
}
