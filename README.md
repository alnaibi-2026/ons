# ons

## Enterprise foundation

The Enterprise API is frozen: no interface uses it, and its routes answer 404 unless the server starts with `RIWAQ_ENTERPRISE_ENABLED=true`. Existing tables and data are kept.

The Enterprise add-on is initialized with idempotent `CREATE TABLE IF NOT EXISTS` statements and keeps the existing venue, booking, and payment tables and routes unchanged. It does not create an organization automatically.

Authenticated Enterprise endpoints are rooted at `/api/enterprise/`. The organization directory is available at `/api/enterprise/organizations`; module collections are `branches`, `crm`, `contracts`, `quotations`, `employees`, `attendance`, `workflows`, `tasks`, `resources`, `invoices`, `integrations`, `insights`, and `loyalty`. Collections support listing and item create/read/update/delete operations where applicable. Access is restricted to administrators and owners, and owners can only access organizations assigned to or shared with their account. Customer bootstrap responses contain no organization CRM or staff data.

The admin panel does not expose the organizations and branches section; existing Enterprise data and endpoints remain available. Integration records are configuration scaffolding only; provider adapters and operational workflows are not enabled. Integration configuration rejects credential-like fields so secrets should remain in server environment settings.

## Owner applications

Customers can submit a venue-owner application from account settings without creating a second account. Applications can include up to eight JPEG, PNG, or WebP venue photos, each up to 2 MiB. Existing pending applications can add photos later from settings; administrators see the application photos in the owner application details. Approving an application creates an unpublished venue draft for the owner and carries over the application photos. The owner must complete the venue capacity, package pricing, and publishing details before the draft can be submitted for review; previously approved applications without a venue are repaired when the owner loads their dashboard.

For published or inactive venues, owner edits to venue details and media are saved separately from the live venue. The owner submits the completed draft for review; administrators compare the current and proposed data, images, location, and attachments, then approve or reject the specific revision. If the live venue changes meanwhile, the administrator must reject the conflicting draft and the owner can submit a new one. Draft uploads are restricted to the owner and administrators until approved. Owners can discard unapproved changes and cancel stalled uploads. Manually opening or blocking booking dates remains immediate.

The owner edit API returns `edit_revision` for staged updates and uploads. After all files have uploaded, clients must `POST /api/venues/:id/edit/submit` with that revision; a failed upload leaves an unsubmitted draft that can be resumed or discarded. Administrators approve or reject at `/api/venues/:id/edit/approve` or `/api/venues/:id/edit/reject` with the reviewed revision; rejection also requires a reason.

## Accounts with more than one role

Every non-administrator account has a customer workspace. A customer, venue owner or service provider can apply for the missing role from the customer settings page; an administrator approves owner applications under accounts and provider applications under service providers. Approval adds the role in `user_roles` and keeps the primary role, and rejecting an application only disables an account that was registered for that role. The sidebar menu switches between the available workspaces. Accounts cannot book their own venue or service.

A service is visible to customers only when it and its provider are active, the provider has the category, the category is shown and the provider has a commission row. The service providers page shows the reason when a service is hidden.

## System settings

The admin settings page shows effective settings; previously saved values for formerly inactive settings do not take effect until an administrator explicitly saves them. Existing password and provider portfolio limits continue to apply. Session duration applies to new sessions, and login attempts are limited per address and email in each server process over a 15-minute window.

Automatic venue approval applies to new venues added directly by approved owners, not applications or subsequent edits to published venues. Automatic booking approval moves new venue and service bookings to awaiting payment. Cancellation availability and the stricter of the general and venue/service refund deadlines are recorded on new bookings and disclosed before booking; changing these settings does not change existing bookings. A general deadline of zero adds no restriction. Guest browsing remains available, but booking requires an account; phone verification is not currently offered.

The platform name is displayed in the main page header, the support email in the contact form, and the default language applies to visitors without a stored preference. Venue dates use their market's time zone and event services use Muscat time; changing a global time zone is not available.

Administrators may enable authenticator-based two-factor sign-in from system settings. Configure `RIWAQ_ADMIN_2FA_KEY` as a stable, randomly generated base64-encoded 32-byte key before enrollment, and back it up securely separately from the database. Losing the key prevents authenticator verification; a remaining recovery code can still be used to sign in and disable two-factor authentication. Setup requires the administrator's password and an authenticator code; enrollment revokes other sessions. Ten recovery codes are shown once and each can be used once. Disabling two-factor authentication requires both the password and an authenticator or recovery code.

