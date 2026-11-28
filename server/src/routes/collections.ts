import type { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { requireUser } from '../lib/auth.js';

const PALETTE = ['#00ae42', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6', '#14b8a6', '#ef4444'];

function validColor(input?: string): string {
  if (input && /^#[0-9a-f]{6}$/i.test(input.trim())) return input.trim().toLowerCase();
  const count = (db.prepare('SELECT COUNT(*) AS n FROM collections').get() as { n: number }).n;
  return PALETTE[count % PALETTE.length];
}

export async function collectionRoutes(app: FastifyInstance): Promise<void> {
  app.register(async (secured) => {
    secured.addHook('preHandler', requireUser);

    secured.get('/api/collections', async () => {
      const collections = db
        .prepare(
          `SELECT c.id, c.name, c.color, c.created_by, c.created_at,
                  COUNT(cm.model_id) AS count
             FROM collections c
             LEFT JOIN collection_models cm ON cm.collection_id = c.id
            GROUP BY c.id
            ORDER BY c.name COLLATE NOCASE ASC`,
        )
        .all();
      return { collections };
    });

    secured.post<{ Body: { name?: string; color?: string } }>('/api/collections', async (request, reply) => {
      const name = request.body?.name?.trim().slice(0, 60);
      if (!name) return reply.code(400).send({ error: 'Name für die Sammlung erforderlich' });
      const color = validColor(request.body?.color);

      try {
        const res = db
          .prepare('INSERT INTO collections (name, color, created_by) VALUES (?, ?, ?)')
          .run(name, color, request.user!.id);
        const collection = db
          .prepare('SELECT id, name, color, created_by, created_at, 0 AS count FROM collections WHERE id = ?')
          .get(Number(res.lastInsertRowid));
        return reply.code(201).send({ collection });
      } catch (err: any) {
        if (String(err?.code ?? '').includes('SQLITE_CONSTRAINT')) {
          return reply.code(409).send({ error: `Eine Sammlung namens „${name}“ gibt es schon` });
        }
        throw err;
      }
    });

    secured.patch<{ Params: { id: string }; Body: { name?: string; color?: string } }>(
      '/api/collections/:id',
      async (request, reply) => {
        const id = Number(request.params.id);
        const existing = db.prepare('SELECT * FROM collections WHERE id = ?').get(id) as
          | { id: number; name: string; color: string }
          | undefined;
        if (!existing) return reply.code(404).send({ error: 'Sammlung nicht gefunden' });

        const name = request.body?.name !== undefined ? request.body.name.trim().slice(0, 60) : existing.name;
        if (!name) return reply.code(400).send({ error: 'Name darf nicht leer sein' });
        const color = request.body?.color !== undefined ? validColor(request.body.color) : existing.color;

        try {
          db.prepare('UPDATE collections SET name = ?, color = ? WHERE id = ?').run(name, color, id);
        } catch (err: any) {
          if (String(err?.code ?? '').includes('SQLITE_CONSTRAINT')) {
            return reply.code(409).send({ error: `Eine Sammlung namens „${name}“ gibt es schon` });
          }
          throw err;
        }
        return { ok: true };
      },
    );

    secured.delete<{ Params: { id: string } }>('/api/collections/:id', async (request, reply) => {
      const id = Number(request.params.id);
      const res = db.prepare('DELETE FROM collections WHERE id = ?').run(id);
      if (!res.changes) return reply.code(404).send({ error: 'Sammlung nicht gefunden' });
      return { ok: true };
    });

    secured.post<{ Params: { id: string }; Body: { modelId?: number; fromCollectionId?: number | null } }>(
      '/api/collections/:id/models',
      async (request, reply) => {
        const targetId = Number(request.params.id);
        const modelId = Number(request.body?.modelId);
        const fromId = request.body?.fromCollectionId ? Number(request.body.fromCollectionId) : null;

        if (!Number.isInteger(targetId) || !Number.isInteger(modelId)) {
          return reply.code(400).send({ error: 'Ungültige ID' });
        }
        const col = db.prepare('SELECT id FROM collections WHERE id = ?').get(targetId);
        if (!col) return reply.code(404).send({ error: 'Sammlung nicht gefunden' });
        const model = db.prepare('SELECT id FROM models WHERE id = ?').get(modelId);
        if (!model) return reply.code(404).send({ error: 'Modell nicht gefunden' });

        db.transaction(() => {
          db.prepare('INSERT OR IGNORE INTO collection_models (collection_id, model_id) VALUES (?, ?)').run(
            targetId,
            modelId,
          );
          if (fromId && fromId !== targetId) {
            db.prepare('DELETE FROM collection_models WHERE collection_id = ? AND model_id = ?').run(fromId, modelId);
          }
        })();

        return { ok: true, moved: Boolean(fromId && fromId !== targetId) };
      },
    );

    secured.delete<{ Params: { id: string; modelId: string } }>(
      '/api/collections/:id/models/:modelId',
      async (request) => {
        const id = Number(request.params.id);
        const modelId = Number(request.params.modelId);
        db.prepare('DELETE FROM collection_models WHERE collection_id = ? AND model_id = ?').run(id, modelId);
        return { ok: true };
      },
    );
  });
}
