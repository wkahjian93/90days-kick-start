// Runs the real Code.gs against a pretend Google (Sheet, Drive, lock, OpenAI) with a virtual clock.
// 1. checks that saving only the changed rows always leaves the Sheet exactly right
// 2. shows how long a person waits for the minutes after Stop.   Run: node tools/server-speed-test.js [another Code.gs to compare]
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');

// seconds each thing takes. OpenAI: measured 2026-12-13 (5-minute part 9.2 s, four at once 11.4 s, 60-minute summary 16.5 s). Google: typical.
const T = {open: 0.3, read: 0.15, write: 0.25, driveFind: 0.6, driveRead: 0.8, driveWrite: 1.5, speech: 9.2, speech4: 11.4, chat: 16.5, trip: 1};

function google(file) {
  let now = Date.parse('2026-12-14T02:00:00Z');
  const w = {sheets: {}, files: {}, props: {LEADER_CODE: 'leader-secret-123', OPENAI_API_KEY: 'x', SHEET_ID: 'S'}, cells: 0, calls: {speech: 0, chat: 0, fetches: 0}, fail: 0, onSpeech: null};
  const go = s => { now += s * 1000; };
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } }
  const bytes = s => Array.from(Buffer.from(String(s)));
  const blob = (b, mime, name) => ({getBytes: () => Array.isArray(b) ? b : bytes(b), getContentType: () => mime, getName: () => name});
  function sheet(name) {
    const g = w.sheets[name] = w.sheets[name] || {rows: [], max: 1000};
    return {
      getLastRow() { go(0.02); let n = g.rows.length; while (n && (g.rows[n - 1] || []).every(v => v === '' || v == null)) n--; return n; },
      getLastColumn: () => Math.max(0, ...g.rows.map(r => (r || []).length)), getMaxRows: () => g.max, insertRowsAfter(_, n) { g.max += n; }, setFrozenRows() {},
      getRange(r, c, n = 1, m = 1) {
        if (r + n - 1 > g.max) throw new Error('outside the sheet');
        const o = {
          setValues(v) { go(T.write); assert.equal(v.length, n); v.forEach((row, i) => { w.cells += row.length; const t = g.rows[r - 1 + i] = g.rows[r - 1 + i] || []; row.forEach((x, k) => { t[c - 1 + k] = x; }); }); return o; },
          getValues() { go(T.read); return Array.from({length: n}, (_, i) => Array.from({length: m}, (_, k) => (g.rows[r - 1 + i] || [])[c - 1 + k] ?? '')); },
          setNumberFormat: () => o, setFontWeight: () => o, clearContent() { for (let i = 0; i < n; i++) g.rows[r - 1 + i] = []; return o; }
        }; return o;
      }
    };
  }
  const fileObj = id => ({getId: () => id, getUrl: () => '', getName: () => w.files[id].name, isTrashed: () => false, setTrashed() { delete w.files[id]; },
    getBlob: () => { go(T.driveRead); return blob(w.files[id].b, w.files[id].mime, w.files[id].name); }});
  const folders = {}, folder = id => ({getId: () => id, isTrashed: () => false, createFile(b) { go(T.driveWrite); const f = 'F' + Object.keys(w.files).length + '_' + Math.random(); w.files[f] = {b: b.getBytes(), mime: b.getContentType(), name: b.getName()}; return fileObj(f); },
    getFoldersByName(n) { go(T.driveFind); return {hasNext: () => !!folders[n], next: () => folder(n)}; }, createFolder(n) { folders[n] = 1; return folder(n); }});
  const one = q => {
    w.calls.fetches++;
    if (/transcriptions/.test(q.url)) {
      w.calls.speech++; if (w.onSpeech) { const f = w.onSpeech; w.onSpeech = null; f(); }
      if (w.fail > 0) { w.fail--; return {getResponseCode: () => 500, getContentText: () => '{"error":{"message":"down"}}'}; }
      const body = Buffer.from(q.payload).toString(); assert(/name="languages\[\]"\r\n\r\nzh/.test(body) && /name="file"; filename="part/.test(body));
      return {getResponseCode: () => 200, getContentText: () => JSON.stringify({text: 'TEXT ' + /AUDIO\d+/.exec(body)[0]})};
    }
    w.calls.chat++;
    return {getResponseCode: () => 200, getContentText: () => JSON.stringify({choices: [{message: {content: JSON.stringify({title: 't', summary: [JSON.parse(q.payload).messages[1].content.slice(0, 4000)]})}}]})};
  };
  const cost = l => l.some(q => /chat/.test(q.url)) ? T.chat : l.length > 1 ? T.speech4 : T.speech;
  const mem = {}, ctx = {
    Date: FakeDate, console: {log() {}, warn() {}, error: m => { w.lastError = m; }}, JSON, Math,
    PropertiesService: {getScriptProperties: () => ({getProperty: k => w.props[k] || null, setProperty: (k, v) => { w.props[k] = v; }})},
    CacheService: {getScriptCache: () => ({get: k => mem[k] || null, put: (k, v) => { mem[k] = v; }})},
    LockService: {getScriptLock: () => ({waitLock() { assert(!w.locked, 'two saves at once'); w.locked = true; go(0.05); }, releaseLock() { w.locked = false; }})},
    SpreadsheetApp: {openById: () => { go(T.open); return {getId: () => 'S', getSheets: () => Object.keys(w.sheets), getSheetByName: n => w.sheets[n] ? sheet(n) : null, insertSheet: sheet, deleteSheet() {}}; }, flush() {}},
    DriveApp: {getFolderById: folder, getFileById: fileObj, createFolder: folder},
    Utilities: {newBlob: blob, base64Decode: s => Array.from(Buffer.from(s, 'base64')), base64Encode: b => Buffer.from(b).toString('base64'), getUuid: () => 'uuid-1', sleep() {}, formatDate: d => d.toISOString().slice(0, 10)},
    UrlFetchApp: {fetch(url, o) { const q = Object.assign({url}, o); go(cost([q])); return one(q); }, fetchAll(l) { go(cost(l)); return l.map(one); }},
    ContentService: {MimeType: {}, createTextOutput: t => ({setMimeType: () => t})}
  };
  const code = new vm.Script(fs.readFileSync(file, 'utf8'));
  // every request is a fresh run, like the real server
  w.call = q => { go(T.trip); const c = vm.createContext(Object.assign({}, ctx)); code.runInContext(c); c.E = {postData: {contents: JSON.stringify(Object.assign({code: 'leader-secret-123'}, q))}}; const r = JSON.parse(vm.runInContext('doPost(E)', c)); if (r.error) throw Object.assign(new Error(r.error + ' ' + (w.lastError || '')), {code: r.error}); return r; };
  w.timer = () => { const c = vm.createContext(Object.assign({}, ctx)); code.runInContext(c); return vm.runInContext('MINUTES.timer(GAS)', c); };
  w.now = () => now; w.go = go;
  w.rows = n => ((w.sheets[n] || {rows: []}).rows.slice(1)).filter(r => r && r.some(v => v !== '' && v != null));
  return w;
}
const b64 = n => Buffer.from('AUDIO' + n).toString('base64');

