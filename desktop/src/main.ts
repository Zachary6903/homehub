/**
 * HomeHub for Windows and Linux.
 *
 * Runs the normal HomeHub server inside this app, on this PC, with its data in the user's AppData folder. Nothing
 * needs the internet except weather, calendar syncing with online accounts and recipe import, which simply catch up
 * when the connection returns.
 *
 * By default only this PC can use it (the server listens on 127.0.0.1). "Let other devices on this network connect"
 * switches it to listen on the local network so phones, tablets and a wall iPad in the house can use it too.
 * Closing the window keeps HomeHub running in the tray, so timers, reminders and other devices keep working.
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, shell, Tray, clipboard } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

interface RunningServer { host: string; port: number; url: string; close(): Promise<void> }
interface Embedded {
  startServer(opts: { host: string; port: number }): Promise<RunningServer>;
  pendingSetupCode(): string | null;
  stopAll(): Promise<void>;
  dataPaths: { root: string; backups: string; logs: string };
}
interface DesktopSettings { lan: boolean; port: number; trayHintShown: boolean }

const PREFERRED_PORTS = [8088, 18088, 28088, 38088];
const appDir = app.getAppPath();
const settingsFile = path.join(app.getPath('userData'), 'desktop-settings.json');
const startHidden = process.argv.includes('--hidden');
const isLinux = process.platform === 'linux';
/** Linux has no Windows-style login items: a desktop entry in ~/.config/autostart does the same job. */
const autostartFile = path.join(app.getPath('home'), '.config', 'autostart', 'homehub.desktop');

let settings: DesktopSettings = { lan: false, port: 0, trayHintShown: false };
let server: RunningServer | null = null;
let embedded: Embedded;
let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;

function loadSettings() {
  try { settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')) }; } catch { /* first run */ }
}
function saveSettings() {
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
}

/** IPv4 addresses other devices on the home network can use to reach this PC. */
function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push(a.address);
    }
  }
  // Typical home networks first.
  return out.sort((x, y) => Number(!/^(192\.168|10\.)/.test(x)) - Number(!/^(192\.168|10\.)/.test(y)));
}

/**
 * Start the HomeHub server. The port is kept the same between runs where possible: the window's sign-in and
 * settings belong to its address, and other devices may have bookmarked it.
 */
async function startServer(): Promise<void> {
  const host = settings.lan ? '0.0.0.0' : '127.0.0.1';
  const ports = [...new Set([settings.port, ...PREFERRED_PORTS].filter((p) => p > 0))];
  let lastErr: unknown;
  for (const port of ports) {
    try {
      server = await embedded.startServer({ host, port });
    } catch (e) {
      lastErr = e;
      if ((e as { code?: string }).code === 'EADDRINUSE') continue;
      break;
    }
    if (settings.port !== server.port) { settings.port = server.port; saveSettings(); }
    return;
  }
  throw lastErr;
}

async function restartServer() {
  await server?.close().catch(() => undefined);
  server = null;
  await startServer();
  win?.loadURL(`${server!.url}/`);
  refreshTray();
}

function iconImage(size: number) {
  const img = nativeImage.createFromPath(path.join(appDir, 'web', 'dist', 'icon-192.png'));
  return img.isEmpty() ? img : img.resize({ width: size, height: size });
}

