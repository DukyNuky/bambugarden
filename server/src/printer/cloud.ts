/**
 * Anbindung an die Bambu-Cloud. Die API ist nicht offiziell dokumentiert und
 * kann sich mit Bambu-Updates ändern — deshalb ist alles hier defensiv gebaut
 * und Fehler werden als lesbare Meldungen nach oben gereicht.
 */

export type CloudRegion = 'eu' | 'cn';

function apiBase(region: CloudRegion): string {
  return region === 'cn' ? 'https://api.bambulab.cn' : 'https://api.bambulab.com';
}

export function mqttHost(region: CloudRegion): string {
  return region === 'cn' ? 'cn.mqtt.bambulab.cn' : 'us.mqtt.bambulab.com';
}

export type LoginResult =
  | { status: 'ok'; accessToken: string; refreshToken?: string }
  | { status: 'needs-code'; via: 'email' | 'tfa' };

async function postJson(url: string, body: unknown): Promise<any> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // Ohne plausiblen User-Agent antwortet die API teilweise mit 403.
      'User-Agent': 'bambu-network-agent/01.09.05.01',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });

  const text = await response.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Unerwartete Antwort der Bambu-Cloud (HTTP ${response.status})`);
  }

  if (!response.ok) {
    throw new Error(data?.message || data?.error || `Bambu-Cloud antwortete mit HTTP ${response.status}`);
  }
  return data;
}

/** Schritt 1: Login mit E-Mail und Passwort. */
export async function cloudLogin(
  region: CloudRegion,
  account: string,
  password: string,
): Promise<LoginResult> {
  const data = await postJson(`${apiBase(region)}/v1/user-service/user/login`, {
    account,
    password,
    apiError: '',
  });

  if (data.accessToken) {
    return { status: 'ok', accessToken: data.accessToken, refreshToken: data.refreshToken };
  }

  // loginType signalisiert, dass noch ein zweiter Faktor fehlt.
  if (data.loginType === 'verifyCode') return { status: 'needs-code', via: 'email' };
  if (data.loginType === 'tfa') return { status: 'needs-code', via: 'tfa' };

  throw new Error(data?.message || 'Login fehlgeschlagen — Zugangsdaten prüfen');
}

/** Fordert einen Bestätigungscode per E-Mail an. */
export async function requestCloudCode(region: CloudRegion, email: string): Promise<void> {
  await postJson(`${apiBase(region)}/v1/user-service/user/sendemail/code`, {
    email,
    type: 'codeLogin',
  });
}

/** Schritt 2: Login mit dem per E-Mail zugestellten Code abschließen. */
export async function cloudLoginWithCode(
  region: CloudRegion,
  account: string,
  code: string,
): Promise<LoginResult> {
  const data = await postJson(`${apiBase(region)}/v1/user-service/user/login`, {
    account,
    code,
  });

  if (data.accessToken) {
    return { status: 'ok', accessToken: data.accessToken, refreshToken: data.refreshToken };
  }
  throw new Error(data?.message || 'Code wurde nicht akzeptiert');
}

/** Liste der mit dem Account verbundenen Drucker — für die Seriennummer. */
export async function cloudDevices(
  region: CloudRegion,
  accessToken: string,
): Promise<{ dev_id: string; name: string; dev_model_name: string; online: boolean }[]> {
  const response = await fetch(`${apiBase(region)}/v1/iot-service/api/user/bind`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'User-Agent': 'bambu-network-agent/01.09.05.01',
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Geräteliste nicht abrufbar (HTTP ${response.status})`);

  const data = (await response.json()) as any;
  return data?.devices ?? [];
}

// ---------- Druckaufträge ----------

export type CloudTaskFilament = { type: string; color: string; grams: number };

/** Ein abgeschlossener Auftrag, wie ihn die Cloud kennt — auf das Nötige reduziert. */
export type CloudTask = {
  id: string;
  title: string;
  deviceId: string;
  /** Epoch-Millisekunden, oder null wenn die Cloud nichts geliefert hat. */
  startTime: number | null;
  endTime: number | null;
  /** Vom Slicer berechnetes Filamentgewicht des Auftrags in Gramm. */
  grams: number | null;
  seconds: number | null;
  filaments: CloudTaskFilament[];
};

