import { EventEmitter } from 'node:events';
import mqtt, { type MqttClient } from 'mqtt';
import { db } from '../db/index.js';
import { mqttHost, resolveMqttUsername, type CloudRegion } from './cloud.js';
import { emptyStatus, mergeReport, type BambuPrintReport, type PrinterStatus } from './types.js';

export type PrinterRow = {
  id: number;
  name: string;
  model: string;
  mode: 'lan' | 'cloud';
  host: string | null;
  serial: string;
  access_code: string | null;
  cloud_region: CloudRegion;
  cloud_email: string | null;
  cloud_token: string | null;
  cloud_uid: string | null;
  enabled: number;
  created_at: string;
};

type Connection = {
  row: PrinterRow;
  client: MqttClient | null;
  status: PrinterStatus;
  lastError: string | null;
  sequence: number;
  persistTimer: NodeJS.Timeout | null;
};

const RUNNING_STATES = new Set(['RUNNING', 'PAUSE', 'PREPARE', 'SLICING']);

class PrinterManager extends EventEmitter {
  private connections = new Map<number, Connection>();

  /** Alle aktivierten Drucker aus der DB verbinden. */
  start(): void {
    const rows = db.prepare('SELECT * FROM printers WHERE enabled = 1').all() as PrinterRow[];
    for (const row of rows) this.connect(row);
  }

  stop(): void {
    for (const conn of this.connections.values()) {
      if (conn.persistTimer) clearTimeout(conn.persistTimer);
      conn.client?.end(true);
    }
    this.connections.clear();
  }

  /** Nach dem Anlegen oder Ändern eines Druckers erneut verbinden. */
  reconnect(printerId: number): void {
    this.disconnect(printerId);
    const row = db.prepare('SELECT * FROM printers WHERE id = ?').get(printerId) as
      | PrinterRow
      | undefined;
    if (row && row.enabled) this.connect(row);
  }

  disconnect(printerId: number): void {
    const conn = this.connections.get(printerId);
    if (!conn) return;
    if (conn.persistTimer) clearTimeout(conn.persistTimer);
    conn.client?.end(true);
    this.connections.delete(printerId);
  }

  snapshot(printerId: number): { status: PrinterStatus; lastError: string | null } | null {
    const conn = this.connections.get(printerId);
    if (conn) return { status: conn.status, lastError: conn.lastError };

    const stored = db.prepare('SELECT state FROM printer_state WHERE printer_id = ?').get(printerId) as
      | { state: string }
      | undefined;
    if (!stored) return null;

    try {
      return { status: { ...(JSON.parse(stored.state) as PrinterStatus), online: false }, lastError: null };
    } catch {
      return null;
    }
  }

  private connect(row: PrinterRow): void {
    const status = this.snapshot(row.id)?.status ?? emptyStatus();
    const conn: Connection = {
      row,
      client: null,
      status: { ...status, online: false },
      lastError: null,
      sequence: 0,
      persistTimer: null,
    };
    this.connections.set(row.id, conn);

    // Im Cloud-Modus kann das Ermitteln des MQTT-Benutzernamens einen
    // API-Aufruf brauchen, deshalb läuft der Verbindungsaufbau asynchron.
    this.openConnection(conn).catch((error: Error) => {
      conn.lastError = error.message;
      this.emitUpdate(conn);
    });
  }

