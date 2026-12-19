// Prepares Güire release artifacts from the Tauri build:
//   .release/Guire_<version>_x64-setup.exe   (installer with an ASCII name for the URL)
//   .release/Guire_<version>_x64-setup.exe.sig
//   .release/Guire_x64-setup.exe             (stable-name copy for the direct latest download link)
//   .release/Guire_x64-setup.exe.sig
//   .release/latest.json                     (official Tauri updater manifest)
// Usage: node scripts/make-release-assets.mjs [--version 0.8.0] [--notes docs/releases/v0.8.0.md]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'ChiguireDigital/guire';
const args = process.argv.slice(2);
function arg(name, fallback = null) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = String(arg('--version', pkg.version)).replace(/^v/, '');
const notesPath = path.resolve(ROOT, arg('--notes', `docs/releases/v${version}.md`));
const nsisDir = path.join(ROOT, 'apps/desktop/src-tauri/target/release/bundle/nsis');
const installerSrc = path.join(nsisDir, `Güire_${version}_x64-setup.exe`);
const sigSrc = `${installerSrc}.sig`;
if (!fs.existsSync(installerSrc) || !fs.existsSync(sigSrc)) {
  console.error(`Missing build artifacts for v${version} in ${nsisDir}`);
  console.error('Run "npm run desktop:build" first with TAURI_SIGNING_PRIVATE_KEY configured.');
  process.exit(1);
}
let notes = `Güire ${version}`;
if (fs.existsSync(notesPath)) notes = fs.readFileSync(notesPath, 'utf8').trim();
else console.warn(`Warning: ${path.relative(ROOT, notesPath)} does not exist; latest.json will use a short note.`);

const outDir = path.join(ROOT, '.release');
fs.mkdirSync(outDir, { recursive: true });
const assetName = `Guire_${version}_x64-setup.exe`;
fs.copyFileSync(installerSrc, path.join(outDir, assetName));
fs.copyFileSync(sigSrc, path.join(outDir, `${assetName}.sig`));
// Stable-name alias uploaded with every release: .../releases/latest/download/Guire_x64-setup.exe always gets the newest installer.
const stableName = 'Guire_x64-setup.exe';
fs.copyFileSync(installerSrc, path.join(outDir, stableName));
fs.copyFileSync(sigSrc, path.join(outDir, `${stableName}.sig`));
const signature = fs.readFileSync(sigSrc, 'utf8').trim();

const manifest = {
  version,
  notes,
  pub_date: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  platforms: {
    'windows-x86_64': {
      signature,
      url: `https://github.com/${REPO}/releases/download/v${version}/${assetName}`,
    },
  },
};
fs.writeFileSync(path.join(outDir, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');

const sizeMb = (fs.statSync(installerSrc).size / (1024 * 1024)).toFixed(2);
console.log(`[release] v${version} · ${assetName} (${sizeMb} MiB)`);
console.log(`[release] signature: ${signature.slice(0, 24)}… (${signature.length} characters)`);
console.log(`[release] manifest: .release/latest.json`);
console.log(`[release] download URL: ${manifest.platforms['windows-x86_64'].url}`);
console.log(`[release] stable alias: .release/Guire_x64-setup.exe (+ .sig) — upload it with the release`);
console.log(`[release] direct latest download: https://github.com/${REPO}/releases/latest/download/${stableName}`);
