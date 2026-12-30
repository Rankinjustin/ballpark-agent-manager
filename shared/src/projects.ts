import type { Project } from './types';

const norm = (p: string) => {
  const x = p.replace(/[\\/]+/g, '/').replace(/\/$/, '');
  return /^[a-z]:/i.test(x) ? x.toLowerCase() : x;
};

/** The project of a job or session: the one it was started for, else the closest one that contains its folder. */
export function projectOf(projects: Project[] | undefined, x: { cwd?: string; projectId?: string }): Project | undefined {
  const own = projects?.find((p) => p.id === x.projectId);
  if (own || !x.cwd) return own;
  const at = norm(x.cwd) + '/';
  return projects?.filter((p) => at.startsWith(norm(p.folder) + '/')).sort((a, b) => norm(b.folder).length - norm(a.folder).length)[0];
}

/** Whether two `owner/name`s are the same GitHub repo. */
export const sameRepo = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