// how long from Stop until the minutes are ready; during: the phone asks for text while recording (the new app)
function meeting(file, parts, during) {
  const w = google(file);
  const id = w.call({op: 'mtStart', title: 'M', consent: true, people: []}).meeting.id;
  for (let n = 0; n < parts - 1; n++) { w.go(300); w.call({op: 'mtPart', id, n, mime: 'audio/webm', secs: 300, b64: b64(n)}); if (during) w.call({op: 'mtProcess', id}); }
  w.go(300); const stop = w.now();
  w.call({op: 'mtFinish', id, parts, secs: parts * 300});
  w.call({op: 'mtPart', id, n: parts - 1, mime: 'audio/webm', secs: 300, b64: b64(parts - 1)});
  let p; for (let i = 0; i < 20; i++) { p = w.call({op: 'mtProcess', id}); if (p.status !== 'processing') break; w.go(4); }
  assert.equal(p.status, 'review');
  const text = w.call({op: 'mtGet', id}).parts.map(x => x.text);
  assert.deepEqual(text, Array.from({length: parts}, (_, n) => 'TEXT AUDIO' + n));
  assert.equal(w.calls.speech, parts, 'every part is paid for once');
  return Math.round((w.now() - stop) / 1000);
}
module.exports = {google, b64};
if (require.main !== module) return;

const NEW = path.join(__dirname, '..', 'server', 'Code.gs'), OLD = process.argv[2];
let pass = 0; const ok = (n, f) => { f(); pass++; console.log('✓ ' + n); };

