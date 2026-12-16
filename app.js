/* Routine – Bài test tuyển dụng (Frontend, GitHub Pages) */
(function () {
  'use strict';
  // Chống nhúng trang vào iframe của site khác (clickjacking) – GitHub Pages không đặt được header X-Frame-Options
  if (window.top !== window.self) { document.documentElement.style.display = 'none'; try { window.top.location = window.self.location.href; } catch (e) {} return; }

  const CFG = window.APP_CONFIG || {};
  const $ = (s, el) => (el || document).querySelector(s);
  const ERR = {
    INVALID_CREDENTIALS: 'Sai tên đăng nhập hoặc mật khẩu.',
    ACCOUNT_LOCKED: 'Tài khoản đã bị khoá. Vui lòng liên hệ bộ phận tuyển dụng.',
    TEMP_LOCKED: 'Nhập sai mật khẩu quá nhiều lần. Vui lòng thử lại sau 15 phút hoặc liên hệ bộ phận tuyển dụng.',
    NOT_OPEN_YET: 'Bài test chưa đến giờ mở.',
    WINDOW_CLOSED: 'Đã hết thời hạn làm bài test.',
    NO_TEST_ASSIGNED: 'Tài khoản chưa được cấp bài test.',
    SESSION_EXPIRED: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
    ALREADY_SUBMITTED: 'Bài đã được nộp.',
    NOT_STARTED: 'Bài test chưa bắt đầu.',
    ACCOUNT_DISABLED: 'Tài khoản đã bị vô hiệu hoá. Vui lòng liên hệ bộ phận tuyển dụng.',
    FORBIDDEN_TEST: 'Bạn không được cấp bài test này.',
    FORBIDDEN_QUESTION: 'Câu hỏi không thuộc bài test.',
    FILE_TYPE_NOT_ALLOWED: 'Định dạng file không được phép.',
    FILE_TOO_LARGE: 'File vượt dung lượng cho phép.',
    QUOTA_EXCEEDED: 'Đã vượt tổng dung lượng file được phép nộp. Hãy xoá bớt file hoặc nén nhỏ lại.',
    TOO_MANY_FILES: 'Đã đủ số file cho phép ở câu này.',
    ATTACHMENT_NOT_ALLOWED: 'Câu này không cho đính kèm file.',
    ANSWER_TOO_LONG: 'Câu trả lời quá dài.',
    NETWORK: 'Không kết nối được máy chủ. Kiểm tra mạng và thử lại.',
    SERVER_ERROR: 'Máy chủ gặp lỗi. Vui lòng thử lại.',
    BUSY: 'Máy chủ đang bận, hệ thống sẽ tự thử lại.'
  };
  const errText = (code) => ERR[code] || ('Có lỗi xảy ra (' + code + ').');

  const S = {
    token: null, testId: null, data: null, current: 0, offset: 0, timerId: null, warned: false,
    answers: {},      // qid -> {answer, attachments}
    editors: {},      // qid -> {kind, get(), el}
    pending: {},      // qid -> timeout id
    saveChain: Promise.resolve(), saving: 0, submitting: false
  };

  /* ---------------- storage (an toàn khi trình duyệt chặn) ---------------- */
  const store = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { sessionStorage.removeItem(k); } catch (e) {} }
  };

  /* ---------------- API ---------------- */
  async function api(action, payload) {
    let res;
    try {
      res = await fetch(CFG.API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // tránh CORS preflight với Apps Script
        body: JSON.stringify(Object.assign({ action: action, token: S.token, test_id: S.testId }, payload || {})),
        keepalive: !!S.unloading   // trang đang đóng → trình duyệt vẫn gửi nốt yêu cầu lưu
      });
    } catch (e) { return { ok: false, error: 'NETWORK' }; }
    let j;
    try { j = await res.json(); } catch (e) { return { ok: false, error: 'SERVER_ERROR' }; }
    if (!j.ok && ['SESSION_EXPIRED', 'ACCOUNT_LOCKED', 'ACCOUNT_DISABLED'].indexOf(j.error) >= 0 && action !== 'login') {
      resetSession(errText(j.error));
    }
    return j;
  }

  /* ---------------- views ---------------- */
  function show(id) {
    const boot = document.getElementById('boot'); if (boot) { boot.remove(); prefetchEditors(); }
    document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
    $('#view-' + id).classList.remove('hidden');
    document.body.classList.toggle('in-exam', id === 'exam');   // dùng cho chặn in
    window.scrollTo(0, 0);
  }
  function toast(msg, kind) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'toast ' + (kind || '');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 3500);
  }
  function modal(title, bodyHtml, okText, cancelText) {
    return new Promise(resolve => {
      $('#modal-title').textContent = title;
      $('#modal-body').innerHTML = bodyHtml;
      $('#modal-ok').textContent = okText || 'Đồng ý';
      $('#modal-cancel').textContent = cancelText || 'Huỷ';
      $('#modal-cancel').style.display = cancelText === null ? 'none' : '';
      $('#modal').classList.remove('hidden');
      const done = v => { $('#modal').classList.add('hidden'); $('#modal-ok').onclick = $('#modal-cancel').onclick = null; resolve(v); };
      $('#modal-ok').onclick = () => done(true);
      $('#modal-cancel').onclick = () => done(false);
    });
  }

  /* ---------------- mini markdown (cho context / prompt do admin nhập) ---------------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  function md(text) {
    const lines = String(text == null ? '' : text).replace(/\r/g, '').split('\n');
    let html = '', i = 0;
    while (i < lines.length) {
      if (/^\s*\|.*\|\s*$/.test(lines[i])) {
        const rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
        const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        const body = rows.filter(r => !/^\s*\|[\s\-:|]+\|\s*$/.test(r));
        html += '<div class="tbl"><table>' + body.map((r, k) =>
          '<tr>' + cells(r).map(c => k === 0 ? '<th>' + inline(c) + '</th>' : '<td>' + inline(c) + '</td>').join('') + '</tr>').join('') + '</table></div>';
      } else if (/^\s*[-•]\s+/.test(lines[i])) {
        let items = '';
        while (i < lines.length && /^\s*[-•]\s+/.test(lines[i])) items += '<li>' + inline(lines[i++].replace(/^\s*[-•]\s+/, '')) + '</li>';
        html += '<ul>' + items + '</ul>';
      } else if (lines[i].trim() === '') { i++; }
      else {
        const para = [];
        while (i < lines.length && lines[i].trim() !== '' && !/^\s*\|.*\|\s*$/.test(lines[i]) && !/^\s*[-•]\s+/.test(lines[i])) para.push(inline(lines[i++]));
        html += '<p>' + para.join('<br>') + '</p>';
      }
    }
    return html;
  }

  /* ---------------- login ---------------- */
  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('#login-btn');
    btn.disabled = true; btn.textContent = 'Đang đăng nhập…'; $('#login-error').textContent = '';
    const r = await api('login', { username: $('#login-user').value.trim(), password: $('#login-pass').value });
    btn.disabled = false; btn.textContent = 'Đăng nhập';
    if (!r.ok) {
      let msg = errText(r.error);
      if (r.error === 'NOT_OPEN_YET' && r.open_from) msg += ' Mở lúc ' + new Date(r.open_from).toLocaleString('vi-VN') + '.';
      $('#login-error').textContent = msg;
      return;
    }
    $('#login-pass').value = '';
    if (r.role === 'admin') {   // tài khoản quản trị → chuyển thẳng sang trang quản trị, mang theo thông tin phiên
      store.set('rt_admin_token', r.token);
      store.set('rt_admin_me', JSON.stringify(r.me));
      btn.disabled = true; btn.textContent = 'Đang vào trang quản trị…';
      location.replace('admin.html');
      return;
    }
    S.token = r.token; store.set('rt_token', r.token);
    loadList();
  });

  document.addEventListener('click', async e => {
    if (e.target.closest('[data-action="back"]')) { clearInterval(S.timerId); S.testId = null; return loadList(); }
    if (!e.target.closest('[data-action="logout"]')) return;
    await flushAll();
    await api('logout');
    resetSession();
  });

  function resetSession(msg) {
    Object.keys(S.pending || {}).forEach(k => clearTimeout(S.pending[k])); S.pending = {};
    S.token = null; S.testId = null; S.data = null; store.del('rt_token');
    clearInterval(S.timerId);
    show('login');
    if (msg) $('#login-error').textContent = msg;
  }

  /* ---------------- danh sách bài test trong nhóm ---------------- */
  const LEVEL = { 1: 'Cơ bản', 2: 'Nâng cao', 3: 'Chuyên sâu' };
  const STATUS_LABEL = { NEW: 'Chưa làm', IN_PROGRESS: 'Đang làm', SUBMITTED: 'Đã nộp' };
  const fmt = iso => iso ? new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '';

  async function loadList() {
    S.testId = null;
    const r = await api('myTests');
    if (!r.ok) { if (r.error !== 'SESSION_EXPIRED') resetSession(errText(r.error)); return; }
    $('#list-hello').textContent = 'Xin chào ' + (r.full_name || '');
    const w = r.window;
    $('#list-window').textContent = w.state === 'WINDOW_CLOSED' ? 'Đã hết hạn làm bài (' + fmt(w.open_until) + ').'
      : (w.open_until ? 'Hạn chót bắt đầu và nộp bài: ' + fmt(w.open_until) + '.' : '');
    try {   // bài đã nộp → xoá bản nháp còn sót trên máy
      const done = r.tests.filter(t => t.status === 'SUBMITTED').map(t => ':' + t.test_id + ':');
      Object.keys(localStorage).filter(k => k.indexOf('rt_draft:') === 0 && done.some(x => k.indexOf(x) > 0)).forEach(k => localStorage.removeItem(k));
    } catch (e) {}
    const host = $('#test-list');
    if (!r.tests.length) { host.innerHTML = '<p class="muted">Bạn chưa được cấp bài test nào.</p>'; show('list'); return; }
    host.innerHTML = r.tests.map(t => {
      const canStart = t.status === 'IN_PROGRESS' || (t.status === 'NEW' && w.state === 'OPEN');
      const label = t.status === 'IN_PROGRESS' ? 'Tiếp tục' : t.status === 'SUBMITTED' ? 'Đã nộp' : (w.state === 'OPEN' ? 'Vào bài' : 'Đã đóng');
      return '<div class="test-item"><div><div class="ti-name">' + esc(t.test_name) + '</div>' +
        '<div class="muted small">' + esc(t.duration_min) + ' phút · ' + esc(t.question_count) + ' câu · <span class="pill ' + t.status.toLowerCase() + '">' +
        STATUS_LABEL[t.status] + '</span>' + (t.status === 'SUBMITTED' ? ' lúc ' + fmt(t.submitted_at) : '') +
        (t.status === 'IN_PROGRESS' ? ' · hạn nộp ' + fmt(t.deadline_at) : '') + '</div></div>' +
        '<button class="btn ' + (canStart ? 'primary' : 'ghost') + '" data-test="' + esc(t.test_id) + '"' + (canStart ? '' : ' disabled') + '>' + label + '</button></div>';
    }).join('');
    host.querySelectorAll('[data-test]').forEach(b => b.onclick = () => { S.testId = b.dataset.test; loadTest(); });
    show('list');
  }

  /* ---------------- load + intro ---------------- */
  async function loadTest() {
    const r = await api('getTest');
    if (!r.ok) { if (r.error !== 'SESSION_EXPIRED') { toast(errText(r.error), 'err'); loadList(); } return; }
    route(r);
  }

  function route(r) {
    S.data = r;
    S.offset = new Date(r.server_time).getTime() - Date.now();
    if (r.status === 'SUBMITTED') { draft.clear(); $('#done-title').textContent = 'Đã nộp: ' + r.test.test_name; return show('done'); }
    if (r.status === 'IN_PROGRESS') {
      const slow = setTimeout(() => toast('Đang tải trình soạn thảo…'), 400);
      return loadEditors().then(() => { clearTimeout(slow); if (S.data === r) startExam(r); },
        () => { clearTimeout(slow); toast('Không tải được trình soạn thảo. Kiểm tra mạng rồi bấm lại.', 'err'); loadList(); });
    }
    $('#intro-hello').textContent = r.window && r.window.open_until ? 'Hạn chót: ' + fmt(r.window.open_until) : '';
    $('#start-btn').disabled = r.window && r.window.state !== 'OPEN';
    $('#intro-title').textContent = r.test.test_name;
    $('#intro-duration').textContent = r.test.duration_min + ' phút';
    $('#intro-count').textContent = r.test.question_count + ' câu';
    $('#intro-instructions').innerHTML = md(r.test.instructions);
    show('intro');
  }

  $('#start-btn').addEventListener('click', async () => {
    const ok = await modal('Bắt đầu làm bài?', '<p>Đồng hồ <b>' + esc(S.data.test.duration_min) +
      ' phút</b> sẽ bắt đầu chạy ngay và không dừng lại.</p>' +
      (S.data.window && S.data.window.open_until ? '<p class="muted">Nếu thời gian còn lại đến hạn chót ít hơn, bài sẽ tự nộp lúc ' + fmt(S.data.window.open_until) + '.</p>' : ''),
      'Bắt đầu', 'Để sau');
    if (!ok) return;
    const b = $('#start-btn'); b.disabled = true;
    const r = await api('start');
    b.disabled = false;
    if (!r.ok) return toast(errText(r.error), 'err');
    route(r);
  });

  /* ---------------- exam ---------------- */
  /* ---------------- tải trình soạn thảo theo nhu cầu ----------------
   * Màn hình đăng nhập chỉ cần app.js; Quill + CodeMirror (~200 KB) tải ngầm ngay sau khi form đã hiện,
   * nên khi ứng viên bấm vào bài thì thường đã sẵn sàng. */
  const VENDOR_V = { quill: '2.0.3', cm: '5.65.16' };
  let editorsP = null;
  function addCss(href) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l); }
  function addJs(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error(src)); document.head.appendChild(s); });
  }
  function loadEditors() {
    if (editorsP) return editorsP;
    if (window.Quill && window.CodeMirror) return Promise.resolve();   // đã có sẵn (vd. nhúng thẳng trong HTML)
    addCss('vendor/quill/quill.snow.css?v=' + VENDOR_V.quill);
    addCss('vendor/codemirror/codemirror.css?v=' + VENDOR_V.cm);
    addCss('vendor/codemirror/material-darker.css?v=' + VENDOR_V.cm);
    const cm = window.CodeMirror ? Promise.resolve() : addJs('vendor/codemirror/codemirror.js?v=' + VENDOR_V.cm);
    editorsP = Promise.all([
      window.Quill ? Promise.resolve() : addJs('vendor/quill/quill.js?v=' + VENDOR_V.quill),
      cm.then(() => Promise.all(['sql', 'javascript', 'python'].map(m => addJs('vendor/codemirror/mode/' + m + '.js?v=' + VENDOR_V.cm))))
    ]).catch(e => { editorsP = null; throw e; });
    return editorsP;
  }
  function prefetchEditors() {
    const go = () => loadEditors().catch(() => {});
    if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 1500 }); else setTimeout(go, 600);
  }

  function startExam(r) {
    S.answers = r.answers || {};
    S.editors = {};
    S.netErr = false;
    // Bản nháp trên máy: đoạn đã gõ nhưng chưa kịp lưu (đóng tab, mất mạng, hết phiên…)
    const local = draft.all();
    const restore = Object.keys(local).filter(qid => r.questions.some(q => q.question_id === qid) &&
      local[qid] !== ((S.answers[qid] || {}).answer || ''));
    Object.keys(local).forEach(qid => { if (restore.indexOf(qid) < 0) draft.drop(qid); });
    S.restore = {}; restore.forEach(qid => S.restore[qid] = local[qid]);
    $('#exam-title').textContent = r.test.test_name;
    const pane = $('#qpane'); pane.innerHTML = '';
    r.questions.forEach((q, i) => pane.appendChild(buildQuestion(q, i)));
    buildNav();
    goTo(0);
    show('exam');
    startTimer();
    if (restore.length) {
      restore.forEach(qid => queueSave(qid, 300));
      refreshNav();
      toast('Đã khôi phục ' + restore.length + ' câu trả lời chưa kịp lưu ở lần trước.', 'ok');
    }
    S.restore = {};
  }

  function buildNav() {
    const nav = $('#qnav');
    nav.innerHTML = '<button type="button" class="qnav-toggle" id="qnav-toggle" aria-expanded="false" aria-controls="qnav">' +
      '<span class="qt-ico" aria-hidden="true">☰</span><span>Câu <b id="qt-cur">1</b>/' + S.data.questions.length + '</span>' +
      '<span class="qt-done">Đã trả lời <b id="qt-done">0</b></span><span class="qt-caret" aria-hidden="true">▾</span></button>' +
      '<div class="nav-progress"><div class="np-row"><span>Đã trả lời</span><b id="np-count"></b></div><div class="np-bar"><i id="np-fill"></i></div></div>';
    $('#qnav-toggle').onclick = () => qnavOpen(!nav.classList.contains('open'));
    let lastSection = null;
    S.data.questions.forEach((q, i) => {
      if (q.section && q.section !== lastSection) {
        const h = document.createElement('div'); h.className = 'nav-sec'; h.textContent = q.section; nav.appendChild(h);
        lastSection = q.section;
      }
      const b = document.createElement('button');
      b.className = 'nav-item'; b.dataset.i = i;
      b.innerHTML = '<span class="n">' + (i + 1) + '</span><span class="t">' + esc(q.title || q.question_id) + '</span>';
      b.onclick = () => { goTo(i); qnavOpen(false); };
      nav.appendChild(b);
    });
    refreshNav();
  }

  /* Điện thoại: danh sách câu thu gọn thành 1 thanh, bấm để sổ xuống lưới số câu. */
  function qnavOpen(on) {
    const nav = $('#qnav'), t = $('#qnav-toggle'); if (!nav || !t) return;
    nav.classList.toggle('open', !!on); t.setAttribute('aria-expanded', on ? 'true' : 'false');
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') qnavOpen(false); });

  function isAnswered(q) {
    const a = S.answers[q.question_id] || {};
    const files = (a.attachments || []).length;
    if (q.type === 'file') return files > 0;
    const ed = S.editors[q.question_id];
    const v = ed ? ed.plain() : (a.answer || '');
    return String(v).trim().length > 0 || files > 0;
  }

  function refreshNav() {
    let done = 0;
    document.querySelectorAll('.nav-item').forEach(b => {
      const q = S.data.questions[+b.dataset.i];
      const a = isAnswered(q); if (a) done++;
      b.classList.toggle('done', a);
      b.classList.toggle('active', +b.dataset.i === S.current);
    });
    const total = S.data.questions.length, c = $('#np-count'), f = $('#np-fill');
    if (c) { c.textContent = done + ' / ' + total; f.style.width = (total ? Math.round(done * 100 / total) : 0) + '%'; }
    if ($('#qt-cur')) { $('#qt-cur').textContent = S.current + 1; $('#qt-done').textContent = done + '/' + total; }
  }

  function goTo(i) {
    const prev = S.data.questions[S.current];
    if (prev) flush(prev.question_id);
    S.current = Math.max(0, Math.min(i, S.data.questions.length - 1));
    document.querySelectorAll('.qcard').forEach((c, k) => c.classList.toggle('hidden', k !== S.current));
    const ed = S.editors[S.data.questions[S.current].question_id];
    if (ed && ed.refresh) setTimeout(ed.refresh, 0);
    refreshNav();
    $('#qpane').scrollTop = 0;
  }

  function buildQuestion(q, i) {
    const card = document.createElement('article');
    card.className = 'qcard hidden';
    const total = S.data.questions.length;
    card.innerHTML =
      '<div class="q-meta"><span>Câu ' + (i + 1) + '/' + total + (q.section ? ' · ' + esc(q.section) : '') + '</span>' +
      '<span>' + (q.level > 1 ? '<span class="lvl l' + q.level + '">' + LEVEL[q.level] + '</span> ' : '') + esc(q.max_score) + ' điểm</span></div>' +
      '<h2>' + esc(q.title || '') + '</h2>' +
      (q.context ? '<div class="q-context">' + md(q.context) + '</div>' : '') +
      '<div class="q-prompt">' + md(q.prompt) + '</div>' +
      '<div class="q-answer"></div>' +
      (q.allow_attachment ? '<div class="q-files"></div>' : '') +
      '<div class="q-foot"><button class="btn ghost" data-nav="-1"' + (i === 0 ? ' disabled' : '') + '>← Câu trước</button>' +
      '<button class="btn ghost" data-nav="1"' + (i === total - 1 ? ' disabled' : '') + '>Câu sau →</button></div>';
    card.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => goTo(S.current + Number(b.dataset.nav)));

    const host = $('.q-answer', card);
    const saved = q.question_id in (S.restore || {}) ? S.restore[q.question_id] : ((S.answers[q.question_id] || {}).answer || '');
    if (q.type === 'mcq_single' || q.type === 'mcq_multi') buildMcq(q, host, saved);
    else if (q.type === 'text') buildRich(q, host, saved);
    else if (q.type === 'code') buildCode(q, host, saved);
    else if (q.type === 'file') host.innerHTML = '<p class="muted">Câu này trả lời bằng file đính kèm.</p>';
    if (q.allow_attachment) buildFiles(q, $('.q-files', card));
    return card;
  }

  function buildMcq(q, host, saved) {
    const multi = q.type === 'mcq_multi';
    const picked = String(saved).split(',').filter(Boolean);
    host.innerHTML = '<p class="hint">' + (multi ? 'Chọn tất cả đáp án đúng.' : 'Chọn 1 đáp án.') + '</p>' +
      q.options.map((o, j) => {
        const L = String.fromCharCode(65 + j);
        return '<label class="opt"><input type="' + (multi ? 'checkbox' : 'radio') + '" name="o_' + esc(q.question_id) +
          '" value="' + L + '"' + (picked.indexOf(L) >= 0 ? ' checked' : '') + '><span class="L">' + L + '</span><span>' + esc(o) + '</span></label>';
      }).join('');
    const get = () => Array.from(host.querySelectorAll('input:checked')).map(x => x.value).join(',');
    S.editors[q.question_id] = { get: get, plain: get };
    host.addEventListener('change', () => { queueSave(q.question_id, 0); refreshNav(); });
  }

  function buildRich(q, host, saved) {
    host.innerHTML = '<div class="rich"></div>';
    const quill = new Quill($('.rich', host), {
      theme: 'snow',
      placeholder: 'Nhập câu trả lời…',
      modules: {
        toolbar: [[{ header: [2, 3, false] }], ['bold', 'italic', 'underline', 'strike'],
          [{ list: 'ordered' }, { list: 'bullet' }, { indent: '-1' }, { indent: '+1' }],
          ['blockquote', 'code-block', 'link'], [{ color: [] }, { background: [] }], ['clean']]
      }
    });
    if (saved) quill.setContents(quill.clipboard.convert({ html: saved }), 'silent');
    S.editors[q.question_id] = {
      get: () => (quill.getText().trim() ? quill.getSemanticHTML() : ''),
      plain: () => quill.getText().trim()
    };
    quill.on('text-change', (d, o, source) => { if (source === 'user') { queueSave(q.question_id); refreshNavSoon(); } });
    quill.root.addEventListener('paste', e => logPaste(q, e));
  }

  function buildCode(q, host, saved) {
    const modes = { sql: 'text/x-sql', javascript: 'javascript', python: 'python', json: { name: 'javascript', json: true }, text: null };
    host.innerHTML = '<div class="code-head"><span>' + esc((q.language || 'text').toUpperCase()) + '</span><span class="muted">Tab để thụt lề · Ctrl/⌘+S để lưu</span></div><textarea></textarea>';
    const cm = CodeMirror.fromTextArea($('textarea', host), {
      value: saved, mode: modes[q.language] === undefined ? null : modes[q.language], theme: 'material-darker',
      lineNumbers: true, indentUnit: 2, tabSize: 2, lineWrapping: true, viewportMargin: Infinity,
      extraKeys: { 'Ctrl-S': () => flush(q.question_id), 'Cmd-S': () => flush(q.question_id) }
    });
    cm.setValue(saved);
    S.editors[q.question_id] = { get: () => cm.getValue(), plain: () => cm.getValue(), refresh: () => cm.refresh() };
    cm.on('change', (inst, ch) => { if (ch.origin !== 'setValue') { queueSave(q.question_id); refreshNavSoon(); } });
    cm.on('paste', (inst, e) => logPaste(q, e));
  }

  function buildFiles(q, host) {
    const lim = S.data.limits;
    host.innerHTML = '<div class="files-head"><b>File đính kèm</b> <span class="muted">(tối đa ' + q.allow_attachment +
      ' file · ' + lim.max_file_mb + ' MB/file · ' + lim.allowed_ext.join(', ') + ')</span></div>' +
      '<div class="quota"><div class="q-bar"><i></i></div><span class="q-txt"></span></div>' +
      '<ul class="file-list"></ul><label class="btn ghost file-btn">+ Thêm file<input type="file" multiple hidden></label>';
    renderFiles(q, host);
    $('input[type=file]', host).addEventListener('change', async e => {
      const files = Array.from(e.target.files); e.target.value = '';
      for (const f of files) await uploadOne(q, host, f);
    });
  }

  const mb = b => (b / 1048576).toFixed(b < 10485760 ? 1 : 0).replace('.', ',');
  /** Thanh dung lượng: tổng file đã nộp của ứng viên / giới hạn (mọi câu, mọi bài). */
  function renderQuota(scope) {
    const lim = S.data && S.data.limits; if (!lim || !lim.total_mb) return;
    const used = lim.used_bytes || 0, total = lim.total_mb * 1048576, pct = Math.min(100, Math.round(used * 100 / total));
    const els = Array.from(document.querySelectorAll('.quota'));
    if (scope && scope.querySelector('.quota') && els.indexOf(scope.querySelector('.quota')) < 0) els.push(scope.querySelector('.quota'));   // câu chưa gắn vào trang
    els.forEach(el => {
      el.querySelector('i').style.width = pct + '%';
      el.classList.toggle('warn', pct >= 80);
      el.querySelector('.q-txt').textContent = 'Đã dùng ' + mb(used) + ' / ' + lim.total_mb + ' MB';
    });
  }
  function renderFiles(q, host) {
    renderQuota(host);
    const list = (S.answers[q.question_id] || {}).attachments || [];
    $('.file-list', host).innerHTML = list.map(f =>
      '<li><span>📎 ' + esc(f.name) + ' <span class="muted">(' + Math.max(1, Math.round(f.size / 1024)) + ' KB)</span></span>' +
      '<button class="link-btn" data-fid="' + esc(f.id) + '">Xoá</button></li>').join('') || '<li class="muted">Chưa có file.</li>';
    $('.file-list', host).querySelectorAll('[data-fid]').forEach(b => b.onclick = async () => {
      const ok = await modal('Xoá file?', '<p>' + esc(b.parentElement.firstChild.textContent) + '</p>', 'Xoá', 'Huỷ');
      if (!ok) return;
      const r = await api('removeFile', { question_id: q.question_id, file_id: b.dataset.fid });
      if (!r.ok) return toast(errText(r.error), 'err');
      if (r.used_bytes != null) S.data.limits.used_bytes = r.used_bytes;
      setAttachments(q, r.attachments); renderFiles(q, host);
    });
    $('.file-btn', host).classList.toggle('hidden', list.length >= q.allow_attachment);
  }

  function setAttachments(q, list) {
    S.answers[q.question_id] = Object.assign(S.answers[q.question_id] || {}, { attachments: list });
    refreshNav();
  }

  async function uploadOne(q, host, f) {
    const lim = S.data.limits;
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    if (lim.allowed_ext.indexOf(ext) < 0) return toast(f.name + ': ' + errText('FILE_TYPE_NOT_ALLOWED'), 'err');
    if (f.size > lim.max_file_mb * 1024 * 1024) return toast(f.name + ': ' + errText('FILE_TOO_LARGE'), 'err');
    const cur = ((S.answers[q.question_id] || {}).attachments || []).length;
    if (cur >= q.allow_attachment) return toast(errText('TOO_MANY_FILES'), 'err');
    if (lim.total_mb && (lim.used_bytes || 0) + f.size > lim.total_mb * 1048576) {
      return toast(f.name + ' (' + mb(f.size) + ' MB): vượt tổng dung lượng – còn trống ' + mb(Math.max(0, lim.total_mb * 1048576 - (lim.used_bytes || 0))) + ' MB.', 'err');
    }
    setStatus('Đang tải ' + f.name + '…');
    const data = await new Promise((res, rej) => {
      const rd = new FileReader();
      rd.onload = () => res(String(rd.result).split(',')[1] || '');
      rd.onerror = rej;
      rd.readAsDataURL(f);
    }).catch(() => null);
    if (data == null) { setStatus(''); return toast('Không đọc được file.', 'err'); }
    const r = await api('upload', { question_id: q.question_id, filename: f.name, data: data });
    if (!r.ok) {
      if (r.used_bytes != null) { lim.used_bytes = r.used_bytes; renderQuota(); }
      setStatus('Lỗi tải file', 'err'); return toast(f.name + ': ' + errText(r.error) + (r.detail ? ' (' + r.detail + ')' : ''), 'err');
    }
    if (r.used_bytes != null) lim.used_bytes = r.used_bytes;
    setAttachments(q, r.attachments); renderFiles(q, host);
    setStatus('Đã tải lên ' + f.name, 'ok');
  }

  /* ---------------- autosave ---------------- */
  let navT;
  function refreshNavSoon() { clearTimeout(navT); navT = setTimeout(refreshNav, 400); }

  const draft = {
    key() { return 'rt_draft:' + ((S.data && S.data.attempt_ref) || ''); },
    all() { try { return JSON.parse(localStorage.getItem(this.key()) || '{}') || {}; } catch (e) { return {}; } },
    write(d) { try { Object.keys(d).length ? localStorage.setItem(this.key(), JSON.stringify(d)) : localStorage.removeItem(this.key()); } catch (e) {} },
    put(qid, v) { if (!S.data || !S.data.attempt_ref) return; const d = this.all(); d[qid] = v; this.write(d); },
    drop(qid, v) { const d = this.all(); if (qid in d && (v === undefined || d[qid] === v)) { delete d[qid]; this.write(d); } },
    clear() { try { localStorage.removeItem(this.key()); } catch (e) {} }
  };

  function queueSave(qid, delay) {
    clearTimeout(S.pending[qid]);
    const ed = S.editors[qid];
    if (ed && S.data && S.data.questions) draft.put(qid, ed.get());   // giữ trên máy ngay từng thao tác
    if (!S.netErr) setStatus('Chưa lưu…');
    S.pending[qid] = setTimeout(() => flush(qid), delay == null ? (CFG.AUTOSAVE_MS || 1500) : delay);
  }

  function flush(qid) {
    if (!(qid in S.pending)) return S.saveChain;
    clearTimeout(S.pending[qid]); delete S.pending[qid];
    const ed = S.editors[qid]; if (!ed) return S.saveChain;
    const value = ed.get();
    if (value === ((S.answers[qid] || {}).answer || '')) {   // không đổi → không gọi server
      if (!S.saving && !Object.keys(S.pending).length) setStatus('Đã lưu', 'ok');
      return S.saveChain;
    }
    S.saving++;
    setStatus('Đang lưu…');
    S.saveChain = S.saveChain.then(async () => {
      let r = await api('save', { question_id: qid, answer: value });
      if (!r.ok && (r.error === 'NETWORK' || r.error === 'BUSY')) { await new Promise(x => setTimeout(x, 1000 + Math.random() * 2000)); r = await api('save', { question_id: qid, answer: value }); }
      S.saving--;
      if (r.ok) {
        S.answers[qid] = Object.assign(S.answers[qid] || {}, { answer: value });
        draft.drop(qid, value);
        S.netErr = false;
        if (S.evq.length) flushEvents();   // có mạng lại → gửi bù sự kiện
        if (!S.saving && !Object.keys(S.pending).length) setStatus('Đã lưu ' + new Date().toLocaleTimeString('vi-VN'), 'ok');
      } else if (r.error === 'ALREADY_SUBMITTED') {
        draft.clear();
        show('done');
      } else if (r.error === 'NETWORK' || r.error === 'SERVER_ERROR' || r.error === 'BUSY') {
        if (!S.netErr) toast('Mất kết nối. Bài làm vẫn được giữ trên máy và sẽ tự lưu khi có mạng.', 'err');
        S.netErr = true;
        setStatus('Mất kết nối – đã giữ trên máy, đang thử lưu lại…', 'err');
        queueSave(qid, 5000);
      } else if (r.error !== 'SESSION_EXPIRED') {
        setStatus('Lỗi lưu', 'err');
        toast(errText(r.error), 'err');
      }
    });
    return S.saveChain;
  }

  function flushAll() {
    Object.keys(S.pending).forEach(flush);
    return S.saveChain;
  }

  function setStatus(msg, kind) {
    const el = $('#save-status'); el.textContent = msg; el.className = 'save-status ' + (kind || '');
  }

  /* ---------------- timer + submit ---------------- */
  function startTimer() {
    clearInterval(S.timerId);
    S.warned = false;
    const end = new Date(S.data.deadline_at).getTime();
    const tick = () => {
      const left = end - (Date.now() + S.offset);
      const el = $('#timer');
      if (left <= 0) { el.textContent = '00:00'; clearInterval(S.timerId); return doSubmit(true); }
      const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
      el.textContent = (m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(s).padStart(2, '0');
      if (S.away) $('#away-timer').textContent = el.textContent;
      const warnMs = (CFG.WARN_BEFORE_END_MIN || 5) * 60000;
      el.classList.toggle('warn', left <= warnMs);
      if (left <= warnMs && !S.warned) { S.warned = true; toast('Còn ' + (CFG.WARN_BEFORE_END_MIN || 5) + ' phút. Hãy kiểm tra lại bài.', 'warn'); }
    };
    tick();
    S.timerId = setInterval(tick, 1000);
  }

  $('#submit-btn').addEventListener('click', () => doSubmit(false));

  async function doSubmit(auto) {
    if (S.submitting) return;
    await flushAll();
    if (!auto) {
      const empty = S.data.questions.filter(q => !isAnswered(q));
      const ok = await modal('Nộp bài?',
        (empty.length ? '<p>Còn <b>' + empty.length + ' câu chưa trả lời</b>: ' + empty.map(q => esc(q.title || q.question_id)).join(', ') + '.</p>' : '<p>Bạn đã trả lời tất cả các câu.</p>') +
        '<p>Sau khi nộp bạn không thể sửa bài.</p>', 'Nộp bài', 'Làm tiếp');
      if (!ok) return;
    }
    S.submitting = true;
    $('#submit-btn').disabled = true;
    setStatus('Đang nộp bài…');
    const r = await api('submit');
    S.submitting = false;
    $('#submit-btn').disabled = false;
    if (r.ok || r.error === 'ALREADY_SUBMITTED') {
      clearInterval(S.timerId);
      draft.clear();
      $('#done-title').textContent = 'Đã nộp: ' + S.data.test.test_name;
      $('#done-msg').textContent = 'Bài làm đã được ghi nhận. Bạn có thể quay lại danh sách để làm bài test tiếp theo (nếu có).';
      if (auto) $('#done-msg').textContent = 'Đã hết thời gian, hệ thống đã tự nộp bài này.';
      return show('done');
    }
    toast(errText(r.error), 'err');
    if (auto) setTimeout(() => doSubmit(true), 5000);
  }

  /* ---------------- ghi nhận hành vi + lớp che khi rời màn hình ---------------- */
  function inExam() { return !$('#view-exam').classList.contains('hidden'); }
  /* Đếm rời màn hình:
   * - 1 lần rời = mất focus / ẩn tab ≥ 150 ms (blur + visibilitychange cùng lúc chỉ tính 1).
   * - Hộp chọn file: chỉ bỏ qua lần mất focus xảy ra NGAY sau khi bấm "Thêm file" (≤ 1,5 s), không treo cờ.
   * - F5 / đóng tab: không tính (báo trễ 400 ms, trang đóng trước khi kịp gửi).
   * - Ghi cả thời gian vắng mặt (tab_return); sự kiện gửi lỗi do mất mạng được giữ lại và gửi bù. */
  S.away = false; S.pickAt = 0; S.awayAt = 0; S.evq = [];
  function sendEvent(ev) {
    api('event', ev).then(r => { if (!r.ok && (r.error === 'NETWORK' || r.error === 'SERVER_ERROR' || r.error === 'BUSY')) S.evq.push(ev); });
  }
  function flushEvents() { const q = S.evq.splice(0); q.forEach(sendEvent); }
  function leave(reason) {
    if (!inExam() || S.away) return;
    if (Date.now() - S.pickAt < 1500) return;   // đang mở hộp chọn file
    S.away = true; S.awayAt = Date.now();
    $('#away').classList.remove('hidden'); $('.exam').classList.add('blurred');
    $('#away-timer').textContent = $('#timer').textContent;
    flushAll();
    clearTimeout(S.awayT);
    S.awayT = setTimeout(() => { if (S.away && !S.unloading) sendEvent({ type: 'tab_hidden', detail: reason }); }, 400);
  }
  function back() {
    S.pickAt = 0;
    if (!S.away) return;
    S.away = false;
    $('#away').classList.add('hidden'); $('.exam').classList.remove('blurred');
    const secs = Math.round((Date.now() - S.awayAt) / 1000);
    if (secs >= 1 && inExam()) sendEvent({ type: 'tab_return', detail: secs + 's' });
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leave('tab'); else back(); });
  window.addEventListener('blur', () => setTimeout(() => { if (!document.hasFocus()) leave('window'); }, 150));
  window.addEventListener('focus', back);
  // Hộp chọn file của hệ điều hành cũng làm mất focus → bỏ qua đúng lần đó
  document.addEventListener('click', e => { if (e.target.closest('.file-btn')) S.pickAt = Date.now(); }, true);
  function logPaste(q, e) {
    const text = (e.clipboardData && e.clipboardData.getData('text')) || '';
    if (text.length > 200) api('event', { type: 'paste', detail: q.question_id + ' ' + text.length + ' ký tự' });
  }
  /* ---------------- chống sao chép / in đề ----------------
   * Trên màn làm bài: chặn bôi đen, sao chép, cắt, chuột phải, kéo thả chữ, Ctrl/⌘+A/C/X/P/S/U và in trang
   * với NỘI DUNG ĐỀ. Ô trả lời (trình soạn thảo, ô code, ô nhập) vẫn sao chép / dán bình thường.
   * Mỗi lần cố sao chép / in được ghi nhận (gộp, tối đa 1 lần / 3 giây). Lưu ý: không ngăn được chụp màn hình. */
  const inAnswer = el => !!(el && el.closest && el.closest('.ql-editor, .CodeMirror, textarea, input, [contenteditable="true"]'));
  const selInAnswer = () => { const s = window.getSelection && window.getSelection(); return !s || s.isCollapsed || inAnswer(s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement)); };
  let guardT = 0, guardN = 0;
  function guardHit(kind) {
    toast(kind === 'print' ? 'Không được in nội dung bài làm.' : 'Không được sao chép nội dung đề bài.', 'err');
    guardN++;
    const now = Date.now(); if (now - guardT < 3000) return; guardT = now;
    const q = S.data && S.data.questions && S.data.questions[S.current];
    api('event', { type: 'copy_blocked', detail: kind + ' ' + (q ? q.question_id : '') + (guardN > 1 ? ' (x' + guardN + ')' : '') }); guardN = 0;
  }
  ['copy', 'cut'].forEach(t => document.addEventListener(t, e => {
    if (!inExam() || (inAnswer(e.target) && selInAnswer())) return;
    e.preventDefault(); if (e.clipboardData) e.clipboardData.setData('text/plain', ''); guardHit(t);
  }, true));
  document.addEventListener('contextmenu', e => { if (inExam() && !inAnswer(e.target)) { e.preventDefault(); guardHit('menu'); } }, true);
  document.addEventListener('selectstart', e => { if (inExam() && !inAnswer(e.target)) e.preventDefault(); }, true);
  document.addEventListener('dragstart', e => { if (inExam() && !inAnswer(e.target)) e.preventDefault(); }, true);
  document.addEventListener('keydown', e => {
    if (!inExam() || !(e.ctrlKey || e.metaKey)) return;
    const k = String(e.key || '').toLowerCase();
    if (k === 'p') { e.preventDefault(); e.stopPropagation(); guardHit('print'); }
    else if (k === 's' && inAnswer(e.target)) {
      // Ctrl/⌘+S trong ô trả lời = lưu ngay (đúng như gợi ý trên ô code), KHÔNG tính là cố sao chép đề
      e.preventDefault(); const q = S.data && S.data.questions && S.data.questions[S.current]; if (q) flush(q.question_id);
    }
    else if (k === 's' || k === 'u') { e.preventDefault(); guardHit(k === 's' ? 'save' : 'source'); }
    else if ((k === 'a' || k === 'c' || k === 'x') && !inAnswer(e.target)) { e.preventDefault(); if (k !== 'a') guardHit(k === 'c' ? 'copy' : 'cut'); }
  }, true);
  window.addEventListener('beforeprint', () => { if (inExam()) guardHit('print'); });

  window.addEventListener('online', () => { if (inExam()) { Object.keys(S.pending).forEach(k => queueSave(k, 0)); flushEvents(); } });
  window.addEventListener('pagehide', () => { if (inExam()) { S.unloading = true; flushAll(); } });
  window.addEventListener('beforeunload', e => {
    if (inExam() && (Object.keys(S.pending).length || S.saving)) { flushAll(); e.preventDefault(); e.returnValue = ''; }
  });

  // Logo / tên hiển thị: dùng bản lưu trên máy ngay, cập nhật từ máy chủ chạy ngầm (đồng thời đánh thức Apps Script)
  function applyBrand(cfg) {
    if (!cfg) return;
    try { localStorage.setItem('rt_brand', JSON.stringify(cfg)); } catch (e) {}
    document.querySelectorAll('.brand').forEach(el => {
      el.classList.toggle('has-logo', !!cfg.logo);
      el.innerHTML = cfg.logo ? '<img class="brand-logo" alt="' + esc(cfg.brand_name) + '" src="' + esc(cfg.logo) + '">' : esc(cfg.brand_name || 'ROUTINE');
    });
  }
  try { applyBrand(JSON.parse(localStorage.getItem('rt_brand') || 'null')); } catch (e) {}
  if (CFG.API_URL && !/PASTE_DEPLOYMENT_ID/.test(CFG.API_URL)) api('publicConfig').then(r => { if (r && r.ok) applyBrand({ brand_name: r.brand_name, logo: r.logo }); });
  /* ---------------- boot ---------------- */
  if (!CFG.API_URL || /PASTE_DEPLOYMENT_ID/.test(CFG.API_URL)) {
    $('#login-error').textContent = 'Chưa cấu hình API_URL trong config.js.';
  }
  if (store.get('rt_admin_token') && !store.get('rt_token')) { location.replace('admin.html'); return; }   // đang đăng nhập quản trị
  S.token = store.get('rt_token');
  if (S.token) loadList(); else show('login');
})();
