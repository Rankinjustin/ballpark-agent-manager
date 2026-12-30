// A linked project's GitHub issues, and why they can't be worked on right now.
import type { Project } from '@bb/shared';
import { useBallpark } from '../store';
import { issueRows, issueUrl } from './jobView';
import { useAction } from './useAction';

export function Issues({ project }: { project: Project }) {
  const state = useBallpark((s) => s.state)!;
  const { busy, error, run } = useAction();
  const rows = issueRows(state, project), problem = state.github?.problems[project.id];
  return (
    <>
      <div className="group-sub">GitHub issues{project.github!.paused && ' (paused)'}</div>
      {!state.github?.login && <div className="card-note">There is no GitHub key yet. Add it under Change.</div>}
      {problem && <div className="card-note" role="status">Since {new Date(problem.since).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}: {problem.text}. New issues wait; it keeps trying.</div>}
      {rows.map(({ issue, status, again }) => (
        <div key={issue.number} className="sp-issue">
          <a href={issueUrl(issue)} target="_blank" rel="noreferrer">#{issue.number} {issue.title}</a> {status}
          {again && <> <button className="card-link" disabled={busy} onClick={() => void run('/api/issues/again', { repo: issue.repo, number: issue.number })}>Start again</button></>}
        </div>
      ))}
      {!rows.length && <div className="jp-dim">No open issue has the label "ballpark".</div>}
      {error && <div className="jp-error" role="alert">{error}</div>}
    </>
  );
}
