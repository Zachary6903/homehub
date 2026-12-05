import { useRef, useState } from 'react';
import { FolderPlus, Heart, Play, Trash2, Upload } from 'lucide-react';
import { api } from '../lib/api';
import { can, useAct, useMe, usePhotos } from '../lib/hooks';
import { fmtBytes, fmtDate } from '../lib/format';
import type { Photo } from '../lib/types';
import { Empty, Field, Sheet, confirm } from '../components/ui';
import { Screensaver } from '../components/Screensaver';
import { toast } from '../components/Toast';

export default function PhotosPage() {
  const [album, setAlbum] = useState<number | null>(null);
  const [favOnly, setFavOnly] = useState(false);
  const q = usePhotos(album);
  const me = useMe().data;
  const act = useAct();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [view, setView] = useState<Photo | null>(null);
  const [show, setShow] = useState(false);
  const [newAlbum, setNewAlbum] = useState(false);
  const [lib, setLib] = useState(false);
  const d = q.data;
  const photos = (d?.photos ?? []).filter((p) => !favOnly || p.favorite);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files];
    let done = 0; const errors: string[] = [];
    // Upload a few at a time so a large batch doesn't time out on a phone connection.
    for (let i = 0; i < list.length; i += 4) {
      setUploading(`Uploading ${Math.min(i + 4, list.length)} of ${list.length}…`);
      const form = new FormData();
      list.slice(i, i + 4).forEach((f) => form.append('file', f, f.name));
      try {
        const r = await api.upload<{ ids: number[]; errors: string[] }>(`/api/photos${album ? `?album=${album}` : ''}`, form);
        done += r.ids.length; errors.push(...r.errors);
      } catch (e) { errors.push((e as Error).message); }
    }
    setUploading(null);
    if (fileRef.current) fileRef.current.value = '';
    act.mutate(async () => undefined);
    toast(errors.length ? `${done} added. ${errors[0]}${errors.length > 1 ? ` (+${errors.length - 1} more)` : ''}` : `${done} photo${done === 1 ? '' : 's'} added`, errors.length ? 'error' : 'info');
  };

  const pct = d ? Math.min(100, (d.usageBytes / d.limitBytes) * 100) : 0;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Photos</h1>
        {photos.length > 0 && <button className="btn" onClick={() => setShow(true)}><Play size={17} />Slideshow</button>}
        {can(me, 'household') && <>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} />
          <button className="btn primary" disabled={!!uploading} onClick={() => fileRef.current?.click()}><Upload size={17} />{uploading ?? 'Add photos'}</button>
        </>}
      </div>
      <div className="tabs-inline">
        <button className={`chip${!album && !favOnly ? ' on' : ''}`} onClick={() => { setAlbum(null); setFavOnly(false); }}>All photos</button>
        <button className={`chip${favOnly ? ' on' : ''}`} onClick={() => setFavOnly(!favOnly)}><Heart size={14} />Favorites</button>
        {(d?.albums ?? []).map((a) => <button key={a.id} className={`chip${album === a.id ? ' on' : ''}`} onClick={() => setAlbum(album === a.id ? null : a.id)}>{a.name} · {a.count}</button>)}
        {can(me, 'household') && <button className="chip" onClick={() => setNewAlbum(true)}><FolderPlus size={14} />New album</button>}
        {album && can(me, 'manage') && <button className="chip" onClick={async () => { if (await confirm('Delete this album?', { message: 'Photos stay in All photos.', danger: true, ok: 'Delete album' })) { act.mutate(() => api.del(`/api/albums/${album}`)); setAlbum(null); } }}><Trash2 size={14} />Delete album</button>}
      </div>
      <div className="page-body scroll col gap-16">
        {!d ? null : photos.length === 0 ? <div className="card"><Empty emoji="🖼️" title="No photos yet" hint="Add photos from this device. They’re resized on the server to save space." /></div> : (
          <div className="photo-grid">
            {photos.map((p) => (
              <button key={p.id} className="ph" onClick={() => setView(p)} aria-label={p.caption ?? 'Photo'}>
                <img src={`/api/photos/${p.id}/thumb`} loading="lazy" alt="" />
                {!!p.favorite && <Heart size={18} fill="#fff" className="fav" />}
              </button>
            ))}
          </div>
        )}
        {d && (
          <div className="card col gap-6">
            <div className="row between small"><span className="strong">Photo storage</span><span className="muted">{fmtBytes(d.usageBytes)} of {fmtBytes(d.limitBytes)}</span></div>
            <div className="progress"><i style={{ width: `${pct}%`, background: pct > 90 ? 'var(--danger)' : undefined }} /></div>
            {can(me, 'admin') && d.libraryAvailable && <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setLib(true)}>Import from mounted photo library</button>}
          </div>
        )}
      </div>
      {view && <PhotoView photo={view} albums={d?.albums ?? []} onClose={() => setView(null)} />}
      {show && <Screensaver mode="photos" albumId={album} onExit={() => setShow(false)} />}
      {newAlbum && <NewAlbum onClose={() => setNewAlbum(false)} onCreated={(id) => setAlbum(id)} />}
      {lib && <LibraryImport albums={d?.albums ?? []} onClose={() => setLib(false)} />}
    </div>
  );
}