  private async openConnection(conn: Connection): Promise<void> {
    const { row } = conn;
    let url: string;
    let username: string;
    let password: string;

    if (row.mode === 'lan') {
      if (!row.host) throw new Error('Keine IP-Adresse hinterlegt');
      if (!row.access_code) throw new Error('Kein Access-Code hinterlegt');
      url = `mqtts://${row.host}:8883`;
      username = 'bblp';
      password = row.access_code;
    } else {
      if (!row.cloud_token) throw new Error('Kein Cloud-Token hinterlegt — bitte neu anmelden');
      url = `mqtts://${mqttHost(row.cloud_region)}:8883`;
      password = row.cloud_token;

      // Einmal ermittelte Konto-ID merken, damit ein Neustart nicht jedes Mal
      // wieder bei Bambu nachfragen muss.
      if (row.cloud_uid) {
        username = row.cloud_uid;
      } else {
        username = await resolveMqttUsername(row.cloud_region, row.cloud_token);
        db.prepare('UPDATE printers SET cloud_uid = ? WHERE id = ?').run(username, row.id);
        conn.row = { ...row, cloud_uid: username };
      }
    }

    // Während des await könnte der Drucker entfernt worden sein.
    if (this.connections.get(row.id) !== conn) return;

    const client = mqtt.connect(url, {
      username,
      password,
      clientId: `bambugarden_${row.id}_${Math.random().toString(16).slice(2, 10)}`,
      // Drucker im LAN-Modus benutzen ein selbstsigniertes Zertifikat.
      rejectUnauthorized: false,
      reconnectPeriod: 10_000,
      connectTimeout: 15_000,
      keepalive: 30,
      clean: true,
    });
    conn.client = client;

    const reportTopic = `device/${row.serial}/report`;

    client.on('connect', () => {
      conn.lastError = null;
      client.subscribe(reportTopic, { qos: 0 }, (error) => {
        if (error) {
          conn.lastError = `Konnte ${reportTopic} nicht abonnieren: ${error.message}`;
          this.emitUpdate(conn);
          return;
        }
        // Ohne "pushall" schickt der Drucker nur Deltas und wir wüssten nach
        // dem Verbinden nichts über den aktuellen Job.
        this.publish(conn, { pushing: { sequence_id: this.nextSequence(conn), command: 'pushall' } });
      });
    });

    client.on('message', (_topic, payload) => {
      let message: any;
      try {
        message = JSON.parse(payload.toString());
      } catch {
        return;
      }
      if (!message?.print) return;
      this.handleReport(conn, message.print as BambuPrintReport);
    });

    client.on('error', (error) => {
      conn.lastError = error.message;
      conn.status = { ...conn.status, online: false };
      this.emitUpdate(conn);
    });

    client.on('close', () => {
      if (conn.status.online) {
        conn.status = { ...conn.status, online: false };
        this.emitUpdate(conn);
      }
    });
  }

  private handleReport(conn: Connection, report: BambuPrintReport): void {
    const previous = conn.status;
    conn.status = mergeReport(previous, report);
    this.trackPrint(conn, previous, conn.status);
    this.schedulePersist(conn);
    this.emitUpdate(conn);
  }

  /**
   * Druckhistorie aus den Statuswechseln ableiten. Der Drucker liefert keine
   * Job-Events, also wird der Übergang IDLE→RUNNING→FINISH ausgewertet.
   */
  private trackPrint(conn: Connection, previous: PrinterStatus, next: PrinterStatus): void {
    const wasRunning = RUNNING_STATES.has(previous.state);
    const isRunning = RUNNING_STATES.has(next.state);

    if (isRunning && next.state === 'RUNNING' && next.taskName) {
      const existing = this.findOpenPrint(conn.row.id, next);
      if (!existing) {
        const link = this.matchLibraryFile(next.gcodeFile || next.taskName);
        db.prepare(
          `INSERT INTO prints (printer_id, task_name, gcode_file, subtask_id, model_id, file_id,
                               status, layers_total)
           VALUES (?, ?, ?, ?, ?, ?, 'running', ?)`,
        ).run(
          conn.row.id,
          next.taskName,
          next.gcodeFile || null,
          next.subtaskId || null,
          link?.modelId ?? null,
          link?.fileId ?? null,
          next.totalLayers || null,
        );
      } else if (next.totalLayers && !existing.layers_total) {
        db.prepare('UPDATE prints SET layers_total = ? WHERE id = ?').run(next.totalLayers, existing.id);
      }
      return;
    }

    if (!wasRunning) return;

    const finalStatus =
      next.state === 'FINISH' ? 'finished' : next.state === 'FAILED' ? 'failed' : null;
    if (!finalStatus) return;

    const open = this.findOpenPrint(conn.row.id, previous);
    if (!open) return;

    db.prepare(
      `UPDATE prints
          SET status = ?,
              finished_at = datetime('now'),
              duration_s = CAST((julianday('now') - julianday(started_at)) * 86400 AS INTEGER)
        WHERE id = ?`,
    ).run(finalStatus, open.id);

    // Anlass für den Filament-Abgleich mit der Cloud (siehe taskSync).
    if (finalStatus === 'finished') {
      this.emit('print-finished', { printerId: conn.row.id, printId: open.id });
    }
  }

