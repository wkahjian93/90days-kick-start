/* mini mini: record a meeting on this phone, get the minutes, send each agent their own tasks.
   Uses the app's helpers through window.APP (set in app.js). Server rules are in minutes.js. */
var MINI = (function () {
  var A;                                   // app bridge
  /* Meeting-room sound: the phone's "call" filter (echo cancel + noise suppression) is tuned for one person close to the phone
     and cuts quieter voices across the table, so it is off; auto volume stays on. 64 kbps keeps speech clear for the AI. */
  var MIC_ASK = {audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1}};
  var REC_BITS = 64000;
  var STALL_MS = 25000;                    // no sound for this long = the phone has cut the microphone
  var PART_SECS = 300;                     // a new audio part every 5 minutes, sent while recording continues
  var MAX_SECS = 4 * 3600;                 // stops by itself at 4 hours
  var LS_REC = 'mm_rec';                   // the recording in progress (survives the app closing)
  var names = null;                        // [{id, name}] of active agents, for picking people
  var cache = {list: null};

  function esc(s) { return A.esc(s); }
  function isIOS() { var u = navigator.userAgent || ''; return /iPad|iPhone|iPod/.test(u) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function mmss(s) { s = Math.max(0, Math.floor(+s || 0)); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x; }
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  var STATUS = {recording: ['🔴 Recording', 'overdue'], processing: ['✍️ Writing minutes…', 'soon'], review: ['👀 Ready to check', 'submitted'], approved: ['✅ Sent', 'approved'], failed: ['⚠️ Could not finish', 'redo'], empty: ['Empty', 'open']};
  function chip(m) { var s = STATUS[m.status] || [m.status, 'open']; return '<span class="chip ' + s[1] + '">' + s[0] + '</span>'; }

  /* ---------- saved audio parts waiting to upload (IndexedDB, so nothing is lost if the network drops) ---------- */
  var db = null;
  function idb() {
    if (db) return Promise.resolve(db);
    return new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('no_idb')); return; }
      var r = indexedDB.open('minimini', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('parts', {keyPath: 'k'}); };
      r.onsuccess = function () { db = r.result; res(db); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function idbDo(mode, fn) {
    return idb().then(function (d) { return new Promise(function (res, rej) { var t = d.transaction('parts', mode), s = t.objectStore('parts'), out = fn(s); t.oncomplete = function () { res(out && out.result); }; t.onerror = function () { rej(t.error); }; }); });
  }
  var memParts = {};   // fallback when IndexedDB is blocked (private mode)
  /* Which parts are waiting to be sent is also kept in memory, so counting them (every second while recording) never opens the saved sound. */
  var ready = {}, readyLoaded = null;
  function putPart(p) {   // listed as waiting only after it is really kept, so it can never be picked up too early and lost
    return idbDo('readwrite', function (s) { return s.put(p); }).catch(function () { memParts[p.k] = p; }).then(function () { if (p.ready) ready[p.k] = {k: p.k, id: p.id, n: p.n}; });
  }
  function delPart(k) { delete ready[k]; delete memParts[k]; return idbDo('readwrite', function (s) { return s.delete(k); }).catch(function () {}); }
  function getPart(k) { return memParts[k] ? Promise.resolve(memParts[k]) : idbDo('readonly', function (s) { return s.get(k); }); }   // a phone storage hiccup is thrown, so the part is tried again and never dropped
  function allParts() { return idbDo('readonly', function (s) { return s.getAll(); }).then(function (r) { return (r || []).concat(Object.values(memParts)); }, function () { return Object.values(memParts); }); }
  function loadReady() {   // once: parts left from the last time the app was open
    return readyLoaded = readyLoaded || allParts().then(function (l) { l.forEach(function (p) { if (p.ready && !ready[p.k]) ready[p.k] = {k: p.k, id: p.id, n: p.n}; }); });
  }

  function b64(blob) {
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(',')[1] || ''); }; r.onerror = function () { rej(r.error); }; r.readAsDataURL(blob); });
  }
  /* Send the waiting parts, up to 3 at the same time. After each one the server is asked to turn it into text straight away,
     also while the recording is still going, so after Stop only the last part and the summary are left to do. */
  var LANES = 3, lanes = 0, inHand = {}, limitShown = {};
  function nextReady() { return Object.keys(ready).map(function (k) { return ready[k]; }).filter(function (x) { return !inHand[x.k]; }).sort(function (a, b) { return a.n - b.n; })[0]; }
  function pump() { return loadReady().then(function () { var free = Object.keys(ready).length - Object.keys(inHand).length; while (lanes < LANES && free-- > 0) lane(); }); }
  async function lane() {
    var wait = 5000, x;
    lanes++;
    try {
      while ((x = nextReady())) {
        inHand[x.k] = 1;
        try {
          var p = await getPart(x.k); if (!p) { await delPart(x.k); continue; }
          var data = A.st.demo ? 'QUFBQQ==' : await b64(p.blob);   // sample mode keeps no audio
          await A.api('mtPart', {id: p.id, n: p.n, mime: p.mime, secs: p.secs, marks: p.marks, b64: data}, {quiet: true});
          await delPart(p.k); wait = 5000; kick(p.id);
        } catch (e) {
          if (e.code === 'meeting_closed' || e.code === 'forbidden' || e.code === 'not_found' || e.code === 'file_type') { await delPart(x.k); continue; }
          // the team's daily AI minutes are used up: drop this part, stop the recording, say so once
          if (e.code === 'minutes_limit') { await delPart(x.k); if (!limitShown[x.id]) { limitShown[x.id] = 1; A.showErr(e); } if (REC && REC.id === x.id) stopRec(); continue; }
          await new Promise(function (r) { setTimeout(r, wait); }); wait = Math.min(wait * 2, 60000);
        } finally { delete inHand[x.k]; paintRec(); }
      }
    } finally { lanes--; paintRec(); }
  }
  function waiting() { return Object.keys(ready).length; }
  /* Ask the server to carry on with a meeting (speech to text, then the summary). One request per meeting at a time; it is never waited for. */
  var kicks = {}, onKick = null;
  function kick(id) {
    if (kicks[id]) { kicks[id].again = true; return kicks[id].p; }
    var k = kicks[id] = {again: false};
    k.p = A.api('mtProcess', {id: id}, {quiet: true}).catch(function () { return null; }).then(function (r) {
      delete kicks[id];
      if (r && onKick) onKick(id, r);
      if (k.again && (!r || r.status === 'recording' || r.status === 'processing')) kick(id);
      return r;
    });
    return k.p;
  }

  /* ---------- people ---------- */
  // Names are kept on the phone: the picker opens at once, and the list is brought up to date behind it.
  var namesAt = 0;
  async function loadNames() {
    if (!names) { var c = lsGet('mm_names'); if (c && c.who === whoKey()) names = c.people; }
    var fresh = Date.now() - namesAt < 60000 ? null : A.api('mtNames', {}, {quiet: true}).then(function (r) { names = r.people; namesAt = Date.now(); lsSet('mm_names', {who: whoKey(), people: names}); }, function () { names = names || []; });
    if (!names) await fresh;
    return names;
  }
  function peoplePicker(chosen, prefix) {
    var ids = {}; (chosen || []).forEach(function (p) { if (p.id) ids[p.id] = 1; });
    var guests = (chosen || []).filter(function (p) { return !p.id; }).map(function (p) { return p.name; }).join(', ');
    return '<input type="search" id="' + prefix + '-find" placeholder="Search names…" style="margin-bottom:6px">' +
      '<div id="' + prefix + '-list" style="max-height:220px;overflow:auto;border:1px solid var(--line);border-radius:12px;background:#fff">' +
      (names || []).map(function (a) { return '<label class="check" data-name="' + esc(a.name.toLowerCase()) + '"><input type="checkbox" value="' + esc(a.id) + '"' + (ids[a.id] ? ' checked' : '') + '> ' + esc(a.name) + '</label>'; }).join('') + '</div>' +
      '<label class="f">Other people (not in the app), comma between names</label><input type="text" id="' + prefix + '-guests" maxlength="300" value="' + esc(guests) + '" placeholder="e.g. Uncle Lim, Jessica (guest)">';
  }
  function bindPicker(el, prefix) {
    var f = el.querySelector('#' + prefix + '-find');
    f.oninput = function () { var v = f.value.trim().toLowerCase(); el.querySelectorAll('#' + prefix + '-list [data-name]').forEach(function (r) { r.style.display = !v || r.dataset.name.indexOf(v) >= 0 ? '' : 'none'; }); };
  }
  function readPicker(el, prefix) {
    var out = [];
    el.querySelectorAll('#' + prefix + '-list input:checked').forEach(function (c) { var a = (names || []).filter(function (x) { return x.id === c.value; })[0]; out.push({id: c.value, name: a ? a.name : ''}); });
    el.querySelector('#' + prefix + '-guests').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 20).forEach(function (n) { out.push({id: '', name: n}); });
    return out;
  }

  /* ---------- start a recording ---------- */
  async function startSheet(preset) {
    if (REC) { recScreen(); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) { A.toast('This phone\'s browser cannot record here. Open the app in Chrome (Android) or Safari (iPhone).', true); return; }
    await loadNames();
    var me = preset && preset.people ? preset.people : A.st.me && A.st.me.id ? [{id: A.st.me.id, name: A.st.me.name}] : [];
    A.sheet('<h3>🎙 Record a meeting</h3>' + titleField(preset) +
      '<label class="f">Who is in this meeting?</label>' + peoplePicker(me, 'mp') +
      (A.isGM() ? '' : '<div class="mtwarn">⚠️ <b>Please do not use this recording tool for non-REDEFINE purposes</b>, or the recording fees will be charged to you.' +
        '<label class="check" style="border:0;padding:8px 0 0;align-items:flex-start"><input type="checkbox" id="mt-rule"> <span>I understand. This recording is for REDEFINE work.</span></label></div>') +
      '<label class="check" style="border:0;margin-top:10px;align-items:flex-start"><input type="checkbox" id="mt-ok"> <span><b>Everyone here knows this meeting is being recorded</b> and agrees. The recording is used only to write the minutes, the audio is deleted 30 days after the minutes are approved, and the minutes 90 days after the meeting.</span></label>' +
      '<p class="note">Only one person records each meeting. Keep this phone near the people talking, with the screen on. Say <b>"mini mini, …"</b> during the meeting to make sure something is noted.</p>' +
      (isIOS() ? '<div class="panel note" style="margin:10px 0">📱 <b>iPhone:</b> Apple lets a web app like this one record only while the screen is on. mini mini keeps the screen on for you, so do not press the side button.<br><b>Long meeting, or you want to lock the phone?</b> Record with <b>Voice Memos</b> instead (it works locked, for hours), then tap <b>⬆ Upload a recording</b> after the meeting.</div>' : '') +
      '<div class="actions"><button class="btn red" id="mt-go" style="width:100%" disabled>● Start recording</button></div>', function (el, close) {
      bindPicker(el, 'mp');
      var ok = el.querySelector('#mt-ok'), rule = el.querySelector('#mt-rule'), go = el.querySelector('#mt-go');
      ok.onchange = function () { go.disabled = !ok.checked || (rule && !rule.checked); };
      if (rule) rule.onchange = ok.onchange;
      go.onclick = async function () { var ppl = readPicker(el, 'mp'), body = {title: el.querySelector('#mt-title').value.trim() || autoTitle(ppl), people: ppl, consent: true}; close(); begin(body); };
    });
  }
  // The timer screen shows the moment Start is tapped; the clock runs as soon as the microphone and the server are ready.
  function startingScreen(title) {
    A.st.screen = 'rec';
    document.getElementById('app').innerHTML = A.topBar('Recording', 'mini mini', '', '') +
      '<div class="wrap"><div class="recbox"><div class="recdot"></div><div class="rectime">0:00</div><div class="rectitle">' + esc(title) + '</div><div class="note">Starting… allow the microphone if the phone asks.</div></div></div>';
  }
  async function begin(body) {
    var stream;
    startingScreen(body.title);
    try { stream = await navigator.mediaDevices.getUserMedia(MIC_ASK); }
    catch (e) { open(); A.toast('No microphone access. Allow the microphone for this app in the phone\'s settings, then try again.', true); return; }
    var r;
    try { r = await A.api('mtStart', body, {quiet: true}); } catch (e) { stream.getTracks().forEach(function (t) { t.stop(); }); open(); A.showErr(e); return; }
    if (r.busy) {
      var b = r.busy[0];
      var other = await A.confirmBox('Someone is already recording', '<b>' + esc(b.byName) + '</b> has been recording "' + esc(b.title) + '" since ' + esc(A.fmtTime(b.started)) + '.<br><br>If you are in the <b>same meeting</b>, you do not need to record: you will get the minutes. Only record if this is a <b>different meeting</b>.', 'It\'s a different meeting');
      if (!other) { stream.getTracks().forEach(function (t) { t.stop(); }); open(); return; }
      try { r = await A.api('mtStart', Object.assign({different: true}, body), {quiet: true}); } catch (e) { stream.getTracks().forEach(function (t) { t.stop(); }); open(); A.showErr(e); return; }
    }
    listAdd(r.meeting);
    lsSet(LS_REC, {id: r.meeting.id, title: r.meeting.title, n: 0, secs: 0});
    record(stream, r.meeting.id, r.meeting.title, 0, 0);
  }

  /* ---------- upload a recording made outside the app (iPhone Voice Memos records with the phone locked) ---------- */
  var UP_RATE = 16000, UP_PART_SECS = 240;   // long files are cut into 4-minute parts of plain 16 kHz sound (about 7.7 MB each)
  var UP_MAX_BYTES = 200 * 1024 * 1024, UP_WHOLE_BYTES = 8 * 1024 * 1024, UP_WHOLE_SECS = 890;
  /* M4A recordings (iPhone Voice Memos, most phone recorders) are cut by m4a.js WITHOUT opening the sound: almost no memory,
     the same quality, 5-minute parts of a few MB. That is what makes a 2 to 4 hour meeting safe to send from a phone. */
  var UP_CUT_BYTES = 6 * 1024 * 1024, UP_CUT_HARD = 9 * 1024 * 1024, UP_M4A_MAX = 1024 * 1024 * 1024;
  function isM4a(f) { return /mp4|m4a/.test(fileMime(f)); }
  function maxBytes(f) { return isM4a(f) && window.M4A ? UP_M4A_MAX : UP_MAX_BYTES; }
  function minutesLeft() { var l = cachedList(), u = l && l.usage; return u && u.capMin ? Math.max(0, u.capMin - u.usedMin) : null; }   // the team's AI minutes left today, as last seen
  async function cutM4A(file) {   // -> {total, blobs} or null when this file is not one m4a.js is sure about
    var idx, parts;
    try { idx = await M4A.index(M4A.reader(file)); parts = M4A.plan(idx, {maxSecs: PART_SECS, maxBytes: UP_CUT_BYTES}); } catch (e) { return null; }
    if (!parts.length || parts.some(function (p) { return p.bytes > UP_CUT_HARD; })) return null;
    return {total: Math.round(idx.secs), count: parts.length, blobs: parts.map(function (p) { return {blob: M4A.blob(file, idx, p), mime: 'audio/mp4', secs: Math.max(1, Math.round(p.secs))}; })};
  }
  function fileMime(f) {
    var t = String(f.type || '').toLowerCase().split(';')[0], x = (String(f.name || '').toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
    if (/^audio\/(webm|mp4|ogg|mpeg|aac|x-m4a|m4a|wav|x-wav)$/.test(t)) return t;
    return {m4a: 'audio/mp4', mp4: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', webm: 'audio/webm'}[x] || '';
  }
  function fileSecs(f) {   // how long the recording is, without opening all of it (0 when the phone cannot tell)
    return new Promise(function (res) {
      var a = document.createElement('audio'), u = URL.createObjectURL(f), done = false;
      function end(v) { if (done) return; done = true; try { URL.revokeObjectURL(u); } catch (e) {} res(isFinite(v) && v > 0 ? v : 0); }
      a.preload = 'metadata'; a.onloadedmetadata = function () { end(a.duration); }; a.onerror = function () { end(0); };
      setTimeout(function () { end(0); }, 8000); a.src = u;
    });
  }
  function decodeFile(buf) {   // -> AudioBuffer, at 16 kHz where the phone allows it
    var OC = window.OfflineAudioContext || window.webkitOfflineAudioContext, AC = window.AudioContext || window.webkitAudioContext, ctx;
    try { ctx = new OC(1, 1, UP_RATE); } catch (e) { try { ctx = new AC(); } catch (e2) { return Promise.reject(new Error('no_audio')); } }
    return new Promise(function (res, rej) {
      var p = ctx.decodeAudioData(buf, res, function (e) { rej(e || new Error('decode')); });
      if (p && p.catch) p.catch(function () {});
    }).then(function (ab) { try { if (ctx.close) ctx.close(); } catch (e) {} return ab; });
  }
  // One part of the sound as a 16 kHz, one-channel WAV file. Channels are mixed; a faster recording is averaged down.
  function wavPart(ab, from, to) {
    var step = ab.sampleRate / UP_RATE, n = Math.max(0, Math.floor((to - from) * UP_RATE)), ch = [], c;
    for (c = 0; c < ab.numberOfChannels; c++) ch.push(ab.getChannelData(c));
    var out = new DataView(new ArrayBuffer(44 + n * 2)), i, j;
    function w(o, s) { for (var k = 0; k < s.length; k++) out.setUint8(o + k, s.charCodeAt(k)); }
    w(0, 'RIFF'); out.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
    out.setUint32(24, UP_RATE, true); out.setUint32(28, UP_RATE * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * 2, true);
    var base = from * ab.sampleRate, len = ab.length;
    for (i = 0; i < n; i++) {
      var a = Math.floor(base + i * step), b = Math.min(len, Math.max(a + 1, Math.floor(base + (i + 1) * step))), sum = 0, cnt = 0;
      for (j = a; j < b; j++) for (c = 0; c < ch.length; c++) { sum += ch[c][j]; cnt++; }
      var v = cnt ? sum / cnt : 0; v = v > 1 ? 1 : v < -1 ? -1 : v;
      out.setInt16(44 + i * 2, v < 0 ? v * 32768 : v * 32767, true);
    }
    return new Blob([out.buffer], {type: 'audio/wav'});
  }
  async function uploadSheet(preset) {
    if (REC) { recScreen(); return; }
    await loadNames();
    var me = preset && preset.people ? preset.people : A.st.me && A.st.me.id ? [{id: A.st.me.id, name: A.st.me.name}] : [];
    A.sheet('<h3>⬆ Upload a recording</h3>' +
      '<p class="note">For a meeting recorded outside this app, for example with <b>Voice Memos</b> on an iPhone (it keeps recording while the phone is locked, for hours). In Voice Memos: tap the recording → <b>…</b> or <b>Share</b> → <b>Save to Files</b>, then choose it here.</p>' +
      '<label class="f">The recording</label><input type="file" id="up-file" accept="audio/*,.m4a,.mp3,.wav,.aac,.ogg,.webm">' +
      '<div class="note" id="up-info"></div>' +
      titleField(preset) +
      '<label class="f">Who was in this meeting?</label>' + peoplePicker(me, 'mp') +
      (A.isGM() ? '' : '<div class="mtwarn">⚠️ <b>Please do not use this tool for non-REDEFINE purposes</b>, or the recording fees will be charged to you.' +
        '<label class="check" style="border:0;padding:8px 0 0;align-items:flex-start"><input type="checkbox" id="mt-rule"> <span>I understand. This recording is for REDEFINE work.</span></label></div>') +
      '<label class="check" style="border:0;margin-top:10px;align-items:flex-start"><input type="checkbox" id="mt-ok"> <span><b>Everyone in this recording knew it was being recorded</b> and agreed. The recording is used only to write the minutes, the audio is deleted 30 days after the minutes are approved, and the minutes 90 days after the meeting.</span></label>' +
      '<p class="note">Long meetings are fine, up to 4 hours: the recording is sent in 5-minute parts (a Voice Memos recording is about 30 MB per hour). Use Wi-Fi and keep the app open until it says the recording is saved.</p>' +
      '<div class="actions"><button class="btn red" id="mt-go" style="width:100%" disabled>⬆ Upload and write minutes</button></div>', function (el, close) {
      bindPicker(el, 'mp');
      var ok = el.querySelector('#mt-ok'), rule = el.querySelector('#mt-rule'), go = el.querySelector('#mt-go'), fi = el.querySelector('#up-file'), info = el.querySelector('#up-info'), ti = el.querySelector('#mt-title');
      function check() { go.disabled = !fi.files[0] || !fileMime(fi.files[0]) || fi.files[0].size > maxBytes(fi.files[0]) || !ok.checked || (rule && !rule.checked); }
      ok.onchange = check; if (rule) rule.onchange = check;
      fi.onchange = function () {
        var f = fi.files[0]; info.textContent = '';
        if (f) {
          var mb = (f.size / 1048576).toFixed(1) + ' MB';
          if (!fileMime(f)) info.textContent = '⚠️ This is not a sound file mini mini can read. Use m4a, mp3, wav, aac, ogg or webm.';
          else if (f.size > maxBytes(f)) info.textContent = '⚠️ This file is too big (' + mb + '). ' + (isM4a(f) ? 'The limit is 1 GB.' : 'For this kind of file the limit is 200 MB: save it as M4A, or upload it from a computer.');
          else {
            info.textContent = mb;
            fileSecs(f).then(function (s) {   // show how long it is, so the person sees it is the right recording
              if (fi.files[0] !== f || !s) return;
              var left = minutesLeft();
              info.textContent = '⏱ ' + mmss(s) + ' · ' + mb + (s > MAX_SECS + 600 ? ' · ⚠️ longer than 4 hours: cut it into shorter recordings first' : s > UP_WHOLE_SECS ? ' · sent in about ' + Math.ceil(s / PART_SECS) + ' parts' : '') +
                (left != null && s / 60 > left + 1 ? ' · ⚠️ only ' + left + ' AI minutes left for the team today' : '');
            });
          }
        }
        check();
      };
      go.onclick = function () { var ppl = readPicker(el, 'mp'), body = {title: ti.value.trim() || autoTitle(ppl), people: ppl, consent: true, different: true}, f = fi.files[0]; close(); beginUpload(body, f); };
    });
  }
  function upScreen(msg) {
    A.st.screen = 'upload';
    document.getElementById('app').innerHTML = A.topBar('Uploading', 'mini mini', '', '') +
      '<div class="wrap"><div class="recbox paused"><div class="rectitle" id="up-msg">' + esc(msg) + '</div><div class="note">Keep the app open.</div></div></div>';
  }
  var uploading = false;
  async function beginUpload(body, file) {
    if (uploading || REC || !file) return;
    uploading = true;
    function say(t) { var e = document.getElementById('up-msg'); if (e) e.textContent = t; }
    try {
      upScreen('Reading the recording…');
      var mime = fileMime(file), secs = await fileSecs(file), blobs = [], total = 0, cut = null;
      if (secs > MAX_SECS + 600) { A.toast('This recording is longer than 4 hours. Cut it into shorter recordings first.', true); open(); return; }
      if (file.size <= UP_WHOLE_BYTES && secs && secs <= UP_WHOLE_SECS) {   // short and small: send it as it is
        blobs.push({blob: file, mime: mime, secs: Math.round(secs)}); total = Math.round(secs);
      } else if (isM4a(file) && window.M4A && (cut = await cutM4A(file))) {   // long M4A: cut without opening the sound
        if (cut.total > MAX_SECS + 600 || cut.count >= 200) { A.toast('This recording is longer than 4 hours. Cut it into shorter recordings first.', true); open(); return; }
        blobs = cut.blobs; total = cut.total;
      } else {
        var ab;
        if (file.size > UP_MAX_BYTES) { A.toast('This recording is too big for this phone to open. Save it as M4A (the usual phone recorder format), or upload it from a computer.', true); open(); return; }
        try { ab = await decodeFile(await file.arrayBuffer()); }
        catch (e) { A.toast('This phone could not open the recording. Try a shorter recording, or upload it from a computer.', true); open(); return; }
        total = Math.floor(ab.duration);
        if (total > MAX_SECS + 600) { A.toast('This recording is longer than 4 hours. Cut it into shorter recordings first.', true); open(); return; }
        if (total < 1) { A.toast('This recording is empty.', true); open(); return; }
        for (var at = 0, k = 0; at < ab.duration; at += UP_PART_SECS, k++) {
          var to = Math.min(ab.duration, at + UP_PART_SECS);
          if (to - at < 1 && k) break;
          say('Preparing part ' + (k + 1) + ' of ' + Math.ceil(ab.duration / UP_PART_SECS) + '…');
          await new Promise(function (r) { setTimeout(r, 0); });   // let the screen update
          blobs.push({blob: wavPart(ab, at, to), mime: 'audio/wav', secs: Math.round(to - at)});
        }
        ab = null;
      }
      // a long recording can need more than the team's AI minutes left for today: say so before sending, not after
      var left = minutesLeft();
      if (left != null && total / 60 > left + 1) {
        var goOn = await A.confirmBox('Not enough AI minutes left today', 'This recording is <b>' + mmss(total) + '</b> long, but the team has only <b>' + left + ' AI minutes</b> left today. Only about the first ' + left + ' minutes would be written into minutes.<br><br>Better: upload it tomorrow, or ask the GM to raise the daily limit.', 'Upload anyway');
        if (!goOn) { open(); return; }
      }
      say('Starting…');
      var r;
      try { r = await A.api('mtStart', body); } catch (e) { A.showErr(e); open(); return; }
      var id = r.meeting.id, made = []; listAdd(r.meeting);
      for (var i = 0; i < blobs.length; i++) {
        if (blobs.length > 3) say('Saving part ' + (i + 1) + ' of ' + blobs.length + ' on this phone…');
        await putPart({k: id + '-' + i, id: id, n: i, mime: blobs[i].mime, secs: blobs[i].secs, marks: [], blob: blobs[i].blob, ready: true, at: Date.now()});
        made.push(i);
        pump();   // start sending while the rest is being saved
      }
      lsSet(LS_REC, {id: id, title: r.meeting.title, n: blobs.length, secs: total, stopped: true, made: made});
      pump();
      finish(id, blobs.length, total, r.meeting.title);
    } finally { uploading = false; }
  }

  /* ---------- the recorder ---------- */
  var REC = null;
  function pickMime() {
    var c = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/aac'];
    for (var i = 0; i < c.length; i++) if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(c[i])) return c[i];
    return '';
  }
  function record(stream, id, title, n, secsBefore) {
    REC = {id: id, title: title, stream: stream, n: n, before: secsBefore, mime: pickMime(), marks: [], mr: null, partStart: 0, timer: 0, wake: null};
    newPart();
    REC.timer = setInterval(tickRec, 1000);
    wakeOn(); document.addEventListener('visibilitychange', onVis);
    window.addEventListener('beforeunload', onLeave);
    recScreen();
  }
  function updRec(patch) { var r = lsGet(LS_REC); if (r) lsSet(LS_REC, Object.assign(r, patch)); }
  // Every 10 seconds the part so far is kept on the phone, so closing the app loses at most 10 seconds.
  function newPart() {
    var opts = {audioBitsPerSecond: REC_BITS}; if (REC.mime) opts.mimeType = REC.mime;
    var mr = new MediaRecorder(REC.stream, opts), chunks = [], n = REC.n, id = REC.id, started = Date.now(), last = started, marks = REC.marks = [];
    var mime = (REC.mime || 'audio/webm').split(';')[0];
    function save(ready) {
      if (!chunks.length) return Promise.resolve();
      mime = (mr.mimeType || mime).split(';')[0];
      return putPart({k: id + '-' + n, id: id, n: n, mime: mime, secs: Math.max(0, Math.min(Math.round((last - started - (mr.frozen || 0)) / 1000), 900)), marks: marks.slice(), blob: new Blob(chunks, {type: mime}), ready: ready, at: Date.now()});
    }
    mr.ondataavailable = function (e) {
      if (!e.data || !e.data.size || mr.dropIt) return;   // dropIt: the phone cut the microphone before this part got any sound
      chunks.push(e.data); last = Date.now();
      if (REC && REC.mr === mr) { REC.gapMax = Math.max(REC.gapMax || 0, last - REC.lastData); REC.lastData = last; }   // gapMax: the longest wait between two pieces of sound
      var r = lsGet(LS_REC); if (r && r.id === id && (r.made || []).indexOf(n) < 0) { r.made = (r.made || []).concat([n]); lsSet(LS_REC, r); }
      if (mr.state === 'recording') save(false);
    };
    mr.onstop = function () { save(true).then(pump); };
    mr.start(10000);
    REC.mr = mr; REC.partStart = started; REC.lastData = started; REC.gotData = false;
    mr.addEventListener('dataavailable', function (e) { if (e.data && e.data.size && REC && REC.mr === mr) REC.gotData = true; });
  }
  function elapsed() { return REC ? REC.before + (REC.paused ? 0 : Math.floor((Date.now() - REC.partStart) / 1000)) : 0; }
  function micLive() { return REC && REC.stream && REC.stream.getAudioTracks().some(function (t) { return t.readyState === 'live' && !t.muted; }); }
  // No sound has arrived for a while (a chunk is due every 10 seconds): the phone has stopped the microphone without saying so.
  function stalled() { return REC && !REC.paused && Date.now() - REC.lastData > STALL_MS && Date.now() - (REC.visAt || 0) > 2400; }
  function rollPart() {   // close this part as a complete file and carry on in a new one
    var old = REC.mr, inPart = (Date.now() - REC.partStart) / 1000;
    REC.before += Math.round(inPart); REC.n++;
    updRec({n: REC.n, secs: REC.before});
    newPart(); try { old.stop(); } catch (e) {}
  }
  function tickRec() {
    if (!REC) return;
    if (REC.paused) { paintRec(); return; }
    if (!micLive() || stalled()) { pauseRec('mic'); return; }   // the phone took the microphone away (lock, call, another app)
    var inPart = (Date.now() - REC.partStart) / 1000;
    if (elapsed() >= MAX_SECS) { stopRec(true); return; }
    if (inPart >= PART_SECS) rollPart();   // send this part, carry on in a new one
    paintRec();
  }
  // Keep the screen on: the Wake Lock (newer phones) plus a tiny silent looping video (works on iPhones where the Wake Lock does not).
  var noSleep = null;
  async function wakeOn() {
    try { if (navigator.wakeLock && REC && (!REC.wake || REC.wake.released)) REC.wake = await navigator.wakeLock.request('screen'); } catch (e) {}
    try {
      if (!window.NOSLEEP_MEDIA) return;
      if (!noSleep) {
        noSleep = document.createElement('video');
        noSleep.setAttribute('playsinline', ''); noSleep.setAttribute('muted', ''); noSleep.muted = true; noSleep.setAttribute('loop', ''); noSleep.setAttribute('title', 'mini mini keeps the screen on');
        noSleep.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:0;top:0';
        var s1 = document.createElement('source'); s1.src = NOSLEEP_MEDIA.webm; s1.type = 'video/webm';
        var s2 = document.createElement('source'); s2.src = NOSLEEP_MEDIA.mp4; s2.type = 'video/mp4';
        noSleep.appendChild(s1); noSleep.appendChild(s2); document.body.appendChild(noSleep);
      }
      await noSleep.play();
    } catch (e) {}
  }
  function wakeOff() {
    try { if (REC && REC.wake) REC.wake.release(); } catch (e) {}
    try { if (noSleep) { noSleep.pause(); noSleep.remove(); noSleep = null; } } catch (e) {}
  }
  // The phone took the microphone away: close this part properly (so its audio file is complete), wait, then carry on.
  function pauseRec(why) {
    if (!REC || REC.paused) return;
    var old = REC.mr, now = Date.now();
    var at = now - REC.lastData > 15000 ? REC.lastData : now;   // sound stopped arriving earlier than now: count only up to then
    var inPart = Math.max(0, Math.round((at - REC.partStart) / 1000));
    if (!REC.gotData && at !== now) old.dropIt = true;   // this part never got any sound: do not send an empty file
    REC.paused = at; REC.mr = null; REC.before += inPart;
    REC.n++;   // the next part gets a new number (numbers may skip; the server counts parts)
    updRec({n: REC.n, secs: REC.before});
    try { old.stop(); } catch (e) {}
    REC.gaps = (REC.gaps || 0) + 1;
    if (document.visibilityState === 'visible') resumeRec();
    else paintRec();
  }
  async function resumeRec(byTap) {
    if (!REC || !REC.paused) return;
    if (!micLive()) {
      try { REC.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      try { REC.stream = await navigator.mediaDevices.getUserMedia(MIC_ASK); }
      catch (e) { if (byTap) A.toast('No microphone. Allow the microphone for this app, then tap Continue recording.', true); recScreen(); return; }
    }
    if (!REC || !REC.paused) return;
    var lost = Math.round((Date.now() - REC.paused) / 1000);
    if (lost >= 3) { REC.lost = (REC.lost || 0) + lost; REC.kept = 0; }
    REC.paused = 0; newPart(); wakeOn(); recScreen();
    if (lost >= 3) A.toast('▶ Recording again. ' + mmss(lost) + ' was not recorded: the phone had stopped the microphone.', true);
  }
  // what happened while the phone was locked or the app was away, kept on the recording screen so it is not missed
  function awayHtml() {
    if (!REC) return '';
    return (REC.lost ? '<div style="color:var(--red);margin-top:6px">⚠️ ' + mmss(REC.lost) + ' not recorded so far: the phone stopped the microphone (screen off, a call, or another app).</div>' : '') +
      (REC.kept ? '<div style="margin-top:6px">✅ Recording carried on while the phone was locked or the app was away (' + mmss(REC.kept) + ').</div>' : '');
  }
  /* Screen locked or app left: the recording is NOT stopped. Everything so far is closed as a complete file, and a new part carries on.
     Phones that allow recording in the background (most Android phones) keep going. An iPhone cuts the microphone itself;
     that shows as a dead or silent microphone, and the recording then pauses and carries on when the app is back. */
  function onVis() {
    if (!REC) return;
    if (document.visibilityState !== 'visible') {
      if (!REC.paused) { if (micLive() && !stalled()) rollPart(); else pauseRec('mic'); }
      REC.hidAt = Date.now(); REC.gapMax = 0; REC.gapsAtHide = REC.gaps || 0;
      return;
    }
    wakeOn(); REC.visAt = Date.now();
    var away = REC.hidAt ? Math.round((Date.now() - REC.hidAt) / 1000) : 0, gapsBefore = REC.gapsAtHide || 0;
    REC.hidAt = 0;
    if (REC.paused) { resumeRec(); return; }
    // back in the app: give the recorder a moment to hand over what it has, then check that sound really kept arriving the whole time
    setTimeout(function () {
      if (!REC || REC.paused || document.visibilityState !== 'visible') return;
      if (!micLive() || stalled()) { pauseRec('mic'); return; }
      if ((REC.gaps || 0) !== gapsBefore) return;   // it was paused and picked up again meanwhile: the person has already been told
      var gap = Math.round(Math.max(REC.gapMax || 0, Date.now() - REC.lastData) / 1000);
      if (gap * 1000 > STALL_MS) {
        // the phone froze the app for a while: the sound in between is missing, so say so and carry on in a clean new part
        REC.lost = (REC.lost || 0) + gap; REC.kept = 0; REC.gaps = (REC.gaps || 0) + 1;
        if (REC.mr) REC.mr.frozen = gap * 1000;
        rollPart(); REC.before = Math.max(0, REC.before - gap); updRec({secs: REC.before});
        recScreen();
        A.toast('⚠️ The phone paused the recording while the screen was off: about ' + mmss(gap) + ' is missing.', true);
      } else if (away >= 20) {
        REC.kept = away; recScreen();
        A.toast('✅ Recording carried on while the phone was locked or the app was away (' + mmss(away) + ').');
      }
    }, 2500);
  }
  function onLeave(e) { if (REC) { e.preventDefault(); e.returnValue = ''; } }
  function mark() { if (!REC || REC.paused) return; REC.marks.push(Math.floor((Date.now() - REC.partStart) / 1000)); A.toast('📌 Marked at ' + mmss(elapsed())); paintRec(); }

  function recScreen() {
    A.st.screen = 'rec';
    var paused = !!REC.paused;
    document.getElementById('app').innerHTML = A.topBar(paused ? 'Paused' : 'Recording', 'mini mini', '', '') +
      '<div class="wrap"><div class="recbox' + (paused ? ' paused' : '') + '"><div class="recdot"></div><div class="rectime" id="rec-time">0:00</div><div class="rectitle">' + esc(REC.title) + '</div>' +
      '<div class="note" id="rec-sent"></div><div class="note" id="rec-away">' + awayHtml() + '</div></div>' +
      (paused ? '<div class="mtwarn" style="margin-top:14px">⏸ <b>Recording paused.</b> The phone stopped the microphone (screen locked, a call, or another app). Everything before this is kept.</div>' +
        '<div class="btn-row" style="margin-top:14px"><button class="btn gold" id="rec-go" style="min-height:64px;font-size:18px">▶ Continue recording</button><button class="btn red" id="rec-stop" style="min-height:64px;font-size:18px">■ Stop</button></div>'
      : '<div class="btn-row" style="margin-top:14px"><button class="btn ghost" id="rec-mark" style="min-height:64px;font-size:18px">📌 Mark this</button><button class="btn red" id="rec-stop" style="min-height:64px;font-size:18px">■ Stop</button></div>') +
      '<div class="panel note" style="margin-top:14px">mini mini keeps the screen on. If the screen locks: most <b>Android</b> phones keep recording. An <b>iPhone</b> stops its microphone while locked (Apple\'s rule for web apps), so unlock it and recording carries on by itself; the locked time is not recorded. <b>Long meeting on an iPhone, or you want the phone locked?</b> Record with <b>Voice Memos</b>, then use <b>⬆ Upload a recording</b> after the meeting.<br>Recording stops by itself at 4 hours. Say <b>"mini mini, …"</b> or tap <b>📌 Mark this</b> when something must go into the minutes.</div></div>';
    var mk = document.getElementById('rec-mark'); if (mk) mk.onclick = mark;
    var gb = document.getElementById('rec-go'); if (gb) gb.onclick = function () { resumeRec(true); };
    document.getElementById('rec-stop').onclick = async function () { if (await A.confirmBox('Stop recording?', 'mini mini then writes the minutes. You can\'t add more to this recording afterwards.', 'Stop and write minutes')) stopRec(false); };
    paintRec();
  }
  function paintRec() {
    var t = document.getElementById('rec-time'); if (t && REC) t.textContent = mmss(elapsed());
    var s = document.getElementById('rec-sent'), w = waiting();
    if (s && REC) s.textContent = 'Part ' + (REC.n + 1) + ' · ' + (w ? w + ' part(s) waiting to send' : 'all earlier parts sent');
    var banner = document.getElementById('mm-wait'); if (banner) banner.textContent = w ? '⏳ ' + w + ' recording part(s) still sending. Keep the app open with internet.' : '';
  }
  async function stopRec(auto) {
    if (!REC) return;
    var r = REC, total = elapsed(), inPart = r.paused ? 0 : (Date.now() - r.partStart) / 1000, made = (lsGet(LS_REC) || {}).made || [];
    var parts = made.length + (!r.paused && made.indexOf(r.n) < 0 && inPart >= 1 ? 1 : 0);
    wakeOff(); REC = null;
    clearInterval(r.timer);
    try { if (r.mr) r.mr.stop(); } catch (e) {}
    setTimeout(function () { r.stream.getTracks().forEach(function (t) { t.stop(); }); }, 500);
    document.removeEventListener('visibilitychange', onVis); window.removeEventListener('beforeunload', onLeave);
    lsSet(LS_REC, {id: r.id, title: r.title, n: parts, secs: total, stopped: true});
    if (auto) A.toast('4 hours reached: recording stopped.');
    finish(r.id, parts, total, r.title);
  }
  // The waiting screen shows at once; telling the server runs behind it.
  async function finish(id, parts, secs, title) {
    cache.list = cachedList();
    if (cache.list) {   // the list already shows it as being written
      var l = cache.list.meetings.slice(), at = l.map(function (m) { return m.id; }).indexOf(id);
      if (at >= 0) { l[at] = Object.assign({}, l[at], {status: 'processing', secs: secs}); setList(Object.assign({}, cache.list, {meetings: l})); }
    }
    A.st.screen = 'meeting'; openTok = null;
    waitScreen(id, {title: title || 'Meeting'});
    for (var i = 0; i < 20; i++) {
      try { await A.api('mtFinish', {id: id, parts: parts, secs: secs}, {quiet: true}); lsSet(LS_REC, null); break; }
      catch (e) { if (e.code === 'forbidden' || e.code === 'not_found') { lsSet(LS_REC, null); break; } A.toast('No internet. Trying again…', true); await new Promise(function (r) { setTimeout(r, 5000); }); }
    }
    kick(id);
  }

  /* the app was closed during a recording: carry on, or finish it */
  async function resumeCheck() {
    var r = lsGet(LS_REC);
    if (!REC) {   // parts kept while recording but never closed (the app was shut): send them as they are
      var half = (await allParts()).filter(function (p) { return !p.ready; });
      for (var i = 0; i < half.length; i++) { half[i].ready = true; await putPart(half[i]); }
    }
    pump();
    if (!r || REC) return;
    if (r.stopped) { finish(r.id, r.n, r.secs, r.title); return; }
    var made = r.made || [], last = (await allParts()).filter(function (p) { return p.id === r.id && p.n === r.n; })[0];
    var secs = r.secs + (last ? last.secs : 0);
    var go = await A.confirmBox('Recording was interrupted', 'The app closed while recording "' + esc(r.title) + '" (about ' + mmss(secs) + ' kept). Carry on recording the same meeting?<br><br>Tap <b>Cancel</b> to stop here: mini mini then writes the minutes from what was kept.', 'Carry on recording');
    if (go) {
      try { var stream = await navigator.mediaDevices.getUserMedia(MIC_ASK); updRec({n: r.n + 1, secs: secs}); record(stream, r.id, r.title, r.n + 1, secs); return; }
      catch (e) { A.toast('No microphone access.', true); }
    }
    lsSet(LS_REC, Object.assign(r, {stopped: true, n: made.length, secs: secs}));
    finish(r.id, made.length, secs, r.title);
  }

  /* ---------- meetings screen ---------- */
  /* The last list is kept on the phone, so Meetings opens at once and is then brought up to date. */
  function whoKey() { return (A.st.demo ? 'd:' : '') + (A.isGM() ? 'GM' : (A.st.me && A.st.me.id || '')); }
  function cachedList() { if (cache.list) return cache.list; var c = lsGet('mm_list'); return c && c.who === whoKey() ? c.r : null; }
  function setList(r) { cache.list = r; lsSet('mm_list', {who: whoKey(), r: r}); }
  function myName() { var r = cache.list; return (r && r.me && r.me.name) || (A.st.me && A.st.me.name) || ''; }

  /* Folders: a meeting of two people is filed under the other person's name; any other meeting under its fixed name. */
  function folderOf(m) {
    var seen = {}, ps = [], mine = myName().trim().toLowerCase();
    (m.people || []).map(function (p) { return p.name; }).concat([m.byName]).forEach(function (n) { n = String(n || '').trim(); var k = n.toLowerCase(); if (n && !seen[k]) { seen[k] = 1; ps.push(n); } });
    var others = ps.filter(function (n) { return n.toLowerCase() !== mine; });
    if (ps.length === 2 && others.length === 1) return {key: 'p:' + others[0].toLowerCase(), label: others[0], one: true};
    if (ps.length === 2) return {key: 'p:' + ps.map(function (n) { return n.toLowerCase(); }).sort().join('&'), label: ps.join(' & '), one: true};
    var name = String(m.series || m.title || 'Meeting').trim();
    return {key: 'g:' + name.toLowerCase(), label: name, one: false};
  }
  function folders(r) {
    var map = {}, out = [];
    ((r && r.meetings) || []).forEach(function (m) {   // newest first
      var f = folderOf(m), x = map[f.key];
      if (!x) { x = map[f.key] = {key: f.key, label: f.label, one: f.one, list: []}; out.push(x); }
      x.list.push(m);
    });
    return out;
  }
  function groupNames() { return folders(cachedList()).filter(function (f) { return !f.one; }).map(function (f) { return f.label; }); }
  function isMe(p) { return !!(p && ((p.id && A.st.me && p.id === A.st.me.id) || (p.name && p.name.trim().toLowerCase() === myName().trim().toLowerCase()))); }
  function autoTitle(people) { var o = (people || []).filter(function (p) { return !isMe(p); }); return o.length === 1 ? '1-to-1: ' + o[0].name : 'Team meeting'; }
  function titleField(preset) {
    return '<label class="f">Meeting name</label><input type="text" id="mt-title" maxlength="80" list="mt-names" placeholder="e.g. Monday Team Meeting" value="' + esc(preset && preset.title || '') + '">' +
      '<datalist id="mt-names">' + groupNames().map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>' +
      '<div class="note">Group meeting: use the <b>same name every time</b>, so all of them stay in one folder. A meeting of two people is filed under the person\'s name by itself; you can leave the name empty.</div>';
  }
  function rowHtml(m) {
    return '<div class="alert" data-mt="' + esc(m.id) + '"><div class="txt" style="flex:1"><div class="row1" style="display:flex;justify-content:space-between;gap:8px"><b>' + esc(m.title) + '</b>' + chip(m) + '</div>' +
      '<div class="note">' + esc(A.fmtTime(m.started)) + (m.secs ? ' · ' + mmss(m.secs) : '') + ' · recorded by ' + esc(m.byName) + ' · ' + (m.people || []).length + ' people' +
      (m.manage && m.status === 'approved' ? ' · tasks done ' + m.tasksDone + '/' + m.tasksTotal : '') + '</div>' +
      (m.headline ? '<div style="margin-top:4px">' + esc(m.headline) + '</div>' : '') + leftHtml(m) + '</div></div>';
  }
  // Every meeting record is deleted by itself 90 days after the meeting; say so when it is close.
  function leftHtml(m) {
    var end = Date.parse(m.keepUntil || '') || (Date.parse(m.started) + 90 * 86400000), d = Math.ceil((end - Date.now()) / 86400000);
    return d <= 14 ? '<div class="note" style="color:var(--red)">🗑 Deleted by itself ' + (d <= 0 ? 'today' : 'in ' + d + ' day' + (d === 1 ? '' : 's')) + '. Copy anything you still need.</div>' : '';
  }
  var KEEP_NOTE = '<p class="note" style="margin-top:12px">🗑 Every meeting record (minutes, tasks and recording) is deleted by itself 90 days after the meeting.</p>';
  function bindRows() {
    document.querySelectorAll('[data-mt]').forEach(function (b) { b.onclick = function () { openMeeting(b.dataset.mt, false, true); }; });
    bindTicks(document.getElementById('app'));
    paintRec();
  }
  // today's AI minutes for the whole team (the daily cap keeps the OpenAI cost under control)
  function usageHtml(r) {
    var u = r && r.usage; if (!u || !u.capMin) return '';
    var left = Math.max(0, u.capMin - u.usedMin), full = left <= 0, low = !full && left < 30;
    return '<p class="note" style="margin-top:8px' + (full ? ';color:#c0392b;font-weight:700' : low ? ';color:#b9770e' : '') + '">⏱ AI minutes today (whole team): ' + u.usedMin + ' of ' + u.capMin + ' min used' +
      (full ? ' · limit reached, try again tomorrow' : low ? ' · only ' + left + ' min left today' : '') + '</p>';
  }
  function paintList(r) {
    var isAgent = !A.isGM(), my = (r && r.myTasks) || [], todo = my.filter(function (t) { return !t.done && t.kind !== 'comment'; }), fs = folders(r);
    document.getElementById('app').innerHTML = A.topBar('Meetings', 'mini mini', '<button class="icon" id="back">←</button>', '<button class="icon" id="mt-ref">↻</button>') +
      '<div class="wrap"><div id="mm-wait" class="note"></div>' +
      '<button class="btn red" id="mt-new" style="width:100%;min-height:58px;font-size:17px">🎙 Record a meeting</button>' +
      '<button class="btn ghost" id="mt-up" style="width:100%;margin-top:8px">⬆ Upload a recording (e.g. iPhone Voice Memos)</button>' + usageHtml(r) +
      (!r ? '<div class="panel empty" style="margin-top:14px"><div class="spin" style="margin:0 auto 8px"></div>Loading meetings…</div>' :
      (isAgent ? '<div class="section-title">My tasks from meetings <span>' + todo.length + ' to do</span></div>' + tasksHtml(my, true) : '') +
      (fs.length ? '<div class="section-title">By person or meeting <span>tap to see all, or record the next one</span></div><div class="alerts">' + fs.map(function (f) {
        var busy = f.list.filter(function (m) { return m.manage && (m.status === 'processing' || m.status === 'review'); }).length;
        return '<div class="alert" data-folder="' + esc(f.key) + '"><div class="txt" style="flex:1"><div class="row1" style="display:flex;justify-content:space-between;gap:8px"><b>' + (f.one ? '👤 ' : '👥 ') + esc(f.label) + '</b><span class="chip open">' + f.list.length + '</span></div>' +
          '<div class="note">Last: ' + esc(A.fmtTime(f.list[0].started)) + (busy ? ' · ' + busy + ' not sent yet' : '') + '</div></div><span style="font-size:20px;opacity:.5">›</span></div>';
      }).join('') + '</div>' : '') +
      '<div class="section-title">' + (A.isGM() ? 'All meetings' : 'Meetings') + '</div>' +
      (r.meetings.length ? '<div class="alerts">' + r.meetings.map(rowHtml).join('') + '</div>' : '<div class="panel empty">No meetings yet. Tap <b>🎙 Record a meeting</b> at the start of your next meeting.</div>') + KEEP_NOTE) + '</div>';
    document.getElementById('back').onclick = A.home;
    document.getElementById('mt-ref').onclick = open;
    document.getElementById('mt-new').onclick = function () { startSheet(); };
    document.getElementById('mt-up').onclick = function () { uploadSheet(); };
    document.querySelectorAll('[data-folder]').forEach(function (b) { b.onclick = function () { cache.folder = b.dataset.folder; paintFolder(); }; });
    bindRows();
    if (r) preload(r.meetings);
  }
  function paintFolder() {
    var f = folders(cachedList()).filter(function (x) { return x.key === cache.folder; })[0];
    if (!f) { cache.folder = null; paintList(cachedList()); return; }
    var preset = {title: f.one ? '' : f.label, people: (f.list[0].people || []).slice()};
    document.getElementById('app').innerHTML = A.topBar(f.label, f.one ? 'Meetings with' : 'Meeting', '<button class="icon" id="back">←</button>', '<button class="icon" id="mt-ref">↻</button>') +
      '<div class="wrap"><div id="mm-wait" class="note"></div>' +
      '<button class="btn red" id="mt-new" style="width:100%;min-height:58px;font-size:17px">🎙 Record: ' + esc(f.label) + '</button>' +
      '<button class="btn ghost" id="mt-up" style="width:100%;margin-top:8px">⬆ Upload a recording here</button>' +
      '<div class="section-title">' + (f.one ? 'Every meeting with ' + esc(f.label) : 'Every ' + esc(f.label)) + ' <span>' + f.list.length + '</span></div>' +
      '<div class="alerts">' + f.list.map(rowHtml).join('') + '</div>' + KEEP_NOTE + '</div>';
    document.getElementById('back').onclick = function () { cache.folder = null; paintList(cachedList()); };
    document.getElementById('mt-ref').onclick = refresh;
    document.getElementById('mt-new').onclick = function () { startSheet(preset); };
    document.getElementById('mt-up').onclick = function () { uploadSheet(preset); };
    bindRows();
    preload(f.list);
  }
  function repaint() { if (A.st.screen !== 'meetings') return; if (cache.folder) paintFolder(); else paintList(cachedList()); }
  async function refresh() {
    var r;
    try { r = await A.api('mtList', {}, {quiet: true}); } catch (e) { if (!cachedList()) A.showErr(e); return; }
    if (pendingMt) { drive(); return; }   // a change is still being saved: what is on screen is newer
    var same = JSON.stringify(r) === JSON.stringify(cache.list);
    setList(r);
    if (!same) repaint();
    drive();
  }
  // While the list is open, keep the minutes being written moving and show them as soon as they are ready.
  var driving = null;
  async function drive() {
    if (driving) return;
    var me = driving = {};
    try {
      while (driving === me && A.st.screen === 'meetings') {
        var todo = ((cache.list && cache.list.meetings) || []).filter(function (m) { return m.manage && m.status === 'processing'; }).slice(0, 4);
        if (!todo.length) break;
        var res = await Promise.all(todo.map(function (m) { return kick(m.id); }));
        if (driving === me && res.some(function (p) { return p && p.status !== 'processing'; })) { driving = null; refresh(); return; }
        await new Promise(function (r) { setTimeout(r, 5000); });
      }
    } finally { if (driving === me) driving = null; }
  }
  function open() {
    A.st.screen = 'meetings'; cache.folder = null;
    paintList(cachedList());   // at once, from what this phone saw last
    loadNames();
    return refresh();
  }
  function onBack() {   // the agent came back to the app: carry on sending, and show what changed
    if (document.visibilityState !== 'visible' || !A) return;
    pump();
    if (A.st.screen === 'meetings' && !REC) refresh();
  }
  var KINDN = {task: '任务 Task', homework: '功课 Homework', comment: '💬 Comment'};
  function tasksHtml(list, withMeeting) {
    if (!list.length) return '<div class="panel empty">Nothing yet.</div>';
    return '<div class="panel">' + list.map(function (t) {
      var c = t.kind === 'comment';
      return '<label class="check"' + (t.done ? ' style="opacity:.6"' : '') + '>' + (c ? '<span>💬</span>' : '<input type="checkbox" data-tick="' + esc(t.id) + '"' + (t.done ? ' checked' : '') + (t.id ? '' : ' disabled') + '>') +
        '<span style="flex:1"><span class="note">' + KINDN[t.kind] + (withMeeting && t.meeting ? ' · ' + esc(t.meeting) : '') + (t.due ? ' · due ' + esc(t.due) : '') + '</span><br>' +
        (t.done ? '<s>' + esc(t.text) + '</s>' : esc(t.text)) + '</span></label>';
    }).join('') + '</div>';
  }
  function bindTicks(el) {
    el.querySelectorAll('[data-tick]').forEach(function (c) {
      c.onchange = function () {
        var id = c.dataset.tick, done = c.checked;
        markTick(id, done);
        A.toast(done ? '✅ Done' : 'Marked not done');
        later('tick:' + id, 'mtTick', {taskId: id, done: done}).catch(function (e) { markTick(id, !done); if (c.checked === done) c.checked = !done; A.toast('Not saved. ' + (A.ERR[e.code] || 'Please try again.'), true); });
      };
    });
  }

  // the tick is also put into what this phone remembers, so it is right when the screen opens again
  function markTick(id, done) {
    function set(t) { return t.id === id ? Object.assign({}, t, {done: done}) : t; }
    var l = cachedList(); if (l && l.myTasks) setList(Object.assign({}, l, {myTasks: l.myTasks.map(set)}));
    Object.keys(det).forEach(function (k) { if ((det[k].tasks || []).some(function (t) { return t.id === id; })) detSet(k, Object.assign({}, det[k], {tasks: det[k].tasks.map(set)})); });
  }
  /* Save behind the screen. Changes to the same thing go one after the other, in order; a lost connection is tried twice more. */
  var chains = {}, pendingMt = 0;
  function later(key, op, body) {
    pendingMt++; A.saving(1);
    function send(left) { return A.api(op, body, {quiet: true}).catch(function (e) { if (e.code !== 'network' || !left) throw e; return new Promise(function (r) { setTimeout(r, 3000); }).then(function () { return send(left - 1); }); }); }
    var p = (chains[key] || Promise.resolve()).catch(function () {}).then(function () { return send(2); });
    chains[key] = p;
    function end() { pendingMt--; A.saving(-1); if (chains[key] === p) delete chains[key]; }
    p.then(end, end);
    return p;
  }

  /* ---------- one meeting ---------- */
  var polling = null;
  /* Meeting details are kept on the phone too (the last 12 opened or pre-loaded), so a meeting opens at once
     and is then brought up to date. Nothing is repainted once the person has started tapping or typing. */
  var det = {}, DET_MAX = 12, openTok = null, touched = false;
  function detGet(id) { if (det[id]) return det[id]; var c = lsGet('mm_det'); return c && c.who === whoKey() && c.m && c.m[id] || null; }
  function detSet(id, r) {
    det[id] = r;
    var c = lsGet('mm_det'); if (!c || c.who !== whoKey() || !c.m) c = {who: whoKey(), m: {}, o: []};
    c.m[id] = r; c.o = (c.o || []).filter(function (x) { return x !== id; }); c.o.push(id);
    while (c.o.length > DET_MAX) delete c.m[c.o.shift()];
    lsSet('mm_det', c);
  }
  function detDrop(id) { delete det[id]; var c = lsGet('mm_det'); if (c && c.m && c.m[id]) { delete c.m[id]; c.o = (c.o || []).filter(function (x) { return x !== id; }); lsSet('mm_det', c); } }
  // Fetch the details of the first few meetings on screen in the background, so tapping one shows it at once.
  var preTok = null;
  async function preload(list) {
    var me = preTok = {}, ids = (list || []).slice(0, 6).map(function (m) { return m.id; }).filter(function (id) { return !det[id]; });
    for (var i = 0; i < ids.length; i++) {
      if (preTok !== me || A.st.screen !== 'meetings') return;
      try { detSet(ids[i], await A.api('mtGet', {id: ids[i]}, {quiet: true})); } catch (e) { return; }
    }
  }
  async function showMeeting(id, r, watch) {
    var m = r.meeting;
    if (m.status === 'processing' || (m.status === 'recording' && watch)) { waitScreen(id, m); return; }
    if (r.manage && (m.status === 'review' || (m.status === 'approved' && A.st.editMt === id))) { await loadNames(); if (A.st.screen === 'meeting') reviewScreen(r); return; }
    viewScreen(r);
  }
  // quick: show what the phone already has first (used when a meeting is tapped); otherwise always wait for the server.
  async function openMeeting(id, watch, quick) {
    A.st.screen = 'meeting'; polling = null;
    var tok = openTok = {}, had = quick ? detGet(id) : null, r;
    if (had) { await showMeeting(id, had, watch); touched = false; }
    else {
      var lm = ((cache.list && cache.list.meetings) || []).filter(function (x) { return x.id === id; })[0];
      document.getElementById('app').innerHTML = A.topBar(lm ? lm.title : 'Meeting', 'mini mini', '<button class="icon" id="back">←</button>', '') +
        '<div class="wrap"><div class="panel empty"><div class="spin" style="margin:0 auto 8px"></div>Opening…</div></div>';
      document.getElementById('back').onclick = function () { openTok = null; open(); };
    }
    if (pendingMt && had) return;   // a change to it is still being saved: what is on screen is newer
    try { r = await A.api('mtGet', {id: id}, {quiet: true}); }
    catch (e) { if (tok !== openTok) return; if (e.code === 'not_found' || e.code === 'forbidden') detDrop(id); if (!had || e.code === 'not_found' || e.code === 'forbidden') { A.showErr(e); open(); } return; }
    if (pendingMt && had) return;
    detSet(id, r);
    if (tok !== openTok || A.st.screen !== 'meeting') return;
    if (!had || (!touched && JSON.stringify(r) !== JSON.stringify(had))) { polling = null; showMeeting(id, r, watch); }
  }
  ['input', 'pointerdown', 'keydown'].forEach(function (ev) { document.addEventListener(ev, function () { touched = true; }, true); });

  var retrying = null;   // "Try again" still on its way to the server
  async function waitScreen(id, m) {
    document.getElementById('app').innerHTML = A.topBar(m.title, 'mini mini', '<button class="icon" id="back">←</button>', '') +
      '<div class="wrap"><div class="recbox"><div class="spin" style="margin:0 auto 12px"></div><b id="wt-h">mini mini is writing the minutes…</b><div class="note" id="wt-n" style="margin-top:6px"></div><div id="mm-wait" class="note"></div></div>' +
      '<div class="panel note" id="wt-safe" style="margin-top:14px"></div>' +
      '<p class="note">mini mini already turned most of the meeting into text while you were recording, so this usually takes about a minute. An uploaded recording takes longer: about 1 to 2 minutes for each hour, after it has been sent. The meeting shows <b>✍️ Writing minutes…</b> in Meetings, then <b>👀 Ready to check</b>.</p></div>';
    function safe() { var w = waiting(), e = document.getElementById('wt-safe'), t = w ? '⏳ <b>Stay in the app a little longer:</b> ' + w + ' part(s) of the recording are still being sent from this phone. If you leave now nothing is lost, but sending only carries on when you open the app again.' : lsGet(LS_REC) ? '⏳ <b>Saving…</b> Stay in the app for a few more seconds.' : '✅ <b>The recording is saved.</b> You can leave the app, reply WhatsApp or use the phone for other things. The minutes carry on being written, and are here when you come back.'; if (e && e.dataset.t !== t) { e.dataset.t = t; e.innerHTML = t; } }
    safe();
    document.getElementById('back').onclick = function () { polling = null; open(); };
    var me = polling = {}, wake = null;
    function mine() { return polling === me && A.st.screen === 'meeting'; }
    function rest(ms) { return new Promise(function (r) { wake = r; setTimeout(r, ms); }); }
    function over(p) { return p && p.status !== 'processing' && p.status !== 'recording'; }
    function done(p) {   // the finished minutes usually come with the answer: show them straight away
      polling = null; onKick = null;
      if (p.detail) { detSet(id, p.detail); touched = false; openTok = null; showMeeting(id, p.detail); } else openMeeting(id);
    }
    onKick = function (kid, p) { if (kid !== id || !mine()) return; if (over(p)) done(p); else if (wake) wake(); };
    if (retrying) { await retrying; retrying = null; }
    while (mine()) {
      var p, n = document.getElementById('wt-n');
      try { p = await A.api('mtProgress', {id: id}, {quiet: true}); }
      catch (e) { if (!mine()) return; if (e.code === 'not_found' || e.code === 'forbidden') { polling = null; A.showErr(e); open(); return; } if (n) n.textContent = 'Waiting for the server… (' + (A.ERR[e.code] || e.code) + ')'; await rest(6000); continue; }
      if (!mine()) return;
      if (over(p)) { done(p); return; }
      safe();
      if (n) n.textContent = p.status === 'recording' ? 'Saving the recording…' : (p.got < p.expected ? 'Receiving the recording: ' + p.got + ' of ' + p.expected + ' parts' : p.done < p.expected ? 'Turning speech into text: ' + p.done + ' of ' + p.expected + ' parts' : 'Writing the summary…') + (p.err ? ' · retrying (' + p.err + ')' : '');
      if (p.status === 'processing' && !p.working && !kicks[id]) kick(id);
      await rest(2500);
    }
  }

  function lines(a) { return (a || []).join('\n'); }
  function itemsText(a) { return (a || []).map(function (x) { return x.what + (x.due ? ' | ' + x.due : ''); }).join('\n'); }
  function readLines(v) { return v.split('\n').map(function (s) { return s.trim(); }).filter(Boolean); }
  function readItems(v) { return readLines(v).map(function (s) { var i = s.lastIndexOf('|'); return i > 0 ? {what: s.slice(0, i).trim(), due: s.slice(i + 1).trim()} : {what: s, due: ''}; }); }

  function personCard(p, i) {
    var opts = '<option value="">— not in the app (nothing sent) —</option>' + (names || []).map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === p.agentId ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('');
    return '<div class="panel mtp" data-i="' + i + '" style="margin-bottom:10px">' +
      '<div style="display:flex;gap:8px;align-items:center"><b style="flex:1">👤 ' + esc(p.name || 'New person') + '</b><button class="btn ghost small" data-rm="' + i + '">Remove</button></div>' +
      '<label class="f">Send to</label><select class="p-agent">' + opts + '</select>' +
      (!p.agentId && (p.tasks.length || p.homework.length || p.comments.length) ? '<div class="note" style="color:var(--red)">Choose who this is, or their tasks are not sent.</div>' : '') +
      '<label class="f">任务 Tasks (one per line; add " | due date" if any)</label><textarea class="p-tasks" style="min-height:60px">' + esc(itemsText(p.tasks)) + '</textarea>' +
      '<label class="f">功课 Homework</label><textarea class="p-hw" style="min-height:50px">' + esc(itemsText(p.homework)) + '</textarea>' +
      '<label class="f">💬 Leader comments</label><textarea class="p-cm" style="min-height:50px">' + esc(lines(p.comments)) + '</textarea>' +
      '<label class="check" style="border:0"><input type="checkbox" class="p-share"' + (p.share ? ' checked' : '') + '> Let this agent see the comments (otherwise only you see them)</label></div>';
  }

  function listAdd(m) {   // a meeting just started: in the list at once
    var l = cachedList(); if (l && l.meetings && !l.meetings.some(function (x) { return x.id === m.id; })) setList(Object.assign({}, l, {meetings: [Object.assign({}, m, {manage: true, tasksTotal: 0, tasksDone: 0, headline: ''})].concat(l.meetings)}));
  }
  function listStatus(id, status, m) {
    var l = cachedList(); if (!l) return;
    setList(Object.assign({}, l, {meetings: l.meetings.map(function (x) { return x.id === id ? Object.assign({}, x, m || {}, {status: status}) : x; })}));
  }
  function reviewScreen(r) {
    A.st.mt = r.meeting.id;
    var m = r.meeting, s = r.summary || {summary: [], decisions: [], people: [], mini: [], next: {}, unclear: []};
    s.people = s.people || []; s.next = s.next || {};
    function paint() {
      document.getElementById('app').innerHTML = A.topBar('Check the minutes', m.title, '<button class="icon" id="back">←</button>', '') +
        '<div class="wrap mtform">' +
        '<div class="panel note">mini mini wrote this from the recording. <b>Check it, fix anything wrong, choose who each person is, then tap Approve and send.</b> Nothing reaches the agents before that.' +
        (s.missing ? '<br>⚠️ ' + s.missing + ' part(s) of the recording never arrived.' : '') + (s.failedParts ? '<br>⚠️ ' + s.failedParts + ' part(s) could not be turned into text.' : '') + '</div>' +
        ((s.unclear || []).length ? '<div class="panel" style="margin-top:10px;border-color:var(--gold)"><b>Not sure about:</b><ul style="margin:6px 0 0 18px;padding:0">' + s.unclear.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '') +
        '<label class="f">Meeting name</label><input type="text" id="rv-title" maxlength="80" value="' + esc(m.title) + '">' +
        '<label class="f">重点 Key points (one per line)</label><textarea id="rv-sum" style="min-height:120px">' + esc(lines(s.summary)) + '</textarea>' +
        '<label class="f">决定 Decisions</label><textarea id="rv-dec" style="min-height:60px">' + esc(lines(s.decisions)) + '</textarea>' +
        '<label class="f">📌 mini mini notes</label><textarea id="rv-mini" style="min-height:50px">' + esc(lines(s.mini)) + '</textarea>' +
        '<div class="section-title">Each person <button class="btn ghost small" id="rv-addp">+ Add person</button></div>' +
        s.people.map(personCard).join('') +
        '<div class="section-title">📅 Next meeting</div><div class="panel">' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><div><label class="f">Date</label><input type="date" id="rv-nd" value="' + esc(s.next.date || '') + '"></div><div><label class="f">Time</label><input type="time" id="rv-nt" value="' + esc(s.next.time || '') + '"></div></div>' +
        (s.next.note ? '<div class="note">mini mini heard: ' + esc(s.next.note) + '</div>' : '') +
        '<label class="f">Name in the calendar</label><input type="text" id="rv-nn" maxlength="80" value="' + esc(m.title.replace(/\s*\d{1,2}\s+\w{3}$/, '') || m.title) + '">' +
        '<label class="check" style="border:0"><input type="checkbox" id="rv-nset"' + (s.next.date ? ' checked' : '') + '> Put it in REDEFINE Calendar for everyone in this meeting (those who connected their calendar)</label></div>' +
        '<details style="margin-top:14px"><summary><b>Full transcript</b> (' + r.parts.length + ' part(s))</summary><div class="panel" style="white-space:pre-wrap;font-size:13.5px;margin-top:8px">' +
          r.parts.map(function (p) { return '<b>Part ' + (p.n + 1) + '</b>' + (p.marks && p.marks.length ? ' 📌' : '') + '\n' + esc(p.status === 'done' ? p.text : '(could not be turned into text: ' + (p.err || p.status) + ')'); }).join('\n\n') + '</div></details>' +
        '<div class="actions" style="margin-top:16px"><div class="btn-row"><button class="btn ghost" id="rv-save">Save draft</button><button class="btn gold" id="rv-ok">✅ Approve and send</button></div>' +
        '<button class="btn ghost small" id="rv-del" style="margin-top:10px;width:100%;color:var(--red)">Delete this meeting…</button></div></div>';
      bind();
    }
    function collect() {
      var el = document.getElementById('app');
      el.querySelectorAll('.mtp').forEach(function (c) {
        var p = s.people[+c.dataset.i];
        p.agentId = c.querySelector('.p-agent').value;
        if (p.agentId && (!p.name || p.name === 'New person')) p.name = ((names || []).filter(function (a) { return a.id === p.agentId; })[0] || {}).name || p.name;
        p.tasks = readItems(c.querySelector('.p-tasks').value); p.homework = readItems(c.querySelector('.p-hw').value);
        p.comments = readLines(c.querySelector('.p-cm').value); p.share = c.querySelector('.p-share').checked;
      });
      s.summary = readLines(el.querySelector('#rv-sum').value); s.decisions = readLines(el.querySelector('#rv-dec').value); s.mini = readLines(el.querySelector('#rv-mini').value);
      s.next = {date: el.querySelector('#rv-nd').value, time: el.querySelector('#rv-nt').value, note: s.next.note || ''};
      m.title = el.querySelector('#rv-title').value.trim() || m.title;
    }
    function body() {
      var ppl = (m.people || []).slice();
      s.people.forEach(function (p) { if (p.agentId && !ppl.some(function (x) { return x.id === p.agentId; })) ppl.push({id: p.agentId, name: p.name}); });
      return {id: m.id, title: m.title, summary: s, people: ppl};
    }
    // Put what is on screen into the phone's copy (status: review or approved), so every screen shows it at once.
    function keep(status, next) {
      m.status = status; r.summary = s;
      var d = Object.assign({}, r, {summary: JSON.parse(JSON.stringify(s)), meeting: Object.assign({}, m, next !== undefined ? {next: next} : {})});
      if (status === 'approved' && next !== undefined) {
        d.tasks = [];
        s.people.forEach(function (p) {
          if (!p.agentId) return;
          function add(kind, text, due) { d.tasks.push({id: '', meetingId: m.id, meeting: m.title, agentId: p.agentId, agentName: p.name, kind: kind, text: text, due: due || '', done: false}); }
          p.tasks.forEach(function (x) { add('task', x.what, x.due); }); p.homework.forEach(function (x) { add('homework', x.what, x.due); }); p.comments.forEach(function (x) { add('comment', x); });
        });
      }
      detSet(m.id, d); listStatus(m.id, status, d.meeting);
      return d;
    }
    function bind() {
      var el = document.getElementById('app');
      el.querySelector('#back').onclick = function () { A.st.editMt = ''; open(); };
      el.querySelectorAll('[data-rm]').forEach(function (b) { b.onclick = function () { collect(); s.people.splice(+b.dataset.rm, 1); paint(); }; });
      el.querySelector('#rv-addp').onclick = function () { collect(); s.people.push({name: '', agentId: '', tasks: [], homework: [], comments: [], share: false}); paint(); };
      el.querySelector('#rv-save').onclick = function () {
        collect(); var b = JSON.parse(JSON.stringify(body()));
        keep('review'); A.toast('Draft saved');
        later('mt:' + m.id, 'mtDraft', b).catch(function (e) { A.toast('The draft did not save. ' + (A.ERR[e.code] || 'Please tap Save draft again.'), true); });
      };
      el.querySelector('#rv-ok').onclick = async function () {
        collect();
        var go = s.people.filter(function (p) { return p.agentId && (p.tasks.length || p.homework.length || p.comments.length); });
        var lost = s.people.filter(function (p) { return !p.agentId && (p.tasks.length || p.homework.length || p.comments.length); });
        var setNext = el.querySelector('#rv-nset').checked && s.next.date;
        var text = (go.length ? 'Each of these people gets the summary and their own items in their app:<br><b>' + go.map(function (p) { return esc(p.name); }).join(', ') + '</b>' : 'No agent gets any task.') +
          '<br>Everyone you listed in the meeting sees the summary.' +
          (lost.length ? '<br><br>⚠️ Not sent (not matched to anyone in the app): ' + lost.map(function (p) { return esc(p.name || '?'); }).join(', ') : '') +
          (s.people.some(function (p) { return p.comments.length && !p.share; }) ? '<br>Comments without the tick stay private to you.' : '') +
          (setNext ? '<br><br>📅 Next meeting ' + esc(s.next.date + ' ' + (s.next.time || '')) + ' goes into connected REDEFINE Calendars.' : '');
        if (!(await A.confirmBox('Approve and send?', text, 'Approve and send'))) return;
        // the sent minutes show at once; "Sent" is only said when the server has really done it
        var b = JSON.parse(JSON.stringify(Object.assign(body(), {confirm: true, skipUnmatched: true, setNext: !!setNext, nextTitle: el.querySelector('#rv-nn').value.trim()})));
        var was = m.status, shown = keep('approved', setNext ? {date: s.next.date, time: s.next.time, title: b.nextTitle || m.title, note: s.next.note} : null);
        A.st.editMt = ''; openTok = null; polling = null; touched = false; viewScreen(shown); window.scrollTo(0, 0); A.toast('Sending…');
        later('mt:' + m.id, 'mtApprove', b).then(function (res) {
          A.toast('✅ Sent to ' + res.sentTo + ' people (' + res.items + ' items)');
          if (res.detail) { detSet(m.id, res.detail); listStatus(m.id, 'approved', res.detail.meeting); if (A.st.screen === 'meeting' && A.st.mt === m.id) viewScreen(res.detail); }
        }, function (e) {
          keep(was); A.toast('Not sent. ' + (A.ERR[e.code] || 'Please try again.'), true);
          if (A.st.screen === 'meeting' && A.st.mt === m.id) { if (was === 'approved') A.st.editMt = m.id; reviewScreen(r); } else repaint();
        });
      };
      el.querySelector('#rv-del').onclick = async function () {
        if (!(await A.confirmBox('Delete this meeting?', 'The recording, the transcript, the minutes and every task sent from it are deleted. This cannot be undone.', 'Delete', true, 'DELETE'))) return;
        var old = cachedList(), d = detGet(m.id);
        detDrop(m.id); if (old) setList(Object.assign({}, old, {meetings: old.meetings.filter(function (x) { return x.id !== m.id; })}));
        var gone = later('mt:' + m.id, 'mtDelete', {id: m.id, confirm: true}); open(); A.toast('Meeting deleted');
        gone.catch(function (e) { if (d) detSet(m.id, d); if (old) setList(old); repaint(); A.toast('Not deleted. ' + (A.ERR[e.code] || 'Please try again.'), true); });
      };
    }
    paint();
  }

  function viewScreen(r) {
    A.st.mt = r.meeting.id;
    var m = r.meeting, s = r.summary || {}, nx = m.next || null, li = function (a) { return a && a.length ? '<ul style="margin:4px 0 0 18px;padding:0">' + a.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '<div class="note">—</div>'; };
    var byAgent = {};
    (r.tasks || []).forEach(function (t) { (byAgent[t.agentId] = byAgent[t.agentId] || {name: t.agentName || '', list: []}).list.push(t); });
    document.getElementById('app').innerHTML = A.topBar(s.title || m.title, 'Meeting · ' + A.fmtTime(m.started), '<button class="icon" id="back">←</button>', '') +
      '<div class="wrap">' + (m.status === 'failed' ? '<div class="panel" style="border-color:var(--red)">⚠️ mini mini could not finish this meeting: ' + esc(m.err || '') + (r.manage ? '<div class="btn-row" style="margin-top:8px"><button class="btn gold small" id="mt-retry">Try again</button></div>' : '') + '</div>' : '') +
      '<div class="section-title">重点 Key points</div><div class="panel">' + li(s.summary) + '</div>' +
      '<div class="section-title">决定 Decisions</div><div class="panel">' + li(s.decisions) + '</div>' +
      ((s.mini || []).length ? '<div class="section-title">📌 mini mini notes</div><div class="panel">' + li(s.mini) + '</div>' : '') +
      (nx ? '<div class="section-title">📅 Next meeting</div><div class="panel"><b>' + esc(nx.title || '') + '</b> · ' + esc(nx.date + (nx.time ? ' ' + nx.time : '')) + (nx.note ? '<div class="note">' + esc(nx.note) + '</div>' : '') + '</div>' : '') +
      (r.manage ? '<div class="section-title">Each person\'s progress</div>' + (Object.keys(byAgent).length ? Object.keys(byAgent).map(function (k) {
          var g = byAgent[k], todo = g.list.filter(function (t) { return t.kind !== 'comment'; });
          return '<div class="section-title" style="margin:12px 0 6px;text-transform:none">👤 ' + esc(g.name) + ' <span>' + todo.filter(function (t) { return t.done; }).length + '/' + todo.length + ' done</span></div>' + tasksHtml(g.list);
        }).join('') : '<div class="panel empty">No tasks were sent.</div>') +
        '<div class="btn-row" style="margin-top:14px"><button class="btn ghost" id="mt-edit">✏️ Edit and send again</button></div>'
        : '<div class="section-title">My items</div>' + tasksHtml(r.tasks || [])) +
      '<div class="note" style="margin-top:14px">Recorded by ' + esc(m.byName) + ' · ' + (m.people || []).map(function (p) { return esc(p.name); }).join(', ') + '</div></div>';
    document.getElementById('back').onclick = open;
    bindTicks(document.getElementById('app'));
    var ed = document.getElementById('mt-edit'); if (ed) ed.onclick = function () { A.st.editMt = m.id; openMeeting(m.id, false, true); };
    var rt = document.getElementById('mt-retry'); if (rt) rt.onclick = function () { openTok = null; var go = A.api('mtRetry', {id: m.id}, {quiet: true}); detDrop(m.id); retrying = go.catch(function (e) { A.showErr(e); }); waitScreen(m.id, m); };
  }

  /* a small card for the home screens: the way in, plus what is waiting */
  function homeCard() {
    return '<div class="panel mtcard" style="margin-bottom:12px;display:flex;gap:10px;align-items:center"><span style="font-size:26px">🎙</span><div style="flex:1"><b>Meetings · mini mini</b><div class="note" id="mt-home-n">Record a meeting, get the minutes and everyone\'s tasks.</div></div><button class="btn gold small" id="mt-home">Open</button></div>';
  }
  var homeAt = 0, homeWho = '';
  function bindHome() {
    var b = document.getElementById('mt-home'); if (!b) return;
    b.onclick = open;
    function say(r) {
      var n = document.getElementById('mt-home-n'); if (!n || !r) return;
      var check = r.meetings.filter(function (m) { return m.manage && m.status === 'review'; }).length;
      var todo = (r.myTasks || []).filter(function (t) { return !t.done && t.kind !== 'comment'; }).length;
      var writing = r.meetings.filter(function (m) { return m.manage && m.status === 'processing'; }).length;
      var msg = [writing ? '✍️ ' + writing + ' being written' : '', check ? '👀 ' + check + ' to check' : '', todo ? '📋 ' + todo + ' task(s) to do' : ''].filter(Boolean).join(' · ');
      if (msg) n.innerHTML = '<b>' + esc(msg) + '</b>'; else n.textContent = 'Record a meeting, get the minutes and everyone\'s tasks.';
    }
    say(cachedList());   // at once, then brought up to date (not again and again while the home screen is redrawn)
    if (Date.now() - homeAt < 20000 && homeWho === whoKey()) return;
    homeAt = Date.now(); homeWho = whoKey();
    A.api('mtList', {}, {quiet: true}).then(function (r) { if (pendingMt || homeWho !== whoKey()) return; setList(r); say(r); }, function () { homeAt = 0; });
  }

  return {forget: function () { cache = {list: null}; det = {}; names = null; namesAt = 0; homeAt = 0; ['mm_list', 'mm_det', 'mm_names'].forEach(function (k) { lsSet(k, null); }); },
    init: function (app) { A = app; setTimeout(resumeCheck, 800); document.addEventListener('visibilitychange', onBack); }, open: open, startSheet: startSheet, homeCard: homeCard, bindHome: bindHome, recording: function () { return !!REC; }, busy: function () { return !!REC || uploading || !!waiting() || !!lsGet(LS_REC); }};
})();