ok('the Sheet is exactly right after adds, edits, deletes and blank rows; one tick writes one row', () => {
  const w = google(NEW), ids = [];
  for (let i = 0; i < 12; i++) ids.push(w.call({op: 'addAgent', name: 'Agent ' + i, start: '2026-12-01'}).agent.id);
  w.call({op: 'deleteAgent', id: ids[3], confirmName: 'Agent 3'});
  assert.deepEqual(w.rows('agents').map(r => r[1]), ids.map((_, i) => 'Agent ' + i).filter((_, i) => i !== 3));
  w.cells = 0; w.call({op: 'updateAgent', id: ids[7], phone: '60123'});
  assert(w.cells <= 18 + 6, 'one agent row + one history row, not the whole tab: ' + w.cells);
  w.sheets.agents.rows.splice(4, 0, []);   // someone left a blank row in the Sheet
  w.call({op: 'updateAgent', id: ids[9], phone: '60999'});
  const r = w.rows('agents'); assert.equal(r.length, 11); assert.equal(new Set(r.map(x => x[0])).size, 11);
  assert.equal(r.find(x => x[0] === ids[9])[3], '60999'); assert.equal(r.find(x => x[0] === ids[7])[3], '60123');
  w.sheets.log.max = w.rows('log').length + 1;   // the tab is full: it grows by itself
  w.call({op: 'updateAgent', id: ids[1], phone: '1'}); assert.equal(w.rows('agents').find(x => x[0] === ids[1])[3], '1');
});

ok('a part that arrives, and a Stop, while another part is being turned into text: nothing is lost', () => {
  const w = google(NEW), id = w.call({op: 'mtStart', title: 'M', consent: true, people: []}).meeting.id;
  w.call({op: 'mtPart', id, n: 0, mime: 'audio/mp4', secs: 300, b64: b64(0)});
  w.onSpeech = () => {
    w.call({op: 'mtPart', id, n: 1, mime: 'audio/mp4', secs: 60, b64: b64(1)});
    assert.equal(w.call({op: 'mtProcess', id}).working, true); assert.equal(w.calls.speech, 1, 'a second helper does not do the same part');
    w.call({op: 'mtFinish', id, parts: 2, secs: 360});
  };
  const p = w.call({op: 'mtProcess', id});
  assert.equal(p.status, 'review'); assert.equal(w.calls.speech, 2); assert.equal(w.calls.chat, 1);
  assert.deepEqual(p.detail.parts.map(x => x.text), ['TEXT AUDIO0', 'TEXT AUDIO1'], 'the finished meeting comes with the answer');
});

ok('OpenAI down during the recording: the parts are kept and done later, by the phone or the timer', () => {
  const w = google(NEW), id = w.call({op: 'mtStart', title: 'M', consent: true, people: []}).meeting.id;
  w.call({op: 'mtPart', id, n: 0, mime: 'audio/mp4', secs: 300, b64: b64(0)}); w.fail = 6;
  for (let i = 0; i < 6; i++) assert.equal(w.call({op: 'mtProcess', id}).done, 0);
  w.timer(); assert.equal(w.call({op: 'mtProgress', id}).done, 1);
  assert.equal(w.call({op: 'mtProgress', id}).status, 'recording');
});

ok('the same part sent twice leaves one file; a run that died is picked up after 3 minutes', () => {
  const w = google(NEW), id = w.call({op: 'mtStart', title: 'M', consent: true, people: []}).meeting.id;
  w.call({op: 'mtPart', id, n: 0, mime: 'audio/mp4', secs: 300, b64: b64(0)});
  assert.equal(w.call({op: 'mtPart', id, n: 0, mime: 'audio/mp4', secs: 300, b64: b64(0)}).again, true);
  assert.equal(Object.keys(w.files).length, 1);
  const work = 15; w.sheets.meetings.rows[1][work] = new Date(w.now()).toISOString();
  assert.equal(w.call({op: 'mtProcess', id}).done, 0); w.go(200); assert.equal(w.call({op: 'mtProcess', id}).done, 1);
});

console.log('\nWaiting time from Stop to minutes ready (virtual clock, measured OpenAI times):');
[3, 12, 24].forEach(n => {
  const a = OLD ? meeting(OLD, n, false) : null, b = meeting(NEW, n, true), c = meeting(NEW, n, false);
  console.log('  ' + n * 5 + ' min meeting: ' + (a ? 'before ' + a + ' s → ' : '') + 'now ' + b + ' s' + '   (nothing done while recording, e.g. an upload: ' + c + ' s)');
});
console.log('\nAll ' + pass + ' server checks passed.');
