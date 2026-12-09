// Downloads the two WASM modules, verifies them and copies only the files that the app needs.
// Usage: node scripts/fetch-wasm.mjs [kaspa|engine]
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';

// A .gitignore inside a package is left out on purpose: it would keep these files out of this repository.
const MODULES = {
  kaspa: {
    url: 'https://github.com/kaspanet/rusty-kaspa/releases/download/v2.1.0/kaspa-wasm32-sdk-v2.1.0.zip',
    sha256: 'ba674e109ff5dd8bedc4dc2ee8a5ecdf4b600b1178a541d77888ec58310b6124',
    prefix: 'kaspa-wasm32-sdk/web/kaspa/',
    files: ['kaspa.js', 'kaspa.d.ts', 'kaspa_bg.wasm', 'kaspa_bg.wasm.d.ts', 'package.json', 'LICENSE'],
  },
  engine: {
    url: 'https://github.com/thesheepcat/kaspa-txscript-engine-wasm/releases/download/v0.2.0/kaspa-txscript-engine-wasm-v0.2.0.zip',
    sha256: '05b61a4f92a6cc2931c5cd0866a0df674473a6c9bf072e2700e6720ae2a6885f',
    prefix: 'pkg/web/',
    files: [
      'kaspa_txscript_engine.js',
      'kaspa_txscript_engine.d.ts',
      'kaspa_txscript_engine_bg.wasm',
      'kaspa_txscript_engine_bg.wasm.d.ts',
      'package.json',
      'LICENSE',
    ],
  },
};

const names = process.argv[2] ? [process.argv[2]] : Object.keys(MODULES);
for (const name of names) {
  const { url, sha256, prefix, files } = MODULES[name];
  const target = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'wasm', name);
  console.log(`Downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
  const zip = Buffer.from(await response.arrayBuffer());
  const actual = createHash('sha256').update(zip).digest('hex');
  if (actual !== sha256) throw new Error(`SHA-256 mismatch: expected ${sha256}, got ${actual}`);

  const wanted = new Set(files.map((file) => prefix + file));
  const entries = unzipSync(zip, { filter: (file) => wanted.has(file.name) });
  for (const file of wanted) if (!entries[file]) throw new Error(`Missing from the zip: ${file}`);
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  for (const file of files) await writeFile(path.join(target, file), entries[prefix + file]);
  console.log(`Verified and copied to ${path.relative(process.cwd(), target)}`);
}
