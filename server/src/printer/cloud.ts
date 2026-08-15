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

/**
 * Der MQTT-Benutzername der Cloud steckt als `username` im Access-Token (JWT).
 * Das Token wird hier nicht validiert — das macht der Broker.
 */
export function mqttUsernameFromToken(accessToken: string): string {
  const payload = accessToken.split('.')[1];
  if (!payload) throw new Error('Access-Token hat kein lesbares JWT-Format');

  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    const username = claims.username ?? (claims.uid ? `u_${claims.uid}` : null);
    if (!username) throw new Error('Kein Benutzername im Token');
    return String(username);
  } catch (error) {
    throw new Error(`Access-Token konnte nicht gelesen werden: ${(error as Error).message}`);
  }
}
