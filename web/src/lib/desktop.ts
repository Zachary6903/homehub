/**
 * Hooks into the Windows desktop app when HomeHub runs inside it (window.homehubDesktop comes from its preload script).
 * In a normal browser these do nothing.
 */
interface DesktopBridge { attention(title: string, body: string): void }
declare global { interface Window { homehubDesktop?: DesktopBridge } }

export const isDesktopApp = () => !!window.homehubDesktop;

/** Bring the HomeHub window forward (it may be hidden in the tray) and show a Windows notification. */
export function desktopAttention(title: string, body: string) {
  try { window.homehubDesktop?.attention(String(title).slice(0, 120), String(body).slice(0, 300)); } catch { /* not in the desktop app */ }
}
