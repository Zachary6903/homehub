import { useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api';
import { useMembers } from '../lib/hooks';
import { Avatar, PinPad, Sheet } from './ui';

let open = false;
let onDone: ((ok: boolean) => void) | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** Ask an adult to unlock grown-up features on a shared display (10 minutes). */
export function requestUnlock(): Promise<boolean> {
  if (open) return Promise.resolve(false);
  open = true; emit();
  return new Promise((r) => { onDone = r; });
}

export function UnlockHost() {
  const isOpen = useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => open);
  const members = useMembers().data?.filter((m) => m.role !== 'child' && (m.hasPin || m.hasPassword)) ?? [];
  const [who, setWho] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const qc = useQueryClient();
  if (!isOpen) return null;
  const close = (ok: boolean) => { open = false; setWho(null); setErr(null); emit(); onDone?.(ok); onDone = null; };
  const selected = who ?? (members.length === 1 ? members[0].id : null);
  const submit = async (secret: string) => {
    try {
      await api.post('/api/auth/elevate', { memberId: selected, secret });
      await qc.invalidateQueries();
      close(true);
    } catch (e) { setErr((e as ApiError).message + ' '.repeat(Math.random() * 3 | 0)); }
  };
  return (
    <Sheet title="Grown-up unlock" onClose={() => close(false)}>
      <p className="muted">Settings and some changes need an adult. Unlocks for 10 minutes.</p>
      {members.length === 0 && <p className="banner warn">No adult has a PIN yet. Add one in Admin › Family.</p>}
      {members.length > 1 && (
        <div className="member-pick">
          {members.map((m) => <button key={m.id} className={selected === m.id ? 'on' : ''} onClick={() => { setWho(m.id); setErr(null); }}><Avatar m={m} size="lg" />{m.name}</button>)}
        </div>
      )}
      {selected && <PinPad onSubmit={submit} error={err} />}
    </Sheet>
  );
}
