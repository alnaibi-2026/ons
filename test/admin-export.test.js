import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { strFromU8, unzipSync } from 'fflate';

async function adminApp() {
  const source = await readFile(new URL('../admin/admin.js', import.meta.url), 'utf8');
  const writer = await readFile(new URL('../node_modules/write-excel-file/bundle/write-excel-file.min.js', import.meta.url), 'utf8');
  let downloadedBlob;
  const anchor = { click() { this.clicked = true; }, remove() {} };
  const context = vm.createContext({
    document: { createElement: () => anchor, body: { append() {} } },
    URL: { createObjectURL(blob) { downloadedBlob = blob; return 'blob:test'; }, revokeObjectURL() {} },
    Blob, File, TextEncoder, TextDecoder, Uint8Array, setTimeout,
  });
  context.window = context;
  vm.runInContext(writer, context);
  vm.runInContext(source.slice(0, source.indexOf("document.addEventListener('click'")), context);
  return { context, anchor, getBlob: () => downloadedBlob };
}

test('admin panel omits organizations and branches without loading enterprise data', async () => {
  const { context } = await adminApp();
  vm.runInContext(`
    state.user = { name: 'Admin', email: 'admin@example.test' };
    state.data = { counts: {} };
    pageView = () => '';
    globalThis.requestedPaths = [];
    api = async (path) => {
      requestedPaths.push(path.split('?')[0]);
      if (path === '/api/bootstrap') return { user: state.user, counts: {} };
      if (path === '/api/reports') return { summary: {} };
      if (path.startsWith('/api/reports/period?from=')) return null;
      throw new Error('Unexpected request: ' + path);
    };
    render = () => {};
  `, context);
  const layout = vm.runInContext('layoutView()', context);
  assert.doesNotMatch(layout, /المؤسسات والفروع|data-page="enterprise"/);
  assert.match(layout, /data-page="venues"/);
  await vm.runInContext('refresh()', context);
  assert.deepEqual(Array.from(context.requestedPaths), ['/api/bootstrap', '/api/reports', '/api/reports/period']);
});

test('venue owner choices include approved customers and always keep the current owner', async () => {
  const { context } = await adminApp();
  const ids = (venue) => {
    context.venue = venue;
    return Array.from(vm.runInContext(`venueOwnerOptions([
      { id: 'customer', name: 'C', role: 'customer', roles: ['customer'], active: true },
      { id: 'dual', name: 'D', role: 'customer', roles: ['customer', 'owner'], active: true },
      { id: 'owner', name: 'O', role: 'owner', roles: ['owner'], active: true },
      { id: 'disabled', name: 'X', role: 'owner', roles: ['owner'], active: false },
    ], venue).map(([id]) => id)`, context));
  };
  assert.deepEqual(ids({ owner_id: 'dual' }), ['', 'dual', 'owner']);
  assert.deepEqual(ids({ owner_id: 'disabled' }), ['', 'dual', 'owner', 'disabled']);
  assert.deepEqual(ids({ owner_id: 'unlisted' }), ['', 'dual', 'owner', 'unlisted']);
});

test('admin session list marks the current session and escapes browser information', async () => {
  const { context } = await adminApp();
  vm.runInContext(`state.data = { platformSettings: {}, adminSessions: [
    { display_id: 'current', user_agent: '', created_at: '2026-01-01', expires_at: 1893456000, is_current: 1 },
    { display_id: 'other', user_agent: '<script>bad</script>', created_at: '2026-01-01', expires_at: 1893456000, is_current: 0 }
  ] };`, context);
  const html = vm.runInContext('settings()', context);
  assert.match(html, /الجلسة الحالية/);
  assert.match(html, /data-action="revoke-admin-session" data-id="other"/);
  assert.doesNotMatch(html, /data-id="current"/);
  assert.match(html, /&lt;script&gt;bad&lt;\/script&gt;/);
});

