// The manager's panel beside the field: give a goal, approve the lineup, answer what is passed up, chat, and accept
// the finished goal.
import { useEffect, useRef, useState } from 'react';
import type { BallparkState, LineupJob, TeamGoal, TeamNote } from '@bb/shared';
import { useBallpark } from '../store';
import { DugoutItemCard } from './DugoutPanel';
import { lineupStatus, ownerItems, phaseText } from './jobView';
import { useAction } from './useAction';

function GoalForm() {
  const defaultCwd = useBallpark((s) => s.state?.defaultCwd);
  const [text, setText] = useState('');
  const [typed, setCwd] = useState<string | undefined>(undefined);
  const cwd = typed ?? defaultCwd ?? '';
  const { busy, error, run } = useAction();
  return (
    <form className="jp-form" onSubmit={(e) => { e.preventDefault(); void run('/api/goal', { text: text.trim(), cwd: cwd.trim() }); }}>
      <div className="jp-title">Give the manager a goal</div>
      <label>Goal
        <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)}
          placeholder="What do you want done, and in which projects?" />
      </label>
      <label>Manager's folder
        <input value={cwd} onChange={(e) => setCwd(e.target.value)} spellCheck={false}
          placeholder="Full path of the project, or of the folder that holds them" />
      </label>
      <button type="submit" className="jp-btn primary" disabled={busy || !text.trim() || !cwd.trim()}>
        {busy ? 'Starting…' : 'Start'}
      </button>
      {error && <div className="jp-error" role="alert">{error}</div>}
    </form>
  );
}

/** A text box with one button that posts its text; cleared when the server took it. */
function Reply({ path, field = 'text', extra = {}, label, placeholder }: {
  path: string; field?: string; extra?: object; label: string; placeholder: string;
}) {
  const [text, setText] = useState('');
  const { busy, error, run } = useAction();
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      const t = text.trim();
      if (t) void run(path, { ...extra, [field]: t }).then((ok) => { if (ok) setText(''); });
    }}>
      <div className="jp-row">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
        <button className="jp-btn" type="submit" disabled={busy || !text.trim()}>{label}</button>
      </div>
      {error && <div className="jp-error" role="alert">{error}</div>}
    </form>
  );
}

