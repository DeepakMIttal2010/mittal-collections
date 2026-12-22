# Accounting Services: domain-migration checklist

Status: reference only. Accounting Services is live inside the Mittal Collections site
(`/accounting-services`, `/hi/accounting-services`). Nothing here is a plan to move it. This lists
everything that would need attention if it ever moves to its own domain, so the move can be estimated
and done without surprises.

Reviewed against `origin/main` at `49d3a29e` (2026-12-22).

**Legend:** **SHARED** = also used by the shop or other sections, so a new site needs its own copy or an
agreed link back. **ACCOUNTING** = exists only for this service and can move as is.

## 1. What already moves cleanly

| Item | Where | Notes |
|---|---|---|
| ACCOUNTING | `client/src/accounting-services/` (`index.jsx`, `AccountingLayout.jsx`, `acc-theme.css`) | Own layout and theme. All CSS is scoped under `.acc-site`. System fonts only. |
| ACCOUNTING | `client/src/pages/AccountingServices.jsx`, `client/src/config/accountingServices.js` | One page component for both languages. The config also feeds the bot HTML. |
| ACCOUNTING | Tests: `client/scripts/accounting-services.test.mjs`, `accounting-layout.test.mjs` | Move with the code. |
| ACCOUNTING | `buildAcWhatsAppUrl`, `AC_WHATSAPP_MESSAGE` | Message text is Accounting's own. |

Accounting no longer imports the IT Services module. A test enforces this
(`accounting-services.test.mjs`, "does not depend on the IT Services module").

## 2. Routes and application configuration

| Dependency | Where | Shared? | Action on a move |
|---|---|---|---|
| Route registration | `client/src/routes/AppRoutes.jsx` (`{accountingServicesRoutes}`) | SHARED file, ACCOUNTING route | New app mounts the two routes at its own root (`/` and `/hi`). |
| Standalone-page flag | `client/src/App.jsx` (`isAccountingServicesPage`) hides the shop's WhatsApp button, BackToTop and CompareBar | SHARED file | Not needed in a new app. Remove from the shop app after the move. |
| Language path rules | `client/src/utils/hindiPath.js`, `client/src/utils/languageFromPath.js` (regexes list `accounting-services`) | SHARED files | New app needs its own path rules for `/` and `/hi`. Remove the entry from the shop afterwards. |
| Links into the section | `components/Footer/Footer.jsx`, `pages/business/BusinessHome.jsx` | SHARED files | Become external links to the new domain, with `rel` and tracking decisions. |
| Link back to the shop | `AccountingLayout.jsx` footer ("home furnishing store") and the page's "separate service" note | ACCOUNTING | Becomes an external link to `www.mittalcollections.com`. |

## 3. SEO: canonical, hreflang, sitemap, robots

