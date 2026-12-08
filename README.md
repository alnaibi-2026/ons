# ons

## Enterprise foundation

The Enterprise add-on is initialized with idempotent `CREATE TABLE IF NOT EXISTS` statements and keeps the existing venue, booking, and payment tables and routes unchanged. It does not create an organization automatically; administrators create organizations from the **Organizations & branches** section of the admin panel.

Authenticated Enterprise endpoints are rooted at `/api/enterprise/`. The organization directory is available at `/api/enterprise/organizations`; module collections are `branches`, `crm`, `contracts`, `quotations`, `employees`, `attendance`, `workflows`, `tasks`, `resources`, `invoices`, `integrations`, `insights`, and `loyalty`. Collections support listing and item create/read/update/delete operations where applicable. Access is restricted to administrators and owners, and owners can only access organizations assigned to or shared with their account. Customer bootstrap responses contain no organization CRM or staff data.

The current admin UI adds organization creation and summary views for organizations, branches, and CRM contacts. Integration records are configuration scaffolding only; provider adapters and operational workflows are not enabled. Integration configuration rejects credential-like fields so secrets should remain in server environment settings.

## Owner calendar

The owner's calendar shows all pending, awaiting-payment and confirmed venue bookings and manually blocked dates for the selected month. Select a booking to view its details; on smaller screens, scroll the calendar horizontally. The owner-only `GET /api/owner/calendar?month=YYYY-MM` endpoint supplies these records without the bootstrap booking limit.

Owners can block or open an inclusive date range of up to 366 days from the calendar or venue availability dialog. Blocking is atomic: any pending, awaiting-payment or confirmed booking rejects the whole range and lists its dates. Opening a range removes manual blocks only. The existing individual-date route remains available; range updates use `PUT /api/venues/:id/unavailable-date-range`.

Service providers can manage the same date ranges under **My services** using `PUT /api/provider/unavailable-date-range`. Blocks apply to all of the provider's services; today's date can be blocked, consistent with the provider's existing single-date API. Opening a range removes manual blocks only, including past blocks, without changing bookings.

The owner dashboard and finance page use `GET /api/owner/report` for paginated bookings and totals across all matching records. Filters use the event date and optional venue. Confirmed-paid amounts are grouped by booking currency; estimated net is not the transferable balance. Payout balances remain all-time figures, independent of the date filters.

The owner booking requests page uses `GET /api/owner/bookings` to search and filter the full booking history with pagination. The action-required filter includes pending approvals and bank receipts awaiting review; existing approval and payment rules remain unchanged.

## Venue and service bookings

After requesting a venue, customers can open event services from the confirmation or the service icon beside an active booking in **My bookings**. The chosen venue booking and its event date are preselected; selecting another venue booking updates the date, while **Standalone booking** leaves it editable. The server verifies that a linked venue booking belongs to the customer, remains active, and has the same date. Service bookings show the linked venue and its current status to the customer and provider. Venue and service requests, payments, and cancellations remain independent, even when linked; payments are still simulated.

Customers can open **Event details** from their venue bookings or the request confirmation. The customer-only `GET /api/customer/events/:bookingId` returns that customer's venue booking and all linked service requests, including cancelled ones, without the bootstrap's 300-record service limit. Standalone services are not included. The page highlights that cancellations are independent and lets customers add services while the venue booking is active.

## Thawani sandbox configuration

The admin payment page can store Thawani **test** keys using AES-256-GCM. Set `RIWAQ_THAWANI_ENCRYPTION_KEY` to a stable, randomly generated 32-byte base64 key in the server's secret configuration before saving credentials. Back up this key separately from the database; losing it makes stored credentials unreadable. Use HTTPS for any non-local deployment and restrict access to administrators.

This is credential storage only: it does not check the keys, create checkout sessions, process payments, handle webhooks, or enable real payments. The existing payment simulation remains unchanged. Do not enter live keys until a complete integration is implemented and verified with Thawani.

## Hostinger Node.js deployment

Use Node.js 24 and `hostinger-entry.js` as the application entry file. Configure the production variables from `.env.example` in Hostinger's environment settings, including the HTTPS host, a non-local admin email, a unique admin password, and absolute persistent paths for the database and uploads. Keep payments in sandbox mode and never upload `.env`.
