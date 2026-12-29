// Sends the e-mails that wait in the table "mails". Anybody may call it: the caller chooses nothing, and what was sent is never sent again.
// The website calls it after a change, server/worker.mjs once a day (that also writes the reminders).
// deno-lint-ignore-file no-explicit-any
import { deliver } from './smtp.js'; import { write } from './texts.js';
const env = (k: string) => Deno.env.get(k) || '', url = env('SUPABASE_URL');
const first = (json?: string) => { try { return Object.values(JSON.parse(json || '{}'))[0] as string | undefined; } catch { return undefined; } }, key = first(env('SUPABASE_SECRET_KEYS')) || env('SUPABASE_SERVICE_ROLE_KEY');
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS' };
const rpc = async (name: string, body: unknown = {}) => { const r = await fetch(`${url}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: key, ...(key.startsWith('sb_') ? {} : { authorization: `Bearer ${key}` }), 'content-type': 'application/json' }, body: JSON.stringify(body) }), t = await r.text(); if (!r.ok) throw new Error(`${name}: ${r.status} ${t}`); return t ? JSON.parse(t) : null; };
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  let good = true;
  if (req.method === 'POST' && env('MAIL_USER') && env('MAIL_PASS')) try {
    await rpc('queue_reminders'); const wait: any[] = await rpc('take_mails'), left = new Set(wait.map(m => m.id));
    if (wait.length) {
      let conn: any, clock: any;
      try {
        await Promise.race([(async () => { conn = await Deno.connectTls({ hostname: env('MAIL_HOST'), port: Number(env('MAIL_PORT')) }); await deliver(conn, { user: env('MAIL_USER'), pass: env('MAIL_PASS'), from: env('MAIL_FROM') }, wait.map(m => ({ id: m.id, to: m.mail, ...write(m, env('MAIL_SITE'), env('MAIL_ADMIN')) })), async (m: any, error: string | null) => { left.delete(m.id); if (error) good = false; await rpc('done_mail', { id: m.id, error }); }); })(),
          new Promise((_, no) => { clock = setTimeout(() => no(new Error('The mail server is too slow.')), 60000); })]);
      } catch (e) { good = false; console.error((e as Error).message); for (const id of left) await rpc('done_mail', { id, error: (e as Error).message }); }
      finally { clearTimeout(clock); try { conn?.close(); } catch { /* closed already */ } }
    }
  } catch (e) { good = false; console.error((e as Error).message); }
  return new Response(JSON.stringify({ ok: good }), { headers: { ...cors, 'content-type': 'application/json' } });
});
