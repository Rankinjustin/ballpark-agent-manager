// HTML overlay for the selected player.
import { useEffect, useRef, useState } from 'react';
import type { Job, Play } from '@bb/shared';
import { useBallpark } from '../store';
import { STATUS_COLOR } from '../scene/PlayerFigure';
import { placements } from '../scene/layout';
import { drillLabel, statusText } from '../scene/drillLabels';
import { formatDuration } from './format';
import { helperBadge, jobActions, jobForPlayer } from './jobView';
import { JobForm } from './JobForm';
import { DugoutPanel } from './DugoutPanel';
import { ResultPanel } from './ResultPanel';
import { useAction } from './useAction';

const PLAY_LABEL: Record<Play, string> = { research: 'Research', review: 'Review', free: 'Free task' };
const FEED_LINES = 50;

/** The live feed (last 50 lines, kept scrolled to the bottom), a message box and Stop, plus the trainer's room. */
function JobControls({ job }: { job: Job }) {
  const actions = jobActions(job);
  const [talk, setTalk] = useState('');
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
  return (
    <>
      {job.phase === 'broken' && (
        <section className="trainer" aria-label="Trainer's room">
          <div className="jp-title">Trainer's room</div>
          <div className="trainer-err">{job.error || 'The session stopped.'}</div>
          <button className="jp-btn primary" disabled={busy} onClick={() => void run(`/api/jobs/${job.id}/resume`)}>
            Resume
          </button>
          <button className="jp-btn" disabled={busy} onClick={() => void run(`/api/jobs/${job.id}/dismiss`)}>Dismiss</button>
        </section>
      )}
      <div className="jp-feed" ref={feedRef} aria-label="Live feed">
        {lines.length ? lines.map((l, i) => <div key={job.feed.length - lines.length + i}>{l}</div>)
          : <div className="jp-dim">Nothing yet…</div>}
      </div>
      {job.phase === 'working' && (
        <form className="jp-row" onSubmit={(e) => {
          e.preventDefault();
          const t = talk.trim();
          if (t) void run(`/api/jobs/${job.id}/reply`, { text: t }).then((ok) => { if (ok) setTalk(''); });
        }}>
          <input value={talk} onChange={(e) => setTalk(e.target.value)} placeholder="Talk to him…" aria-label="Talk" />
          <button className="jp-btn" type="submit" disabled={busy || !talk.trim()}>Talk</button>
        </form>
      )}
      {actions.includes('stop') && (
        <button className="jp-btn danger" disabled={busy} onClick={stop}>Stop the player</button>
      )}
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

  const player = selected ? state?.roster.find((p) => p.id === selected) : undefined;
  if (!player || !state) return null;
  const a = state.assignments.find((x) => x.playerId === player.id);
  const job = jobForPlayer(state, player.id);
  const helper = a ? helperBadge(state, a) : undefined;
  // Same placement rule the field uses, so the drill shown matches what he is doing (rotates every 90 s).
  const target = placements(state, now).find((x) => x.player.id === player.id)?.target;
  return (
    <aside className={job ? 'side-panel wide' : 'side-panel'} aria-label="Selected player">
      <button className="sp-close" onClick={() => select(null)} aria-label="Close">×</button>
      <div className="sp-head">
        <span className="sp-num">{player.number}</span>
        <div>
          <div className="sp-name">{player.name}</div>
          <div className="sp-pos">{player.position}</div>
        </div>
      </div>
      {helper && (
        <button className="sp-helper" disabled={!helper.parentId}
          onClick={() => helper.parentId && select(helper.parentId)}>{helper.text}</button>
      )}
      {job && <DugoutPanel job={job} />}
      {job?.phase === 'finished' && <ResultPanel job={job} />}
      {a ? (
        <dl>
          <dt>Goal</dt>
          <dd className="sp-goal">{statusText(a) || '—'}</dd>
          <dt>Status</dt>
          <dd style={{ color: STATUS_COLOR[a.status] }}>
            <i style={{ background: STATUS_COLOR[a.status] }} />{a.status.toUpperCase()}
          </dd>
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
          <dt>Folder</dt>
          <dd className="sp-cwd">{a.cwd || '—'}</dd>
          <dt>Time on the job</dt>
          <dd>{formatDuration(now - a.startedAt)}</dd>
        </dl>
      ) : (
        <>
          <p className="sp-free">In the dugout — available</p>
          <JobForm playerId={player.id} />
        </>
      )}
      {job && <JobControls job={job} />}
    </aside>
  );
}