function showWindow() {
  if (!win) createWindow();
  if (win!.isMinimized()) win!.restore();
  win!.show();
  win!.focus();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600,
    title: 'HomeHub', icon: iconImage(256), autoHideMenuBar: true, show: false, backgroundColor: '#f4f4f7',
    webPreferences: {
      preload: path.join(appDir, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      // Timers, alarms and reminders must keep running while the window is hidden in the tray.
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.setMenuBarVisibility(false); // Alt shows it
  const code = embedded.pendingSetupCode();
  void win.loadURL(`${server!.url}/${code ? `?setup=${encodeURIComponent(code)}` : ''}`);
  win.once('ready-to-show', () => { if (!startHidden) win?.show(); });

  // Stay inside HomeHub; anything else (Google sign-in, help links) opens in the normal browser.
  const own = (url: string) => { try { return new URL(url).origin === new URL(server!.url).origin; } catch { return false; } };
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !own(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (own(url)) return;
    e.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
  win.webContents.session.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'notifications' || permission === 'fullscreen'));
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win?.setFullScreen(!win.isFullScreen());
  });

  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win?.hide();
    if (!settings.trayHintShown) {
      const title = 'HomeHub is still running';
      if (process.platform === 'win32' && tray) {
        tray.displayBalloon({ iconType: 'info', title,
          content: 'Timers, reminders and other devices keep working. Right-click the HomeHub icon here to open or quit it.' });
      } else if (Notification.isSupported()) {
        new Notification({ title, icon: iconImage(64),
          body: 'Timers, reminders and other devices keep working. Open HomeHub again from your apps. To quit, use the HomeHub tray icon, or open HomeHub and press Alt › HomeHub › Quit.' }).show();
      }
      settings.trayHintShown = true; saveSettings();
    }
  });
  win.on('closed', () => { win = null; });
}

function showAddresses() {
  if (!server) return;
  if (!settings.lan) {
    void dialog.showMessageBox({ type: 'info', title: 'HomeHub', message: 'Only this PC can use HomeHub right now.',
      detail: 'To use it from phones, tablets or a wall iPad in your home, choose "Let other devices on this network connect" in the HomeHub tray menu.' });
    return;
  }
  const urls = lanAddresses().map((a) => `http://${a}:${server!.port}`);
  void dialog.showMessageBox({
    type: 'info', title: 'HomeHub', buttons: urls.length ? ['Copy address', 'Close'] : ['Close'], defaultId: 0,
    message: urls.length ? `On other devices, open:\n${urls[0]}` : 'This PC is not connected to a network.',
    detail: [
      urls.length > 1 ? `Other addresses for this PC: ${urls.slice(1).join(', ')}` : '',
      'Devices must be on the same Wi-Fi or network as this PC, and this PC must be on with HomeHub running. No internet is needed.',
      'Sign in with your HomeHub name and password, or pair a wall display in Admin › Displays.',
      'If other devices cannot connect, allow HomeHub through Windows Firewall for Private networks.',
    ].filter(Boolean).join('\n\n'),
  }).then((r) => { if (urls.length && r.response === 0) clipboard.writeText(urls[0]); });
}

async function setLan(on: boolean) {
  if (on) {
    const r = await dialog.showMessageBox({
      type: 'question', title: 'HomeHub', buttons: ['Allow', 'Cancel'], defaultId: 0, cancelId: 1,
      message: 'Let other devices on this network use HomeHub?',
      detail: 'Phones, tablets and computers on the same Wi-Fi will be able to open HomeHub and sign in. It is not reachable from the internet. Only turn this on for your home network, not public Wi-Fi.\n\nWindows may ask whether to allow HomeHub through the firewall: allow it for Private networks only.',
    });
    if (r.response !== 0) { refreshTray(); return; }
  }
  settings.lan = on; saveSettings();
  try { await restartServer(); } catch (e) {
    settings.lan = false; saveSettings();
    await restartServer().catch(() => undefined);
    void dialog.showMessageBox({ type: 'error', title: 'HomeHub', message: 'HomeHub could not open its network address.', detail: (e as Error).message });
    return;
  }
  if (on) showAddresses();
}

function startsAtLogin(): boolean {
  if (isLinux) return fs.existsSync(autostartFile);
  return app.getLoginItemSettings().openAtLogin;
}
function setStartsAtLogin(on: boolean) {
  if (isLinux) {
    if (!on) { fs.rmSync(autostartFile, { force: true }); return; }
    // An AppImage must be started through the .AppImage file itself, not the temporary folder it unpacks to.
    const exe = process.env.APPIMAGE || process.execPath;
    fs.mkdirSync(path.dirname(autostartFile), { recursive: true });
    fs.writeFileSync(autostartFile, `[Desktop Entry]
Type=Application
Name=HomeHub
Exec="${exe.replace(/"/g, '\\"')}" --hidden
X-GNOME-Autostart-enabled=true
`);
    return;
  }
  app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
}

