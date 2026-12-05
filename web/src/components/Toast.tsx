import { useSyncExternalStore } from 'react';

interface T { id: number; msg: string; kind: 'info' | 'error' }
let items: T[] = [];
const subs = new Set<() => void>();
let n = 0;
const emit = () => subs.forEach((f) => f());

export function toast(msg: string, kind: 'info' | 'error' = 'info') {
  const id = ++n;
  items = [...items.slice(-2), { id, msg, kind }];
  emit();
  window.setTimeout(() => { items = items.filter((t) => t.id !== id); emit(); }, kind === 'error' ? 4500 : 2600);
}

export function Toasts() {
  const list = useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => items);
  return (
    <div className="toast-wrap" role="status" aria-live="polite">
      {list.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.msg}</div>)}
    </div>
  );
}
