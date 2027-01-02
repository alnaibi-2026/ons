# Ons: a map of the project

Ons (ons-booking.com) is a booking platform for event venues and event services in Oman and nearby markets.
It has three parts that share one server and one API:

| Part | Where | Built with |
|---|---|---|
| Server and API | `server.js` plus the modules next to it | Node.js 24, no framework, built-in `node:sqlite` |
| Website (customers, owners, providers) | `index.html`, `app*.js`, `styles.css` | Plain browser scripts, no build step |
| Admin panel | `admin/` | Plain browser script, its own sign-in |
| Phone app | `mobile/` | Flutter (Android and iOS) |

Start here, then read `README.md` for feature-by-feature notes, and `mobile/README.md` for the app.

---

## 1. Run, test, deploy

```bash
npm install
npm start          # http://127.0.0.1:4173, sandbox payments, reads .env if present
npm test           # node --test; about 214 tests, 3–4 minutes
```

- Copy `.env.example` to `.env` for local settings. Never commit `.env`.
- Tests start a real server on a random port with a throwaway database (see `start()` in
  `test/abuse-limits.test.js` for the smallest example). Each test builds its own data.
- `test/access-control.test.js` checks that no account can read or change another account's data.
  Run it after touching any route.

**Production** runs on Hostinger as a Node.js website:

- Entry file **`hostinger-entry.js`**, Node **24**. Always pass both explicitly when deploying;
  auto-detection once picked `app.js` (a browser script) and took the site down.
- Deploy a clean copy of a commit (`git archive`) without `mobile/` and `test/`.
- Production settings live in hPanel's environment variables, not in files.

**Phone app:** see `mobile/README.md`. Every release produces both an APK and an AAB, signed with the
upload key, versioned in `mobile/pubspec.yaml`.

---

## 2. How a request flows

```
browser / app ──► server.js: createServer (≈ line 6320)
                   ├─ host check, canonical-domain redirect, security headers (CSP, HSTS, frame-deny)
                   ├─ renderStaticFile      fixed list of public files (no directory serving)
                   ├─ planner.page / renderPublicPage   event pages, SEO and venue pages
                   ├─ /media/<40 hex>.<ext> uploads; private ones checked against the viewer
                   └─ /api/*  ──► verifyOrigin ──► handleApi (≈ line 2591)
                                   ├─ public routes: login, register, OTP, webhooks, public config
                                   ├─ authenticate (session cookie) + verifyCsrf on every write
                                   ├─ inline routes in handleApi (bookings, venues, admin, payouts…)
                                   └─ module routes: packages, whatsapp, content, siteInfo, facilities,
                                      reviewCriteria, launchReset, waitlist, planner, videos (≈ line 5138)
```

- `handleApi` is one long function: routes are `if (method === … && pathname === …)` blocks, in roughly
  this order: auth → admin two-factor → admin settings and gateways → accounts and applications →
  bookings → venues → services and providers → reports → support. Search for the path string to find a route.
- Errors: throw `HttpError(status, arabicMessage, code)` (`http-error.js`), or use `httpErrorIf(cond, …)`.
  The message is shown to the user as-is; `code` is what clients and tests check.
- Roles: `requireRole(user, ['admin' | 'owner' | 'provider' | 'customer'])`. One account can hold several
  roles (`user_roles`); the active one is stored on the session.
- Newer features live in their own module, created inside `createRiwaqApp` with the helpers it needs
  (`db`, `getNow`, `notify`, `audit`, `HttpError`…), and expose `handle({ method, pathname, user, readBody })`
  that returns `null` when the route is not theirs. **Add new features this way**, not inside `handleApi`.

### Background work

Every 30 seconds (`processDueWork`, near the end of `createRiwaqApp`), in this order:

1. `cards.reconcile()` asks the card gateway about unfinished payments (so a paid booking is never expired)
2. `lifecycle.runDueWork()` handles deadlines, expiry, reminders and the email queue
3. `planner.run()`, `waitlist.run()`, `packages.remindRenewals()`
4. `conversations.run()` (expires quotes), `promos.run()` (invite-a-friend rewards), `family.run()` (price-drop
   alerts), `calendars.run()` (iCal import every 30 minutes)