function Job({ state, goal, l }: { state: BallparkState; goal: TeamGoal; l: LineupJob }) {
  const select = useBallpark((s) => s.select);
  const job = state.jobs.find((j) => j.id === l.jobId);
  const player = state.roster.find((r) => r.id === job?.playerId);
  const onField = player && state.assignments.some((a) => a.sessionId === 'job:' + job!.id);
  const waits = l.after.map((k) => goal.lineup.find((x) => x.key === k)?.title ?? k);
  return (
    <details className={l.approved ? 'tm-job' : 'tm-job new'} open={!l.approved}>
      <summary><b>{l.title}{l.play !== 'free' && ` (${l.play}, read-only)`}</b><span>{lineupStatus(l, job)}</span></summary>
      {player && (onField
        ? <button className="sp-helper" onClick={() => select(player.id)}>#{player.number} {player.name}</button>
        : <div className="jp-dim">#{player.number} {player.name}</div>)}
      {waits.length > 0 && <div>Waits for: {waits.join(', ')}</div>}
      <div className="sp-cwd">{l.folder}</div>
      <div className="dg-text">{l.task}</div>
      {l.check ? <div>Check: <code>{l.check}</code></div>
        : l.play === 'free' && <div className="tm-warn">No check: the result will only be read, not tested.</div>}
      {l.lastCheck?.output && <pre className="jp-feed">{l.lastCheck.output}</pre>}
    </details>
  );
}

function Lineup({ state, goal }: { state: BallparkState; goal: TeamGoal }) {
  const { busy, error, run } = useAction();
  // The version the owner is reading: a lineup that changes meanwhile must be looked at before it can be approved.
  const [seen, setSeen] = useState<number | undefined>(undefined);
  const open = goal.lineup.some((l) => !l.approved);
  useEffect(() => {
    setSeen((s) => (open ? s ?? goal.lineupVersion : undefined));
  }, [open, goal.lineupVersion]);
  const changed = seen !== undefined && seen !== goal.lineupVersion;
  if (!goal.lineup.length) return null;
  const live = goal.phase === 'active';
  return (
    <section className="dg" aria-label="Lineup">
      <div className="jp-title">{open && live ? 'Lineup for your approval' : 'Lineup'}</div>
      {goal.lineup.map((l) => <Job key={l.key} state={state} goal={goal} l={l} />)}
      {open && live && (
        <>
          {changed && <div className="tm-warn" role="alert">The manager changed this lineup while you were reading it.</div>}
          <button className="jp-btn primary" disabled={busy}
            onClick={() => { if (changed) setSeen(goal.lineupVersion); else void run('/api/goal/approve', { version: goal.lineupVersion }); }}>
            {changed ? "I've read the new lineup" : 'Approve lineup'}</button>
          <div className="jp-dim">Want changes? Tell the manager below.</div>
        </>
      )}
      {error && <div className="jp-error" role="alert">{error}</div>}
    </section>
  );
}

function Chat({ goal, talk }: { goal: TeamGoal; talk: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [goal.notes.length]);
  const line = (n: TeamNote) => <div key={n.id} className={`tm-note ${n.from}`}><b>{n.from === 'owner' ? 'You' : 'Manager'}</b> {n.text}</div>;
  return (
    <section aria-label="Chat with the manager">
      <div className="jp-title">Manager{goal.busy ? ' · thinking…' : ''}</div>
      <div className="tm-chat" ref={ref} role="log">{goal.notes.length ? goal.notes.map(line) : <div className="jp-dim">Nothing yet…</div>}</div>
      {talk && <Reply path="/api/goal/say" label="Send" placeholder="Talk to the manager…" />}
    </section>
  );
}

function Goal({ state, goal }: { state: BallparkState; goal: TeamGoal }) {
  const { busy, error, run } = useAction();
  const live = goal.phase === 'active' || goal.phase === 'review';
  const over = goal.phase === 'accepted' || goal.phase === 'stopped';
  const down = goal.phase === 'broken' || goal.phase === 'stopped';
  const stop = () => {
    if (window.confirm('Stop the manager and all its players? You can resume them later.')) void run('/api/goal/stop');
  };
  return (
    <>
      <div className="tm-phase">{phaseText(goal)}</div>
      <div className="dg-text">{goal.text}</div>
      {goal.phase === 'broken' && <div className="trainer-err">{goal.error || 'The session stopped.'}</div>}
      {down && <button className="jp-btn primary" disabled={busy} onClick={() => void run('/api/goal/resume')}>Resume</button>}
      {goal.report && (goal.phase === 'review' || goal.phase === 'accepted') && (
        <section className="ump" aria-label="Final report">
          <div className="jp-title">Final report</div>
          <div className="ump-report">{goal.report}</div>
          {goal.phase === 'review' && (
            <>
              <button className="jp-btn primary" disabled={busy} onClick={() => void run('/api/goal/accept')}>Accept</button>
              <Reply path="/api/goal/back" field="feedback" label="Send back" placeholder="What's missing?" />
            </>
          )}
        </section>
      )}
      {live && goal.notes.filter((n) => n.open).map((n) => (
        <div className="dg-item" key={n.id}>
          <div className="dg-kind">The manager asks you</div>
          <div className="dg-text">{n.text}</div>
          <Reply path="/api/goal/say" extra={{ note: n.id }} label="Answer" placeholder="Your answer…" />
        </div>
      ))}
      {state.jobs.filter((j) => j.goal === goal.id).flatMap((j) => ownerItems(state, j).map((d) => (
        <DugoutItemCard key={d.id} job={j} item={d} who={state.roster.find((r) => r.id === j.playerId)?.name} />
      )))}
      <Lineup state={state} goal={goal} />
      <Chat goal={goal} talk={live} />
      {!over && <button className="jp-btn danger" disabled={busy} onClick={stop}>Stop everyone</button>}
      {error && <div className="jp-error" role="alert">{error}</div>}
      {over && <GoalForm />}
    </>
  );
}

export function TeamPanel() {
  const state = useBallpark((s) => s.state);
  const open = useBallpark((s) => s.teamOpen);
  const setOpen = useBallpark((s) => s.setTeamOpen);
  if (!state) return null;
  if (!open) return <button className="jp-btn primary tm-open" onClick={() => setOpen(true)}>Manager</button>;
  return (
    <aside className="side-panel team" aria-label="Manager">
      <button className="sp-close" onClick={() => setOpen(false)} aria-label="Close">×</button>
      {state.goal ? <Goal key={state.goal.id} state={state} goal={state.goal} /> : <GoalForm />}
    </aside>
  );
}
