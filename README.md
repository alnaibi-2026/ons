# ons

## Enterprise foundation

The Enterprise add-on is initialized with idempotent `CREATE TABLE IF NOT EXISTS` statements and keeps the existing venue, booking, and payment tables and routes unchanged. It does not create an organization automatically; administrators create organizations from the **Organizations & branches** section of the admin panel.

Authenticated Enterprise endpoints are rooted at `/api/enterprise/`. The organization directory is available at `/api/enterprise/organizations`; module collections are `branches`, `crm`, `contracts`, `quotations`, `employees`, `attendance`, `workflows`, `tasks`, `resources`, `invoices`, `integrations`, `insights`, and `loyalty`. Collections support listing and item create/read/update/delete operations where applicable. Access is restricted to administrators and owners, and owners can only access organizations assigned to or shared with their account. Customer bootstrap responses contain no organization CRM or staff data.

The current admin UI adds organization creation and summary views for organizations, branches, and CRM contacts. Integration records are configuration scaffolding only; provider adapters and operational workflows are not enabled. Integration configuration rejects credential-like fields so secrets should remain in server environment settings.
