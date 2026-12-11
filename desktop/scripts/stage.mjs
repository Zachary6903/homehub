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
  homepage: 'https://github.com/Zachary6903/homehub', desktopName: 'homehub.desktop',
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

// Command-line shims aren't used by the app (and are symlinks on Linux).
for (const nm of [path.join(stage, 'node_modules'), path.join(stage, 'server', 'node_modules')]) fs.rmSync(path.join(nm, '.bin'), { recursive: true, force: true });

// Slim down: sources and other platforms' binaries aren't needed. Builds for the platform it runs on
// (Windows: run on Windows; Linux: run on Linux or WSL), because npm installs that platform's native packages.
const target = `${process.platform}-${process.arch}`;
const bs = path.join(stage, 'node_modules', 'better-sqlite3');
for (const d of ['deps', 'src']) fs.rmSync(path.join(bs, d), { recursive: true, force: true });
const prebuilds = path.join(bs, 'prebuilds');
if (fs.existsSync(prebuilds)) for (const f of fs.readdirSync(prebuilds)) if (f !== `${target}.node`) fs.rmSync(path.join(prebuilds, f), { force: true });
const img = path.join(stage, 'node_modules', '@img');
// On Linux, sharp's native build crashes inside Electron (Electron ships its own copies of libraries libvips also
// uses; see https://sharp.pixelplumbing.com/install#electron-and-linux). Use sharp's WebAssembly build there instead:
// slower, but photos are only resized once, on upload.
const sharpWasm = process.platform === 'linux';
if (fs.existsSync(img)) {
  for (const d of fs.readdirSync(img)) {
    const keep = sharpWasm ? d === 'sharp-wasm32' || !d.startsWith('sharp-') : !d.startsWith('sharp-') || d.endsWith(`-${target}`);
    if (!keep) fs.rmSync(path.join(img, d), { recursive: true, force: true });
  }
  if (sharpWasm && !fs.existsSync(path.join(img, 'sharp-wasm32'))) {
    const sharpVersion = JSON.parse(fs.readFileSync(path.join(stage, 'node_modules', 'sharp', 'package.json'), 'utf8')).version;
    execSync(`npm pack @img/sharp-wasm32@${sharpVersion} --silent`, { cwd: img, stdio: ['ignore', 'pipe', 'inherit'] });
    const tgz = fs.readdirSync(img).find((f) => f.endsWith('.tgz'));
    fs.mkdirSync(path.join(img, 'sharp-wasm32'));
    execSync(`tar xzf ${tgz} --strip-components=1 -C sharp-wasm32`, { cwd: img });
    fs.rmSync(path.join(img, tgz));
  }
  if (sharpWasm) {
    // electron-builder only packs packages the app depends on, so list the WebAssembly build (and its runtime) as dependencies.
    const pkgFile = path.join(stage, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
    for (const dep of ['@img/sharp-wasm32', '@emnapi/runtime']) {
      const v = JSON.parse(fs.readFileSync(path.join(stage, 'node_modules', dep, 'package.json'), 'utf8')).version;
      pkg.dependencies[dep] = v;
    }
    fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2));
  }
}

const size = (p) => fs.lstatSync(p).isDirectory() ? fs.readdirSync(p).reduce((n, f) => n + size(path.join(p, f)), 0) : fs.lstatSync(p).size;
console.log(`Staged ${path.relative(repo, stage)} (${(size(stage) / 1e6).toFixed(1)} MB)`);
