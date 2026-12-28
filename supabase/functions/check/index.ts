// Runs the automatic checks for a handed-in program and stores the result.
// POST { submission: "<id>" } with the sign-in token of the student or the teacher.
// If this function is not reachable, nothing is lost: the review page of the teacher calculates the same points.
// deno-lint-ignore-file no-explicit-any
import { App, VERSION } from './engine.js';

const url = Deno.env.get('SUPABASE_URL')!;
const first = (json?: string) => { try { return Object.values(JSON.parse(json || '{}'))[0] as string | undefined; } catch { return undefined; } };
const service = first(Deno.env.get('SUPABASE_SECRET_KEYS')) || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const anon = first(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')) || Deno.env.get('SUPABASE_ANON_KEY')!;
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS' };
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });
const rest = (path: string, key: string, token: string | null, init: RequestInit = {}) => fetch(`${url}/rest/v1/${path}`, { ...init,
  headers: { apikey: key, ...(token ? { authorization: `Bearer ${token}` } : key.startsWith('sb_') ? {} : { authorization: `Bearer ${key}` }), 'content-type': 'application/json', ...(init.headers || {}) } });

// One calculation after the other: the time limit counts real time, so programs calculated side by side would steal time from each other.
let queue: Promise<unknown> = Promise.resolve(), waiting = 0;
const inTurn = (job: () => Promise<any>) => { waiting++; const p = queue.then(job).finally(() => { waiting--; }); queue = p.catch(() => {}); return p; };
const slowRuns = new Map<string, number>();   // a program that is always too slow must not block the others again and again; the review of the teacher calculates it
const busy = () => answer({ error: 'Many programs at the same time. Try again.' }, 503);   // the website tries again

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  try {
    const { submission } = await req.json().catch(() => ({})), token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!/^[0-9a-f-]{36}$/.test(submission || '') || !token) return answer({ error: 'Not a valid request.' }, 400);
    // the database decides with the token of the caller whether this person may see the program
    const seen = await rest(`submissions?id=eq.${submission}&select=id`, anon, token);
    if (!(seen.ok && (await seen.json()).length)) return answer({ error: 'This program does not exist.' }, 404);
    const teacher = await rest(`rpc/teaches_submission`, anon, token, { method: 'POST', body: JSON.stringify({ s: submission }) }).then(r => r.ok && r.json()) === true;
    const [s] = await (await rest(`submissions?id=eq.${submission}&select=work,results(points,max,report),assignments(kind,definition)`, service, null)).json();
    const show = (x: any) => answer(teacher || s.assignments.kind === 'task' ? { points: x.points, max: x.max, report: x.report } : { ok: true });   // points of a test come from the teacher
    const done = Array.isArray(s.results) ? s.results[0] : s.results;
    if (done) return show(done);
    if (waiting >= 4 || (slowRuns.get(submission) || 0) >= 8) return busy();
    let r: any, slow = false;
    try { r = await inTurn(async () => { const t = performance.now(), x = await App.Check.evaluate(App, s.assignments.definition, s.work, { ms: 1200 }); slow = performance.now() - t > 1100; return x; }); }
    catch (e) { r = { points: 0, max: s.assignments.definition.checks.reduce((a: number, c: any) => a + c.points, 0), checks: [], error: String((e as Error).message).slice(0, 300) }; }
    if (slow) { if (slowRuns.size > 2000) slowRuns.clear(); slowRuns.set(submission, (slowRuns.get(submission) || 0) + 1); return busy(); }   // never store a result that only ran out of time; the review of the teacher has more time
    const row = { submission_id: submission, points: r.points, max: r.max, report: { checks: r.checks, error: r.error || null, time: r.time ?? null }, engine_version: VERSION };
    const w = await rest('results?on_conflict=submission_id', service, null, { method: 'POST', body: JSON.stringify(row), headers: { prefer: 'resolution=ignore-duplicates,return=minimal' } });
    if (!w.ok) throw new Error(await w.text());
    return show(row);
  } catch (e) { console.error(e); return answer({ error: 'The check did not work. Your program is safe.' }, 500); }
});
