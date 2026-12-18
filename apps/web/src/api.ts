export async function api<T = any>(path: string, opts: { method?: string; body?: any } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, { method: opts.method || 'GET', credentials: 'include', headers, body });
  let data: any = null;
  try { data = await res.json(); } catch { /* noop */ }
  if (!res.ok) {
    const err: any = new Error(data?.message || data?.error || `Error ${res.status}`);
    err.status = res.status;
    err.code = data?.error;
    throw err;
  }
  return data as T;
}
