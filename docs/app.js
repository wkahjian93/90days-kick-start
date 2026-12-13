/* REDEFINE Meeting App (includes the 90 Days Kick Start training): leader dashboard, agent board, homework cards. */
(function () {
  var API = (window.KS_CONFIG && window.KS_CONFIG.api) || '';
  var LOGIN = (window.KS_CONFIG && window.KS_CONFIG.loginApi) || '';   // REDEFINE Login: same phone + email + PIN on every app
  var $app = document.getElementById('app');
  // view: 'mine' (an agent's own board) or 'team' (an agent looking after their recruits); the GM is always 'team'
  var st = {demo: false, code: '', role: '', data: null, screen: '', agentId: '', tab: 'board', view: 'mine', me: null, teamSize: 0};
  function isGM() { return st.role === 'leader'; }
  // looking after someone else's board: the GM, or an introducer in My recruits
  function mgr() { return st.role === 'leader' || st.view === 'team'; }
  var KIND = {training: 'Training', homework: 'Homework', task: 'Task', award: 'Award'};
  var STATE = {approved: 'Approved', submitted: 'Waiting review', redo: 'Redo', overdue: 'Overdue', soon: 'Due soon', open: 'Not started', goal: 'Goal'};
  var HEALTH = {ontrack: 'On track', behind: 'Behind', risk: 'At risk', complete: 'Completed', nostart: 'No start date', notyet: 'Not started yet', archived: 'Archived', graduated: '🎓 Graduated', notgrad: 'Not graduated'};
  var ERR = {
    unauthorized: 'That code is not recognised. Check it with your leader.', locked: 'Too many wrong codes. Wait 15 minutes and try again.',
    network: 'No connection to the server. Check your internet and try again.', server_error: 'The server had a problem. Try again in a minute.',
    name_required: 'Name is required.', bad_date: 'Start date is not a valid date.', bad_email: 'That email address does not look right.',
    duplicate_name: 'An agent with this name already exists.', confirm_name: 'The name you typed does not match.', comment_required: 'Write a comment so the agent knows what to fix.',
    already_approved: 'This item is already approved. Ask your leader to reset it if you need to change it.', empty_submission: 'Add a note, a file or a tick before submitting.',
    file_type: 'That file type is not accepted. Use a photo, PDF, audio, video or Office file.', file_size: 'A file is too large. Keep each file under 8 MB.',
    too_many_files: 'Too many files. Up to 5 at a time and 10 per item.', unknown_item: 'This syllabus item no longer exists.', not_found: 'Not found. Refresh and try again.',
    bad_pin: 'Name or PIN is not right. Check the spelling of your name, or ask your introducer to reset your PIN.',
    bad_team: 'That team code is not right. Ask your GM or introducer.', signup_closed: 'Self sign-up is off. Ask your GM for a sign-in code.',
    pin_format: 'PIN must be 4 to 6 digits.', pin_owner: 'Your GM PIN must be exactly 6 digits.',
    is_owner: 'This is your GM login. Tap "Stop using as GM login" first.', name_taken: 'That name already has an account. Sign in instead, or add your surname.',
    team_code_short: 'Team code needs at least 6 letters or numbers, no spaces.',
    forbidden: 'You do not have access to that.', bad_time: 'Time does not look right.', bad_introducer: 'That introducer cannot be chosen (it would loop back to this agent).', title_required: 'The card needs a title.', bad_week: 'Choose a week for the card.',
    bad_due: 'Due day must be a number from 1 to 365.', bad_link: 'A link must start with http:// or https://',
    invalid_request: 'The server did not accept that. If you just updated the app, the Google server may need its new version.', confirm_required: 'Please confirm first.', consent_required: 'Tick that everyone knows the meeting is being recorded.',
    meeting_closed: 'This recording has already been stopped.', meeting_not_ready: 'The minutes are not ready yet.', ai_no_key: 'mini mini is not switched on yet: the OpenAI key is missing on the server.', unmatched_people: 'Choose who each person is first.', daily_limit: 'Daily limit reached. Try tomorrow.',
    login_failed: 'Please sign in again. 请重新登入。', wrong_old: 'That old name or old PIN is not right. Ask your GM if you forgot. 旧名字或旧 PIN 不对。',
    name_in_use: 'An account with your name is already here. Choose “I used the Meeting App before”. 已有你的名字，请选“我以前用过”。',
    already_linked: 'That old account is already linked to another login. Ask your GM. 这个旧账号已被别人连接。', removed: 'Your account was switched off. Ask your GM. 账号已停用。',
    use_login: 'New accounts are made with your REDEFINE login now. 新账号请用 REDEFINE 登入。',
    no_match: 'Phone, email or PIN is not right. 资料不对，请再试一次。', wrong: 'Wrong PIN or code. 密码或验证码不对。',
    code_expired: 'This code has expired. Ask your leader for a new code. 验证码已过期，请向领导要新的。', pin_too_simple: 'That PIN is too easy to guess. Choose another. PIN 太容易猜，请换一个。',
    offline: 'No connection. Check your internet. 没有网络。',
    minutes_limit: 'Today\'s AI minutes for the team are used up, so recording has stopped. Everything recorded before this still gets its minutes. Try again tomorrow, or ask the GM to raise the daily limit.'
  };

  /* ---------- helpers ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function fmt(d) { if (!d) return '—'; var x = new Date(d + 'T00:00:00Z'); return x.toLocaleDateString('en-MY', {day: 'numeric', month: 'short', timeZone: 'UTC'}); }
  function fmtTime(iso) { try { return new Date(iso).toLocaleString('en-MY', {day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kuala_Lumpur'}); } catch (e) { return iso; } }
  function today() { return (st.data && st.data.today) || KS.todayMYT(); }
  function syl() { return (st.data && st.data.syllabus) || SYLLABUS; }
  var ALL_WEEKS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
  function defaultDue(w) { return w === 0 ? 30 : w >= 12 ? 90 : w * 7; }
  function item(id) { return syl().filter(function (x) { return x.id === id; })[0]; }
  function wkName(w) { return KS.weekLabel(w, WEEK_NAMES); }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } }
  function toast(msg, err) {
    var t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg; document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, err ? 4500 : 2600);
  }
  function busy(on) {
    var el = document.getElementById('busy');
    if (on && !el) { el = document.createElement('div'); el.id = 'busy'; el.className = 'loading'; el.innerHTML = '<div class="spin"></div>'; document.body.appendChild(el); }
    if (!on && el) el.remove();
  }

  // opts.quiet: no loading spinner (for changes already shown on screen)
  async function api(op, body, opts) {
    var q = Object.assign({op: op, code: st.code}, body || {}), quiet = opts && opts.quiet;
    if (!quiet) busy(true);
    try {
      var r;
      if (st.demo) {
        await new Promise(function (res) { setTimeout(res, 120); });
        try { r = DEMO.call(q); } catch (e) { r = {error: e.appCode || 'server_error'}; if (!e.appCode) console.error(e); }
      } else {
        var res;
        try { res = await fetch(API, {method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: JSON.stringify(q)}); }
        catch (e) { r = {error: 'network'}; }
        if (res) { try { r = await res.json(); } catch (e) { r = {error: 'server_error'}; } }
      }
      if (r.error) { var e2 = new Error(r.error); e2.code = r.error; throw e2; }
      return r;
    } finally { if (!quiet) busy(false); }
  }

  /* Show a change straight away, save it in the background, and undo it on screen if the save fails.
     change(): edits st.data and returns nothing; send: [op, body]. */
  var pendingSaves = 0, saveSeq = 0, saveChains = {};
  function saving(n) { pendingSaves += n; if (n > 0) saveSeq++; else if (!pendingSaves && refreshLater) { refreshLater = false; refresh(); } }
  window.addEventListener('beforeunload', function (e) { if (pendingSaves && !st.demo) { e.preventDefault(); e.returnValue = ''; } });   // still saving: the browser asks before closing
  /* opts.done(answer): put the server's own version in (ids, dates); opts.fail(): after an undo; opts.refresh: read everything again afterwards.
     Saves to the same thing go one after the other, so quick taps arrive in the right order. */
  function instant(change, op, body, okMsg, opts) {
    opts = opts || {};
    var backup = JSON.parse(JSON.stringify(st.data)), s0 = st, v0 = viewOp(), key = op + '|' + (body.agentId || body.id || '') + '|' + (body.itemId || body.wk || '');
    change(); rerender();
    if (okMsg) toast(okMsg);
    saving(1);
    var p = (saveChains[key] || Promise.resolve()).then(function () { return api(op, body, {quiet: true}); });
    var end = saveChains[key] = p.then(function (r) {
      if (st === s0) { if (opts.done && viewOp() === v0) { opts.done(r); rerender(true); saveHome(); } if (opts.refresh) refreshLater = true; }
      return true;
    }, function (e) {
      if (st === s0) { views[v0] = backup; if (viewOp() === v0) st.data = backup; refreshLater = true; rerender(); if (opts.fail) opts.fail(e); toast('Not saved. ' + (ERR[e.code] || ('Please try again (' + (e.code || e.message) + ').')), true); }
      return false;
    }).then(function (ok) { if (saveChains[key] === end) delete saveChains[key]; saving(-1); return ok; });
    return end;
  }
  function putProgress(p) {   // one homework row into what is on screen
    var l = st.data.progress = st.data.progress || [], i = l.findIndex(function (x) { return x.agentId === p.agentId && x.itemId === p.itemId; });
    if (i < 0) l.push(p); else l[i] = p;
  }
  function putAgent(a) { if (!a) return; var l = agents(), i = l.findIndex(function (x) { return x.id === a.id; }); if (i < 0) l.push(a); else l[i] = Object.assign({}, l[i], a); }
  function showErr(e) { toast(ERR[e.code] || ('Something went wrong (' + (e.code || e.message) + ').'), true); }

  /* ---------- modal helpers ---------- */
  function sheet(html, onMount) {
    var s = document.createElement('div'); s.className = 'scrim';
    s.innerHTML = '<div class="sheet" role="dialog" aria-modal="true"><button class="close" aria-label="Close">×</button>' + html + '</div>';
    document.body.appendChild(s);
    document.body.style.overflow = 'hidden';
    function close() { if (s.parentNode) sheetGhost(s); s.remove(); if (!document.querySelector('.scrim')) document.body.style.overflow = ''; }
    s.closeSheet = close;
    s.querySelector('.close').onclick = close;
    s.addEventListener('click', function (e) { if (e.target === s) close(); });
    if (onMount) onMount(s.querySelector('.sheet'), close);
    return close;
  }
  /* ---------- iPhone feel: a closing sheet slides down on its own layer (a copy without ids), so the real one is gone at once
     and code that closes one box and opens the next straight away keeps working ---------- */
  function reducedMotion() { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function sheetGhost(s) {
    var sh = s.querySelector('.sheet'); if (!sh || reducedMotion()) return;
    var g = document.createElement('div'), cs = sh.cloneNode(true), cur = sh.style.transform, top = sh.scrollTop;
    g.className = 'modal-ghost'; g.setAttribute('aria-hidden', 'true');
    cs.querySelectorAll('[id],[name]').forEach(function (n) { n.removeAttribute('id'); n.removeAttribute('name'); });
    cs.querySelectorAll('audio,video,iframe').forEach(function (n) { n.remove(); });
    cs.classList.remove('dragging', 'snap'); cs.style.transform = '';
    if (s.style.backgroundColor) g.style.backgroundColor = s.style.backgroundColor;
    g.appendChild(cs); document.body.appendChild(g); cs.scrollTop = top;
    if (cur) { cs.style.animation = 'none'; cs.style.transform = cur; void cs.offsetWidth; cs.style.transition = 'transform .3s cubic-bezier(.32,.72,0,1)'; cs.style.transform = 'translate3d(0,105%,0)'; }
    setTimeout(function () { g.remove(); }, 360);
  }
  /* swipe a sheet down to close it (phone width, only from the top of the sheet; once something is typed it stretches but won't close) */
  var SW = null;
  document.addEventListener('touchstart', function (ev) {
    SW = null;
    var sh = ev.target.closest && ev.target.closest('.scrim > .sheet'); if (!sh || ev.touches.length > 1 || innerWidth >= 700) return;
    var all = document.querySelectorAll('.scrim'); if (sh.parentNode !== all[all.length - 1]) return;
    if (ev.target.closest('input, textarea, select, .board, .tablewrap, [data-noswipe]') || sh.scrollTop > 0) return;
    SW = {sh: sh, y: ev.touches[0].clientY, x: ev.touches[0].clientX, t: Date.now(), dy: 0, on: false};
  }, {passive: true});
  document.addEventListener('touchmove', function (ev) {
    if (!SW) return;
    var dy = ev.touches[0].clientY - SW.y, dx = ev.touches[0].clientX - SW.x;
    if (!SW.on) {
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || SW.sh.scrollTop > 0) { SW = null; return; }
      SW.on = true; SW.sh.classList.remove('snap'); SW.sh.classList.add('dragging');
    }
    if (ev.cancelable) ev.preventDefault();
    SW.dy = Math.max(0, dy); if (SW.sh.classList.contains('dirty')) SW.dy = Math.pow(SW.dy, .75);
    SW.sh.style.transform = 'translate3d(0,' + SW.dy + 'px,0)';
    SW.sh.parentNode.style.backgroundColor = 'rgba(11,12,16,' + (.46 * Math.max(.15, 1 - SW.dy / (SW.sh.offsetHeight || 600))).toFixed(3) + ')';
  }, {passive: false});
  function sheetSwipeEnd() {
    if (!SW) return; var w = SW; SW = null; if (!w.on) return;
    var v = w.dy / Math.max(1, Date.now() - w.t), sh = w.sh, scr = sh.parentNode;
    sh.classList.remove('dragging');
    if (!sh.classList.contains('dirty') && scr && scr.closeSheet && (w.dy > Math.min(140, sh.offsetHeight * .3) || (v > .5 && w.dy > 30))) return scr.closeSheet();
    if (scr) scr.style.backgroundColor = '';
    sh.classList.add('snap'); sh.style.transform = '';
    setTimeout(function () { sh.classList.remove('snap'); }, 460);
  }
  document.addEventListener('touchend', sheetSwipeEnd); document.addEventListener('touchcancel', sheetSwipeEnd);
  document.addEventListener('input', function (ev) { var sh = ev.target.closest && ev.target.closest('.scrim > .sheet'); if (sh && /INPUT|TEXTAREA/.test(ev.target.tagName) && ev.target.type !== 'checkbox' && ev.target.type !== 'radio') sh.classList.add('dirty'); });
  document.addEventListener('touchstart', function () {}, {passive: true});   // lets iPhone show :active (the press-down look)
  /* screens slide like iPhone: push in from the right, back from the left, fade between sibling views. The new screen is drawn first, so nothing waits for the movement. */
  var navT = 0;
  function motion(kind, fn) {
    fn();
    if (reducedMotion() || document.hidden) return;
    $app.classList.remove('nav-push', 'nav-back', 'nav-fade'); void $app.offsetWidth; $app.classList.add('nav-' + kind);
    clearTimeout(navT); navT = setTimeout(function () { $app.classList.remove('nav-push', 'nav-back', 'nav-fade'); }, 320);
  }
  /* the gold pill of the My 90 Days / My recruits switch slides to the chosen side */
  var PILL = null;
  function switchPill() {
    var bar = $app.querySelector('.switchbar'), on = bar && bar.querySelector('button.on');
    if (!on || !on.offsetWidth) return;
    var pill = document.createElement('i'), box = {x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight};
    pill.className = 'sw-pill'; bar.insertBefore(pill, bar.firstChild); bar.classList.add('pilled');
    var place = function (b, anim) { pill.style.transition = anim ? '' : 'none'; pill.style.width = b.w + 'px'; pill.style.height = b.h + 'px'; pill.style.transform = 'translate3d(' + b.x + 'px,' + b.y + 'px,0)'; };
    if (PILL && PILL.x !== box.x && PILL.w && !reducedMotion()) { place(PILL, false); void pill.offsetWidth; place(box, true); } else place(box, false);
    PILL = box;
  }
  window.addEventListener('resize', function () { PILL = null; });

  function confirmBox(title, text, ok, danger, typeToConfirm) {
    return new Promise(function (resolve) {
      var done = false;
      var close = sheet('<h3>' + esc(title) + '</h3><p>' + text + '</p>' +
        (typeToConfirm ? '<label class="f">Type <b>' + esc(typeToConfirm) + '</b> to confirm</label><input type="text" id="cf-type" autocomplete="off">' : '') +
        '<div class="btn-row" style="margin-top:16px"><button class="btn ghost" id="cf-no">Cancel</button><button class="btn ' + (danger ? 'red' : 'gold') + '" id="cf-ok">' + esc(ok) + '</button></div>',
        function (el, c) {
          var okb = el.querySelector('#cf-ok'), inp = el.querySelector('#cf-type');
          if (inp) { okb.disabled = true; inp.oninput = function () { okb.disabled = inp.value.trim() !== typeToConfirm; }; }
          el.querySelector('#cf-no').onclick = function () { c(); };
          okb.onclick = function () { done = true; c(); resolve(inp ? inp.value.trim() : true); };
        });
      var obs = new MutationObserver(function () { if (!document.body.contains(document.getElementById('cf-ok'))) { obs.disconnect(); if (!done) resolve(false); } });
      obs.observe(document.body, {childList: true});
      void close;
    });
  }

  /* ---------- sign in ---------- */
  /* ---------- sign in: name + PIN for agents, a code for the GM (or an agent without a PIN) ---------- */
  function loginShell(inner) {
    return '<div class="login"><div class="box">' +
      '<img class="brandlogo" src="logo.png" alt="REDEFINE">' +
      '<h2 class="appname">REDEFINE<br>Meeting App</h2>' + inner + '</div></div>';
  }

  /* ---------- REDEFINE Login (phone + email + PIN): the phone signs in with the login service, then this server
     finds the linked account. First time: same phone number links by itself; else old name + PIN, or "I am new". ---------- */
  var RL = {phone: '', email: '', code: '', token: ''};
  function rlStored() { return ls('rl.token') || ''; }
  function rlPost(path, data) {
    return fetch(LOGIN + path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(data || {})})
      .then(function (r) { return r.json().catch(function () { return {ok: false, error: 'offline'}; }); }, function () { return {ok: false, error: 'offline'}; });
  }
  function rlMsg(code, left) { return (ERR[code] || 'Could not sign in (' + code + ').') + (code === 'wrong' && left != null ? ' (' + left + ' tries left 次)' : ''); }
  function renderRl(msg) {
    st.screen = 'login';
    var have = rlStored(), nm = ls('rl.agent') || '';
    $app.innerHTML = loginShell(
      '<p>Sign in with your <b>REDEFINE login</b>, the same on every REDEFINE app. You stay signed in on this phone.<br>用 REDEFINE 登入，所有应用都一样。</p>' +
      (have ? '<button class="btn gold" id="rlcont">Continue as ' + esc(nm || 'me') + ' 继续</button><div class="fine" style="margin:-4px 0 10px">or sign in below 或在下面登入</div>' : '') +
      '<label class="lf">Phone number 手机号码</label><input id="rlphone" type="tel" inputmode="tel" autocomplete="tel" placeholder="e.g. 012-345 6789" value="' + esc(RL.phone) + '">' +
      '<label class="lf">Email 电邮</label><input id="rlemail" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" value="' + esc(RL.email) + '">' +
      '<label class="lf">PIN, or the 6-digit code from your leader 或验证码</label><input id="rlsecret" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password">' +
      '<div class="err" id="err">' + esc(msg || '') + '</div>' +
      '<button class="btn ' + (have ? 'ghost' : 'gold') + '" id="rlgo">Sign in 登入</button>' +
      '<div class="fine"><b>Forgot your PIN?</b> Ask your leader for a new code. 忘记 PIN？请向领导要新的验证码。</div>' +
      '<div class="fine" style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><a href="#" id="rlold">GM: sign in with leader code / old way</a><a href="#" id="demo">Try the sample</a></div>');
    var go = document.getElementById('rlgo'), sec = document.getElementById('rlsecret');
    go.onclick = function () { rlGo(document.getElementById('rlphone').value.trim(), document.getElementById('rlemail').value.trim(), sec.value.trim()); };
    sec.onkeydown = function (e) { if (e.key === 'Enter') go.onclick(); };
    if (have) document.getElementById('rlcont').onclick = function () { RL.token = have; rlFinish(); };
    document.getElementById('rlold').onclick = function (e) { e.preventDefault(); renderLogin('', 'old'); };
    document.getElementById('demo').onclick = function (e) { e.preventDefault(); chooseDemoRole(); };
  }
  async function rlGo(phone, email, secret) {
    RL.phone = phone; RL.email = email;
    if (!phone || !email || !secret) { renderRl('Enter your phone, email and PIN. 请填写手机、电邮和 PIN。'); return; }
    busy(true); var r = await rlPost('/api/login', {phone: phone, email: email, secret: secret}); busy(false);
    if (r.ok && r.next === 'set_pin') { RL.code = secret; renderRlPin(); return; }
    if (r.ok && r.token) { rlGot(r); return; }
    renderRl(rlMsg(r.error, r.left));
  }
  function renderRlPin(msg) {
    $app.innerHTML = loginShell('<p><b>Choose your own 6-digit PIN.</b> The same PIN works on every REDEFINE app.<br>设定你自己的 6 位数 PIN，所有应用都用这个。</p>' +
      '<label class="lf">New PIN 新 PIN</label><input id="rlp1" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password">' +
      '<label class="lf">Type it again 再输入一次</label><input id="rlp2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password">' +
      '<div class="err" id="err">' + esc(msg || '') + '</div><button class="btn gold" id="rlsave">Save PIN 保存</button>');
    document.getElementById('rlsave').onclick = async function () {
      var a = document.getElementById('rlp1').value.trim(), b = document.getElementById('rlp2').value.trim();
      if (a !== b) { renderRlPin('The two PINs are not the same. 两次 PIN 不一样。'); return; }
      busy(true); var r = await rlPost('/api/set-pin', {phone: RL.phone, email: RL.email, code: RL.code, pin: a}); busy(false);
      if (r.ok && r.token) { RL.code = ''; rlGot(r); return; }
      if (r.error === 'code_expired' || r.error === 'no_match' || r.error === 'wrong') { renderRl(rlMsg(r.error)); return; }
      renderRlPin(r.error === 'pin_format' ? 'PIN must be 6 digits. PIN 必须是 6 位数。' : rlMsg(r.error));
    };
  }
  function rlGot(r) { ls('rl.token', r.token); ls('rl.agent', (r.agent && r.agent.name) || ''); RL.token = r.token; rlFinish(); }
  async function rlFinish(extra) {
    try {
      st.code = '';
      var r = await api('rlsignin', Object.assign({rltoken: RL.token}, extra || {}));
      if (r.next === 'choose') { renderRlChoose(r); return; }
      if (r.created) toast('Welcome, ' + r.agent.name + '!'); else if (r.linked) toast('Linked! Welcome back.');
      RL.token = '';
      signIn(r.code, false);
    } catch (e) {
      if (e.code === 'login_failed') { ls('rl.token', null); ls('rl.agent', null); }
      if (extra && extra.oldName) { renderRlOld(ERR[e.code] || 'Could not link.'); return; }
      renderRl(ERR[e.code] || 'Sign-in failed.');
    }
  }
  function renderRlChoose(info) {
    $app.innerHTML = loginShell('<p><b>First time with your REDEFINE login.</b> 第一次用 REDEFINE 登入。</p>' +
      '<button class="btn gold" id="rlwasold">I used the Meeting App before 我以前用过</button>' +
      '<div class="fine" style="margin:-4px 0 14px">Keeps all your records. Type your OLD name + OLD PIN once. 保留记录，只需输入一次旧名字和旧 PIN。</div>' +
      '<button class="btn ghost" id="rlisnew">I am new 我是新来的</button>' +
      '<div class="fine"><a href="#" id="rlback">← Back 返回</a></div>');
    document.getElementById('rlwasold').onclick = function () { renderRlOld(''); };
    document.getElementById('rlisnew').onclick = function () { renderRlNew(info, ''); };
    document.getElementById('rlback').onclick = function (e) { e.preventDefault(); renderRl(); };
    RL.info = info;
  }
  function renderRlOld(msg) {
    $app.innerHTML = loginShell('<p><b>Your OLD Meeting App sign-in</b> (one time only). 输入你以前的名字和 PIN（只需一次）。</p>' +
      '<label class="lf">Old name 旧名字</label><input id="rlon" autocapitalize="words" maxlength="60">' +
      '<label class="lf">Old PIN 旧 PIN</label><input id="rlop" type="password" inputmode="numeric" maxlength="6">' +
      '<div class="err" id="err">' + esc(msg || '') + '</div><button class="btn gold" id="rllink">Link my account 连接</button>' +
      '<div class="fine">Forgot it? Ask your GM. 忘记了？请问 GM。 <a href="#" id="rlback">← Back 返回</a></div>');
    document.getElementById('rllink').onclick = function () { rlFinish({oldName: document.getElementById('rlon').value.trim(), oldPin: document.getElementById('rlop').value.trim()}); };
    document.getElementById('rlback').onclick = function (e) { e.preventDefault(); if (RL.info) renderRlChoose(RL.info); else renderRl(); };
  }
  function renderRlNew(info, msg) {
    var opts = (info.people || []).map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('');
    $app.innerHTML = loginShell('<p><b>Welcome, ' + esc(info.name) + '!</b> A few details. 欢迎！填写几个资料。</p>' +
      '<label class="lf">I am</label><select id="rlkind"><option value="">A new agent: start my 90 Days Kick Start</option><option value="introducer">An existing agent: no 90 days training (meetings + my recruits)</option></select>' +
      '<div id="rlstartwrap"><label class="lf">My start date (day 1)</label><input id="rlstart" type="date" value="' + esc(KS.todayMYT()) + '"></div>' +
      '<label class="lf">Who introduced me?</label><select id="rlintro"><option value="">' + esc(info.leaderName || 'GM') + ' (GM) directly</option>' + opts + '</select>' +
      '<div class="err" id="err">' + esc(msg || '') + '</div><button class="btn gold" id="rlcreate">Start 开始</button>' +
      '<div class="fine"><a href="#" id="rlback">← Back 返回</a></div>');
    var v = function (k) { return document.getElementById('rl' + k).value.trim(); };
    document.getElementById('rlkind').onchange = function () { document.getElementById('rlstartwrap').classList.toggle('hidden', v('kind') === 'introducer'); };
    document.getElementById('rlback').onclick = function (e) { e.preventDefault(); renderRlChoose(info); };
    document.getElementById('rlcreate').onclick = function () { rlFinish({create: true, kind: v('kind'), start: v('start'), introducer: v('intro')}); };
  }

  function renderLogin(msg, mode) {
    st.screen = 'login';
    if (LOGIN && API && !st.demo && mode !== 'old' && mode !== 'code') { renderRl(msg); return; }
    if (!API && !st.demo) {
      $app.innerHTML = loginShell('<p>Your first 90 days, step by step. Training, homework and progress in one place.</p>' +
        '<button class="btn gold" id="demo">Open the sample (no code needed)</button>' +
        '<div class="fine">This is a preview with made-up agents. Real accounts start working once the team server is connected.</div>');
      document.getElementById('demo').onclick = chooseDemoRole;
      return;
    }
    var codeMode = mode === 'code';
    $app.innerHTML = loginShell(
      '<p>Your first 90 days, step by step. Training, homework and progress in one place.</p>' +
      (codeMode
        ? '<input id="code" placeholder="Leader code or 8-letter agent code" autocomplete="off" autocapitalize="characters" spellcheck="false">'
        : '<input id="lname" placeholder="Your name" autocomplete="username" autocapitalize="words">' +
          '<input id="lpin" placeholder="PIN (4–6 digits)" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password">') +
      '<div class="err" id="err">' + esc(msg || '') + '</div>' +
      '<button class="btn gold" id="go">Sign in</button>' +
      (codeMode || (LOGIN && !st.demo) ? '' : '<button class="btn ghost" id="join">New here? Create my account</button>') +
      (LOGIN && API && !st.demo ? '<div class="fine"><a href="#" id="rlnew">← Agents: sign in with REDEFINE login</a></div>' : '') +
      '<div class="fine" style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
        '<a href="#" id="swap">' + (codeMode ? '← Sign in with name + PIN' : 'Sign in with a code instead (GM, or no PIN yet)') + '</a>' +
        '<a href="#" id="demo">Try the sample</a></div>' +
      (codeMode ? '' : '<div class="fine">Forgot your PIN? Ask your introducer or GM to reset it.</div>') +
      (st.demo ? '<div class="fine"><b>Sample mode:</b> team code DEMO2026, sample PINs are 1234.</div>' : ''));
    var go = document.getElementById('go');
    if (codeMode) {
      var inp = document.getElementById('code');
      go.onclick = function () { signIn(inp.value.trim(), st.demo); };
      inp.onkeydown = function (e) { if (e.key === 'Enter') go.onclick(); };
    } else {
      var nm = document.getElementById('lname'), pn = document.getElementById('lpin');
      go.onclick = function () { pinSignIn(nm.value.trim(), pn.value.trim()); };
      pn.onkeydown = function (e) { if (e.key === 'Enter') go.onclick(); };
      var jb = document.getElementById('join'); if (jb) jb.onclick = function () { renderJoin(); };
    }
    document.getElementById('swap').onclick = function (e) { e.preventDefault(); renderLogin('', codeMode ? 'old' : 'code'); };
    var rn = document.getElementById('rlnew'); if (rn) rn.onclick = function (e) { e.preventDefault(); renderRl(); };
    document.getElementById('demo').onclick = function (e) { e.preventDefault(); chooseDemoRole(); };
  }

  async function pinSignIn(name, pin) {
    if (!name || !pin) { renderLogin('Enter your name and PIN.'); return; }
    try {
      st.code = '';
      var r = await api('signin', {name: name, pin: pin});
      signIn(r.code, st.demo);
    } catch (e) { renderLogin(ERR[e.code] || 'Sign-in failed.'); }
  }

  /* create my own account: team code first, then my details */
  function renderJoin(msg) {
    st.screen = 'login';
    $app.innerHTML = loginShell(
      '<p><b>Create your account.</b> Ask your GM or introducer for the team code.</p>' +
      '<input id="jteam" placeholder="Team code" autocomplete="off" autocapitalize="none" spellcheck="false">' +
      '<div class="err" id="err">' + esc(msg || '') + '</div>' +
      '<button class="btn gold" id="next">Next</button>' +
      '<div class="fine"><a href="#" id="back">← Back to sign in</a></div>' +
      (st.demo ? '<div class="fine"><b>Sample mode:</b> the team code is DEMO2026.</div>' : ''));
    var t = document.getElementById('jteam');
    document.getElementById('next').onclick = async function () {
      st.code = '';
      try { var info = await api('joinInfo', {team: t.value.trim()}); renderJoinForm(t.value.trim(), info); }
      catch (e) { renderJoin(ERR[e.code] || 'Could not check the team code.'); }
    };
    t.onkeydown = function (e) { if (e.key === 'Enter') document.getElementById('next').onclick(); };
    document.getElementById('back').onclick = function (e) { e.preventDefault(); renderLogin(); };
  }

  function renderJoinForm(team, info, msg, keep) {
    keep = keep || {};
    var opts = info.people.map(function (p) { return '<option value="' + esc(p.id) + '"' + (keep.introducer === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('');
    $app.innerHTML = loginShell(
      '<p><b>Your details</b></p>' +
      '<label class="lf">Full name (as the team calls you)</label><input id="jname" value="' + esc(keep.name || '') + '" autocapitalize="words" maxlength="60">' +
      '<label class="lf">Choose a PIN (4–6 digits)</label><input id="jpin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" value="' + esc(keep.pin || '') + '">' +
      '<label class="lf">I am</label><select id="jkind"><option value="">A new agent: start my 90 Days Kick Start</option><option value="introducer"' + (keep.kind === 'introducer' ? ' selected' : '') + '>An existing agent: no 90 days training (meetings + my recruits)</option></select>' +
      '<div id="jstartwrap"' + (keep.kind === 'introducer' ? ' class="hidden"' : '') + '><label class="lf">My start date (day 1)</label><input id="jstart" type="date" value="' + esc(keep.start || KS.todayMYT()) + '"></div>' +
      '<label class="lf">Who introduced me?</label><select id="jintro"><option value="">' + esc(info.leaderName || 'GM') + ' (GM) directly</option>' + opts + '</select>' +
      '<label class="lf">Phone (optional, for WhatsApp)</label><input id="jphone" type="tel" value="' + esc(keep.phone || '') + '" placeholder="e.g. 60123456789">' +
      '<div class="err" id="err">' + esc(msg || '') + '</div>' +
      '<button class="btn gold" id="create">Create my account</button>' +
      '<div class="fine"><a href="#" id="back">← Back</a></div>');
    var v = function (k) { return document.getElementById('j' + k).value.trim(); };
    document.getElementById('jkind').onchange = function () { document.getElementById('jstartwrap').classList.toggle('hidden', v('kind') === 'introducer'); };
    document.getElementById('back').onclick = function (e) { e.preventDefault(); renderJoin(); };
    document.getElementById('create').onclick = async function () {
      var q = {team: team, name: v('name'), pin: v('pin'), kind: v('kind'), start: v('start'), introducer: v('intro'), phone: v('phone')};
      if (!q.name) { renderJoinForm(team, info, 'Enter your name.', q); return; }
      if (!/^\d{4,6}$/.test(q.pin)) { renderJoinForm(team, info, ERR.pin_format, q); return; }
      try {
        st.code = '';
        var r = await api('signup', q);
        toast('Welcome, ' + r.agent.name + '! Next time sign in with your name and PIN.');
        signIn(r.code, st.demo);
      } catch (e) { renderJoinForm(team, info, ERR[e.code] || 'Could not create the account.', q); }
    };
  }

  function chooseDemoRole() {
    sheet('<h3>Try the sample</h3><p class="note">Real syllabus from your Trello board, made-up agents. Everything stays on this phone.</p>' +
      '<div style="display:grid;gap:8px;margin-top:12px">' +
      '<button class="btn gold" data-c="' + DEMO.LEADER + '">Open as GM (leader)</button>' +
      '<button class="btn ghost" data-c="SAMPLE02">Open as agent Mei Ling (behind)</button>' +
      '<button class="btn ghost" data-c="SAMPLE01">Open as agent Aiman (on track, introduced Daniel)</button>' +
      '<button class="btn ghost" data-c="SAMPLE09">Open as introducer Sam (senior, introduced Mei Ling)</button>' +
      '<button class="btn ghost" id="demo-join">Try creating an account / name + PIN sign-in</button>' +
      '<button class="btn ghost" id="reset-demo">Reset sample data</button></div>', function (el, close) {
      el.querySelectorAll('[data-c]').forEach(function (b) { b.onclick = function () { close(); signIn(b.dataset.c, true); }; });
      el.querySelector('#demo-join').onclick = function () { close(); st.demo = true; renderLogin(); };
      el.querySelector('#reset-demo').onclick = function () { DEMO.reset(); toast('Sample data reset'); };
    });
  }

  async function signIn(code, demo, fromPhone) {
    if (!code) { renderLogin('Enter your code.'); return; }
    if (!demo && !API) { renderLogin('The team server is not connected yet. Tap "Try the sample".'); return; }
    st.demo = !!demo; st.code = /^[a-z0-9]{8}$/i.test(code) ? code.toUpperCase() : code;
    try {
      if (fromPhone && openSaved()) return;
      var r = await api('login', {full: true});
      st.role = r.role;
      ls('ks_code', st.code); ls('ks_demo', st.demo ? '1' : '0');
      if (r.agent) st.me = r.agent;
      st.view = r.role === 'leader' || r.agent.kind === 'introducer' ? 'team' : 'mine';
      use(r.data || await api(viewOp(), {}));   // r.data: the first screen comes with the sign-in
      home(); warm();
    } catch (e) {
      ls('ks_code', null);
      renderLogin(ERR[e.code] || 'Sign-in failed.', 'code');
    }
  }
  function signOut() {
    if (MINI.recording()) { toast('Stop the recording first.', true); return; }
    var rt = rlStored(); if (rt && LOGIN) { rlPost('/api/logout', {token: rt}); ls('rl.token', null); ls('rl.agent', null); }
    ls('ks_code', null); ls('ks_home', null); MINI.forget(); views = {}; fetching++; st = {demo: false, code: '', role: '', data: null, view: 'mine', me: null, teamSize: 0}; if (window.APP) window.APP.st = st; renderLogin();
  }

  /* ---------- the data on screen ----------
     views keeps each side (my board / my recruits) so switching is instant. The last home screen is also kept on the phone
     (without anyone's sign-in code), so the app opens with it at once and is brought up to date behind it. */
  var views = {}, fetching = 0, refreshLater = false;
  function viewOp() { return isGM() ? 'board' : st.view === 'team' ? 'team' : 'mine'; }
  function use(r) {
    if (viewOp() === 'mine') { r.agents = [Object.assign({}, r.agent, {active: true})]; st.me = r.agent; st.teamSize = r.teamSize || 0; }
    else if (viewOp() === 'team') { st.me = r.me; st.teamSize = r.agents.length; }
    st.data = views[viewOp()] = r;
    saveHome();
  }
  var homeT = 0;
  function saveHome() {
    clearTimeout(homeT);
    homeT = setTimeout(function () {
      if (!st.data || !ls('ks_code') || pendingSaves) return;
      var c = {role: st.role, view: st.view, me: st.me, teamSize: st.teamSize, demo: st.demo, data: st.data};
      var s = JSON.stringify(c, function (k, v) { return k === 'code' || k === 'calCode' || k === 'calCodeGM' || k === 'teamCode' ? undefined : v; });
      if (s.length > 1500000 || ls('ks_home', s) === null) ls('ks_home', null);   // too big: do without, the recording's own notes need the room
    }, 1200);
  }
  function openSaved() {   // true: the saved home screen is showing, and the fresh one is on its way
    var c; try { c = JSON.parse(ls('ks_home') || 'null'); } catch (e) { c = null; }
    if (!c || !c.data || !c.data.agents || !!c.demo !== st.demo) return false;
    st.role = c.role; st.view = c.view; st.me = c.me; st.teamSize = c.teamSize || 0; st.data = c.data; st.saved = true;
    try { home(); } catch (e) { ls('ks_home', null); st.role = ''; st.data = null; st.saved = false; return false; }
    refresh().then(warm);
    return true;
  }
  // an agent's other side is fetched quietly, so the first switch is instant too
  function warm() {
    if (isGM() || !st.me || st.saved) return;
    var other = st.view === 'team' ? (st.me.kind === 'introducer' ? '' : 'mine') : st.teamSize ? 'team' : '', s0 = st;
    if (other && !views[other]) setTimeout(function () { if (st === s0) api(other, {}, {quiet: true}).then(function (r) { if (st === s0 && !views[other]) { if (other === 'mine') r.agents = [Object.assign({}, r.agent, {active: true})]; views[other] = r; } }, function () {}); }, 1500);
  }
  // an agent switching between their own board and their recruits
  async function swap(view, draw) {
    var from = st.view, had;
    st.view = view; had = views[viewOp()];
    if (had) { st.data = had; motion('fade', draw); refresh(); return; }
    var my = ++fetching;
    try { var r = await api(viewOp()); if (my !== fetching) return; use(r); } catch (e) { showErr(e); st.view = from; return; }
    motion('fade', draw);
  }
  function goMyTeam() { return swap('team', goTeam); }
  function goMine() { return swap('mine', function () { goAgent(st.me.id); }); }
  /* Read everything again behind the screen. Only the newest answer counts, and never one that was read before a change made here. */
  async function refresh(loud) {
    var my = ++fetching, s0 = st, view = st.view, seq = saveSeq, r;
    if (pendingSaves) { refreshLater = true; return; }
    try { r = await api(viewOp(), {}, {quiet: !loud}); }
    catch (e) {
      if (my !== fetching || st !== s0) return;
      if (st.saved && e.code !== 'network' && e.code !== 'server_error') { st.saved = false; ls('ks_home', null); st.data = null; signIn(st.code, st.demo); return; }   // the account changed: sign in properly
      if (st.saved && e.code === 'network') { toast('No internet. Showing what this phone saw last.', true); return; }
      showErr(e); return;
    }
    if (my !== fetching || st !== s0 || st.view !== view) return;
    if (pendingSaves) { refreshLater = true; return; }
    if (seq !== saveSeq) return refresh();
    var first = st.saved, was = first ? '' : JSON.stringify(st.data); st.saved = false;
    use(r);
    if (JSON.stringify(st.data) !== was) rerender(true);
  }
  // behind: nobody asked for this redraw, so it never interrupts someone typing on the page (the next redraw shows it)
  function rerender(behind) {
    if (behind) { var f = document.activeElement; if (f && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName) && $app.contains(f)) return; }
    if (st.screen === 'rec' || st.screen === 'upload' || st.screen === 'meeting' || st.screen === 'meetings') return;   // mini mini screens draw themselves
    if (st.screen === 'team') goTeam();
    else if (st.screen === 'agent') goAgent(st.agentId, true);
    else if (st.screen === 'history') goHistory();
  }

  function topBar(title, sub, left, right) {
    return '<div class="top">' + (left || '') + '<img class="brand" src="mark.png" alt="REDEFINE"><h1><small>' + esc(sub) + '</small>' + esc(title) + '</h1>' +
      (st.demo ? '<span class="badge-demo">SAMPLE</span>' : '') + (right || '') + '</div>';
  }
  function agents() { return (st.data && st.data.agents) || []; }
  function agentById(id) { return agents().filter(function (a) { return a.id === id; })[0]; }

  /* ---------- leader: team ---------- */
  function goTeam() {
    st.screen = 'team';
    var d = st.data, t = today(), trainees = agents().filter(function (a) { return a.kind !== 'introducer'; });
    var act = trainees.filter(function (a) { return a.active && !a.grad; });
    var gradCount = trainees.filter(function (a) { return a.grad === 'yes'; }).length;
    var sums = {}; trainees.forEach(function (a) { sums[a.id] = KS.summary(a, syl(), d.progress, t); });
    var al = KS.alerts(trainees, syl(), d.progress, t, null, d.appts).filter(function (x) { return isGM() || x.type !== 'graduate'; });
    var seniors = agents().filter(function (a) { return a.kind === 'introducer'; });
    var avg = act.length ? Math.round(act.reduce(function (s, a) { return s + sums[a.id].pct; }, 0) / act.length) : 0;
    var waiting = act.reduce(function (s, a) { return s + sums[a.id].waiting; }, 0), over = act.reduce(function (s, a) { return s + sums[a.id].overdue; }, 0);
    var shown = st.showAllAlerts ? al : al.slice(0, 8);

    var order = {risk: 0, behind: 1, nostart: 2, ontrack: 3, notyet: 4, complete: 5, graduated: 6, notgrad: 7};
    var sorted = trainees.slice().sort(function (a, b) {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return (order[sums[a.id].health] - order[sums[b.id].health]) || a.name.localeCompare(b.name);
    });
    // in the 90 Days Kick Start now vs finished (graduated / not graduated / archived)
    var list = sorted.filter(function (a) { return a.active && !a.grad; });
    var done = sorted.filter(function (a) { return !a.active || a.grad; }).sort(function (a, b) { return (b.gradDate || '').localeCompare(a.gradDate || '') || a.name.localeCompare(b.name); });

    var backMine = !isGM() && st.me && st.me.kind !== 'introducer';
    $app.innerHTML = topBar(isGM() ? 'Team Progress' : 'My recruits', isGM() ? 'REDEFINE Meeting App' : 'Hi ' + (st.me ? st.me.name : ''), backMine ? '<button class="icon" id="back" aria-label="My 90 Days">←</button>' : '', '<button class="icon" id="menu" aria-label="Menu">☰</button>') +
      (backMine ? '<div class="switchbar"><button id="tomine">📘 My 90 Days</button><button class="on">👥 My recruits</button></div>' : '') +
      '<div class="wrap">' + pinNudge() +
      '<div class="hero"><img src="logo.png" alt="REDEFINE"><div><span>REDEFINE Meeting App</span><b>Hardwork on purpose. No magic, just basic.</b></div></div>' +
      MINI.homeCard() +
      '<div class="ksbox">' +
      '<div class="section-title" style="margin-top:0">🎓 90 Days Kick Start <button class="btn gold small" id="add">+ Add ' + (isGM() ? 'agent' : 'new agent') + '</button></div>' +
      '<div class="stats">' +
        '<div class="stat"><b>' + act.length + '</b><span>In training' + (gradCount ? ' · 🎓 ' + gradCount + ' graduated' : '') + '</span></div>' +
        '<div class="stat"><b>' + avg + '%</b><span>Average progress</span></div>' +
        '<div class="stat"><b style="color:var(--blue)">' + waiting + '</b><span>Waiting your review</span></div>' +
        '<div class="stat"><b style="color:var(--red)">' + over + '</b><span>Overdue items</span></div>' +
      '</div>' +
      '<div style="margin-top:12px">' + joinBox() + '</div>' +
      '<div class="team">' + (list.length ? list.map(function (a) { return agentCard(a, sums[a.id]); }).join('') : '<div class="panel empty">' + (done.length ? 'Nobody is in the 90 Days Kick Start right now.' : isGM()
        ? 'No agents yet. Tap <b>+ Add agent</b> to start someone\'s 90 days.'
        : 'No recruits yet. Tap <b>+ Add new agent</b> when someone you introduced joins. You and ' + esc((st.data.settings && st.data.settings.leaderName) || 'your GM') + ' will both follow their 90 days here.') + '</div>') + '</div>' +
      (done.length ? '<details class="finished"' + (st.openFinished ? ' open' : '') + '><summary>Finished the 90 days <span>' + done.length + '</span></summary><div class="team">' + done.map(function (a) { return agentCard(a, sums[a.id]); }).join('') + '</div></details>' : '') +
      '</div>' +
      (isGM() && seniors.length ? '<div class="section-title">Existing agents <span>' + seniors.length + '</span></div><div class="panel">' + seniors.map(function (x) {
        var n = agents().filter(function (y) { return y.introducer === x.id; }).length;
        if (x.id === ownerIdC()) return '<div class="check" data-senior="' + esc(x.id) + '" style="cursor:pointer"><span style="flex:1"><b>⭐ ' + esc(x.name) + '</b> <span class="note">your GM login (name + PIN)</span></span><span class="note">›</span></div>';
        return '<div class="check" data-senior="' + esc(x.id) + '" style="cursor:pointer"><span style="flex:1"><b>' + esc(x.name) + '</b>' + (x.active ? '' : ' <span class="chip archived">Archived</span>') + '</span><span class="note">' + n + ' direct recruit' + (n === 1 ? '' : 's') + ' ›</span></div>';
      }).join('') + '</div>' : '') +
      '</div>';

    $app.querySelectorAll('.acard').forEach(function (c) { c.onclick = function () { motion('push', function () { goAgent(c.dataset.id); }); }; });
    $app.querySelectorAll('[data-grad]').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); gradSheet(b.dataset.grad); }; });
    var fin = $app.querySelector('details.finished'); if (fin) fin.ontoggle = function () { st.openFinished = fin.open; };
    $app.querySelectorAll('.alert[data-a]').forEach(function (c) { c.onclick = function () { alertClick(c.dataset.a, c.dataset.i, c.dataset.w, c.dataset.t); }; });
    var more = document.getElementById('more'); if (more) more.onclick = function () { st.showAllAlerts = true; goTeam(); };
    document.getElementById('add').onclick = function () { editAgent(null); };
    document.getElementById('menu').onclick = isGM() ? leaderMenu : agentMenu;
    $app.querySelectorAll('[data-senior]').forEach(function (b) { b.onclick = function () { editAgent(b.dataset.senior); }; });
    var bk = document.getElementById('back'); if (bk) bk.onclick = goMine;
    var tm = document.getElementById('tomine'); if (tm) tm.onclick = goMine;
    bindPinAndJoin();
    MINI.bindHome();
    switchPill();
  }

  var ALERT_TAG = {graduate: 'Graduation', arrange: 'Arrange training', booked: 'Training booked', review: 'Review', overdue: 'Overdue', redo: 'Redo', soon: 'Due soon', nostart: 'Fix data'};
  function alertRow(x) {
    var mine = !mgr(), tag = mine && x.type === 'arrange' ? 'Book training' : ALERT_TAG[x.type];
    return '<div class="alert ' + x.type + '" data-a="' + esc(x.agent.id) + '" data-i="' + esc(x.item ? x.item.id : '') + '" data-w="' + (x.wk || '') + '" data-t="' + x.type + '"><span class="dot"></span><div class="txt">' +
      '<div class="tag">' + tag + '</div>' + esc(KS.alertText(x, WEEK_NAMES, mine, st.data.settings && st.data.settings.leaderName)) + '</div></div>';
  }
  function alertClick(aid, iid, wk, type) {
    if (type === 'graduate') { goAgent(aid); if (isGM()) gradSheet(aid); return; }
    if (mgr() && !iid && !wk) { editAgent(aid); return; }
    goAgent(aid);
    if (iid) openItem(aid, iid); else if (wk) scrollToWeek(+wk);
  }

  // 'Introduced by …' (the GM sees everyone's introducer; an introducer sees it for their 2nd generation and below)
  function introName(id) { if (!id) return ''; if (st.me && st.me.id === id) return 'you'; var x = agentById(id); return x ? x.name : ''; }
  function introLine(a) { var n = introName(a.introducer); return n ? ' · introduced by ' + esc(n) : (isGM() ? ' · added by you' : ''); }

  function agentCard(a, s) {
    var health = a.active ? s.health : 'archived', nt = s.nextTraining;
    return '<div class="acard' + (a.active ? '' : ' archived') + '" data-id="' + esc(a.id) + '">' +
      '<div class="row1"><h3>' + esc(a.name) + '</h3><span class="chip ' + health + '">' + HEALTH[health] + '</span></div>' +
      '<div class="meta">' + (s.day ? (s.day < 1 ? 'Starts ' + fmt(a.start) : 'Day ' + Math.min(s.day, 90) + ' of 90 · ' + wkName(s.week)) : 'Start date missing') + introLine(a) + '</div>' +
      '<div class="bar"><i style="width:' + s.pct + '%"></i></div>' +
      '<div class="nums"><span><b>' + s.pct + '%</b> done (' + s.done + '/' + s.required + ')</span><span><b style="color:var(--blue)">' + s.waiting + '</b> to review</span><span><b style="color:var(--red)">' + s.overdue + '</b> overdue</span>' + (s.awards ? '<span>🏆 <b>' + s.awards + '</b></span>' : '') + '</div>' +
      (a.grad ? '<div class="next">' + (a.grad === 'yes' ? '🎓 Graduated on <b>' + fmt(a.gradDate) + '</b>' : 'Not graduated · decided ' + fmt(a.gradDate)) + '</div>' :
       s.decide ? '<div class="next">🎓 ' + (s.allDone ? 'All training done' : 'Past day 90') + ': <b>mark Graduated or not</b></div>' :
       a.active && nt && apptOf(a, nt.wk) ? '<div class="next">Next training: <b>' + wkName(nt.wk) + '</b> · 📅 ' + esc(apptText(apptOf(a, nt.wk))) + ' <span class="chip approved">booked</span></div>' :
       a.active && nt && nt.due ? '<div class="next">Next training: <b>' + wkName(nt.wk) + '</b> by ' + fmt(nt.due) + (nt.daysLeft < 0 ? ' <span class="chip overdue">' + (-nt.daysLeft) + 'd late</span>' : nt.daysLeft <= KS.SOON_DAYS ? ' <span class="chip soon">arrange now</span>' : '') + '</div>' : '') +
      (s.unmatched ? '<div class="note" style="margin-top:6px">' + s.unmatched + ' saved record(s) belong to items no longer in the syllabus (kept, not shown).</div>' : '') +
      (isGM() && a.active && !a.grad ? '<button class="btn ' + (s.decide ? 'gold' : 'ghost') + ' small gradq" data-grad="' + esc(a.id) + '">🎓 ' + (s.decide ? 'Decide graduation' : 'Graduate / finish') + '</button>' : '') +
      '</div>';
  }

  function leaderMenu() {
    sheet('<h3>Menu</h3><div style="display:grid;gap:8px;margin-top:12px">' +
      '<button class="btn ghost" data-m="refresh">↻ Refresh</button>' +
      '<button class="btn ghost" data-m="meet">🎙 Meetings (mini mini)</button>' +
      '<button class="btn ghost" data-m="remind">✉ Email reminders</button>' +
      '<button class="btn ghost" data-m="history">🕘 History</button>' +
      '<button class="btn ghost" data-m="cal">📅 Connect my REDEFINE Calendar</button>' +
      '<button class="btn ghost" data-m="settings">⚙ Settings</button>' +
      '<button class="btn ghost" data-m="syllabus">📘 Edit syllabus</button>' +
      '<button class="btn ghost" data-m="out">Sign out</button></div>', function (el, close) {
      el.querySelectorAll('[data-m]').forEach(function (b) {
        b.onclick = function () {
          close();
          ({refresh: refresh, meet: function () { motion('push', MINI.open); }, remind: reminders, history: function () { motion('push', goHistory); }, cal: calSheet, settings: settings, syllabus: syllabusEditor, out: signOut})[b.dataset.m]();
        };
      });
    });
  }

  /* ---------- agent board ---------- */
  function goAgent(id, keepScroll) {
    var a = agentById(id); if (!a) { mgr() ? goTeam() : signOut(); return; }
    var prevScroll = keepScroll && document.querySelector('.board') ? document.querySelector('.board').scrollLeft : null;
    var prevY = keepScroll ? window.scrollY : 0;
    if (st.agentId !== id) st.tab = 'board';
    st.screen = 'agent'; st.agentId = id;
    var d = st.data, t = today(), s = KS.summary(a, syl(), d.progress, t), pm = KS.progressMap(d.progress, a.id), leader = mgr();
    var C = 2 * Math.PI * 28, nt = s.nextTraining;
    // The leader sees every week (so cards can be added anywhere); an agent sees weeks that have cards.
    var weeks = isGM() ? ALL_WEEKS.slice() : [];
    if (!isGM()) KS.forAgent(syl(), a).forEach(function (it) { if (weeks.indexOf(it.wk) < 0) weeks.push(it.wk); });
    weeks.sort(function (x, y) { return x - y; });

    var myAlerts = leader ? [] : KS.alerts(agents(), syl(), d.progress, t, a.id, d.appts);
    var html = topBar(leader ? a.name : 'My 90 Days', leader ? 'REDEFINE Meeting App' : 'Hi ' + a.name,
      leader ? '<button class="icon" id="back" aria-label="Back">←</button>' : '',
      '<button class="icon" id="menu" aria-label="Menu">☰</button>') +
      (!leader ? '<div class="switchbar"><button class="on">📘 My 90 Days</button><button id="toteam">👥 My recruits' + (st.teamSize ? ' (' + st.teamSize + ')' : '') + '</button></div>' : '') +
      (!leader && pinNudge() ? '<div style="padding:10px 16px 0">' + pinNudge() + '</div>' : '') +
      '<div class="ahead"><div class="inner"><div class="ring"><svg width="66" height="66"><circle cx="33" cy="33" r="28" fill="none" stroke="#2a2b31" stroke-width="7"/>' +
      '<circle cx="33" cy="33" r="28" fill="none" stroke="#E8B04B" stroke-width="7" stroke-linecap="round" stroke-dasharray="' + C + '" stroke-dashoffset="' + (C * (1 - s.pct / 100)) + '"/></svg><b>' + s.pct + '%</b></div>' +
      '<div style="min-width:0"><h2>' + esc(a.name) + ' <span class="chip ' + (a.active ? s.health : 'archived') + '">' + HEALTH[a.active ? s.health : 'archived'] + '</span></h2>' +
      '<div class="sub">' + (s.day ? (s.day < 1 ? 'Starts ' + fmt(a.start) : 'Day ' + Math.min(s.day, 90) + ' of 90 · started ' + fmt(a.start)) : 'Start date missing: ' + (leader ? 'tap Edit agent to set it' : 'ask your leader to set it')) +
      ' · ' + s.done + '/' + s.required + ' approved' + (s.waiting ? ' · ' + s.waiting + ' waiting review' : '') + '</div>' +
      (a.grad ? '' : nt && apptOf(a, nt.wk) ? '<div class="next">Next training: ' + wkName(nt.wk) + ' · 📅 ' + esc(apptText(apptOf(a, nt.wk))) + '</div>' : nt && nt.due ? '<div class="next">Next training: ' + wkName(nt.wk) + ' by ' + fmt(nt.due) + ' · not booked yet</div>' : '') + '</div></div></div>' +
      gradBar(a, s, leader) +
      '<div class="tabs" id="tabs"><button data-t="board" class="' + (st.tab === 'board' ? 'on' : '') + '">Syllabus</button><button data-t="activity" class="' + (st.tab === 'activity' ? 'on' : '') + '">Activity A·O·P·F·C</button>' +
      (leader ? '<button data-t="edit">Edit agent</button>' : '') +
      (st.tab === 'board' ? weeks.map(function (w) { return '<button data-w="' + w + '"><span class="d ' + weekDot(a, w, pm, t) + '"></span>' + esc(shortWk(w)) + '</button>'; }).join('') : '') + '</div>';

    if (st.tab === 'board') {
      html += (!leader ? '<div class="wrap" style="padding-bottom:0">' + MINI.homeCard() + '</div>' : '') + (myAlerts.length ? '<div class="wrap" style="padding-bottom:0"><div class="section-title" style="margin-top:4px">Your next steps</div><div class="alerts">' + myAlerts.slice(0, 6).map(alertRow).join('') + '</div></div>' : '') +
        '<div class="board" id="board">' + weeks.map(function (w) { return column(a, w, pm, t); }).join('') + '</div>';
    } else {
      html += activityView(a);
    }
    $app.innerHTML = html;

    var back = document.getElementById('back'); if (back) back.onclick = function () { motion('back', goTeam); };
    document.getElementById('menu').onclick = isGM() ? leaderMenu : agentMenu;
    var tt = document.getElementById('toteam'); if (tt) tt.onclick = goMyTeam;
    bindPinAndJoin();
    $app.querySelectorAll('#tabs [data-t]').forEach(function (b) {
      b.onclick = function () { if (b.dataset.t === 'edit') { editAgent(a.id); return; } var go = function () { st.tab = b.dataset.t; goAgent(a.id); }; if (st.tab === b.dataset.t) go(); else motion('fade', go); };
    });
    $app.querySelectorAll('#tabs [data-w]').forEach(function (b) { b.onclick = function () { scrollToWeek(+b.dataset.w); }; });
    $app.querySelectorAll('.card').forEach(function (c) { c.onclick = function () { openItem(a.id, c.dataset.id); }; });
    var gb = document.getElementById('gradbtn'); if (gb) gb.onclick = function () { gradSheet(a.id); };
    $app.querySelectorAll('[data-appt]').forEach(function (b) { b.onclick = function () { apptSheet(a, +b.dataset.appt); }; });
    $app.querySelectorAll('[data-addcard]').forEach(function (b) { b.onclick = function () { editCard(null, {wk: +b.dataset.addcard, forAgent: a}); }; });
    $app.querySelectorAll('.alert[data-a]').forEach(function (c) { c.onclick = function () { alertClick(c.dataset.a, c.dataset.i, c.dataset.w); }; });
    if (st.tab === 'activity') bindActivity(a);
    if (!leader) MINI.bindHome();
    switchPill();
    if (st.tab === 'board') {
      if (prevScroll != null) document.getElementById('board').scrollLeft = prevScroll;
      else scrollToWeek(s.day && s.day >= 1 ? firstOpenWeek(a, pm, t, s.week) : 0, true);
    }
    if (keepScroll) window.scrollTo(0, prevY);
  }

  function shortWk(w) { return w === 0 ? 'Setup' : w === 12 ? 'Last' : w === 13 ? 'Goals' : 'W' + w; }
  function weekDot(a, w, pm, t) {
    var its = KS.forAgent(syl(), a).filter(function (x) { return x.wk === w && x.kind !== 'award'; });
    if (!its.length) return 'none';
    var ss = its.map(function (it) { return KS.itemState(a, it, pm[it.id], t); });
    if (ss.every(function (x) { return x === 'approved'; })) return 'done';
    if (ss.some(function (x) { return x === 'overdue' || x === 'redo'; })) return 'late';
    if (ss.some(function (x) { return x === 'submitted'; })) return 'wait';
    if (ss.some(function (x) { return x === 'soon'; })) return 'soon';
    return 'none';
  }
  function firstOpenWeek(a, pm, t, cur) {
    for (var w = 1; w <= cur; w++) if (weekDot(a, w, pm, t) === 'late') return w;
    return cur;
  }
  function scrollToWeek(w, instant) {
    var b = document.getElementById('board'), c = b && b.querySelector('[data-col="' + w + '"]');
    if (c) b.scrollTo({left: c.offsetLeft - 16, behavior: instant ? 'auto' : 'smooth'});
  }

  function column(a, w, pm, t) {
    var its = KS.forAgent(syl(), a).filter(function (x) { return x.wk === w; });
    var done = its.filter(function (it) { return pm[it.id] && pm[it.id].status === 'approved'; }).length;
    var dueDay = its.length ? its[0].due : defaultDue(w), due = w !== 13 ? KS.dueDate(a, {due: dueDay}) : null;
    return '<div class="col" data-col="' + w + '"><h4><span>' + esc(wkName(w)) + '</span><span class="note">' + done + '/' + its.length + '</span></h4>' +
      '<div class="cmeta">' + (w === 0 ? 'Set up during your first weeks' : w === 13 ? 'Achievements to aim for by day 90' : due ? 'Due ' + fmt(due) + ' (day ' + dueDay + ')' : 'Due day ' + dueDay) + '</div>' +
      (w !== 13 ? apptButton(a, w) : '') +
      its.map(function (it) { return cardHtml(a, it, pm[it.id], t); }).join('') +
      (!its.length ? '<div class="note" style="padding:6px 4px 10px">No cards in this week yet.</div>' : '') +
      (isGM() ? '<button class="addcard" data-addcard="' + w + '">＋ Add card</button>' : '') + '</div>';
  }

  /* ---------- graduation: the leader marks Graduated or Not graduated ---------- */
  function gradBar(a, s, leader) {
    if (a.grad === 'yes') return '<div class="gradbar yes"><div class="gb-in"><span class="gb-ico">🎓</span><div><b>' + (leader ? esc(a.name) + ' graduated' : 'Congratulations, you graduated!') + '</b><br>90 Days Kick Start · ' + fmt(a.gradDate) + '</div>' +
      (isGM() ? '<button class="btn ghost small" id="gradbtn">Change</button>' : '') + '</div></div>';
    if (a.grad === 'no') return '<div class="gradbar no"><div class="gb-in"><span class="gb-ico">📋</span><div><b>' + (leader ? 'Not graduated' : 'Your 90 Days Kick Start is closed') + '</b><br>' +
      (leader ? 'Decided ' + fmt(a.gradDate) : 'Talk to your leader about the next steps.') + '</div>' + (isGM() ? '<button class="btn ghost small" id="gradbtn">Change</button>' : '') + '</div></div>';
    if (!leader) return '';
    if (s.decide && !isGM()) return '<div class="gradbar ready"><div class="gb-in"><span class="gb-ico">🎓</span><div><b>' + (s.allDone ? 'All training approved' : 'Day 90 has passed') + '</b><br>Waiting for the GM to decide graduation</div></div></div>';
    if (s.decide) return '<div class="gradbar ready"><div class="gb-in"><span class="gb-ico">🎓</span><div><b>' + (s.allDone ? 'All training approved' : 'Day 90 has passed') + '</b><br>Decide: Graduated or not</div>' +
      '<button class="btn gold small" id="gradbtn">Decide</button></div></div>';
    return '';
  }

  function gradSheet(aid) {
    if (!isGM()) return;
    var a = agentById(aid); if (!a) return;
    var s = KS.summary(a, syl(), st.data.progress, today()), left = s.required - s.done;
    sheet('<h3>Graduation · ' + esc(a.name) + '</h3>' +
      '<p class="note">' + (s.day ? 'Day ' + s.day + ' · ' : '') + s.done + ' of ' + s.required + ' items approved' + (s.awards ? ' · 🏆 ' + s.awards + ' award(s)' : '') + '.' +
        (left ? ' <b style="color:var(--red)">' + left + ' still not approved.</b>' : ' All training approved. 🎉') + '</p>' +
      (a.grad ? '<p>Current decision: <b>' + (a.grad === 'yes' ? '🎓 Graduated' : 'Not graduated') + '</b> on ' + fmt(a.gradDate) + (a.gradNote ? '<br><span class="note">Note: ' + esc(a.gradNote) + '</span>' : '') + '</p>' : '') +
      '<label class="f">Date</label><input type="date" id="g-date" value="' + esc(a.gradDate || today()) + '">' +
      '<label class="f">Leader note (only you see this)</label><input type="text" id="g-note" maxlength="300" value="' + esc(a.gradNote || '') + '" placeholder="e.g. Hit ANP 30k, ready for own clients">' +
      '<div class="actions"><div class="btn-row"><button class="btn gold" id="g-yes">🎓 Graduated</button><button class="btn ghost" id="g-no">Not graduated</button></div>' +
      (a.grad ? '<button class="btn ghost small" id="g-undo" style="margin-top:8px;width:100%">Undo: back to "in training"</button>' : '') +
      '<p class="note" style="margin:8px 0 0">Either choice ends reminders and alerts for ' + esc(a.name) + '. Their board, homework and history are kept, and you can change it later.</p></div>',
      function (el, close) {
        var v = function (k) { return el.querySelector('#g-' + k).value.trim(); };
        async function decide(result) {
          if (result && !KS.validDate(v('date'))) { toast('Choose a date.', true); return; }
          var msg = result === 'yes'
            ? (left ? esc(a.name) + ' still has <b>' + left + ' item(s) not approved</b>. Mark them graduated anyway?' : 'Mark ' + esc(a.name) + ' as <b>graduated</b> on ' + fmt(v('date')) + '? They will see a congratulations banner.')
            : result === 'no' ? 'Mark ' + esc(a.name) + ' as <b>not graduated</b>? Their 90 days closes and reminders stop. They will see "Your 90 Days Kick Start is closed".'
            : 'Undo the decision? ' + esc(a.name) + ' goes back to "in training" and reminders start again.';
          if (!(await confirmBox(result === 'yes' ? 'Graduated?' : result === 'no' ? 'Not graduated?' : 'Undo decision?', msg, result === 'yes' ? '🎓 Graduated' : result === 'no' ? 'Not graduated' : 'Undo', result !== 'yes'))) return;
          var q = {id: a.id, result: result, date: v('date'), note: v('note')};
          close();
          instant(function () { putAgent({id: a.id, grad: result, gradDate: result ? q.date : '', gradNote: result ? q.note : ''}); }, 'graduate', q,
            result === 'yes' ? '🎓 ' + a.name + ' graduated!' : result === 'no' ? 'Marked not graduated' : 'Back to in training');
        }
        el.querySelector('#g-yes').onclick = function () { decide('yes'); };
        el.querySelector('#g-no').onclick = function () { decide('no'); };
        var u = el.querySelector('#g-undo'); if (u) u.onclick = function () { decide(''); };
      });
  }

  /* ---------- next appointment per week (leader and agent can both set it) ---------- */
  var CAL_URL = 'https://wkahjian93.github.io/redefine-calendar/';
  function apptOf(a, w) { return KS.apptFor(st.data && st.data.appts, a.id, w); }
  function apptText(ap) { return KS.when(ap.date, ap.time) + (ap.note ? ' · ' + ap.note : ''); }
  function apptButton(a, w) {
    var ap = apptOf(a, w), past = ap && ap.date < today();
    return '<button class="appt' + (ap ? (past ? ' past' : ' set') : '') + '" data-appt="' + w + '">' +
      (ap ? '📅 <span><b>Next appointment</b><br>' + esc(apptText(ap)) + (past ? ' (passed)' : '') + '</span><i>Change</i>'
          : '📅 <span>Set next appointment</span><i>＋</i>') + '</button>';
  }
  // Link that opens REDEFINE Calendar with a New event filled in; nothing is saved there until the person taps Add.
  function calendarLink(a, w, date, time, note) {
    var topics = KS.forAgent(syl(), a).filter(function (it) { return it.wk === w && it.kind === 'training'; }).map(function (it) { return it.title; });
    var title = '90 Days Kick Start · ' + wkName(w) + (mgr() ? ' · ' + a.name : ' training');
    var notes = (topics.length ? 'Training: ' + topics.join(', ') + '\n' : '') + (note ? note + '\n' : '') +
      'Agent: ' + a.name + '\nOpen REDEFINE Meeting App: ' + ((st.data.settings && st.data.settings.appUrl) || location.href.split('?')[0].split('#')[0]);
    var q = 't=' + encodeURIComponent(title.slice(0, 120)) + '&d=' + encodeURIComponent(date) + (time ? '&s=' + encodeURIComponent(time) : '') + '&n=' + encodeURIComponent(notes.slice(0, 1400));
    return CAL_URL + '#/new?' + q;
  }
  function apptSheet(a, w) {
    var ap = apptOf(a, w), weekDue = KS.dueDate(a, {due: defaultDue(w)});
    var dflt = ap ? ap.date : (weekDue && weekDue >= today() ? weekDue : today());
    var topics = KS.forAgent(syl(), a).filter(function (it) { return it.wk === w && it.kind === 'training'; }).map(function (it) { return it.title; });
    sheet('<h3>' + esc(wkName(w)) + ' · next appointment</h3>' +
      '<p class="note">' + (mgr() ? 'For ' + esc(a.name) + '. ' : '') + 'You' + (isGM() ? ', the agent and their introducer' : mgr() ? ', the agent and the GM' : ', your introducer and your GM') + ' both see this on the board.' +
        (topics.length ? ' Training this week: ' + esc(KS.list(topics)) + '.' : '') + '</p>' +
      (ap ? '<p class="note">Set by ' + esc(ap.by || '—') + ' · ' + fmtTime(ap.updated) + '</p>' : '') +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><div><label class="f">Date</label><input type="date" id="ap-date" value="' + esc(dflt) + '"></div>' +
      '<div><label class="f">Time (optional)</label><input type="time" id="ap-time" value="' + esc(ap ? ap.time : '') + '"></div></div>' +
      '<label class="f">Note (optional)</label><input type="text" id="ap-note" maxlength="200" value="' + esc(ap ? ap.note : '') + '" placeholder="e.g. SG FARLIM, bring your prospect list">' +
      '<div class="actions"><button class="btn gold" id="ap-save" style="width:100%">Save</button>' +
      (ap ? '<button class="btn ghost small" id="ap-clear" style="margin-top:8px;width:100%;color:var(--red)">Clear appointment…</button>' : '') +
      '<p class="note" style="margin:8px 0 0">📅 It goes into REDEFINE Calendar by itself for the agent, their introducer and the GM, for everyone who has connected once (☰ Menu → Connect my REDEFINE Calendar).</p></div>',
      function (el, close) {
        var v = function (k) { return el.querySelector('#ap-' + k).value.trim(); };
        function valid() {
          if (!KS.validDate(v('date'))) { toast('Choose a date.', true); return false; }
          if (v('date') < today() && !(ap && ap.date === v('date'))) { toast('That date has already passed. Pick today or later.', true); return false; }
          return true;
        }
        // Instant: the board shows the new appointment at once; the server save runs in the background.
        function others() { return (st.data.appts || []).filter(function (x) { return !(x.agentId === a.id && +x.wk === w); }); }
        function save(msg) {
          var row = {agentId: a.id, wk: w, date: v('date'), time: v('time'), note: v('note'),
            by: isGM() ? 'Leader' : (st.me ? st.me.name : a.name), updated: new Date().toISOString()};
          return instant(function () { st.data.appts = others().concat([row]); },
            'appt', {agentId: a.id, wk: w, date: row.date, time: row.time, note: row.note}, msg);
        }
        el.querySelector('#ap-save').onclick = function () { if (!valid()) return; close(); save('Appointment saved'); };
        var clr = el.querySelector('#ap-clear');
        if (clr) clr.onclick = async function () {
          if (!(await confirmBox('Clear this appointment?', esc(wkName(w)) + ': ' + esc(apptText(ap)) + '. It is also taken off connected REDEFINE Calendars.', 'Clear', true))) return;
          close();
          instant(function () { st.data.appts = others(); }, 'appt', {agentId: a.id, wk: w, clear: true}, 'Appointment cleared');
        };
      });
  }

  function cardHtml(a, it, p, t) {
    var s = KS.itemState(a, it, p, t), due = KS.dueDate(a, it);
    var nChecks = it.checks ? it.checks.length : 0, done = p && p.checks ? p.checks.filter(Boolean).length : 0, files = p && p.files ? p.files.length : 0;
    return '<div class="card ' + s + '" data-id="' + it.id + '"><span class="k ' + it.kind + '">' + KIND[it.kind] + '</span>' +
      '<div class="t">' + esc(it.title) + '</div><div class="f">' +
      (it.kind !== 'award' && (it.wk === 0 || it.due !== (it.wk === 12 ? 90 : it.wk * 7)) ? '<span>📅 ' + fmt(due) + '</span>' : '') +
      (nChecks ? '<span>☑ ' + done + '/' + nChecks + '</span>' : '') + (files ? '<span>📎 ' + files + '</span>' : '') +
      (p && p.note ? '<span>📝</span>' : '') + (it.links ? '<span>🔗 ' + it.links.length + '</span>' : '') +
      (it.agentId ? '<span title="Only on this agent\'s board">👤 ' + (mgr() ? 'This agent only' : 'Just for you') + '</span>' : '') +
      '<span class="chip ' + s + '">' + (s === 'approved' && it.kind === 'award' ? 'Achieved' : STATE[s]) + '</span></div></div>';
  }

  function agentMenu() {
    sheet('<h3>Menu</h3><div style="display:grid;gap:8px;margin-top:12px">' +
      '<button class="btn ghost" data-m="refresh">↻ Refresh</button>' +
      '<button class="btn ghost" data-m="meet">🎙 Meetings (mini mini)</button>' +
      (st.view === 'team' ? (st.me && st.me.kind !== 'introducer' ? '<button class="btn ghost" data-m="mine">📘 My 90 Days</button>' : '') : '<button class="btn ghost" data-m="team">👥 My recruits' + (st.teamSize ? ' (' + st.teamSize + ')' : '') + '</button>') +
      (st.view === 'team' ? '<button class="btn ghost" data-m="history">🕘 History of my recruits</button>' : '') +
      (LOGIN ? '' : '<button class="btn ghost" data-m="pin">🔑 ' + (st.me && st.me.hasPin ? 'Change my PIN' : 'Set my PIN') + '</button>') +
      '<button class="btn ghost" data-m="cal">📅 Connect my REDEFINE Calendar</button>' +
      '<button class="btn ghost" data-m="install">📲 Add to home screen</button>' +
      '<button class="btn ghost" data-m="out">Sign out</button></div>', function (el, close) {
      el.querySelector('[data-m=refresh]').onclick = function () { close(); refresh(); };
      el.querySelector('[data-m=meet]').onclick = function () { close(); motion('push', MINI.open); };
      var bp = el.querySelector('[data-m=pin]'); if (bp) bp.onclick = function () { close(); pinSheet(); };
      var b1 = el.querySelector('[data-m=mine]'); if (b1) b1.onclick = function () { close(); goMine(); };
      var b2 = el.querySelector('[data-m=team]'); if (b2) b2.onclick = function () { close(); goMyTeam(); };
      var b3 = el.querySelector('[data-m=history]'); if (b3) b3.onclick = function () { close(); motion('push', goHistory); };
      el.querySelector('[data-m=out]').onclick = function () { close(); signOut(); };
      el.querySelector('[data-m=install]').onclick = function () { close(); installHelp(); };
      el.querySelector('[data-m=cal]').onclick = function () { close(); calSheet(); };
    });
  }
  /* connect REDEFINE Calendar: weekly appointments then appear there by themselves */
  async function calSheet(reset) {
    var r;
    try { r = await api('calCode', reset ? {reset: true} : {}); } catch (e) { toast(ERR[e.code] || 'Could not get your calendar link.'); return; }
    var who = isGM() ? 'every agent\'s weekly appointments' : (st.me && st.me.kind === 'introducer' ? 'your recruits\' weekly appointments' : 'your weekly appointments' + (st.teamSize ? ' and your recruits\'' : ''));
    sheet('<h3>📅 Connect REDEFINE Calendar</h3>' +
      '<p class="note">Do this once. After that, ' + who + ' show up in your REDEFINE Calendar by themselves as 👥 Meeting / training, and change or disappear when the appointment changes. They do not count in A/O/P.</p>' +
      (st.demo ? '<p class="note"><b>Sample mode:</b> this link is made up and will not connect.</p>' : '') +
      '<a class="btn gold" style="display:block;text-align:center;margin-top:12px;text-decoration:none" target="_blank" rel="noopener" href="' + esc(r.url) + '">Open REDEFINE Calendar and connect</a>' +
      '<p class="note" style="margin-top:10px">Sign in to the calendar if it asks; it connects right after. Appointments arrive within 5 minutes, or straight away when you open the calendar.</p>' +
      '<button class="btn ghost" id="cal-new" style="margin-top:8px">Stop the old link and make a new one</button>', function (el, close) {
      el.querySelector('#cal-new').onclick = async function () {
        close();
        if (await confirmBox('Make a new calendar link?', 'Your old link stops working, and the calendar it was connected to stops getting appointments until you connect again.', 'Make new link', true)) calSheet(true);
      };
    });
  }
  /* the GM's own account becomes the GM login (name + 6-digit PIN) */
  function ownerIdC() { return (st.data && st.data.settings && st.data.settings.ownerId) || ''; }
  function ownerSheet(a, changing) {
    sheet('<h3>' + (changing ? 'Change my GM PIN' : 'Use ' + esc(a.name) + ' as my GM login') + '</h3>' +
      (changing ? '' : '<p class="note">After this, signing in with the name <b>' + esc(a.name) + '</b> and a 6-digit PIN opens the <b>full GM view</b>, the same as your leader code. Agents who chose this name as their introducer count as "GM directly". Only do this if this account is you.</p>') +
      '<label class="f">New 6-digit PIN (only you know it)</label><input type="password" id="o1" inputmode="numeric" maxlength="6" autocomplete="new-password">' +
      '<label class="f">Type it again</label><input type="password" id="o2" inputmode="numeric" maxlength="6" autocomplete="new-password">' +
      '<div class="actions"><button class="btn gold" id="osave" style="width:100%">' + (changing ? 'Save new PIN' : '⭐ Make this my GM login') + '</button></div>', function (el, close) {
      el.querySelector('#osave').onclick = async function () {
        var p1 = el.querySelector('#o1').value.trim(), p2 = el.querySelector('#o2').value.trim();
        if (!/^\d{6}$/.test(p1)) { toast(ERR.pin_owner, true); return; }
        if (p1 !== p2) { toast('The two PINs are different.', true); return; }
        if (!changing && !(await confirmBox('Make ' + a.name + ' your GM login?', 'Whoever signs in with this name and PIN can see and change everything. Keep the PIN private.', 'Yes, this is me'))) return;
        try { await api('setOwner', {id: a.id, pin: p1}); close(); toast(changing ? 'GM PIN changed' : '⭐ Done. Sign in with ' + a.name + ' + your PIN from now on.'); refresh(); } catch (e) { showErr(e); }
      };
    });
  }

  // an agent chooses their PIN, so next time they sign in with name + PIN
  function pinSheet() {
    sheet('<h3>' + (st.me && st.me.hasPin ? 'Change my PIN' : 'Set my PIN') + '</h3>' +
      '<p class="note">Next time, sign in with your name <b>' + esc(st.me ? st.me.name : '') + '</b> and this PIN.</p>' +
      '<label class="f">New PIN (4–6 digits)</label><input type="password" id="p1" inputmode="numeric" maxlength="6" autocomplete="new-password">' +
      '<label class="f">Type it again</label><input type="password" id="p2" inputmode="numeric" maxlength="6" autocomplete="new-password">' +
      '<div class="actions"><button class="btn gold" id="psave" style="width:100%">Save PIN</button></div>', function (el, close) {
      el.querySelector('#psave').onclick = async function () {
        var a = el.querySelector('#p1').value.trim(), b = el.querySelector('#p2').value.trim();
        if (!/^\d{4,6}$/.test(a)) { toast(ERR.pin_format, true); return; }
        if (a !== b) { toast('The two PINs are different.', true); return; }
        try { await api('setPin', {pin: a}); if (st.me) st.me.hasPin = true; close(); toast('PIN saved. Next time sign in with your name + PIN.'); rerender(); } catch (e) { showErr(e); }
      };
    });
  }
  function bindPinAndJoin() {
    var sp = document.getElementById('setpin'); if (sp) sp.onclick = pinSheet;
    var cj = document.getElementById('copyjoin'); if (cj) cj.onclick = function () { copy(cj.dataset.msg); };
  }
  // small reminder for agents who signed in with a code and have no PIN yet
  function pinNudge() {
    return st.me && !st.me.hasPin && !isGM() && !LOGIN ? '<div class="pinnudge"><span>🔑 Set a PIN so you can sign in with your name next time.</span><button class="btn gold small" id="setpin">Set PIN</button></div>' : '';
  }
  // team code box: lets an introducer (or the GM) get new agents to sign themselves up
  function joinBox() {
    var code = st.data && st.data.settings && st.data.settings.teamCode, url = (st.data.settings && st.data.settings.appUrl) || location.href.split('?')[0].split('#')[0];
    if (!code) return isGM() ? '<div class="panel note" style="margin-bottom:10px">💡 Let agents create their own account: set a <b>team code</b> in ☰ → Settings.</div>' : '';
    var who = isGM() ? '' : (st.me ? st.me.name : '');
    var msg = 'Join the REDEFINE Meeting App 🎯\n\n1. Open ' + url + '\n2. Tap "New here? Create my account"\n3. Team code: ' + code + '\n4. Choose your name, a PIN' + (who ? ', and "' + who + '" as the person who introduced you' : '') + '.';
    return '<div class="panel joinbox" style="margin-bottom:10px"><div><b>New agents can join by themselves</b><div class="note">Team code <b>' + esc(code) + '</b>. They pick ' + (who ? 'you' : 'their introducer') + ' when signing up.</div></div>' +
      '<button class="btn ghost small" id="copyjoin" data-msg="' + esc(msg) + '">Copy join message</button></div>';
  }

  function installHelp() {
    sheet('<h3>Add to home screen</h3><p><b>iPhone (Safari):</b> tap the Share button, then <b>Add to Home Screen</b>.</p><p><b>Android (Chrome):</b> tap ⋮, then <b>Add to Home screen</b> or <b>Install app</b>.</p><p class="note">The app then opens full screen like a normal app and remembers your code.</p>');
  }

  /* ---------- item card ---------- */
  var drafts = {};   // homework whose save failed: kept, so nothing has to be typed again
  function openItem(aid, iid) {
    var a = agentById(aid), it = item(iid); if (!a || !it) { toast(ERR.unknown_item, true); return; }
    var p = KS.progressMap(st.data.progress, aid)[iid] || {status: 'open', checks: [], note: '', comment: '', files: []};
    var dr = drafts[aid + '|' + iid]; if (dr && p.status !== 'approved') p = Object.assign({}, p, {checks: dr.checks, note: dr.note == null ? p.note : dr.note}); else dr = null;   // typed before, but the save did not go through
    var t = today(), s = KS.itemState(a, it, p, t), leader = mgr(), locked = p.status === 'approved';
    var canEdit = !leader && !locked && it.kind !== 'award';
    var due = KS.dueDate(a, it);
    var pending = dr ? dr.files.slice() : [];   // files picked, not yet uploaded

    var html = '<span class="k ' + it.kind + '" style="font:700 10px var(--font);letter-spacing:.07em;text-transform:uppercase;padding:2px 7px;border-radius:6px">' + KIND[it.kind] + '</span> ' +
      '<span class="note">' + esc(wkName(it.wk)) + ' · ' + (it.kind === 'award' ? 'aim by ' : 'due ') + fmt(due) + ' (day ' + it.due + ')</span>' +
      '<h3>' + esc(it.title) + '</h3><span class="chip ' + s + '">' + (s === 'approved' && it.kind === 'award' ? 'Achieved' : STATE[s]) + '</span>' +
      (p.reviewed && p.status === 'approved' ? ' <span class="note">on ' + fmtTime(p.reviewed) + '</span>' : '') +
      (it.desc ? '<div class="desc">' + esc(it.desc) + '</div>' : '') +
      (it.links ? '<label class="f">Learning material</label><div class="links">' + it.links.map(function (l) { return '<a href="' + esc(l.u) + '" target="_blank" rel="noopener">🔗 ' + esc(l.t) + '</a>'; }).join('') + '</div>' +
        (it.links.some(function (l) { return /^https:\/\/redefine\.solutions\/portal\//.test(l.u); }) ? '<p class="note" style="margin:2px 0 0">Opens the REDEFINE Agent Portal. Log in with your portal ID if asked.</p>' : '') : '') +
      (p.comment ? '<div class="comment"><b>' + (p.status === 'redo' ? 'Leader' : 'Leader (earlier comment)') + ':</b> ' + esc(p.comment) + '</div>' : '') +
      (it.checks ? '<label class="f">Checklist</label>' + it.checks.map(function (c, i) {
        return '<label class="check"><input type="checkbox" data-c="' + i + '"' + (p.checks && p.checks[i] ? ' checked' : '') + (canEdit ? '' : ' disabled') + '> ' + esc(c) + '</label>';
      }).join('') : '') +
      (it.kind !== 'award' ? '<label class="f">' + (it.summary ? 'Your summary' : it.kind === 'homework' ? 'Homework notes' : 'Notes') + '</label>' +
        (canEdit ? '<textarea id="note" placeholder="' + (it.summary ? 'Write what you learned in your own words' : 'What did you do? Names can be first names only.') + '">' + esc(p.note) + '</textarea>'
          : '<div class="desc" style="background:#fff;border:1px solid var(--line)">' + (p.note ? esc(p.note) : '<span class="note">Nothing written yet.</span>') + '</div>') : '') +
      (it.kind !== 'award' ? '<label class="f">Homework files</label><div class="files" id="files">' + fileList(p.files) + '</div>' +
        (canEdit ? '<input type="file" id="pick" multiple accept="image/*,application/pdf,audio/*,video/mp4,video/quicktime,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt" class="hidden"><button class="btn ghost small" id="pickbtn">＋ Add photo or file</button> <span class="note">Up to 8 MB each. Photos are shrunk automatically.</span>' : '') : '') +
      '<div class="actions"><div class="btn-row">' + actionButtons(it, p, leader, canEdit) + '</div>' +
      (isGM() ? '<button class="btn ghost small" id="editcard" style="margin-top:8px;width:100%">✎ Edit this card (syllabus)</button>' : '') + '</div>';

    sheet(html, function (el, close) {
      var ec = el.querySelector('#editcard'); if (ec) ec.onclick = function () { close(); editCard(it.id, {forAgent: a}); };
      el.querySelectorAll('[data-file]').forEach(function (b) { b.onclick = function () { viewFile(b.dataset.file, b.dataset.url); }; });
      var pick = el.querySelector('#pick');
      if (pick) {
        el.querySelector('#pickbtn').onclick = function () { pick.click(); };
        pick.onchange = async function () {
          for (var i = 0; i < pick.files.length; i++) {
            try { pending.push(await readFile(pick.files[i])); } catch (e) { toast(e.message, true); }
          }
          pick.value = ''; showPicked();
        };
        if (pending.length) showPicked();
      }
      function showPicked() {
          el.querySelector('#files').innerHTML = ((p.files || []).length ? fileList(p.files) : '') + pending.map(function (f) { return '<div class="file">⏳ <span>' + esc(f.name) + '</span><span class="note">' + Math.round(f.b64.length * 0.75 / 1024) + ' KB · not saved yet</span></div>'; }).join('');
          el.querySelectorAll('[data-file]').forEach(function (b) { b.onclick = function () { viewFile(b.dataset.file, b.dataset.url); }; });
      }
      function payload() {
        var checks = []; el.querySelectorAll('[data-c]').forEach(function (c) { checks[+c.dataset.c] = c.checked; });
        var n = el.querySelector('#note');
        return {itemId: it.id, checks: checks, note: n ? n.value : undefined, files: pending};
      }
      function work(op) {
        var q = payload(), key = a.id + '|' + it.id, n = q.files.length;
        if (op === 'submit' && !String(q.note || '').trim() && !(p.files || []).length && !n && !q.checks.some(Boolean)) { toast(ERR.empty_submission, true); return; }
        if ((p.files || []).length + n > 10 || n > 5) { toast(ERR.too_many_files, true); return; }
        var row = Object.assign({agentId: a.id, itemId: it.id, comment: '', reviewed: ''}, p, {checks: q.checks, note: q.note == null ? p.note : q.note, updated: new Date().toISOString(),
          files: (p.files || []).concat(q.files.map(function (f) { return {id: '', url: '', name: f.name, mime: f.mime, at: new Date().toISOString()}; }))});
        if (op === 'submit') row.status = 'submitted';
        delete drafts[key]; close();
        instant(function () { putProgress(row); }, op, q, n ? '⬆ Sending ' + n + ' file' + (n > 1 ? 's' : '') + '… keep the app open' : op === 'submit' ? 'Submitted. Your leader will review it.' : 'Saved',
          {done: function (r) { putProgress(r.progress); if (n) toast(op === 'submit' ? '✅ Files sent and submitted' : '✅ Files saved'); },
           fail: function () { drafts[key] = q; }});   // open the card again: everything typed and picked is still there
      }
      bind('#save', function () { work('save'); });
      bind('#submit', function () { work('submit'); });
      bind('#approve', function () { decide('approve', ''); });
      bind('#redo', function () {
        var box = el.querySelector('#redobox');
        if (box.classList.contains('hidden')) { box.classList.remove('hidden'); box.querySelector('textarea').focus(); return; }
        decide('redo', box.querySelector('textarea').value);
      });
      bind('#reset', async function () {
        if (!(await confirmBox('Reset this item?', 'It goes back to <b>Not started</b> for ' + esc(a.name) + '. Their notes and files are kept.', 'Reset item', true))) return;
        decide('reset', '');
      });
      function decide(decision, comment) {
        comment = String(comment || '').trim();
        if (decision === 'redo' && !comment) { toast(ERR.comment_required, true); return; }
        var row = Object.assign({agentId: a.id, itemId: it.id, files: []}, p, {status: decision === 'approve' ? 'approved' : decision === 'redo' ? 'redo' : 'open', reviewed: new Date().toISOString()});
        if (comment || decision !== 'approve') row.comment = comment;
        close();
        instant(function () { putProgress(row); }, 'review', {agentId: a.id, itemId: it.id, decision: decision, comment: comment},
          decision === 'approve' ? (it.kind === 'award' ? 'Marked achieved' : 'Approved') : decision === 'redo' ? 'Sent back to redo' : 'Reset', {done: function (r) { putProgress(r.progress); }});
      }
      function bind(sel, fn) { var b = el.querySelector(sel); if (b) b.onclick = fn; }
    });
  }

  function actionButtons(it, p, leader, canEdit) {
    if (leader) {
      var approveLbl = it.kind === 'award' ? '🏆 Mark achieved' : it.kind === 'training' && p.status !== 'submitted' ? '✓ Training done' : '✓ Approve';
      return (p.status !== 'approved' ? '<button class="btn green" id="approve">' + approveLbl + '</button>' : '') +
        (it.kind !== 'award' && p.status !== 'approved' ? '<button class="btn ghost" id="redo">↺ Ask to redo</button>' : '') +
        (p.status !== 'open' && p.status ? '<button class="btn ghost" id="reset">Reset</button>' : '') +
        '<div id="redobox" class="hidden" style="flex-basis:100%"><label class="f">What should they fix? (they will see this)</label><textarea placeholder="e.g. Only 3 of 5 prospects done. Finish the other 2."></textarea></div>';
    }
    if (it.kind === 'award') return '<span class="note">Your leader marks this when you achieve it.</span>';
    if (!canEdit) return '<span class="note">Approved by your leader. Well done.</span>';
    return '<button class="btn ghost" id="save">Save draft</button><button class="btn gold" id="submit">' + (p.status === 'submitted' ? 'Update submission' : 'Submit for review') + '</button>';
  }

  function fileList(files) {
    if (!files || !files.length) return '<div class="note">No files yet.</div>';
    return files.map(function (f) {
      return '<div class="file">' + (/^image/.test(f.mime) ? '🖼' : /pdf/.test(f.mime) ? '📄' : /audio|video/.test(f.mime) ? '🎧' : '📎') +
        ' <span>' + esc(f.name) + '</span><span class="note">' + fmtTime(f.at) + '</span><button class="btn ghost small" data-file="' + esc(f.id) + '" data-url="' + esc(f.url || '') + '">View</button></div>';
    }).join('');
  }

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      if (/^image\/(jpeg|png|webp)$/.test(file.type) && file.size > 600 * 1024) {
        var img = new Image(), url = URL.createObjectURL(file);
        img.onload = function () {
          var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
          resolve({name: file.name.replace(/\.\w+$/, '') + '.jpg', mime: 'image/jpeg', b64: c.toDataURL('image/jpeg', 0.82).split(',')[1]});
        };
        img.onerror = function () { reject(new Error('Could not read ' + file.name)); };
        img.src = url; return;
      }
      if (file.size > 8 * 1024 * 1024) { reject(new Error(file.name + ' is over 8 MB. Send a smaller file or a link in your notes.')); return; }
      var r = new FileReader();
      r.onload = function () { resolve({name: file.name, mime: file.type || 'application/octet-stream', b64: String(r.result).split(',')[1] || ''}); };
      r.onerror = function () { reject(new Error('Could not read ' + file.name)); };
      r.readAsDataURL(file);
    });
  }

  async function viewFile(id, url) {
    if (!id) { toast('This file is still being sent. Try again in a moment.'); return; }
    try {
      var f = await api('file', {id: id});
      f.name = String(f.name || '').replace(/^\w+ /, '');   // stored as "<item id> <file name>"
      if (f.tooBig) { sheet('<h3>' + esc(f.name) + '</h3><p>This file is large. Open it in Google Drive.</p>' + (f.url ? '<a class="btn gold" href="' + esc(f.url) + '" target="_blank" rel="noopener">Open in Drive</a>' : '')); return; }
      var bin = atob(f.b64), arr = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      var u = URL.createObjectURL(new Blob([arr], {type: f.mime}));
      sheet('<h3 style="word-break:break-all">' + esc(f.name) + '</h3>' +
        (/^image/.test(f.mime) ? '<img class="preview-img" src="' + u + '" alt="">' : /^audio/.test(f.mime) ? '<audio controls src="' + u + '" style="width:100%"></audio>' : /^video/.test(f.mime) ? '<video controls src="' + u + '" style="width:100%"></video>' : '') +
        '<div class="btn-row" style="margin-top:12px"><a class="btn ghost" href="' + u + '" target="_blank" rel="noopener" download="' + esc(f.name) + '">Open / download</a>' +
        (isGM() && (f.url || url) ? '<a class="btn ghost" href="' + esc(f.url || url) + '" target="_blank" rel="noopener">Open in Drive</a>' : '') + '</div>');
    } catch (e) { showErr(e); }
  }

  /* ---------- activity (A O P F C) ---------- */
  function activityView(a) {
    var rows = (st.data.activity || []).filter(function (r) { return r.agentId === a.id; }).sort(function (x, y) { return x.wk - y.wk; });
    var T = {a: 0, o: 0, p: 0, f: 0, c: 0, anp: 0};
    rows.forEach(function (r) { Object.keys(T).forEach(function (k) { T[k] += +r[k] || 0; }); });
    function ratio(n, d) { return d ? Math.round(n * 100 / d) : null; }
    var oa = ratio(T.o, T.a), po = ratio(T.p, T.o), fp = ratio(T.f, T.p), cp = ratio(T.c, T.p);
    function r(label, v, good, hint) { return '<div class="ratio ' + (v == null ? '' : good(v) ? 'good' : 'low') + '"><b>' + (v == null ? '—' : v + '%') + '</b><span>' + label + '<br>' + hint + '</span></div>'; }
    var s = KS.summary(a, syl(), st.data.progress, today()), cur = s.week || 1;
    return '<div class="wrap">' +
      (mgr() ? '' : '<div class="panel"><b>Log this week</b><div class="note">A = approaches, O = appointments, P = presentations, F = follow-ups, C = closed cases</div>' +
        '<div>' +
        '<label style="display:block;font-size:12.5px;font-weight:600;color:var(--muted);margin:12px 0 5px">Week</label><select id="aw" style="width:100%;padding:10px;border:1px solid var(--line);border-radius:11px;font-size:16px">' +
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (w) { return '<option value="' + w + '"' + (w === cur ? ' selected' : '') + '>' + wkName(w) + '</option>'; }).join('') + '</select>' +
        '<div class="grid5" style="margin-top:10px">' + ['a', 'o', 'p', 'f', 'c'].map(function (k) { return '<label style="font-size:12px;font-weight:600;color:var(--muted)">' + k.toUpperCase() + '<input type="number" min="0" inputmode="numeric" id="act-' + k + '" style="width:100%;padding:10px;border:1px solid var(--line);border-radius:11px;font-size:16px"></label>'; }).join('') +
        '<label style="font-size:12px;font-weight:600;color:var(--muted)">ANP (RM)<input type="number" min="0" inputmode="numeric" id="act-anp" style="width:100%;padding:10px;border:1px solid var(--line);border-radius:11px;font-size:16px"></label></div>' +
        '<button class="btn gold" id="act-save" style="width:100%;margin-top:12px">Save week</button></div></div>') +
      '<div class="section-title">Weekly activity</div><div class="panel"><div class="tablewrap"><table class="act"><thead><tr><th>Week</th><th>A</th><th>O</th><th>P</th><th>F</th><th>C</th><th>ANP</th></tr></thead><tbody>' +
      (rows.length ? rows.map(function (x) { return '<tr><td>' + wkName(+x.wk) + '</td><td>' + x.a + '</td><td>' + x.o + '</td><td>' + x.p + '</td><td>' + x.f + '</td><td>' + x.c + '</td><td>' + (+x.anp).toLocaleString('en-MY') + '</td></tr>'; }).join('')
        : '<tr><td colspan="7" class="empty">No activity logged yet.</td></tr>') +
      '</tbody>' + (rows.length ? '<tfoot><tr><td>Total</td><td>' + T.a + '</td><td>' + T.o + '</td><td>' + T.p + '</td><td>' + T.f + '</td><td>' + T.c + '</td><td>RM ' + T.anp.toLocaleString('en-MY') + '</td></tr></tfoot>' : '') + '</table></div>' +
      '<div class="ratios">' + r('O/A', oa, function (v) { return v >= 60; }, 'target 60%+') + r('P/O', po, function (v) { return v >= 70; }, 'target 70%+') +
        r('F/P', fp, function (v) { return v < 50; }, 'target under 50%') + r('NOC/P', cp, function (v) { return v >= 10; }, 'target 10–20%') + '</div>' +
      '<p class="note" style="margin-top:10px">Ratio targets come from the MAE video benchmarks. Numbers are what the agent logs, not company records.</p></div></div>';
  }
  function bindActivity(a) {
    var sel = document.getElementById('aw'); if (!sel) return;
    function fill() {
      var r = (st.data.activity || []).filter(function (x) { return x.agentId === a.id && +x.wk === +sel.value; })[0] || {};
      ['a', 'o', 'p', 'f', 'c', 'anp'].forEach(function (k) { document.getElementById('act-' + k).value = r[k] != null && r[k] !== '' ? r[k] : ''; });
    }
    sel.onchange = fill; fill();
    document.getElementById('act-save').onclick = async function () {
      var q = {wk: +sel.value}, bad = false;
      ['a', 'o', 'p', 'f', 'c', 'anp'].forEach(function (k) { var v = document.getElementById('act-' + k).value; if (v !== '' && (+v < 0 || isNaN(+v))) bad = true; q[k] = v === '' ? 0 : +v; });
      if (bad) { toast('Numbers only, no negatives.', true); return; }
      if (document.activeElement) document.activeElement.blur();
      function put(r) { st.data.activity = (st.data.activity || []).filter(function (x) { return !(x.agentId === a.id && +x.wk === q.wk); }).concat([r]); }
      instant(function () { put(Object.assign({agentId: a.id}, q)); }, 'activity', q, 'Week saved', {done: function (r) { put(r.activity); }});
    };
  }

  /* ---------- leader: agents ---------- */
  // ids below `rootId` in the team tree (client copy of the server rule, to keep the introducer list loop-free)
  function downline(rootId) {
    var out = {}, q = [rootId];
    while (q.length) { var id = q.shift(); agents().forEach(function (x) { if (x.introducer === id && !out[x.id] && x.id !== rootId) { out[x.id] = 1; q.push(x.id); } }); }
    return out;
  }

  async function editAgent(id) {
    if (st.saved) await refresh(true);   // the copy kept on the phone has no sign-in codes
    if (id && !agentById(id)) return;
    var a = id ? agentById(id) : null, appUrl = (st.data.settings && st.data.settings.appUrl) || location.href.split('?')[0].split('#')[0];
    var gm = isGM(), below = a ? downline(a.id) : {};
    var isOwner = gm && a && a.id === ownerIdC();
    var introOpts = gm ? agents().filter(function (x) { return (!a || (x.id !== a.id && !below[x.id])) && x.active && x.id !== ownerIdC(); }) : [];
    var html = '<h3>' + (a ? 'Edit ' + esc(a.name) : gm ? 'Add an account' : 'Add your new agent') + '</h3>' +
      (!gm && !a ? '<p class="note">They become your recruit: you and the GM both follow their 90 days.</p>' : '') +
      '<label class="f">Name</label><input type="text" id="e-name" value="' + esc(a ? a.name : '') + '" placeholder="Name as the team calls them">' +
      (gm ? '<label class="f">Account type</label><select id="e-kind"><option value="">New agent: does the 90 days</option><option value="introducer"' + (a && a.kind === 'introducer' ? ' selected' : '') + '>Existing agent: no 90 days training board</option></select>' +
        '<label class="f">Introduced by</label><select id="e-intro"><option value="">Me (GM) directly</option>' + introOpts.map(function (x) { return '<option value="' + esc(x.id) + '"' + (a && a.introducer === x.id ? ' selected' : '') + '>' + esc(x.name) + (x.kind === 'introducer' ? ' (introducer)' : '') + '</option>'; }).join('') + '</select>' : '') +
      '<div id="e-startwrap"' + (a && a.kind === 'introducer' ? ' class="hidden"' : '') + '><label class="f">Start date (day 1 of the 90 days)</label><input type="date" id="e-start" value="' + esc(a ? a.start : today()) + '"></div>' +
      '<label class="f">Email (for reminder emails)</label><input type="email" id="e-email" value="' + esc(a ? a.email : '') + '" placeholder="optional">' +
      '<label class="f">Phone (for WhatsApp invite)</label><input type="tel" id="e-phone" value="' + esc(a ? a.phone : '') + '" placeholder="optional, e.g. 60123456789">' +
      (gm ? '<label class="f">Leader note (only you see this)</label><input type="text" id="e-note" value="' + esc(a ? a.note : '') + '">' : '') +
      (isOwner ? '<div class="panel" style="margin-top:12px;background:var(--amber-bg)"><b>⭐ This is your GM login.</b><div class="note">Sign in with the name <b>' + esc(a.name) + '</b> and your 6-digit PIN to get the full GM view. Your leader code also still works.</div>' +
          '<div class="btn-row" style="margin-top:8px"><button class="btn ghost small" id="e-ownerpin">Change my GM PIN</button><button class="btn ghost small" id="e-unowner">Stop using as GM login</button></div></div>' :
       a ? '<label class="f">Sign-in</label><div class="note" style="margin-bottom:6px">' + (a.hasPin ? '✅ Signs in with name + PIN.' : '⚠️ No PIN yet: signs in with this code, then sets a PIN in ☰ menu.') +
          (a.hasPin ? ' <button class="btn ghost small" id="e-resetpin">Reset PIN</button>' : '') + '</div>' +
          (gm ? '<button class="btn ghost small" id="e-makeowner" style="margin-bottom:8px">⭐ This is me: use as my GM login</button>' : '') : '') +

      (a && !isOwner ? '<label class="f">Sign-in code (works any time)</label><div class="codebox">' + esc(a.code) + '</div>' +
        '<div class="btn-row"><button class="btn ghost small" id="e-copy">Copy invite message</button>' + (a.phone ? '<a class="btn ghost small" id="e-wa" target="_blank" rel="noopener">WhatsApp invite</a>' : '') + '<button class="btn ghost small" id="e-newcode">New code</button></div>' : '') +
      '<div class="actions"><div class="btn-row"><button class="btn gold" id="e-save">' + (a ? 'Save changes' : gm ? 'Add' : 'Add agent') + '</button></div>' +
      (a && gm && a.kind !== 'introducer' ? '<button class="btn ghost small" id="e-grad" style="margin-top:8px;width:100%">🎓 Graduation' + (a.grad ? ': ' + (a.grad === 'yes' ? 'Graduated' : 'Not graduated') : '…') + '</button>' : '') +
      (a && gm && !isOwner ? '<div class="btn-row" style="margin-top:8px"><button class="btn ghost small" id="e-arch">' + (a.active ? 'Archive (keep records)' : 'Reactivate') + '</button><button class="btn ghost small" id="e-del" style="color:var(--red)">Delete agent…</button></div>' : '') + '</div>';

    sheet(html, function (el, close) {
      function v(k) { var f = el.querySelector('#e-' + k); return f ? f.value.trim() : ''; }
      var ek = el.querySelector('#e-kind'); if (ek) ek.onchange = function () { el.querySelector('#e-startwrap').classList.toggle('hidden', ek.value === 'introducer'); };
      function invite(ag) { if (ag.kind === 'introducer') return 'Hi ' + ag.name + ', here is your REDEFINE Meeting App login. Add the new agents you introduce and follow their 90 days with me. 🎯\n\nOpen: ' + appUrl + '\nYour sign-in code: ' + ag.code + '\n\nTip: add it to your home screen so it opens like an app.';
        return 'Hi ' + ag.name + ', welcome to the REDEFINE Meeting App! Your 90 Days Kick Start starts here. 🎯\n\nOpen: ' + appUrl + '\nYour sign-in code: ' + ag.code + '\n\nTip: add it to your home screen so it opens like an app. Your syllabus, homework and progress are all inside.'; }
      if (a) {
        if (el.querySelector('#e-copy')) el.querySelector('#e-copy').onclick = function () { copy(invite(a)); };
        var wa = el.querySelector('#e-wa'); if (wa) wa.href = 'https://wa.me/' + a.phone.replace(/\D/g, '') + '?text=' + encodeURIComponent(invite(a));
        if (el.querySelector('#e-newcode')) el.querySelector('#e-newcode').onclick = async function () {
          if (!(await confirmBox('Give ' + a.name + ' a new code?', 'The old code stops working straight away. You will need to send them the new one.', 'Make new code', true))) return;
          try { var nc = await api('updateAgent', {id: a.id, newCode: true}); close(); saveSeq++; putAgent(nc.agent); editAgent(a.id); toast('New code made'); } catch (e) { showErr(e); }
        };
        var mo = el.querySelector('#e-makeowner'); if (mo) mo.onclick = function () { close(); ownerSheet(a, false); };
        var op = el.querySelector('#e-ownerpin'); if (op) op.onclick = function () { close(); ownerSheet(a, true); };
        var uo = el.querySelector('#e-unowner');
        if (uo) uo.onclick = async function () {
          if (!(await confirmBox('Stop using ' + a.name + ' as your GM login?', 'Signing in with this name + PIN will then open a normal introducer account. Your leader code still gives the full GM view.', 'Stop using', true))) return;
          try { await api('setOwner', {id: ''}); close(); toast('Done. Use your leader code to sign in as GM.'); refresh(); } catch (e) { showErr(e); }
        };
        var rp = el.querySelector('#e-resetpin');
        if (rp) rp.onclick = async function () {
          if (!(await confirmBox('Reset ' + a.name + '\'s PIN?', 'Their PIN stops working. They sign in once with their code (shown here, or send the invite again), then choose a new PIN from the ☰ menu.', 'Reset PIN', true))) return;
          try { var np = await api('updateAgent', {id: a.id, resetPin: true}); close(); saveSeq++; putAgent(np.agent); editAgent(a.id); toast('PIN reset. Send them their code.'); } catch (e) { showErr(e); }
        };
        var eg = el.querySelector('#e-grad'); if (eg) eg.onclick = function () { close(); gradSheet(a.id); };
        if (el.querySelector('#e-arch')) el.querySelector('#e-arch').onclick = async function () {
          var on = !a.active;
          if (!(await confirmBox(on ? 'Reactivate ' + a.name + '?' : 'Archive ' + a.name + '?', on ? 'They can sign in again and get reminders.' : 'They can no longer sign in and get no reminders. All records and files are kept, and you can reactivate later.', on ? 'Reactivate' : 'Archive', !on))) return;
          close(); instant(function () { putAgent({id: a.id, active: on}); }, 'updateAgent', {id: a.id, active: on}, on ? 'Reactivated' : 'Archived', {done: function (r) { putAgent(r.agent); }});
        };
        if (el.querySelector('#e-del')) el.querySelector('#e-del').onclick = async function () {
          var typed = await confirmBox('Delete ' + a.name + '?', 'This removes their progress, activity and homework records from the app, and moves their uploaded files to Google Drive trash (recoverable for 30 days). <b>Archive</b> is usually better.', 'Delete for good', true, a.name);
          if (!typed) return;
          close(); st.screen = 'team';
          instant(function () { st.data.agents = agents().filter(function (x) { return x.id !== a.id; }); }, 'deleteAgent', {id: a.id, confirmName: typed}, 'Deleted', {refresh: true});
        };
      }
      el.querySelector('#e-save').onclick = async function () {
        var q = {name: v('name'), start: v('start'), email: v('email'), phone: v('phone')};
        if (gm) { q.note = v('note'); q.kind = v('kind'); q.introducer = v('intro'); }
        if (!q.name) { toast('Name is required.', true); return; }
        if (q.kind !== 'introducer' && !q.start && !(await confirmBox('No start date?', 'Without a start date the app cannot set due dates or send reminders for this agent. You can add it later.', 'Save without date'))) return;
        if (a && a.start && q.start !== a.start && !(await confirmBox('Change start date?', 'All due dates for ' + esc(a.name) + ' move from day 1 = <b>' + fmt(a.start) + '</b> to <b>' + fmt(q.start) + '</b>. Use this if training was delayed.', 'Change dates'))) return;
        try {
          if (a) { close(); instant(function () { var x = Object.assign({id: a.id}, q); if (!gm) delete x.introducer; putAgent(x); }, 'updateAgent', Object.assign({id: a.id}, q), 'Saved', {done: function (r) { putAgent(r.agent); }}); }
          else {
            var r = await api('addAgent', q); close(); saveSeq++; putAgent(r.agent); rerender(); refresh();
            sheet('<h3>' + esc(r.agent.name) + ' is added</h3><p>Send them this sign-in code. You can see it again any time under Edit agent.</p><div class="codebox">' + esc(r.agent.code) + '</div>' +
              '<div class="btn-row"><button class="btn gold" id="cp">Copy invite message</button>' + (r.agent.phone ? '<a class="btn ghost" target="_blank" rel="noopener" href="https://wa.me/' + esc(r.agent.phone.replace(/\D/g, '')) + '?text=' + encodeURIComponent(invite(r.agent)) + '">WhatsApp invite</a>' : '') + '</div>',
              function (el2) { el2.querySelector('#cp').onclick = function () { copy(invite(r.agent)); }; });
          }
        } catch (e) { showErr(e); }
      };
    });
  }
  function copy(text) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { toast('Copied. Paste it into WhatsApp.'); }, function () {
      sheet('<h3>Copy this message</h3><textarea style="width:100%;min-height:160px">' + esc(text) + '</textarea>');
    });
  }

  /* ---------- leader: reminders, settings, history ---------- */
  async function reminders() {
    var r; try { r = await api('previewReminders'); } catch (e) { showErr(e); return; }
    var set = st.data.settings || {};
    sheet('<h3>Email reminders</h3><p class="note">These are the emails that would go out right now. Nothing is sent until you tap Send.' +
      (set.emailAlerts === 'on' ? ' Daily 8am emails are <b>on</b>.' : ' Daily 8am emails are <b>off</b> (turn on in Settings).') + '</p>' +
      (st.demo ? '<p class="note"><b>Sample mode:</b> emails go to a pretend outbox, not to real people.</p>' : '') +
      (r.emails.length ? r.emails.map(function (m) { return '<div class="mail"><b>To:</b> ' + esc(m.who) + ' &lt;' + esc(m.to) + '&gt;<br><b>' + esc(m.subject) + '</b><pre>' + esc(m.body) + '</pre></div>'; }).join('')
        : '<div class="empty">Nothing to send. ' + (set.leaderEmail ? '' : 'Add your email in Settings to get the leader digest.') + '</div>') +
      (r.emails.length ? '<div class="actions"><button class="btn gold" id="send" style="width:100%">Send ' + r.emails.length + ' email' + (r.emails.length > 1 ? 's' : '') + '</button></div>' : ''),
      function (el, close) {
        var b = el.querySelector('#send'); if (!b) return;
        b.onclick = async function () {
          if (!(await confirmBox('Send ' + r.emails.length + ' email(s) now?', 'To: ' + esc(r.emails.map(function (m) { return m.who; }).join(', ')), 'Send now'))) return;
          try { var x = await api('sendReminders', {confirm: true}); close(); toast(x.sent + ' email(s) ' + (st.demo ? 'put in the sample outbox' : 'sent')); refresh(); } catch (e) { showErr(e); }
        };
      });
  }

  async function settings() {
    if (st.saved) await refresh(true);   // the copy kept on the phone has no team code
    var s = st.data.settings || {};
    sheet('<h3>Settings</h3>' +
      '<label class="f">Your name (shown to agents)</label><input type="text" id="s-name" value="' + esc(s.leaderName || '') + '">' +
      '<label class="f">Your email (for the daily leader digest)</label><input type="email" id="s-email" value="' + esc(s.leaderEmail || '') + '">' +
      '<label class="f">App link (used in invites and emails)</label><input type="text" id="s-url" value="' + esc(s.appUrl || location.href.split('?')[0].split('#')[0]) + '">' +
      '<label class="f">Team code for self sign-up</label><input type="text" id="s-team" value="' + esc(s.teamCode || '') + '" autocapitalize="none" spellcheck="false" placeholder="e.g. Redefine2026 (6+ letters/numbers)">' +
      '<div class="note">Agents use it once to create their own account (name + PIN). Share it in your team WhatsApp group. Leave empty to turn self sign-up off; change it if it leaks.</div>' +
      '<label class="f">Team words for mini mini (helps it hear names and terms right)</label><textarea id="s-words" rows="3" spellcheck="false" style="min-height:76px" placeholder="e.g. Isabel, Jun Hui, 三访, 定联, 陪访">' + esc(s.words || '') + '</textarea>' +
      '<div class="note">Names, plan names and your own phrases, separated by commas. Up to 30. Agents’ names are added by themselves, so list only what mini mini keeps getting wrong. Used for meetings recorded from now on.</div>' +
      '<div class="switch"><div><b>Daily 8am email reminders</b><div class="note">One digest to you, and one to each agent who has something due, overdue or to redo.</div></div><input type="checkbox" id="s-alerts" style="width:24px;height:24px"' + (s.emailAlerts === 'on' ? ' checked' : '') + '></div>' +
      '<div class="actions"><button class="btn gold" id="s-save" style="width:100%">Save settings</button></div>', function (el, close) {
      el.querySelector('#s-save').onclick = async function () {
        var on = el.querySelector('#s-alerts').checked ? 'on' : 'off';
        if (on === 'on' && s.emailAlerts !== 'on' && !(await confirmBox('Turn on daily emails?', 'Every morning at 8am the app will email you and each agent who has something due. You can preview them any time under Email reminders.', 'Turn on'))) return;
        var q = {leaderName: el.querySelector('#s-name').value, leaderEmail: el.querySelector('#s-email').value.trim(), appUrl: el.querySelector('#s-url').value, teamCode: el.querySelector('#s-team').value.trim(), words: el.querySelector('#s-words').value, emailAlerts: on};
        if (q.leaderEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(q.leaderEmail)) { toast(ERR.bad_email, true); return; }
        if (q.teamCode && (q.teamCode.length < 6 || /\s/.test(q.teamCode))) { toast(ERR.team_code_short, true); return; }
        close(); instant(function () { st.data.settings = Object.assign({}, st.data.settings, q); }, 'settings', q, 'Settings saved', {done: function (r) { st.data.settings = r.settings; }});
      };
    });
  }

  function goHistory() {
    if (st.screen !== 'history') refresh();
    st.screen = 'history';
    var names = {}; agents().forEach(function (a) { names[a.id] = a.name; });
    var log = st.data.log || [];
    $app.innerHTML = topBar('History', 'Last 60 actions', '<button class="icon" id="back">←</button>', '') +
      '<div class="wrap"><div class="panel hist">' + (log.length ? log.map(function (l) {
        var it = l.itemId && item(l.itemId);
        return '<div><time>' + fmtTime(l.at) + ' · ' + esc(l.by) + '</time>' + esc(l.action) + (l.agentId ? ' · <b>' + esc(names[l.agentId] || l.agentId) + '</b>' : '') + (it ? ' · ' + esc(it.title) : '') + (l.detail ? ' <span class="note">(' + esc(l.detail) + ')</span>' : '') + '</div>';
      }).join('') : '<div class="empty">No history yet.</div>') + '</div></div>';
    document.getElementById('back').onclick = function () { motion('back', goTeam); };
  }

  /* ---------- leader: syllabus editing (agents never see these) ---------- */
  function closeAllSheets() { document.querySelectorAll('.scrim').forEach(function (s) { s.remove(); }); document.body.style.overflow = ''; }

  function syllabusEditor() {
    if (!isGM()) return;
    var names = {}; agents().forEach(function (a) { names[a.id] = a.name; });
    var removed = (st.data && st.data.removedItems) || [];
    var kTag = function (it) { return '<span class="k ' + it.kind + '" style="font:700 9.5px var(--font);text-transform:uppercase;padding:2px 6px;border-radius:6px;flex:none">' + KIND[it.kind] + '</span>'; };
    sheet('<h3>Edit syllabus</h3><p class="note">Changes show on every agent\'s board straight away. Agents can only add notes and files; they cannot change cards. Tap a card to edit it.</p>' +
      ALL_WEEKS.map(function (w) {
        var its = syl().filter(function (it) { return it.wk === w; });
        return '<div class="section-title" style="margin:18px 0 6px">' + esc(wkName(w)) + ' <button class="btn ghost small" data-add="' + w + '">＋ Add</button></div>' +
          (its.length ? its.map(function (it) {
            return '<div class="check" data-edit="' + esc(it.id) + '" style="cursor:pointer">' + kTag(it) + '<span style="flex:1">' + esc(it.title) +
              (it.agentId ? ' <span class="note">· only ' + esc(names[it.agentId] || 'one agent') + '</span>' : '') + '</span><span class="note">day ' + it.due + ' ›</span></div>';
          }).join('') : '<div class="note">No cards.</div>');
      }).join('') +
      (removed.length ? '<div class="section-title" style="margin:22px 0 6px">Removed cards</div>' + removed.map(function (it) {
        return '<div class="check">' + kTag(it) + '<span style="flex:1;text-decoration:line-through;color:var(--muted)">' + esc(it.title) + '</span><button class="btn ghost small" data-restore="' + esc(it.id) + '">Restore</button></div>';
      }).join('') : ''),
      function (el, close) {
        el.querySelectorAll('[data-add]').forEach(function (b) { b.onclick = function () { close(); editCard(null, {wk: +b.dataset.add, back: true}); }; });
        el.querySelectorAll('[data-edit]').forEach(function (b) { b.onclick = function () { close(); editCard(b.dataset.edit, {back: true}); }; });
        el.querySelectorAll('[data-restore]').forEach(function (b) {
          b.onclick = async function () {
            var id = b.dataset.restore; close();
            instant(function () { var x = (st.data.removedItems || []).filter(function (i) { return i.id === id; })[0]; st.data.removedItems = st.data.removedItems.filter(function (i) { return i.id !== id; }); if (x) st.data.syllabus.push(x); }, 'restoreItem', {id: id}, 'Card restored', {refresh: true});
            syllabusEditor();
          };
        });
      });
  }

  // id = card to edit, or null to add one. opts: wk (new card's week), forAgent (agent whose board we came from), back (return to the syllabus list)
  function editCard(id, opts) {
    if (!isGM()) return;
    opts = opts || {};
    var it = id ? item(id) : null;
    if (id && !it) { toast(ERR.unknown_item, true); return; }
    var wk = it ? it.wk : (opts.wk != null ? opts.wk : 1), act = agents().filter(function (a) { return a.active; });
    var scope = it ? (it.agentId || '') : '';
    var linksText = it && it.links ? it.links.map(function (l) { return l.t + ' | ' + l.u; }).join('\n') : '';
    var html = '<h3>' + (it ? 'Edit card' : 'Add a card') + '</h3>' +
      (it && it.builtin && !it.edited ? '<p class="note">From the original Trello syllabus. Your changes replace it for everyone it applies to.</p>' : '') +
      '<label class="f">Title</label><input type="text" id="c-title" maxlength="120" value="' + esc(it ? it.title : '') + '" placeholder="e.g. Role Play Closing">' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><div><label class="f">Type</label><select id="c-kind">' +
        ['training', 'homework', 'task', 'award'].map(function (k) { return '<option value="' + k + '"' + ((it ? it.kind : 'homework') === k ? ' selected' : '') + '>' + KIND[k] + '</option>'; }).join('') + '</select></div>' +
      '<div><label class="f">Week</label><select id="c-wk">' + ALL_WEEKS.map(function (w) { return '<option value="' + w + '"' + (w === wk ? ' selected' : '') + '>' + esc(wkName(w)) + '</option>'; }).join('') + '</select></div></div>' +
      '<label class="f">Due on day (counted from the agent\'s start date)</label><input type="number" id="c-due" min="1" max="365" inputmode="numeric" value="' + (it ? it.due : '') + '" placeholder="Leave empty for the week\'s usual day (' + defaultDue(wk) + ')">' +
      '<label class="f">Instructions</label><textarea id="c-desc" maxlength="2000" placeholder="What should the agent do or learn?">' + esc(it ? it.desc || '' : '') + '</textarea>' +
      '<label class="f">Checklist (one step per line, optional)</label><textarea id="c-checks" style="min-height:80px" placeholder="Prospect 1&#10;Prospect 2">' + esc(it && it.checks ? it.checks.join('\n') : '') + '</textarea>' +
      '<label class="f">Learning links (one per line: Title | https://…)</label><textarea id="c-links" style="min-height:70px" placeholder="Objection Handling | https://sites.google.com/...">' + esc(linksText) + '</textarea>' +
      '<label class="check" style="border:0"><input type="checkbox" id="c-summary"' + (it && it.summary ? ' checked' : '') + '> Agent must write a summary in their own words</label>' +
      '<label class="f">Show this card to</label><select id="c-scope"><option value="">All agents</option>' +
        act.map(function (a) { return '<option value="' + esc(a.id) + '"' + (scope === a.id ? ' selected' : '') + '>Only ' + esc(a.name) + '</option>'; }).join('') + '</select>' +
      (it ? '<div class="btn-row" style="margin-top:12px"><button class="btn ghost small" id="c-up">↑ Move up</button><button class="btn ghost small" id="c-down">↓ Move down</button></div>' : '') +
      '<div class="actions"><div class="btn-row"><button class="btn gold" id="c-save">' + (it ? 'Save card' : 'Add card') + '</button></div>' +
      (it ? '<button class="btn ghost small" id="c-remove" style="margin-top:8px;width:100%;color:var(--red)">Remove card…</button>' : '') + '</div>';

    sheet(html, function (el, close) {
      var v = function (k) { return el.querySelector('#c-' + k).value; };
      el.querySelector('#c-wk').onchange = function () { el.querySelector('#c-due').placeholder = 'Leave empty for the week\'s usual day (' + defaultDue(+v('wk')) + ')'; };
      function go(change, op, body, msg) { closeAllSheets(); instant(change, op, body, msg, {refresh: true}); if (opts.back) syllabusEditor(); }
      function shift(dir) {   // swap with the neighbour in the same week
        var l = st.data.syllabus, wkl = l.filter(function (x) { return x.wk === it.wk; }), o = wkl[wkl.map(function (x) { return x.id; }).indexOf(it.id) + dir]; if (!o) return;
        var i = l.findIndex(function (x) { return x.id === it.id; }), j = l.indexOf(o); var t = l[i]; l[i] = l[j]; l[j] = t;
      }
      function bind(sel, fn) { var b = el.querySelector(sel); if (b) b.onclick = fn; }
      bind('#c-up', function () { go(function () { shift(-1); }, 'moveItem', {id: it.id, dir: -1}, 'Moved up'); });
      bind('#c-down', function () { go(function () { shift(1); }, 'moveItem', {id: it.id, dir: 1}, 'Moved down'); });
      bind('#c-remove', async function () {
        if (!(await confirmBox('Remove "' + it.title + '"?', 'It disappears from ' + (it.agentId ? 'that agent\'s board' : 'every agent\'s board') + '. Any notes, files and approvals already saved on it are kept, and you can restore it from Edit syllabus.', 'Remove card', true))) return;
        go(function () { st.data.syllabus = st.data.syllabus.filter(function (x) { return x.id !== it.id; }); st.data.removedItems = (st.data.removedItems || []).concat([it]); }, 'removeItem', {id: it.id}, 'Card removed');
      });
      bind('#c-save', async function () {
        var title = v('title').trim(), due = v('due').trim(), links = [], bad = '';
        v('links').split('\n').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (line) {
          var parts = line.split('|'), u = parts.length > 1 ? parts.slice(1).join('|').trim() : parts[0].trim(), t = parts.length > 1 ? parts[0].trim() : '';
          if (!/^https?:\/\/\S+$/i.test(u)) bad = line; else links.push({t: t || 'Link', u: u});
        });
        if (!title) { toast(ERR.title_required, true); return; }
        if (due && !(+due >= 1 && +due <= 365)) { toast(ERR.bad_due, true); return; }
        if (bad) { toast('This link line is not a web address: ' + bad, true); return; }
        var q = {id: it ? it.id : '', title: title, kind: v('kind'), wk: +v('wk'), due: due, desc: v('desc'),
          checks: v('checks').split('\n').map(function (s) { return s.trim(); }).filter(Boolean), links: links,
          summary: el.querySelector('#c-summary').checked, agentId: v('scope')};
        if (it && !q.agentId) {
          var who = act.length + ' active agent' + (act.length === 1 ? '' : 's');
          var dueNote = (+due || defaultDue(q.wk)) !== it.due || q.wk !== it.wk ? ' Its due date moves for everyone.' : '';
          if (!(await confirmBox('Save changes to this card?', 'This updates the card on the board of all ' + who + '.' + dueNote + ' Work already saved on it is kept.', 'Save for everyone'))) return;
        }
        if (!it) { try { await api('saveItem', {item: q}); closeAllSheets(); toast('Card added'); saveSeq++; await refresh(); if (opts.back) syllabusEditor(); } catch (e) { showErr(e); } return; }   // a new card needs its number from the server
        go(function () { st.data.syllabus = st.data.syllabus.map(function (x) { return x.id === it.id ? Object.assign({}, x, q, {due: due ? +due : defaultDue(q.wk), links: q.links.length ? q.links : undefined, checks: q.checks.length ? q.checks : undefined, edited: true}) : x; }); }, 'saveItem', {item: q}, 'Card saved');
      });
    });
  }

  /* ---------- start ---------- */
  function home() { if (isGM() || st.view === 'team') goTeam(); else goAgent(st.me.id); }
  window.APP = {api: api, sheet: sheet, confirmBox: confirmBox, toast: toast, esc: esc, fmtTime: fmtTime, topBar: topBar, showErr: showErr, saving: saving, isGM: isGM, home: function () { motion('back', home); }, ERR: ERR, st: st};
  MINI.init(window.APP);
  var saved = ls('ks_code');
  if (saved) signIn(saved, ls('ks_demo') === '1', true); else renderLogin();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    // a new version arrived while the app was just opening: switch to it at once, unless something is open or being done
    var had = !!navigator.serviceWorker.controller, opened = Date.now();
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (had && Date.now() - opened < 15000 && !MINI.busy() && !pendingSaves && !document.querySelector('.scrim') && (st.screen === 'team' || st.screen === 'agent')) location.reload();
      had = true;
    });
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
})();
