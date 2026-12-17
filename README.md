# JMS Forms

One form service for every JMS Online client website. A form on a client site posts to
`/api/submit`; the service emails it to the right people through Resend. Nothing is stored.

## Who gets the email

| Stage in `clients.json` | To | CC |
| --- | --- | --- |
| `demo`, no `client_email` yet | hello@jmsonline.co.nz | none |
| `demo`, `client_email` set | the client | hello@jmsonline.co.nz |
| `live` | the client | none |

Replies go straight to the person who filled in the form (their email is the Reply-To).

## Add a client (part of building their site)

1. Add an entry to `clients.json`: key (e.g. `smithplumbing`), `name`, `origins` (their site's
   addresses, with and without www), `stage: "demo"`, `client_email: ""`, and their `forms`
   (`label`, plus `allow_file: true` for forms that take a CV or photo).
2. On their site, add the script and mark the form:
   ```html
   <script src="https://jms-forms.vercel.app/forms.js" data-site="smithplumbing" defer></script>
   <form data-jms-form="contact" data-ok="Thanks, we'll be in touch.">
     ... fields with name="..." ...
     <input name="_honey" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px">
     <button type="submit">Send</button>
     <div class="sent" role="status" tabindex="-1"></div>
   </form>
   ```
   Sites with their own form code call `JMSForms.send(formName, fields, file, subject)` instead.
3. Push. First test submission goes to hello@ only.
4. When the client gives their email, set `client_email` (they now get it, hello@ is CC'd).
5. At go-live set `stage: "live"`.

## Limits

- Files: PDF, Word, JPG, PNG, HEIC, WEBP; 3 MB (Vercel caps a request at 4.5 MB).
- Up to 40 fields, 4,000 characters each. `_honey` filled in = bot, dropped quietly.
- Only the origins listed for a client can post for that client.

## Setup (once)

Vercel project `jms-forms` (EC Traffic Pro team), environment variables:

- `RESEND_API_KEY`: from resend.com (account hello@jmsonline.co.nz).
- `FROM_EMAIL`: `JMS Forms <forms@jmsonline.co.nz>` once jmsonline.co.nz is verified in Resend.
  Until then use `JMS Forms <onboarding@resend.dev>`; Resend then only delivers to hello@
  (fine for demo-stage tests).

Check: `/api/health` shows `{"ok":true,"email":true}` when the key is set.

`npm test` runs the checks (no network). Commit as
`japari2276 <35051411+japari2276@users.noreply.github.com>` or Vercel blocks the deploy.
