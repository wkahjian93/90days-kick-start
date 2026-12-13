/* ---------- Google Apps Script part ----------
   Script properties (Project Settings > Script properties):
     LEADER_CODE   required, at least 10 characters; the code you sign in with as leader
     OPENAI_API_KEY  for mini mini meeting minutes (typed in by the GM; never in the code)
     TRANSCRIBE_MODEL / SUMMARY_MODEL  optional; default gpt-transcribe and gpt-6.2-sol
     LOGIN_API     REDEFINE Login address (agents sign in with phone + email + PIN)
     LOGIN_KEY     REDEFINE Login read-only key (lets the 10-minute timer switch off terminated agents)
   Data is kept in a private Google Sheet "90Days Kick Start Data" and homework files in the
   Drive folder "90Days Kick Start Homework", one sub-folder per agent. Both are created by setup(). */

function reply(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function doGet() { return reply({ok: true, app: 'REDEFINE Meeting App'}); }

function doPost(e) {
  try {
    return reply(CORE.handle(JSON.parse(e.postData.contents), GAS));
  } catch (err) {
    if (err.appCode) return reply({error: err.appCode});
    console.error('server error: ' + (err && err.stack));
    return reply({error: 'server_error'});
  }
}

var GAS = (function () {
  var P = PropertiesService.getScriptProperties();
  var cache = {}, gaps = {}, theBook = null, tabs = {};   // one request opens the Sheet, and each tab, only once

  function book() {
    if (theBook) return theBook;
    var id = P.getProperty('SHEET_ID');
    if (id) { try { return theBook = SpreadsheetApp.openById(id); } catch (e) {} }
    theBook = SpreadsheetApp.create('90Days Kick Start Data');
    P.setProperty('SHEET_ID', theBook.getId());
    return theBook;
  }

  function tab(name) {
    if (tabs[name]) return tabs[name];
    var b = book(), s = b.getSheetByName(name), cols = CORE.TABLES[name];
    if (!s) {
      s = b.insertSheet(name);
      s.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
      s.setFrozenRows(1);
      s.getRange(1, 1, s.getMaxRows(), cols.length).setNumberFormat('@');   // keep dates and codes as plain text
      var first = b.getSheetByName('Sheet1');
      if (first && b.getSheets().length > 1) b.deleteSheet(first);
    } else if (s.getLastColumn() < cols.length) {
      // columns added in a newer version: name them, keep them as plain text
      s.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
      s.getRange(1, 1, s.getMaxRows(), cols.length).setNumberFormat('@');
    }
    return tabs[name] = s;
  }

  function cell(v, col) {
    if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Kuala_Lumpur', 'yyyy-MM-dd');
    if (CORE.JSON_COLS[col]) { if (Array.isArray(v)) return v; try { var j = JSON.parse(v || '[]'); return Array.isArray(j) ? j : []; } catch (e) { return []; } }
    if (v === 'TRUE' || v === true) return true;
    if (v === 'FALSE' || v === false) return false;
    return v === null || v === undefined ? '' : (typeof v === 'number' ? v : String(v));
  }

  function load(name) {
    if (cache[name]) return JSON.parse(JSON.stringify(cache[name]));
    var cols = CORE.TABLES[name], s = tab(name), n = s.getLastRow() - 1, rows = [];
    gaps[name] = false;
    if (n > 0) s.getRange(2, 1, n, cols.length).getValues().forEach(function (r) {
      if (r.every(function (v) { return v === '' || v === null; })) { gaps[name] = true; return; }   // skip blank rows
      var o = {}; cols.forEach(function (c, i) { o[c] = cell(r[i], c); }); rows.push(o);
    });
    cache[name] = rows;
    return JSON.parse(JSON.stringify(rows));
  }

  function toVals(cols, rows) { return rows.map(function (o) { return cols.map(function (c) { var v = o[c]; return CORE.JSON_COLS[c] ? JSON.stringify(v || []) : (v === undefined || v === null ? '' : String(v)); }); }); }
  /* Writes only the rows that changed since this table was read (one tick saved = one row written, not the whole tab).
     When rows were removed, when the tab has blank rows in between, or when it was not read in this request, everything is written. */
  function save(name, rows) {
    var cols = CORE.TABLES[name], s = tab(name), vals = toVals(cols, rows), before = cache[name], runs = null, i;
    if (before && !gaps[name] && vals.length >= before.length) {
      var was = toVals(cols, before), from = -1; runs = [];
      for (i = 0; i <= vals.length; i++) {
        var changed = i < vals.length && !(i < was.length && was[i].every(function (v, k) { return v === vals[i][k]; }));
        if (changed && from < 0) from = i;
        if (!changed && from >= 0) { runs.push([from, i]); from = -1; }
      }
      if (runs.length > 8) runs = null;   // many scattered rows: one big write is quicker
    }
    if (!before || vals.length > before.length) { var more = vals.length + 1 - s.getMaxRows(); if (more > 0) s.insertRowsAfter(s.getMaxRows(), more + 200); }
    if (runs) runs.forEach(function (r) { s.getRange(r[0] + 2, 1, r[1] - r[0], cols.length).setNumberFormat('@').setValues(vals.slice(r[0], r[1])); });
    else {
      var old = s.getLastRow() - 1;
      if (vals.length) s.getRange(2, 1, vals.length, cols.length).setNumberFormat('@').setValues(vals);
      if (old > vals.length) s.getRange(vals.length + 2, 1, old - vals.length, cols.length).clearContent();
      gaps[name] = false;
    }
    cache[name] = JSON.parse(JSON.stringify(rows));
  }

  // The folder's id is remembered for 6 hours: looking a folder up by name in Drive is slow, and a meeting saves many parts.
  function folder(agent) {
    var c = CacheService.getScriptCache(), key = 'folder ' + agent.id, id = c.get(key), f = null;
    if (id) { try { f = DriveApp.getFolderById(id); if (f.isTrashed()) f = null; } catch (e) { f = null; } }
    if (!f) { f = findFolder(agent); c.put(key, f.getId(), 21600); }
    return f;
  }
  function findFolder(agent) {
    var rootId = P.getProperty('FOLDER_ID'), root;
    try { root = rootId && DriveApp.getFolderById(rootId); } catch (e) {}
    if (!root) { root = DriveApp.createFolder('90Days Kick Start Homework'); P.setProperty('FOLDER_ID', root.getId()); }
    var name = agent.name + ' (' + agent.id + ')', it = root.getFoldersByName(name);
    return it.hasNext() ? it.next() : root.createFolder(name);
  }

  /* ---------- mini mini: OpenAI speech to text (Mandarin + English + Malay) and the summary. The key stays in Script properties. ---------- */
  function aiKey() { var key = P.getProperty('OPENAI_API_KEY'); if (!key) { var e = new Error('ai_no_key'); e.appCode = 'ai_no_key'; throw e; } return key; }
  function answer(r, what) {
    var j = {}; try { j = JSON.parse(r.getContentText()); } catch (e) {}
    if (r.getResponseCode() !== 200) throw new Error(what + ' ' + r.getResponseCode() + ': ' + ((j.error && j.error.message) || '').slice(0, 150));
    return j;
  }
  function speechAsk(o, key) {   // o.bytes: the audio
    var b = 'mm' + Utilities.getUuid().replace(/-/g, ''), NL = '\r\n', head = '';
    function field(k, v) { head += '--' + b + NL + 'Content-Disposition: form-data; name="' + k + '"' + NL + NL + v + NL; }
    field('model', P.getProperty('TRANSCRIBE_MODEL') || 'gpt-transcribe');
    ['zh', 'en', 'ms'].forEach(function (l) { field('languages[]', l); });
    (o.keywords || []).forEach(function (k) { field('keywords[]', k); });
    if (o.prompt) field('prompt', o.prompt);
    head += '--' + b + NL + 'Content-Disposition: form-data; name="file"; filename="' + o.name + '"' + NL + 'Content-Type: ' + o.mime + NL + NL;
    return {url: 'https://api.openai.com/v1/audio/transcriptions', method: 'post', contentType: 'multipart/form-data; boundary=' + b, headers: {Authorization: 'Bearer ' + key}, muteHttpExceptions: true,
      payload: Utilities.newBlob(head).getBytes().concat(o.bytes, Utilities.newBlob(NL + '--' + b + '--' + NL).getBytes())};
  }
  function chatAsk(o, key) {
    return {url: 'https://api.openai.com/v1/chat/completions', method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: {Authorization: 'Bearer ' + key},
      payload: JSON.stringify({model: P.getProperty('SUMMARY_MODEL') || 'gpt-6.2-sol', response_format: {type: 'json_object'},
        messages: [{role: 'system', content: o.system}, {role: 'user', content: o.user}]})};
  }
  function chatMany(list) {
    var key = aiKey();
    return UrlFetchApp.fetchAll(list.map(function (o) { return chatAsk(o, key); })).map(function (r) { return JSON.parse(answer(r, 'summary').choices[0].message.content); });
  }

  return {
    load: load, save: save,
    withLock: function (fn) {
      var l = LockService.getScriptLock(); l.waitLock(20000);
      try { cache = {}; return fn(); }
      finally { try { SpreadsheetApp.flush(); } finally { l.releaseLock(); } }   // everything is really in the Sheet before the next save may start
    },
    prop: function (k) { return P.getProperty(k) || ''; },
    fails: function (add) {
      var c = CacheService.getScriptCache(), n = +(c.get('fails') || 0);
      if (add) { c.put('fails', String(n + add), 900); Utilities.sleep(800); }
      return n;
    },
    now: function () { return new Date(); },
    // REDEFINE Login: who is this token? {id, name, phone} for an active agent, else null.
    centralCheck: function (token) {
      var base = P.getProperty('LOGIN_API'); if (!base || !token) return null;
      try {
        var r = UrlFetchApp.fetch(base + '/api/check', {method: 'post', contentType: 'application/json', payload: JSON.stringify({token: token}), muteHttpExceptions: true});
        if (r.getResponseCode() !== 200) return null;
        var j = JSON.parse(r.getContentText() || '{}'); return j && j.ok && j.agent ? j.agent : null;
      } catch (e) { console.warn('REDEFINE Login check failed: ' + e); return null; }
    },
    // The agent list (read-only key): [{id, name, phone, status}], or null when not set up or unreachable.
    centralList: function () {
      var base = P.getProperty('LOGIN_API'), key = P.getProperty('LOGIN_KEY'); if (!base || !key) return null;
      try {
        var r = UrlFetchApp.fetch(base + '/svc/agents', {headers: {'x-service-key': key}, muteHttpExceptions: true});
        if (r.getResponseCode() !== 200) { console.warn('REDEFINE Login list: HTTP ' + r.getResponseCode()); return null; }
        var j = JSON.parse(r.getContentText() || '{}'); return j && j.ok && j.agents ? j.agents : null;
      } catch (e) { console.warn('REDEFINE Login list failed: ' + e); return null; }
    },
    random: Math.random,
    hash: function (s) {
      return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
        .map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
    },
    putFile: function (agent, name, mime, b64) {
      var f = folder(agent).createFile(Utilities.newBlob(Utilities.base64Decode(b64), mime, name));
      return {id: f.getId(), url: f.getUrl()};
    },
    getFile: function (id) {
      var f = DriveApp.getFileById(id), blob = f.getBlob();
      if (blob.getBytes().length > 9 * 1024 * 1024) return {name: f.getName(), mime: blob.getContentType(), url: f.getUrl(), tooBig: true};
      return {name: f.getName(), mime: blob.getContentType(), b64: Utilities.base64Encode(blob.getBytes()), url: f.getUrl()};
    },
    trashFile: function (id) { DriveApp.getFileById(id).setTrashed(true); },   // Drive keeps trash for 30 days
    mail: function (to, subject, body) { MailApp.sendEmail({to: to, subject: subject, body: body, name: 'REDEFINE Meeting App'}); },
    // Several audio parts at the same time, straight from Drive. One part that fails does not stop the others.
    transcribeMany: function (list) {
      var key = aiKey(), out = [], asks = [], at = [];
      list.forEach(function (o, i) {
        try {
          var bytes = DriveApp.getFileById(o.fileId).getBlob().getBytes();
          if (bytes.length > 9 * 1024 * 1024) throw new Error('audio part too big');
          asks.push(speechAsk({bytes: bytes, mime: o.mime, name: o.name, keywords: o.keywords, prompt: o.prompt}, key)); at.push(i);
        } catch (e) { out[i] = {err: String(e && e.message || e)}; }
      });
      if (asks.length) UrlFetchApp.fetchAll(asks).forEach(function (r, k) {
        try { out[at[k]] = {text: answer(r, 'transcribe').text || ''}; } catch (e) { out[at[k]] = {err: String(e && e.message || e)}; }
      });
      return out;
    },
    chatMany: chatMany,
    chat: function (o) { return chatMany([o])[0]; }
  };
})();

/* Runs every morning (installed by setup). Sends only if email alerts are switched on in the app. */
function dailyReminders() {
  GAS.withLock(function () {
    if (CORE.settingsObj(GAS).emailAlerts !== 'on') return;
    var r = CORE.sendReminders({confirm: true, auto: true}, GAS);
    console.log('Sent ' + r.sent + ' reminder email(s)');
  });
}

/* Every 10 minutes (installed by setup): mini mini finishes meetings whose phone was closed, and deletes audio 30 days after approval. */
function minutesTimer() {
  var r = MINUTES.timer(GAS);
  if (r.stopped || r.processed || r.audioDeleted) console.log('mini mini: ' + JSON.stringify(r));
  try {
    var ll = GAS.centralList();
    if (ll) { var ls = GAS.withLock(function () { return CORE.loginSync(GAS, ll); }); if (ls.changed) console.log('REDEFINE Login: ' + ls.removed + ' switched off, ' + ls.restored + ' brought back'); else if (ls.skipped) console.warn('REDEFINE Login sync skipped: ' + ls.skipped); }
  } catch (e) { console.warn('REDEFINE Login sync failed: ' + e); }
}

/* Run once from the editor: creates the Sheet and Drive folder, asks for permissions, installs the 8am trigger. */
function setup() {
  Object.keys(CORE.TABLES).forEach(function (t) { GAS.load(t); });
  DriveApp.getRootFolder();
  MailApp.getRemainingDailyQuota();
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'dailyReminders') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('dailyReminders').timeBased().atHour(8).everyDays(1).inTimezone('Asia/Kuala_Lumpur').create();
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'minutesTimer') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('minutesTimer').timeBased().everyMinutes(10).create();
  UrlFetchApp.fetch('https://api.openai.com/v1/models', {muteHttpExceptions: true});   // asks for the 'connect to an external service' permission (mini mini)
  console.log('Ready. Data sheet: ' + SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID')).getUrl());
  if ((PropertiesService.getScriptProperties().getProperty('LEADER_CODE') || '').length < 10) console.warn('Add LEADER_CODE (10+ characters) in Script properties before signing in.');
}
