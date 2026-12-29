// A finished job: read the result, then reply (he goes back to work) or dismiss him (to the dugout).
import { useState } from 'react';
import type { Job } from '@bb/shared';
import { useAction } from './useAction';

export function ResultPanel({ job }: { job: Job }) {
  const [text, setText] = useState('');
  const { busy, error, run } = useAction();
  return (
    <section className="ump" aria-label="Result">
      <div className="jp-title">Finished</div>
      <div className="ump-report">{job.result || '(no report text)'}</div>
      <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} aria-label="Reply"
        placeholder="Reply to send him back to work…" />
      <div className="jp-row">
        <button className="jp-btn primary" disabled={busy || !text.trim()}
          onClick={() => void run(`/api/jobs/${job.id}/reply`, { text: text.trim() })}>Reply</button>
        <button className="jp-btn" disabled={busy} onClick={() => void run(`/api/jobs/${job.id}/dismiss`)}>Dismiss</button>
      </div>
      {error && <div className="jp-error" role="alert">{error}</div>}
    </section>
  );
}
