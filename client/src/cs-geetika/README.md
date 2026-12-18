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
