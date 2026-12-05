import { useEffect, useRef, useState } from 'react';
import { Archive, ArchiveRestore, Lock, Megaphone, Pin, Plus, Search, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { can, memberMap, useAct, useMe, useMembers, useNotes } from '../lib/hooks';
import { ago } from '../lib/format';
import type { Note } from '../lib/types';
import { Avatar, Empty, Field, Seg, Sheet, ToggleRow, confirm } from '../components/ui';

const COLORS = ['yellow', 'pink', 'blue', 'green', 'purple', 'orange', 'white'];

export default function NotesPage() {
  const [archived, setArchived] = useState(false);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const notes = useNotes(archived).data ?? [];
  const members = memberMap(useMembers().data);
  const me = useMe().data;
  const [edit, setEdit] = useState<Note | 'new' | 'announce' | null>(null);
  const categories = [...new Set(notes.map((n) => n.category).filter(Boolean))] as string[];
  const filtered = notes.filter((n) => (!cat || n.category === cat) && (!q || `${n.title} ${n.body}`.toLowerCase().includes(q.toLowerCase())));
  const announcements = filtered.filter((n) => n.kind === 'announcement');
  const rest = filtered.filter((n) => n.kind !== 'announcement');

  return (
    <div className="page">
      <div className="page-head">
        <h1>Notes</h1>
        <div className="row" style={{ position: 'relative' }}><Search size={18} style={{ position: 'absolute', left: 12 }} className="muted" /><input className="input" style={{ paddingLeft: 38, width: 200 }} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Seg value={archived ? 'a' : 'n'} onChange={(v) => setArchived(v === 'a')} options={[{ value: 'n', label: 'Board' }, { value: 'a', label: 'Archive' }]} />
        {can(me, 'household') && <><button className="btn soft" onClick={() => setEdit('announce')}><Megaphone size={18} />Announce</button><button className="btn primary" onClick={() => setEdit('new')}><Plus size={18} />Note</button></>}
      </div>
      {categories.length > 0 && (
        <div className="tabs-inline"><button className={`chip${!cat ? ' on' : ''}`} onClick={() => setCat(null)}>All</button>{categories.map((c) => <button key={c} className={`chip${cat === c ? ' on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}</div>
      )}
      <div className="page-body scroll col gap-16">
        {announcements.map((n) => (
          <button key={n.id} className="announcement" onClick={() => setEdit(n)}>
            <Megaphone size={22} />
            <span className="grow col gap-4"><span className="strong" style={{ fontSize: 18 }}>{n.title || 'Announcement'}</span>{n.body && <span style={{ whiteSpace: 'pre-wrap', opacity: 0.95 }}>{n.body}</span>}</span>
            {n.author_id && <Avatar m={members.get(n.author_id)} size="sm" />}
          </button>
        ))}
        {rest.length === 0 && announcements.length === 0 ? <div className="card fill"><Empty emoji={archived ? '🗄️' : '📝'} title={archived ? 'Archive is empty' : 'No notes yet'} hint={archived ? undefined : 'Leave a note for the family'} /></div> : (
          <div className="notes-board">
            {rest.map((n) => (
              <button key={n.id} className={`sticky ${n.color}`} onClick={() => setEdit(n)}>
                {!!n.pinned && <Pin size={16} className="pin" />}
                {n.title && <span className="title">{n.title}</span>}
                <span className="body">{n.body}</span>
                <span className="meta row gap-6">{n.private ? <Lock size={12} /> : null}{n.author_id ? members.get(n.author_id)?.name : 'Display'} · {ago(n.updated_at)}{n.category ? ` · ${n.category}` : ''}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {edit && <NoteEditor note={typeof edit === 'object' ? edit : null} kind={edit === 'announce' ? 'announcement' : 'sticky'} onClose={() => setEdit(null)} />}
    </div>
  );
}

function NoteEditor({ note, kind, onClose }: { note: Note | null; kind: Note['kind']; onClose: () => void }) {
  const me = useMe().data;
  const act = useAct();
  const [title, setTitle] = useState(note?.title ?? '');
  const [body, setBody] = useState(note?.body ?? '');
  const [color, setColor] = useState(note?.color ?? 'yellow');
  const [k, setK] = useState<Note['kind']>(note?.kind ?? kind);
  const [pinned, setPinned] = useState(!!note?.pinned);
  const [priv, setPriv] = useState(!!note?.private);
  const [category, setCategory] = useState(note?.category ?? '');
  const [expires, setExpires] = useState(note?.expires_at ? new Date(note.expires_at).toISOString().slice(0, 10) : '');
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const idRef = useRef<number | null>(note?.id ?? null);
  const dirty = useRef(false);
  const body_ = () => ({ title, body, color, kind: k, pinned, private: priv, category: category || null, expiresAt: expires ? new Date(`${expires}T23:59:59`).getTime() : null });

  // Auto-save existing notes as you type (debounced).
  useEffect(() => {
    if (!idRef.current || !dirty.current) return;
    const t = window.setTimeout(() => { api.put(`/api/notes/${idRef.current}`, body_()).then(() => setSavedAt(Date.now())).catch(() => undefined); }, 800);
    return () => window.clearTimeout(t);
  }, [title, body, color, k, pinned, priv, category, expires]);
  const mark = <T,>(f: (v: T) => void) => (v: T) => { dirty.current = true; f(v); };

  const done = () => {
    if (!idRef.current) {
      if (!title.trim() && !body.trim()) return onClose();
      act.mutate(() => api.post('/api/notes', body_()), { onSuccess: onClose });
    } else act.mutate(() => api.put(`/api/notes/${idRef.current}`, body_()), { onSuccess: onClose });
  };
  const readOnly = !can(me, 'household');
  return (
    <Sheet title={note ? (k === 'announcement' ? 'Announcement' : 'Note') : k === 'announcement' ? 'New announcement' : 'New note'} onClose={done} wide footer={!readOnly ? <>
      {note && <>
        <button className="btn danger left" onClick={async () => { if (await confirm('Delete this note?', { danger: true, ok: 'Delete' })) act.mutate(() => api.del(`/api/notes/${note.id}`), { onSuccess: onClose }); }}><Trash2 size={16} />Delete</button>
        <button className="btn" onClick={() => act.mutate(() => api.put(`/api/notes/${note.id}`, { archived: !note.archived }), { onSuccess: onClose })}>{note.archived ? <><ArchiveRestore size={16} />Restore</> : <><Archive size={16} />Archive</>}</button>
      </>}
      <span className="small faint">{savedAt ? 'Saved' : ''}</span>
      <button className="btn primary" onClick={done}>Done</button></> : undefined}>
      <input className="input lg" placeholder="Title (optional)" value={title} onChange={(e) => mark(setTitle)(e.target.value)} readOnly={readOnly} />
      <textarea className={`input ${k !== 'announcement' ? `sticky ${color}` : ''}`} style={{ minHeight: 220, fontSize: 19, lineHeight: 1.5, border: k !== 'announcement' ? 0 : undefined }} autoFocus={!note}
        placeholder="Write something…" value={body} onChange={(e) => mark(setBody)(e.target.value)} readOnly={readOnly} />
      {!readOnly && <>
        <Seg value={k} onChange={mark(setK)} options={[{ value: 'sticky', label: 'Sticky note' }, { value: 'long', label: 'Long note' }, { value: 'announcement', label: 'Announcement' }]} />
        {k !== 'announcement' && <div className="row">{COLORS.map((c) => <button key={c} className={`color-dot-btn sticky ${c}${c === color ? ' on' : ''}`} style={{ minHeight: 0, padding: 0 }} onClick={() => mark(setColor)(c)} aria-label={c} />)}</div>}
        <div className="form-grid">
          <Field label="Category"><input className="input" value={category} onChange={(e) => mark(setCategory)(e.target.value)} placeholder="School, Recipes…" /></Field>
          <Field label="Remove after"><input className="input" type="date" value={expires} onChange={(e) => mark(setExpires)(e.target.value)} /></Field>
        </div>
        <ToggleRow label="Pin to top" on={pinned} onChange={mark(setPinned)} />
        {me?.auth?.member && <ToggleRow label="Private" hint="Only you can see it; never shown on shared displays" on={priv} onChange={mark(setPriv)} />}
      </>}
    </Sheet>
  );
}
