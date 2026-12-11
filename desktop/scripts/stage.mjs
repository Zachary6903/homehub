// Assemble desktop/stage: exactly what goes into the Windows app.
//   stage/main.js, preload.cjs      the desktop shell
//   stage/server/dist, web/dist     the normal HomeHub build (run `npm run build` at the repo root first)
//   stage/node_modules              the server's production dependencies, at the versions in package-lock.json
// Usage: node scripts/stage.mjs
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(desktop, '..');
const stage = path.join(desktop, 'stage');
const need = (p, hint) => { if (!fs.existsSync(p)) { console.error(`Missing ${path.relative(repo, p)}: ${hint}`); process.exit(1); } };

need(path.join(repo, 'server', 'dist', 'embedded.js'), 'run `npm run build` at the repo root');
need(path.join(repo, 'web', 'dist', 'index.html'), 'run `npm run build` at the repo root');
need(path.join(desktop, 'dist', 'main.js'), 'run `npm run build --workspace desktop`');

fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
const copy = (from, to, filter) => fs.cpSync(from, to, { recursive: true, filter });

copy(path.join(desktop, 'dist', 'main.js'), path.join(stage, 'main.js'));
copy(path.join(desktop, 'src', 'preload.cjs'), path.join(stage, 'preload.cjs'));
copy(path.join(repo, 'server', 'dist'), path.join(stage, 'server', 'dist'), (f) => !/\.test\.js$/.test(f));
copy(path.join(repo, 'server', 'package.json'), path.join(stage, 'server', 'package.json'));
copy(path.join(repo, 'web', 'dist'), path.join(stage, 'web', 'dist'));

const serverPkg = JSON.parse(fs.readFileSync(path.join(repo, 'server', 'package.json'), 'utf8'));
const desktopPkg = JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8'));
fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({
  name: 'homehub', productName: 'HomeHub', version: desktopPkg.version,
  description: 'HomeHub family calendar and household hub', author: 'HomeHub',
  type: 'module', main: 'main.js', dependencies: serverPkg.dependencies,
}, null, 2));

// Install the server's production dependencies exactly as locked, the same way the Docker image does,
// in a scratch copy of the workspace manifests. Install scripts are skipped: the native modules ship prebuilt.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-stage-'));
try {
  for (const f of ['package.json', 'package-lock.json', 'server/package.json', 'web/package.json', 'desktop/package.json']) {
    fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
    fs.copyFileSync(path.join(repo, f), path.join(tmp, f));
  }
  execSync('npm ci --omit=dev --ignore-scripts --no-audit --no-fund --workspace server --include-workspace-root=false', { cwd: tmp, stdio: 'inherit' });
  const nm = path.join(tmp, 'node_modules');
  fs.rmSync(path.join(nm, '@homehub'), { recursive: true, force: true }); // workspace links
  fs.cpSync(nm, path.join(stage, 'node_modules'), { recursive: true, dereference: true });
  if (fs.existsSync(path.join(tmp, 'server', 'node_modules'))) {
    fs.cpSync(path.join(tmp, 'server', 'node_modules'), path.join(stage, 'server', 'node_modules'), { recursive: true, dereference: true });
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

// Slim down: sources and other platforms' binaries aren't needed on Windows x64.
const bs = path.join(stage, 'node_modules', 'better-sqlite3');
for (const d of ['deps', 'src']) fs.rmSync(path.join(bs, d), { recursive: true, force: true });
const prebuilds = path.join(bs, 'prebuilds');
if (fs.existsSync(prebuilds)) for (const f of fs.readdirSync(prebuilds)) if (f !== 'win32-x64.node') fs.rmSync(path.join(prebuilds, f), { force: true });
const img = path.join(stage, 'node_modules', '@img');
if (fs.existsSync(img)) for (const d of fs.readdirSync(img)) if (d.startsWith('sharp-') && !d.includes('win32-x64')) fs.rmSync(path.join(img, d), { recursive: true, force: true });

const size = (p) => fs.statSync(p).isDirectory() ? fs.readdirSync(p).reduce((n, f) => n + size(path.join(p, f)), 0) : fs.statSync(p).size;
console.log(`Staged ${path.relative(repo, stage)} (${(size(stage) / 1e6).toFixed(1)} MB)`);
