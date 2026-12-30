// A linked project's GitHub issues, and why they can't be worked on right now.
import type { Project } from '@bb/shared';
import { useBallpark } from '../store';
import { issueRows, issueUrl, pullUrl } from './jobView';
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
      {rows.map(({ issue, status, why, again }) => (
        <div key={issue.number} className="sp-issue">
          <a href={issueUrl(issue)} target="_blank" rel="noreferrer">#{issue.number} {issue.title}</a> {status}{why && ': ' + why.split('\n')[0]!.slice(0, 160)}
          {issue.pr && <> · <a href={pullUrl(issue.repo, issue.pr)} target="_blank" rel="noreferrer">Pull request #{issue.pr}</a></>}
          {again && <> <button className="card-link" disabled={busy} onClick={() => {
            if (!issue.pr || window.confirm(`Issue #${issue.number} already has pull request #${issue.pr}. Start again in a new copy, for another one?`)) {
              void run('/api/issues/again', { repo: issue.repo, number: issue.number });
            }
          }}>Start again</button></>}
        </div>
      ))}
      {!rows.length && <div className="jp-dim">No open issue has the label "ballpark".</div>}
      {error && <div className="jp-error" role="alert">{error}</div>}
    </>
  );
}
