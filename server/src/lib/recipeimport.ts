/** Extract a schema.org Recipe from JSON-LD on a web page. */
export interface ImportedRecipe {
  title: string; description: string | null; ingredients: string[]; steps: string[];
  prepMin: number | null; cookMin: number | null; servings: number | null; image: string | null;
}

function isoMinutes(d: unknown): number | null {
  if (typeof d !== 'string') return null;
  const m = d.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  if (!m) return null;
  const v = (Number(m[1] ?? 0) * 1440) + (Number(m[2] ?? 0) * 60) + Number(m[3] ?? 0);
  return v || null;
}

const strip = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'")
  .replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

function findRecipe(node: unknown): Record<string, unknown> | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) { for (const n of node) { const r = findRecipe(n); if (r) return r; } return null; }
  const o = node as Record<string, unknown>;
  const t = o['@type'];
  if (t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe'))) return o;
  for (const k of ['@graph', 'mainEntity', 'itemListElement']) { const r = findRecipe(o[k]); if (r) return r; }
  return null;
}

function steps(v: unknown): string[] {
  if (!v) return [];
  if (typeof v === 'string') return v.split(/\n+/).map(strip).filter(Boolean);
  if (Array.isArray(v)) return v.flatMap((s) => {
    if (typeof s === 'string') return [strip(s)];
    const o = s as Record<string, unknown>;
    if (o['@type'] === 'HowToSection') return steps(o.itemListElement);
    return o.text ? [strip(String(o.text))] : [];
  }).filter(Boolean);
  return [];
}

export function extractRecipe(html: string): ImportedRecipe | null {
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    let data: unknown;
    try { data = JSON.parse(m[1].trim()); } catch { continue; }
    const r = findRecipe(data);
    if (!r) continue;
    const img = r.image;
    const image = typeof img === 'string' ? img : Array.isArray(img) ? (typeof img[0] === 'string' ? img[0] : (img[0] as { url?: string })?.url ?? null)
      : (img as { url?: string } | undefined)?.url ?? null;
    const yieldV = Array.isArray(r.recipeYield) ? r.recipeYield[0] : r.recipeYield;
    const servings = yieldV ? parseInt(String(yieldV), 10) || null : null;
    return {
      title: strip(String(r.name ?? 'Imported recipe')),
      description: r.description ? strip(String(r.description)).slice(0, 1000) : null,
      ingredients: Array.isArray(r.recipeIngredient) ? r.recipeIngredient.map((x) => strip(String(x))).filter(Boolean) : [],
      steps: steps(r.recipeInstructions),
      prepMin: isoMinutes(r.prepTime), cookMin: isoMinutes(r.cookTime), servings, image,
    };
  }
  return null;
}
