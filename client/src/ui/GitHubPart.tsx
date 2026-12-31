// The GitHub part of a project's form: which repo's issues become jobs, what the app may do with them, and the key.
import { useState, type Dispatch, type SetStateAction } from 'react';
import type { Project } from '@bb/shared';
import { apiPost, useBallpark } from '../store';

type Form = { folder: string; check: string; github?: Project['github'] };

export function GitHubPart<P extends Form>({ p, setP }: { p: P; setP: Dispatch<SetStateAction<P>> }) {
  const [note, setNote] = useState('');
  const link = p.github;
  const turn = async (on: boolean) => {
    setNote('');
    setP({ ...p, github: on ? { repo: '' } : undefined });
    if (!on) return;
    const r = await apiPost('/api/remotes', { folder: p.folder });
    const repos = r.ok ? (r.data as { repos: string[] }).repos : [];
    if (!repos.length) setNote(r.error || 'That folder has no remote yet. Link its GitHub repo with git first.');
    setP((now) => (now.github?.repo === '' ? { ...now, github: { ...now.github, repo: repos[0] ?? '' } } : now));
  };
  const box = (k: 'noPlan' | 'pr' | 'paused', label: string, needsCheck = false) => (
    <label className="jp-check">
      <input type="checkbox" checked={!!link?.[k] && !(needsCheck && !p.check.trim())} disabled={needsCheck && !p.check.trim()}
        onChange={(e) => setP({ ...p, github: { ...link!, [k]: e.target.checked } })} />{label}
    </label>
  );
  return (
    <>
      <label className="jp-check"><input type="checkbox" checked={!!link} onChange={(e) => void turn(e.target.checked)} />Work on its GitHub issues labelled "ballpark"</label>
      {note && <div className="card-note" role="status">{note}</div>}
      {link && (
        <>
          <label>GitHub repo
            <input value={link.repo} onChange={(e) => setP({ ...p, github: { ...link, repo: e.target.value } })} aria-label="GitHub repo" placeholder="owner/name" spellCheck={false} />
          </label>
          {box('noPlan', 'Work without showing me the plan', true)}
          {box('pr', 'Open a pull request when the check passes', true)}
          {!p.check.trim() && <div className="card-note">These two need a check command.</div>}
          {link.noPlan && !!p.check.trim() && <div className="card-note">Only for issues you labelled yourself and that haven't changed since. He then runs commands before you have looked.</div>}
          {box('paused', "Pause: don't pick up new issues")}
          <GitHubKey />
        </>
      )}
    </>
  );
}

function GitHubKey() {
  const login = useBallpark((s) => s.state?.github?.login);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (k: string) => {
    setBusy(true);
    const r = await apiPost('/api/github/key', { key: k });
    setBusy(false);
    setError(r.ok ? '' : r.error || `Failed (${r.status})`);
    if (r.ok) setKey('');
  };
  return (
    <>
      {login ? (
        <div className="card-note">GitHub key: saved, for {login}. <button type="button" className="card-link" disabled={busy} onClick={() => void send('')}>Remove</button></div>
      ) : (
        <>
          <label>GitHub key
            <input type="password" value={key} onChange={(e) => setKey(e.target.value)} aria-label="GitHub key"
              // Enter would save the project instead and close the form.
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (key.trim() && !busy) void send(key); } }} autoComplete="off" placeholder="github_pat_…" />
          </label>
          <div className="card-note">A fine-grained token for just the repos you link: Issues read, Contents read, Pull requests read and write. It stays on this computer, one key for all projects.</div>
          <button type="button" className="jp-btn" disabled={busy || !key.trim()} onClick={() => void send(key)}>{busy ? 'Asking GitHub…' : 'Save the key'}</button>
        </>
      )}
      {error && <div className="jp-error" role="alert">{error}</div>}
    </>
  );
}
