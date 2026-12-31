// Services written by providers reach customers only after an administrator approves them,
// as venues do: a new service stays hidden until approved, and a change to a published service
// waits beside the live one, which customers keep seeing until the change is approved.
// Pausing and resuming a service is not a change of content and applies at once.

export const SERVICE_FIELDS = ['category', 'name', 'description', 'vehicle_type', 'decoration_package', 'price', 'start', 'end',
  'cancellation_policy', 'cancellation_days'];

const FIELD_LABELS = {
  category: 'النوع', name: 'الاسم', description: 'الوصف', vehicle_type: 'نوع السيارة', decoration_package: 'باقة الزينة',
  price: 'السعر', start: 'وقت البداية', end: 'وقت النهاية', cancellation_policy: 'سياسة الإلغاء', cancellation_days: 'مهلة الإلغاء',
};

export function ensureServiceReviewSchema(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(provider_services)').all().map((column) => column.name));
  // Services that existed before reviews were introduced are already public, so they count as approved.
  if (!columns.has('review_status')) {
    db.exec("ALTER TABLE provider_services ADD COLUMN review_status TEXT NOT NULL DEFAULT 'approved' CHECK (review_status IN ('pending','approved','rejected'))");
  }
  if (!columns.has('review_note')) db.exec("ALTER TABLE provider_services ADD COLUMN review_note TEXT NOT NULL DEFAULT ''");
  if (!columns.has('requested_active')) {
    db.exec('ALTER TABLE provider_services ADD COLUMN requested_active INTEGER NOT NULL DEFAULT 1 CHECK (requested_active IN (0,1))');
  }
  db.exec(`CREATE TABLE IF NOT EXISTS provider_service_edits (
    service_id TEXT PRIMARY KEY REFERENCES provider_services(id) ON DELETE CASCADE,
    provider_id TEXT NOT NULL REFERENCES users(id),
    draft TEXT NOT NULL,
    submitted_at TEXT NOT NULL
  )`);
}

const same = (key, a, b) => (['price', 'cancellation_days'].includes(key) ? Number(a) === Number(b) : String(a ?? '') === String(b ?? ''));

function waitingDraft(db, serviceId) {
  const row = db.prepare('SELECT draft,submitted_at FROM provider_service_edits WHERE service_id=?').get(serviceId);
  return row ? { ...JSON.parse(row.draft), submitted_at: row.submitted_at } : null;
}

/** The provider sees what they wrote, with where it stands. */
export function serviceForProvider(db, service) {
  const draft = waitingDraft(db, service.id);
  const view = { ...service, ...(draft ? Object.fromEntries(SERVICE_FIELDS.map((key) => [key, draft[key]])) : {}) };
  if (service.review_status !== 'approved') view.active = service.requested_active;
  view.review_state = service.review_status === 'pending' ? 'pending_new' : service.review_status === 'rejected' ? 'rejected' : draft ? 'pending_edit' : '';
  return view;
}

/** The administrator sees the live service and, beside it, what waits. */
export function serviceForAdmin(db, service) {
  const draft = waitingDraft(db, service.id);
  if (!draft && service.review_status === 'approved') return service;
  return {
    ...service,
    review_state: service.review_status === 'pending' ? 'pending_new' : service.review_status === 'rejected' ? 'rejected' : 'pending_edit',
    ...(draft ? {
      pending_edit: {
        submitted_at: draft.submitted_at,
        changes: SERVICE_FIELDS.filter((key) => !same(key, service[key], draft[key]))
          .map((key) => ({ key, label: FIELD_LABELS[key], from: service[key], to: draft[key] })),
      },
    } : {}),
  };
}

