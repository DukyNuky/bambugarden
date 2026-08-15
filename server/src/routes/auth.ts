import type { FastifyInstance } from 'fastify';
import { db, type UserRow } from '../db/index.js';
import {
  clearSessionCookie,
  currentUser,
  hashPassword,
  requireUser,
  setSessionCookie,
  verifyPassword,
} from '../lib/auth.js';

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/auth/me', async (request) => {
    return { user: currentUser(request) };
  });

  app.post<{ Body: { username?: string; password?: string } }>('/api/auth/login', async (request, reply) => {
    const username = request.body?.username?.trim() ?? '';
    const password = request.body?.password ?? '';
    if (!username || !password) {
      return reply.code(400).send({ error: 'Benutzername und Passwort erforderlich' });
    }

    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as
      | UserRow
      | undefined;

    // Auch ohne Treffer hashen, damit die Antwortzeit nichts über die Existenz verrät.
    const valid = user
      ? await verifyPassword(password, user.password_hash)
      : await verifyPassword(password, 'scrypt$00$00').catch(() => false);

    if (!user || !valid) {
      return reply.code(401).send({ error: 'Benutzername oder Passwort falsch' });
    }

    setSessionCookie(reply, user.id);
    return {
      user: { id: user.id, username: user.username, display_name: user.display_name, role: user.role },
    };
  });

  app.post('/api/auth/logout', async (_request, reply) => {
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.post<{ Body: { code?: string; username?: string; password?: string; displayName?: string } }>(
    '/api/auth/register',
    async (request, reply) => {
      const code = request.body?.code?.trim() ?? '';
      const username = request.body?.username?.trim() ?? '';
      const password = request.body?.password ?? '';
      const displayName = request.body?.displayName?.trim() || username;

      if (!code) return reply.code(400).send({ error: 'Einladungscode erforderlich' });
      if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
        return reply
          .code(400)
          .send({ error: 'Benutzername: 3-32 Zeichen, nur Buchstaben, Ziffern, . _ -' });
      }
      if (password.length < 8) {
        return reply.code(400).send({ error: 'Passwort muss mindestens 8 Zeichen haben' });
      }

      const invite = db
        .prepare(
          `SELECT * FROM invites
            WHERE code = ? AND used_by IS NULL
              AND (expires_at IS NULL OR expires_at > datetime('now'))`,
        )
        .get(code) as { code: string; role: 'admin' | 'user' } | undefined;

      if (!invite) {
        return reply.code(400).send({ error: 'Einladungscode ungültig, verbraucht oder abgelaufen' });
      }

      const taken = db.prepare('SELECT 1 FROM users WHERE username = ?').get(username);
      if (taken) return reply.code(409).send({ error: 'Benutzername ist bereits vergeben' });

      const passwordHash = await hashPassword(password);
      const result = db
        .prepare(
          'INSERT INTO users (username, display_name, password_hash, role) VALUES (?, ?, ?, ?)',
        )
        .run(username, displayName, passwordHash, invite.role);

      const userId = Number(result.lastInsertRowid);
      db.prepare("UPDATE invites SET used_by = ?, used_at = datetime('now') WHERE code = ?").run(
        userId,
        code,
      );

      setSessionCookie(reply, userId);
      return {
        user: { id: userId, username, display_name: displayName, role: invite.role },
      };
    },
  );

  app.post<{ Body: { current?: string; next?: string } }>(
    '/api/auth/password',
    { preHandler: requireUser },
    async (request, reply) => {
      const user = request.user!;
      const next = request.body?.next ?? '';
      if (next.length < 8) {
        return reply.code(400).send({ error: 'Neues Passwort muss mindestens 8 Zeichen haben' });
      }

      const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id) as {
        password_hash: string;
      };
      if (!(await verifyPassword(request.body?.current ?? '', row.password_hash))) {
        return reply.code(403).send({ error: 'Aktuelles Passwort ist falsch' });
      }

      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
        await hashPassword(next),
        user.id,
      );
      return { ok: true };
    },
  );
}
