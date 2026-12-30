# Logitrade website

Marketing site for Logitrade, a distribution and logistics company in Moldova.
Built with [Astro](https://astro.build) as a fully static site (no server needed).

## Getting started

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # type-checks, then writes the static site to dist/
npm run preview  # serves dist/ locally
```

## Languages

The site is built in Romanian (default, served at `/`), English (`/en/...`) and Russian (`/ru/...`).

- All copy lives in `src/i18n/ro.ts`, `en.ts` and `ru.ts`. They share one type, so a missing key fails the build.
- Shared company details (address, phone, emails, social links) are in `src/i18n/index.ts`.
- Every page is in `src/pages/[...lang]/` and is generated once per language.

## Pages

| Route | Purpose |
| --- | --- |
| `/` | Home: hero, services, key figures, partners, call to action |
| `/services` | Distribution, storage and merchandising, each with an anchor |
| `/about` | Story, mission, vision, values, figures, partners |
| `/partners` | For producers and importers: benefits, how it works, partnership request form |
| `/shops` | For shop owners: why order from Logitrade, agent-visit request form (phone is enough) |
| `/careers` | Job openings and an application form with optional CV upload (PDF, Word or photo, up to 5 MB, sent as an email attachment) |
| `/contact` | Office details, contact form, map |
| `/thanks` | Thank-you page (the forms now show their thank-you box in place; kept for old links) |
| `/privacy` | Privacy and cookies |
| `/404.html` | Page not found (Romanian); `/en/...` and `/ru/...` misses go to `/en/not-found/` and `/ru/not-found/` |

## Before launch

- Replace the placeholder figures on the home page and the job openings with real ones.
- Have RO and RU copy reviewed by native speakers.

## Contact form

All forms (contact, producers, shop-owner and careers pages, `src/components/ContactForm.astro`)
are sent in the background to the shared form handler at `https://aventurine.tech/static-forms/`
(the `staticforms` app in the `django-websites` repository, see its `deploy/STATICFORMS.md`).
The handler checks Cloudflare Turnstile (the box is always visible above the send button),
ignores honeypot hits, limits how many messages one address can send, and emails the message
through the Google Workspace mail relay from `noreply@logitrade.md`, with Reply-To set to the
visitor and an optional CV attached. It then sends the visitor a short confirmation in their
language. The confirmation never repeats what they typed, so the form can't be used to send
text to someone else. After a message is sent, the fields are replaced by a thank-you box.

Nothing needs to be set in GitHub for the forms. The handler's address and the Turnstile site
key are in `ContactForm.astro` (both are public). The recipient, the sender and the hostnames
the form may be shown on are in the handler's `staticforms/sites.py`, under `logitrade.md`.
The Turnstile widget must list `logitrade.md` and `www.logitrade.md` among its hostnames.

## Job vacancies and site texts

Vacancies on /careers live in `src/content/jobs/`, one JSON file each, and are edited in
[Pages CMS](https://app.pagescms.org) using the config in `.pages.yml`. Sign in with GitHub,
open this repository and choose "Job vacancies". Each save commits to `main`, which redeploys
the site in about two minutes. Untick "Shown on the site" to hide a vacancy without deleting it.
Only the Romanian title is required; empty English or Russian fields show the Romanian text.
Staff without a GitHub account can be invited by email under Settings → Collaborators.
When no vacancy is shown, the page says so and the form still takes open applications.

The same editor also covers site texts in `src/content/site/`: the home figures
(`home-stats.json`), the benefit cards on the producers and shops pages, and the contact
details (`contact.json`: email, an optional phone that appears only when filled, and the
address). The contact email shown on the site is separate from where form messages go,
which the form handler's settings control.

## Search engines and link previews

- `/sitemap.xml` and `/robots.txt` are generated from `routes` in `src/i18n/index.ts`.
  Add new indexable pages there. The thank-you and not-found pages are `noindex`.
- Every page carries company data for Google (schema.org `Organization`) and
  canonical/hreflang links for its three languages.
- Link previews use `public/og/{ro,en,ru}.png` (1200x630), and Google uses
  `public/logo.png` and the PNG/ICO favicons. Regenerate them after a logo or map
  change with `node scripts/og-images.mjs` (needs Playwright with Chromium), then
  `python3 scripts/favicon-ico.py` (needs Pillow).

## Visitor statistics

Cloudflare Web Analytics is free and sets no cookies. To turn it on, add the site
in the Cloudflare dashboard under Analytics & Logs > Web Analytics, copy the token
from the JS snippet it shows, and save it as the GitHub Actions variable
`CF_ANALYTICS_TOKEN`. The next "Deploy to GitHub Pages" run adds the beacon.

## Uptime check

`.github/workflows/uptime.yml` runs every hour on `main` and checks that the site
and the sitemap answer. The form handler is not checked: Cloudflare's bot protection
in front of it blocks requests from GitHub's servers. A failed run makes GitHub email the
repository owner, as long as Actions notifications are on in GitHub's
Settings > Notifications. GitHub pauses scheduled workflows after 60 days with
no commits, and you can re-enable it from the Actions tab.
