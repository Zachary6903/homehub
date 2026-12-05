import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import type { QueryClient } from '@tanstack/react-query';
import {
  CalendarDays, CheckSquare, ChefHat, Home, Image, Lightbulb, ListChecks, Lock, LockOpen, MoreHorizontal, Settings as SettingsIcon,
  ShoppingCart, StickyNote, Timer as TimerIcon, Users, WifiOff, Shield,
} from 'lucide-react';
import { useMe, useSettings } from './lib/hooks';
import { onAuthError, api } from './lib/api';
import { startLive, useLiveStatus } from './lib/live';
import { applyTheme } from './lib/theme';
import { configureFormat } from './lib/format';
import type { DeviceProfile, Theme } from './lib/types';
import { Toasts } from './components/Toast';
import { ConfirmHost, Sheet } from './components/ui';
import { UnlockHost, requestUnlock } from './components/Unlock';
import { EventReminders } from './components/EventReminders';
import { TimerAlarm } from './components/TimerAlarm';
import { IdleScreensaver, NightDim } from './components/Screensaver';
import { QuickAdd } from './components/QuickAdd';
import { SetupPage } from './pages/Setup';
import { LoginPage } from './pages/Login';
import { DashboardPage } from './pages/Dashboard';

const CalendarPage = lazy(() => import('./pages/Calendar'));
const TasksPage = lazy(() => import('./pages/Tasks'));
const ChoresPage = lazy(() => import('./pages/Chores'));
const NotesPage = lazy(() => import('./pages/Notes'));
const ListsPage = lazy(() => import('./pages/Lists'));
const MealsPage = lazy(() => import('./pages/Meals'));
const TimersPage = lazy(() => import('./pages/Timers'));
const PhotosPage = lazy(() => import('./pages/Photos'));
const FamilyPage = lazy(() => import('./pages/Family'));
const SmartHomePage = lazy(() => import('./pages/SmartHome'));
const SettingsPage = lazy(() => import('./pages/Settings'));
const AdminPage = lazy(() => import('./admin/Admin'));

export const NAV = [
  { key: 'home', to: '/dashboard', label: 'Home', Icon: Home },
  { key: 'calendar', to: '/calendar', label: 'Calendar', Icon: CalendarDays },
  { key: 'tasks', to: '/tasks', label: 'Tasks', Icon: CheckSquare },
  { key: 'chores', to: '/chores', label: 'Chores', Icon: ListChecks },
  { key: 'notes', to: '/notes', label: 'Notes', Icon: StickyNote },
  { key: 'lists', to: '/lists', label: 'Lists', Icon: ShoppingCart },
  { key: 'meals', to: '/meals', label: 'Meals', Icon: ChefHat },
  { key: 'timers', to: '/timers', label: 'Timers', Icon: TimerIcon },
  { key: 'photos', to: '/photos', label: 'Photos', Icon: Image },
  { key: 'family', to: '/family', label: 'Family', Icon: Users },
  { key: 'smarthome', to: '/smarthome', label: 'Home Ctrl', Icon: Lightbulb },
];

/** Personal (non-display) browsers keep their own look in localStorage. */
export function localProfile(): DeviceProfile {
  try { return JSON.parse(localStorage.getItem('homehub-profile') ?? '{}') as DeviceProfile; } catch { return {}; }
}
export function saveLocalProfile(p: DeviceProfile) { localStorage.setItem('homehub-profile', JSON.stringify(p)); window.dispatchEvent(new Event('homehub-profile')); }

export function useProfile(): { profile: DeviceProfile; isDisplay: boolean } {
  const me = useMe().data;
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((x) => x + 1); window.addEventListener('homehub-profile', f); return () => window.removeEventListener('homehub-profile', f); }, []);
  const device = me?.auth?.device;
  return { profile: device ? device.profile : localProfile(), isDisplay: !!device };
}

function useThemeEffect() {
  const settings = useSettings();
  const { profile } = useProfile();
  const theme: Theme = profile.theme ?? settings?.defaultTheme ?? { mode: 'auto', accent: '#6366f1', style: 'default' };
  useEffect(() => {
    applyTheme(theme, profile);
    const t = window.setInterval(() => applyTheme(theme, profile), 60_000);
    return () => window.clearInterval(t);
  }, [JSON.stringify(theme), profile.background]);
  useEffect(() => { configureFormat(settings); }, [settings]);
}

