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

/** Was der Manager vom Fastify-Logger braucht. */
type Logger = { warn: (details: object, message: string) => void };

type OpenPrint = { id: number; task_name: string; subtask_id: string | null; layers_total: number | null };

/** Lokale Drucke (SD-Karte, LAN) melden als Auftrags-ID "0" oder gar keine. */
function taskId(value: string | null | undefined): string | null {
  const id = String(value ?? '').trim();
  return id && id !== '0' ? id : null;
}

/**
 * Gehört der offene Eintrag zu dem Auftrag, den der Drucker gerade meldet?
 * Der Name ändert sich während eines Drucks nicht; die Auftrags-ID entscheidet
 * zusätzlich, wenn beide Seiten eine echte haben.
 */
function sameJob(open: OpenPrint, status: PrinterStatus): boolean {
  if (status.taskName && open.task_name !== status.taskName) return false;
  const known = taskId(open.subtask_id);
  const reported = taskId(status.subtaskId);
  return !known || !reported || known === reported;
}

/** ISO-Zeitstempel im Format von datetime('now'): UTC ohne Zonenangabe. */
function sqlTime(iso: string): string | null {
  const time = Date.parse(iso);
  return Number.isFinite(time) ? new Date(time).toISOString().replace('T', ' ').slice(0, 19) : null;
}

class PrinterManager extends EventEmitter {
  private connections = new Map<number, Connection>();
  private log: Logger = { warn: (details, message) => console.warn(message, details) };

  /** Alle aktivierten Drucker aus der DB verbinden. */
  start(log?: Logger): void {
    if (log) this.log = log;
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
      // Der Handler läuft innerhalb von mqtt.js, das Exceptions nicht abfängt:
      // Ein Fehler hier würde sonst den ganzen Prozess beenden.
      try {
        this.handleReport(conn, message.print as BambuPrintReport);
      } catch (error) {
        this.log.warn({ err: error, printerId: row.id }, 'Druckermeldung konnte nicht verarbeitet werden');
      }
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
    try {
      this.trackPrint(conn, previous, conn.status);
    } catch (error) {
      // Die Druckhistorie darf den Live-Status nicht mitreißen.
      this.log.warn({ err: error, printerId: conn.row.id }, 'Druckhistorie konnte nicht fortgeschrieben werden');
    }
    this.schedulePersist(conn);
    this.emitUpdate(conn);
  }

  /**
   * Druckhistorie aus den Statuswechseln ableiten. Der Drucker liefert keine
   * Job-Events, also wird der Übergang IDLE→RUNNING→FINISH ausgewertet.
   */
  private trackPrint(conn: Connection, previous: PrinterStatus, next: PrinterStatus): void {
    const printerId = conn.row.id;

    if (next.state === 'RUNNING' && next.taskName) {
      const open = this.openPrint(printerId);
      if (open && sameJob(open, next)) {
        if (next.totalLayers && !open.layers_total) {
          db.prepare('UPDATE prints SET layers_total = ? WHERE id = ?').run(next.totalLayers, open.id);
        }
        return;
      }

      // Ein offener Eintrag zu einem anderen Auftrag ist vorbei, ohne dass wir
      // sein Ende gesehen haben. Abschließen, statt den neuen Druck darin
      // aufgehen zu lassen.
      if (open) this.closeUnseen(printerId, previous);

      const link = this.matchLibraryFile(next.gcodeFile || next.taskName);
      db.prepare(
        `INSERT INTO prints (printer_id, task_name, gcode_file, subtask_id, model_id, file_id,
                             status, layers_total)
         VALUES (?, ?, ?, ?, ?, ?, 'running', ?)`,
      ).run(
        printerId,
        next.taskName,
        next.gcodeFile || null,
        taskId(next.subtaskId),
        link?.modelId ?? null,
        link?.fileId ?? null,
        next.totalLayers || null,
      );
      return;
    }

    if (!RUNNING_STATES.has(previous.state)) return;

    const finalStatus =
      next.state === 'FINISH' ? 'finished' : next.state === 'FAILED' ? 'failed' : null;
    if (!finalStatus) return;

    const open = this.openPrint(printerId);
    if (!open) return;

    // Den gerade beendeten Auftrag haben wir nie laufen sehen — der offene
    // Eintrag gehört zu einem früheren.
    if (!sameJob(open, next)) {
      this.closeUnseen(printerId, previous);
      return;
    }

    db.prepare(
      `UPDATE prints
          SET status = ?,
              finished_at = datetime('now'),
              duration_s = CAST((julianday('now') - julianday(started_at)) * 86400 AS INTEGER)
        WHERE id = ?`,
    ).run(finalStatus, open.id);

    // Anlass für den Filament-Abgleich mit der Cloud (siehe taskSync).
    if (finalStatus === 'finished') {
      this.emit('print-finished', { printerId, printId: open.id });
    }
    // Anlass, die gedruckte Platte von der SD-Karte zu sichern (siehe archive.ts) —
    // auch nach einem Fehlschlag, denn genau die will man meist nochmal drucken.
    this.emit('print-ended', { printerId, printId: open.id, status: finalStatus });
  }

  private openPrint(printerId: number): OpenPrint | undefined {
    return db
      .prepare(
        `SELECT id, task_name, subtask_id, layers_total FROM prints
          WHERE printer_id = ? AND status = 'running'
          ORDER BY started_at DESC, id DESC LIMIT 1`,
      )
      .get(printerId) as OpenPrint | undefined;
  }

  /**
   * Offene Einträge abschließen, deren Ende wir verpasst haben (Verbindung
   * weg, Neustart). Wie der Druck ausging, ist unbekannt; er zählt als fertig,
   * weil das der Normalfall ist. Als Ende gilt die letzte Meldung davor. Die
   * Dauer bleibt leer — im Cloud-Modus trägt der Abgleich mit den
   * Cloud-Aufträgen sie samt Gewicht nach.
   */
  private closeUnseen(printerId: number, lastSeen: PrinterStatus): void {
    const closed = db
      .prepare(
        `UPDATE prints
            SET status = 'finished',
                finished_at = MAX(started_at, COALESCE(?, datetime('now')))
          WHERE printer_id = ? AND status = 'running'`,
      )
      .run(sqlTime(lastSeen.updatedAt), printerId);

    if (closed.changes > 0) this.emit('print-finished', { printerId });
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
      // Läuft im Timer: Eine Exception würde hier ebenfalls den Prozess beenden.
      try {
        db.prepare(
          `INSERT INTO printer_state (printer_id, online, state, updated_at)
           VALUES (?, ?, ?, datetime('now'))
           ON CONFLICT(printer_id) DO UPDATE
             SET online = excluded.online, state = excluded.state, updated_at = excluded.updated_at`,
        ).run(conn.row.id, conn.status.online ? 1 : 0, JSON.stringify(conn.status));
      } catch (error) {
        this.log.warn({ err: error, printerId: conn.row.id }, 'Druckerstatus konnte nicht gespeichert werden');
      }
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
