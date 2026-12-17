// JMS Forms core: validate a submission, decide recipients, build and send the email.
// Pure apart from send(), which is injected so tests can run without the network.

export const JMS_EMAIL = 'hello@jmsonline.co.nz';
export const MAX_FILE_BYTES = 3 * 1024 * 1024;        // Vercel caps a request body at 4.5 MB; base64 adds a third
export const FILE_TYPES = /^(application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|image\/(jpeg|png|heic|heif|webp))$/i;
const MAX_FIELDS = 40, MAX_VALUE = 4000;

export class FormError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

/** Who gets the email, by the client's stage. */
export function recipients(client) {
  const own = String(client.client_email || '').trim();
  if (client.stage === 'live') {
    if (!own) throw new FormError(500, 'live client has no client_email');
    return { to: [own], cc: [] };
  }
  return own ? { to: [own], cc: [JMS_EMAIL] } : { to: [JMS_EMAIL], cc: [] };   // demo
}

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nice = (k) => k.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const clean = (v) => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, MAX_VALUE);

/** Check a parsed submission against the clients list. Returns everything needed to send. */
export function prepare(body, origin, clients) {
  if (!body || typeof body !== 'object') throw new FormError(400, 'bad request');
  const client = clients[body.site];
  if (!client || body.site.startsWith('_')) throw new FormError(404, 'unknown site');
  if (origin && !client.origins.includes(origin) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
    throw new FormError(403, 'origin not allowed');
  const form = client.forms[body.form];
  if (!form) throw new FormError(404, 'unknown form');

  const raw = body.fields && typeof body.fields === 'object' ? body.fields : {};
  if (raw._honey) return { spam: true };
  const fields = Object.entries(raw).filter(([k]) => !k.startsWith('_')).slice(0, MAX_FIELDS)
    .map(([k, v]) => [clean(k).slice(0, 60), Array.isArray(v) ? v.map(clean).join(', ') : clean(v)])
    .filter(([, v]) => v);
  if (!fields.length) throw new FormError(400, 'empty form');

  let file = null;
  if (body.file && body.file.data) {
    if (!form.allow_file) throw new FormError(400, 'this form does not take files');
    const type = String(body.file.type || '');
    if (!FILE_TYPES.test(type)) throw new FormError(400, 'file type not allowed');
    const bytes = Buffer.byteLength(String(body.file.data), 'base64');
    if (bytes > MAX_FILE_BYTES) throw new FormError(413, 'file too large');
    const name = clean(body.file.name).replace(/[^\w.\- ()]/g, '_').slice(0, 100) || 'attachment';
    file = { filename: name, content: String(body.file.data), bytes };
  }

  const get = (k) => (fields.find(([n]) => n.toLowerCase() === k) || [])[1] || '';
  const email = get('email');
  const who = get('business') || get('name') || email || 'website visitor';
  const subject = clean(body.subject || `${form.label} - ${who}`).slice(0, 150) + ` (${client.name})`;
  const { to, cc } = recipients(client);
  const html = emailHtml(client, form, fields, file);
  return { to, cc, subject, html, replyTo: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined, file, demo: client.stage !== 'live' };
}

export function emailHtml(client, form, fields, file) {
  const rows = fields.map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#555;vertical-align:top;white-space:nowrap"><b>${esc(nice(k))}</b></td><td style="padding:6px 0;white-space:pre-wrap">${esc(v)}</td></tr>`).join('');
  const att = file ? `<p style="color:#555">Attached: ${esc(file.filename)} (${Math.ceil(file.bytes / 1024)} KB)</p>` : '';
  const demo = client.stage === 'live' ? '' : `<p style="color:#a15c00;font-size:12px">Demo stage: sent by JMS Online while ${esc(client.name)}'s website is being set up.</p>`;
  return `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222"><h2 style="font-size:17px;margin:0 0 12px">${esc(form.label)} from the ${esc(client.name)} website</h2><table style="border-collapse:collapse">${rows}</table>${att}<p style="color:#888;font-size:12px">Reply to this email to answer the sender directly.</p>${demo}</div>`;
}

/** Send through Resend's HTTP API. */
export async function sendResend(msg, { apiKey, from, fetchFn = fetch }) {
  const payload = { from, to: msg.to, subject: msg.subject, html: msg.html };
  if (msg.cc.length) payload.cc = msg.cc;
  if (msg.replyTo) payload.reply_to = msg.replyTo;
  if (msg.file) payload.attachments = [{ filename: msg.file.filename, content: msg.file.content }];
  const r = await fetchFn('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  if (!r.ok) throw new FormError(502, `email failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
