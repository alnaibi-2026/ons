export function ensureEnterpriseSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'active',
      timezone TEXT NOT NULL DEFAULT 'Asia/Muscat',
      currency TEXT NOT NULL DEFAULT 'OMR',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS organization_members (
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      PRIMARY KEY (organization_id,user_id)
    );
    CREATE TABLE IF NOT EXISTS branches (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS enterprise_crm_contacts (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      stage TEXT NOT NULL DEFAULT 'lead',
      value REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS enterprise_contracts (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      party_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      template TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      signature_status TEXT NOT NULL DEFAULT 'unsigned',
      starts_on TEXT NOT NULL DEFAULT '',
      ends_on TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS enterprise_quotations (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      customer_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      subtotal REAL NOT NULL DEFAULT 0,
      tax REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      valid_until TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS enterprise_employees (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'staff',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS enterprise_attendance (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      employee_id TEXT NOT NULL REFERENCES enterprise_employees(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'present',
      check_in TEXT NOT NULL DEFAULT '',
      check_out TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS enterprise_workflows (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      definition TEXT NOT NULL DEFAULT '{}',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS enterprise_tasks (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      assignee_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'todo',
      priority TEXT NOT NULL DEFAULT 'normal',
      due_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS enterprise_resources (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      resource_type TEXT NOT NULL DEFAULT 'equipment',
      status TEXT NOT NULL DEFAULT 'available',
      quantity INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS enterprise_invoices (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      customer_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      subtotal REAL NOT NULL DEFAULT 0,
      tax REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      due_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS loyalty_accounts (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      customer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      points INTEGER NOT NULL DEFAULT 0,
      level TEXT NOT NULL DEFAULT 'member',
      updated_at TEXT NOT NULL,
      UNIQUE (organization_id,customer_user_id)
    );
    CREATE TABLE IF NOT EXISTS loyalty_transactions (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      customer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      points INTEGER NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS enterprise_integrations (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0,
      configuration TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL,
      UNIQUE (organization_id,provider)
    );
    CREATE TABLE IF NOT EXISTS enterprise_ai_insights (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      insight_type TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      created_at TEXT NOT NULL
    );
  `);
}

export async function handleEnterpriseApi(context) {
  const {
    req, res, url, db, user,
    jsonResponse, readJson, getNow, randomId, saveAudit,
    validateText, dbTransaction, requireRole, HttpError, httpErrorIf,
  } = context;
  const method = req.method || 'GET';
  const pathname = url.pathname;
  if (!pathname.startsWith('/api/enterprise/')) return false;

  const slugify = (value) => String(value || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || `org-${randomId(6).toLowerCase()}`;

  const normalizeField = (field, value, required = false) => {
    if (['active', 'enabled'].includes(field)) {
      httpErrorIf(![true, false, 0, 1].includes(value), 400, `قيمة ${field} غير صالحة.`, 'invalid_input');
      return Number(Boolean(value));
    }
    if (['value', 'subtotal', 'tax', 'total', 'quantity', 'points'].includes(field)) {
      const number = Number(value);
      httpErrorIf(!Number.isFinite(number) || number < 0, 400, `قيمة ${field} غير صالحة.`, 'invalid_input');
      if (['quantity', 'points'].includes(field)) {
        httpErrorIf(!Number.isInteger(number), 400, `قيمة ${field} يجب أن تكون عددًا صحيحًا.`, 'invalid_input');
      }
      return number;
    }
    if (value === null && !required) return null;
    httpErrorIf(typeof value !== 'string', 400, `قيمة ${field} غير صالحة.`, 'invalid_input');
    const text = validateText(value, field, { min: required ? 1 : 0, max: ['body', 'definition', 'configuration', 'notes'].includes(field) ? 20000 : 500 });
    if (['definition', 'configuration'].includes(field)) {
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new HttpError(400, `يجب أن تكون قيمة ${field} بصيغة JSON صحيحة.`, 'invalid_json');
      }
      httpErrorIf(!parsed || typeof parsed !== 'object' || Array.isArray(parsed), 400, `يجب أن تكون قيمة ${field} كائن JSON.`, 'invalid_json');
      const hasCredential = (value) => Object.entries(value).some(([key, child]) =>
        /secret|token|password|api.?key|credential|private.?key/i.test(key)
        || (child && typeof child === 'object' && hasCredential(child)));
      httpErrorIf(field === 'configuration' && hasCredential(parsed), 400,
        'لا تحفظ مفاتيح أو بيانات اعتماد داخل إعدادات التكامل؛ استخدم إعدادات الخادم السرية.', 'sensitive_integration_config');
      return JSON.stringify(parsed);
    }
    return text;
  };

  const accessibleOrganizationIds = (userRole = user.role) => {
    if (userRole === 'admin') {
      return db.prepare('SELECT id FROM organizations ORDER BY created_at').all().map((row) => row.id);
    }
    if (userRole === 'owner') {
      return db.prepare(`SELECT id FROM organizations
        WHERE owner_user_id=? OR id IN (
          SELECT organization_id FROM organization_members
          WHERE user_id=? AND status='active' AND role IN ('owner','manager','staff')
        )
        ORDER BY created_at`).all(user.id, user.id).map((row) => row.id);
    }
    return [];
  };

  const ensureOrganizationAccess = (organizationId) => {
    httpErrorIf(!organizationId, 400, 'اختر المؤسسة أو الفرع المتعلق بالعملية.', 'organization_required');
    httpErrorIf(!accessibleOrganizationIds().includes(organizationId), 403, 'لا تملك صلاحية الوصول لهذه المؤسسة.', 'forbidden');
  };

  const ensureBranchOrganization = (branchId, organizationId) => {
    if (!branchId) return;
    httpErrorIf(!db.prepare('SELECT 1 FROM branches WHERE id=? AND organization_id=?').get(branchId, organizationId),
      400, 'الفرع المحدد لا يتبع المؤسسة.', 'invalid_branch');
  };

  if (method === 'GET' && pathname === '/api/enterprise/bootstrap') {
    const ids = accessibleOrganizationIds();
    const placeholders = ids.length ? `IN (${ids.map(() => '?').join(',')})` : 'IN (NULL)';
    const organizationArgs = ids.length ? ids : [];
    const list = (table, orderBy = 'created_at') => db.prepare(`SELECT * FROM ${table} WHERE organization_id ${placeholders} ORDER BY ${orderBy} DESC LIMIT 500`).all(...organizationArgs);
    const allOrganizations = user.role === 'admin'
      ? db.prepare('SELECT * FROM organizations ORDER BY created_at DESC').all()
      : db.prepare(`SELECT o.* FROM organizations o
          LEFT JOIN organization_members m ON m.organization_id=o.id
          WHERE o.owner_user_id=? OR (m.user_id=? AND m.status='active') ORDER BY o.created_at DESC`).all(user.id, user.id);
    const loyaltyCustomer = user.role === 'customer'
      ? db.prepare('SELECT * FROM loyalty_accounts WHERE customer_user_id=? ORDER BY updated_at DESC').all(user.id)
      : [];
    return jsonResponse(res, 200, {
      organizations: allOrganizations,
      branches: ids.length ? list('branches') : [],
      crm: ids.length ? list('enterprise_crm_contacts') : [],
      contracts: ids.length ? list('enterprise_contracts') : [],
      quotations: ids.length ? list('enterprise_quotations') : [],
      employees: ids.length ? list('enterprise_employees') : [],
      attendance: ids.length ? list('enterprise_attendance') : [],
      workflows: ids.length ? list('enterprise_workflows') : [],
      tasks: ids.length ? list('enterprise_tasks') : [],
      resources: ids.length ? list('enterprise_resources') : [],
      invoices: ids.length ? list('enterprise_invoices') : [],
      integrations: ids.length ? list('enterprise_integrations', 'updated_at') : [],
      insights: ids.length ? list('enterprise_ai_insights') : [],
      loyalty: loyaltyCustomer,
      summary: {
        organizations: allOrganizations.length,
        branches: ids.length ? list('branches').length : 0,
        contacts: ids.length ? list('enterprise_crm_contacts').length : 0,
        contracts: ids.length ? list('enterprise_contracts').length : 0,
        quotations: ids.length ? list('enterprise_quotations').length : 0,
        openTasks: ids.length
          ? db.prepare(`SELECT COUNT(*) AS n FROM enterprise_tasks WHERE organization_id ${placeholders} AND status!='done'`).get(...organizationArgs).n
          : 0,
        invoices: ids.length ? list('enterprise_invoices').length : 0,
      },
    });
  }

  if (pathname === '/api/enterprise/organizations') {
    requireRole(user, ['admin', 'owner']);
    if (method === 'GET') {
      const organizations = user.role === 'admin'
        ? db.prepare('SELECT * FROM organizations ORDER BY created_at DESC').all()
        : db.prepare(`SELECT DISTINCT o.* FROM organizations o
            LEFT JOIN organization_members m ON m.organization_id=o.id
            WHERE o.owner_user_id=? OR (m.user_id=? AND m.status='active') ORDER BY o.created_at DESC`).all(user.id, user.id);
      return jsonResponse(res, 200, { items: organizations });
    }
    if (method === 'POST') {
      requireRole(user, ['admin']);
      const body = await readJson(req);
      httpErrorIf(!body || typeof body !== 'object' || Array.isArray(body), 400, 'صيغة الطلب غير صالحة.', 'invalid_input');
      const name = validateText(body.name, 'اسم المؤسسة', { min: 2, max: 120 });
      const slug = String(body.slug || slugify(name)).toLowerCase();
      httpErrorIf(!/^[a-z0-9-]+$/.test(slug), 400, 'المعرّف المختصر يحتوي أحرفًا غير صالحة.', 'invalid_slug');
      httpErrorIf(db.prepare('SELECT 1 FROM organizations WHERE slug=?').get(slug), 409, 'المعرّف المختصر مستخدم.', 'slug_exists');
      const ownerId = body.owner_user_id ? String(body.owner_user_id) : null;
      if (ownerId) {
        const owner = db.prepare("SELECT id FROM users WHERE id=? AND role='owner' AND active=1").get(ownerId);
        httpErrorIf(!owner, 400, 'اختر حساب مالك قاعة نشطًا.', 'invalid_organization_owner');
      }
      const now = getNow().toISOString();
      const id = randomId();
      dbTransaction(db, () => {
        db.prepare(`INSERT INTO organizations(id,name,slug,owner_user_id,status,timezone,currency,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?)`).run(
          id, name, slug, ownerId,
          body.status === 'inactive' ? 'inactive' : 'active',
          validateText(body.timezone || 'Asia/Muscat', 'المنطقة الزمنية', { max: 80 }),
          validateText(body.currency || 'OMR', 'العملة', { max: 12 }), now, now,
        );
        db.prepare(`INSERT INTO organization_members(organization_id,user_id,role,status,created_at)
          VALUES(?,?,?,?,?)`).run(id, user.id, 'super_admin', 'active', now);
        if (ownerId) {
          db.prepare(`INSERT INTO organization_members(organization_id,user_id,role,status,created_at)
            VALUES(?,?,?,?,?)`).run(id, ownerId, 'owner', 'active', now);
        }
      });
      saveAudit(db, user.id, `إنشاء مؤسسة Enterprise ${name}`);
      return jsonResponse(res, 201, { organization: db.prepare('SELECT * FROM organizations WHERE id=?').get(id) });
    }
  }

  const collectionSpecs = {
    branches: {
      table: 'branches', fields: ['name', 'city', 'address', 'status'],
      required: ['name'],
      defaults: { city: '', address: '', status: 'active' },
      timestamps: 'created_updated',
    },
    crm: {
      table: 'enterprise_crm_contacts', fields: ['name', 'email', 'phone', 'stage', 'value', 'notes'],
      required: ['name'],
      defaults: { email: '', phone: '', stage: 'lead', value: 0, notes: '' },
      timestamps: 'created_updated',
    },
    contracts: {
      table: 'enterprise_contracts', fields: ['title', 'party_name', 'status', 'template', 'body', 'signature_status', 'starts_on', 'ends_on'],
      required: ['title'],
      defaults: { party_name: '', status: 'draft', template: '', body: '', signature_status: 'unsigned', starts_on: '', ends_on: '' },
      timestamps: 'created_updated',
    },
    quotations: {
      table: 'enterprise_quotations', fields: ['customer_name', 'status', 'subtotal', 'tax', 'total', 'valid_until'],
      required: ['customer_name'],
      defaults: { status: 'draft', subtotal: 0, tax: 0, total: 0, valid_until: '' },
      timestamps: 'created_updated',
    },
    employees: {
      table: 'enterprise_employees', fields: ['branch_id', 'name', 'email', 'role', 'status'],
      required: ['name'],
      defaults: { branch_id: null, email: '', role: 'staff', status: 'active' },
      timestamps: 'created_updated',
    },
    attendance: {
      table: 'enterprise_attendance', fields: ['employee_id', 'date', 'status', 'check_in', 'check_out'],
      required: ['employee_id', 'date'],
      defaults: { status: 'present', check_in: '', check_out: '' },
      timestamps: 'created',
    },
    workflows: {
      table: 'enterprise_workflows', fields: ['name', 'trigger_type', 'definition', 'active'],
      required: ['name', 'trigger_type'],
      defaults: { definition: '{}', active: 1 },
      timestamps: 'created_updated',
    },
    tasks: {
      table: 'enterprise_tasks', fields: ['title', 'assignee_user_id', 'status', 'priority', 'due_at'],
      required: ['title'],
      defaults: { assignee_user_id: null, status: 'todo', priority: 'normal', due_at: '' },
      timestamps: 'created_updated',
    },
    resources: {
      table: 'enterprise_resources', fields: ['branch_id', 'name', 'resource_type', 'status', 'quantity'],
      required: ['name'],
      defaults: { branch_id: null, resource_type: 'equipment', status: 'available', quantity: 1 },
      timestamps: 'created_updated',
    },
    invoices: {
      table: 'enterprise_invoices', fields: ['customer_name', 'status', 'subtotal', 'tax', 'total', 'due_at'],
      required: ['customer_name'],
      defaults: { status: 'draft', subtotal: 0, tax: 0, total: 0, due_at: '' },
      timestamps: 'created_updated',
    },
    integrations: {
      table: 'enterprise_integrations', fields: ['provider', 'enabled', 'configuration'],
      required: ['provider'],
      defaults: { enabled: 0, configuration: '{}' },
      timestamps: 'updated',
    },
    insights: {
      table: 'enterprise_ai_insights', fields: ['insight_type', 'title', 'summary', 'status'],
      required: ['insight_type', 'title'],
      defaults: { summary: '', status: 'draft' },
      timestamps: 'created',
    },
    loyalty: {
      table: 'loyalty_accounts', fields: ['customer_user_id', 'points', 'level'],
      required: ['customer_user_id'],
      defaults: { points: 0, level: 'member' },
      timestamps: 'updated',
    },
  };

  for (const [key, spec] of Object.entries(collectionSpecs)) {
    const base = `/api/enterprise/${key}`;
    if (pathname === base || pathname.startsWith(`${base}/`)) {
      requireRole(user, ['admin', 'owner']);
      const id = pathname.startsWith(`${base}/`) ? pathname.slice(`${base}/`.length) : null;
      if (method === 'GET' && !id) {
        const organizations = accessibleOrganizationIds();
        const placeholders = organizations.length ? `IN (${organizations.map(() => '?').join(',')})` : 'IN (NULL)';
        const orderColumn = spec.timestamps === 'updated' ? 'updated_at' : 'created_at';
        const rows = organizations.length
          ? db.prepare(`SELECT * FROM ${spec.table} WHERE organization_id ${placeholders} ORDER BY ${orderColumn} DESC LIMIT 500`).all(...organizations)
          : [];
        return jsonResponse(res, 200, { items: rows });
      }
      if (method === 'GET' && id) {
        const row = db.prepare(`SELECT * FROM ${spec.table} WHERE id=?`).get(id);
        httpErrorIf(!row, 404, 'العنصر غير موجود.', 'not_found');
        ensureOrganizationAccess(row.organization_id);
        return jsonResponse(res, 200, { item: row });
      }
      if (method === 'POST' && !id) {
        const body = await readJson(req);
        httpErrorIf(!body || typeof body !== 'object' || Array.isArray(body), 400, 'صيغة الطلب غير صالحة.', 'invalid_input');
        ensureOrganizationAccess(body.organization_id);
        const now = getNow().toISOString();
        const itemId = randomId();
        const values = { ...spec.defaults };
        for (const field of spec.fields) {
          values[field] = normalizeField(field, Object.prototype.hasOwnProperty.call(body, field) ? body[field] : values[field], spec.required.includes(field));
        }
        if (spec.fields.includes('branch_id')) ensureBranchOrganization(values.branch_id, body.organization_id);
        if (key === 'attendance' && !db.prepare('SELECT 1 FROM enterprise_employees WHERE id=? AND organization_id=?').get(values.employee_id, body.organization_id)) {
          throw new HttpError(400, 'الموظف المحدد لا يتبع المؤسسة.', 'invalid_employee');
        }
        let insertColumns = ['id', 'organization_id', ...spec.fields];
        let timestampParams = [];
        if (spec.timestamps === 'created_updated') {
          insertColumns = [...insertColumns, 'created_at', 'updated_at'];
          timestampParams = [now, now];
        } else if (spec.timestamps === 'created') {
          insertColumns = [...insertColumns, 'created_at'];
          timestampParams = [now];
        } else if (spec.timestamps === 'updated') {
          insertColumns = [...insertColumns, 'updated_at'];
          timestampParams = [now];
        }
        const insertSql = `INSERT INTO ${spec.table}(${insertColumns.join(',')}) VALUES(${insertColumns.map(() => '?').join(',')})`;
        const params = [itemId, body.organization_id, ...spec.fields.map((field) => values[field]), ...timestampParams];
        db.prepare(insertSql).run(...params);
        saveAudit(db, user.id, `إضافة عنصر Enterprise إلى ${key}`);
        return jsonResponse(res, 201, { item: db.prepare(`SELECT * FROM ${spec.table} WHERE id=?`).get(itemId) });
      }
      if (method === 'PATCH' && id) {
        const existing = db.prepare(`SELECT * FROM ${spec.table} WHERE id=?`).get(id);
        httpErrorIf(!existing, 404, 'العنصر غير موجود.', 'not_found');
        ensureOrganizationAccess(existing.organization_id);
        const body = await readJson(req);
        httpErrorIf(!body || typeof body !== 'object' || Array.isArray(body), 400, 'صيغة الطلب غير صالحة.', 'invalid_input');
        const updates = [];
        const params = [];
        for (const field of spec.fields) {
          if (Object.prototype.hasOwnProperty.call(body, field)) {
            updates.push(`${field}=?`);
            params.push(normalizeField(field, body[field], spec.required.includes(field)));
          }
        }
        if (!updates.length) return jsonResponse(res, 200, { item: existing });
        if (spec.fields.includes('branch_id') && Object.prototype.hasOwnProperty.call(body, 'branch_id')) {
          ensureBranchOrganization(body.branch_id, existing.organization_id);
        }
        if (key === 'attendance' && Object.prototype.hasOwnProperty.call(body, 'employee_id')
          && !db.prepare('SELECT 1 FROM enterprise_employees WHERE id=? AND organization_id=?').get(body.employee_id, existing.organization_id)) {
          throw new HttpError(400, 'الموظف المحدد لا يتبع المؤسسة.', 'invalid_employee');
        }
        if (spec.timestamps === 'created_updated' || spec.timestamps === 'updated') {
          updates.push('updated_at=?');
          params.push(getNow().toISOString());
        }
        params.push(id);
        db.prepare(`UPDATE ${spec.table} SET ${updates.join(',')} WHERE id=?`).run(...params);
        saveAudit(db, user.id, `تحديث عنصر Enterprise في ${key}`);
        return jsonResponse(res, 200, { item: db.prepare(`SELECT * FROM ${spec.table} WHERE id=?`).get(id) });
      }
      if (method === 'DELETE' && id) {
        const existing = db.prepare(`SELECT * FROM ${spec.table} WHERE id=?`).get(id);
        httpErrorIf(!existing, 404, 'العنصر غير موجود.', 'not_found');
        ensureOrganizationAccess(existing.organization_id);
        db.prepare(`DELETE FROM ${spec.table} WHERE id=?`).run(id);
        saveAudit(db, user.id, `حذف عنصر Enterprise من ${key}`);
        return jsonResponse(res, 200, { ok: true });
      }
    }
  }

  throw new HttpError(404, 'المسار المطلوب غير موجود.', 'not_found');
}