  private findOpenPrint(
    printerId: number,
    status: PrinterStatus,
  ): { id: number; layers_total: number | null } | undefined {
    if (status.subtaskId) {
      const bySubtask = db
        .prepare(
          `SELECT id, layers_total FROM prints
            WHERE printer_id = ? AND subtask_id = ? AND status = 'running'`,
        )
        .get(printerId, status.subtaskId) as { id: number; layers_total: number | null } | undefined;
      if (bySubtask) return bySubtask;
    }

    return db
      .prepare(
        `SELECT id, layers_total FROM prints
          WHERE printer_id = ? AND status = 'running'
          ORDER BY started_at DESC LIMIT 1`,
      )
      .get(printerId) as { id: number; layers_total: number | null } | undefined;
  }

  /**
   * Versucht, den Dateinamen vom Drucker einer Datei in der Bibliothek
   * zuzuordnen — der Drucker meldet z.B. "Benchy.gcode.3mf" für "Benchy.3mf".
   */
  private matchLibraryFile(gcodeFile: string): { fileId: number; modelId: number } | null {
    const base = gcodeFile
      .split('/')
      .pop()!
      .replace(/\.gcode\.3mf$/i, '')
      .replace(/\.(3mf|gcode|stl)$/i, '')
      .trim();
    if (!base) return null;

    const row = db
      .prepare(
        `SELECT id, model_id FROM files
          WHERE orig_name = ? OR orig_name = ? OR orig_name LIKE ?
          ORDER BY (orig_name = ?) DESC, id DESC LIMIT 1`,
      )
      .get(`${base}.3mf`, `${base}.stl`, `${base}%`, `${base}.3mf`) as
      | { id: number; model_id: number }
      | undefined;

    return row ? { fileId: row.id, modelId: row.model_id } : null;
  }

  /** Statuspersistenz entprellen — der Drucker sendet mehrmals pro Sekunde. */
  private schedulePersist(conn: Connection): void {
    if (conn.persistTimer) return;
    conn.persistTimer = setTimeout(() => {
      conn.persistTimer = null;
      db.prepare(
        `INSERT INTO printer_state (printer_id, online, state, updated_at)
         VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(printer_id) DO UPDATE
           SET online = excluded.online, state = excluded.state, updated_at = excluded.updated_at`,
      ).run(conn.row.id, conn.status.online ? 1 : 0, JSON.stringify(conn.status));
    }, 5_000);
  }

  private emitUpdate(conn: Connection): void {
    this.emit('update', {
      printerId: conn.row.id,
      name: conn.row.name,
      status: conn.status,
      lastError: conn.lastError,
    });
  }

  private nextSequence(conn: Connection): string {
    conn.sequence += 1;
    return String(conn.sequence);
  }

  private publish(conn: Connection, payload: unknown): boolean {
    if (!conn.client?.connected) return false;
    conn.client.publish(`device/${conn.row.serial}/request`, JSON.stringify(payload), { qos: 0 });
    return true;
  }

  /** Steuerbefehle an den Drucker. Gibt false zurück, wenn keine Verbindung besteht. */
  command(
    printerId: number,
    command:
      | 'pause'
      | 'resume'
      | 'stop'
      | 'light_on'
      | 'light_off'
      | 'refresh'
      | 'speed_1'
      | 'speed_2'
      | 'speed_3'
      | 'speed_4',
  ): boolean {
    const conn = this.connections.get(printerId);
    if (!conn) return false;
    const sequenceId = this.nextSequence(conn);

    if (command === 'refresh') {
      return this.publish(conn, { pushing: { sequence_id: sequenceId, command: 'pushall' } });
    }

    if (command.startsWith('speed_')) {
      const level = command.slice(6);
      return this.publish(conn, {
        print: {
          sequence_id: sequenceId,
          command: 'print_speed',
          param: level,
        },
      });
    }

    if (command === 'light_on' || command === 'light_off') {
      return this.publish(conn, {
        system: {
          sequence_id: sequenceId,
          command: 'ledctrl',
          led_node: 'chamber_light',
          led_mode: command === 'light_on' ? 'on' : 'off',
          led_on_time: 500,
          led_off_time: 500,
          loop_times: 0,
          interval_time: 0,
        },
      });
    }

    return this.publish(conn, { print: { sequence_id: sequenceId, command } });
  }
}

export const printerManager = new PrinterManager();