function Shell({ children }: { children: ReactNode }) {
  const me = useMe().data!;
  const settings = useSettings();
  const { profile, isDisplay } = useProfile();
  const live = useLiveStatus();
  const nav = useNavigate();
  const [more, setMore] = useState(false);
  const modules = profile.modules ?? settings?.modules ?? NAV.map((n) => n.key);
  const items = NAV.filter((n) => n.key === 'home' || modules.includes(n.key));
  const elevated = me.auth?.elevatedUntil && me.auth.elevatedUntil > Date.now();
  const isAdmin = me.auth?.role === 'admin';
  const phoneMain = items.filter((i) => ['home', 'calendar', 'lists', 'tasks'].includes(i.key));
  const phoneMore = items.filter((i) => !phoneMain.includes(i));

  return (
    <div className="app">
      <nav className="rail" aria-label="Main">
        <img src="/icon.svg" className="rail-logo" alt="" />
        {items.map(({ key, to, label, Icon }) => (
          <NavLink key={key} to={to}><Icon size={24} strokeWidth={2} /><span>{label}</span></NavLink>
        ))}
        <div className="spacer" />
        {isDisplay && (
          <button className="navbtn" onClick={() => elevated ? api.post('/api/auth/lock').then(() => window.location.reload()) : requestUnlock()}
            aria-label={elevated ? 'Lock settings' : 'Unlock settings'} style={{ color: elevated ? 'var(--warn)' : undefined }}>
            {elevated ? <LockOpen size={22} /> : <Lock size={22} />}<span>{elevated ? 'Unlocked' : 'Locked'}</span>
          </button>
        )}
        <NavLink to="/settings"><SettingsIcon size={23} /><span>Settings</span></NavLink>
        {(isAdmin) && <NavLink to="/admin"><Shield size={23} /><span>Admin</span></NavLink>}
      </nav>
      <main className="main">{children}</main>
      <nav className="tabbar" aria-label="Main">
        {phoneMain.map(({ key, to, label, Icon }) => <NavLink key={key} to={to}><Icon size={23} /><span>{label}</span></NavLink>)}
        <button onClick={() => setMore(true)}><MoreHorizontal size={23} /><span>More</span></button>
      </nav>
      {more && (
        <Sheet title="More" onClose={() => setMore(false)}>
          <div className="member-pick">
            {[...phoneMore, { key: 'settings', to: '/settings', label: 'Settings', Icon: SettingsIcon }, ...(isAdmin ? [{ key: 'admin', to: '/admin', label: 'Admin', Icon: Shield }] : [])]
              .map(({ key, to, label, Icon }) => <button key={key} onClick={() => { setMore(false); nav(to); }}><Icon size={26} /><span>{label}</span></button>)}
          </div>
        </Sheet>
      )}
      {(!live.online || (!live.connected && live.online)) && (
        <div className="offline-pill"><WifiOff size={15} />{live.online ? 'Reconnecting to HomeHub…' : 'Offline — showing saved information'}</div>
      )}
      <QuickAdd />
      <TimerAlarm />
      <EventReminders />
      {isDisplay && <IdleScreensaver profile={profile} />}
      {profile.nightMode?.enabled && <NightDim night={profile.nightMode} />}
    </div>
  );
}

function Loading() { return <div className="auth-wrap"><img src="/icon.svg" width={64} height={64} alt="HomeHub" style={{ opacity: 0.8 }} /></div>; }

export function App({ queryClient }: { queryClient: QueryClient }) {
  const meQ = useMe();
  const me = meQ.data;
  const loc = useLocation();
  useThemeEffect();

  useEffect(() => onAuthError((e) => {
    if (e.status === 401) queryClient.invalidateQueries({ queryKey: ['me'] });
    if (e.code === 'elevation_required' && !me?.auth?.readOnly) requestUnlock();
  }), [queryClient, me?.auth?.readOnly]);

  const authed = !!me?.auth;
  useEffect(() => { if (authed) startLive(queryClient); }, [authed, queryClient]);

  const fallbackHome = me?.auth?.device ? '/display' : '/dashboard';
  const pages = useMemo(() => (
    <Suspense fallback={<div className="page" />}>
      <Routes>
        <Route path="/" element={<Navigate to={fallbackHome} replace />} />
        <Route path="/display" element={<DashboardPage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/tasks" element={<TasksPage />} />
        <Route path="/chores" element={<ChoresPage />} />
        <Route path="/notes" element={<NotesPage />} />
        <Route path="/lists" element={<ListsPage />} />
        <Route path="/meals" element={<MealsPage />} />
        <Route path="/timers" element={<TimersPage />} />
        <Route path="/photos" element={<PhotosPage />} />
        <Route path="/family" element={<FamilyPage />} />
        <Route path="/smarthome" element={<SmartHomePage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/admin/*" element={<AdminPage />} />
        <Route path="*" element={<Navigate to={fallbackHome} replace />} />
      </Routes>
    </Suspense>
  ), [fallbackHome]);

  if (meQ.isLoading && !me) return <Loading />;
  if (meQ.isError && !me) {
    return <div className="auth-wrap"><div className="auth-card"><h2>Can’t reach HomeHub</h2><p className="muted">Check that the server is running and this device is on your home network.</p>
      <button className="btn primary" onClick={() => meQ.refetch()}>Try again</button></div></div>;
  }
  if (me && !me.setUp) return <><SetupPage /><Toasts /></>;
  if (!authed) return <><LoginPage displayMode={loc.pathname.startsWith('/display')} /><Toasts /></>;

  return (
    <>
      <Shell>{pages}</Shell>
      <UnlockHost />
      <ConfirmHost />
      <Toasts />
    </>
  );
}
