# Email Templates (build-time only)

This folder is a small, standalone Node workspace used only to compile the
Tier 2 caregiver alert email from MJML into static HTML. It is **not** part
of the Python API runtime or the `desktop/` Electron app — nothing here is
imported or executed at request time.

The compiled output (`../app/notifications/templates/tier2_alert.html`) is
committed to git, so the API and its Docker image never need Node installed.
Recompile only when editing `src/tier2-alert.mjml`.

## Usage

```bash
cd api/emails
npm ci
npm run build
```

This writes `api/app/notifications/templates/tier2_alert.html`. That file is
then loaded by `app/notifications/renderer.py` as a Jinja2 template at
request time — the `{{ display_name }}`, `{{ duration_weeks }}`,
`{{ signal_list }}`, and `{{ dashboard_url }}` placeholders in the `.mjml`
source pass through MJML compilation untouched (MJML only transforms its
own `<mj-*>` tags) and are filled in by Jinja2 when an alert is sent.

After recompiling, spot-check the compiled HTML to confirm
`{{ dashboard_url }}` still appears literally inside the button's `href`
attribute — that's the one place MJML's own attribute handling could, in
principle, mangle the quoting.