test('Excel export produces real columns, preserves phone numbers and treats formula-like text as text', async () => {
  const { context, anchor, getBlob } = await adminApp();
  vm.runInContext(`
    state.data = { users: [
      { name: '=Example', email: 'demo@example.test', phone: '+96800123456', role: 'customer',
        active: true, email_verified: false, phone_verified: false, session_count: 9, created_at: '2026-11-19' },
      { name: 'Other', email: 'other@example.test', phone: '123', role: 'owner', active: true }
    ] };
    state.filters.accounts = '+96800123456';
  `, context);

  assert.equal(vm.runInContext('filteredAccountRows().length', context), 1);
  await vm.runInContext("downloadAccountWorkbook('users.xlsx', accountExportRows())", context);
  assert.equal(anchor.download, 'users.xlsx');
  assert.equal(anchor.clicked, true);
  const blob = getBlob();
  assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
  const strings = files['xl/sharedStrings.xml'] ? strFromU8(files['xl/sharedStrings.xml']) : '';
  assert.match(sheet + strings, /الاسم/);
  assert.match(sheet + strings, /عدد الجلسات/);
  assert.match(sheet + strings, /\+96800123456/);
  assert.match(sheet + strings, /=Example/);
  assert.doesNotMatch(sheet, /<f[ >]/);
  assert.match(sheet, /<v>9<\/v>/);
  assert.doesNotMatch(sheet + strings, /other@example\.test/);
  assert.match(sheet, /rightToLeft="1"/);

  vm.runInContext(`state.report = { from: '2030-01-01', to: '2030-01-02', grouping: 'day', totals: { payment: { count: 1, amounts: { OMR: 12.5 } } },
    breakdown: [{ key: '2030-01-01', payment: { count: 1, amounts: { OMR: 12.5 } } }, { key: '2030-01-02' }],
    operations: [{ type: 'payment', day: '2030-01-01', time: '10:00', reference: 'RW-1', subject: '<b>قاعة</b>', party: 'سالم', amount: 12.5, currency: 'OMR', status: 'bank_card' }], activity: [] };`, context);
  await vm.runInContext("handlers['report-excel']()", context);
  assert.equal(anchor.download, 'ons-report-2030-01-01_2030-01-02.xlsx');
  const report = unzipSync(new Uint8Array(await getBlob().arrayBuffer()));
  assert.match(strFromU8(report['xl/worksheets/sheet3.xml']), /<v>12\.5<\/v>/, 'summary, days and operations are separate sheets');
  assert.ok(!report['xl/worksheets/sheet4.xml'], 'an empty table gets no sheet');
  assert.doesNotMatch(vm.runInContext('periodReport()', context), /<b>قاعة/);
});

test('Excel export rejects empty results and reports a missing writer', async () => {
  const { context } = await adminApp();
  await assert.rejects(vm.runInContext("downloadAccountWorkbook('users.xlsx', [])", context), /لا توجد حسابات/);
  vm.runInContext('window.writeXlsxFile = null', context);
  await assert.rejects(vm.runInContext("downloadAccountWorkbook('users.xlsx', [{ name: 'Test' }])", context), /تعذر تحميل مكتبة Excel/);
});

