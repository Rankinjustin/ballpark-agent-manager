// The dugout conversation: a job's open questions, plans and permission prompts, each with its answer controls.
import { useState } from 'react';
import type { DugoutItem, Job } from '@bb/shared';
import { useBallpark } from '../store';
import { openItems, ownerItems } from './jobView';
import { useAction } from './useAction';

const KIND_LABEL: Record<DugoutItem['kind'], string> = {
  question: 'Question', plan: 'Plan for approval', permission: 'Permission',
};

export function DugoutItemCard({ job, item, who }: { job: Job; item: DugoutItem; who?: string }) {
  const [text, setText] = useState('');
  const { busy, error, run } = useAction();
  const answer = (a: string) => run(`/api/jobs/${job.id}/dugout/${item.id}/answer`, { answer: a });
  return (
    <div className={`dg-item ${item.kind}`}>
      <div className="dg-kind">{KIND_LABEL[item.kind]}{who ? ` · ${who}` : ''}</div>
      <div className="dg-text">{item.text}</div>
      {item.kind === 'permission' ? (
        <div className="jp-row">
          <button className="jp-btn primary" disabled={busy} onClick={() => void answer('allow')}>Allow</button>
          <button className="jp-btn danger" disabled={busy} onClick={() => void answer('deny')}>Deny</button>
        </div>
      ) : (
        <>
          {item.kind === 'plan' && (
            <button className="jp-btn primary" disabled={busy} onClick={() => void answer('approved')}>Approve</button>
          )}
          <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)}
            aria-label={item.kind === 'plan' ? 'Plan feedback' : 'Answer'}
            placeholder={item.kind === 'plan' ? 'Or send feedback…' : 'Your answer…'} />
          <button className="jp-btn" disabled={busy || !text.trim()} onClick={() => void answer(text.trim())}>
            {item.kind === 'plan' ? 'Send feedback' : 'Answer'}
          </button>
        </>
      )}
      {error && <div className="jp-error" role="alert">{error}</div>}
    </div>
  );
}

export function DugoutPanel({ job }: { job: Job }) {
  const state = useBallpark((s) => s.state);
  if (!state || !openItems(job).length) return null;
  const items = ownerItems(state, job);
  return (
    <section className="dg" aria-label="Dugout">
      <div className="jp-title">In the dugout with the skipper</div>
      {items.map((d) => <DugoutItemCard key={d.id} job={job} item={d} />)}
      {items.length < openItems(job).length && <div className="jp-dim">The manager is answering this.</div>}
    </section>
  );
}
