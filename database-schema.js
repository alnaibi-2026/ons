export function dbTransaction(db, callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = callback();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function migrateUserRoles(db) {
  const schema = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get().sql;
  const oldConstraint = /CHECK\s*\(\s*role\s+IN\s*\(\s*'admin'\s*,\s*'owner'\s*,\s*'customer'\s*\)\s*\)/i;
  const newConstraint = /CHECK\s*\(\s*role\s+IN\s*\(\s*'admin'\s*,\s*'owner'\s*,\s*'customer'\s*,\s*'provider'\s*\)\s*\)/i;
  if (newConstraint.test(schema)) return;
  if (!oldConstraint.test(schema)) throw new Error('Unsupported users role constraint; migration was not performed.');
  const tableName = /^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?(?:"users"|`users`|\[users\]|users)(?=\s*\()/i;
  if (!tableName.test(schema)) throw new Error('Unsupported users table definition; migration was not performed.');
  const replacement = schema.replace(tableName, 'CREATE TABLE users_role_migration')
    .replace(oldConstraint, "CHECK (role IN ('admin', 'owner', 'customer', 'provider'))");
  const objects = db.prepare("SELECT sql FROM sqlite_master WHERE tbl_name='users' AND type IN ('index','trigger') AND sql IS NOT NULL").all();
  const columns = db.prepare('PRAGMA table_xinfo(users)').all()
    .filter((column) => column.hidden === 0)
    .map((column) => `"${column.name.replaceAll('"', '""')}"`).join(',');
  if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Existing database contains foreign key errors; migration was not performed.');
  db.exec('PRAGMA foreign_keys=OFF');
  try {
    dbTransaction(db, () => {
      db.exec(replacement);
      db.exec(`INSERT INTO users_role_migration (${columns}) SELECT ${columns} FROM users`);
      db.exec('DROP TABLE users');
      db.exec('ALTER TABLE users_role_migration RENAME TO users');
      for (const object of objects) db.exec(object.sql);
      if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Users migration would violate foreign keys.');
    });
  } finally {
    db.exec('PRAGMA foreign_keys=ON');
  }
}

export function createSchema(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'owner', 'customer', 'provider')),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS owner_applications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      owner_type TEXT NOT NULL,
      owner_full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      bank_name TEXT NOT NULL,
      bank_account_number TEXT NOT NULL,
      bank_alias TEXT NOT NULL,
      bank_iban TEXT NOT NULL DEFAULT '',
      account_holder_english TEXT NOT NULL,
      venue_name_ar TEXT NOT NULL,
      venue_name_en TEXT NOT NULL,
      venue_description_ar TEXT NOT NULL DEFAULT '',
      venue_description_en TEXT NOT NULL DEFAULT '',
      property_email TEXT NOT NULL DEFAULT '',
      license_number TEXT NOT NULL,
      contact_phone_1 TEXT NOT NULL,
      contact_phone_2 TEXT NOT NULL DEFAULT '',
      property_type TEXT NOT NULL,
      country TEXT NOT NULL,
      governorate TEXT NOT NULL,
      city TEXT NOT NULL,
      village TEXT NOT NULL,
      map_url TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      venue_area REAL NOT NULL,
      rooms INTEGER NOT NULL,
      bathrooms INTEGER NOT NULL,
      amenities TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      rejection_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS owner_application_media (
      id TEXT PRIMARY KEY,
      application_id TEXT NOT NULL REFERENCES owner_applications(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      path TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL CHECK (size > 0),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS owner_application_media_application
      ON owner_application_media(application_id, created_at);

    CREATE TABLE IF NOT EXISTS provider_applications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      provider_full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      service_type TEXT NOT NULL,
      bank_name TEXT NOT NULL,
      bank_account_number TEXT NOT NULL,
      bank_alias TEXT NOT NULL,
      bank_iban TEXT NOT NULL DEFAULT '',
      account_holder_english TEXT NOT NULL,
      has_commercial_record INTEGER NOT NULL CHECK (has_commercial_record IN (0,1)),
      commercial_record_number TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      rejection_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_role TEXT NOT NULL DEFAULT '',
      csrf_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS user_roles (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('owner', 'provider')),
      granted_at TEXT NOT NULL,
      PRIMARY KEY (user_id, role)
    );

    CREATE TABLE IF NOT EXISTS markets (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      currency_code TEXT NOT NULL,
      symbol TEXT NOT NULL,
      tax REAL NOT NULL DEFAULT 0 CHECK (tax >= 0 AND tax <= 50),
      time_zone TEXT NOT NULL,
      cities TEXT NOT NULL DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1))
    );

    CREATE TABLE IF NOT EXISTS venues (
      id TEXT PRIMARY KEY,
      venue_number TEXT NOT NULL DEFAULT '',
      license_number TEXT NOT NULL DEFAULT '',
      governorate TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      area TEXT NOT NULL,
      capacity INTEGER NOT NULL CHECK (capacity > 0),
      price REAL NOT NULL CHECK (price > 0),
      setup_complete INTEGER NOT NULL DEFAULT 1 CHECK (setup_complete IN (0, 1)),
      booking_start TEXT NOT NULL DEFAULT '17:00',
      booking_end TEXT NOT NULL DEFAULT '23:00',
      commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100),
      packages TEXT NOT NULL DEFAULT '[]',
      latitude REAL,
      longitude REAL,
      rating REAL NOT NULL DEFAULT 0 CHECK (rating >= 0 AND rating <= 5),
      reviews INTEGER NOT NULL DEFAULT 0 CHECK (reviews >= 0),
      type TEXT NOT NULL,
      features TEXT NOT NULL DEFAULT '[]',
      policies TEXT NOT NULL DEFAULT '',
      change_policy TEXT NOT NULL DEFAULT '',
      installment_details TEXT NOT NULL DEFAULT '',
      market_code TEXT NOT NULL REFERENCES markets(code),
      owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL CHECK (status IN ('active', 'review', 'inactive')),
      image_path TEXT,
      is_featured INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0, 1)),
      offer_title TEXT NOT NULL DEFAULT '',
      offer_description TEXT NOT NULL DEFAULT '',
      offer_expires_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS venues_owner ON venues(owner_id);
    CREATE INDEX IF NOT EXISTS venues_market_status ON venues(market_code, status);

    CREATE TABLE IF NOT EXISTS venue_types (
      name TEXT PRIMARY KEY COLLATE NOCASE,
      position INTEGER NOT NULL UNIQUE,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_gateways (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      provider TEXT NOT NULL CHECK (provider IN ('thawani', 'custom')),
      active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS venue_media (
      id TEXT PRIMARY KEY,
      venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('image', 'attachment')),
      name TEXT NOT NULL,
      path TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL CHECK (size > 0),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS venue_media_venue ON venue_media(venue_id, created_at);

    CREATE TABLE IF NOT EXISTS venue_edit_drafts (
      venue_id TEXT PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('editing', 'pending')),
      revision TEXT NOT NULL,
      base_json TEXT NOT NULL,
      draft_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS venue_draft_uploads (
      path TEXT PRIMARY KEY,
      venue_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1))
    );
    CREATE TABLE IF NOT EXISTS venue_edit_uploads (
      id TEXT PRIMARY KEY,
      venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bookings (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL REFERENCES users(id),
      venue_id TEXT NOT NULL REFERENCES venues(id),
      date TEXT NOT NULL,
      start TEXT NOT NULL,
      end TEXT NOT NULL,
      guests INTEGER NOT NULL CHECK (guests > 0),
      package TEXT NOT NULL,
      price REAL NOT NULL CHECK (price > 0),
      extra REAL NOT NULL DEFAULT 0 CHECK (extra >= 0),
      tax REAL NOT NULL CHECK (tax >= 0),
      total REAL NOT NULL CHECK (total > 0),
      currency TEXT NOT NULL,
      commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100),
      status TEXT NOT NULL CHECK (status IN ('pending', 'awaiting_payment', 'confirmed', 'rejected', 'cancelled')),
      payment_status TEXT NOT NULL CHECK (payment_status IN ('unpaid', 'paid', 'refunded')),
      provider_reference TEXT,
      rejection_reason TEXT,
      cancellation_reason TEXT,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bookings_customer ON bookings(customer_id, created_at);
    CREATE INDEX IF NOT EXISTS bookings_venue_date ON bookings(venue_id, date, start, end);

    CREATE TABLE IF NOT EXISTS venue_unavailable_dates (
      venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (venue_id, date)
    );
    CREATE INDEX IF NOT EXISTS venue_unavailable_date ON venue_unavailable_dates(date);

    CREATE TABLE IF NOT EXISTS ads (
      id TEXT PRIMARY KEY,
      venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      placement TEXT NOT NULL CHECK (placement IN ('search_top', 'search_inline', 'offers')),
      starts_on TEXT NOT NULL,
      ends_on TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('active', 'paused')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ads_placement_status_dates ON ads(placement,status,starts_on,ends_on);
    CREATE INDEX IF NOT EXISTS ads_venue ON ads(venue_id);

    CREATE TABLE IF NOT EXISTS favorites (
      customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (customer_id, venue_id)
    );

    CREATE TABLE IF NOT EXISTS reviews (
      booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
      customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      criteria TEXT NOT NULL DEFAULT '{}',
      message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      customer_id TEXT NOT NULL REFERENCES users(id),
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS support_status ON support_tickets(status, created_at);

    CREATE TABLE IF NOT EXISTS contact_messages (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL REFERENCES users(id),
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS contact_customer ON contact_messages(customer_id, created_at);

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      detail TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0 CHECK (read IN (0, 1)),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, read, created_at);

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id TEXT REFERENCES users(id),
      action TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS venue_policy_items (
      id TEXT PRIMARY KEY,
      label_ar TEXT NOT NULL,
      label_en TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL CHECK (kind IN ('yes_no','yes_no_days')),
      system_key TEXT UNIQUE,
      position INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS legal_documents (
      document_key TEXT PRIMARY KEY CHECK (document_key IN ('privacy-policy','terms','owner-terms','disclaimer')),
      sections TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS payment_attempts (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending','paid','failed','refunded')),
      amount REAL NOT NULL CHECK (amount >= 0),
      currency TEXT NOT NULL,
      provider_reference TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS owner_payouts (
      id TEXT PRIMARY KEY,
      venue_id TEXT NOT NULL REFERENCES venues(id),
      owner_id TEXT NOT NULL REFERENCES users(id),
      amount REAL NOT NULL CHECK (amount > 0),
      currency TEXT NOT NULL,
      transfer_date TEXT NOT NULL,
      reference TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS owner_payouts_venue_owner ON owner_payouts(venue_id, owner_id, transfer_date);
    CREATE INDEX IF NOT EXISTS owner_payouts_owner ON owner_payouts(owner_id, transfer_date);

    CREATE TABLE IF NOT EXISTS verification_codes (
      id TEXT PRIMARY KEY,
      channel TEXT NOT NULL CHECK (channel IN ('email','phone')),
      identifier_hash TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      purpose TEXT NOT NULL CHECK (purpose IN ('login','register','verify')),
      attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS verification_codes_lookup ON verification_codes(channel,identifier_hash,expires_at);

    CREATE TABLE IF NOT EXISTS provider_category_types (
      key TEXT PRIMARY KEY COLLATE NOCASE,
      name TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      position INTEGER NOT NULL UNIQUE,
      commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS provider_categories (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      PRIMARY KEY (user_id, category)
    );
    CREATE TABLE IF NOT EXISTS provider_services (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES users(id),
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      vehicle_type TEXT NOT NULL DEFAULT '',
      decoration_package TEXT NOT NULL DEFAULT '',
      price REAL NOT NULL CHECK (price > 0),
      commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100),
      start TEXT NOT NULL,
      end TEXT NOT NULL,
      cancellation_policy TEXT NOT NULL CHECK (cancellation_policy IN ('non_refundable', 'deadline')),
      cancellation_days INTEGER NOT NULL CHECK (cancellation_days BETWEEN 1 AND 365),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS provider_services_owner ON provider_services(provider_id);
    CREATE TABLE IF NOT EXISTS provider_unavailable_dates (
      provider_id TEXT NOT NULL REFERENCES users(id),
      date TEXT NOT NULL,
      PRIMARY KEY (provider_id, date)
    );
    CREATE TABLE IF NOT EXISTS provider_commissions (
      provider_id TEXT PRIMARY KEY REFERENCES users(id),
      rate REAL NOT NULL CHECK (rate >= 0 AND rate <= 100)
    );
    CREATE TABLE IF NOT EXISTS provider_portfolio_media (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      service_id TEXT REFERENCES provider_services(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL CHECK (size > 0),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      rejection_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS provider_portfolio_provider ON provider_portfolio_media(provider_id,status);
    CREATE TABLE IF NOT EXISTS service_bookings (
      id TEXT PRIMARY KEY,
      service_id TEXT NOT NULL REFERENCES provider_services(id),
      provider_id TEXT NOT NULL REFERENCES users(id),
      customer_id TEXT NOT NULL REFERENCES users(id),
      venue_booking_id TEXT REFERENCES bookings(id),
      service_name TEXT NOT NULL,
      service_description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      vehicle_type TEXT NOT NULL DEFAULT '',
      decoration_package TEXT NOT NULL DEFAULT '',
      date TEXT NOT NULL,
      start TEXT NOT NULL,
      end TEXT NOT NULL,
      price REAL NOT NULL,
      commission_rate REAL NOT NULL,
      cancellation_policy TEXT NOT NULL,
      cancellation_days INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending','awaiting_payment','confirmed','rejected','cancelled')),
      payment_status TEXT NOT NULL CHECK (payment_status IN ('unpaid','paid','refunded')),
      payment_reference TEXT NOT NULL DEFAULT '',
      refund_amount REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS service_bookings_provider_date
      ON service_bookings(provider_id,date) WHERE status IN ('pending','awaiting_payment','confirmed');
    CREATE INDEX IF NOT EXISTS service_bookings_venue_booking
      ON service_bookings(venue_booking_id,customer_id);
    CREATE TABLE IF NOT EXISTS service_reviews (
      booking_id TEXT PRIMARY KEY REFERENCES service_bookings(id),
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      message TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      rejection_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS service_payouts (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES users(id),
      amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
      reference TEXT NOT NULL COLLATE NOCASE,
      transfer_date TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      UNIQUE (provider_id, reference)
    );
  `);
  migrateUserRoles(db);
  // Each market's phone numbers: its dialing code, number of local digits and the digits a mobile starts with.
  const marketColumns = new Set(db.prepare('PRAGMA table_info(markets)').all().map((column) => column.name));
  if (!marketColumns.has('phone_dial')) db.exec("ALTER TABLE markets ADD COLUMN phone_dial TEXT NOT NULL DEFAULT ''");
  if (!marketColumns.has('phone_length')) db.exec('ALTER TABLE markets ADD COLUMN phone_length INTEGER NOT NULL DEFAULT 0');
  if (!marketColumns.has('phone_starts')) db.exec("ALTER TABLE markets ADD COLUMN phone_starts TEXT NOT NULL DEFAULT ''");
  const sessionColumns = new Set(db.prepare('PRAGMA table_info(sessions)').all().map((column) => column.name));
  if (!sessionColumns.has('session_role')) db.exec("ALTER TABLE sessions ADD COLUMN session_role TEXT NOT NULL DEFAULT ''");
  if (!sessionColumns.has('display_id')) db.exec("ALTER TABLE sessions ADD COLUMN display_id TEXT NOT NULL DEFAULT ''");
  if (!sessionColumns.has('user_agent')) db.exec("ALTER TABLE sessions ADD COLUMN user_agent TEXT NOT NULL DEFAULT ''");
  db.exec("UPDATE sessions SET display_id=lower(hex(randomblob(16))) WHERE display_id=''");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS sessions_display_id ON sessions(display_id) WHERE display_id<>''");
  for (const [table, definitions] of [
    ['owner_applications', [
      ['property_email', "TEXT NOT NULL DEFAULT ''"],
      // Owner answers to the admin-managed venue policy items: {itemId: {allowed, days}}.
      ['policy_answers', "TEXT NOT NULL DEFAULT '{}'"],
    ]],
    ['venues', [
      ['policy_answers', "TEXT NOT NULL DEFAULT '{}'"],
    ]],
    // English version of each legal document, shown to users who chose English.
    ['legal_documents', [
      ['sections_en', "TEXT NOT NULL DEFAULT '[]'"],
      ['updated_at_en', "TEXT NOT NULL DEFAULT ''"],
    ]],
  ]) {
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) {
      const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
      for (const [name, definition] of definitions) {
        if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
      }
    }
  }
  for (const table of ['provider_services', 'service_bookings']) {
    const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
    for (const column of ['vehicle_type', 'decoration_package']) {
      if (!columns.has(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
    }
    for (const table of ['bookings', 'service_bookings']) {
      const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
      if (!columns.has('cancellation_allowed')) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN cancellation_allowed INTEGER NOT NULL DEFAULT 1 CHECK (cancellation_allowed IN (0,1))`);
      }
    }
    if (table === 'provider_services' && !columns.has('commission_rate')) {
      db.exec('ALTER TABLE provider_services ADD COLUMN commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100)');
      db.exec(`UPDATE provider_services SET commission_rate=COALESCE(
        (SELECT rate FROM provider_commissions WHERE provider_commissions.provider_id=provider_services.provider_id),10
      )`);
    }
    const serviceBookingColumns = new Set(db.prepare('PRAGMA table_info(service_bookings)').all().map((column) => column.name));
    if (!serviceBookingColumns.has('service_description')) {
      db.exec("ALTER TABLE service_bookings ADD COLUMN service_description TEXT NOT NULL DEFAULT ''");
    }
  }
  const serviceReviewColumns = new Set(db.prepare('PRAGMA table_info(service_reviews)').all().map((column) => column.name));
  if (!serviceReviewColumns.has('status')) {
    db.exec("ALTER TABLE service_reviews ADD COLUMN status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected'))");
  }
  if (!serviceReviewColumns.has('rejection_reason')) {
    db.exec("ALTER TABLE service_reviews ADD COLUMN rejection_reason TEXT NOT NULL DEFAULT ''");
  }
  seedVenuePolicyItems(db);
  // The date-change item drives customer reschedule requests, so it is a system item like cancellation.
  if (!db.prepare("SELECT 1 FROM venue_policy_items WHERE system_key='reschedule'").get()) {
    const at = new Date().toISOString();
    const updated = db.prepare("UPDATE venue_policy_items SET system_key='reschedule',kind='yes_no_days',active=1,updated_at=? WHERE id='vp-change'").run(at);
    if (!updated.changes) {
      db.prepare(`INSERT INTO venue_policy_items(id,label_ar,label_en,kind,system_key,position,active,created_at,updated_at)
        VALUES('vp-change','السماح بتغيير موعد الحجز','Booking date change allowed','yes_no_days','reschedule',
        (SELECT COALESCE(MAX(position),0)+1 FROM venue_policy_items),1,?,?)`).run(at, at);
    }
  }
  db.exec('DROP TABLE IF EXISTS booking_messages');
  db.prepare(`DELETE FROM notifications WHERE title='رسالة جديدة عن حجزك'`).run();
  const venueTypeColumnNames = new Set(db.prepare('PRAGMA table_info(venue_types)').all().map((column) => column.name));
  if (!venueTypeColumnNames.has('active')) {
    db.exec('ALTER TABLE venue_types ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))');
  }
  if (!venueTypeColumnNames.has('deleted')) {
    db.exec('ALTER TABLE venue_types ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1))');
  }
  const userColumnNames = new Set(db.prepare('PRAGMA table_info(users)').all().map((column) => column.name));
  // Phone and browser notifications; each account can turn them off on every device at once.
  if (!userColumnNames.has('push_enabled')) {
    db.exec("ALTER TABLE users ADD COLUMN push_enabled INTEGER NOT NULL DEFAULT 1 CHECK (push_enabled IN (0,1))");
  }
  db.exec(`CREATE TABLE IF NOT EXISTS push_broadcasts(
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    audience TEXT NOT NULL,
    recipients INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'sending' CHECK (status IN ('sending','sent','failed')),
    error TEXT NOT NULL DEFAULT '',
    created_by TEXT,
    created_at TEXT NOT NULL
  )`);
  if (!db.prepare('PRAGMA table_info(push_broadcasts)').all().some((column) => column.name === 'delivered')) {
    db.exec('ALTER TABLE push_broadcasts ADD COLUMN delivered INTEGER');
  }
  // Short account numbers the administrator and the support team use: C for customers, H for venue owners,
  // S for service providers. A number is never reused, and one account holds one per role it has.
  db.exec(`CREATE TABLE IF NOT EXISTS account_codes(
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('customer','owner','provider')),
    number INTEGER NOT NULL,
    code TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, role),
    UNIQUE (role, number)
  )`);
  // Phones and browsers registered with Firebase Cloud Messaging: one row per app installation or browser.
  const pushDevicesTable = (name) => `CREATE TABLE IF NOT EXISTS ${name}(
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform TEXT NOT NULL DEFAULT 'android' CHECK (platform IN ('android','ios','web')),
    device TEXT NOT NULL DEFAULT '',
    app_version TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    last_sent_at TEXT,
    last_error TEXT NOT NULL DEFAULT ''
  )`;
  db.exec(pushDevicesTable('push_devices'));
  // Databases from before browsers used Firebase allow only phones: rebuild the table, keeping every phone.
  if (!/'web'/.test(db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='push_devices'").get().sql)) {
    db.exec('BEGIN');
    try {
      db.exec(pushDevicesTable('push_devices_next'));
      db.exec(`INSERT INTO push_devices_next(token,user_id,platform,device,app_version,created_at,last_seen_at,last_sent_at,last_error)
        SELECT token,user_id,platform,device,app_version,created_at,last_seen_at,last_sent_at,last_error FROM push_devices`);
      db.exec('DROP TABLE push_devices');
      db.exec('ALTER TABLE push_devices_next RENAME TO push_devices');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS push_devices_user ON push_devices(user_id)');
  if (!userColumnNames.has('phone')) {
    db.exec("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
  }
  if (!userColumnNames.has('email_verified')) {
    db.exec("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0,1))");
  }
  if (!userColumnNames.has('phone_verified')) {
    db.exec("ALTER TABLE users ADD COLUMN phone_verified INTEGER NOT NULL DEFAULT 0 CHECK (phone_verified IN (0,1))");
  }
  if (!userColumnNames.has('phone_verified_at')) {
    db.exec("ALTER TABLE users ADD COLUMN phone_verified_at TEXT NOT NULL DEFAULT ''");
    // Until now a number typed at sign-up was marked verified without any code: none of them was checked.
    db.exec('UPDATE users SET phone_verified=0');
  }
  const venueColumns = db.prepare('PRAGMA table_info(venues)').all();
  if (!venueColumns.some((column) => column.name === 'governorate')) {
    db.exec("ALTER TABLE venues ADD COLUMN governorate TEXT NOT NULL DEFAULT ''");
  }
  const bookingColumnNames = new Set(db.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name));
  for (const [name, definition] of [
    ['deposit', 'REAL NOT NULL DEFAULT 0 CHECK (deposit >= 0)'],
    ['deposit_status', "TEXT NOT NULL DEFAULT ''"],
    // Shown to the customer and the owner only: the customer pays it in cash to the owner, outside the platform.
    ['cash_deposit', 'REAL NOT NULL DEFAULT 0 CHECK (cash_deposit >= 0)'],
    ['damage_claim', 'REAL NOT NULL DEFAULT 0 CHECK (damage_claim >= 0)'],
    ['damage_reason', "TEXT NOT NULL DEFAULT ''"],
    ['damage_awarded', 'REAL NOT NULL DEFAULT 0 CHECK (damage_awarded >= 0)'],
    ['refund_due', 'REAL NOT NULL DEFAULT 0 CHECK (refund_due >= 0)'],
    ['refund_status', "TEXT NOT NULL DEFAULT ''"],
    ['refund_reference', "TEXT NOT NULL DEFAULT ''"],
    ['cancellation_policy', "TEXT NOT NULL DEFAULT 'non_refundable'"],
    ['cancellation_days', 'INTEGER NOT NULL DEFAULT 1'],
    ['rental_refund', 'REAL NOT NULL DEFAULT 0 CHECK (rental_refund >= 0)'],
    // The owner's date-change policy when the booking was made: 0 = not allowed, N = up to N days before; -1 = older
    // bookings, which follow the venue's current answer.
    ['reschedule_days', 'INTEGER NOT NULL DEFAULT -1'],
    // One date change per booking, approved by the owner: '', pending, approved, rejected or expired.
    ['reschedule_status', "TEXT NOT NULL DEFAULT ''"],
    ['reschedule_date', "TEXT NOT NULL DEFAULT ''"],
    ['reschedule_from', "TEXT NOT NULL DEFAULT ''"],
    ['reschedule_reason', "TEXT NOT NULL DEFAULT ''"],
    ['reschedule_deadline', "TEXT NOT NULL DEFAULT ''"],
    ['reschedule_count', 'INTEGER NOT NULL DEFAULT 0'],
  ]) {
    if (!bookingColumnNames.has(name)) db.exec(`ALTER TABLE bookings ADD COLUMN ${name} ${definition}`);
  }
  if (!bookingColumnNames.has('payment_method')) {
    db.exec("ALTER TABLE bookings ADD COLUMN payment_method TEXT NOT NULL DEFAULT ''");
  }
  if (!bookingColumnNames.has('payment_receipt')) {
    db.exec("ALTER TABLE bookings ADD COLUMN payment_receipt TEXT NOT NULL DEFAULT ''");
  }
  // Every transfer receipt ever uploaded stays private, including ones later replaced or cleared from the booking.
  db.exec(`CREATE TABLE IF NOT EXISTS booking_receipts(
    path TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  db.exec(`INSERT OR IGNORE INTO booking_receipts(path,booking_id,created_at)
    SELECT payment_receipt,id,updated_at FROM bookings WHERE payment_receipt<>''`);
  // Refunds go back by bank transfer, to the account the customer gives here.
  db.exec(`CREATE TABLE IF NOT EXISTS customer_refund_accounts(
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    bank_name TEXT NOT NULL,
    account_name TEXT NOT NULL,
    account_number TEXT NOT NULL,
    iban TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  )`);
  // What customers read about a provider: a short introduction and the governorates they serve (none means all of Oman).
  db.exec(`CREATE TABLE IF NOT EXISTS provider_profiles(
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    bio TEXT NOT NULL DEFAULT '',
    governorates TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
  )`);
  // A provider's new payout account waits here until an administrator approves it.
  db.exec(`CREATE TABLE IF NOT EXISTS payout_account_requests(
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    bank_name TEXT NOT NULL,
    account_name TEXT NOT NULL,
    account_number TEXT NOT NULL,
    iban TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    reviewed_at TEXT,
    reviewed_by TEXT
  )`);
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS payout_account_requests_pending
    ON payout_account_requests(user_id) WHERE status='pending'`);
  if (!bookingColumnNames.has('payment_review_status')) {
    db.exec("ALTER TABLE bookings ADD COLUMN payment_review_status TEXT NOT NULL DEFAULT ''");
  }
  if (!bookingColumnNames.has('payment_review_reason')) {
    db.exec("ALTER TABLE bookings ADD COLUMN payment_review_reason TEXT NOT NULL DEFAULT ''");
  }
  if (!bookingColumnNames.has('commission_rate')) {
    db.exec("ALTER TABLE bookings ADD COLUMN commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100)");
    db.exec(`UPDATE bookings SET commission_rate=COALESCE(
      (SELECT commission_rate FROM venues WHERE venues.id=bookings.venue_id),10
    )`);
  }
  // Transfers used to go to the venue's own account; from 2027-01 they go to the platform's, which reviews the receipt
  // and pays the owner or provider with their other dues. transfer_to='platform' marks those.
  if (!bookingColumnNames.has('transfer_to')) db.exec("ALTER TABLE bookings ADD COLUMN transfer_to TEXT NOT NULL DEFAULT ''");
  const serviceTransferColumns = new Set(db.prepare('PRAGMA table_info(service_bookings)').all().map((column) => column.name));
  for (const name of ['payment_method', 'payment_receipt', 'payment_review_status', 'payment_review_reason', 'transfer_to']) {
    if (!serviceTransferColumns.has(name)) db.exec(`ALTER TABLE service_bookings ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
  }
  const venueColumnNames = new Set(db.prepare('PRAGMA table_info(venues)').all().map((column) => column.name));
  for (const [name, definition] of [
    ['venue_number', "TEXT NOT NULL DEFAULT ''"],
    ['license_number', "TEXT NOT NULL DEFAULT ''"],
    ['policies', "TEXT NOT NULL DEFAULT ''"],
    ['change_policy', "TEXT NOT NULL DEFAULT ''"],
    ['installment_details', "TEXT NOT NULL DEFAULT ''"],
    ['packages', "TEXT NOT NULL DEFAULT '[]'"],
    ['booking_start', "TEXT NOT NULL DEFAULT '17:00'"],
    ['booking_end', "TEXT NOT NULL DEFAULT '23:00'"],
    ['deposit', 'REAL NOT NULL DEFAULT 0 CHECK (deposit >= 0)'],
    ['cancellation_policy', "TEXT NOT NULL DEFAULT 'non_refundable'"],
    ['cancellation_days', 'INTEGER NOT NULL DEFAULT 1'],
    ['commission_rate', 'REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100)'],
    ['latitude', 'REAL'],
    ['longitude', 'REAL'],
    ['is_featured', 'INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0, 1))'],
    ['offer_title', "TEXT NOT NULL DEFAULT ''"],
    ['offer_description', "TEXT NOT NULL DEFAULT ''"],
    ['offer_expires_at', "TEXT NOT NULL DEFAULT ''"],
    ['bank_name', "TEXT NOT NULL DEFAULT ''"],
    ['bank_account_name', "TEXT NOT NULL DEFAULT ''"],
    ['bank_iban', "TEXT NOT NULL DEFAULT ''"],
    ['bank_account_number', "TEXT NOT NULL DEFAULT ''"],
    ['setup_complete', 'INTEGER NOT NULL DEFAULT 1 CHECK (setup_complete IN (0, 1))'],
    ['instant_booking', 'INTEGER NOT NULL DEFAULT 0 CHECK (instant_booking IN (0, 1))'],
  ]) {
    if (!venueColumnNames.has(name)) db.exec(`ALTER TABLE venues ADD COLUMN ${name} ${definition}`);
  }
  // The owner's account number used to live only on the application. Copy it to the venue whose bank matches.
  if (!venueColumnNames.has('bank_account_number')) {
    db.exec(`UPDATE venues SET bank_account_number=COALESCE((SELECT a.bank_account_number FROM owner_applications a
      WHERE a.user_id=venues.owner_id AND (a.bank_name=venues.bank_name OR (a.bank_iban<>'' AND a.bank_iban=venues.bank_iban))
      ORDER BY a.created_at DESC LIMIT 1),'') WHERE owner_id IS NOT NULL`);
  }
  // Why the owner closed a day: an outside booking, maintenance, a private event...
  const blockedDateColumns = new Set(db.prepare('PRAGMA table_info(venue_unavailable_dates)').all().map((column) => column.name));
  if (!blockedDateColumns.has('reason')) db.exec("ALTER TABLE venue_unavailable_dates ADD COLUMN reason TEXT NOT NULL DEFAULT ''");
  if (!blockedDateColumns.has('note')) db.exec("ALTER TABLE venue_unavailable_dates ADD COLUMN note TEXT NOT NULL DEFAULT ''");
  // The administration's written reply to a support request or contact message.
  for (const table of ['support_tickets', 'contact_messages']) {
    const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
    if (!columns.has('reply')) db.exec(`ALTER TABLE ${table} ADD COLUMN reply TEXT NOT NULL DEFAULT ''`);
    if (!columns.has('replied_at')) db.exec(`ALTER TABLE ${table} ADD COLUMN replied_at TEXT`);
  }
  let venueNumber = Number(db.prepare(`SELECT MAX(CAST(SUBSTR(venue_number,5) AS INTEGER)) AS number
    FROM venues WHERE venue_number GLOB 'ONS-[0-9]*'`).get().number) || 0;
  const assignVenueNumber = db.prepare('UPDATE venues SET venue_number=? WHERE id=?');
  for (const row of db.prepare("SELECT id FROM venues WHERE venue_number='' ORDER BY created_at,id").all()) {
    venueNumber += 1;
    assignVenueNumber.run(`ONS-${String(venueNumber).padStart(6, '0')}`, row.id);
  }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS venues_number_unique ON venues(venue_number) WHERE venue_number <> ''");
  if (!venueColumnNames.has('commission_rate')) {
    const hasLegacyPlanTables = db.prepare(`SELECT COUNT(*) AS count FROM sqlite_master
      WHERE type='table' AND name IN ('subscriptions','subscription_plans')`).get().count === 2;
    if (hasLegacyPlanTables) {
      db.exec(`UPDATE venues SET commission_rate=COALESCE(
        (SELECT p.commission_rate FROM subscriptions s
         JOIN subscription_plans p ON p.plan=s.plan WHERE s.owner_id=venues.owner_id),
        10
      )`);
    } else if (userColumnNames.has('commission_rate')) {
      db.exec(`UPDATE venues SET commission_rate=COALESCE(
        (SELECT u.commission_rate FROM users u WHERE u.id=venues.owner_id),10
      )`);
    }
  }
  db.exec('DROP TABLE IF EXISTS subscriptions; DROP TABLE IF EXISTS subscription_plans;');
  const reviewColumnNames = new Set(db.prepare('PRAGMA table_info(reviews)').all().map((column) => column.name));
  if (!reviewColumnNames.has('criteria')) db.exec("ALTER TABLE reviews ADD COLUMN criteria TEXT NOT NULL DEFAULT '{}'");
}

export function migrateProviderCategoryConstraints(db) {
  const schemas = db.prepare(`SELECT name,sql FROM sqlite_master WHERE type='table' AND name IN ('provider_categories','provider_services')`).all();
  const needsMigration = schemas.some((row) => /category.*CHECK|CHECK.*category/i.test(row.sql || ''));
  if (!needsMigration) return;
  db.exec('PRAGMA foreign_keys=OFF');
  db.exec('BEGIN');
  try {
    db.exec(`CREATE TABLE provider_categories_dynamic (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      PRIMARY KEY (user_id, category)
    )`);
    db.exec('INSERT INTO provider_categories_dynamic(user_id,category) SELECT user_id,category FROM provider_categories');
    db.exec('DROP TABLE provider_categories');
    db.exec('ALTER TABLE provider_categories_dynamic RENAME TO provider_categories');

    db.exec(`CREATE TABLE provider_services_dynamic (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES users(id),
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      vehicle_type TEXT NOT NULL DEFAULT '',
      decoration_package TEXT NOT NULL DEFAULT '',
      price REAL NOT NULL CHECK (price > 0),
      commission_rate REAL NOT NULL DEFAULT 10 CHECK (commission_rate >= 0 AND commission_rate <= 100),
      start TEXT NOT NULL,
      end TEXT NOT NULL,
      cancellation_policy TEXT NOT NULL CHECK (cancellation_policy IN ('non_refundable', 'deadline')),
      cancellation_days INTEGER NOT NULL CHECK (cancellation_days BETWEEN 1 AND 365),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);
    db.exec(`INSERT INTO provider_services_dynamic(id,provider_id,category,name,description,vehicle_type,decoration_package,price,commission_rate,start,end,cancellation_policy,cancellation_days,active,created_at,updated_at)
      SELECT id,provider_id,category,name,description,COALESCE(vehicle_type,''),COALESCE(decoration_package,''),price,
        COALESCE((SELECT rate FROM provider_commissions WHERE provider_commissions.provider_id=provider_services.provider_id),10),
        start,end,cancellation_policy,cancellation_days,active,created_at,updated_at
      FROM provider_services`);
    db.exec('DROP TABLE provider_services');
    db.exec('ALTER TABLE provider_services_dynamic RENAME TO provider_services');
    db.exec('CREATE INDEX IF NOT EXISTS provider_services_owner ON provider_services(provider_id)');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys=ON');
  }
}

// Default venue policy items. Seeded once; the admin can edit, reorder or delete them afterwards
// (the cancellation and date-change items can be edited but not deleted, because they drive refunds and reschedules).
function seedVenuePolicyItems(db) {
  const seeded = db.prepare("SELECT 1 FROM venue_policy_items WHERE system_key='cancellation'").get();
  if (seeded) return;
  const at = new Date().toISOString();
  const insert = db.prepare(`INSERT OR IGNORE INTO venue_policy_items(id,label_ar,label_en,kind,system_key,position,active,created_at,updated_at)
    VALUES(?,?,?,?,?,?,1,?,?)`);
  insert.run('vp-children', 'السماح بدخول الأطفال', 'Children allowed', 'yes_no', null, 1, at, at);
  insert.run('vp-pets', 'اصطحاب الحيوانات الأليفة', 'Pets allowed', 'yes_no', null, 2, at, at);
  insert.run('vp-cancellation', 'السماح بإلغاء الحجز', 'Booking cancellation allowed', 'yes_no_days', 'cancellation', 3, at, at);
  insert.run('vp-change', 'السماح بتغيير موعد الحجز', 'Booking date change allowed', 'yes_no_days', null, 4, at, at);
}
