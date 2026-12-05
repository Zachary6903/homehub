export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

type Listener = (e: ApiError) => void;
const authListeners = new Set<Listener>();
export const onAuthError = (fn: Listener) => { authListeners.add(fn); return () => { authListeners.delete(fn); }; };

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, credentials: 'same-origin', headers: { 'x-homehub': '1' } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)['Content-Type'] = 'application/json';
  }
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiError(0, 'You appear to be offline. Changes could not be saved.', 'offline');
  }
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const d = data as { error?: string; code?: string } | null;
    const err = new ApiError(res.status, d?.error ?? `Request failed (${res.status})`, d?.code);
    if (res.status === 401 || (res.status === 403 && d?.code === 'elevation_required')) authListeners.forEach((l) => l(err));
    throw err;
  }
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T = { ok: boolean }>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T = { ok: boolean }>(url: string, body?: unknown) => request<T>('PUT', url, body ?? {}),
  del: <T = { ok: boolean }>(url: string) => request<T>('DELETE', url),
  upload: <T>(url: string, form: FormData) => request<T>('POST', url, form),
};

export const qs = (o: Record<string, string | number | boolean | undefined | null>) =>
  Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
