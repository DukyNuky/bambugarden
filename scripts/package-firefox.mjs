import { copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../server/package.json', import.meta.url));
const AdmZip = require('adm-zip');
const directory = fileURLToPath(new URL('../firefox/', import.meta.url));
const zip = new AdmZip();
for (const name of readdirSync(directory).sort()) {
  const full = directory + name;
  if (statSync(full).isFile()) zip.addLocalFile(full);
}
zip.writeZip(fileURLToPath(new URL('../web/dist/bambugarden-firefox.zip', import.meta.url)));

const signedXpi = fileURLToPath(new URL('../firefox/signed/bambugarden-firefox.xpi', import.meta.url));
if (existsSync(signedXpi)) {
  copyFileSync(signedXpi, fileURLToPath(new URL('../web/dist/bambugarden-firefox.xpi', import.meta.url)));
}