function PhotoView({ photo, albums, onClose }: { photo: Photo; albums: { id: number; name: string }[]; onClose: () => void }) {
  const me = useMe().data;
  const act = useAct();
  const [fav, setFav] = useState(!!photo.favorite);
  const [caption, setCaption] = useState(photo.caption ?? '');
  const [albumId, setAlbumId] = useState<number | null>(photo.album_id);
  const edit = can(me, 'household');
  const save = (patch: Record<string, unknown>) => act.mutate(() => api.put(`/api/photos/${photo.id}`, patch));
  return (
    <Sheet title={photo.taken_at ? fmtDate(new Date(photo.taken_at), 'long') : 'Photo'} wide onClose={() => { if (edit && caption !== (photo.caption ?? '')) save({ caption: caption || null }); onClose(); }} footer={edit ? <>
      {can(me, 'manage') && <button className="btn danger left" onClick={async () => { if (await confirm('Delete this photo?', { message: 'It will be removed from HomeHub. Your original file is not affected.', danger: true, ok: 'Delete' })) act.mutate(() => api.del(`/api/photos/${photo.id}`), { onSuccess: onClose }); }}><Trash2 size={16} />Delete</button>}
      <button className="btn" onClick={() => { setFav(!fav); save({ favorite: !fav }); }}><Heart size={16} fill={fav ? '#ef4444' : 'none'} color={fav ? '#ef4444' : undefined} />{fav ? 'Favorite' : 'Add to favorites'}</button>
    </> : undefined}>
      <img src={`/api/photos/${photo.id}/full`} alt={photo.caption ?? ''} style={{ width: '100%', maxHeight: '58vh', objectFit: 'contain', borderRadius: 14, background: 'var(--surface-3)' }} />
      {edit ? (
        <div className="form-grid">
          <Field label="Caption"><input className="input" value={caption} maxLength={200} onChange={(e) => setCaption(e.target.value)} /></Field>
          <Field label="Album"><select className="input" value={albumId ?? ''} onChange={(e) => { const v = e.target.value ? Number(e.target.value) : null; setAlbumId(v); save({ albumId: v }); }}>
            <option value="">No album</option>{albums.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        </div>
      ) : photo.caption && <p>{photo.caption}</p>}
    </Sheet>
  );
}

function NewAlbum({ onClose, onCreated }: { onClose: () => void; onCreated: (id: number) => void }) {
  const [name, setName] = useState('');
  const act = useAct();
  return (
    <Sheet title="New album" onClose={onClose} footer={<button className="btn primary" disabled={!name.trim()} onClick={() => act.mutate(async () => { const r = await api.post<{ id: number }>('/api/albums', { name }); onCreated(r.id); }, { onSuccess: onClose })}>Create</button>}>
      <input className="input lg" autoFocus placeholder="Vacation 2026, Kids’ art…" value={name} onChange={(e) => setName(e.target.value)} />
    </Sheet>
  );
}

function LibraryImport({ albums, onClose }: { albums: { id: number; name: string }[]; onClose: () => void }) {
  const [folder, setFolder] = useState('');
  const [max, setMax] = useState(50);
  const [albumId, setAlbumId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const act = useAct();
  const go = async () => {
    setBusy(true);
    try { const r = await api.post<{ imported: number }>('/api/photos/library-import', { folder, max, albumId }); toast(`Imported ${r.imported} photos`); act.mutate(async () => undefined); onClose(); }
    catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Sheet title="Import from photo library" onClose={onClose} footer={<button className="btn primary" disabled={busy} onClick={go}>{busy ? 'Importing… this can take a minute' : 'Import'}</button>}>
      <p className="muted small">The library is mounted read-only. HomeHub stores small resized copies of the photos you import and never changes the originals. Photos already imported are skipped.</p>
      <Field label="Folder inside the library (blank for top level)"><input className="input" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="2025/Summer" /></Field>
      <div className="form-grid">
        <Field label="Maximum photos"><input className="input" type="number" min={1} max={500} value={max} onChange={(e) => setMax(Math.max(1, Math.min(500, Number(e.target.value))))} /></Field>
        <Field label="Add to album"><select className="input" value={albumId ?? ''} onChange={(e) => setAlbumId(e.target.value ? Number(e.target.value) : null)}><option value="">None</option>{albums.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
      </div>
    </Sheet>
  );
}
