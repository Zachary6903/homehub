import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { clockParts, fmtDate } from '../lib/format';
import { useNow, usePhotos, useSettings, useWeather, useTimers } from '../lib/hooks';
import type { DeviceProfile } from '../lib/types';
import { WeatherIcon } from './ui';

/** Idle screensaver for wall displays: photo slideshow (or a calm clock). Any touch returns to the dashboard. */
export function IdleScreensaver({ profile }: { profile: DeviceProfile }) {
  const timeout = (profile.idleTimeoutSec ?? 300) * 1000;
  const [idle, setIdle] = useState(false);
  const last = useRef(Date.now());
  const timers = useTimers().data;
  const loc = useLocation();
  const activeTimer = timers?.active.some((t) => t.state !== 'paused');

  useEffect(() => {
    if (!timeout || profile.screensaver === 'off') return;
    const bump = () => { last.current = Date.now(); };
    const evs = ['pointerdown', 'touchstart', 'keydown', 'wheel'];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = window.setInterval(() => {
      if (Date.now() - last.current > timeout && !document.querySelector('.overlay')) setIdle(true);
    }, 5000);
    return () => { evs.forEach((e) => window.removeEventListener(e, bump)); window.clearInterval(t); };
  }, [timeout, profile.screensaver]);

  useEffect(() => { last.current = Date.now(); }, [loc.pathname]);

  if (!idle || activeTimer) return null;
  return <Screensaver mode={profile.screensaver ?? 'photos'} albumId={profile.albumId ?? null} onExit={() => { last.current = Date.now(); setIdle(false); }} />;
}

export function Screensaver({ mode, albumId, onExit }: { mode: 'photos' | 'clock' | 'off'; albumId: number | null; onExit: () => void }) {
  const photos = usePhotos(albumId).data?.photos ?? [];
  const settings = useSettings();
  const now = useNow(1000);
  const w = useWeather().data;
  const interval = (settings?.photoIntervalSec ?? 20) * 1000;
  const [idx, setIdx] = useState(() => Math.floor(Math.random() * 1000));
  const [showA, setShowA] = useState(true);
  useEffect(() => {
    if (photos.length < 2) return;
    const t = window.setInterval(() => { setIdx((i) => i + 1); setShowA((a) => !a); }, interval);
    return () => window.clearInterval(t);
  }, [photos.length, interval]);

  const c = clockParts(now);
  const cur = w?.data?.current;
  const useClock = mode === 'clock' || photos.length === 0;
  // Two stacked <img> elements cross-fade; only two images are ever in the DOM.
  const a = photos.length ? photos[(showA ? idx : idx - 1) % photos.length] : null;
  const b = photos.length ? photos[(showA ? idx - 1 : idx) % photos.length] : null;

  const info = (
    <div className="row" style={{ gap: 28, alignItems: 'flex-end' }}>
      <div>
        <div className="bigclock">{c.hm}<span style={{ fontSize: 36, marginLeft: 8, fontWeight: 400 }}>{c.ap}</span></div>
        <div style={{ fontSize: 26, fontWeight: 500, marginTop: 6 }}>{fmtDate(now, 'long')}</div>
      </div>
      {cur && <div className="row" style={{ fontSize: 40, fontWeight: 300, marginBottom: 6 }}><WeatherIcon code={cur.weather_code} isDay={cur.is_day} size={44} />{Math.round(cur.temperature_2m)}°</div>}
    </div>
  );

  return (
    <div className={`screensaver${useClock ? ' clock-only' : ''}`} onPointerDown={onExit} role="button" aria-label="Return to dashboard">
      {useClock ? info : (
        <>
          {a && <img key={`a${a.id}`} src={`/api/photos/${a.id}/full`} alt="" style={{ opacity: showA ? 1 : 0 }} />}
          {b && b.id !== a?.id && <img key={`b${b.id}`} src={`/api/photos/${b.id}/full`} alt="" style={{ opacity: showA ? 0 : 1 }} />}
          <div className="info">{info}</div>
        </>
      )}
    </div>
  );
}

/** Simulated night mode: dims the screen with a black overlay during set hours (Safari cannot change real brightness). */
export function NightDim({ night }: { night: NonNullable<DeviceProfile['nightMode']> }) {
  const now = useNow(60_000);
  const [wakeUntil, setWakeUntil] = useState(0);
  useEffect(() => {
    const f = () => setWakeUntil(Date.now() + 60_000);
    window.addEventListener('pointerdown', f, { passive: true });
    return () => window.removeEventListener('pointerdown', f);
  }, []);
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const inWindow = night.start <= night.end ? hm >= night.start && hm < night.end : hm >= night.start || hm < night.end;
  const active = inWindow && Date.now() > wakeUntil;
  return <div className="night-dim" style={{ opacity: active ? night.dim : 0 }} />;
}
