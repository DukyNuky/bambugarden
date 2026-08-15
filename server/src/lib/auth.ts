import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { db, type UserRow } from '../db/index.js';

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

const KEYLEN = 64;
export const COOKIE_NAME = 'bg_session';

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, KEYLEN);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;

  const expected = Buffer.from(hashHex, 'hex');
  const derived = await scryptAsync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/** Zustandsloses Token: base64(payload).hmac — keine Session-Tabelle nötig. */
export function signToken(userId: number): string {
  const expires = Date.now() + config.sessionDays * 86_400_000;
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp: expires })).toString('base64url');
  const sig = createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyToken(token: string): number | null {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;

  const expected = createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const { uid, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (typeof uid !== 'number' || typeof exp !== 'number' || Date.now() > exp) return null;
    return uid;
  } catch {
    return null;
  }
}

export type SessionUser = Pick<UserRow, 'id' | 'username' | 'display_name' | 'role'>;

export function setSessionCookie(reply: FastifyReply, userId: number): void {
  reply.setCookie(COOKIE_NAME, signToken(userId), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.secureCookie,
    maxAge: config.sessionDays * 86_400,
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(COOKIE_NAME, { path: '/' });
}

export function currentUser(request: FastifyRequest): SessionUser | null {
  const token = request.cookies?.[COOKIE_NAME];
  if (!token) return null;

  const uid = verifyToken(token);
  if (uid === null) return null;

  const user = db
    .prepare('SELECT id, username, display_name, role FROM users WHERE id = ?')
    .get(uid) as SessionUser | undefined;
  return user ?? null;
}

/** preHandler: bricht mit 401 ab, wenn niemand eingeloggt ist. */
export async function requireUser(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const user = currentUser(request);
  if (!user) {
    await reply.code(401).send({ error: 'Nicht angemeldet' });
    return;
  }
  request.user = user;
}

/** preHandler: zusätzlich Admin-Rolle erforderlich. */
export async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const user = currentUser(request);
  if (!user) {
    await reply.code(401).send({ error: 'Nicht angemeldet' });
    return;
  }
  if (user.role !== 'admin') {
    await reply.code(403).send({ error: 'Nur für Administratoren' });
    return;
  }
  request.user = user;
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: SessionUser;
  }
}