export function createServiceReview({ db, getNow, transaction, notify, notifyAdmins, audit, HttpError }) {
  const draftOf = (serviceId) => waitingDraft(db, serviceId);

  /**
   * Saves what a provider wrote. Returns 'live' when nothing waits for review, 'pending' when it does.
   * `fields` has every key of SERVICE_FIELDS, already validated; `active` is what the provider asked for.
   */
  function submit({ providerId, existing, id, fields, active, commissionRate }) {
    const now = getNow().toISOString();
    return transaction(db, () => {
      if (!existing) {
        db.prepare(`INSERT INTO provider_services(id,provider_id,${SERVICE_FIELDS.join(',')},commission_rate,active,review_status,requested_active,created_at,updated_at)
          VALUES(?,?,${SERVICE_FIELDS.map(() => '?').join(',')},?,0,'pending',?,?,?)`)
          .run(id, providerId, ...SERVICE_FIELDS.map((key) => fields[key]), commissionRate, active ? 1 : 0, now, now);
        notifyAdmins(db, 'خدمة جديدة بانتظار المراجعة', `أضاف مقدم خدمة «${fields.name}». راجعها من صفحة مقدمي الخدمات.`);
        audit(db, providerId, `إرسال خدمة جديدة للمراجعة ${id}`);
        return 'pending';
      }
      if (existing.review_status !== 'approved') {
        // Not public yet: the provider keeps shaping it, and it goes back to the queue.
        db.prepare(`UPDATE provider_services SET ${SERVICE_FIELDS.map((key) => `${key}=?`).join(',')},review_status='pending',review_note='',
          requested_active=?,updated_at=? WHERE id=?`).run(...SERVICE_FIELDS.map((key) => fields[key]), active ? 1 : 0, now, id);
        if (existing.review_status === 'rejected') {
          notifyAdmins(db, 'خدمة معدّلة بانتظار المراجعة', `عدّل مقدم الخدمة «${fields.name}» بعد رفضها وأعاد إرسالها.`);
        }
        audit(db, providerId, `تحديث خدمة بانتظار المراجعة ${id}`);
        return 'pending';
      }
      if (Boolean(existing.active) !== active) {
        db.prepare('UPDATE provider_services SET active=?,updated_at=? WHERE id=?').run(active ? 1 : 0, now, id);
        audit(db, providerId, `${active ? 'تشغيل' : 'إيقاف'} الخدمة ${id}`);
      }
      const changed = SERVICE_FIELDS.some((key) => !same(key, existing[key], fields[key]));
      if (!changed) {
        // Writing back the published values withdraws a change that was waiting.
        db.prepare('DELETE FROM provider_service_edits WHERE service_id=?').run(id);
        return 'live';
      }
      const waiting = draftOf(id);
      db.prepare(`INSERT INTO provider_service_edits(service_id,provider_id,draft,submitted_at) VALUES(?,?,?,?)
        ON CONFLICT(service_id) DO UPDATE SET draft=excluded.draft,submitted_at=excluded.submitted_at`)
        .run(id, providerId, JSON.stringify(Object.fromEntries(SERVICE_FIELDS.map((key) => [key, fields[key]]))), now);
      if (!waiting || SERVICE_FIELDS.some((key) => !same(key, waiting[key], fields[key]))) {
        notifyAdmins(db, 'تعديل خدمة بانتظار المراجعة', `طلب مقدم خدمة تعديل «${existing.name}». تبقى الخدمة كما هي للعملاء حتى توافق.`);
      }
      audit(db, providerId, `إرسال تعديل الخدمة ${id} للمراجعة`);
      return 'pending';
    });
  }

  /** An administrator approves or rejects what waits on a service. */
  function decide({ serviceId, approve, reason, actorId }) {
    return transaction(db, () => {
      const service = db.prepare('SELECT * FROM provider_services WHERE id=?').get(serviceId);
      if (!service) throw new HttpError(404, 'الخدمة غير موجودة.', 'not_found');
      const draft = draftOf(serviceId);
      const isNew = service.review_status === 'pending';
      if (!isNew && !draft) throw new HttpError(409, 'لا يوجد ما ينتظر المراجعة في هذه الخدمة.', 'nothing_to_review');
      const now = getNow().toISOString();
      if (approve) {
        if (isNew) {
          db.prepare("UPDATE provider_services SET review_status='approved',review_note='',active=requested_active,updated_at=? WHERE id=?").run(now, serviceId);
        }
        if (draft) {
          db.prepare(`UPDATE provider_services SET ${SERVICE_FIELDS.map((key) => `${key}=?`).join(',')},updated_at=? WHERE id=?`)
            .run(...SERVICE_FIELDS.map((key) => draft[key]), now, serviceId);
          db.prepare('DELETE FROM provider_service_edits WHERE service_id=?').run(serviceId);
        }
        const name = draft?.name || service.name;
        notify(db, service.provider_id, isNew ? 'اعتُمدت خدمتك' : 'اعتُمد تعديل خدمتك',
          isNew ? `اعتمدت الإدارة «${name}»${service.requested_active ? ' وصارت ظاهرة للعملاء' : '، وهي متوقفة حتى تشغّلها'}.` : `اعتمدت الإدارة تعديلات «${name}» وظهرت للعملاء.`);
        audit(db, actorId, `${isNew ? 'اعتماد الخدمة' : 'اعتماد تعديل الخدمة'} ${serviceId}`);
        return;
      }
      if (draft) db.prepare('DELETE FROM provider_service_edits WHERE service_id=?').run(serviceId);
      if (isNew) db.prepare("UPDATE provider_services SET review_status='rejected',review_note=?,updated_at=? WHERE id=?").run(reason, now, serviceId);
      notify(db, service.provider_id, isNew ? 'لم تُعتمد خدمتك' : 'لم يُعتمد تعديل خدمتك',
        isNew ? `لم تعتمد الإدارة «${service.name}». السبب: ${reason}. عدّلها وأعد إرسالها.`
          : `بقيت «${service.name}» كما كانت. السبب: ${reason}.`, '', { email: true, whatsapp: true });
      audit(db, actorId, `${isNew ? 'رفض الخدمة' : 'رفض تعديل الخدمة'} ${serviceId}: ${reason}`);
    });
  }

  return { submit, decide, forProvider: (service) => serviceForProvider(db, service) };
}
