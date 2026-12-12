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
});

test('Excel export rejects empty results and reports a missing writer', async () => {
  const { context } = await adminApp();
  await assert.rejects(vm.runInContext("downloadAccountWorkbook('users.xlsx', [])", context), /لا توجد حسابات/);
  vm.runInContext('window.writeXlsxFile = null', context);
  await assert.rejects(vm.runInContext("downloadAccountWorkbook('users.xlsx', [{ name: 'Test' }])", context), /تعذر تحميل مكتبة Excel/);
});
