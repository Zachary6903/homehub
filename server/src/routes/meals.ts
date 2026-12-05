import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, j, now } from '../db.js';
import { HttpError, requireLevel } from '../auth.js';
import { publish } from '../lib/bus.js';
import { fetchPublic } from '../lib/safefetch.js';
import { extractRecipe } from '../lib/recipeimport.js';
import { addDays, diffDays } from '../lib/dates.js';
import { parse, idParam, dateStr } from '../lib/validate.js';

const RecipeBody = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
  ingredients: z.array(z.string().trim().min(1).max(200)).max(100).default([]),
  steps: z.array(z.string().trim().min(1).max(3000)).max(100).default([]),
  prepMin: z.number().int().min(0).max(10000).nullable().optional(),
  cookMin: z.number().int().min(0).max(10000).nullable().optional(),
  servings: z.number().int().min(0).max(1000).nullable().optional(),
  tags: z.array(z.string().max(30)).max(20).default([]),
  sourceUrl: z.string().url().max(1000).nullable().optional(),
  favorite: z.boolean().default(false),
});

interface RecipeRow { id: number; title: string; ingredients: string; steps: string; tags: string }
const shape = (r: RecipeRow) => ({ ...r, ingredients: j<string[]>(r.ingredients, []), steps: j<string[]>(r.steps, []), tags: j<string[]>(r.tags, []) });

/** Turn "2 cups flour" into a list item: name "flour", quantity "2 cups". */
export function splitIngredient(line: string): { name: string; quantity: string | null } {
  const m = line.match(/^\s*([\d¼½¾⅓⅔⅛.\/\s-]+(?:\s*(?:cups?|c\.|tbsp|tablespoons?|tsp|teaspoons?|oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|l|liters?|cloves?|cans?|packages?|pinch|bunch|slices?|large|medium|small)\b\.?)?)\s*(?:of\s+)?(.+)$/i);
  if (m && m[2]) return { quantity: m[1].trim(), name: m[2].replace(/,.*$/, '').trim() };
  return { name: line.replace(/,.*$/, '').trim(), quantity: null };
}

