import { randomBytes } from 'node:crypto';
import { basename } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { hashPassword, requireAdmin } from '../lib/auth.js';
import { cleanupLibrary, pendingDuplicateFiles, titleFixes, variantGroups } from '../lib/variants.js';

/** Gut vorlesbarer Code ohne leicht verwechselbare Zeichen (0/O, 1/I). */
function inviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(12);
  return [...bytes]
    .map((b) => alphabet[b % alphabet.length])
    .join('')
    .replace(/(.{4})(?=.)/g, '$1-');
}

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAdmin);

  app.get('/api/admin/users', async () => {
    const users = db
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.role, u.created_at,
                (SELECT COUNT(*) FROM models m WHERE m.created_by = u.id) AS models,
                (SELECT COUNT(*) FROM wishlist w WHERE w.created_by = u.id) AS wishes
           FROM users u ORDER BY u.id`,
      )
      .all();
    return { users };
  });

  app.patch<{ Params: { id: string }; Body: { role?: 'admin' | 'user'; displayName?: string; password?: string } }>(
    '/api/admin/users/:id',
    async (request, reply) => {
      const id = Number(request.params.id);
      const target = db.prepare('SELECT id, role FROM users WHERE id = ?').get(id) as
        | { id: number; role: string }
        | undefined;
      if (!target) return reply.code(404).send({ error: 'Benutzer nicht gefunden' });

      const { role, displayName, password } = request.body ?? {};

      if (role && role !== target.role) {
        const admins = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as {
          n: number;
        };
        if (target.role === 'admin' && admins.n <= 1) {
          return reply.code(400).send({ error: 'Der letzte Administrator kann nicht herabgestuft werden' });
        }
        db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
      }

      if (displayName?.trim()) {
        db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName.trim(), id);
      }

      if (password) {
        if (password.length < 8) {
          return reply.code(400).send({ error: 'Passwort muss mindestens 8 Zeichen haben' });
        }
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
          await hashPassword(password),
          id,
        );
      }

      return { ok: true };
    },
  );

  app.delete<{ Params: { id: string } }>('/api/admin/users/:id', async (request, reply) => {
    const id = Number(request.params.id);
    if (id === request.user!.id) {
      return reply.code(400).send({ error: 'Der eigene Account kann nicht gelöscht werden' });
    }
    const admins = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as {
      n: number;
    };
    const target = db.prepare('SELECT role FROM users WHERE id = ?').get(id) as
      | { role: string }
      | undefined;
    if (!target) return reply.code(404).send({ error: 'Benutzer nicht gefunden' });
    if (target.role === 'admin' && admins.n <= 1) {
      return reply.code(400).send({ error: 'Der letzte Administrator kann nicht gelöscht werden' });
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return { ok: true };
  });

  app.get('/api/admin/invites', async () => {
    const invites = db
      .prepare(
        `SELECT i.code, i.role, i.note, i.created_at, i.expires_at, i.used_at,
                u.username AS used_by_username
           FROM invites i
           LEFT JOIN users u ON u.id = i.used_by
          ORDER BY i.created_at DESC`,
      )
      .all();
    return { invites };
  });

  app.post<{ Body: { role?: 'admin' | 'user'; note?: string; expiresInDays?: number } }>(
    '/api/admin/invites',
    async (request) => {
      const { role = 'user', note = '', expiresInDays } = request.body ?? {};
      const code = inviteCode();
      const expiresAt =
        expiresInDays && expiresInDays > 0
          ? new Date(Date.now() + expiresInDays * 86_400_000).toISOString().replace('T', ' ').slice(0, 19)
          : null;

      db.prepare(
        'INSERT INTO invites (code, role, note, created_by, expires_at) VALUES (?, ?, ?, ?, ?)',
      ).run(code, role === 'admin' ? 'admin' : 'user', note, request.user!.id, expiresAt);

      return { code, role, note, expires_at: expiresAt };
    },
  );

  app.delete<{ Params: { code: string } }>('/api/admin/invites/:code', async (request) => {
    db.prepare('DELETE FROM invites WHERE code = ? AND used_by IS NULL').run(request.params.code);
    return { ok: true };
  });

  /** Vorschau fürs Aufräumen: verteilte MakerWorld-Designs und automatisch vergebene Titel. */
  app.get('/api/admin/library/cleanup', async () => {
    const groups = variantGroups();
    const involved = new Set(groups.flatMap((group) => [group.keep.id, ...group.merge.map((m) => m.id)]));
    return {
      groups,
      duplicates: pendingDuplicateFiles(),
      titles: titleFixes().filter((fix) => !involved.has(fix.id)),
    };
  });

  app.post('/api/admin/library/cleanup', async () => {
    const result = await cleanupLibrary();
    return { ...result, backup: basename(result.backup) };
  });
}
