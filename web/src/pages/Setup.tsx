import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { api, ApiError, qs } from '../lib/api';
import { Field, Seg, Swatches } from '../components/ui';
import { MEMBER_COLORS } from '../lib/theme';

const ZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage',
  'Pacific/Honolulu', 'America/Toronto', 'America/Vancouver', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Australia/Sydney', 'UTC'];

export function SetupPage() {
  const qc = useQueryClient();
  // The Windows desktop app passes the one-time code itself (?setup=…), so its user never has to look in a log.
  const given = new URLSearchParams(window.location.search).get('setup') ?? '';
  const [step, setStep] = useState(given ? 1 : 0);
  const [code, setCode] = useState(given);
  const [householdName, setHousehold] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminColor, setAdminColor] = useState(MEMBER_COLORS[0]);
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [timezone, setTimezone] = useState(ZONES.includes(detected) ? detected : 'America/New_York');
  const [units, setUnits] = useState<'imperial' | 'metric'>('imperial');
  const [locQuery, setLocQuery] = useState('');
  const [locResults, setLocResults] = useState<{ name: string; lat: number; lon: number }[]>([]);
  const [location, setLocation] = useState<{ name: string; lat: number; lon: number } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const search = async () => {
    setError('');
    try {
      const r = await api.get<{ name: string; lat: number; lon: number }[]>(`/api/weather/geocode?${qs({ q: locQuery })}`);
      setLocResults(r);
      if (!r.length) setError('No places found. Try a city name.');
    } catch { setError('Location search is unavailable right now. You can set it later in Admin.'); }
  };

  const next = () => {
    setError('');
    if (step === 0 && !/^\d{8}$/.test(code.trim())) return setError('Enter the 8-digit setup code from the HomeHub log.');
    if (step === 1 && (!householdName.trim() || !adminName.trim())) return setError('Fill in both names.');
    if (step === 2) {
      if (password.length < 8) return setError('Use at least 8 characters.');
      if (password !== password2) return setError('Passwords do not match.');
    }
    setStep(step + 1);
  };

  const finish = async () => {
    setBusy(true); setError('');
    try {
      await api.post('/api/setup', { code: code.trim(), householdName, adminName, adminColor, password, timezone, units, location });
      if (given) window.history.replaceState(null, '', '/');
      await qc.invalidateQueries();
    } catch (e) { setError((e as ApiError).message); setBusy(false); if ((e as ApiError).status === 403) setStep(0); }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="row"><img src="/icon.svg" width={48} height={48} alt="" /><div><h2>Welcome to HomeHub</h2><div className="muted small">Let’s set up your family command center</div></div></div>
        <div className="steps">{[0, 1, 2, 3].map((i) => <i key={i} className={i <= step ? 'on' : ''} />)}</div>
        {step === 0 && (
          <>
            <p className="muted">For security, a one-time setup code was written to the HomeHub app log when it started. On TrueNAS: Apps › homehub › Logs.</p>
            <Field label="Setup code"><input className="input lg tabular" inputMode="numeric" autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="12345678" /></Field>
          </>
        )}
        {step === 1 && (
          <>
            <Field label="Household name"><input className="input lg" autoFocus value={householdName} onChange={(e) => setHousehold(e.target.value)} placeholder="The Rivera Family" /></Field>
            <Field label="Your name"><input className="input" value={adminName} onChange={(e) => setAdminName(e.target.value)} placeholder="Alex" /></Field>
            <Field label="Your color"><Swatches value={adminColor} onChange={setAdminColor} /></Field>
          </>
        )}
        {step === 2 && (
          <>
            <p className="muted">You’ll be the administrator. Choose a strong password — it protects calendar accounts and settings.</p>
            <Field label="Password"><input className="input" type="password" autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            <Field label="Confirm password"><input className="input" type="password" autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} /></Field>
          </>
        )}
        {step === 3 && (
          <>
            <Field label="Time zone">
              <select className="input" value={timezone} onChange={(e) => setTimezone(e.target.value)}>{ZONES.map((z) => <option key={z}>{z}</option>)}</select>
            </Field>
            <Field label="Units"><Seg value={units} onChange={setUnits} options={[{ value: 'imperial', label: '°F, mph' }, { value: 'metric', label: '°C, km/h' }]} /></Field>
            <Field label="Weather location (optional)">
              <div className="row"><input className="input grow" value={locQuery} onChange={(e) => setLocQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} placeholder="City or ZIP" />
                <button className="btn" onClick={search}><MapPin size={18} />Find</button></div>
            </Field>
            {location && <div className="banner info"><MapPin size={16} />{location.name}</div>}
            {!location && locResults.length > 0 && <div className="col gap-4">{locResults.map((r) => <button key={`${r.lat},${r.lon}`} className="btn sm" style={{ justifyContent: 'flex-start' }} onClick={() => setLocation(r)}>{r.name}</button>)}</div>}
          </>
        )}
        {error && <div className="error-text">{error}</div>}
        <div className="row between">
          {step > 0 ? <button className="btn ghost" onClick={() => setStep(step - 1)}>Back</button> : <span />}
          {step < 3 ? <button className="btn primary lg" onClick={next}>Continue</button> : <button className="btn primary lg" onClick={finish} disabled={busy}>{busy ? 'Setting up…' : 'Finish setup'}</button>}
        </div>
      </div>
    </div>
  );
}
