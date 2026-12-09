/**
 * Calls a database function through PostgREST with the service-role key. The
 * key and URL are injected by the Edge Runtime; they never leave the server.
 */
export async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing');
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    // Only the error code: a Postgres error message can quote row values, and
    // report text must never reach the logs.
    const code = await res.json().then((e) => e?.code, () => null);
    throw new Error(`rpc ${name} failed: HTTP ${res.status} code ${code ?? 'unknown'}`);
  }
  return await res.json() as T;
}
