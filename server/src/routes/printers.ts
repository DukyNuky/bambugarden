import type { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { requireAdmin, requireUser } from '../lib/auth.js';
import {
  cloudDevices,
  cloudLogin,
  cloudLoginWithCode,
  requestCloudCode,
  resolveMqttUsername,
  type CloudRegion,
} from '../printer/cloud.js';
import { printerManager, type PrinterRow } from '../printer/manager.js';
import { syncPrinterTasks } from '../printer/taskSync.js';

/** Zugangsdaten dürfen die API nie verlassen. */
function publicPrinter(row: PrinterRow) {
  return {
    id: row.id,
    name: row.name,
    model: row.model,
    mode: row.mode,
    host: row.host,
    serial: row.serial,
    cloud_region: row.cloud_region,
    cloud_email: row.cloud_email,
    enabled: Boolean(row.enabled),
    has_credentials: Boolean(row.mode === 'lan' ? row.access_code : row.cloud_token),
    created_at: row.created_at,
  };
}

export async function printerRoutes(app: FastifyInstance): Promise<void> {
  app.register(async (secured) => {
    secured.addHook('preHandler', requireUser);

    secured.get('/api/printers', async () => {
      const rows = db.prepare('SELECT * FROM printers ORDER BY id').all() as PrinterRow[];
      return {
        printers: rows.map((row) => ({
          ...publicPrinter(row),
          ...(printerManager.snapshot(row.id) ?? { status: null, lastError: null }),
        })),
      };
    });

    /**
     * Live-Status per Server-Sent Events. Jeder Drucker-Report wird
     * durchgereicht; zusätzlich alle 25s ein Kommentar als Keep-Alive, damit
     * Reverse-Proxies die Verbindung nicht kappen.
     */
    secured.get('/api/printers/events', async (request, reply) => {
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });

      const send = (payload: unknown) => {
        reply.raw.write(`data: ${JSON.stringify(payload)}\n\n`);
      };

      for (const row of db.prepare('SELECT id, name FROM printers').all() as {
        id: number;
        name: string;
      }[]) {
        const snapshot = printerManager.snapshot(row.id);
        if (snapshot) send({ printerId: row.id, name: row.name, ...snapshot });
      }

      const onUpdate = (payload: unknown) => send(payload);
      printerManager.on('update', onUpdate);

      const keepAlive = setInterval(() => reply.raw.write(': ping\n\n'), 25_000);

      request.raw.on('close', () => {
        clearInterval(keepAlive);
        printerManager.off('update', onUpdate);
      });
    });

    secured.get<{ Querystring: { limit?: string } }>('/api/prints', async (request) => {
      const limit = Math.min(Number(request.query.limit) || 100, 500);
      const prints = db
        .prepare(
          // filament_g wie in der Statistik: erst das aus der Cloud nachgetragene
          // Gewicht, sonst die Slicer-Angabe der verknüpften Bibliotheksdatei.
          `SELECT p.*, pr.name AS printer_name, m.title AS model_title, m.thumb AS model_thumb,
                  COALESCE(p.weight_g, json_extract(f.meta, '$.totalWeight')) AS filament_g
             FROM prints p
             LEFT JOIN printers pr ON pr.id = p.printer_id
             LEFT JOIN models m ON m.id = p.model_id
             LEFT JOIN files f ON f.id = p.file_id
            ORDER BY p.started_at DESC LIMIT ?`,
        )
        .all(limit);
      return { prints };
    });
  });

  app.register(async (adminOnly) => {
    adminOnly.addHook('preHandler', requireAdmin);

    adminOnly.post<{
      Body: {
        name?: string;
        model?: string;
        mode?: 'lan' | 'cloud';
        host?: string;
        serial?: string;
        accessCode?: string;
        cloudRegion?: CloudRegion;
        cloudEmail?: string;
        cloudToken?: string;
      };
    }>('/api/printers', async (request, reply) => {
      const body = request.body ?? {};
      const name = body.name?.trim();
      const serial = body.serial?.trim();
      const mode = body.mode === 'cloud' ? 'cloud' : 'lan';

      if (!name) return reply.code(400).send({ error: 'Name erforderlich' });
      if (!serial) return reply.code(400).send({ error: 'Seriennummer erforderlich' });
      if (mode === 'lan' && !body.host?.trim()) {
        return reply.code(400).send({ error: 'IP-Adresse erforderlich für den LAN-Modus' });
      }
      if (mode === 'lan' && !body.accessCode?.trim()) {
        return reply.code(400).send({ error: 'Access-Code erforderlich für den LAN-Modus' });
      }
      if (mode === 'cloud' && !body.cloudToken?.trim()) {
        return reply.code(400).send({ error: 'Cloud-Anmeldung fehlt — bitte zuerst anmelden' });
      }

      const region: CloudRegion = body.cloudRegion === 'cn' ? 'cn' : 'eu';

      // Konto-ID gleich hier auflösen: dann scheitert die Einrichtung sofort
      // mit einer verständlichen Meldung statt später still beim Verbinden.
      let cloudUid: string | null = null;
      if (mode === 'cloud') {
        try {
          cloudUid = await resolveMqttUsername(region, body.cloudToken!.trim());
        } catch (error) {
          return reply.code(400).send({ error: (error as Error).message });
        }
      }

      const result = db
        .prepare(
          `INSERT INTO printers (name, model, mode, host, serial, access_code, cloud_region, cloud_email, cloud_token, cloud_uid)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          name,
          body.model?.trim() || 'P1P',
          mode,
          body.host?.trim() || null,
          serial,
          body.accessCode?.trim() || null,
          region,
          body.cloudEmail?.trim() || null,
          body.cloudToken?.trim() || null,
          cloudUid,
        );

      const id = Number(result.lastInsertRowid);
      printerManager.reconnect(id);
      return { id };
    });

    type PrinterPatch = Partial<
      Record<
        'name' | 'model' | 'mode' | 'host' | 'serial' | 'accessCode' | 'cloudRegion' | 'cloudEmail' | 'cloudToken',
        string
      >
    > & { enabled?: boolean };

    adminOnly.patch<{ Params: { id: string }; Body: PrinterPatch }>('/api/printers/:id', async (request, reply) => {
      const id = Number(request.params.id);
      if (!db.prepare('SELECT 1 FROM printers WHERE id = ?').get(id)) {
        return reply.code(404).send({ error: 'Drucker nicht gefunden' });
      }

      const columns = {
        name: 'name',
        model: 'model',
        mode: 'mode',
        host: 'host',
        serial: 'serial',
        accessCode: 'access_code',
        cloudRegion: 'cloud_region',
        cloudEmail: 'cloud_email',
        cloudToken: 'cloud_token',
      } as const;

      for (const [key, column] of Object.entries(columns)) {
        const value = request.body?.[key as keyof typeof columns];
        if (value !== undefined) db.prepare(`UPDATE printers SET ${column} = ? WHERE id = ?`).run(value, id);
      }
      if (request.body?.enabled !== undefined) {
        db.prepare('UPDATE printers SET enabled = ? WHERE id = ?').run(request.body.enabled ? 1 : 0, id);
      }
      // Neues Token heißt möglicherweise anderes Konto — uid neu ermitteln lassen.
      if (request.body?.cloudToken !== undefined) {
        db.prepare('UPDATE printers SET cloud_uid = NULL WHERE id = ?').run(id);
      }

      printerManager.reconnect(id);
      return { ok: true };
    });

    adminOnly.delete<{ Params: { id: string } }>('/api/printers/:id', async (request) => {
      const id = Number(request.params.id);
      printerManager.disconnect(id);
      db.prepare('DELETE FROM printers WHERE id = ?').run(id);
      return { ok: true };
    });

    adminOnly.post<{ Params: { id: string }; Body: { command?: string } }>(
      '/api/printers/:id/command',
      async (request, reply) => {
        const allowed = [
          'pause',
          'resume',
          'stop',
          'light_on',
          'light_off',
          'refresh',
          'speed_1',
          'speed_2',
          'speed_3',
          'speed_4',
        ] as const;
        const command = request.body?.command as (typeof allowed)[number] | undefined;
        if (!command || !allowed.includes(command)) {
          return reply.code(400).send({ error: 'Unbekannter Befehl' });
        }

        const sent = printerManager.command(Number(request.params.id), command);
        if (!sent) return reply.code(503).send({ error: 'Drucker ist gerade nicht verbunden' });
        return { ok: true };
      },
    );

    /**
     * Filamentgewichte aus der Bambu-Cloud nachtragen. Läuft ohnehin
     * regelmäßig im Hintergrund; hier von Hand anstoßbar.
     */
    adminOnly.post<{ Params: { id: string } }>('/api/printers/:id/sync-tasks', async (request, reply) => {
      try {
        return await syncPrinterTasks(Number(request.params.id));
      } catch (error) {
        return reply.code(400).send({ error: (error as Error).message });
      }
    });

    // --- Bambu-Cloud-Anmeldung (dreistufig: Login → ggf. Code → Geräte) ---

    adminOnly.post<{ Body: { region?: CloudRegion; email?: string; password?: string } }>(
      '/api/cloud/login',
      async (request, reply) => {
        const { region = 'eu', email, password } = request.body ?? {};
        if (!email || !password) return reply.code(400).send({ error: 'E-Mail und Passwort erforderlich' });

        try {
          const result = await cloudLogin(region, email, password);
          if (result.status === 'needs-code') {
            if (result.via === 'email') await requestCloudCode(region, email).catch(() => undefined);
            return { needsCode: true, via: result.via };
          }
          return { needsCode: false, accessToken: result.accessToken };
        } catch (error) {
          return reply.code(400).send({ error: (error as Error).message });
        }
      },
    );

    adminOnly.post<{ Body: { region?: CloudRegion; email?: string; code?: string } }>(
      '/api/cloud/verify',
      async (request, reply) => {
        const { region = 'eu', email, code } = request.body ?? {};
        if (!email || !code) return reply.code(400).send({ error: 'E-Mail und Code erforderlich' });

        try {
          const result = await cloudLoginWithCode(region, email, code);
          if (result.status !== 'ok') return reply.code(400).send({ error: 'Code wurde nicht akzeptiert' });
          return { accessToken: result.accessToken };
        } catch (error) {
          return reply.code(400).send({ error: (error as Error).message });
        }
      },
    );

    adminOnly.post<{ Body: { region?: CloudRegion; accessToken?: string } }>(
      '/api/cloud/devices',
      async (request, reply) => {
        const { region = 'eu', accessToken } = request.body ?? {};
        if (!accessToken) return reply.code(400).send({ error: 'Access-Token fehlt' });

        try {
          return { devices: await cloudDevices(region, accessToken) };
        } catch (error) {
          return reply.code(400).send({ error: (error as Error).message });
        }
      },
    );
  });
}
