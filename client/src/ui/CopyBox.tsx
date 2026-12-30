// The result of a job's check, and the job's own copy: save its work to a branch, or remove the copy.
import { useState } from 'react';
import type { Job } from '@bb/shared';
import { apiPost } from '../store';
import { pullUrl } from './jobView';

const CHECK: Record<NonNullable<Job['check']>['state'], string> = {
  running: 'Check running…', passed: '✓ Check passed', failed: '✗ Check failed', stopped: "Check didn't finish",
};

export function CopyBox({ job }: { job: Job }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const { check, copy, saved, out, pr, issue } = job;
  const post = async (what: 'copy/save' | 'copy/remove' | 'send', body = {}) => {
    setBusy(true);
    setError('');
    const r = await apiPost(`/api/jobs/${job.id}/${what}`, body);
    setBusy(false);
    if (!r.ok) setError(r.error || `Failed (${r.status})`);
    return r.ok ? r.data as { commit?: string; unsaved?: number } : undefined;
  };
  const save = async () => {
    const r = await post('copy/save');
    if (r) setNote(r.commit ? '' : 'Nothing new to save.');
  };
  const remove = async () => {
    const r = await post('copy/remove');
    if (r?.unsaved && window.confirm(`His copy has ${r.unsaved} changed ${r.unsaved === 1 ? 'file' : 'files'} that you haven't saved to its branch. Remove it anyway? That work is lost.`)) {
      await post('copy/remove', { force: true });
    }
  };
  if (!check && !copy) return null;
  const atWork = job.phase === 'working' || job.phase === 'waiting';
  return (
    <div className="copy-box">
      {check && (check.output
        ? <details><summary className={`check ${check.state}`}>{CHECK[check.state]}</summary><pre className="sp-code">{check.output}</pre></details>
        : <div className={`check ${check.state}`}>{CHECK[check.state]}</div>)}
      {issue && pr && <div className="card-what"><a href={pullUrl(issue.repo, pr)} target="_blank" rel="noreferrer">Pull request #{pr}</a>{out?.state === 'sent' && ' has his work'}</div>}
      {out?.state === 'sending' && <div className="card-note" role="status">{check?.state === 'running' ? 'His work goes to GitHub when the check passes.' : 'Sending his work to GitHub…'}</div>}
      {out?.text && <div className="card-note" role="status">{out.text}</div>}
      {out?.state === 'failed' && !atWork && <div className="jp-row"><button className="jp-btn primary" disabled={busy} onClick={() => void post('send')}>Try again</button></div>}
      {copy && <div className="card-what">Own copy, branch {copy.branch}{saved && ` · saved (${saved})`}</div>}
      {copy && atWork && !job.sessionId && job.step && <div className="card-note">{job.step}…</div>}
      {copy && !atWork && (
        <div className="jp-row">
          <button className="jp-btn" disabled={busy} onClick={() => void save()}>Save to branch</button>
          {job.phase === 'resting' && <button className="jp-btn danger" disabled={busy} onClick={() => void remove()}>Remove his copy</button>}
        </div>
      )}
      {note && <div className="card-note">{note}</div>}
      {error && <div className="jp-error" role="alert">{error}</div>}
    </div>
  );
}
