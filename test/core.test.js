import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepare, recipients, sendResend, JMS_EMAIL, FormError } from '../lib/core.js';

const clients = {
  demo1: { name: 'Demo One', origins: ['https://demo1.nz'], stage: 'demo', client_email: '', forms: { contact: { label: 'Enquiry' } } },
  demo2: { name: 'Demo Two', origins: ['https://demo2.nz'], stage: 'demo', client_email: 'owner@demo2.nz', forms: { apply: { label: 'Job application', allow_file: true } } },
  live1: { name: 'Live One', origins: ['https://live1.nz'], stage: 'live', client_email: 'boss@live1.nz', forms: { contact: { label: 'Enquiry' } } },
};

test('stages route to the right people', () => {
  assert.deepEqual(recipients(clients.demo1), { to: [JMS_EMAIL], cc: [] });
  assert.deepEqual(recipients(clients.demo2), { to: ['owner@demo2.nz'], cc: [JMS_EMAIL] });
  assert.deepEqual(recipients(clients.live1), { to: ['boss@live1.nz'], cc: [] });
  assert.throws(() => recipients({ stage: 'live', client_email: '' }), FormError);
});

test('builds a contact email', () => {
  const m = prepare({ site: 'live1', form: 'contact', fields: { name: 'Jo', email: 'jo@x.nz', message: '<b>hi</b>', roles: ['a', 'b'] } }, 'https://live1.nz', clients);
  assert.equal(m.subject, 'Enquiry - Jo (Live One)');
  assert.equal(m.replyTo, 'jo@x.nz');
  assert.ok(m.html.includes('&lt;b&gt;hi&lt;/b&gt;'));
  assert.ok(m.html.includes('a, b'));
  assert.ok(!m.html.includes('Demo stage'));
});

test('rejects bad site, origin, form, empty', () => {
  assert.throws(() => prepare({ site: 'nope', form: 'contact', fields: { a: 1 } }, '', clients), /unknown site/);
  assert.throws(() => prepare({ site: 'live1', form: 'contact', fields: { a: 1 } }, 'https://evil.nz', clients), /origin/);
  assert.throws(() => prepare({ site: 'live1', form: 'apply', fields: { a: 1 } }, 'https://live1.nz', clients), /unknown form/);
  assert.throws(() => prepare({ site: 'live1', form: 'contact', fields: {} }, 'https://live1.nz', clients), /empty/);
});

test('honeypot is dropped quietly', () => {
  assert.deepEqual(prepare({ site: 'live1', form: 'contact', fields: { name: 'x', _honey: 'bot' } }, 'https://live1.nz', clients), { spam: true });
});

test('files: allowed form, type and size', () => {
  const data = Buffer.from('%PDF-1.4 test').toString('base64');
  const m = prepare({ site: 'demo2', form: 'apply', fields: { name: 'Sam' }, file: { name: 'cv.pdf', type: 'application/pdf', data } }, 'https://demo2.nz', clients);
  assert.equal(m.file.filename, 'cv.pdf');
  assert.ok(m.html.includes('Demo stage'));
  assert.throws(() => prepare({ site: 'live1', form: 'contact', fields: { n: 1 }, file: { name: 'x.pdf', type: 'application/pdf', data } }, 'https://live1.nz', clients), /does not take files/);
  assert.throws(() => prepare({ site: 'demo2', form: 'apply', fields: { n: 1 }, file: { name: 'x.exe', type: 'application/x-msdownload', data } }, 'https://demo2.nz', clients), /type/);
  const big = Buffer.alloc(3 * 1024 * 1024 + 10).toString('base64');
  assert.throws(() => prepare({ site: 'demo2', form: 'apply', fields: { n: 1 }, file: { name: 'b.pdf', type: 'application/pdf', data: big } }, 'https://demo2.nz', clients), /too large/);
});

test('sendResend posts the right payload', async () => {
  let seen;
  const fetchFn = async (url, opts) => { seen = { url, ...opts, body: JSON.parse(opts.body) }; return { ok: true, json: async () => ({ id: '1' }) }; };
  const m = prepare({ site: 'demo2', form: 'apply', fields: { name: 'Sam', email: 's@x.nz' }, file: { name: 'cv.pdf', type: 'application/pdf', data: 'QUJD' } }, 'https://demo2.nz', clients);
  await sendResend(m, { apiKey: 'k', from: 'F <f@x.nz>', fetchFn });
  assert.equal(seen.url, 'https://api.resend.com/emails');
  assert.deepEqual(seen.body.to, ['owner@demo2.nz']);
  assert.deepEqual(seen.body.cc, [JMS_EMAIL]);
  assert.equal(seen.body.reply_to, 's@x.nz');
  assert.equal(seen.body.attachments[0].filename, 'cv.pdf');
});

test('real clients.json is valid', async () => {
  const { readFileSync } = await import('node:fs');
  const all = JSON.parse(readFileSync(new URL('../clients.json', import.meta.url)));
  for (const [k, c] of Object.entries(all)) {
    if (k.startsWith('_')) continue;
    assert.ok(c.name && c.origins.length && c.forms && ['demo', 'live'].includes(c.stage), k);
    recipients(c);
  }
});