export default async function mealRoutes(app: FastifyInstance) {
  app.get('/api/recipes', async (req) => {
    requireLevel(req, 'view');
    return (db().prepare('SELECT * FROM recipes ORDER BY favorite DESC, title').all() as RecipeRow[]).map(shape);
  });
  app.get('/api/recipes/:id', async (req) => {
    requireLevel(req, 'view');
    const { id } = parse(idParam, req.params);
    const r = db().prepare('SELECT * FROM recipes WHERE id = ?').get(id) as RecipeRow | undefined;
    if (!r) throw new HttpError(404, 'Recipe not found');
    return shape(r);
  });
  app.post('/api/recipes', async (req) => {
    requireLevel(req, 'household');
    const b = parse(RecipeBody, req.body);
    const t = now();
    const r = db().prepare(`INSERT INTO recipes (title, description, ingredients, steps, prep_min, cook_min, servings, tags, source_url, favorite, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(b.title, b.description ?? null, JSON.stringify(b.ingredients), JSON.stringify(b.steps),
      b.prepMin ?? null, b.cookMin ?? null, b.servings ?? null, JSON.stringify(b.tags), b.sourceUrl ?? null, b.favorite ? 1 : 0, t, t);
    publish('recipes');
    return { id: Number(r.lastInsertRowid) };
  });
  app.put('/api/recipes/:id', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    const b = parse(RecipeBody, req.body);
    db().prepare(`UPDATE recipes SET title = ?, description = ?, ingredients = ?, steps = ?, prep_min = ?, cook_min = ?, servings = ?, tags = ?,
      source_url = ?, favorite = ?, updated_at = ? WHERE id = ?`).run(b.title, b.description ?? null, JSON.stringify(b.ingredients),
      JSON.stringify(b.steps), b.prepMin ?? null, b.cookMin ?? null, b.servings ?? null, JSON.stringify(b.tags), b.sourceUrl ?? null,
      b.favorite ? 1 : 0, now(), id);
    publish('recipes', 'meals');
    return { ok: true };
  });
  app.delete('/api/recipes/:id', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    db().prepare('DELETE FROM recipes WHERE id = ?').run(id);
    publish('recipes', 'meals');
    return { ok: true };
  });
  app.post('/api/recipes/import', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    requireLevel(req, 'household');
    const b = parse(z.object({ url: z.string().url().max(1000) }), req.body);
    const html = await fetchPublic(b.url);
    const r = extractRecipe(html);
    if (!r) throw new HttpError(422, 'No recipe information was found on that page');
    return { ...r, sourceUrl: b.url };
  });
  app.post('/api/recipes/:id/to-list', async (req) => {
    const a = requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ listId: z.number().int(), ingredients: z.array(z.string().max(200)).optional() }), req.body);
    const r = db().prepare('SELECT * FROM recipes WHERE id = ?').get(id) as RecipeRow | undefined;
    if (!r) throw new HttpError(404, 'Recipe not found');
    const lines = b.ingredients ?? j<string[]>(r.ingredients, []);
    db().transaction(() => { for (const l of lines) { const s = splitIngredient(l); app.addListItem(b.listId, s.name, s.quantity, null, a.memberId); } })();
    publish('lists');
    return { added: lines.length };
  });

  // ---------------- Meal plan ----------------
  const MealBody = z.object({ date: dateStr, slot: z.enum(['breakfast', 'lunch', 'dinner', 'snack']), recipeId: z.number().int().nullable().optional(),
    title: z.string().trim().max(200).optional(), notes: z.string().max(1000).nullable().optional() });

  app.get('/api/meals', async (req) => {
    requireLevel(req, 'view');
    const q = parse(z.object({ from: dateStr, to: dateStr }), req.query);
    return db().prepare(`SELECT m.*, r.prep_min, r.cook_min FROM meal_plan m LEFT JOIN recipes r ON r.id = m.recipe_id
      WHERE m.date >= ? AND m.date <= ? ORDER BY m.date, CASE m.slot WHEN 'breakfast' THEN 0 WHEN 'lunch' THEN 1 WHEN 'dinner' THEN 2 ELSE 3 END`).all(q.from, q.to);
  });
  app.get('/api/meals/history', async (req) => {
    requireLevel(req, 'view');
    return db().prepare(`SELECT title, recipe_id, COUNT(*) AS times, MAX(date) AS last FROM meal_plan GROUP BY lower(title) ORDER BY times DESC, last DESC LIMIT 40`).all();
  });
  app.post('/api/meals', async (req) => {
    requireLevel(req, 'household');
    const b = parse(MealBody, req.body);
    let title = b.title;
    if (b.recipeId) title ||= (db().prepare('SELECT title FROM recipes WHERE id = ?').pluck().get(b.recipeId) as string | undefined);
    if (!title) throw new HttpError(400, 'Give the meal a name or pick a recipe');
    const r = db().prepare('INSERT INTO meal_plan (date, slot, recipe_id, title, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(b.date, b.slot, b.recipeId ?? null, title, b.notes ?? null, now());
    publish('meals');
    return { id: Number(r.lastInsertRowid) };
  });
  app.put('/api/meals/:id', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    const b = parse(MealBody, req.body);
    db().prepare('UPDATE meal_plan SET date = ?, slot = ?, recipe_id = ?, title = COALESCE(?, title), notes = ? WHERE id = ?')
      .run(b.date, b.slot, b.recipeId ?? null, b.title || null, b.notes ?? null, id);
    publish('meals');
    return { ok: true };
  });
  app.delete('/api/meals/:id', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    db().prepare('DELETE FROM meal_plan WHERE id = ?').run(id);
    publish('meals');
    return { ok: true };
  });
  /** Re-use a previous week's plan. */
  app.post('/api/meals/copy', async (req) => {
    requireLevel(req, 'household');
    const b = parse(z.object({ fromStart: dateStr, toStart: dateStr, days: z.number().int().min(1).max(31).default(7) }), req.body);
    const rows = db().prepare('SELECT * FROM meal_plan WHERE date >= ? AND date < ?').all(b.fromStart, addDays(b.fromStart, b.days)) as
      { date: string; slot: string; recipe_id: number | null; title: string; notes: string | null }[];
    const shift = diffDays(b.toStart, b.fromStart);
    const ins = db().prepare('INSERT INTO meal_plan (date, slot, recipe_id, title, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    db().transaction(() => { for (const r of rows) ins.run(addDays(r.date, shift), r.slot, r.recipe_id, r.title, r.notes, now()); })();
    publish('meals');
    return { copied: rows.length };
  });
  /** Add every recipe ingredient for a date range to a shopping list. */
  app.post('/api/meals/to-list', async (req) => {
    const a = requireLevel(req, 'household');
    const b = parse(z.object({ from: dateStr, to: dateStr, listId: z.number().int() }), req.body);
    const recipes = db().prepare(`SELECT r.ingredients FROM meal_plan m JOIN recipes r ON r.id = m.recipe_id WHERE m.date >= ? AND m.date <= ?`)
      .all(b.from, b.to) as { ingredients: string }[];
    let n = 0;
    db().transaction(() => {
      for (const r of recipes) for (const l of j<string[]>(r.ingredients, [])) { const s = splitIngredient(l); app.addListItem(b.listId, s.name, s.quantity, null, a.memberId); n++; }
    })();
    publish('lists');
    return { added: n };
  });
}
