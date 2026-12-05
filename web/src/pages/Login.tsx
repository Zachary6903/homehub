import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Monitor, User } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { Avatar, Seg } from '../components/ui';
import type { Member } from '../lib/types';

export function LoginPage({ displayMode }: { displayMode: boolean }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<'member' | 'display'>(displayMode ? 'display' : 'member');
  const members = useQuery({ queryKey: ['login-members'], queryFn: () => api.get<(Member & { hasPassword: number })[]>('/api/auth/members') }).data ?? [];
  const withPw = members.filter((m) => m.hasPassword);
  const [who, setWho] = useState<number | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const selected = who ?? (withPw.length === 1 ? withPw[0].id : null);

  const go = async () => {
    setBusy(true); setError('');
    try {
      if (mode === 'member') await api.post('/api/auth/login', { memberId: selected, password });
      else await api.post('/api/auth/pair', { code: code.trim() });
      await qc.invalidateQueries();
      if (mode === 'display') window.history.replaceState(null, '', '/display');
    } catch (e) { setError((e as ApiError).message); } finally { setBusy(false); }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="row"><img src="/icon.svg" width={48} height={48} alt="" /><div><h2>HomeHub</h2><div className="muted small">Sign in to your family hub</div></div></div>
        <Seg value={mode} onChange={(m) => { setMode(m); setError(''); }} options={[{ value: 'member', label: <span className="row gap-6"><User size={16} />Family member</span> }, { value: 'display', label: <span className="row gap-6"><Monitor size={16} />Wall display</span> }]} />
        {mode === 'member' ? (
          <>
            {withPw.length > 1 && (
              <div className="member-pick">{withPw.map((m) => <button key={m.id} className={selected === m.id ? 'on' : ''} onClick={() => setWho(m.id)}><Avatar m={m} size="lg" />{m.name}</button>)}</div>
            )}
            {withPw.length === 0 && <p className="muted">No one has a password yet. Ask the administrator.</p>}
            {selected && <input className="input lg" type="password" autoComplete="current-password" placeholder="Password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} />}
          </>
        ) : (
          <>
            <p className="muted">Turn this screen into a shared household display. An administrator creates a pairing code in <b>Admin › Displays</b>.</p>
            <input className="input lg tabular" inputMode="numeric" maxLength={6} placeholder="6-digit pairing code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && go()} style={{ letterSpacing: '0.3em', textAlign: 'center', fontSize: 26 }} />
          </>
        )}
        {error && <div className="error-text">{error}</div>}
        <button className="btn primary lg block" onClick={go} disabled={busy || (mode === 'member' ? !selected || !password : code.length !== 6)}>{busy ? 'Please wait…' : mode === 'member' ? 'Sign in' : 'Pair display'}</button>
      </div>
    </div>
  );
}
