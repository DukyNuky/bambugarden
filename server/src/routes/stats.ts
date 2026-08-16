import type { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { requireUser } from '../lib/auth.js';

export async function statsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireUser);

  app.get('/api/stats', async () => {
    const totals = db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM models) AS models,
           (SELECT COUNT(*) FROM files) AS files,
           (SELECT COALESCE(SUM(size), 0) FROM files) AS bytes,
           (SELECT COUNT(*) FROM wishlist WHERE status = 'open') AS wishes_open,
           (SELECT COUNT(*) FROM wishlist) AS wishes_total,
           (SELECT COUNT(*) FROM prints WHERE status = 'finished') AS prints_finished,
           (SELECT COUNT(*) FROM prints WHERE status = 'failed') AS prints_failed,
           (SELECT COUNT(*) FROM prints WHERE status = 'running') AS prints_running,
           (SELECT COALESCE(SUM(duration_s), 0) FROM prints WHERE status = 'finished') AS print_seconds,
           (SELECT COALESCE(SUM(layers_total), 0) FROM prints WHERE status = 'finished') AS layers,
           (SELECT COALESCE(MAX(duration_s), 0) FROM prints WHERE status = 'finished') AS longest_print_s`,
      )
      .get() as Record<string, number>;

    /** Für „seit X Tagen dabei“ auf der Startseite. */
    const firstPrint = db.prepare("SELECT MIN(started_at) AS at FROM prints").get() as {
      at: string | null;
    };

    /**
     * Filamentverbrauch kommt aus den Slicer-Metadaten der gedruckten 3MF —
     * der Drucker selbst meldet kein Gewicht.
     */
    const filament = db
      .prepare(
        `SELECT COALESCE(SUM(
                  COALESCE(p.weight_g, json_extract(f.meta, '$.totalWeight'), 0)
                ), 0) AS grams
           FROM prints p LEFT JOIN files f ON f.id = p.file_id
          WHERE p.status = 'finished'`,
      )
      .get() as { grams: number };

    const byMonth = db
      .prepare(
        `SELECT strftime('%Y-%m', started_at) AS month,
                COUNT(*) AS total,
                SUM(status = 'finished') AS finished,
                SUM(status = 'failed') AS failed,
                COALESCE(SUM(duration_s), 0) AS seconds
           FROM prints
          WHERE started_at >= date('now', '-11 months', 'start of month')
          GROUP BY month ORDER BY month`,
      )
      .all() as { month: string; total: number; finished: number; failed: number; seconds: number }[];

    const topModels = db
      .prepare(
        `SELECT m.id, m.title, m.thumb, COUNT(p.id) AS prints,
                COALESCE(SUM(p.duration_s), 0) AS seconds
           FROM prints p JOIN models m ON m.id = p.model_id
          WHERE p.status = 'finished'
          GROUP BY m.id ORDER BY prints DESC, seconds DESC LIMIT 8`,
      )
      .all();

    const byPrinter = db
      .prepare(
        `SELECT pr.id, pr.name,
                COUNT(p.id) AS total,
                COALESCE(SUM(p.status = 'finished'), 0) AS finished,
                COALESCE(SUM(p.status = 'failed'), 0) AS failed,
                COALESCE(SUM(p.duration_s), 0) AS seconds
           FROM printers pr LEFT JOIN prints p ON p.printer_id = pr.id
          GROUP BY pr.id ORDER BY total DESC`,
      )
      .all();

    const byUser = db
      .prepare(
        `SELECT u.display_name AS name,
                (SELECT COUNT(*) FROM models m WHERE m.created_by = u.id) AS models,
                (SELECT COUNT(*) FROM wishlist w WHERE w.created_by = u.id) AS wishes
           FROM users u ORDER BY models DESC, wishes DESC`,
      )
      .all();

    const topTags = db
      .prepare(
        `SELECT t.name, COUNT(*) AS count
           FROM model_tags mt JOIN tags t ON t.id = mt.tag_id
          GROUP BY t.id ORDER BY count DESC LIMIT 10`,
      )
      .all();

    return {
      totals: {
        ...totals,
        filament_grams: Math.round(filament.grams),
        first_print_at: firstPrint.at,
      },
      byMonth,
      topModels,
      byPrinter,
      byUser,
      topTags,
    };
  });
}
