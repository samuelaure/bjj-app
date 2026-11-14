import { createHash, randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';

/** 32 random bytes, base64url — the value that goes in the cookie or the setup link. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Tokens are stored as SHA-256, not argon2: they are 256-bit random values, so there is nothing to
 * brute-force and a slow hash would only slow down every authenticated request. Passwords, being
 * human-chosen, are the opposite case and get argon2id.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// argon2id with the library defaults (m=19456 KiB, t=2, p=1 — the OWASP minimum). Measured
// ~40 ms per hash on a dev laptop; revisit on the server if login feels slow.
export const hashPassword = (password: string) => hash(password);
export const verifyPassword = (passwordHash: string, password: string) =>
  verify(passwordHash, password);

let dummyHash: Promise<string> | undefined;
/**
 * Verified against when the email has no account (or no password yet), so a login attempt takes
 * the same time whether or not the account exists — otherwise response time enumerates accounts.
 */
export function dummyPasswordHash(): Promise<string> {
  dummyHash ??= hashPassword(newToken());
  return dummyHash;
}
