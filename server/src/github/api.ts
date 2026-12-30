// The app's connection to GitHub. The key stays in this process and in one file of the data folder, which players are refused.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

const TIMEOUT_MS = 20_000;

/** What GitHub said no to; `status` 0 when it couldn't be reached. The text never holds the key. */
export class GitHubError extends Error {
  constructor(readonly status: number, msg: string) { super(msg); this.name = 'GitHubError'; }
}

export class GitHub {
  private saved: { key: string; login: string } | undefined;

  constructor(private file: string, private base = 'https://api.github.com') {
    try { this.saved = JSON.parse(readFileSync(file, 'utf8')); } catch { /* no key yet */ }
  }

  /** The account the key belongs to; undefined without a key. */
  get login(): string | undefined { return this.saved?.login; }

  /** Keeps the key, after GitHub accepted it. */
  async setKey(key: string): Promise<void> {
    const { login } = await this.call<{ login: string }>('GET', '/user', undefined, key);
    writeFileSync(this.file, JSON.stringify({ key, login }), { encoding: 'utf8', mode: 0o600 });
    this.saved = { key, login };
  }

  removeKey(): void {
    rmSync(this.file, { force: true });
    this.saved = undefined;
  }

  async call<T>(method: 'GET' | 'POST', path: string, body?: object, key = this.saved?.key): Promise<T> {
    if (!key) throw new GitHubError(401, 'there is no GitHub key');
    let res: Response, text: string;
    try {
      res = await fetch(this.base + path, { method, signal: AbortSignal.timeout(TIMEOUT_MS), ...(body ? { body: JSON.stringify(body) } : {}),
        headers: { authorization: `Bearer ${key}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'ballpark' } });
      text = await res.text();
    } catch { throw new GitHubError(0, "GitHub can't be reached"); }
    let json: unknown;
    try { json = JSON.parse(text); } catch { /* handled below */ }
    if (res.ok && json !== undefined) return json as T;
    if (res.status === 401) throw new GitHubError(401, 'GitHub refuses the key: it is wrong or has expired');
    const no = json as { message?: string; errors?: { message?: string }[] } | undefined;
    const said = [no?.message, ...(Array.isArray(no?.errors) ? no.errors.map((e) => e?.message) : [])].filter(Boolean).join('. ').slice(0, 300);
    if (res.status === 404) throw new GitHubError(404, "GitHub doesn't show this to the key: the repo's name may be wrong, or the key doesn't cover it");
    const rights = (res.status === 403 && !/rate limit/i.test(said)) || said.includes('refs are readable') ? '. The key needs these rights for the repo: Issues read, Contents read, Pull requests read and write' : '';
    throw new GitHubError(res.status, `GitHub answered ${res.status}${said && ': ' + said}${rights}`);
  }
}
