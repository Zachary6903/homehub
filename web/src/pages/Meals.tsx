import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Copy, Download, Heart, Link2, Pencil, Plus, ShoppingCart, Timer, Trash2, Users } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { can, useAct, useLists, useMe, useMeals, useRecipes, useSettings } from '../lib/hooks';
import { addDays, fmtDate, parseYmd, sameDay, startOfWeek, weekday, ymd } from '../lib/format';
import type { Meal, Recipe } from '../lib/types';
import { Empty, Field, Seg, Sheet, confirm } from '../components/ui';
import { toast } from '../components/Toast';

const SLOTS: Meal['slot'][] = ['breakfast', 'lunch', 'dinner', 'snack'];
const SLOT_LABEL = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };

export default function MealsPage() {
  const [tab, setTab] = useState<'plan' | 'recipes'>('plan');
  const [params, setParams] = useSearchParams();
  const recipeId = Number(params.get('recipe')) || null;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Meals</h1>
        <Seg value={tab} onChange={setTab} options={[{ value: 'plan', label: 'Meal plan' }, { value: 'recipes', label: 'Recipes' }]} />
      </div>
      <div className="page-body scroll">{tab === 'plan' ? <Plan /> : <Recipes />}</div>
      {recipeId && <RecipeView id={recipeId} onClose={() => setParams({})} />}
    </div>
  );
}

