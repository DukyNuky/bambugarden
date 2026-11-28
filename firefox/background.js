/* global browser */
let connection;
const ready = browser.storage.local.get('connection').then(values => { connection = values.connection; });
const modelName = name => /\.(?:stl|3mf)$/i.test(name || '');
const leaf = path => String(path || '').split(/[\\/]/).pop();
const current = snapshot => snapshot && snapshot.key === connection?.key && snapshot.origin === connection?.origin;
const pending = new Map();
const captures = new Map();
let buffered = 0;
const captureLimit = 512 * 1024 * 1024;

function webURL(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch { return null; }
}

function makerPage(value) {
  const url = webURL(value);
  return url?.protocol === 'https:' && /(^|\.)makerworld\.com(\.cn)?$/.test(url.hostname);
}

function modelHost(url) {
  return url.protocol === 'https:' && (makerPage(url.href)
    || /(^|\.)(bblmw\.com|bblmw\.cn|bambulab\.com)$/.test(url.hostname)
    || ['or-cloud-makerlab-prod.s3-accelerate.amazonaws.com', 'sh-makerlab-prod.oss-cn-shanghai.aliyuncs.com'].includes(url.hostname));
}

function status(snapshot, message, id) {
  if (current(snapshot)) return browser.storage.local.set({ result: { message, id } });
}

async function api(snapshot, path, options = {}) {
  const response = await fetch(snapshot.origin + path, {
    ...options, credentials: 'omit', redirect: 'error', cache: 'no-store',
    headers: { ...options.headers, Authorization: 'Bearer ' + snapshot.key },
    signal: AbortSignal.timeout(180000),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || 'BambuGarden antwortet mit HTTP ' + response.status);
  }
  return response.json();
}

async function saveModel(snapshot, blob, name, maker) {
  if (!current(snapshot)) throw new Error('Verbindung wurde geändert.');
  if (!blob.size || blob.size > snapshot.maxBytes || !modelName(name)) {
    throw new Error('Dateityp oder Dateigröße für diesen Import ungeeignet.');
  }
  const { id } = await api(snapshot, '/api/extension/archive', {
    method: 'POST', body: blob,
    headers: { 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent(leaf(name)),
      'X-MakerWorld': maker ? '1' : '0' },
  });
  await status(snapshot, 'Gesichert: ' + name, id);
  return id;
}

function run(snapshot, key, work) {
  if (pending.has(key)) return;
  pending.set(key, true);
  Promise.resolve().then(work).catch(error => status(snapshot, 'Import ausstehend: ' + error.message
    + ' Du kannst die heruntergeladene Datei im Add-on auswählen.')).finally(() => pending.delete(key));
}

async function retrieve(snapshot, url, name, maker) {
  const response = await fetch(url.href, {
    credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(120000),
  });
  if (!response.ok || !response.body) throw new Error('Downloadquelle antwortet mit HTTP ' + response.status);
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > snapshot.maxBytes) {
      await reader.cancel();
      throw new Error('Datei überschreitet das Uploadlimit.');
    }
    parts.push(value);
  }
  await saveModel(snapshot, new Blob(parts), name, maker);
}

function makerDownload(snapshot, value, hint, fallback = 'MakerWorld.3mf') {
  const url = webURL(value);
  if (!url || !modelHost(url)) throw new Error('Unbekannte MakerWorld-Downloadadresse.');
  let name = leaf(hint);
  if (!name) {
    try { name = leaf(decodeURIComponent(url.pathname)); } catch { name = ''; }
  }
  if (!/\.3mf$/i.test(name)) name = fallback;
  run(snapshot, url.href, () => retrieve(snapshot, url, name, true));
}

// Studio-Links können als Link im Dokument oder aus einer API-Antwort entstehen.
function studioLink(snapshot, uri) {
  const raw = /^bambustudio:\/\/open\/?\?file=(.+)$/i.exec(uri)?.[1];
  if (!raw) return;
  const [file, name] = raw.split('&name=');
  const address = /^https:\/\//i.test(file) ? file : decodeURIComponent(file);
  makerDownload(snapshot, address, name ? decodeURIComponent(name) : '');
}

