// The left side: what players report or ask, in the order they stand in line. This is the only place to answer them.
import { useEffect, useState } from 'react';
import { cards, type BallparkState, type Card } from '@bb/shared';
import { isFootball, SPORT } from '../scene/sport';
import { ALL_WORK, apiFetch, NEW_JOB, useBallpark } from '../store';
import { CopyBox } from './CopyBox';
import { cardHead, deliveryNote, issueUrl } from './jobView';
import { useAction } from './useAction';
import { useDraft } from './useDraft';

const KIND_LABEL: Record<Card['kind'], string> = {
  question: 'Question', plan: 'Plan for approval', permission: 'Permission', result: 'Finished', broke: 'Broke down',
};
/** The text box of a card: its hint and its button. */
const WRITE: Partial<Record<Card['kind'], [string, string]>> = {
  question: ['Your answer…', 'Answer'], plan: ['Or say what to change…', 'Send feedback'],
  result: ['Reply to send him back to work…', 'Reply'],
};

function CardView({ card, state }: { card: Card; state: BallparkState }) {
  const select = useBallpark((s) => s.select);
  const [text, setText] = useDraft('card:' + card.id);
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [full, setFull] = useState('');
  const { busy, error, setError, run } = useAction();
  const { kind, jobId, playerId, questions } = card;
  const label = card.background ? 'Still running' : KIND_LABEL[kind];
  const head = cardHead(state, card);
  const job = state.jobs.find((j) => j.id === jobId);
  const base = jobId ? `/api/jobs/${jobId}` : `/api/terminals/${card.sessionId}`;
  const request = `${base}/${jobId ? `dugout/${card.id}/answer` : `asks/${card.id}`}`;
  const yesNo = (yes: boolean) => run(request, { answer: !yes ? 'deny' : jobId && kind === 'plan' ? 'approved' : 'allow' });
  const send = async () => {
    const t = text.trim();
    // Claude Code has no free text as an answer: it goes along with a no.
    if (kind === 'result' ? await run(`${base}/${jobId ? 'reply' : 'message'}`, { text: t })
      : await run(request, jobId ? { answer: t } : { answer: 'deny', message: t })) setText('');
  };
  const write = questions ? ['None of these? Tell him…', 'Send'] : WRITE[kind];
  // The other buttons don't send the text, so they wait until it is sent or cleared.
  const typed = !!write && !!text.trim();
  const pick = (q: string, label: string, multi?: boolean) => setPicked((old) => {
    const now = old[q] ?? [];
    return { ...old, [q]: !multi ? [label] : now.includes(label) ? now.filter((x) => x !== label) : [...now, label] };
  });
  const showAll = async () => {
    try {
      const lines = await (await apiFetch(`${base}/conversation`)).json() as { who: string; text: string }[];
      setFull(lines.filter((l) => l.who === 'player').pop()?.text ?? card.text);
    } catch (e) { setError((e as Error).message); }
  };
  const note = kind === 'result' && card.sessionId ? deliveryNote(state.terminals?.[card.sessionId]) : '';
  return (
    <article className={`card ${kind}`} aria-label={`${label}: ${head.who}`}>
      <div className="dg-kind">{label}</div>
      <button className="card-who" disabled={!playerId} onClick={() => select(playerId ?? null)}>
        <b>{head.who}</b> {head.where}
      </button>
      {head.helper && <div className="card-what">{head.helper}</div>}
      {head.what && <div className="card-what">{job?.issue ? <a href={issueUrl(job.issue)} target="_blank" rel="noreferrer">{head.what}</a> : head.what}</div>}
      {card.background && <div className="card-note">In the background: {card.background}</div>}
      {questions ? questions.map((q) => (
        <fieldset key={q.question}>
          <legend>{q.question}</legend>
          {q.options.map((o) => (
            <label key={o.label}>
              <input type={q.multi ? 'checkbox' : 'radio'} name={card.id + q.question}
                checked={picked[q.question]?.includes(o.label) ?? false} onChange={() => pick(q.question, o.label, q.multi)} />
              <span>{o.label}{o.description && <small>{o.description}</small>}</span>
            </label>
          ))}
        </fieldset>
      )) : <div className="dg-text">{full || card.text || '(no text)'}{card.cut && kind === 'result' && !full && '…'}</div>}
      {card.cut && kind === 'result' && !full && <button className="card-link" onClick={() => void showAll()}>Show all</button>}
      {card.cut && kind !== 'result' && card.sessionId && <div className="card-note">Answer this one in the terminal, or deny it here.</div>}
      {note && <div className="card-note">{note}</div>}
      {kind === 'result' && job && <CopyBox job={job} />}
      <div className="jp-row">
        {questions && (
          <button className="jp-btn primary" disabled={busy || typed || !questions.every((q) => picked[q.question]?.length)}
            onClick={() => void run(request, { answers: Object.fromEntries(questions.map((q) => [q.question, picked[q.question]!.join(', ')])) })}>
            Answer
          </button>
        )}
        {(kind === 'permission' || kind === 'plan') && !card.cut && (
          <button className="jp-btn primary" disabled={busy || typed} onClick={() => void yesNo(true)}>{kind === 'plan' ? 'Approve' : 'Allow'}</button>
        )}
        {kind === 'permission' && <button className="jp-btn danger" disabled={busy} onClick={() => void yesNo(false)}>Deny</button>}
        {kind === 'broke' && <button className="jp-btn primary" disabled={busy} onClick={() => void run(`${base}/resume`)}>Resume</button>}
      </div>
      {write && (
        <textarea rows={1} value={text} onChange={(e) => setText(e.target.value)} aria-label={write[1]} placeholder={write[0]} />
      )}
      <div className="jp-row">
        {write && <button className="jp-btn" disabled={busy || !typed} onClick={() => void send()}>{write[1]}</button>}
        {(kind === 'result' || kind === 'broke') && (
          <button className="jp-btn" disabled={busy || typed} onClick={() => void run(`${base}/dismiss`)}>Dismiss</button>
        )}
      </div>
      {write && typed && (questions || kind !== 'question') && <div className="card-note">Only “{write[1]}” sends what you typed. Clear the box to use the other button.</div>}
      {error && <div className="jp-error" role="alert">{error}</div>}
    </article>
  );
}

export function Cards() {
  const state = useBallpark((s) => s.state);
  const select = useBallpark((s) => s.select);
  const { busy, error, run } = useAction();
  const list = state ? cards(state) : [];
  const waiting = list.filter((c) => !c.background).length;
  // Seen on the tab while another one is open.
  useEffect(() => { document.title = (waiting ? `(${waiting}) ` : '') + SPORT.words.title; }, [waiting]);
  if (!state) return null;
  return (
    <section className="cards" aria-label="Reports to the manager">
      <div className="jp-row">
        <button className="jp-btn primary" onClick={() => select(NEW_JOB)}>New job</button>
        <button className="jp-btn solid" onClick={() => select(ALL_WORK)}>All work</button>
        <button className="jp-btn solid" disabled={busy} title="Everyone stays, with a player of the other team"
          onClick={() => void run('/api/sport', { sport: isFootball ? 'baseball' : 'football' })}>{isFootball ? '⚾' : '🏈'} {isFootball ? 'Baseball' : 'Football'}</button>
      </div>
      {error && <div className="jp-error" role="alert">{error}</div>}
      {state.notice && <div className="jp-error" role="alert">{state.notice}</div>}
      {waiting > 0 && <div className="jp-title" role="status">{waiting} waiting on you</div>}
      {list.map((c) => <CardView key={c.id} card={c} state={state} />)}
    </section>
  );
}
