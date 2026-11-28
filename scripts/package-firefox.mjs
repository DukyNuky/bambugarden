import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../server/package.json', import.meta.url));
const AdmZip = require('adm-zip');
const directory = fileURLToPath(new URL('../firefox/', import.meta.url));
const zip = new AdmZip();
for (const name of readdirSync(directory).sort()) zip.addLocalFile(directory + name);
zip.writeZip(fileURLToPath(new URL('../web/dist/bambugarden-firefox.zip', import.meta.url)));
