// Sends messages over one connection to a mail server (SMTP with TLS). conn = { read(buffer) -> count or null, write(bytes) -> count }.
const enc = new TextEncoder(), dec = new TextDecoder();
export const b64 = s => { let r = ''; for (const c of enc.encode(s)) r += String.fromCharCode(c); return btoa(r); };
const clean = s => String(s).replace(/[\r\n]+/g, ' ').trim(), ADDRESS = /^[\x21-\x3b\x3d\x3f-\x7e]+@[\x21-\x3b\x3d\x3f-\x7e]+$/;
const word = s => clean(s).match(/[\s\S]{1,15}/gu).map(x => `=?UTF-8?B?${b64(x)}?=`).join('\r\n ');      // short pieces, no line over 76
export function letter({ from, to, subject, text, id, date = new Date() }) {
  if (![from, to].every(a => ADDRESS.test(a))) throw new Error('Not an address.');
  return [`From: RoboDisce <${from}>`, `To: <${to}>`, `Subject: ${word(subject)}`, `Date: ${date.toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${id}@robodisce>`, 'Auto-Submitted: auto-generated', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
    ...b64(text.replace(/\r?\n/g, '\r\n')).match(/.{1,76}/g)].join('\r\n') + '\r\n.\r\n';
}
// done(message, error or null) after each message
export async function deliver(conn, { user, pass, from }, list, done) {
  let got = ''; const buf = new Uint8Array(4096);
  const reply = async ok => { let m; while (!(m = /^(?:\d{3}-[^\n]*\n)*(\d{3})(?: [^\n]*)?\r?\n/.exec(got))) { const n = await conn.read(buf); if (!n) throw new Error('The mail server closed the connection.'); got += dec.decode(buf.subarray(0, n)); } got = got.slice(m[0].length); if (m[1][0] !== ok) throw new Error('Mail server: ' + clean(m[0]).slice(0, 200)); };
  const put = async s => { let b = enc.encode(s); while (b.length) b = b.subarray(await conn.write(b)); }, say = async (s, ok = '2') => { await put(s + '\r\n'); await reply(ok); };
  await reply('2'); await say('EHLO robodisce'); await say('AUTH PLAIN ' + b64(`\0${user}\0${pass}`));
  for (const m of list) {
    let bad = null; try { const l = letter({ ...m, from }); await say(`MAIL FROM:<${from}>`); await say(`RCPT TO:<${m.to}>`); await say('DATA', '3'); await put(l); await reply('2'); } catch (e) { bad = e.message; if (/closed/.test(bad)) { await done(m, bad); throw e; } await say('RSET'); }
    await done(m, bad);
  }
  await say('QUIT').catch(() => {});
}