function toEpoch(value: unknown): number | null {
  if (typeof value !== 'string' || !value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function positive(value: unknown): number | null {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function normalizeTask(hit: any): CloudTask {
  // Pro AMS-Fach steht drin, wie viel Gramm daraus gezogen wurden.
  const filaments: CloudTaskFilament[] = (Array.isArray(hit?.amsDetailMapping) ? hit.amsDetailMapping : [])
    .map((entry: any) => ({
      type: String(entry?.targetFilamentType || entry?.filamentType || '').toUpperCase(),
      color: typeof entry?.targetColor === 'string' ? `#${entry.targetColor.slice(0, 6)}` : '',
      grams: positive(entry?.weight) ?? 0,
    }))
    .filter((entry: CloudTaskFilament) => entry.grams > 0);

  const summed = filaments.reduce((total, entry) => total + entry.grams, 0);

  return {
    id: String(hit?.id ?? ''),
    title: String(hit?.title ?? ''),
    deviceId: String(hit?.deviceId ?? ''),
    startTime: toEpoch(hit?.startTime),
    endTime: toEpoch(hit?.endTime),
    // Das Gesamtgewicht steht meist direkt am Auftrag; sonst die Fächer summieren.
    grams: positive(hit?.weight) ?? (summed > 0 ? Math.round(summed * 100) / 100 : null),
    seconds: positive(hit?.costTime) === null ? null : Math.round(Number(hit.costTime)),
    filaments,
  };
}

/**
 * Die eigenen Druckaufträge aus der Cloud. Enthält Gewicht und Druckzeit, die
 * über MQTT nie gemeldet werden — damit lässt sich der Filamentverbrauch auch
 * für Drucke nachtragen, die direkt aus Bambu Studio kamen.
 */
export async function cloudTasks(
  region: CloudRegion,
  accessToken: string,
  options: { deviceId?: string; limit?: number } = {},
): Promise<CloudTask[]> {
  const params = new URLSearchParams({ limit: String(Math.min(options.limit ?? 50, 100)) });
  if (options.deviceId) params.set('deviceId', options.deviceId);

  const response = await fetch(`${apiBase(region)}/v1/user-service/my/tasks?${params}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'User-Agent': 'bambu-network-agent/01.09.05.01',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(20_000),
  });

  if (response.status === 401 || response.status === 403) {
    throw new Error('Cloud-Token abgelaufen — bitte den Cloud-Zugang des Druckers erneuern');
  }
  if (!response.ok) {
    throw new Error(`Druckaufträge nicht abrufbar (HTTP ${response.status})`);
  }

  const data = (await response.json()) as { hits?: unknown[] };
  const hits = Array.isArray(data?.hits) ? data.hits : [];
  return hits.map(normalizeTask).filter((task) => task.id !== '');
}

/**
 * Der MQTT-Benutzername der Cloud ist "u_<uid>". Bei JWT-förmigen Access-Tokens
 * steht die uid direkt in den Claims — darauf ist aber kein Verlass, Bambu gibt
 * je nach Kontostand auch undurchsichtige Tokens aus. Deshalb nur ein Versuch,
 * der bei Misserfolg still aufgibt; `fetchCloudUid` ist der zuverlässige Weg.
 */
export function uidFromToken(accessToken: string): string | null {
  const payload = accessToken.split('.')[1];
  if (!payload) return null;

  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
      username?: string;
      uid?: number | string;
      sub?: string;
    };
    if (typeof claims.username === 'string' && claims.username) return claims.username;
    if (claims.uid !== undefined && claims.uid !== null) return `u_${claims.uid}`;
    if (typeof claims.sub === 'string' && /^\d+$/.test(claims.sub)) return `u_${claims.sub}`;
    return null;
  } catch {
    return null;
  }
}

/**
 * Holt die Konto-uid über die API. Das funktioniert unabhängig davon, welches
 * Token-Format Bambu gerade ausgibt, und ist damit die verlässliche Quelle für
 * den MQTT-Benutzernamen.
 */
export async function fetchCloudUid(
  region: CloudRegion,
  accessToken: string,
): Promise<string | null> {
  const endpoints = [
    '/v1/design-user-service/my/preference',
    '/v1/user-service/my/profile',
  ];

  for (const path of endpoints) {
    try {
      const response = await fetch(`${apiBase(region)}${path}`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'User-Agent': 'bambu-network-agent/01.09.05.01',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) continue;

      const data = (await response.json()) as { uid?: number | string; uidStr?: string };
      const uid = data?.uidStr ?? data?.uid;
      if (uid !== undefined && uid !== null && String(uid).length > 0) return `u_${uid}`;
    } catch {
      // Nächsten Endpunkt versuchen.
    }
  }

  return null;
}

/** uid ermitteln: erst aus dem Token, sonst über die API. */
export async function resolveMqttUsername(
  region: CloudRegion,
  accessToken: string,
): Promise<string> {
  const fromToken = uidFromToken(accessToken);
  if (fromToken) return fromToken;

  const fromApi = await fetchCloudUid(region, accessToken);
  if (fromApi) return fromApi;

  throw new Error(
    'Konto-ID konnte weder aus dem Token noch über die Bambu-API ermittelt werden — bitte in den Drucker-Einstellungen neu anmelden',
  );
}
