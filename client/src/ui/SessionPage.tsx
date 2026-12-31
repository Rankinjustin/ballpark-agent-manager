// What one job or terminal session said and changed, a box to write to it, and moving it between the terminal and the app.
import { useEffect, useRef, useState } from 'react';
import { MAX_WAKES, type BallparkState, type ConversationLine, type Job } from '@bb/shared';
import { SPORT } from '../scene/sport';
import { apiFetch, apiPost, useBallpark } from '../store';
import { STATUS_COLOR } from '../scene/PlayerFigure';
import { deliveryNote, startErrorText } from './jobView';
import { useAction } from './useAction';
import { useDraft } from './useDraft';

function useConversation(sid: string | undefined, stamp: unknown): ConversationLine[] {
  const [lines, setLines] = useState<ConversationLine[]>([]);
  useEffect(() => {
    if (!sid) return;
    let on = true;
    apiFetch(`/api/terminals/${sid}/conversation`).then((r) => (r.ok ? r.json() : [])).then((l) => { if (on) setLines(l); }, () => { /* next change */ });
    return () => { on = false; };
  }, [sid, stamp]);
  return lines;
}

/** Ends the job's process, so that the session can be opened in a terminal; its page then shows how. */
function ToTerminal({ job }: { job: Job }) {
  const select = useBallpark((s) => s.select);
  const { busy, error, run } = useAction();
  if (!job.sessionId) return null;
  if (job.phase === 'resting') {
    return (
      <details>
        <summary>Continue in a terminal</summary>
        <div className="card-note">Run these two lines there. The {SPORT.words.place}'s block on commit and push doesn't apply in a terminal.</div>
        <pre className="sp-code">{`cd "${job.cwd}"\nclaude --resume ${job.sessionId}`}</pre>
      </details>
    );
  }
  const go = async () => {
    const midWork = job.phase === 'working' || job.phase === 'waiting';
    if (midWork && !window.confirm('He is in the middle of his work. Stop him and continue in a terminal?')) return;
    if (await run(`/api/jobs/${job.id}/dismiss`, { stop: midWork })) select('job:' + job.id);
  };
  return (
    <>
      <button className="card-link" disabled={busy} onClick={() => void go()}>Continue in a terminal instead</button>
      {error && <div className="jp-error" role="alert">{error}</div>}
    </>
  );
}

/** A terminal session goes on as a player. The server refuses while it is still open there. */
function ContinueHere({ sid, waiting }: { sid: string; waiting: string }) {
  const select = useBallpark((s) => s.select);
  const [text, setText] = useDraft('continue:' + sid, waiting);
  const [plan, setPlan] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    const r = await apiPost('/api/jobs', { sessionId: sid, task: text.trim(), plan });
    setBusy(false);
    if (r.ok) { setText(''); select((r.data as { playerId: string }).playerId); }
    else setError(startErrorText(r.status, r.error));
  };
  return (
    <form className="jp-form" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <div className="card-note">Close it in the terminal first. He goes on here with everything he knows.</div>
      <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} aria-label="What he does next" placeholder="What should he do next?" />
      <label className="jp-check"><input type="checkbox" checked={plan} onChange={(e) => setPlan(e.target.checked)} />Show me the plan first</label>
      <button className="jp-btn primary" disabled={busy || !text.trim()}>Continue here</button>
      {error && <div className="jp-error" role="alert">{error}</div>}
    </form>
  );
}

/** `sessionKey`: a session id, or `job:<id>`. */
export function SessionPage({ sessionKey, state }: { sessionKey: string; state: BallparkState }) {
  const select = useBallpark((s) => s.select);
  const [text, setText] = useDraft('say:' + sessionKey);
  const { busy, error, run } = useAction();
  const box = useRef<HTMLDivElement>(null);
  const job = state.jobs.find((j) => 'job:' + j.id === sessionKey);
  const terminal = job ? undefined : state.terminals?.[sessionKey];
  const lines = useConversation(job ? job.sessionId : terminal && sessionKey, job ? job.phase + job.dugout.length : terminal?.updatedAt);
  const talk = lines.filter((l) => l.who !== 'file');
  const files = lines.filter((l) => l.who === 'file');
  const helpers = state.assignments.filter((a) => a.parentSessionId === sessionKey);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [talk.length]);
  if (!job && !terminal) {
    return <p className="card-note">This session can't be read or answered here: it isn't in a terminal, or it started before the {SPORT.words.place}'s hook was installed.</p>;
  }
  // Anything he waits for is answered on his card.
  const canWrite = job ? job.phase === 'working' || job.phase === 'resting' : !terminal!.ended;
  const send = async () => {
    if (await run(job ? `/api/jobs/${job.id}/reply` : `/api/terminals/${sessionKey}/message`, { text: text.trim() })) setText('');
  };
  const queue = terminal?.queue ?? [];
  const waiting = queue.map((m) => m.text).join('\n\n');
  return (
    <>
      <div className="talk" ref={box} role="log" aria-label="Conversation">
        {talk.length ? talk.map((l, i) => <div key={i} className={`talk-line ${l.who}`}>{l.text}</div>) : <div className="jp-dim">Nothing said yet.</div>}
      </div>
      {queue.length > 0 && (
        <section className="dg" aria-label="Messages on their way">
          <div className="jp-title">{terminal!.ended ? 'Never got there' : 'On its way'}</div>
          {queue.map((m) => <div key={m.at} className="dg-text">{m.text}</div>)}
        </section>
      )}
      {canWrite && (
        <form className="jp-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} aria-label="Message" placeholder="Write to him…" />
          <button className="jp-btn" disabled={busy || !text.trim()}>{job?.phase === 'resting' ? 'Call him back' : 'Send'}</button>
          {terminal && (
            <div className="card-note">
              {deliveryNote(terminal)} {terminal.wakes < MAX_WAKES && `${MAX_WAKES - terminal.wakes} of ${MAX_WAKES} messages left until you type in that terminal.`}
            </div>
          )}
        </form>
      )}
      {error && <div className="jp-error" role="alert">{error}</div>}
      {terminal && (terminal.ended ? <ContinueHere sid={sessionKey} waiting={waiting} />
        : <details><summary>Continue here instead of in the terminal</summary><ContinueHere sid={sessionKey} waiting={waiting} /></details>)}
      {job && <ToTerminal job={job} />}
      {helpers.length > 0 && (
        <section>
          <div className="jp-title">Helpers</div>
          {helpers.map((h) => {
            const p = state.roster.find((r) => r.id === h.playerId);
            return (
              <button key={h.sessionId} className="card-who sp-row" onClick={() => select(h.playerId)}>
                <i style={{ background: STATUS_COLOR[h.status] }} /><b>#{p?.number} {p?.name}</b> {h.agentType} · {h.status}
              </button>
            );
          })}
        </section>
      )}
      {files.length > 0 && (
        <details open={files.length <= 8}>
          <summary>{files.length} {files.length === 1 ? 'file' : 'files'} edited</summary>
          {files.map((f) => <div key={f.text} className="sp-cwd">{f.text}</div>)}
          <div className="card-note">Files changed by commands he ran aren't listed.</div>
        </details>
      )}
    </>
  );
}
