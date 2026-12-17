// POST /api/submit  { site, form, subject?, fields: {...}, file?: { name, type, data(base64) } }
// Body may be sent as text/plain (no CORS preflight) or application/json.
import { readFileSync } from 'node:fs';
import { prepare, sendResend, FormError } from '../lib/core.js';

const clients = JSON.parse(readFileSync(new URL('../clients.json', import.meta.url), 'utf8'));
export const config = { api: { bodyParser: false } };

async function readBody(req) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 4.4 * 1024 * 1024) throw new FormError(413, 'too large'); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw new FormError(400, 'bad JSON'); }
}

export default async function handler(req, res) {
  const origin = req.headers.origin || '';
  const allowed = Object.entries(clients).some(([k, c]) => !k.startsWith('_') && c.origins.includes(origin));
  if (allowed) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  try {
    const msg = prepare(await readBody(req), origin, clients);
    if (msg.spam) return res.status(200).json({ ok: true });
    if (!process.env.RESEND_API_KEY) throw new FormError(500, 'email not configured');
    await sendResend(msg, { apiKey: process.env.RESEND_API_KEY, from: process.env.FROM_EMAIL || 'JMS Forms <forms@jmsonline.co.nz>' });
    return res.status(200).json({ ok: true });
  } catch (e) {
    const status = e instanceof FormError ? e.status : 500;
    console.error('submit failed', status, e.message);
    return res.status(status).json({ ok: false, error: status >= 500 ? 'could not send' : e.message });
  }
}
