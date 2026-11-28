const el = id => document.getElementById(id);
async function refresh() {
  const { connection, result } = await browser.storage.local.get(['connection', 'result']);
  el('connect').hidden = Boolean(connection);
  el('account').hidden = !connection;
  el('username').textContent = connection ? connection.username + ' · ' + new URL(connection.origin).host : '';
  el('maker').checked = Boolean(connection?.maker);
  el('models').checked = Boolean(connection?.models);
  el('status').textContent = result?.message || '';
  el('last').hidden = !connection || !result?.id;
  if (!el('last').hidden) el('last').href = connection.origin + '/model/' + result.id;
}
async function send(message) {
  try {
    const reply = await browser.runtime.sendMessage(message);
    if (reply?.error) throw new Error(reply.error);
    await refresh();
  } catch (error) { el('status').textContent = error.message; }
}
el('pair').onclick = () => send({ action: 'pair', code: el('code').value.trim() });
el('disconnect').onclick = () => send({ action: 'disconnect' });
for (const key of ['maker', 'models']) {
  el(key).onchange = () => send({ action: 'switch', key, value: el(key).checked });
}
el('choose').onclick = () => browser.tabs.create({ url: browser.runtime.getURL('file.html') });
browser.storage.onChanged.addListener(refresh);
refresh();