5. `whatsapp.run()` sends queued WhatsApp messages (only 10:00–21:00 Oman time; verification codes any time)

Database backups: checked on start and every hour; one verified copy per UTC day in `<data>/backups/`, last 7 kept.

---

## 3. Server files

| File | What it holds |
|---|---|
| `server.js` | App setup, sessions, sign-in, all inline routes, static files, the HTTP server, `start()` |
| `hostinger-entry.js` | Production entry: calls `start()` |
| `database-schema.js` | Every table and migration (idempotent `CREATE TABLE IF NOT EXISTS` plus added columns) |
| `database-backup.js`, `database-restore.js` | Daily backups; three-step restore from the admin panel |
| `http-error.js` | `HttpError` and `httpErrorIf` |
| `password-policy.js` | Rules for new passwords (admins need 12 characters) |
| `password-recovery.js` | Reset by email code or by WhatsApp code to a verified phone |
| `admin-two-factor.js` | Authenticator sign-in for administrators, with recovery codes |
| `phone-rules.js` | Dialing code and number length per active market (mirrored in `mobile/lib/phone_rules.dart`) |
| `messaging.js` | Email delivery: Hostinger Mail API, then SMTP, then Resend |
| `firebase-push.js` | Phone and browser notifications straight to Firebase Cloud Messaging |
| `whatsapp-reviews.js` | WhatsApp Cloud API: templates, sending queue, delivery-report webhook, broadcasts |
| `booking-lifecycle.js` | Deadlines, automatic expiry, reminders, the objection window after an event |
| `thawani-checkout.js` | Thawani hosted checkout; only Thawani's own answer confirms a payment |
| `ompay-checkout.js` | OMPAY hosted checkout, split payments to owners, signed webhook |
| `enterprise/thawani.js` | Encrypted storage of gateway keys (used by both Thawani and OMPAY) |
| `owner-packages.js` | Paid packages for owners and providers: ads, featured subscriptions, renewals |
| `owner-insights.js` | Occupancy and demand numbers for owners |
| `service-review.js` | Provider services wait for admin approval before customers see them |
| `review-criteria.js` | The aspects customers score in reviews |
| `venue-facilities.js` | The facilities catalog owners tick (52 items in 6 groups) |
| `venue-videos.js` | Short venue videos (raw MP4 upload) |
| `venue-waitlist.js` | "Tell me when this date frees up" |
| `event-planner.js` | A customer's event around one booking: services, tasks, invitations, guests, budget |
| `conversations.js` | In-app chat between customers and owners or providers, quote requests and owner quotes |
| `contact-filter.js` | Finds phone numbers, emails, links and handles in chat (also numbers written in words or split over messages) |
| `pricing-rules.js` | Day-of-week and season price rules (mirrored in `app-engage.js` and `mobile/lib/engage.dart`) |
| `promo-codes.js` | Discount codes (platform- or owner-funded) and invite-a-friend rewards |
| `venue-badges.js` | Trust badges: verified, quick responder, top rated |
| `venue-calendar.js` | iCal export of a venue's busy days and import from another calendar |
| `family-favorites.js` | A link to a customer's favourites that family can vote on (`/f/<token>`), and price-drop alerts |
| `site-content.js`, `site-info.js`, `suggested-content.js` | FAQs, help, home highlights, legal pages, contact info, starter texts |
| `public-pages.js`, `seo-pages.js` | Pages for search engines and link previews |
| `admin-report.js` | Period reports for the admin dashboard |
| `launch-reset.js` | One-time "clear all trial data before launch" (password plus a typed phrase, backup first) |
| `test-data.js` | Drawn sample pictures and sample venues |
| `enterprise/enterprise.js` | **Frozen.** Organizations, CRM and more; routes answer 404 unless `RIWAQ_ENTERPRISE_ENABLED=true` |

## 4. Website and admin panel

- `index.html` loads plain scripts that **share one global scope**, in this order: `app-i18n.js`, the
  `app-*.js` helpers, then `app.js`. A new file must be added to `index.html` **and** to the list in
  `renderStaticFile` (server.js), or it returns 404.
