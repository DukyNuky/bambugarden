document.getElementById('file').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  const status = document.getElementById('status');
  status.textContent = 'Übertragung läuft …';
  try {
    const background = await browser.runtime.getBackgroundPage();
    const { connection } = await browser.storage.local.get('connection');
    if (!connection) throw new Error('Zuerst die Erweiterung verbinden.');
    await background.saveModel(connection, file, file.name, false);
    status.textContent = 'In BambuGarden gesichert.';
  } catch (error) { status.textContent = error.message; }
};