Administrators can view and end their own other active sessions in system settings. New administrator sessions record a limited browser user-agent string; older sessions show an unknown device. The current session is ended using sign-out.

## Booking deadlines and email

Venue and service requests are cancelled automatically, and their date reopens, when the owner or provider does not respond (48 hours by default) or the customer does not pay after approval (24 hours by default), or when the event time arrives first. Administrators change both periods in system settings; a change applies to later requests and approvals. Requests with a bank receipt under review do not expire, and rejecting a receipt starts a new payment period. Requests that were open before this feature receive a full period at the first start.

Booking events are emailed through the same mail provider as verification codes, along with a reminder from 09:00 the day before a confirmed event. Emails are queued in the database, attempted up to five times, and sent only in production. Administrators receive booking emails only for venues without an owner, and can turn booking emails off in system settings.

## Owner calendar

The owner's calendar shows all pending, awaiting-payment and confirmed venue bookings and manually blocked dates for the selected month. Select a booking to view its details; on smaller screens, scroll the calendar horizontally. The owner-only `GET /api/owner/calendar?month=YYYY-MM` endpoint supplies these records without the bootstrap booking limit.

Owners can block or open an inclusive date range of up to 366 days from the calendar or venue availability dialog. Blocking is atomic: any pending, awaiting-payment or confirmed booking rejects the whole range and lists its dates. Opening a range removes manual blocks only. The existing individual-date route remains available; range updates use `PUT /api/venues/:id/unavailable-date-range`.

Service providers can manage the same date ranges under **My services** using `PUT /api/provider/unavailable-date-range`. Blocks apply to all of the provider's services; today's date can be blocked, consistent with the provider's existing single-date API. Opening a range removes manual blocks only, including past blocks, without changing bookings.

The owner dashboard and finance page use `GET /api/owner/report` for paginated bookings and totals across all matching records. Filters use the event date and optional venue. Confirmed-paid amounts are grouped by booking currency; estimated net is not the transferable balance. Payout balances remain all-time figures, independent of the date filters.

The owner booking requests page uses `GET /api/owner/bookings` to search and filter the full booking history with pagination. The action-required filter includes pending approvals and bank receipts awaiting review; existing approval and payment rules remain unchanged.

## Venue and service bookings

After requesting a venue, customers can open event services from the confirmation or the service icon beside an active booking in **My bookings**. The chosen venue booking and its event date are preselected; selecting another venue booking updates the date, while **Standalone booking** leaves it editable. The server verifies that a linked venue booking belongs to the customer, remains active, and has the same date. Service bookings show the linked venue and its current status to the customer and provider. Venue and service requests, payments, and cancellations remain independent, even when linked; payments are still simulated.

Customers can open **Event details** from their venue bookings or the request confirmation. The customer-only `GET /api/customer/events/:bookingId` returns that customer's venue booking and all linked service requests, including cancelled ones, without the bootstrap's 300-record service limit. Standalone services are not included. The page highlights that cancellations are independent and lets customers add services while the venue booking is active.

## Thawani payments

`RIWAQ_PAYMENT_MODE` decides whether money moves:

| Mode | Host | Effect |
| --- | --- | --- |
| `sandbox` (default) | `uatcheckout.thawani.om` | No real charges. Without Thawani test keys, payments are simulated locally. |
| `thawani` | `checkout.thawani.om` | Real charges. Simulated payment methods are refused; cards work only through Thawani. |

Set `RIWAQ_THAWANI_ENCRYPTION_KEY` to a stable, randomly generated 32-byte base64 key first; `thawani` mode does not start without it. Back it up separately from the database, because losing it makes the stored keys unreadable. Merchant keys are entered on the admin payments page over HTTPS and stored with AES-256-GCM. Test and live keys, sessions and the enable switch are all separate, so changing the mode never reuses test settings for real charges. Use **Test connection** (read-only), then enable checkout.

**Payment.** Customers pay venue and service bookings on Thawani's hosted page. A booking is confirmed only when Thawani's API reports the session as paid for the exact amount. Open sessions are also checked in the background for 48 hours, so a customer who closes the page is still confirmed. In live mode the customer's name, email and phone are sent to Thawani as session metadata. Payments that arrive after a booking closed, or for another amount, are not applied; administrators are alerted and can return them from the payments page.

