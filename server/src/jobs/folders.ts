// Which folders jobs may work in.
import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import type { BallparkState, Job } from '@bb/shared';
import { underAny } from './jobFiles';

/** An existing absolute local folder (no UNC or device paths), resolved. */
export function localFolder(raw: string): string {
  if (!isAbsolute(raw) || /^[\\/]{2}/.test(raw)) throw new Error('cwd must be an absolute folder');
  const dir = resolve(raw);
  let ok = false;
  try { ok = statSync(dir).isDirectory(); } catch { /* reported below */ }
  if (!ok) throw new Error('cwd is not a folder');
  return dir;
}

export const real = (p: string) => { try { return realpathSync.native(p); } catch { return p; } };

/** True when the folders are the same or one holds the other, also through links. */
export function overlap(a: string, b: string): boolean {
  const [x, y] = [real(a), real(b)];
  return underAny(x, [y]) || underAny(y, [x]);
}

/**
 * The editing job other than `except` that already has `folder` (or one above or below it). A job keeps its folder until it is
 * dismissed, because a reply or a resume can send its player back to work.
 */
export function folderHolder(s: Pick<BallparkState, 'jobs'>, folder: string, except?: string): Job | undefined {
  return s.jobs.find((j) => j.play === 'free' && j.phase !== 'resting' && j.id !== except
    && overlap(j.cwd, folder));
}