/** The same choices as the tray menu. Also shown as the window's menu (press Alt), for Linux desktops without a tray. */
function controlsMenu(): Electron.MenuItemConstructorOptions[] {
  return [
    { label: 'Open HomeHub', click: showWindow },
    { label: 'Full screen', click: () => { showWindow(); win?.setFullScreen(!win.isFullScreen()); } },
    { type: 'separator' },
    { label: 'Let other devices on this network connect', type: 'checkbox', checked: settings.lan, click: (item) => void setLan(item.checked) },
    { label: 'Address for other devices…', click: showAddresses },
    { type: 'separator' },
    { label: isLinux ? 'Start HomeHub when I log in' : 'Start HomeHub when I sign in to Windows', type: 'checkbox', checked: startsAtLogin(),
      click: (item) => { setStartsAtLogin(item.checked); refreshTray(); } },
    { label: 'Open data folder (backups)', click: () => void shell.openPath(embedded.dataPaths.root) },
    { type: 'separator' },
    { label: 'Quit HomeHub', click: () => { quitting = true; app.quit(); } },
  ];
}

function refreshTray() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'HomeHub', submenu: controlsMenu() },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] },
  ]));
  if (!tray) return;
  tray.setToolTip(settings.lan ? `HomeHub — shared on your network (port ${server?.port ?? ''})` : 'HomeHub');
  tray.setContextMenu(Menu.buildFromTemplate(controlsMenu()));
}

// ---- Bridge from the page (see preload.cjs) ----
ipcMain.on('homehub:attention', (e, title: unknown, body: unknown) => {
  if (!win || e.sender !== win.webContents) return;
  const wasHidden = !win.isVisible() || win.isMinimized() || !win.isFocused();
  showWindow();
  win.flashFrame(true);
  if (wasHidden && Notification.isSupported()) {
    new Notification({ title: String(title).slice(0, 120) || 'HomeHub', body: String(body).slice(0, 300), icon: iconImage(64) }).show();
  }
});

// ---- Start-up ----
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.setAppUserModelId('local.homehub.desktop'); // Windows notifications need this

  // HomeHub's own data lives beside Electron's files in %APPDATA%\HomeHub.
  process.env.HOMEHUB_ROOT = path.join(app.getPath('userData'), 'HomeHub data');
  process.env.NODE_ENV = 'production';
  process.env.HOMEHUB_VERSION = app.getVersion();

  app.whenReady().then(async () => {
    loadSettings();
    embedded = await import(pathToFileURL(path.join(appDir, 'server', 'dist', 'embedded.js')).href) as Embedded;
    try {
      await startServer();
    } catch (e) {
      console.error('HomeHub server failed to start', e);
      if (settings.lan) {
        settings.lan = false; saveSettings();
        try { await startServer(); } catch (e2) { e = e2; }
      }
      if (!server) {
        dialog.showErrorBox('HomeHub could not start', `${(e as Error).message}\n\nYour data is in ${process.env.HOMEHUB_ROOT}`);
        app.exit(1);
        return;
      }
    }
    tray = new Tray(iconImage(16));
    tray.on('click', showWindow);
    refreshTray();
    createWindow();
  }).catch((e) => { dialog.showErrorBox('HomeHub could not start', String((e as Error)?.stack ?? e)); app.exit(1); });

  // Closing the window keeps HomeHub in the tray; only "Quit" stops it.
  app.on('window-all-closed', () => { /* keep running in the tray */ });
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', (e) => {
    if (!embedded) return;
    e.preventDefault();
    const stop = embedded.stopAll();
    embedded = undefined as unknown as Embedded;
    void stop.finally(() => app.exit(0));
  });
}