**Refunds.** Only administrators can return money, from the booking, the service booking list or the payments page. A refund is recorded before it is sent, and a booking changes only after Thawani confirms it. If the answer is lost, the server looks the payment up instead of sending a second refund, and reports a failure after 15 minutes without a trace. Thawani returns the **whole** amount of a payment refunded on the day it was made, so partial refunds (for example a deposit without the rental) are refused during the first 24 hours.

**After the event.** Both sides have 48 hours. The venue owner can object to the deposit, and is alerted when the event ends and again 24 hours before the time runs out; if the server was asleep, the owner still gets a full day after that alert. Without an objection the deposit becomes due. With `auto_deposit_refund` (off by default, switched on the admin transfers page) it is then sent back through Thawani without an administrator, once per booking; a refusal is left for the administrator. An objection stops the return until an administrator decides.

The customer can object to a paid booking from its start until 48 hours after its end. Dues stay on hold for those 48 hours and while an objection is open. The administrator either rejects it or grants an amount, which is deducted from the dues. Thawani refunds a payment only once, so the granted amount and the deposit are returned together, and an approved deposit also waits for the 48 hours.

Transfers to owners and providers are made by hand at the bank. The admin transfers page exports what is payable with names and IBANs, and records each transfer.

**Bank transfers** go directly to the venue owner's account. They are therefore excluded from the owner's payout balance, and their refunds are only recorded.

The payment and refund request format was checked against open-source Thawani clients and a fake server in the tests, not against Thawani itself. Before opening checkout to customers, make one small real payment and refund it.

## Automatic page updates

Open pages ask `GET /api/changes` every 20 seconds whether a booking, payment or notification of the signed-in account changed, and load the full data only then. They skip hidden tabs, guests, open dialogs and pages where something is being typed.

## Public venue pages

Every published venue has a link at `/venues/:id` with its own title, description and preview image, and opens for visitors without an account. `/sitemap.xml` lists the published venues and `/robots.txt` points to it. Only approximate locations are exposed; the exact location stays hidden until a booking is confirmed. Links use `RIWAQ_PUBLIC_URL`.

## Password recovery

Customers, owners and providers can reset a forgotten password with a six-digit email code from the sign-in page; all their sessions end. The response does not reveal whether an address has an account. Administrator passwords cannot be reset this way. Each address can request at most five codes in 15 minutes.

## Admin dashboard

`GET /api/reports` counts every venue booking by Oman month: 12 months of bookings and payments, the same days of last month, and booking status and top venues for 3, 6 and 12 months. Payments are grouped by the month the booking was made, in the main market currency. The booking list itself loads the latest 300 bookings, and its search covers those only. The panel font (IBM Plex Sans Arabic, SIL Open Font License) is served from `fonts/`.

The overview also has a report for one day, one month or a chosen period of up to two years (`GET /api/reports/period?from=&to=`, Oman days): venue and service bookings, payments, refunds, transfers, objections, new accounts and support requests, with a daily or monthly breakdown. It exports to Excel, and to PDF through the browser's print dialog; both add the activity log. Simulated payments are listed separately in live mode.

## Database backups

On start and then once per UTC day, the server writes a checked copy of the database to `backups/` inside `RIWAQ_DATA_DIR` and keeps the latest seven. The copies contain account data, so treat them like the live database. They are on the same server, and uploads are not included; keep the hosting backups as well. To restore: stop the app, move `riwaq.sqlite3`, `riwaq.sqlite3-wal` and `riwaq.sqlite3-shm` aside, copy the chosen backup to `riwaq.sqlite3`, then start the app.

## Sample venues

Production hides the built-in sample venues once and clears their sample ratings. An administrator can publish them again.

## Source layout

Start with `docs/ARCHITECTURE.md` for a map of the whole project. `server.js` holds the HTTP routes. Schema and migrations are in `database-schema.js`, email and SMS in `messaging.js`, deadlines and the email queue in `booking-lifecycle.js`, Thawani checkout in `thawani-checkout.js`, venue pages in `public-pages.js`, and password recovery in `password-recovery.js`. The site loads `app-*.js` before `app.js`; they are plain scripts sharing one scope, so a new file must also be added to `index.html` and to the file list in `renderStaticFile`.

## Hostinger Node.js deployment

Use Node.js 24 and `hostinger-entry.js` as the application entry file. Configure the production variables from `.env.example` in Hostinger's environment settings, including the HTTPS host, a non-local admin email, a unique admin password, and absolute persistent paths for the database and uploads. Keep payments in sandbox mode and never upload `.env`.
