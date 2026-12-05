import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eraser, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, qs } from '../lib/api';
import { can, useAct, useListItems, useLists, useMe } from '../lib/hooks';
import type { List, ListItem } from '../lib/types';
import { Empty, EmojiPicker, Field, Seg, Sheet, confirm } from '../components/ui';

export default function ListsPage() {
  const lists = useLists().data ?? [];
  const [sel, setSel] = useState<number | null>(() => Number(localStorage.getItem('homehub-list')) || null);
  const list = lists.find((l) => l.id === sel) ?? lists[0];
  useEffect(() => { if (list) localStorage.setItem('homehub-list', String(list.id)); }, [list?.id]);
  const items = useListItems(list?.id).data ?? [];
  const me = useMe().data;
  const act = useAct();
  const [name, setName] = useState('');
  const [qty, setQty] = useState('');
  const [editList, setEditList] = useState<List | 'new' | null>(null);
  const [editItem, setEditItem] = useState<ListItem | null>(null);
  const sugg = useQuery({ queryKey: ['lists', 'sugg', name], queryFn: () => api.get<{ suggestions: { name: string; category: string }[]; categories: string[] }>(`/api/lists/suggestions?${qs({ q: name })}`), staleTime: 60_000 }).data;
  const open = items.filter((i) => !i.checked);
  const checked = items.filter((i) => i.checked);
  const groups = useMemo(() => {
    const g = new Map<string, ListItem[]>();
    for (const i of open) { const k = i.category || 'Other'; g.set(k, [...(g.get(k) ?? []), i]); }
    return [...g.entries()];
  }, [open]);
  const add = (n = name) => {
    if (!n.trim() || !list) return;
    act.mutate(() => api.post(`/api/lists/${list.id}/items`, { name: n.trim(), quantity: qty || null }));
    setName(''); setQty('');
  };
  const canEdit = can(me, 'household');
  const onList = new Set(open.map((i) => i.name.toLowerCase()));

  return (
    <div className="page">
      <div className="page-head">
        <h1>Lists</h1>
        <div className="tabs-inline">{lists.map((l) => <button key={l.id} className={`chip${l.id === list?.id ? ' on' : ''}`} onClick={() => setSel(l.id)}>{l.icon} {l.name}{l.open_count ? ` · ${l.open_count}` : ''}</button>)}</div>
        {canEdit && <button className="icon-btn" aria-label="New list" onClick={() => setEditList('new')}><Plus /></button>}
        {canEdit && list && <button className="icon-btn" aria-label="Edit list" onClick={() => setEditList(list)}><Pencil size={18} /></button>}
      </div>
      {!list ? <div className="card fill"><Empty emoji="🛒" title="No lists yet" /></div> : (
        <div className="side-layout fill">
          <div className="col" style={{ minHeight: 0 }}>
            {canEdit && (
              <div className="card col">
                <input className="input lg" placeholder={`Add to ${list.name}`} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
                <div className="row"><input className="input grow" placeholder="Qty (optional)" value={qty} onChange={(e) => setQty(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} /><button className="btn primary" onClick={() => add()}>Add</button></div>
                <div className="section-title">{name ? 'Suggestions' : 'Frequently bought'}</div>
                <div className="row wrap gap-6">
                  {(sugg?.suggestions ?? []).filter((s) => !onList.has(s.name.toLowerCase())).slice(0, 10).map((s) => <button key={s.name} className="chip" onClick={() => add(s.name)}><Plus size={14} />{s.name}</button>)}
                </div>
              </div>
            )}
          </div>
          <div className="card scroll" style={{ minHeight: 0 }}>
            {open.length === 0 && <Empty emoji="✨" title="All done!" hint={checked.length ? 'Clear the checked items when you’re back' : 'Add the first item'} />}
            {groups.map(([cat, list2]) => (
              <div key={cat}>
                {list.kind === 'grocery' && <div className="section-title">{cat}</div>}
                {list2.map((i) => <Row key={i.id} i={i} canEdit={canEdit} onEdit={() => setEditItem(i)} />)}
              </div>
            ))}
            {checked.length > 0 && (
              <>
                <div className="row between mt-16"><div className="section-title">In the cart · {checked.length}</div>
                  {canEdit && <button className="btn sm" onClick={() => act.mutate(() => api.post(`/api/lists/${list.id}/clear-checked`))}><Eraser size={15} />Clear</button>}</div>
                {checked.map((i) => <Row key={i.id} i={i} canEdit={canEdit} onEdit={() => setEditItem(i)} />)}
              </>
            )}
          </div>
        </div>
      )}
      {editList && <ListEditor list={editList === 'new' ? null : editList} onClose={() => setEditList(null)} onCreated={(id) => setSel(id)} />}
      {editItem && <ItemEditor item={editItem} categories={sugg?.categories ?? []} onClose={() => setEditItem(null)} />}
    </div>
  );
}

function Row({ i, canEdit, onEdit }: { i: ListItem; canEdit: boolean; onEdit: () => void }) {
  const act = useAct();
  return (
    <div className={`list-row${i.checked ? ' done' : ''}`}>
      <button className={`check lg${i.checked ? ' on' : ''}`} disabled={!canEdit} aria-label={i.checked ? 'Uncheck' : 'Check'} onClick={() => act.mutate(() => api.put(`/api/list-items/${i.id}`, { checked: !i.checked }))}>✓</button>
      <button className="grow title" style={{ textAlign: 'left', fontSize: 17 }} onClick={onEdit} disabled={!canEdit}>{i.name}</button>
      {i.quantity && <span className="chip">{i.quantity}</span>}
    </div>
  );
}

function ItemEditor({ item, categories, onClose }: { item: ListItem; categories: string[]; onClose: () => void }) {
  const act = useAct();
  const [name, setName] = useState(item.name);
  const [quantity, setQuantity] = useState(item.quantity ?? '');
  const [category, setCategory] = useState(item.category ?? 'Other');
  return (
    <Sheet title="Edit item" onClose={onClose} footer={<>
      <button className="btn danger left" onClick={() => act.mutate(() => api.del(`/api/list-items/${item.id}`), { onSuccess: onClose })}><Trash2 size={16} />Remove</button>
      <button className="btn primary" onClick={() => act.mutate(() => api.put(`/api/list-items/${item.id}`, { name, quantity: quantity || null, category }), { onSuccess: onClose })}>Save</button></>}>
      <Field label="Item"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Quantity"><input className="input" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
      <Field label="Aisle"><select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>{categories.map((c) => <option key={c}>{c}</option>)}</select></Field>
    </Sheet>
  );
}

function ListEditor({ list, onClose, onCreated }: { list: List | null; onClose: () => void; onCreated: (id: number) => void }) {
  const act = useAct();
  const me = useMe().data;
  const [name, setName] = useState(list?.name ?? '');
  const [icon, setIcon] = useState(list?.icon ?? '📝');
  const [kind, setKind] = useState(list?.kind ?? 'shopping');
  const save = () => act.mutate(async () => {
    if (list) await api.put(`/api/lists/${list.id}`, { name, icon, kind });
    else { const r = await api.post<{ id: number }>('/api/lists', { name, icon, kind }); onCreated(r.id); }
  }, { onSuccess: onClose });
  return (
    <Sheet title={list ? 'Edit list' : 'New list'} onClose={onClose} footer={<>
      {list && can(me, 'manage') && <button className="btn danger left" onClick={async () => { if (await confirm(`Delete “${list.name}” and all its items?`, { danger: true, ok: 'Delete' })) act.mutate(() => api.del(`/api/lists/${list.id}`), { onSuccess: onClose }); }}><Trash2 size={16} />Delete</button>}
      <button className="btn primary" onClick={save} disabled={!name.trim()}>Save</button></>}>
      <input className="input lg" placeholder="List name" value={name} onChange={(e) => setName(e.target.value)} />
      <Seg value={kind} onChange={setKind} options={[{ value: 'grocery', label: 'Grocery (by aisle)' }, { value: 'shopping', label: 'Shopping' }, { value: 'todo', label: 'Checklist' }]} />
      <EmojiPicker value={icon} onChange={setIcon} options={['🛒', '🏠', '🎁', '💊', '🧰', '🎒', '🐾', '🏕️', '📝', '🎄', '👕', '📦']} />
    </Sheet>
  );
}
