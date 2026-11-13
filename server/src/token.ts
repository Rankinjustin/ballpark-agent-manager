import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IncomingMessage } from 'node:http';

/** Makes a fresh 32-byte hex token and overwrites `<dataDir>/token` with it. */
export function createToken(dataDir: string): string {
  const token = randomBytes(32).toString('hex');
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(dataDir, 'token'), token, 'utf8');
  return token;
}

/** Constant-time compare of a given value against an expected secret; false when either is missing. */
export function checkSecret(given: string | undefined, expected: string | undefined): boolean {
  if (typeof given !== 'string' || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Constant-time check of a request header against an expected secret; false when either is missing. */
export function checkHeader(req: IncomingMessage, header: string, expected: string | undefined): boolean {
  const h = req.headers[header];
  return checkSecret(typeof h === 'string' ? h : undefined, expected);
}

/** Constant-time check of the `X-Ballpark-Token` header against the server's token. */
export function checkToken(req: IncomingMessage, token: string): boolean {
  return checkHeader(req, 'x-ballpark-token', token);
}
