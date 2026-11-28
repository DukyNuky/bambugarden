/** Roher `print`-Block aus dem MQTT-Report des Druckers (nur die Felder, die wir nutzen). */
export type BambuPrintReport = {
  gcode_state?: string;
  mc_percent?: number;
  mc_remaining_time?: number;
  layer_num?: number;
  total_layer_num?: number;
  gcode_file?: string;
  subtask_name?: string;
  subtask_id?: string;
  nozzle_temper?: number;
  nozzle_target_temper?: number;
  bed_temper?: number;
  bed_target_temper?: number;
  chamber_temper?: number;
  wifi_signal?: string;
  print_error?: number;
  spd_lvl?: number;
  cooling_fan_speed?: string;
  big_fan1_speed?: string;
  lights_report?: { node: string; mode: string }[];
  ams?: {
    ams?: {
      id?: string;
      humidity?: string;
      temp?: string;
      tray?: { id?: string; tray_type?: string; tray_color?: string; remain?: number }[];
    }[];
    tray_now?: string;
  };
  vt_tray?: {
    tray_type?: string;
    tray_color?: string;
    remain?: number;
  };
};

export type AmsTray = {
  id: string;
  type: string;
  color: string;
  remain: number;
  active: boolean;
};

export type AmsUnit = {
  id: string;
  humidity: number | null;
  temp: number | null;
  trays: AmsTray[];
};

export type ExternalSpool = {
  type: string;
  color: string;
  active: boolean;
};

/** Auf das reduziert, was die UI wirklich anzeigt — unabhängig von LAN oder Cloud. */
export type PrinterStatus = {
  online: boolean;
  /** 'IDLE' | 'PREPARE' | 'RUNNING' | 'PAUSE' | 'FINISH' | 'FAILED' | 'UNKNOWN' */
  state: string;
  progress: number;
  remainingMinutes: number;
  layer: number;
  totalLayers: number;
  taskName: string;
  gcodeFile: string;
  subtaskId: string;
  nozzleTemp: number;
  nozzleTarget: number;
  bedTemp: number;
  bedTarget: number;
  chamberTemp: number | null;
  fanSpeed: number;
  speedLevel: number;
  lightOn: boolean;
  wifiSignal: string;
  errorCode: number;
  ams: AmsTray[];
  amsUnits?: AmsUnit[];
  externalSpool?: ExternalSpool | null;
  updatedAt: string;
};

export function emptyStatus(): PrinterStatus {
  return {
    online: false,
    state: 'UNKNOWN',
    progress: 0,
    remainingMinutes: 0,
    layer: 0,
    totalLayers: 0,
    taskName: '',
    gcodeFile: '',
    subtaskId: '',
    nozzleTemp: 0,
    nozzleTarget: 0,
    bedTemp: 0,
    bedTarget: 0,
    chamberTemp: null,
    fanSpeed: 0,
    speedLevel: 2,
    lightOn: false,
    wifiSignal: '',
    errorCode: 0,
    ams: [],
    amsUnits: [],
    externalSpool: null,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Der Drucker sendet Teil-Reports: Felder, die sich nicht geändert haben,
 * fehlen einfach. Deshalb wird immer auf den bisherigen Zustand gemerged.
 */
export function mergeReport(previous: PrinterStatus, report: BambuPrintReport): PrinterStatus {
  const next: PrinterStatus = { ...previous, online: true, updatedAt: new Date().toISOString() };

  if (report.gcode_state !== undefined) next.state = report.gcode_state;
  if (report.mc_percent !== undefined) next.progress = report.mc_percent;
  if (report.mc_remaining_time !== undefined) next.remainingMinutes = report.mc_remaining_time;
  if (report.layer_num !== undefined) next.layer = report.layer_num;
  if (report.total_layer_num !== undefined) next.totalLayers = report.total_layer_num;
  if (report.subtask_name !== undefined) next.taskName = report.subtask_name;
  if (report.gcode_file !== undefined) next.gcodeFile = report.gcode_file;
  if (report.subtask_id !== undefined) next.subtaskId = report.subtask_id;
  if (report.nozzle_temper !== undefined) next.nozzleTemp = report.nozzle_temper;
  if (report.nozzle_target_temper !== undefined) next.nozzleTarget = report.nozzle_target_temper;
  if (report.bed_temper !== undefined) next.bedTemp = report.bed_temper;
  if (report.bed_target_temper !== undefined) next.bedTarget = report.bed_target_temper;
  if (report.chamber_temper !== undefined) next.chamberTemp = report.chamber_temper;
  if (report.wifi_signal !== undefined) next.wifiSignal = report.wifi_signal;
  if (report.print_error !== undefined) next.errorCode = report.print_error;
  if (report.spd_lvl !== undefined) next.speedLevel = report.spd_lvl;

  // Das P1P meldet den Teilelüfter mal als cooling_fan_speed, mal als big_fan1_speed.
  const fan = report.cooling_fan_speed ?? report.big_fan1_speed;
  if (fan !== undefined) next.fanSpeed = Math.round((Number(fan) / 15) * 100);

  const chamberLight = report.lights_report?.find((l) => l.node === 'chamber_light');
  if (chamberLight) next.lightOn = chamberLight.mode === 'on';

  const activeTrayRaw = report.ams?.tray_now;
  const activeTrayNum = activeTrayRaw !== undefined ? Number(activeTrayRaw) : NaN;

  if (report.ams?.ams) {
    next.amsUnits = report.ams.ams.map((unit) => {
      const unitIndex = Number(unit.id ?? '0');
      const hum = unit.humidity !== undefined ? Number(unit.humidity) : NaN;
      const tmp = unit.temp !== undefined ? Number(unit.temp) : NaN;
      const trays: AmsTray[] = (unit.tray ?? []).map((tray) => {
        const trayIndex = Number(tray.id ?? '0');
        const globalIndex = Number.isFinite(unitIndex) && Number.isFinite(trayIndex) ? unitIndex * 4 + trayIndex : -1;
        return {
          id: `${unit.id ?? '0'}-${tray.id ?? '0'}`,
          type: tray.tray_type || 'leer',
          color: tray.tray_color ? `#${tray.tray_color.slice(0, 6)}` : '#3a3a3d',
          remain: tray.remain ?? -1,
          active: Number.isFinite(activeTrayNum) && globalIndex >= 0 && activeTrayNum === globalIndex,
        };
      });
      return {
        id: String(unit.id ?? '0'),
        humidity: Number.isFinite(hum) ? hum : null,
        temp: Number.isFinite(tmp) ? tmp : null,
        trays,
      };
    });
    next.ams = next.amsUnits.flatMap((u) => u.trays);
  }

  if (report.vt_tray) {
    const t = report.vt_tray.tray_type?.trim() || '';
    if (t) {
      next.externalSpool = {
        type: t,
        color: report.vt_tray.tray_color ? `#${report.vt_tray.tray_color.slice(0, 6)}` : '#71717a',
        active: activeTrayNum === 254,
      };
    } else {
      next.externalSpool = null;
    }
  } else if (Number.isFinite(activeTrayNum) && next.externalSpool) {
    next.externalSpool = { ...next.externalSpool, active: activeTrayNum === 254 };
  }

  return next;
}