test('admin users page shows owner applications and their complete details and venue photos', async () => {
  const { context } = await adminApp();
  vm.runInContext(`
    state.user = { id: 'admin' };
    state.data = {
      users: [],
      ownerApplications: [{
        id: 'application-1', user_id: 'owner-1', account_email: 'owner@example.test',
        owner_type: 'individual', owner_full_name: 'مالك القاعة', phone: '+96891234567',
        property_email: 'venue@example.test', bank_name: 'بنك مسقط', bank_account_number: '123456',
        bank_alias: 'قاعة المالك', bank_iban: 'OM12TEST', account_holder_english: 'VENUE OWNER',
        policy_answers: { 'vp-children': { allowed: true }, 'vp-pets': { allowed: false }, 'vp-cancellation': { allowed: true, days: 7 }, 'vp-change': { allowed: false } }, venue_name_ar: 'قاعة النخيل', venue_name_en: 'Palm Hall',
        latitude: 23.681234, longitude: 58.182345,
        venue_description_ar: 'وصف القاعة', venue_description_en: 'Venue description',
        license_number: 'LIC-1', contact_phone_1: '+96891234567', contact_phone_2: '',
        property_type: 'قاعة مناسبات', country: 'سلطنة عمان', governorate: 'مسقط',
        city: 'السيب', village: 'الموالح', map_url: 'https://maps.example.test',
        venue_area: 900, rooms: 4, bathrooms: 6, amenities: 'مواقف وضيافة',
        status: 'pending', created_at: '2026-12-13T10:00:00.000Z',
        media: [{ id: 'application-photo', name: 'قاعة.jpg', path: '/media/application-photo.jpg', mime_type: 'image/jpeg' }],
      }],
      providerApplications: [],
      markets: [{ code: 'OM', currency_code: 'OMR' }],
      venues: [{
        owner_id: 'owner-1', name: 'قاعة النخيل', image: '/media/cover.jpg',
        type: 'قاعة مناسبات', status: 'review', governorate: 'مسقط', city: 'السيب', area: 'الموالح',
        capacity: 400, price: 250, booking_start: '17:00', booking_end: '23:00', deposit: 50,
        cancellation_policy: 'deadline', cancellation_days: 3, features: ['مواقف', 'ضيافة'],
        policies: 'ممنوع التدخين', bank_name: 'بنك مسقط', bank_account_name: 'مالك القاعة',
        bank_iban: 'OM12VENUE',
        media: [
          { kind: 'image', path: '/media/gallery.jpg', name: 'المدخل' },
          { kind: 'attachment', path: '/media/license.pdf', name: 'الترخيص البلدي.pdf' },
        ],
      }],
    };
  `, context);

  const usersPage = vm.runInContext('users()', context);
  const details = vm.runInContext('ownerApplicationDetails(state.data.ownerApplications[0])', context);
  assert.match(usersPage, /قاعة النخيل/);
  assert.match(usersPage, /owner-application-detail/);
  assert.match(usersPage, /approve-owner-application/);
  assert.match(details, /رقم الحساب/);
  assert.match(details, /وصف القاعة/);
  assert.match(details, /فتح الموقع على الخريطة/);
  assert.match(details, /<a href="https:\/\/www\.openstreetmap\.org\/\?mlat=23\.681234&amp;mlon=58\.182345#map=16\/23\.681234\/58\.182345"/);
  assert.doesNotMatch(details, /&lt;a href=/);
  assert.match(details, /400/);
  assert.match(details, /مواقف/);
  assert.ok(details.includes('/media/application-photo.jpg'));
  assert.ok(details.includes('/media/cover.jpg'));
  assert.ok(details.includes('/media/gallery.jpg'));
  assert.ok(details.includes('/media/license.pdf'));
  assert.match(details, /الترخيص البلدي/);
});

test('admin venue editor previews cover and gallery with delete controls', async () => {
  const { context } = await adminApp();
  const html = vm.runInContext(`venueImagePreview({
    image: '/media/cover.png',
    media: [
      { id: 'duplicate', kind: 'image', path: '/media/cover.png', name: 'cover' },
      { id: 'gallery-1', kind: 'image', path: '/media/gallery.png', name: 'gallery' },
      { id: 'file-1', kind: 'attachment', path: '/media/file.pdf', name: 'document' },
    ],
  })`, context);
  assert.match(html, /src="\/media\/cover\.png"/);
  assert.match(html, /src="\/media\/gallery\.png"/);
  assert.equal((html.match(/data-delete-venue-image=/g) || []).length, 2);
  assert.doesNotMatch(html, /file\.pdf/);
});