- `app.js` holds the state, the renderer and most screens. The page loads `/api/bootstrap` (everything the
  signed-in user may see) and polls `/api/changes` to refresh.
- Text is written in Arabic in the code. `app-i18n.js` is a dictionary that translates the page to English
  word-for-word; text people wrote themselves (venue names, admin content) is marked `translate="no"`.
  When you add an Arabic string, add its English line to the dictionary.
- HTML is built with template strings; every value passes through `h()` (escape). Keep it that way. The
  Content-Security-Policy blocks inline scripts as a second line of defence.
- `app-events.js` and `app-engage.js` load after `app.js` and add their pages and buttons through small hooks
  (`typeof fn === 'function' ? fn() : ''`); their buttons use `data-ev`, not `data-action`.
- `admin/admin.js` is a separate app at `/admin` (or on `RIWAQ_ADMIN_HOST`) with its own session cookies.
- Asset `?v=` query strings are rewritten by the server to content hashes; no manual cache-busting.

## 5. Phone app (`mobile/`)

Flutter, same API as the website (default `https://ons-booking.com`, override with
`--dart-define=API_BASE_URL=…`). Entry points: `lib/api.dart` (cookies, CSRF header), `lib/app_state.dart`
(bootstrap, role switch, polling), `lib/shell.dart` (navigation). Screens are grouped by role:
`customer_*.dart`, `owner_pages.dart`, `business_screens.dart`. Text lives in `lib/i18n.dart` and
`lib/i18n_en.dart`. More in `mobile/README.md`.

---

## 6. Data

One SQLite file, `<RIWAQ_DATA_DIR>/riwaq.sqlite3`. All tables are created in `database-schema.js` (and a few
in their own module). The main ones:

| Area | Tables |
|---|---|
| Accounts | `users`, `user_roles`, `sessions`, `verification_codes`, `account_codes`, `admin_two_factor` |
| Venues | `venues`, `venue_media`, `venue_types`, `venue_unavailable_dates`, `venue_edit_drafts`, `facilities` |
| Venue bookings | `bookings`, `booking_receipts`, `payment_attempts`, `owner_payouts` |
| Services | `provider_profiles`, `provider_services`, `provider_categories`, `service_bookings`, `service_payouts` |
| Payments | `thawani_sessions`, `thawani_refunds`, `ompay_transactions`, `ompay_refunds`, `ompay_payees`, `payment_gateways` |
| Messages | `notifications`, `email_outbox`, `whatsapp_*`, `conversations`, `chat_messages`, `chat_flags`, `chat_restrictions` |
| Growth | `venue_quotes`, `promo_codes`, `referral_codes`, `referrals`, `referral_settings`, `favorite_shares`, `favorite_votes`, `venue_price_watch`, `venue_calendars`, `event_budgets`, `event_budget_items` |
| Content | `faqs`, `help_articles`, `home_highlights`, `legal_documents`, `site_info`, `platform_settings`, `markets` |
| Log | `audit_log`: every admin and money action, with who did it |

Uploaded files are in `RIWAQ_UPLOADS_DIR`, named by a random 40-character hex id. Backups do not include them.

---

## 7. Business rules

These decisions are spread through the code and are easy to break by "fixing" them:

- **Deposit (insurance) is cash to the owner.** The platform only displays `cash_deposit`; it never charges
  or refunds it.
- **Card refunds are not automatic.** A refund is a bank transfer done by hand and recorded with a reference.
- **Bank transfers go to the platform.** Customers transfer to the account the admin enters under packages (`transferAccount` in bootstrap) and attach a receipt; only the admin accepts or rejects it, for venues and services alike. An accepted transfer is paid out to the owner or provider with their other dues. Rows marked `transfer_to='platform'`; older venue transfers went to the owner's own account and stay out of payouts.
  OMPAY payments are split at payment time to the owner's `sba_` account, so a refund after a split comes out
  of the owner's later dues.
- **Cancelling a paid booking** follows the venue's own policy, decided when the booking was made; later
  policy changes do not touch existing bookings. The cancel dialog says plainly whether money comes back.
