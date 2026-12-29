// Cloudflare Worker: the website itself is served as static files (dist-web). This code runs once a day:
// it asks the database for a sign of life, because a free Supabase project pauses after a week without use.
// It also answers for addresses that do not exist.
export default {
  fetch: () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' } }),
  async scheduled(_event, env) {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/ping`, { method: 'POST', headers: { apikey: env.SUPABASE_KEY, 'content-type': 'application/json' }, body: '{}' });
    const m = await fetch(`${env.SUPABASE_URL}/functions/v1/mail`, { method: 'POST', headers: { apikey: env.SUPABASE_KEY } });      // reminders, and e-mails that did not go out
    console.log('ping', r.status, 'mail', m.status);
  },
};