function Plan() {
  const s = useSettings();
  const me = useMe().data;
  const [start, setStart] = useState(() => startOfWeek(new Date(), s?.weekStart ?? 0));
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const from = ymd(days[0]); const to = ymd(days[6]);
  const meals = useMeals(from, to).data ?? [];
  const lists = useLists().data ?? [];
  const act = useAct();
  const [edit, setEdit] = useState<{ date: string; slot: Meal['slot']; meal?: Meal } | null>(null);
  const [, setParams] = useSearchParams();
  const showSlots: Meal['slot'][] = meals.some((m) => m.slot === 'snack') ? SLOTS : ['breakfast', 'lunch', 'dinner'];
  const grocery = lists.find((l) => l.kind === 'grocery') ?? lists[0];
  return (
    <div className="col">
      <div className="row wrap">
        <button className="icon-btn" onClick={() => setStart(addDays(start, -7))} aria-label="Previous week"><ChevronLeft /></button>
        <span className="strong" style={{ minWidth: 170, textAlign: 'center' }}>{fmtDate(days[0])} – {fmtDate(days[6])}</span>
        <button className="icon-btn" onClick={() => setStart(addDays(start, 7))} aria-label="Next week"><ChevronRight /></button>
        <span className="grow" />
        {can(me, 'household') && <>
          <button className="btn" onClick={() => act.mutate(() => api.post('/api/meals/copy', { fromStart: ymd(addDays(start, -7)), toStart: from }), { onSuccess: () => toast('Copied last week’s meals') })}><Copy size={17} />Copy last week</button>
          {grocery && <button className="btn soft" onClick={() => act.mutate(() => api.post<{ added: number }>('/api/meals/to-list', { from, to, listId: grocery.id }), { onSuccess: (r) => toast(`Added ${(r as { added: number }).added} ingredients to ${grocery.name}`) })}><ShoppingCart size={17} />Shopping list</button>}
        </>}
      </div>
      <div className="meal-week">
        {days.map((d) => {
          const ds = ymd(d);
          return (
            <div key={ds} className={`meal-day${sameDay(d, new Date()) ? ' today' : ''}`}>
              <div className="row between"><span className="strong">{weekday(d, true)}</span><span className="muted small">{d.getDate()}</span></div>
              {showSlots.map((slot) => {
                const list = meals.filter((m) => m.date === ds && m.slot === slot);
                return list.length ? list.map((m) => (
                  <button key={m.id} className="meal-slot" onClick={() => m.recipe_id ? setParams({ recipe: String(m.recipe_id) }) : setEdit({ date: ds, slot, meal: m })}>
                    <div className="k">{SLOT_LABEL[slot]}</div><div className="clamp2">{m.title}</div>
                  </button>
                )) : (
                  <button key={slot} className="meal-slot empty-slot" disabled={!can(me, 'household')} onClick={() => setEdit({ date: ds, slot })}><div className="k">{SLOT_LABEL[slot]}</div><div>+ Add</div></button>
                );
              })}
            </div>
          );
        })}
      </div>
      {edit && <MealEditor {...edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function MealEditor({ date, slot, meal, onClose }: { date: string; slot: Meal['slot']; meal?: Meal; onClose: () => void }) {
  const recipes = useRecipes().data ?? [];
  const history = useQuery({ queryKey: ['meals', 'history'], queryFn: () => api.get<{ title: string; recipe_id: number | null; times: number }[]>('/api/meals/history') }).data ?? [];
  const act = useAct();
  const [title, setTitle] = useState(meal?.title ?? '');
  const [recipeId, setRecipeId] = useState<number | null>(meal?.recipe_id ?? null);
  const [s, setS] = useState(slot);
  const [d, setD] = useState(date);
  const save = (t = title, r = recipeId) => act.mutate(() => meal ? api.put(`/api/meals/${meal.id}`, { date: d, slot: s, title: t, recipeId: r }) : api.post('/api/meals', { date: d, slot: s, title: t, recipeId: r }), { onSuccess: onClose });
  return (
    <Sheet title={meal ? 'Edit meal' : `Plan ${SLOT_LABEL[slot].toLowerCase()}`} onClose={onClose} footer={<>
      {meal && <button className="btn danger left" onClick={() => act.mutate(() => api.del(`/api/meals/${meal.id}`), { onSuccess: onClose })}><Trash2 size={16} />Remove</button>}
      <button className="btn primary" onClick={() => save()} disabled={!title.trim() && !recipeId}>Save</button></>}>
      <input className="input lg" placeholder="Tacos, leftovers, pizza night…" value={title} onChange={(e) => { setTitle(e.target.value); setRecipeId(null); }} />
      <div className="form-grid">
        <Field label="Day"><input className="input" type="date" value={d} onChange={(e) => setD(e.target.value)} /></Field>
        <Field label="Meal"><select className="input" value={s} onChange={(e) => setS(e.target.value as Meal['slot'])}>{SLOTS.map((x) => <option key={x} value={x}>{SLOT_LABEL[x]}</option>)}</select></Field>
      </div>
      {recipes.length > 0 && <><div className="section-title">From your recipes</div><div className="row wrap gap-6">{recipes.slice(0, 24).map((r) => <button key={r.id} className={`chip${recipeId === r.id ? ' on' : ''}`} onClick={() => { setRecipeId(r.id); setTitle(r.title); }}>{r.favorite ? '♥ ' : ''}{r.title}</button>)}</div></>}
      {history.length > 0 && <><div className="section-title">Family favorites</div><div className="row wrap gap-6">{history.slice(0, 16).map((h) => <button key={h.title} className="chip" onClick={() => { setTitle(h.title); setRecipeId(h.recipe_id); }}>{h.title} <span className="faint">×{h.times}</span></button>)}</div></>}
    </Sheet>
  );
}

function Recipes() {
  const recipes = useRecipes().data ?? [];
  const me = useMe().data;
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Partial<Recipe> | null>(null);
  const [, setParams] = useSearchParams();
  const [importing, setImporting] = useState(false);
  const list = recipes.filter((r) => !q || `${r.title} ${r.tags.join(' ')}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="col">
      <div className="row wrap">
        <input className="input" style={{ maxWidth: 280 }} placeholder="Search recipes" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="grow" />
        {can(me, 'household') && <><button className="btn" onClick={() => setImporting(true)}><Link2 size={17} />Import from web</button><button className="btn primary" onClick={() => setEdit({})}><Plus size={17} />Recipe</button></>}
      </div>
      {list.length === 0 ? <div className="card"><Empty emoji="📖" title="No recipes yet" hint="Add your family favorites or import from a recipe website" /></div> : (
        <div className="recipe-grid">
          {list.map((r) => (
            <button key={r.id} className="card col gap-6" style={{ textAlign: 'left' }} onClick={() => setParams({ recipe: String(r.id) })}>
              <div className="row between"><span className="strong" style={{ fontSize: 17 }}>{r.title}</span>{!!r.favorite && <Heart size={17} fill="#ef4444" color="#ef4444" />}</div>
              {r.description && <span className="small muted clamp2">{r.description}</span>}
              <span className="row gap-6 small muted">{(r.prep_min || r.cook_min) && <span>⏱ {(r.prep_min ?? 0) + (r.cook_min ?? 0)} min</span>}{r.servings && <span>· serves {r.servings}</span>}<span>· {r.ingredients.length} ingredients</span></span>
            </button>
          ))}
        </div>
      )}
      {edit && <RecipeEditor recipe={edit} onClose={() => setEdit(null)} />}
      {importing && <ImportRecipe onClose={() => setImporting(false)} onLoaded={(r) => { setImporting(false); setEdit(r); }} />}
    </div>
  );
}

function ImportRecipe({ onClose, onLoaded }: { onClose: () => void; onLoaded: (r: Partial<Recipe>) => void }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ title: string; description: string | null; ingredients: string[]; steps: string[]; prepMin: number | null; cookMin: number | null; servings: number | null; sourceUrl: string }>('/api/recipes/import', { url });
      onLoaded({ title: r.title, description: r.description, ingredients: r.ingredients, steps: r.steps, prep_min: r.prepMin, cook_min: r.cookMin, servings: r.servings, source_url: r.sourceUrl });
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Sheet title="Import a recipe" onClose={onClose} footer={<button className="btn primary" onClick={go} disabled={busy || !url}>{busy ? 'Reading page…' : 'Import'}</button>}>
      <p className="muted">Paste a link from most recipe websites. HomeHub reads the recipe card (ingredients and steps) and lets you review it before saving.</p>
      <input className="input lg" type="url" autoFocus placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
    </Sheet>
  );
}

function RecipeEditor({ recipe, onClose }: { recipe: Partial<Recipe>; onClose: () => void }) {
  const act = useAct();
  const [r, setR] = useState({ title: recipe.title ?? '', description: recipe.description ?? '', ingredients: (recipe.ingredients ?? []).join('\n'), steps: (recipe.steps ?? []).join('\n\n'),
    prepMin: recipe.prep_min ?? null, cookMin: recipe.cook_min ?? null, servings: recipe.servings ?? null, tags: (recipe.tags ?? []).join(', '), favorite: !!recipe.favorite, sourceUrl: recipe.source_url ?? null });
  const save = () => {
    const body = { ...r, description: r.description || null, ingredients: r.ingredients.split('\n').map((x) => x.trim()).filter(Boolean), steps: r.steps.split(/\n\s*\n|\n(?=\d+[.)]\s)/).map((x) => x.replace(/^\d+[.)]\s*/, '').trim()).filter(Boolean),
      tags: r.tags.split(',').map((x) => x.trim()).filter(Boolean) };
    act.mutate(() => recipe.id ? api.put(`/api/recipes/${recipe.id}`, body) : api.post('/api/recipes', body), { onSuccess: onClose });
  };
  const num = (v: string) => (v === '' ? null : Number(v));
  return (
    <Sheet title={recipe.id ? 'Edit recipe' : 'New recipe'} wide onClose={onClose} footer={<button className="btn primary" onClick={save} disabled={!r.title.trim()}>Save recipe</button>}>
      <input className="input lg" placeholder="Recipe name" value={r.title} onChange={(e) => setR({ ...r, title: e.target.value })} />
      <Field label="Description"><input className="input" value={r.description} onChange={(e) => setR({ ...r, description: e.target.value })} /></Field>
      <div className="form-grid">
        <Field label="Prep (min)"><input className="input" type="number" value={r.prepMin ?? ''} onChange={(e) => setR({ ...r, prepMin: num(e.target.value) })} /></Field>
        <Field label="Cook (min)"><input className="input" type="number" value={r.cookMin ?? ''} onChange={(e) => setR({ ...r, cookMin: num(e.target.value) })} /></Field>
        <Field label="Servings"><input className="input" type="number" value={r.servings ?? ''} onChange={(e) => setR({ ...r, servings: num(e.target.value) })} /></Field>
        <Field label="Tags"><input className="input" value={r.tags} onChange={(e) => setR({ ...r, tags: e.target.value })} placeholder="dinner, quick, vegetarian" /></Field>
      </div>
      <Field label="Ingredients (one per line)"><textarea className="input" style={{ minHeight: 160 }} value={r.ingredients} onChange={(e) => setR({ ...r, ingredients: e.target.value })} placeholder={'2 cups flour\n1 tsp salt'} /></Field>
      <Field label="Steps (blank line between steps)"><textarea className="input" style={{ minHeight: 200 }} value={r.steps} onChange={(e) => setR({ ...r, steps: e.target.value })} /></Field>
      <label className="row"><input type="checkbox" checked={r.favorite} onChange={(e) => setR({ ...r, favorite: e.target.checked })} style={{ width: 22, height: 22 }} /> Family favorite</label>
    </Sheet>
  );
}

/** Kitchen-friendly recipe view: big text, tap ingredients off, start timers from steps. */
function RecipeView({ id, onClose }: { id: number; onClose: () => void }) {
  const q = useQuery({ queryKey: ['recipes', id], queryFn: () => api.get<Recipe>(`/api/recipes/${id}`) });
  const lists = useLists().data ?? [];
  const me = useMe().data;
  const act = useAct();
  const [got, setGot] = useState<Set<number>>(new Set());
  const [edit, setEdit] = useState(false);
  const [scale, setScale] = useState(1);
  const r = q.data;
  useEffect(() => setGot(new Set()), [id]);
  if (!r) return null;
  const grocery = lists.find((l) => l.kind === 'grocery') ?? lists[0];
  const timerIn = (step: string) => { const m = step.match(/(\d+)\s*(?:-|to)?\s*(?:\d+\s*)?(minutes?|mins?|hours?|hrs?)/i); return m ? Number(m[1]) * (/h/i.test(m[2]) ? 60 : 1) : null; };
  if (edit) return <RecipeEditor recipe={r} onClose={() => setEdit(false)} />;
  return (
    <Sheet title={r.title} wide onClose={onClose} footer={can(me, 'household') ? <>
      <button className="btn danger left" onClick={async () => { if (await confirm(`Delete ${r.title}?`, { danger: true, ok: 'Delete' })) act.mutate(() => api.del(`/api/recipes/${r.id}`), { onSuccess: onClose }); }}><Trash2 size={16} /></button>
      <button className="btn" onClick={() => act.mutate(() => api.put(`/api/recipes/${r.id}`, { title: r.title, description: r.description, ingredients: r.ingredients, steps: r.steps, prepMin: r.prep_min, cookMin: r.cook_min, servings: r.servings, tags: r.tags, sourceUrl: r.source_url, favorite: !r.favorite }))}><Heart size={16} fill={r.favorite ? '#ef4444' : 'none'} color={r.favorite ? '#ef4444' : undefined} />{r.favorite ? 'Favorite' : 'Add favorite'}</button>
      <button className="btn" onClick={() => setEdit(true)}><Pencil size={16} />Edit</button>
      {grocery && <button className="btn soft" onClick={() => act.mutate(() => api.post(`/api/recipes/${r.id}/to-list`, { listId: grocery.id, ingredients: r.ingredients.filter((_, i) => !got.has(i)) }), { onSuccess: () => toast(`Added missing ingredients to ${grocery.name}`) })}><ShoppingCart size={16} />Add to list</button>}
    </> : undefined}>
      <div className="row wrap gap-6 small muted">
        {r.prep_min ? <span className="chip">Prep {r.prep_min} min</span> : null}{r.cook_min ? <span className="chip">Cook {r.cook_min} min</span> : null}
        {r.servings ? <span className="chip"><Users size={14} />Serves {r.servings * scale}</span> : null}
        <Seg value={scale} onChange={setScale} options={[{ value: 1, label: '1×' }, { value: 2, label: '2×' }]} />
        {r.source_url && <a className="chip" href={r.source_url} target="_blank" rel="noreferrer"><Download size={14} />Source</a>}
      </div>
      {r.description && <p className="muted" style={{ fontSize: 17 }}>{r.description}</p>}
      <div className="two-col recipe-view">
        <div>
          <h3 style={{ marginBottom: 8 }}>Ingredients</h3>
          {r.ingredients.length === 0 ? <p className="muted">None listed</p> : r.ingredients.map((ing, i) => (
            <button key={i} className="ingredient" onClick={() => setGot((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; })} style={got.has(i) ? { opacity: 0.45, textDecoration: 'line-through' } : undefined}>
              <span className={`check${got.has(i) ? ' on' : ''}`}>✓</span><span>{scale > 1 ? ing.replace(/^(\d+(?:\.\d+)?)/, (n) => String(Number(n) * scale)) : ing}</span>
            </button>
          ))}
        </div>
        <div>
          <h3 style={{ marginBottom: 8 }}>Steps</h3>
          <ol>{r.steps.map((s, i) => {
            const mins = timerIn(s);
            return <li key={i}>{s}{mins && can(me, 'household') && <> <button className="btn sm soft" onClick={() => act.mutate(() => api.post('/api/timers', { label: `${r.title} · step ${i + 1}`, durationMs: mins * 60_000 }), { onSuccess: () => toast(`${mins} min timer started`) })}><Timer size={14} />{mins} min</button></>}</li>;
          })}</ol>
        </div>
      </div>
    </Sheet>
  );
}
export { parseYmd };