| Dependency | Where | Shared? | Action on a move |
|---|---|---|---|
| Site URL constant | `client/src/utils/siteUrl.js`. Mirrored (not imported) in `client/api/render.js` and `client/api/sitemap.js` | SHARED, three copies | New site needs its own `SITE_URL` in all three places, or one value shared deliberately. |
| `<Seo>` component | `client/src/components/Seo.jsx` (site name, default OG image, twitter tags) | SHARED | Reuse or fork. Site name and default image must be Accounting's, not the shop's. |
| Canonical and hreflang | built in `AccountingServices.jsx` and in `render.js` (`alternateLangs` en / hi / x-default) | ACCOUNTING | URLs change to the new domain. The page and the bot HTML build them separately, so change both (the tests check only the bot HTML's canonical and hreflang). |
| JSON-LD | `buildAcJsonLd` in `accountingServices.js` (`ProfessionalService`, `parentOrganization`, `FAQPage`) | ACCOUNTING | Update `url`; decide whether `parentOrganization` stays Mittal Collections (depends on the legal-entity decision). |
| Breadcrumb "Home" | `buildBreadcrumbJsonLd` (shared util), crumb "Home" = shop home | SHARED util | On a new domain "Home" must be the new site's home. |
| Sitemap | `client/api/sitemap.js` lists both URLs | SHARED file | New site needs its own sitemap. Remove the two URLs from the shop sitemap. |
| robots.txt | `client/public/robots.txt` (`Sitemap:` line points at the shop) | SHARED | New site needs its own `robots.txt` and sitemap line. |
| Search Console | one property today | SHARED | Add the new domain as a property. Use Change of Address only for whole domains. For a section move, rely on 301 plus the new sitemap. |

## 4. Bot / server-side rendering

| Dependency | Where | Shared? | Action on a move |
|---|---|---|---|
| Bot HTML | `client/api/render.js`: `buildAccountingBodyHtml`, the `/accounting-services` branch, imports from `accountingServices.js` | SHARED function, ACCOUNTING branch | New project needs its own render function, or the shared one reused. |
| Bot rewrite rules | `client/vercel.json`: two bot-user-agent rewrites for the accounting paths (the user-agent regex is long and shared) | SHARED file | Copy the rewrite pattern to the new project. Remove from the shop after the move. |
| Brand suffix and default OG image | `withBrandSuffix`, `DEFAULT_IMAGE` in `render.js` | SHARED | Decide Accounting's own suffix and image. |

## 5. Language handling

| Dependency | Where | Shared? | Action on a move |
|---|---|---|---|
| Language preference | `LanguageContext` stores `language` in `localStorage` | SHARED | `localStorage` is per origin, so a visitor's choice does not carry over. First visit on the new domain starts from the URL (`/hi`), which already decides language on first paint. |
| Page and layout language sync | `AccountingServices.jsx`, `AccountingLayout.jsx` use `isHindiPath` | ACCOUNTING | Adjust only if the `/hi` prefix changes. |

## 6. Contact API (enquiry form)

| Dependency | Where | Shared? | Action on a move |
|---|---|---|---|
| Endpoint | `services/contactService.js` posts to `${VITE_API_URL}/contact` (`POST /api/contact`) | SHARED backend | New site keeps using the same API, or gets its own. |
| CORS | `server/app.js` `ALLOWED_ORIGINS` lists only `mittalcollections.com` and `www` | SHARED | **Must add the new origin, or the form fails in the browser.** Easy to miss. |
| Inbox | enquiries are stored in the shop's `ContactMessage` collection, marked only by `subject = "Accounting Services Enquiry"` | SHARED | Interim arrangement, not data isolation. A separate collection or inbox is a separate decision. |
| Protection | validation, honeypot `website`, 15/min and 30/hour per-IP limits (in the API hardening PR) | SHARED | Same protection applies to any origin. Limits are per server instance, in memory. |
| Sentry | server `instrument.js` and client `instrument.js` (`VITE_SENTRY_DSN`) | SHARED | Decide whether the new site reports to the same project. Client DSN is an env var. |

## 7. Privacy Policy

| Dependency | Where | Shared? | Action on a move |
|---|---|---|---|
| Policy link | `AccountingLayout.jsx` footer and the form note in `AccountingServices.jsx` point at `/policies/privacy-policy` | SHARED (shop policy) | A relative link breaks on a new domain. **Needs the separate Accounting privacy policy first** (open legal gate). |
| Policy content | `/policies/:slug` is served from the shop app (admin-managed content) | SHARED | New site needs its own policy page, or a deliberate absolute link. |
| Analytics and pixels | `client/index.html` loads GA4 and Meta Pixel for the whole shop app | SHARED | A new domain needs its own consent and privacy decision. Do not carry tags over by default. |

## 8. Footer and navigation

| Dependency | Where | Shared? | Action on a move |
|---|---|---|---|
| Accounting footer and header | `AccountingLayout.jsx` | ACCOUNTING | Moves as is. Legal entity, address and contact lines are still to be decided. |
| Shop footer link and Business hub link | see section 2 | SHARED | Point to the new domain. |
| Shared business WhatsApp line | `client/src/config/businessContact.js` (shared with IT Services) | SHARED | New site gets its own copy of the one file, or its own number. Accounting content does not change. |

## 9. Deployment and environment

| Dependency | Where | Shared? | Action on a move |
|---|---|---|---|
| Hosting | one Vercel project (client) plus Render (server); merge to `main` deploys both | SHARED | New domain means a new Vercel project (or an added domain on the same project) and DNS, with its own env vars. |
| Client env | `VITE_API_URL`, `VITE_SENTRY_DSN` | SHARED | Set in the new project. |
| Server env | no Accounting-specific variable today | n/a | Add the new origin to `ALLOWED_ORIGINS` (code, not env). |
| Naming | server files `accounting*.js` and `AccountingMisc.js` are the shop's internal profit ledger | SHARED, unrelated | Do not reuse those names for Accounting Services server code. Use `accountingServices…` or an `acs…` prefix. |

## 10. Tests and redirects

| Item | Action on a move |
|---|---|
| `accounting-services.test.mjs`, `accounting-layout.test.mjs` | Move with the code. They read shared files by path (`App.jsx`, `AppRoutes.jsx`, `render.js`, `vercel.json`, `sitemap.js`), so those assertions need rewriting. |
| `faq-whatsapp-cta.test.mjs` | Covers IT and Accounting together. Split it. |
| 301 redirects | Old `www.mittalcollections.com/accounting-services` and `/hi/accounting-services` should 301 to the new URLs, added in `vercel.json` `redirects`, and kept for a long time. |
| After the move | Check both languages as a normal browser and as Googlebot (title, canonical, hreflang, h1, JSON-LD), the sitemap, the form end to end (including CORS), and GSC coverage. |

## Suggested order, if the move is ever approved

1. Separate Accounting privacy policy and legal-entity wording (blocks everything else).
2. New hosting project, DNS, env vars; add the origin to server CORS.
3. Copy the module; give it its own `SITE_URL`, `Seo`, sitemap and robots.
4. Launch the new site while the old URLs still work. Verify.
5. Switch the shop's links to the new domain; add the 301s; remove the entries from the shop files.
6. Submit the new sitemap; watch Search Console.
