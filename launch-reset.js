// Clears everything made while trying the platform before its real launch: every account but the
// administrators', every venue, service and booking, and what hangs on them. What the administrator set up
// stays: settings, payment and WhatsApp connections, templates, content pages, legal documents, venue
// types, facilities and review aspects. A private copy of the database is written first.
import { mkdir, open, readdir, rm, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

export const LAUNCH_RESET_PHRASE = 'احذف كل البيانات';

// Emptied completely. Tables that do not exist on this server (the enterprise ones, for instance) are skipped.
const CLEARED = [
  'ads', 'booking_receipts', 'bookings', 'contact_messages', 'customer_refund_accounts', 'email_outbox', 'favorites',
  'loyalty_accounts', 'loyalty_transactions', 'notifications', 'ompay_payees', 'ompay_refunds', 'ompay_transactions',
  'owner_application_media', 'owner_applications', 'owner_payouts', 'package_orders', 'payment_attempts',
  'payout_account_requests', 'provider_applications', 'provider_categories', 'provider_commissions',
  'provider_portfolio_media', 'provider_profiles', 'provider_service_edits', 'provider_services',
  'provider_unavailable_dates', 'push_broadcasts', 'review_requests', 'reviews', 'service_bookings', 'service_payouts',
  'service_reviews', 'support_tickets', 'thawani_refunds', 'thawani_sessions', 'venue_draft_uploads', 'venue_edit_drafts',
  'venue_edit_uploads', 'venue_media', 'venue_unavailable_dates', 'venues', 'verification_codes', 'whatsapp_broadcasts',
  'whatsapp_messages', 'whatsapp_optins', 'whatsapp_sends',
  'organization_members', 'organizations', 'branches', 'enterprise_ai_insights', 'enterprise_attendance',
  'enterprise_contracts', 'enterprise_crm_contacts', 'enterprise_employees', 'enterprise_integrations',
  'enterprise_invoices', 'enterprise_quotations', 'enterprise_resources', 'enterprise_tasks', 'enterprise_workflows',
];

// Rows kept only for the administrators' own accounts.
const PER_USER = [
  ['account_codes', 'user_id'], ['admin_two_factor', 'user_id'], ['admin_recovery_codes', 'user_id'], ['sessions', 'user_id'],
  ['user_roles', 'user_id'], ['push_devices', 'user_id'], ['audit_log', 'actor_id'],
];

export function createLaunchReset({ db, getNow, transaction, audit, HttpError, passwordMatches, dataDirectory, uploadsDirectory, log = () => {} }) {
  const failIf = (condition, status, message, code) => { if (condition) throw new HttpError(status, message, code); };
  const exists = (table) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));
  const count = (sql) => Number(db.prepare(sql).get()?.n || 0);

  function preview() {
    return {
      phrase: LAUNCH_RESET_PHRASE,
      accounts: count("SELECT COUNT(*) AS n FROM users WHERE role<>'admin'"),
      venues: count('SELECT COUNT(*) AS n FROM venues'),
      services: count('SELECT COUNT(*) AS n FROM provider_services'),
      bookings: count('SELECT COUNT(*) AS n FROM bookings') + count('SELECT COUNT(*) AS n FROM service_bookings'),
      paid: count("SELECT COUNT(*) AS n FROM bookings WHERE payment_status='paid'") + count("SELECT COUNT(*) AS n FROM service_bookings WHERE payment_status='paid'"),
      last_reset_at: db.prepare("SELECT value FROM platform_settings WHERE key='launch_reset_at'").get()?.value || '',
    };
  }

  /** A checked, private copy kept beside the daily backups, under a name the daily pruning never removes. */
  async function backup() {
    const directory = path.join(dataDirectory, 'backups');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const name = `before-launch-reset-${getNow().toISOString().replace(/[:.]/g, '-')}.sqlite3`;
    const target = path.join(directory, name);
    await (await open(target, 'wx', 0o600)).close();
    try {
      db.prepare('VACUUM INTO ?').run(target);
    } catch (error) {
      await rm(target, { force: true });
      throw error;
    }
    return name;
  }

  /** Uploaded files no row points to any more (pictures, receipts, licences of what was cleared). */
  async function removeOrphanFiles() {
    const entries = await readdir(uploadsDirectory, { recursive: true, withFileTypes: true }).catch(() => []);
    if (!entries.length) return 0;
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((row) => row.name);
    const everything = tables.map((table) => JSON.stringify(db.prepare(`SELECT * FROM "${table}"`).all())).join('\n');
    const recent = getNow().getTime() - 10 * 60_000;
    let removed = 0;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const file = path.join(entry.parentPath || entry.path, entry.name);
      if (everything.includes(entry.name)) continue;
      const info = await stat(file).catch(() => null);
      // A file still being uploaded has no row yet.
      if (!info || info.mtimeMs > recent) continue;
      await unlink(file).then(() => { removed += 1; }, (error) => log(`Launch reset could not remove ${entry.name}: ${error.code || error.message}`));
    }
    return removed;
  }

  async function reset(body, user) {
    failIf(String(body.phrase ?? '').trim() !== LAUNCH_RESET_PHRASE, 400, `اكتب «${LAUNCH_RESET_PHRASE}» كما هي للتأكيد.`, 'confirmation_required');
    const stored = db.prepare('SELECT password_hash FROM users WHERE id=?').get(user.id)?.password_hash;
    failIf(!(await passwordMatches(String(body.password ?? ''), stored)), 403, 'كلمة المرور غير صحيحة.', 'invalid_password');
    const before = preview();
    const copy = await backup();
    const stamp = getNow().toISOString();
    transaction(db, () => {
      // Rows are removed table by table; links are checked once, when everything is gone.
      db.exec('PRAGMA defer_foreign_keys=ON');
      for (const table of CLEARED) if (exists(table)) db.prepare(`DELETE FROM "${table}"`).run();
      for (const [table, column] of PER_USER) {
        if (exists(table)) db.prepare(`DELETE FROM "${table}" WHERE ${column} IS NOT NULL AND ${column} NOT IN (SELECT id FROM users WHERE role='admin')`).run();
      }
      db.prepare("UPDATE legal_documents SET updated_by=? WHERE updated_by NOT IN (SELECT id FROM users WHERE role='admin')").run(user.id);
      db.prepare("DELETE FROM users WHERE role<>'admin'").run();
      db.prepare("DELETE FROM platform_settings WHERE key='test_data'").run();
      // Startup adds the sample venues to an empty table; after a reset it must not.
      db.prepare(`INSERT INTO platform_settings(key,value,updated_at) VALUES('launch_reset_at',?,?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`).run(stamp, stamp);
      const broken = db.prepare('PRAGMA foreign_key_check').all();
      failIf(broken.length, 500, `تعذرت التهيئة: بقيت بيانات مرتبطة في ${[...new Set(broken.map((row) => row.table))].join('، ')}. لم يُحذف شيء.`, 'launch_reset_failed');
      audit(db, user.id, `تهيئة المنصة للإطلاق: حُذف ${before.accounts} حسابًا و${before.venues} قاعة و${before.services} خدمة و${before.bookings} حجزًا (نسخة احتياطية: ${copy})`);
    });
    const files = await removeOrphanFiles();
    return { ok: true, removed: { ...before, files }, backup: copy };
  }

  /** Handles /api/admin/launch-reset; returns the response, or undefined when the route is not ours. */
  async function handle({ method, pathname, user, readBody }) {
    if (pathname !== '/api/admin/launch-reset') return undefined;
    failIf(user?.role !== 'admin', 403, 'هذا الإجراء للإدارة فقط.', 'forbidden');
    if (method === 'GET') return { status: 200, body: preview() };
    if (method === 'POST') return { status: 200, body: await reset(await readBody(), user) };
    return undefined;
  }

  return { handle };
}