test('admin venue edit dialog links uploaded licenses and the saved map location', async () => {
  const { context } = await adminApp();
  vm.runInContext(`
    state.data = {
      markets: [{ code: 'OM', name: 'Oman' }], users: [], venueTypes: [],
      venues: [{
        id: 'venue-1', name: 'Hall', market_code: 'OM', features: [],
        latitude: 23.1, longitude: 58.2,
        media: [
          { kind: 'attachment', path: '/media/license.pdf', name: 'license.pdf' },
          { kind: 'attachment', path: '/media/license.png', name: 'license.png' },
          { kind: 'image', path: '/media/gallery.png', name: 'gallery' },
        ],
      }],
    };
    openDialog = (options) => { globalThis.editorBody = options.body; };
    venueDialog('venue-1');
  `, context);
  // A PDF links to the file; a picture shows a thumbnail; each one has a delete button.
  assert.match(context.editorBody, /<a href="\/media\/license\.pdf"[^>]*><span class="attachment-file">PDF<\/span><\/a>/);
  assert.match(context.editorBody, /<a href="\/media\/license\.png"[^>]*><img src="\/media\/license\.png"/);
  assert.equal((context.editorBody.match(/data-delete-venue-attachment=/g) || []).length, 2);
  assert.match(context.editorBody, /<a href="https:\/\/www\.openstreetmap\.org\/\?mlat=23\.1&amp;mlon=58\.2#map=16\/23\.1\/58\.2"/);
  assert.equal(vm.runInContext("venueMapUrl(null, 58)", context), '');
  assert.equal(vm.runInContext("venueMapUrl(91, 58)", context), '');
  assert.match(vm.runInContext("venueMapUrl(0, 0)", context), /mlat=0&mlon=0/);
  assert.match(vm.runInContext("venueAttachments({ media: [] })", context), /لا يوجد ترخيص مرفوع/);
});

test('admin reviews the submitted venue revision with old and new details and media', async () => {
  const { context } = await adminApp();
  vm.runInContext(`
    state.data = { venues: [{
      id: 'venue-1', name: 'Old name', latitude: 23, longitude: 58,
      image_path: '/media/old.png', media: [{ kind: 'attachment', path: '/media/old.pdf', name: 'Old license' }],
      pending_edit: { revision: 'revision-1', fields: { name: '<New name>', latitude: 24, longitude: 59, image_path: '/media/new.png' },
        media: [{ kind: 'attachment', path: '/media/new.pdf', name: 'New license' }] },
    }] };
    openDialog = (options) => { globalThis.reviewOptions = options; };
    api = async (path, options) => { globalThis.calledPath = path; globalThis.calledBody = options.body; };
    venueEditDialog('venue-1');
  `, context);
  assert.match(context.reviewOptions.body, /Old name/);
  assert.match(context.reviewOptions.body, /&lt;New name&gt;/);
  assert.match(context.reviewOptions.body, /\/media\/old\.png/);
  assert.match(context.reviewOptions.body, /\/media\/new\.png/);
  assert.match(context.reviewOptions.body, /\/media\/old\.pdf/);
  assert.match(context.reviewOptions.body, /\/media\/new\.pdf/);
  assert.match(context.reviewOptions.body, /mlat=24&amp;mlon=59/);
  await context.reviewOptions.onSubmit();
  assert.equal(context.calledPath, '/api/venues/venue-1/edit/approve');
  assert.equal(context.calledBody.revision, 'revision-1');
});

test('the accounts list pages through every account, with 10 to 200 rows per page chosen under it', async () => {
  const { context } = await adminApp();
  const stored = new Map();
  context.localStorage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, String(value)) };
  vm.runInContext(`
    state.user = { id: 'admin' };
    state.data = {
      users: Array.from({ length: 45 }, (_, index) => ({
        id: 'u' + index, name: 'حساب ' + index, email: 'u' + index + '@example.test', phone: '', role: 'customer', active: true,
        roles: ['customer'], codes: { customer: 'C-' + (10001 + index) }, created_at: '2026-12-01T00:00:00Z',
      })),
      ownerApplications: [], providerApplications: [], venues: [], markets: [],
    };
  `, context);
  let page = vm.runInContext('users()', context);
  assert.match(page, /data-page-size="accounts"/);
  assert.deepEqual([...page.matchAll(/<option value="(\d+)"/g)].map((match) => Number(match[1])).filter((n) => n >= 10).slice(-5), [10, 20, 50, 100, 200]);
  assert.match(page, /1–20 \/ 45/);
  assert.match(page, /C-10001/);
  stored.set('ons.admin.pageSize.accounts', '50');
  page = vm.runInContext('users()', context);
  assert.match(page, /1–45 \/ 45/);
  assert.match(page, /C-10045/);
  // Searching by account number finds the one account.
  vm.runInContext(`state.filters.accounts = 'c-10007'`, context);
  page = vm.runInContext('users()', context);
  assert.match(page, /1–1 \/ 1/);
});
