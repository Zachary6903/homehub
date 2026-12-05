import type { DeviceProfile, Theme } from './types';

/** Applies theme tokens on <html>. Light/dark "auto" follows the clock (7:00–19:00 light) or the OS setting on personal devices. */
const hexToRgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
};
const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};

export function season(d = new Date()) {
  const m = d.getMonth();
  return m < 2 || m === 11 ? 'winter' : m < 5 ? 'spring' : m < 8 ? 'summer' : 'autumn';
}

export const SEASON_ACCENT: Record<string, string> = { winter: '#3b82f6', spring: '#10b981', summer: '#f59e0b', autumn: '#ea580c' };

export const BACKGROUNDS: Record<string, string> = {
  none: 'none',
  dawn: 'linear-gradient(160deg, #fde7d9 0%, #f4f3ef 45%, #e5e9f7 100%)',
  mint: 'linear-gradient(160deg, #e2f5ec 0%, #f4f3ef 55%)',
  lavender: 'linear-gradient(160deg, #ece6fb 0%, #f4f3ef 60%)',
  ocean: 'linear-gradient(160deg, #dcecf9 0%, #f1f5f9 60%)',
  night: 'linear-gradient(160deg, #1a2140 0%, #0d1015 60%)',
};

export function resolveMode(t: Theme, now = new Date()): 'light' | 'dark' {
  if (t.mode !== 'auto') return t.mode;
  const h = now.getHours();
  return h >= 7 && h < 19 ? 'light' : 'dark';
}

export function applyTheme(t: Theme, profile?: DeviceProfile) {
  const root = document.documentElement;
  const mode = resolveMode(t);
  const s = season();
  const accent = t.style === 'seasonal' ? SEASON_ACCENT[s] : t.accent;
  root.dataset.theme = mode;
  root.dataset.style = t.style || 'default';
  root.dataset.season = s;
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-rgb', hexToRgb(accent));
  root.style.setProperty('--accent-ink', luminance(accent) > 0.5 ? '#111' : '#fff');
  const bg = profile?.background && BACKGROUNDS[profile.background] && mode === 'light' ? BACKGROUNDS[profile.background] : 'none';
  root.style.setProperty('--bg-image', profile?.background === 'night' ? BACKGROUNDS.night : bg);
  const meta = document.querySelector('meta[name="theme-color"]:not([media])') ?? (() => {
    const m = document.createElement('meta'); m.name = 'theme-color'; document.head.appendChild(m); return m;
  })();
  meta.setAttribute('content', mode === 'dark' ? '#0d1015' : '#f4f3ef');
}

export const ACCENTS = ['#6366f1', '#3b82f6', '#0ea5e9', '#14b8a6', '#10b981', '#84cc16', '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#a855f7', '#64748b'];
export const MEMBER_COLORS = ['#6366f1', '#3b82f6', '#0ea5e9', '#14b8a6', '#10b981', '#22c55e', '#eab308', '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#d946ef', '#a855f7', '#8b5cf6', '#64748b', '#78716c'];
