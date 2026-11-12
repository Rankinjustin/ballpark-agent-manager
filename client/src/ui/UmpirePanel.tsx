// The umpire's call on a finished job: read the final report, then Safe (accept) or Out (send back with feedback).
import { useState } from 'react';
import type { Job } from '@bb/shared';
import { useAction } from './useAction';

export function UmpirePanel({ job }: { job: Job }) {
  const [feedback, setFeedback] = useState('');
  const { busy, error, run } = useAction();
  return (
    <section className="ump" aria-label="Umpire">
      <div className="jp-title">At the plate: final report</div>
      <div className="ump-report">{job.result || '(no report text)'}</div>
      <button className="jp-btn primary" disabled={busy} onClick={() => void run(`/api/jobs/${job.id}/safe`)}>
        Safe
      </button>
      <textarea rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} aria-label="Out feedback"
        placeholder="What's missing? (sends him back out)" />
      <button className="jp-btn danger" disabled={busy || !feedback.trim()}
        onClick={() => void run(`/api/jobs/${job.id}/out`, { feedback: feedback.trim() })}>Out</button>
      {error && <div className="jp-error" role="alert">{error}</div>}
    </section>
  );
}