- **Rescheduling:** once per booking, needs the owner's approval, and booked services stay on the old date.
- **Bookings are confirmed only by the gateway's own answer**, never by the browser returning from checkout.
- **Provider services and venue edits** go through admin review; the live version stays until approved.
- **WhatsApp:** every message the platform starts needs a template approved by Meta. Important messages go by
  WhatsApp and email together. Non-code messages go out only 10:00–21:00 Oman time; queued news older than 2 days is not sent (it was already shown in the account and by email).
- **Verification codes:** at most 5 a day per account, plus a platform-wide daily WhatsApp cap. 20 wrong
  passwords in 15 minutes from any address hold the account for 15 minutes.
- **Phone sign-in** needs a number the user has proven; a number only typed at sign-up signs in nobody.
- **Chat filter:** phone numbers, emails, links and social handles are blocked until the pair has a confirmed,
  paid booking. The 1st block warns, the 2nd is a final warning, the 3rd suspends chat until an admin restores it.
  Lifting the filter does not show anyone's phone number by itself.
- **Discount codes** apply to venue bookings only, once per customer, and never together with a quote. A
  platform code is capped so the fall in the total fits inside the commission: the owner's net is unchanged
  (`venueOwnerNet` adds `platform_discount` back before commission). An owner code lowers the owner's price.
- **Price rules** are fixed amounts in rials added to or taken from the package price (day or season,
  stored with `unit: 'amount'`; older percentage rules are ignored). They change only requests made from now on; a season wins over the weekday; the
  server refuses a request whose price differs from the one the customer saw (`price_changed`).
- **Invite a friend** is off until the admin turns it on; both sides get a code after the invited customer's
  first paid booking whose date has passed.
- Times: venue dates use their market's time zone; services and reports use Muscat time.

## 8. Settings (environment variables)

Set in hPanel for production, in `.env` locally. `.env.example` documents each one. The ones that matter most:

| Variable | Why it matters |
|---|---|
| `RIWAQ_PAYMENT_MODE` | `sandbox` (no real charges) or `thawani` (real charges; also turns demo logins off) |
| `RIWAQ_THAWANI_ENCRYPTION_KEY` | Decrypts the stored gateway keys. **Losing or changing it loses the keys.** |
| `RIWAQ_ADMIN_2FA_KEY` | Decrypts admin authenticator secrets. **Losing it locks authenticator sign-in.** |
| `RIWAQ_PUBLIC_URL`, `RIWAQ_ALLOWED_HOSTS` | Main domain and accepted host names |
| `RIWAQ_DATA_DIR`, `RIWAQ_UPLOADS_DIR` | Persistent paths for the database and uploads |
| `RIWAQ_ADMIN_EMAIL`, `RIWAQ_ADMIN_PASSWORD` | The first administrator |
| `FIREBASE_SERVICE_ACCOUNT` | Push notifications |
| `HOSTINGER_MAIL_API_TOKEN`, `HOSTINGER_MAILBOX_RESOURCE_ID` | Email |
| `RIWAQ_WHATSAPP_DAILY_CODES` | Platform-wide daily cap on WhatsApp codes (default 1000) |

WhatsApp, Thawani, OMPAY and the browser side of Firebase are connected from the admin panel, not from
environment variables; their secrets are stored encrypted in the database.

## 9. The name "riwaq"

The platform was first called Riwaq. The name remains in environment variables (`RIWAQ_*`), cookies
(`riwaq_session`, `riwaq_csrf`), the database file and backup names, and `createRiwaqApp`. It is never shown
to users. **Do not rename these**: the server would stop finding its settings and keys, everyone would be
signed out, installed apps would stop signing in, and the database would look empty.

## 10. Handle with care

- Payment files (`thawani-checkout.js`, `ompay-checkout.js`) and the refund and payout routes: test with
  sandbox keys only, and read the tests first (`test/ompay.test.js`, `test/server.test.js`).
- The two encryption keys above, and the upload signing key for the phone app
  (`mobile/android/key.properties`, never committed).
- `launch-reset.js` and `database-restore.js` delete or replace all data.
- Security: sessions are HttpOnly + SameSite=Strict cookies with a CSRF token; webhooks from OMPAY and Meta
  are signature-checked; SQL always uses `?` parameters. Keep all three when adding code.
