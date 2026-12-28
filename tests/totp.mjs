// The code an authenticator app shows for this key (RFC 6238), so the tests can use the second step like a phone.
import { createHmac } from 'node:crypto';
export function totp(secret, at = Date.now()) {
  const bits = [...secret.replace(/=+$/, '')].map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join(''), key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(Math.floor(at / 30000))); const h = createHmac('sha1', key).update(n).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
