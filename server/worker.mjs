// Cloudflare Worker: the website itself is served as static files (dist-web). This code only runs once a day:
// it asks the database for a sign of life, because a free Supabase project pauses after a week without use.
export default {
  async scheduled(_event, env) {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/ping`, { method: 'POST', headers: { apikey: env.SUPABASE_KEY, 'content-type': 'application/json' }, body: '{}' });
    console.log('ping', r.status);
  },
};
