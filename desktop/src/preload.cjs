// Runs in the HomeHub window before the page. Exposes one narrow function to the page; nothing else from Node or
// Electron is reachable from web content.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('homehubDesktop', {
  /** Bring the window forward and show a Windows notification (timer finished, event reminder). */
  attention: (title, body) => ipcRenderer.send('homehub:attention', String(title), String(body)),
});
