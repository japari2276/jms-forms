/* JMS Forms drop-in. Add to any client site:
 *   <script src="https://jms-forms.vercel.app/forms.js" data-site="clientkey" defer></script>
 *   <form data-jms-form="contact"> ... <input name="_honey" hidden> ... <div class="sent" role="status" tabindex="-1"></div> </form>
 * Optional on the form: data-ok="thank-you text", data-fail="error text".
 * Checkbox groups with the same name are joined with commas. One file input per form (if the form allows files).
 * Sites with their own form code can call window.JMSForms.send(formName, fields, file, subject).
 */
(() => {
  const me = document.currentScript;
  const SITE = me?.dataset.site || '';
  const ENDPOINT = new URL('/api/submit', me?.src || location.href).href;
  const MAX = 3 * 1024 * 1024;

  const readFile = (file) => new Promise((ok, bad) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result).split(',')[1]);
    fr.onerror = () => bad(fr.error);
    fr.readAsDataURL(file);
  });

  async function send(form, fields, file, subject) {
    const body = { site: SITE, form, fields, subject };
    if (file) {
      if (file.size > MAX) throw Object.assign(new Error('file too large'), { code: 'size' });
      body.file = { name: file.name, type: file.type || 'application/octet-stream', data: await readFile(file) };
    }
    // text/plain keeps it a "simple" request (no CORS preflight)
    const r = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || r.status);
    return j;
  }

  function fieldsOf(f) {
    const out = {};
    for (const [k, v] of new FormData(f).entries()) {
      if (v instanceof File) continue;
      out[k] = k in out ? [].concat(out[k], v) : v;
    }
    return out;
  }

  function wire(f) {
    const box = f.querySelector('.sent'), btn = f.querySelector('[type=submit]');
    const say = (msg, ok) => { if (!box) return alert(msg); box.textContent = msg; box.dataset.ok = ok ? '1' : '0'; box.classList.add('show'); box.focus?.(); };
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!f.reportValidity()) return;
      const fields = fieldsOf(f);
      if (fields._honey) return;
      const file = f.querySelector('input[type=file]')?.files?.[0];
      const label = btn?.innerHTML; if (btn) { btn.disabled = true; btn.textContent = 'Sending...'; }
      try {
        await send(f.dataset.jmsForm, fields, file);
        f.reset();
        say(f.dataset.ok || 'Thank you, your details have been sent. We will be in touch shortly.', true);
      } catch (err) {
        say(err.code === 'size' ? 'That file is over 3 MB. Please send a smaller one.' : (f.dataset.fail || 'Sorry, the form could not be sent just now. Please try again or contact us directly.'), false);
      } finally { if (btn) { btn.disabled = false; btn.innerHTML = label; } }
    });
  }

  window.JMSForms = { send, MAX_FILE_BYTES: MAX };
  const init = () => document.querySelectorAll('form[data-jms-form]').forEach(wire);
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', init) : init();
})();