function observeProfile(request) {
  const snapshot = connection;
  const url = new URL(request.url);
  const page = request.documentUrl || request.originUrl;
  if (!snapshot?.maker || request.incognito || request.tabId < 0 || !makerPage(page)
      || !modelHost(url) || !/\/f3mf\/?$/i.test(url.pathname)) return;
  const stream = browser.webRequest.filterResponseData(request.requestId);
  const chunks = [];
  let size = 0;
  stream.ondata = ({ data }) => {
    stream.write(data);
    size += data.byteLength;
    if (size > snapshot.maxBytes) {
      chunks.length = 0;
      stream.disconnect();
      status(snapshot, 'MakerWorld-Profil überschreitet das Uploadlimit.');
    } else chunks.push(data);
  };
  stream.onstop = () => {
    stream.close();
    if (!size || !current(snapshot) || !connection.maker) return;
    const blob = new Blob(chunks);
    const profile = url.pathname.match(/\/instance\/(\d+)\//)?.[1];
    const fallback = profile ? 'MakerWorld-' + profile + '.3mf' : 'MakerWorld.3mf';
    run(snapshot, request.requestId, async () => {
      const magic = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
      if (magic[0] === 80 && magic[1] === 75) return saveModel(snapshot, blob, fallback, true);
      if (size > 1048576) throw new Error('Unbekannte MakerWorld-Antwort.');
      const json = JSON.parse(await blob.text());
      const data = json.data || json;
      makerDownload(snapshot, data.url || data.downloadUrl || json.url, data.name || data.fileName, fallback);
    });
  };
}
browser.webRequest.onBeforeRequest.addListener(observeProfile, { urls: [
  'https://*.makerworld.com/*/f3mf*', 'https://*.makerworld.com.cn/*/f3mf*',
  'https://*.bambulab.com/*/f3mf*',
] }, ['blocking']);

// Originalbytes einer Modellantwort kurz behalten. Erst ein abgeschlossener
// Firefox-Download gibt den Upload frei (Vorschauen und Abbrüche bleiben lokal).
function forget(url, item) {
  if (captures.get(url) !== item) return;
  captures.delete(url);
  buffered -= item.size;
  clearTimeout(item.timer);
  item.parts.length = 0;
  item.resolve(null);
}
function capture(request) {
  const snapshot = connection;
  if (!snapshot || request.incognito || request.tabId < 0 || request.statusCode !== 200
      || webURL(request.url)?.origin === snapshot.origin) return;
  const maker = makerPage(request.documentUrl || request.originUrl) || makerPage(request.url);
  if (!(maker ? snapshot.maker : snapshot.models)) return;
  const disposition = request.responseHeaders.find(h => h.name.toLowerCase() === 'content-disposition')?.value || '';
  if (!/\.(stl|3mf)(?:["';\s]|$)/i.test(disposition) && !modelName(new URL(request.url).pathname)) return;
  if (captures.has(request.url)) return;
  const stream = browser.webRequest.filterResponseData(request.requestId);
  const item = { size: 0, parts: [], snapshot, maker };
  item.done = new Promise(resolve => { item.resolve = resolve; });
  captures.set(request.url, item);
  stream.ondata = ({ data }) => {
    stream.write(data);
    if (!captures.has(request.url) || buffered + data.byteLength > captureLimit
        || item.size + data.byteLength > snapshot.maxBytes) {
      stream.disconnect();
      forget(request.url, item);
      return;
    }
    item.parts.push(data);
    item.size += data.byteLength;
    buffered += data.byteLength;
  };
  stream.onerror = () => forget(request.url, item);
  stream.onstop = () => {
    stream.close();
    item.resolve(new Blob(item.parts));
    item.timer = setTimeout(() => forget(request.url, item), 60000);
  };
}
browser.webRequest.onHeadersReceived.addListener(capture,
  { urls: ['https://*/*', 'http://*/*'] }, ['blocking', 'responseHeaders']);

browser.downloads.onChanged.addListener(async delta => {
  if (delta.state?.current !== 'complete') return;
  await ready;
  const snapshot = connection;
  if (!snapshot) return;
  const [item] = await browser.downloads.search({ id: delta.id });
  if (!item || item.incognito || !modelName(item.filename)) return;
  const name = leaf(item.filename);
  const url = webURL(item.url);
  if (url?.origin === snapshot.origin || webURL(item.referrer)?.origin === snapshot.origin) return;
  const entry = captures.get(item.url);
  const maker = entry?.maker || makerPage(item.referrer) || makerPage(item.url);
  if (!(maker ? snapshot.maker : snapshot.models)) return;
  run(snapshot, 'download-' + item.id, async () => {
    if (entry && current(entry.snapshot)) {
      const blob = await entry.done;
      forget(item.url, entry);
      if (blob) return saveModel(snapshot, blob, name, maker);
    }
    if (!url) throw new Error('Die Website erzeugt die Datei lokal.');
    await retrieve(snapshot, url, name, maker);
  });
});

browser.runtime.onMessage.addListener(async (message, sender) => {
  await ready;
  try {
    if (message.action === 'studio') {
      if (connection?.maker && !sender.tab?.incognito && makerPage(sender.url)) studioLink(connection, message.uri);
      return;
    }
    if (sender.url !== browser.runtime.getURL('popup.html')) return;
    if (message.action === 'pair') {
      const url = webURL(message.code);
      if (!url || (url.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(url.hostname))
          || !/^#[\w-]{43}$/.test(url.hash)) throw new Error('Ungültiger Verbindungscode.');
      const next = { origin: url.origin, key: url.hash.slice(1), maker: false, models: false };
      const account = await api(next, '/api/extension/account');
      connection = { ...next, ...account };
      await browser.storage.local.set({ connection, result: { message: 'Verbunden. Gewünschte Importe aktivieren.' } });
    } else if (message.action === 'disconnect') {
      connection = null;
      await browser.storage.local.remove(['connection', 'result']);
    } else if (message.action === 'switch' && connection && ['maker','models'].includes(message.key)) {
      connection = { ...connection, [message.key]: Boolean(message.value) };
      await browser.storage.local.set({ connection });
    }
    return { ok: true };
  } catch (error) { return { error: error.message }; }
});
