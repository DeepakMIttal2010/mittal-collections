# CS Geetika Mittal site (module)

Individual professional profile of CS Geetika Mittal, Associate Member of ICSI (ACS). No Certificate of Practice yet.
Hosted at `/cs-geetika-mittal` inside the shop app for now; built to be lifted out later.

## Rules (owner decision)
- Individual profile only. No "Company Secretary in Practice", "Practising CS", firm or proprietor wording.
- Practice services stay off (`PRACTICE_SERVICES_ENABLED = false` in `content.js`) until COP and ICSI formalities are done.
  When flipping it, also update `buildCsGeetikaMeta` in `client/api/render.js` (it 301s `/services` to About) and the sitemap.
- Contact page shows plain email/phone/WhatsApp links and city only (no residential address, no form, no booking). Contact details are public by owner decision.
- Never invent membership number, contact details, qualifications or experience. Blank fields are hidden.
- Verify the name / designation wording with ICSI before public launch.

## Where the pieces are
- `content.js` all copy; `CsSeo.jsx` head tags (client side); `index.jsx` routes (single hook in `routes/AppRoutes.jsx`).
- `client/api/render.js` `CS_GEETIKA_COPY` + `buildCsGeetikaMeta`: head tags for non-JS bots (WhatsApp, Facebook, LinkedIn).
  Hand-kept mirror of `content.js`; `scripts/render-cs-geetika.test.mjs` fails if they drift.
- `client/vercel.json`: two bot-gated rewrites. `client/public/cs-geetika/og.png`: link-preview image.
- `client/src/App.jsx`: shop widgets and visit tracking are hidden on this path.

## Not in the sitemap yet
Add `/cs-geetika-mittal` to the static route list in `client/api/sitemap.js` when the profile is ready for public indexing.

## Known coupling to remove when the site is separated (deferred on purpose)
- App-level shop providers still run on this path: `GET /api/settings`, guest wishlist fetch, `POST /api/cart/sync-guest`.
- `index.html` shell carries shop-level PWA tags (manifest, `apple-mobile-web-app-title`, theme colour).
- GA4 / Sentry are the shop's.

## HTML shell, branding and real 404s (technical, internal)
The site is hosted on another website's domain, so its HTML must not carry that website's identity.
- `scripts/build-cs-html.mjs` (build step) derives `dist/cs-geetika.html` from `dist/index.html`: CS icons, CS manifest,
  iOS title "CS Geetika Mittal", Google Fonts removed. Every rewrite must match exactly once or the build fails.
  The shop's Meta Pixel is removed too (owner decision 2026-12-28); the GA4 code is left byte-for-byte identical (tested).
  Links into this site from other pages must be full page loads (`reloadDocument`), or the Pixel already loaded there keeps reporting CS pages.
- `client/middleware.js`: for `/cs-geetika-mittal*` browsers get that shell; unknown URLs get a genuine HTTP 404 (with the shell,
  so `CsNotFound` renders); `/services` is a 301 to the home page; bots go to `/api/render` (vercel.json), which uses the same shell.
  Assets live at `/cs-geetika/` (singular) and are never intercepted.
- Assets: `client/public/cs-geetika/` (manifest with `display: "browser"`, 5 icons). Icon sources, font name and licence
  (Noto Serif Bold, SIL OFL 1.1) are in `icon-assets/`; keep them with the assets.
- The list of pages exists in three hand-kept places: `CS_KNOWN_PATHS` (content.js), `CS_PAGES` (middleware.js) and the
  routes in index.jsx; `scripts/cs-shell-middleware.test.mjs` fails if they drift. Adding a page = update all three.

### Rollback
1. Fastest (about a minute): Vercel dashboard, Deployments, promote the previous production deployment (Instant Rollback).
2. Kill switch: set `CS_SHELL_ENABLED = false` in BOTH `client/middleware.js` and `client/api/render.js` (a test requires them to
   match) and deploy. CS pages then behave exactly as before this change (plain SPA shell; the CS not-found page still renders,
   with HTTP 200 for browsers). This also brings the shop's Meta Pixel back on CS pages.
3. Git: revert the merge commit of this change and deploy.
No data or database changes are involved, so nothing needs restoring. After any rollback re-run the shop baseline comparison.

## Disclaimer and Useful Links pages
- `/cs-geetika-mittal/disclaimer` and `/cs-geetika-mittal/links`; footer links on every CS page.
- Wording and the 19-link list live in `legalContent.js` (owner/reviewer-approved; edit only with approval). `client/api/render.js`
  keeps a hand copy for bots; `scripts/cs-legal-pages.test.mjs` asserts the exact wording and list and fails if the copies drift.
- Rules enforced by tests: no contact email / phone on these two pages (their structured data is the minimal Person), no COP wording,
  no shop brand, no competitor links, homepage URLs only (no deep links), external links use `target="_blank" rel="noopener noreferrer"`,
  hostname shown under each link, no "Official" in link names, text links only.
- Not in the sitemap (separate decision). The links are not live-checked in CI (some government sites return 403 to bots);
  run a manual check after changing the list.
- Adding a page means updating `CS_KNOWN_PATHS` (content.js), `CS_PAGES` (middleware.js) and the routes in index.jsx (drift-tested).
