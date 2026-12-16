/* Routine – Trang quản trị bài test (GitHub Pages) */
(function () {
  'use strict';
  // Chống nhúng trang vào iframe của site khác (clickjacking) – GitHub Pages không đặt được header X-Frame-Options
  if (window.top !== window.self) { document.documentElement.style.display = 'none'; try { window.top.location = window.self.location.href; } catch (e) {} return; }

  const CFG = window.APP_CONFIG || {};
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const IMPORT_COLS = ['test_id', 'test_name', 'duration_min', 'instructions', 'question_id', 'order', 'section', 'type',
    'language', 'title', 'context', 'prompt', 'options', 'answer_key', 'max_score', 'allow_attachment', 'rubric_expected', 'rubric_redflags'];

  const ERR = {
    INVALID_CREDENTIALS: 'Sai tên đăng nhập hoặc mật khẩu.',
    ACCOUNT_LOCKED: 'Tài khoản đã bị khoá. Liên hệ quản trị viên hoặc chủ Google Sheet.',
    AI_ERROR: 'AI chấm bài lỗi',
    AI_NO_KEY: 'Chưa có API key Anthropic',
    AI_DISABLED: 'AI chấm bài đang tắt',
    TEMP_LOCKED: 'Nhập sai mật khẩu quá nhiều lần. Thử lại sau 15 phút hoặc nhờ quản trị viên cấp lại mật khẩu.',
    ACCOUNT_DISABLED: 'Tài khoản đã bị vô hiệu hoá.',
    SESSION_EXPIRED: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
    MUST_CHANGE_PASSWORD: 'Bạn cần đổi mật khẩu trước khi tiếp tục.',
    FORBIDDEN: 'Tài khoản của bạn không có quyền thực hiện thao tác này.',
    WRONG_PASSWORD: 'Mật khẩu hiện tại không đúng.',
    WEAK_PASSWORD: 'Mật khẩu chưa đạt yêu cầu.',
    NOT_FOUND: 'Không tìm thấy dữ liệu.',
    TEST_IN_USE: 'Có ứng viên đang làm bài test này, chưa import đè được',
    BAD_INPUT: 'Dữ liệu chưa hợp lệ',
    NETWORK: 'Không kết nối được máy chủ.',
    SERVER_ERROR: 'Máy chủ gặp lỗi. Thử lại sau.',
    BUSY: 'Máy chủ đang bận (nhiều người thao tác cùng lúc). Thử lại sau vài giây.'
  };
  const errText = r => (ERR[r.error] || ('Lỗi: ' + r.error)) + (r.detail ? ': ' + r.detail : '');

  const A = { token: null, me: null, groups: [], tests: [], candidates: [], importRows: null };

  const store = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { sessionStorage.removeItem(k); } catch (e) {} }
  };

  /* ------------------------------ helpers ------------------------------ */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  function md(text) {
    const lines = String(text == null ? '' : text).replace(/\r/g, '').split('\n');
    let html = '', i = 0;
    const isRow = l => /^\s*\|.*\|\s*$/.test(l), isLi = l => /^\s*[-•]\s+/.test(l);
    while (i < lines.length) {
      if (isRow(lines[i])) {
        const rows = []; while (i < lines.length && isRow(lines[i])) rows.push(lines[i++]);
        const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        html += '<div class="tbl"><table>' + rows.filter(r => !/^\s*\|[\s\-:|]+\|\s*$/.test(r)).map((r, k) =>
          '<tr>' + cells(r).map(c => (k === 0 ? '<th>' : '<td>') + inline(c) + (k === 0 ? '</th>' : '</td>')).join('') + '</tr>').join('') + '</table></div>';
      } else if (isLi(lines[i])) {
        let items = ''; while (i < lines.length && isLi(lines[i])) items += '<li>' + inline(lines[i++].replace(/^\s*[-•]\s+/, '')) + '</li>';
        html += '<ul>' + items + '</ul>';
      } else if (!lines[i].trim()) i++;
      else {
        const p = []; while (i < lines.length && lines[i].trim() && !isRow(lines[i]) && !isLi(lines[i])) p.push(inline(lines[i++]));
        html += '<p>' + p.join('<br>') + '</p>';
      }
    }
    return html;
  }
  const fmt = iso => iso ? new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '—';
  const toLocalInput = iso => { if (!iso) return ''; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  const fromLocalInput = v => v ? new Date(v).toISOString() : '';
  const FE_VERSION = '2.21.0';
  /** Số phút → "1 giờ 05 phút" / "42 phút". */
  const mins = m => { m = Math.max(0, Math.round(m)); return m < 60 ? m + ' phút' : Math.floor(m / 60) + ' giờ' + (m % 60 ? ' ' + String(m % 60).padStart(2, '0') + ' phút' : ''); };
  const REASON = { submit: 'tự bấm nộp', auto_timeout: 'hết giờ, hệ thống tự nộp', group_changed: 'đóng khi đổi nhóm', archived: 'đóng khi lưu trữ' };
  /** Thời gian làm thực tế (bắt đầu → nộp, tính cả lúc rời tab/tắt máy), so với thời lượng được cấp (hạn nộp − bắt đầu, đã gồm gia hạn). */
  function timeUse(a) {
    if (!a || !a.started_at) return null;
    const st = new Date(a.started_at).getTime(), dl = a.deadline_at ? new Date(a.deadline_at).getTime() : null;
    const end = a.submitted_at ? new Date(a.submitted_at).getTime() : Date.now();
    const given = dl ? (dl - st) / 60000 : null;
    // Tự nộp khi hết giờ có thể trễ vài giây (thời gian ân hạn) → không tính phần đó là thời gian làm.
    const used = Math.min((end - st) / 60000, a.submit_reason === 'auto_timeout' && given != null ? given : Infinity);
    const ext = given != null && a.duration_min ? Math.round(given - a.duration_min) : 0;
    const o = { used: used, given: given, ext: ext > 0 ? ext : 0, left: dl ? (dl - Date.now()) / 60000 : null };
    o.pct = given ? Math.min(999, Math.round(used / given * 100)) : null;
    o.early = a.submitted_at && dl ? (dl - end) / 60000 : null;
    o.text = 'Làm ' + mins(used) + (given ? ' / ' + mins(given) + ' (' + o.pct + '%)' : '');
    return o;
  }
  /** Dòng phụ dưới ô "Nộp lúc": thời lượng + sớm/hết giờ. */
  function timeSub(a) {
    const u = timeUse(a); if (!u) return '';
    const tag = a.submit_reason === 'auto_timeout' ? ' · <span class="t-warn">hết giờ</span>'
      : (u.early != null && u.early >= 1 ? ' · sớm ' + mins(u.early) : '');
    return '<div class="sub">' + u.text + tag + (u.ext ? ' · gia hạn +' + mins(u.ext) : '') + '</div>';
  }
  /** Khối thông tin thời gian đầy đủ (popup lượt làm bài, trang chấm). */
  function timeBlock(a) {
    const u = timeUse(a);
    let h = 'Bắt đầu: ' + fmt(a.started_at) + '<br>Hạn nộp: ' + fmt(a.deadline_at) + (u && u.ext ? ' <span class="sub">(đã gia hạn +' + mins(u.ext) + ')</span>' : '');
    if (a.submitted_at) {
      h += '<br>Nộp thực tế: <b>' + fmt(a.submitted_at) + '</b>' + (REASON[a.submit_reason] ? ' <span class="sub">(' + REASON[a.submit_reason] + ')</span>' : '');
      if (u) h += '<br>Thời gian làm: <b>' + mins(u.used) + '</b>' + (u.given ? ' / ' + mins(u.given) + ' được cấp (' + u.pct + '%)' : '') +
        (a.submit_reason !== 'auto_timeout' && u.early >= 1 ? ' · nộp sớm ' + mins(u.early) : '');
    } else if (u && u.left != null) {
      h += '<br>Đã làm: <b>' + mins(u.used) + '</b> · ' + (u.left > 0 ? 'còn lại <b>' + mins(u.left) + '</b>' : '<span class="t-warn">đã quá hạn</span>');
    }
    return h;
  }
  const dur = s => s < 60 ? s + ' giây' : Math.floor(s / 60) + ' phút' + (s % 60 ? ' ' + (s % 60) + ' giây' : '');
  /** Bài tự luận của ứng viên là HTML → chỉ giữ thẻ định dạng của trình soạn thảo; bỏ ảnh, style, form, script, link không phải http(s). */
  const CLEAN_CFG = { ALLOWED_TAGS: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'h1', 'h2', 'h3', 'ol', 'ul', 'li', 'blockquote', 'pre', 'code', 'a', 'span', 'sub', 'sup'],
    ALLOWED_ATTR: ['href', 'class', 'data-list', 'data-language'], ALLOWED_URI_REGEXP: /^(https?:|mailto:)/i };
  const cleanHtml = html => {
    if (!window.DOMPurify) return esc(html);
    const out = DOMPurify.sanitize(html, CLEAN_CFG);
    const box = document.createElement('div'); box.innerHTML = out;
    box.querySelectorAll('a').forEach(a => { a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; });
    return box.innerHTML;
  };
  /** Tải 1 file script tự host (dùng cho thư viện lớn, chỉ khi cần). */
  const loadScript = src => new Promise(res => { const sc = document.createElement('script'); sc.src = src; sc.onload = () => res(true); sc.onerror = () => res(false); document.head.appendChild(sc); });
  /** Thư viện tạo Word (~1,2 MB) + module xuất đề: chỉ tải khi bấm xuất .docx. */
  let docxLoading = null;
  const loadDocx = () => (window.docx && window.RTExport) ? Promise.resolve(true) :
    (docxLoading = docxLoading || Promise.all([loadScript('vendor/docx/docx.iife.js?v=9.8.1'), loadScript('admin-export.js?v=' + FE_VERSION)]).then(() => !!(window.docx && window.RTExport)));
  /** Thư viện đọc Excel (~0,9 MB) chỉ tải khi cần import file .xlsx. */
  let xlsxLoading = null;
  const loadXlsx = () => window.XLSX ? Promise.resolve() : (xlsxLoading = xlsxLoading || new Promise(res => {
    const sc = document.createElement('script'); sc.src = 'vendor/xlsx/xlsx.full.min.js?v=0.18.5'; sc.onload = sc.onerror = () => res(); document.head.appendChild(sc);
  }));
  const isAdmin = () => A.me && A.me.role === 'ADMIN';
  /** Có ít nhất 1 trong các quyền (ADMIN luôn có toàn quyền). */
  const can = (...ps) => !!A.me && (A.me.role === 'ADMIN' || ps.some(p => (A.me.perms || []).indexOf(p) >= 0));
  const ROLE_LABEL = { ADMIN: 'Quản trị viên', HR: 'Tuyển dụng', GRADER: 'Người chấm' };
  /** Trang → quyền cần có ('ADMIN' = chỉ quản trị viên). */
  const PAGE_PERM = { candidates: ['candidates_view', 'grade'], grade: ['candidates_view', 'grade'], tests: ['tests_view', 'tests_manage'],
    logs: ['logs_view'], admins: 'ADMIN', settings: 'ADMIN' };
  const pageAllowed = page => { const need = PAGE_PERM[page]; return !need || (need === 'ADMIN' ? isAdmin() : can(...need)); };
  const LEVEL = { 1: 'Cơ bản', 2: 'Nâng cao', 3: 'Chuyên sâu' };
  const lvlTag = l => '<span class="lvl l' + (l || 1) + '">' + LEVEL[l || 1] + '</span>';
  const STATUS = { NEW: 'Chưa làm', IN_PROGRESS: 'Đang làm', SUBMITTED: 'Đã nộp', ACTIVE: 'Hoạt động', LOCKED: 'Bị khoá', DISABLED: 'Vô hiệu', ARCHIVED: 'Lưu trữ' };
  const pill = st => '<span class="pill ' + esc(String(st).toLowerCase()) + '">' + esc(STATUS[st] || st) + '</span>';
  const candidateUrl = () => location.href.replace(/admin\.html.*$/, '').replace(/#.*$/, '');

  function toast(msg, kind) {
    const t = $('#toast'); t.textContent = msg; t.className = 'toast ' + (kind || '');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 4000);
  }

  /** Hộp thoại chung. buttons: [{label, kind, value}] → Promise trả value (null nếu đóng). */
  function modal(title, bodyHtml, buttons, size) {
    return new Promise(resolve => {
      $('#modal-box').className = 'modal-box ' + (size || '');
      $('#modal-title').textContent = title;
      $('#modal-body').innerHTML = bodyHtml;
      const act = $('#modal-actions'); act.innerHTML = '';
      const done = v => {
        $('#modal').classList.add('hidden'); document.removeEventListener('keydown', onKey);
        $('#modal-x').onclick = null; $('#modal').onclick = null; resolve(v);
      };
      const onKey = e => { if (e.key === 'Escape') done(null); };
      document.addEventListener('keydown', onKey);
      $('#modal-x').onclick = () => done(null);
      // Popup chỉ để xem (không có form): bấm ra ngoài cũng đóng
      $('#modal').onclick = e => { if (e.target.id === 'modal' && !$('#modal-body input, #modal-body textarea, #modal-body select')) done(null); };
      $('#modal-body').scrollTop = 0;
      (buttons || [{ label: 'Đóng', value: null }]).forEach(b => {
        const el = document.createElement('button');
        el.className = 'btn ' + (b.kind || 'ghost'); el.textContent = b.label; el.type = 'button';
        el.onclick = async () => {
          if (b.onClick) { el.disabled = true; const keep = await b.onClick(); el.disabled = false; if (keep === false) return; }
          done(b.value === undefined ? true : b.value);
        };
        act.appendChild(el);
      });
      $('#modal').classList.remove('hidden');
      const first = $('#modal-body input, #modal-body select, #modal-body textarea'); if (first) first.focus();
    });
  }
  const confirmBox = (title, html, okLabel, danger) => modal(title, html, [{ label: 'Huỷ', value: false }, { label: okLabel || 'Đồng ý', kind: danger ? 'primary danger' : 'primary', value: true }]);

  function showCredentials(title, username, password, extra) {
    const msg = 'Link làm bài: ' + candidateUrl() + '\nTên đăng nhập: ' + username + '\nMật khẩu: ' + password + (extra ? '\n' + extra : '');
    return modal(title, '<p>Mật khẩu chỉ hiện <b>1 lần</b> và không lưu ở dạng đọc được. Hãy copy và gửi riêng.</p>' +
      '<div class="cred" id="cred-text">' + esc(msg) + '</div>',
    [{ label: 'Copy nội dung', kind: 'ghost', onClick: async () => { try { await navigator.clipboard.writeText(msg); toast('Đã copy', 'ok'); } catch (e) { toast('Không copy được, hãy bôi đen và copy thủ công.', 'err'); } return false; } },
      { label: 'Đã lưu, đóng', kind: 'primary', value: true }], 'md');
  }

  /* ------------------------------ API ------------------------------ */
  async function api(action, payload) {
    let res;
    try {
      res = await fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ action: action, token: A.token }, payload || {})) });
    } catch (e) { return { ok: false, error: 'NETWORK' }; }
    let j; try { j = await res.json(); } catch (e) { return { ok: false, error: 'SERVER_ERROR' }; }
    if (!j.ok && ['SESSION_EXPIRED', 'ACCOUNT_LOCKED'].indexOf(j.error) >= 0 && action !== 'login') { logout(errText(j)); }
    if (!j.ok && j.error === 'MUST_CHANGE_PASSWORD') showView('changepw');
    return j;
  }
  async function call(action, payload) {
    const r = await api(action, payload);
    if (!r.ok && ['SESSION_EXPIRED', 'ACCOUNT_LOCKED', 'MUST_CHANGE_PASSWORD'].indexOf(r.error) < 0) toast(errText(r), 'err');
    return r;
  }

  /* ------------------------------ auth ------------------------------ */
  function showView(id) {
    const boot = document.getElementById('boot'); if (boot) boot.remove();
    $$('.view').forEach(v => v.classList.add('hidden'));
    $('#view-' + id).classList.remove('hidden');
  }

  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const b = $('#login-btn'); b.disabled = true; $('#login-error').textContent = '';
    const r = await api('login', { username: $('#login-user').value.trim(), password: $('#login-pass').value });
    b.disabled = false;
    if (!r.ok) { $('#login-error').textContent = errText(r) + (r.remaining != null && r.error === 'INVALID_CREDENTIALS' ? ' Còn ' + r.remaining + ' lần thử.' : ''); return; }
    $('#login-pass').value = '';
    if (r.role === 'candidate') {   // tài khoản ứng viên → chuyển về trang làm bài
      store.set('rt_token', r.token);
      location.replace(candidateUrl());
      return;
    }
    A.token = r.token; A.me = r.me; store.set('rt_admin_token', r.token); store.set('rt_admin_me', JSON.stringify(r.me));
    afterAuth();
  });

  function afterAuth() {
    if (A.me.must_change_pw) { showView('changepw'); return; }
    $('#me-label').textContent = A.me.full_name + ' · ' + (A.me.role_label || ROLE_LABEL[A.me.role] || A.me.role);
    if ($('#me-label-m')) $('#me-label-m').textContent = $('#me-label').textContent;
    $$('.side [data-nav]').forEach(el => el.classList.toggle('hidden', !pageAllowed(el.dataset.nav)));
    renderVersion();
    showView('shell');
    route();
  }

  function pwPolicy(pw) {
    if (pw.length < 10) return 'Mật khẩu tối thiểu 10 ký tự.';
    if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Mật khẩu phải có cả chữ và số.';
    return null;
  }

  async function changePassword(oldPw, newPw, newPw2) {
    if (newPw !== newPw2) return 'Hai lần nhập mật khẩu mới không khớp.';
    const p = pwPolicy(newPw); if (p) return p;
    const r = await api('adminChangePassword', { old_password: oldPw, new_password: newPw });
    if (!r.ok) return errText(r);
    A.me = r.me; store.set('rt_admin_me', JSON.stringify(r.me)); return null;
  }

  $('#changepw-form').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = await changePassword('', $('#cp-new').value, $('#cp-new2').value);   // lần đầu: không cần mật khẩu cũ
    if (msg) { $('#cp-error').textContent = msg; return; }
    $('#changepw-form').reset(); $('#cp-error').textContent = '';
    toast('Đã đổi mật khẩu', 'ok'); afterAuth();
  });

  $('#btn-changepw').onclick = () => modal('Đổi mật khẩu',
    '<label>Mật khẩu hiện tại<input id="m-old" type="password"></label><label>Mật khẩu mới<input id="m-new" type="password"></label>' +
    '<label>Nhập lại mật khẩu mới<input id="m-new2" type="password"></label><div class="error" id="m-err"></div>',
    [{ label: 'Huỷ', value: null }, { label: 'Lưu', kind: 'primary', onClick: async () => {
      const m = await changePassword($('#m-old').value, $('#m-new').value, $('#m-new2').value);
      if (m) { $('#m-err').textContent = m; return false; } toast('Đã đổi mật khẩu', 'ok'); } }], 'md');

  document.addEventListener('click', async e => {
    if (!e.target.closest('[data-action="logout"]')) return;
    await api('adminLogout'); logout();
  });

  function logout(msg) {
    A.token = null; A.me = null; store.del('rt_admin_token'); store.del('rt_admin_me');
    $('#modal').classList.add('hidden');
    showView('login');
    $('#login-error').textContent = msg || '';
  }

  /* ------------------------------ router ------------------------------ */
  window.addEventListener('hashchange', () => { if (A.me && !A.me.must_change_pw) route(); });
  /* Menu sổ xuống trên điện thoại (nút ☰ ở thanh trên). */
  function navOpen(on) {
    document.body.classList.toggle('nav-open', !!on);
    const t = $('#nav-toggle'); if (t) { t.setAttribute('aria-expanded', on ? 'true' : 'false'); t.setAttribute('aria-label', on ? 'Đóng menu' : 'Mở menu'); }
  }
  if ($('#nav-toggle')) $('#nav-toggle').onclick = e => { e.stopPropagation(); navOpen(!document.body.classList.contains('nav-open')); };
  document.addEventListener('click', e => {
    if (e.target.closest('[data-changepw]')) { navOpen(false); $('#btn-changepw').click(); return; }
    if (document.body.classList.contains('nav-open') && !e.target.closest('#side') && !e.target.closest('#nav-toggle')) navOpen(false);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('nav-open')) navOpen(false); });
  $$('.side a').forEach(a => a.addEventListener('click', () => navOpen(false)));
  function route() {
    const parts = (location.hash.replace(/^#/, '') || 'dashboard').split('/').map(decodeURIComponent);
    let page = parts[0];
    if (!pageAllowed(page)) page = 'dashboard';
    $$('.side a').forEach(a => a.classList.toggle('active', a.dataset.nav === (page === 'grade' ? 'candidates' : page)));
    const cur = $('.side a.active'); if ($('#nav-cur')) $('#nav-cur').textContent = page === 'grade' ? 'Chấm bài' : (cur ? cur.textContent : 'Tổng quan');
    navOpen(false);
    const fn = { dashboard: viewDashboard, candidates: () => viewCandidates(parts[1]), groups: viewGroups, tests: viewTests,
      admins: viewAdmins, logs: viewLogs, settings: viewSettings, grade: () => viewGrade(parts[1], parts[2], parts[3] === 'file' ? parts[4] : '') }[page] || viewDashboard;
    $('#panel').innerHTML = '<p class="muted">Đang tải…</p>';
    fn();
  }

  /* ------------------------------ dashboard ------------------------------ */
  /* Tổng quan: thẻ số liệu bấm được → danh sách tương ứng; lọc theo bài test + thời gian. Trạng thái lọc giữ trong phiên. */
  const DASH_KEY = 'rt_dash';
  const dashState = () => { try { return Object.assign({ tab: 'to_grade', test: '', range: 'all', from: '', to: '' }, JSON.parse(sessionStorage.getItem(DASH_KEY) || '{}')); } catch (_) { return { tab: 'to_grade', test: '', range: 'all', from: '', to: '' }; } };
  const saveDash = st => { try { sessionStorage.setItem(DASH_KEY, JSON.stringify(st)); } catch (_) {} };
  const RANGES = [['all', 'Mọi thời gian'], ['today', 'Hôm nay'], ['7d', '7 ngày qua'], ['30d', '30 ngày qua'], ['month', 'Tháng này'], ['lastmonth', 'Tháng trước'], ['custom', 'Tuỳ chọn khoảng ngày…']];
  /** [from, to) theo giờ máy người dùng; null = không giới hạn. */
  function rangeBounds(st) {
    const d0 = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }, now = new Date(), today = d0(now), day = 864e5;
    switch (st.range) {
      case 'today': return [today, new Date(+today + day)];
      case '7d': return [new Date(+today - 6 * day), new Date(+today + day)];
      case '30d': return [new Date(+today - 29 * day), new Date(+today + day)];
      case 'month': return [new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 1)];
      case 'lastmonth': return [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 1)];
      case 'custom': return [st.from ? d0(st.from + 'T00:00') : null, st.to ? new Date(+d0(st.to + 'T00:00') + day) : null];
      default: return [null, null];
    }
  }
  async function viewDashboard() {
    const r = await call('adminDashboard'); if (!r.ok) return;
    A.aiReady = !!(r.ai && r.ai.ready); A.dash = r;
    renderDashboard();
  }
  function renderDashboard() {
    const r = A.dash, s = r.stats, st = dashState();
    const graded = r.graded || [], toGrade = r.to_grade || [], inProg = r.in_progress || [];
    // danh sách bài test có trong dữ liệu
    const tests = {}; toGrade.concat(graded, inProg).forEach(x => { tests[x.test_id] = x.test_name || x.test_id; });
    const [from, to] = rangeBounds(st);
    const inRange = iso => { if (!from && !to) return true; if (!iso) return false; const t = new Date(iso); return (!from || t >= from) && (!to || t < to); };
    const keep = (x, dateField) => (!st.test || x.test_id === st.test) && inRange(x[dateField]);
    const L = {
      to_grade: toGrade.filter(x => keep(x, 'submitted_at')),
      graded: graded.filter(x => keep(x, 'submitted_at')),
      in_progress: inProg.filter(x => keep(x, 'started_at'))
    };
    L.submitted = L.to_grade.map(x => Object.assign({ _st: 'to_grade' }, x)).concat(L.graded.map(x => Object.assign({ _st: 'graded' }, x)))
      .sort((a, b) => new Date(b.submitted_at || 0) - new Date(a.submitted_at || 0));
    const filtered = !!(st.test || st.range !== 'all');
    const card = (key, k, v, tip, hl) => '<button type="button" class="stat' + (hl ? ' hl' : '') + (st.tab === key ? ' on' : '') + '" data-tab="' + key + '" aria-pressed="' + (st.tab === key) + '" title="' + esc(tip) + '"><div class="k">' + k + '</div><div class="v">' + v + '</div></button>';
    const link = (href, k, v, tip, hl) => '<a class="stat link" href="' + href + '" title="' + esc(tip) + '"><div class="k">' + k + ' ↗</div><div class="v">' + v + '</div></a>';
    const sub = n => filtered ? '<small> / ' + n + '</small>' : '';
    $('#panel').innerHTML = '<div class="panel-head"><h1>Tổng quan</h1></div>' +
      '<div class="stats">' +
        card('to_grade', 'Cần chấm', L.to_grade.length + sub(s.to_grade), 'Bài đã nộp, chưa hoàn tất chấm', L.to_grade.length > 0) +
        card('graded', 'Đã chấm', L.graded.length + sub(s.graded), 'Bài đã hoàn tất chấm') +
        card('in_progress', 'Đang làm bài', L.in_progress.length + sub(s.in_progress), 'Ứng viên đang làm bài') +
        card('submitted', 'Đã nộp', L.submitted.length + sub(s.submitted), 'Tất cả bài đã nộp (chờ chấm + đã chấm)') +
        link('#candidates/ACTIVE', 'Ứng viên', s.active_candidates + '<small> / ' + s.candidates + '</small>', 'Ứng viên đang hoạt động / tổng số – mở trang Ứng viên') +
        link('#candidates/LOCKED', 'Bị khoá', s.locked_candidates, 'Tài khoản ứng viên bị khoá – mở trang Ứng viên', s.locked_candidates > 0) +
        link('#tests', 'Bài test', s.tests, 'Bài test đang mở') + link('#groups', 'Nhóm', s.groups, 'Nhóm bài test') +
      '</div>' +
      '<div class="toolbar dash-filter">' +
        '<label class="f-inline">Bài test<select id="d-test"><option value="">Tất cả bài test</option>' + Object.keys(tests).sort().map(id => '<option value="' + esc(id) + '"' + (st.test === id ? ' selected' : '') + '>' + esc(tests[id]) + ' (' + esc(id) + ')</option>').join('') + '</select></label>' +
        '<label class="f-inline">' + (st.tab === 'in_progress' ? 'Ngày bắt đầu' : 'Ngày nộp') + '<select id="d-range">' + RANGES.map(([v, t]) => '<option value="' + v + '"' + (st.range === v ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
        (st.range === 'custom' ? '<label class="f-inline">Từ<input type="date" id="d-from" value="' + esc(st.from) + '"></label><label class="f-inline">Đến<input type="date" id="d-to" value="' + esc(st.to) + '"></label>' : '') +
        (filtered ? '<button type="button" class="btn xs ghost" id="d-clear">Xoá lọc</button>' : '') +
      '</div>' +
      '<div id="dash-list"></div>';
    const title = { to_grade: 'Bài chờ chấm', graded: 'Bài đã chấm', in_progress: 'Đang làm bài', submitted: 'Bài đã nộp' }[st.tab] || 'Bài chờ chấm';
    const scoreCell = x => '<b>' + (x.total_score == null ? 0 : x.total_score) + '</b> / ' + (x.max_score == null ? '—' : x.max_score) +
      (x.max_score ? ' <span class="sub">(' + Math.round((x.total_score || 0) / x.max_score * 100) + '%)</span>' : '');
    const nameCell = x => esc(x.full_name) + '<div class="sub">' + esc(x.candidate_id) + '</div>';
    const gradeLink = (x, label, cls) => can('candidates_view', 'grade') ? '<a class="btn xs ' + (cls || '') + '" href="#grade/' + encodeURIComponent(x.candidate_id) + '/' + encodeURIComponent(x.test_id) + '">' + label + '</a>' : '';
    let html = '';
    if (st.tab === 'graded') {
      html = '<div class="h2-row"><h2>' + title + ' <span class="sub">(' + L.graded.length + ')</span></h2></div>' + table(['Ứng viên', 'Bài test', 'Nộp lúc · thời gian làm', 'Điểm', 'Rời tab', 'Nhận xét', 'Chấm bởi', ''], L.graded.map(x => [
        nameCell(x), esc(x.test_name), fmt(x.submitted_at) + timeSub(x), scoreCell(x), behaviorCell(x), x.ai ? aiCellInner(x) : '<span class="sub">—</span>',
        esc(x.graded_by || '—') + '<div class="sub">' + fmt(x.graded_at) + '</div>',
        '<div class="actions">' + (can('grade') ? '<button class="btn xs" data-result="' + esc(x.candidate_id) + '|' + esc(x.test_id) + '">Xuất kết quả</button>' : '') + gradeLink(x, 'Xem bài', 'primary') + '</div>']));
    } else if (st.tab === 'in_progress') {
      html = '<h2>' + title + ' <span class="sub">(' + L.in_progress.length + ')</span></h2>' + table(['Ứng viên', 'Bài test', 'Bắt đầu', 'Hạn nộp', 'Rời tab', ''], L.in_progress.map(x => [
        nameCell(x), esc(x.test_name), fmt(x.started_at), fmt(x.deadline_at) + (u => u ? '<div class="sub">đã làm ' + mins(u.used) + ' · ' + (u.left > 0 ? 'còn ' + mins(u.left) : '<span class="t-warn">quá hạn</span>') + (u.ext ? ' · gia hạn +' + mins(u.ext) : '') + '</div>' : '')(timeUse(x)), String(x.tab_switch_count || 0),
        can('attempts_manage') ? '<button class="btn xs" data-extend="' + esc(x.candidate_id) + '|' + esc(x.test_id) + '">Gia hạn</button>' : '']));
    } else if (st.tab === 'submitted') {
      html = '<h2>' + title + ' <span class="sub">(' + L.submitted.length + ')</span></h2>' + table(['Ứng viên', 'Bài test', 'Nộp lúc · thời gian làm', 'Trạng thái chấm', 'Điểm', 'Nhận xét', ''], L.submitted.map(x => [
        nameCell(x), esc(x.test_name), fmt(x.submitted_at) + timeSub(x),
        x._st === 'graded' ? '<span class="pill active">Đã chấm</span><div class="sub">' + esc(x.graded_by || '') + '</div>' : '<span class="pill warn">Chờ chấm</span>',
        scoreCell(x), x.ai ? aiCellInner(x) : '<span class="sub">—</span>',
        '<div class="actions">' + gradeLink(x, x._st === 'graded' ? 'Xem bài' : (can('grade') ? 'Chấm bài' : 'Xem bài'), 'primary') + '</div>']));
    } else {
      const nDraft = L.to_grade.filter(x => x.claude_draft).length;
      html = '<div class="h2-row"><h2>' + title + ' <span class="sub">(' + L.to_grade.length + ')</span></h2>' + (nDraft && can('grade') ? '<button class="btn sm primary" id="imp-all">✦ Nhập nháp Claude (' + nDraft + ' bài)</button>' : '') + '</div>' +
        table(['Ứng viên', 'Bài test', 'Nộp lúc · thời gian làm', 'Điểm', 'Rời tab', 'AI nhận xét', ''], L.to_grade.map(x => [
        nameCell(x), esc(x.test_name), fmt(x.submitted_at) + timeSub(x),
        (x.ai ? '<b>' + x.total_score + '</b> / ' + x.max_score + '<div class="sub">tự động ' + (x.auto_score || 0) + ' + AI nháp</div>'
              : (x.auto_score == null ? 0 : x.auto_score) + ' / ' + (x.max_score == null ? '—' : x.max_score) + '<div class="sub">tự động</div>'),
        behaviorCell(x), aiCell(x),
        '<div class="actions">' + (can('grade') && x.claude_draft ? '<button class="btn xs" data-imp="' + esc(x.candidate_id) + '|' + esc(x.test_id) + '">Nhập nháp Claude</button>' : '') + (can('grade') && A.aiReady ? '<button class="btn xs" data-ai="' + esc(x.candidate_id) + '|' + esc(x.test_id) + '">' + (x.ai ? 'AI chấm lại' : '✦ AI chấm') + '</button>' : '') +
        gradeLink(x, can('grade') ? 'Chấm bài' : 'Xem bài', 'primary') + '</div>']));
    }
    $('#dash-list').innerHTML = html;
    // sự kiện: thẻ, lọc
    const set = patch => { saveDash(Object.assign(dashState(), patch)); renderDashboard(); };
    $$('[data-tab]').forEach(b => b.onclick = () => set({ tab: b.dataset.tab }));
    $('#d-test').onchange = e => set({ test: e.target.value });
    $('#d-range').onchange = e => set({ range: e.target.value });
    if ($('#d-from')) { $('#d-from').onchange = e => set({ from: e.target.value }); $('#d-to').onchange = e => set({ to: e.target.value }); }
    if ($('#d-clear')) $('#d-clear').onclick = () => set({ test: '', range: 'all', from: '', to: '' });
    $$('[data-extend]').forEach(b => b.onclick = () => extendAttempt(...b.dataset.extend.split('|')).then(ok => ok && viewDashboard()));
    $$('[data-result]').forEach(b => b.onclick = async () => {
      const [cid, tid] = b.dataset.result.split('|'); b.disabled = true;
      const x = await call('adminGetAttempt', { candidate_id: cid, test_id: tid }); b.disabled = false; if (x.ok) exportResult(x);
    });
    $$('[data-imp]').forEach(b => b.onclick = async () => {
      const [cid, tid] = b.dataset.imp.split('|');
      if (await importDrafts({ candidate_id: cid, test_id: tid }, b)) viewDashboard();
    });
    if ($('#imp-all')) $('#imp-all').onclick = async () => {
      if (!(await confirmBox('Nhập nháp Claude', '<p>Điền điểm nháp và nhận xét Claude vào các bài có nháp. Câu bạn đã chấm tay được <b>giữ nguyên</b>. Bài vẫn nằm ở "Bài chờ chấm" để bạn duyệt.</p>', 'Nhập nháp'))) return;
      if (await importDrafts({}, $('#imp-all'))) viewDashboard();
    };
    $$('[data-ai]').forEach(b => b.onclick = async () => {
      const [cid, tid] = b.dataset.ai.split('|');
      if (await aiGrade(cid, tid, b)) viewDashboard();
    });
  }

  /* ------------------------------ AI chấm bài ------------------------------ */
  const REC_CLS = { 'Đề xuất phỏng vấn': 'active', 'Cân nhắc': 'warn', 'Không đạt': 'disabled' };
  function behaviorCell(x) {
    const n = x.tab_switch_count || 0, flags = [];
    if (x.copy_blocked) flags.push('sao chép ' + x.copy_blocked);
    if (x.paste) flags.push('dán ' + x.paste);
    return '<b' + (n >= 5 ? ' style="color:var(--err)"' : n >= 2 ? ' style="color:var(--warn)"' : '') + '>' + n + '</b> lần' +
      (x.away_secs ? '<div class="sub">' + dur(x.away_secs) + '</div>' : '') + (flags.length ? '<div class="sub" style="color:var(--err)">' + flags.join(' · ') + '</div>' : '');
  }
  function aiCell(x) {
    const cd = x.claude_draft ? '<div class="cd-flag" title="Claude đã chấm nháp trong chat, chưa nhập vào bài">✦ Có nháp Claude chưa nhập</div>' : '';
    if (!x.ai) return cd || ('<span class="sub">' + (A.aiReady ? 'Chưa chấm AI' : 'AI chưa cấu hình') + '</span>');
    return aiCellInner(x) + cd;
  }
  function aiCellInner(x) {
    if (!x.ai) return '<span class="sub">' + (A.aiReady ? 'Chưa chấm AI' : 'AI chưa cấu hình') + '</span>';
    const s = String(x.ai.summary || '');
    return '<span class="pill ' + (REC_CLS[x.ai.recommendation] || '') + '">' + esc(x.ai.recommendation) + '</span>' +
      '<div class="ai-sum" title="' + esc(s) + '">' + esc(s.length > 110 ? s.slice(0, 108) + '…' : s) + '</div>';
  }
  /** Gọi AI chấm 1 bài → lưu nháp. Trả true nếu thành công. */
  async function aiGrade(cid, tid, btn, overwrite) {
    const old = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'AI đang chấm…'; }
    const slow = setTimeout(() => toast('AI đang đọc bài, thường mất 20–40 giây…'), 1500);
    const r = await api('adminAiGrade', { candidate_id: cid, test_id: tid, overwrite: !!overwrite });
    clearTimeout(slow);
    if (btn) { btn.disabled = false; btn.textContent = old; }
    if (!r.ok) { toast(errText(r) + (r.detail && r.error !== 'BAD_INPUT' ? ': ' + r.detail : ''), 'err'); return false; }
    toast('AI đã chấm nháp ' + r.review.filled + ' câu' + (r.review.kept ? ', giữ nguyên ' + r.review.kept + ' câu đã chấm tay' : '') + ' · tổng ' + r.total_score + '/' + r.max_score + ' · ' + r.review.recommendation, 'ok');
    return true;
  }
  /** Nhập nháp Claude (sheet Claude_Drafts) vào 1 bài hoặc tất cả. */
  async function importDrafts(payload, btn) {
    const old = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Đang nhập…'; }
    const r = await api('adminImportDrafts', payload);
    if (btn) { btn.disabled = false; btn.textContent = old; }
    if (!r.ok) { toast(errText(r) + (r.detail ? ': ' + r.detail : ''), 'err'); return false; }
    const n = r.imported.length, e = r.errors.length;
    if (!n) { toast(e ? r.errors[0].error : 'Không có nháp mới', 'err'); return false; }
    const kept = r.imported.reduce((s, x) => s + x.kept, 0);
    toast('Đã nhập nháp Claude cho ' + n + ' bài' + (n === 1 ? ' · tổng ' + r.imported[0].total_score + '/' + r.imported[0].max_score + ' · ' + r.imported[0].recommendation : '') +
      (kept ? ' · giữ nguyên ' + kept + ' câu đã chấm tay' : '') + (e ? ' · ' + e + ' bài lỗi' : ''), e ? 'err' : 'ok');
    return true;
  }
  function aiPanel(v) {
    if (!v) return '';
    const li = a => a && a.length ? '<ul>' + a.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '<p class="sub">—</p>';
    return '<div class="ai-panel"><div class="ai-top"><b>✦ Nhận xét của AI</b> <span class="pill ' + (REC_CLS[v.recommendation] || '') + '">' + esc(v.recommendation) + '</span>' +
      '<span class="sub">Gợi ý tổng ' + v.suggested_total + ' / ' + v.max_score + ' · ' + (v.source === 'sheet' ? 'Claude (chat) · ' : '') + esc(v.model) + ' · ' + fmt(v.at) + ' · ' + esc(v.by) + '</span></div>' +
      '<p>' + esc(v.summary) + '</p><div class="ai-cols"><div><b>Điểm mạnh</b>' + li(v.strengths) + '</div><div><b>Điểm cần lưu ý</b>' + li(v.weaknesses) + '</div></div>' +
      (v.integrity_note ? '<p class="ai-int"><b>Hành vi làm bài:</b> ' + esc(v.integrity_note) + '</p>' : '') +
      '<p class="sub">Điểm AI là <b>bản nháp</b> (nhận xét bắt đầu bằng "AI:"). Hãy xem lại từng câu trước khi bấm "Lưu &amp; hoàn tất chấm".</p></div>';
  }

  function table(headers, rows, rowClass) {
    if (!rows.length) return '<div class="tbl-wrap"><div class="empty">Chưa có dữ liệu.</div></div>';
    const lbl = headers.map(h => String(h).replace(/<[^>]*>/g, '').trim());   // nhãn cho dạng thẻ trên điện thoại
    return '<div class="tbl-wrap as-cards"><table class="data cards"><thead><tr>' + headers.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map((r, i) => '<tr' + (rowClass ? ' class="' + (rowClass(i) || '') + '"' : '') + '>' + r.map((c, j) => '<td data-label="' + esc(lbl[j] || '') + '"><div class="cv">' + c + '</div></td>').join('') + '</tr>').join('') + '</tbody></table></div>';
  }

  /* ------------------------------ candidates ------------------------------ */
  async function loadRefs() {
    const g = await call('adminListGroups'); if (g.ok) { A.groups = g.groups; A.tests = g.tests; }
  }

  const CAND_KEY = 'rt_cand';
  const candState = () => { try { return JSON.parse(sessionStorage.getItem(CAND_KEY) || '{}'); } catch (_) { return {}; } };
  async function viewCandidates(preset) {
    const [r] = await Promise.all([call('adminListCandidates'), loadRefs()]);
    if (!r.ok) return;
    A.candidates = r.candidates;
    $('#panel').innerHTML = '<div class="panel-head"><h1>Ứng viên</h1>' +
      (can('candidates_edit') ? '<button class="btn primary" id="btn-new-cand">+ Thêm ứng viên</button>' : '') + '</div>' +
      '<div class="toolbar" style="margin-bottom:12px"><input id="f-q" placeholder="Tìm tên, username, email…">' +
      '<select id="f-group"><option value="">Tất cả nhóm</option>' + A.groups.map(g => '<option value="' + esc(g.group_id) + '">' + esc(g.group_name) + '</option>').join('') + '</select>' +
      '<select id="f-test"><option value="">Tất cả bài test</option>' + (A.tests || []).map(t => '<option value="' + esc(t.test_id) + '">' + esc(t.test_name) + ' (' + esc(t.test_id) + ')</option>').join('') + '</select>' +
      '<select id="f-status"><option value="">Đang dùng (ẩn lưu trữ)</option>' +
      '<optgroup label="Tài khoản"><option value="ACTIVE">Hoạt động</option><option value="LOCKED">Bị khoá</option><option value="DISABLED">Vô hiệu</option></optgroup>' +
      '<optgroup label="Bài test"><option value="TO_GRADE">Có bài chờ chấm</option><option value="GRADED">Có bài đã chấm</option><option value="IN_PROGRESS">Có bài đang làm</option><option value="NOT_STARTED">Chưa làm bài nào</option></optgroup>' +
      '<optgroup label="Khác"><option value="ARCHIVED">Đã lưu trữ</option><option value="ALL">Tất cả (gồm lưu trữ)</option></optgroup></select>' +
      '<span class="sub" id="f-count"></span></div>' +
      '<div id="cand-table"></div><div id="cand-foot"></div>';
    const cs = candState();
    ['q', 'group', 'test', 'status'].forEach(k => { const el = $('#f-' + k); if (cs[k] != null && [...(el.options || [{ value: cs[k] }])].some(o => o.value === cs[k])) el.value = cs[k]; });
    if (preset) $('#f-status').value = preset;   // từ thẻ ở Tổng quan (#candidates/LOCKED …)
    ['#f-q', '#f-group', '#f-test', '#f-status'].forEach(s => $(s).addEventListener('input', () => {
      try { sessionStorage.setItem(CAND_KEY, JSON.stringify({ q: $('#f-q').value, group: $('#f-group').value, test: $('#f-test').value, status: $('#f-status').value })); } catch (_) {}
      renderCandTable();
    }));
    if (can('candidates_edit')) $('#btn-new-cand').onclick = () => editCandidate(null);
    renderCandTable();
  }

  function renderCandTable() {
    const q = $('#f-q').value.trim().toLowerCase(), g = $('#f-group').value, st = $('#f-status').value, tf = $('#f-test').value;
    const atts = c => c.attempts.filter(a => !tf || a.test_id === tf);
    const ATT = {
      TO_GRADE: c => atts(c).some(a => a.status === 'SUBMITTED' && !a.graded),
      GRADED: c => atts(c).some(a => a.status === 'SUBMITTED' && a.graded),
      IN_PROGRESS: c => atts(c).some(a => a.status === 'IN_PROGRESS'),
      NOT_STARTED: c => atts(c).length > 0 && atts(c).every(a => a.status === 'NEW')
    };
    const list = A.candidates.filter(c =>
      (!q || [c.full_name, c.username, c.email, c.candidate_id].join(' ').toLowerCase().indexOf(q) >= 0) &&
      (!g || c.group_id === g) &&
      (!tf || c.attempts.some(a => a.test_id === tf)) &&
      (st === 'ALL' || (st === 'ARCHIVED' ? c.status === 'ARCHIVED' : c.status !== 'ARCHIVED' &&
        (!st || (ATT[st] ? ATT[st](c) : c.status === st)))));
    $('#f-count').textContent = list.length + ' ứng viên';
    const nArc = A.candidates.filter(c => c.status === 'ARCHIVED').length;
    $('#cand-foot').innerHTML = nArc && st !== 'ARCHIVED' && st !== 'ALL'
      ? '<p class="sub" style="margin-top:-12px">' + nArc + ' ứng viên đã lưu trữ đang được ẩn · <a href="#" id="show-arc">Xem</a></p>' : '';
    if ($('#show-arc')) $('#show-arc').onclick = e => { e.preventDefault(); $('#f-status').value = 'ARCHIVED'; renderCandTable(); };
    $('#cand-table').innerHTML = table(['Ứng viên', 'Nhóm', 'Khung giờ làm bài', 'Tài khoản', 'Bài test', ''], list.map(c => [
      '<b>' + esc(c.full_name) + '</b><div class="sub">' + esc(c.candidate_id) + ' · ' + esc(c.username) + (c.email ? ' · ' + esc(c.email) : '') + '</div>',
      esc(c.group_name || c.group_id),
      (c.open_from || c.open_until ? '<div class="small">' + (c.open_from ? fmt(c.open_from) : 'Ngay') + '<br>→ ' + (c.open_until ? fmt(c.open_until) : 'không giới hạn') + '</div>' : '<span class="sub">Không giới hạn</span>'),
      pill(c.status) + (c.failed_logins ? '<div class="sub">sai MK ' + c.failed_logins + ' lần</div>' : ''),
      c.attempts.map(a => '<button class="chip' + (tf && a.test_id === tf ? ' on' : '') + '" data-att="' + esc(c.candidate_id) + '|' + esc(a.test_id) + '">' + esc(a.test_id) + ' ' + pill(a.status) +
        (a.status === 'SUBMITTED' ? ' <b>' + (a.total_score == null ? 0 : a.total_score) + '/' + (a.max_score == null ? '?' : a.max_score) + '</b>' + (a.graded ? ' ✓' : '') : '') + '</button>').join(''),
      !can('candidates_edit') ? '' : c.status === 'ARCHIVED'
        ? '<div class="actions"><button class="btn xs" data-restore="' + esc(c.candidate_id) + '">Khôi phục</button>' +
          (isAdmin() ? '<button class="btn xs danger" data-del="' + esc(c.candidate_id) + '">Xoá vĩnh viễn</button>' : '') + '</div>'
        : '<div class="actions"><button class="btn xs" data-edit="' + esc(c.candidate_id) + '">Sửa</button>' +
        '<button class="btn xs" data-pw="' + esc(c.candidate_id) + '">Cấp lại MK</button>' +
        (c.status === 'DISABLED' || c.status === 'LOCKED'
          ? '<button class="btn xs" data-status="' + esc(c.candidate_id) + '|ACTIVE">' + (c.status === 'LOCKED' ? 'Mở khoá' : 'Kích hoạt') + '</button>'
          : '<button class="btn xs danger" data-status="' + esc(c.candidate_id) + '|DISABLED">Vô hiệu</button>') +
        '<button class="btn xs ghost" data-arc="' + esc(c.candidate_id) + '" title="Ẩn khỏi danh sách và Tổng quan">Lưu trữ</button></div>'
    ]), i => list[i].status === 'ARCHIVED' ? 'archived' : '');
    $$('[data-arc]').forEach(b => b.onclick = () => archiveCandidate(A.candidates.find(c => c.candidate_id === b.dataset.arc)));
    $$('[data-restore]').forEach(b => b.onclick = async () => {
      const r = await call('adminSetCandidateStatus', { candidate_id: b.dataset.restore, status: 'ACTIVE' });
      if (r.ok) { toast('Đã khôi phục ' + b.dataset.restore, 'ok'); refreshCandidates(); }
    });
    $$('[data-del]').forEach(b => b.onclick = () => deleteCandidate(A.candidates.find(c => c.candidate_id === b.dataset.del)));
    $$('[data-edit]').forEach(b => b.onclick = () => editCandidate(A.candidates.find(c => c.candidate_id === b.dataset.edit)));
    $$('[data-pw]').forEach(b => b.onclick = () => resetCandidatePw(A.candidates.find(c => c.candidate_id === b.dataset.pw)));
    $$('[data-status]').forEach(b => b.onclick = () => setCandidateStatus(...b.dataset.status.split('|')));
    $$('[data-att]').forEach(b => b.onclick = () => attemptMenu(...b.dataset.att.split('|')));
  }

  async function editCandidate(c) {
    if (!A.groups.length) { toast('Chưa có nhóm bài test. Hãy tạo nhóm trước.', 'err'); location.hash = '#groups'; return; }
    const isNew = !c; c = c || {};
    const body = '<div class="form-grid">' +
      '<div class="form-sep" style="border:0;margin-top:12px">Thông tin ứng viên</div>' +
      '<label class="full">Họ tên *<input id="c-name" value="' + esc(c.full_name) + '"></label>' +
      '<label>Email<input id="c-email" type="email" value="' + esc(c.email) + '"></label>' +
      '<label>Điện thoại<input id="c-phone" inputmode="tel" value="' + esc(c.phone) + '"></label>' +
      '<div class="form-sep">Tài khoản &amp; bài test</div>' +
      '<label>Tên đăng nhập *<input id="c-user" value="' + esc(c.username) + '" placeholder="vd: ba.nguyenvana" autocomplete="off"><span class="help">a-z, 0-9, dấu . _ -</span></label>' +
      '<label>Nhóm bài test *<select id="c-group">' + A.groups.filter(g => g.active || g.group_id === c.group_id).map(g =>
        '<option value="' + esc(g.group_id) + '"' + (g.group_id === c.group_id ? ' selected' : '') + '>' + esc(g.group_name) + ' (' + g.tests.map(t => esc(t.test_id)).join(', ') + ')</option>').join('') + '</select></label>' +
      '<div class="form-sep">Khung thời gian được làm bài</div>' +
      '<label>Mở từ<input id="c-from" type="datetime-local" value="' + toLocalInput(c.open_from) + '"><span class="help">Để trống = mở ngay</span></label>' +
      '<label>Hạn chót (bắt đầu &amp; nộp)<input id="c-until" type="datetime-local" value="' + toLocalInput(c.open_until) + '">' +
      '<div class="presets"><button type="button" class="btn" data-plus="1">+1 ngày</button><button type="button" class="btn" data-plus="3">+3 ngày</button><button type="button" class="btn" data-plus="7">+7 ngày</button></div></label>' +
      '<span class="help full">Để trống "Hạn chót" = không giới hạn. Bài tự nộp khi hết thời lượng của bài test, hoặc khi tới hạn chót nếu đến trước.</span>' +
      '<div class="form-sep">Ghi chú</div>' +
      '<label class="full" style="margin-top:6px">Ghi chú nội bộ<textarea class="inp" id="c-notes" rows="3" placeholder="Chỉ quản trị viên thấy">' + esc(c.notes) + '</textarea></label></div>' +
      '<div class="error" id="c-err"></div>';
    const p = modal(isNew ? 'Thêm ứng viên' : 'Sửa ứng viên ' + c.candidate_id, body, [{ label: 'Huỷ', value: null }, {
      label: isNew ? 'Tạo & cấp mật khẩu' : 'Lưu', kind: 'primary', onClick: async () => {
        const payload = { candidate_id: c.candidate_id, full_name: $('#c-name').value, email: $('#c-email').value, phone: $('#c-phone').value,
          username: $('#c-user').value, group_id: $('#c-group').value, open_from: fromLocalInput($('#c-from').value),
          open_until: fromLocalInput($('#c-until').value), notes: $('#c-notes').value };
        const how = ($('input[name="c-busy"]:checked') || {}).value;
        const r = await api('adminSaveCandidate', { candidate: payload, on_busy: how });
        if (!r.ok && r.error === 'ATTEMPT_IN_PROGRESS') {   // đổi nhóm khi đang làm dở bài mà nhóm mới không có
          const list = r.attempts.map(x => '<b>' + esc(x.test_name) + '</b> (bắt đầu ' + fmt(x.started_at) + ', hạn nộp ' + fmt(x.deadline_at) + ')').join(', ');
          $('#c-err').innerHTML = '<div class="busy-box"><p>Ứng viên đang làm dở ' + list + '. Nhóm mới không có bài này, cần chọn cách xử lý:</p>' +
            (r.can_manage
              ? '<label class="radio"><input type="radio" name="c-busy" value="submit" checked> <span><b>Nộp luôn bài đang làm</b> – giữ các câu đã trả lời để chấm</span></label>' +
                '<label class="radio"><input type="radio" name="c-busy" value="reset"> <span><b>Huỷ lượt làm dở</b> – xoá câu trả lời và file đã nộp của bài này</span></label>' +
                '<p class="sub">Chọn rồi bấm <b>Lưu</b> lần nữa.</p>'
              : '<p class="sub">Tài khoản của bạn không có quyền xử lý lượt làm bài. Nhờ quản trị viên hoặc đợi ứng viên nộp bài.</p>') + '</div>';
          return false;
        }
        if (!r.ok) { $('#c-err').textContent = errText(r); return false; }
        upsertCandidateLocal(r.candidate);   // hiện ngay trên danh sách, không chờ tải lại
        if (r.password) {
          setTimeout(() => showCredentials('Tài khoản ứng viên', r.username, r.password,
            payload.open_until ? 'Hạn chót: ' + fmt(payload.open_until) : '').then(() => refreshCandidates()), 0);
        } else { toast('Đã lưu', 'ok'); refreshCandidates(); }
      } }], 'md');
    $$('[data-plus]').forEach(b => b.onclick = () => {
      const base = $('#c-from').value ? new Date($('#c-from').value) : new Date();
      base.setDate(base.getDate() + Number(b.dataset.plus)); base.setHours(23, 59, 0, 0);
      $('#c-until').value = toLocalInput(base.toISOString());
    });
    return p;
  }

  function upsertCandidateLocal(c) {
    if (!c) return;
    const i = A.candidates.findIndex(x => x.candidate_id === c.candidate_id);
    if (i >= 0) A.candidates[i] = c; else A.candidates.unshift(c);
    if ($('#cand-table')) renderCandTable();
  }
  /** Tải lại danh sách ngầm, giữ nguyên bộ lọc đang chọn. */
  async function refreshCandidates() {
    const r = await call('adminListCandidates'); if (!r.ok) return;
    A.candidates = r.candidates;
    if ($('#cand-table')) renderCandTable();
  }

  async function resetCandidatePw(c) {
    if (!(await confirmBox('Cấp lại mật khẩu?', '<p>Mật khẩu cũ của <b>' + esc(c.full_name) + '</b> sẽ hết hiệu lực. Tài khoản bị khoá sẽ được mở.</p>', 'Cấp lại'))) return;
    const r = await call('adminResetPassword', { candidate_id: c.candidate_id }); if (!r.ok) return;
    await showCredentials('Mật khẩu mới', r.username, r.password, c.open_until ? 'Hạn chót: ' + fmt(c.open_until) : '');
    refreshCandidates();
  }

  async function archiveCandidate(c) {
    const live = c.attempts.filter(a => a.status === 'IN_PROGRESS');
    const ok = await confirmBox('Lưu trữ ' + c.candidate_id + '?',
      '<p><b>' + esc(c.full_name) + '</b> sẽ bị ẩn khỏi danh sách ứng viên và trang Tổng quan, không đăng nhập được nữa.</p>' +
      (live.length ? '<p class="notice">Đang làm dở <b>' + live.map(a => esc(a.test_id)).join(', ') + '</b>: bài sẽ được <b>nộp luôn</b>.</p>' : '') +
      '<p class="sub">Bài làm và điểm vẫn giữ nguyên. Xem lại bằng bộ lọc <b>Đã lưu trữ</b>; có thể <b>Khôi phục</b> bất cứ lúc nào.</p>', 'Lưu trữ');
    if (!ok) return;
    const r = await call('adminSetCandidateStatus', { candidate_id: c.candidate_id, status: 'ARCHIVED' });
    if (r.ok) { toast('Đã lưu trữ ' + c.candidate_id, 'ok'); refreshCandidates(); }
  }

  function deleteCandidate(c) {
    const n = c.attempts.filter(a => a.status !== 'NEW').length;
    return modal('Xoá vĩnh viễn ' + c.candidate_id + '?',
      '<p>Xoá hẳn <b>' + esc(c.full_name) + '</b> (' + esc(c.username) + ')' + (n ? ' cùng <b>' + n + ' lượt làm bài</b>, toàn bộ câu trả lời, điểm và file đã nộp' : '') + '.</p>' +
      '<p class="notice"><b>Không khôi phục được.</b> Nếu chỉ muốn ẩn đi, hãy giữ ở trạng thái Lưu trữ.</p>' +
      '<label>Gõ <b class="mono">' + esc(c.candidate_id) + '</b> để xác nhận<input id="del-confirm" autocomplete="off"></label><div class="error" id="del-err"></div>',
      [{ label: 'Huỷ', value: null }, { label: 'Xoá vĩnh viễn', kind: 'primary danger', onClick: async () => {
        const r = await api('adminDeleteCandidate', { candidate_id: c.candidate_id, confirm: $('#del-confirm').value });
        if (!r.ok) { $('#del-err').textContent = errText(r); return false; }
        A.candidates = A.candidates.filter(x => x.candidate_id !== c.candidate_id);
        toast('Đã xoá ' + c.candidate_id, 'ok'); refreshCandidates();
      } }], 'md');
  }

  async function setCandidateStatus(id, status) {
    if (status === 'DISABLED' && !(await confirmBox('Vô hiệu hoá tài khoản?', '<p>Ứng viên sẽ bị đăng xuất và không đăng nhập được nữa. Bài đã làm vẫn giữ nguyên.</p>', 'Vô hiệu', true))) return;
    const r = await call('adminSetCandidateStatus', { candidate_id: id, status: status });
    if (r.ok) { toast('Đã cập nhật', 'ok'); refreshCandidates(); }
  }

  async function attemptMenu(cid, tid) {
    const c = A.candidates.find(x => x.candidate_id === cid); const a = c.attempts.find(x => x.test_id === tid);
    const info = '<p><b>' + esc(c.full_name) + '</b> · ' + esc(a.test_name) + ' · ' + pill(a.status) + '</p>' +
      (a.status !== 'NEW' ? '<p class="small">' + timeBlock(a) +
        '<br>Rời tab: ' + (a.tab_switch_count || 0) + ' lần' + (a.status === 'SUBMITTED' ? '<br>Điểm: ' + (a.total_score || 0) + '/' + a.max_score + (a.graded ? ' (đã chấm)' : ' (chưa chấm xong)') : '') + '</p>' : '<p class="muted">Ứng viên chưa bắt đầu bài này.</p>');
    const btns = [{ label: 'Đóng', value: null }];
    if (can('attempts_manage') && a.status !== 'NEW') btns.push({ label: 'Cho làm lại từ đầu', kind: 'ghost danger', value: 'reset' });
    if (can('attempts_manage') && a.status === 'IN_PROGRESS') btns.push({ label: 'Gia hạn', kind: 'ghost', value: 'extend' });
    if (a.status === 'SUBMITTED' && can('grade')) btns.push({ label: 'Xuất kết quả .docx', kind: 'ghost', value: 'result' });
    if (a.status !== 'NEW') btns.push({ label: a.status === 'SUBMITTED' ? 'Xem & chấm bài' : 'Xem bài đang làm', kind: 'primary', value: 'grade' });
    const v = await modal('Lượt làm bài', info, btns, 'md');
    if (v === 'result') { const r = await call('adminGetAttempt', { candidate_id: cid, test_id: tid }); if (r.ok) exportResult(r); return; }
    if (v === 'grade') location.hash = '#grade/' + encodeURIComponent(cid) + '/' + encodeURIComponent(tid);
    if (v === 'extend' && await extendAttempt(cid, tid)) refreshCandidates();
    if (v === 'reset' && await confirmBox('Cho làm lại từ đầu?', '<p>Toàn bộ câu trả lời, điểm và file đính kèm của lượt này sẽ bị xoá. Không hoàn tác được.</p>', 'Xoá & cho làm lại', true)) {
      const r = await call('adminResetAttempt', { candidate_id: cid, test_id: tid }); if (r.ok) { toast('Đã xoá lượt làm bài', 'ok'); refreshCandidates(); }
    }
  }

  async function extendAttempt(cid, tid) {
    let minutes = null;
    const v = await modal('Gia hạn thời gian làm bài', '<label>Số phút cộng thêm (1–240)<input id="ext-min" type="number" min="1" max="240" value="15"></label>',
      [{ label: 'Huỷ', value: null }, { label: 'Gia hạn', kind: 'primary', onClick: () => { minutes = Number($('#ext-min').value); } }], 'md');
    if (!v) return false;
    const r = await call('adminExtendAttempt', { candidate_id: cid, test_id: tid, minutes: minutes });
    if (r.ok) toast('Hạn nộp mới: ' + fmt(r.deadline_at), 'ok');
    return r.ok;
  }

  /* ------------------------------ groups ------------------------------ */
  async function viewGroups() {
    await loadRefs();
    $('#panel').innerHTML = '<div class="panel-head"><h1>Nhóm bài test</h1>' + (can('groups_edit') ? '<button class="btn primary" id="btn-new-group">+ Tạo nhóm</button>' : '') + '</div>' +
      '<p class="muted small">Ứng viên được gán vào 1 nhóm và chỉ thấy các bài test trong nhóm đó, theo đúng thứ tự.</p>' +
      table(['Mã nhóm', 'Tên nhóm', 'Bài test (theo thứ tự)', 'Ứng viên', 'Trạng thái', ''], A.groups.map(g => [
        '<span class="mono">' + esc(g.group_id) + '</span>', esc(g.group_name) + (g.description ? '<div class="sub">' + esc(g.description) + '</div>' : ''),
        g.tests.map((t, i) => (i + 1) + '. ' + esc(t.test_name) + ' <span class="sub">(' + esc(t.test_id) + ')</span>' + (t.active ? '' : ' <span class="pill bad">bài test đang tắt</span>')).join('<br>'),
        String(g.candidate_count), g.active ? pill('ACTIVE') : pill('DISABLED'),
        can('groups_edit') ? '<button class="btn xs" data-group="' + esc(g.group_id) + '">Sửa</button>' : '']));
    if (can('groups_edit')) {
      $('#btn-new-group').onclick = () => editGroup(null);
      $$('[data-group]').forEach(b => b.onclick = () => editGroup(A.groups.find(g => g.group_id === b.dataset.group)));
    }
  }

  async function editGroup(g) {
    if (!A.tests.length) { toast('Chưa có bài test. Hãy import bài test trước.', 'err'); location.hash = '#tests'; return; }
    const isNew = !g; g = g || { test_ids: [], active: true };
    let sel = g.test_ids.slice();
    const render = () => {
      $('#g-list').innerHTML = sel.map((id, i) => { const t = A.tests.find(x => x.test_id === id) || { test_name: id };
        return '<li><span>' + (i + 1) + '. ' + esc(t.test_name) + ' <span class="sub">' + esc(id) + '</span></span><span class="actions">' +
          '<button type="button" class="btn xs" data-mv="' + i + '|-1"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button type="button" class="btn xs" data-mv="' + i + '|1"' + (i === sel.length - 1 ? ' disabled' : '') + '>↓</button>' +
          '<button type="button" class="btn xs danger" data-rm="' + i + '">Bỏ</button></span></li>'; }).join('') || '<li class="muted">Chưa chọn bài test nào.</li>';
      $('#g-add').innerHTML = '<option value="">+ Thêm bài test…</option>' + A.tests.filter(t => sel.indexOf(t.test_id) < 0).map(t =>
        '<option value="' + esc(t.test_id) + '">' + esc(t.test_name) + ' (' + esc(t.test_id) + ')' + (t.active ? '' : ' – đang tắt') + '</option>').join('');
      $$('[data-mv]').forEach(b => b.onclick = () => { const [i, d] = b.dataset.mv.split('|').map(Number); [sel[i], sel[i + d]] = [sel[i + d], sel[i]]; render(); });
      $$('[data-rm]').forEach(b => b.onclick = () => { sel.splice(Number(b.dataset.rm), 1); render(); });
    };
    const p = modal(isNew ? 'Tạo nhóm bài test' : 'Sửa nhóm ' + g.group_id,
      '<div class="form-grid"><label>Mã nhóm *<input id="g-id" value="' + esc(g.group_id) + '"' + (isNew ? ' placeholder="vd: BA-VONG2"' : ' disabled') + '></label>' +
      '<label>Tên nhóm *<input id="g-name" value="' + esc(g.group_name) + '"></label>' +
      '<label class="full">Mô tả<input id="g-desc" value="' + esc(g.description) + '"></label></div>' +
      '<label>Bài test trong nhóm</label><ul class="order-list" id="g-list"></ul><select id="g-add"></select>' +
      '<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="g-active"' + (g.active ? ' checked' : '') + ' style="width:auto"> Nhóm đang hoạt động</label>' +
      '<div class="error" id="g-err"></div>',
      [{ label: 'Huỷ', value: null }, { label: 'Lưu', kind: 'primary', onClick: async () => {
        const r = await api('adminSaveGroup', { group: { group_id: $('#g-id').value, group_name: $('#g-name').value, description: $('#g-desc').value, test_ids: sel, active: $('#g-active').checked } });
        if (!r.ok) { $('#g-err').textContent = errText(r); return false; }
        toast('Đã lưu nhóm', 'ok'); viewGroups();
      } }], 'md');
    $('#g-add').onchange = e => { if (e.target.value) { sel.push(e.target.value); render(); } };
    render();
    return p;
  }

  /* ------------------------------ xuất câu hỏi ra Word ------------------------------ */
  const stripHtml = h => new DOMParser().parseFromString(String(h || ''), 'text/html').body.textContent || '';   // tài liệu DOMParser không chạy script / không tải ảnh
  const TYPE_SHORT = { mcq_single: 'TN', mcq_multi: 'TN nhiều', text: 'Tự luận', code: 'Code', file: 'File' };
  /**
   * Chọn 1 hay nhiều câu của 1 bộ đề → file .docx chỉ chứa ĐỀ (không đáp án / tiêu chí chấm),
   * để gửi ứng viên làm bổ sung qua email. ctx: { test, questions, candidate?, preselect? }
   */
  function exportQuestions(ctx) {
    const qs = ctx.questions.map((q, i) => Object.assign({}, q, { no: i + 1 }));
    const pre = new Set(ctx.preselect && ctx.preselect.length ? ctx.preselect : []);
    const c = ctx.candidate || {};
    let lastSec = null;
    const list = qs.map(q => {
      const sec = q.section && q.section !== lastSec ? '<div class="ex-sec">' + esc(q.section) + '</div>' : ''; lastSec = q.section || lastSec;
      return sec + '<label class="ex-q"><input type="checkbox" value="' + esc(q.question_id) + '"' + (pre.has(q.question_id) ? ' checked' : '') + '>' +
        '<span class="ex-no">' + q.no + '</span><span class="ex-t">' + esc(q.title || q.question_id) + '</span>' +
        '<span class="ex-m">' + (TYPE_SHORT[q.type] || q.type) + ' · ' + q.max_score + 'đ</span></label>';
    }).join('');
    const quick = '<div class="quick ex-quick"><button type="button" class="btn xs" data-ex="all">Tất cả</button><button type="button" class="btn xs" data-ex="open">Chỉ tự luận &amp; code</button>' +
      (ctx.preselect ? '<button type="button" class="btn xs" data-ex="blank">Câu bỏ trống (' + ctx.preselect.length + ')</button>' : '') +
      '<button type="button" class="btn xs" data-ex="none">Bỏ chọn</button></div>';
    const html =
      '<p class="help" style="margin-top:0">File Word chỉ chứa <b>đề</b>, không có đáp án hay tiêu chí chấm. Tạo ngay trên trình duyệt, không lưu lên hệ thống.</p>' +
      '<div class="form-grid">' +
      '<label>Họ tên ứng viên<input id="ex-name" value="' + esc(c.full_name || '') + '" placeholder="Để trống: ứng viên tự điền"></label>' +
      '<label>Mã ứng viên<input id="ex-id" value="' + esc(c.candidate_id || '') + '" placeholder="VD: C0005"></label>' +
      '<label>Thời gian nhận đề<input id="ex-issued" placeholder="VD: 09:00 17/12/2026"></label>' +
      '<label>Hạn nộp bài<input id="ex-deadline" placeholder="VD: 17:00 18/12/2026"></label></div>' +
      '<div class="form-sep">Chọn câu xuất <span class="sub" id="ex-sum"></span></div>' + quick +
      '<div class="ex-list">' + list + '</div>' +
      '<div class="form-sep">Hướng dẫn</div>' +
      '<label>Hướng dẫn của đề <span class="sub">(lấy từ bài test, sửa được cho file này)</span><textarea id="ex-ins" rows="5">' + esc(ctx.test.instructions || '') + '</textarea></label>' +
      '<label class="check"><input type="checkbox" id="ex-sup" checked> Thêm mục "Làm bổ sung qua email" (lý do, cách trả lời, cách đặt tên file)</label>' +
      '<label>Ghi chú thêm cho ứng viên <span class="sub">(tuỳ chọn)</span><textarea id="ex-note" rows="2" placeholder="VD: Gửi lại vào email tuyendung@…"></textarea></label>';
    const picked = () => $$('#modal-body .ex-q input:checked').map(i => i.value);
    const isOpen = q => q.type === 'text' || q.type === 'code' || q.type === 'file';
    const sameSet = (a, b) => a.size === b.size && [...a].every(x => b.has(x));
    /** Cập nhật tổng + TRẠNG THÁI ĐANG CHỌN (bền, không phụ thuộc rê chuột): nút lọc khớp lựa chọn hiện tại và dòng câu đã tick. */
    const sum = () => {
      const ids = new Set(picked()), sel = qs.filter(q => ids.has(q.question_id));
      $('#ex-sum').textContent = sel.length ? '· ' + sel.length + ' câu · ' + sel.reduce((s, q) => s + (Number(q.max_score) || 0), 0) + ' điểm' : '· chưa chọn câu nào';
      const match = {
        all: ids.size === qs.length,
        open: ids.size > 0 && sameSet(ids, new Set(qs.filter(isOpen).map(q => q.question_id))),
        blank: ids.size > 0 && sameSet(ids, pre),
        none: false
      };
      $$('#modal-body [data-ex]').forEach(b => { const on = !!match[b.dataset.ex]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
      $$('#modal-body .ex-q').forEach(l => l.classList.toggle('on', l.querySelector('input').checked));
    };
    /** Đưa câu được chọn đầu tiên vào tầm nhìn của danh sách (không cuộn cả trang). */
    const revealFirst = () => {
      const box = $('#modal-body .ex-list'), first = $('#modal-body .ex-q.on');
      if (box && first) box.scrollTop = Math.max(0, first.offsetTop - box.offsetTop - 40);
    };
    const p = modal('Xuất câu hỏi ra Word · ' + ctx.test.test_name, html, [
      { label: 'Huỷ', value: null },
      { label: 'Xuất .docx', kind: 'primary', onClick: async () => {
        const ids = new Set(picked());
        if (!ids.size) { toast('Chọn ít nhất 1 câu', 'err'); return false; }
        if (!(await loadDocx())) { toast('Không tải được thư viện tạo Word. Tải lại trang rồi thử lại.', 'err'); return false; }
        const opts = {
          brand: (A.brand || 'Routine'), testName: ctx.test.test_name, testId: ctx.test.test_id,
          instructions: $('#ex-ins').value, supplementary: $('#ex-sup').checked, note: $('#ex-note').value,
          candidate: { name: $('#ex-name').value.trim(), id: $('#ex-id').value.trim() },
          issuedAt: $('#ex-issued').value.trim(), deadline: $('#ex-deadline').value.trim(),
          // chỉ đưa phần ĐỀ sang bộ tạo file
          questions: qs.filter(q => ids.has(q.question_id)).map(q => ({ no: q.no, question_id: q.question_id, section: q.section, type: q.type, language: q.language,
            title: q.title, context: q.context, prompt: q.prompt, options: q.options || [], max_score: q.max_score, allow_attachment: q.allow_attachment }))
        };
        try {
          const blob = await RTExport.exportDocx(window.docx, opts), name = RTExport.fileName(opts);
          const url = URL.createObjectURL(blob), aEl = document.createElement('a');
          aEl.href = url; aEl.download = name; document.body.appendChild(aEl); aEl.click(); aEl.remove();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          toast('Đã xuất ' + name, 'ok');
          call('adminLogExport', { test_id: opts.testId, candidate_id: opts.candidate.id, questions: opts.questions.map(q => q.no).join(',') });
        } catch (e) { toast('Lỗi tạo file: ' + e.message, 'err'); return false; }
      } }
    ], 'wide');
    $$('#modal-body .ex-q input').forEach(i => i.onchange = sum);
    $$('#modal-body [data-ex]').forEach(b => b.onclick = () => {
      const k = b.dataset.ex;
      $$('#modal-body .ex-q input').forEach(i => {
        const q = qs.find(x => x.question_id === i.value);
        i.checked = k === 'all' || (k === 'open' && isOpen(q)) || (k === 'blank' && pre.has(q.question_id));
      });
      sum(); revealFirst();
    });
    sum(); revealFirst(); loadDocx();   // tải sẵn thư viện trong lúc người dùng chọn câu
    return p;
  }

  /**
   * Báo cáo KẾT QUẢ 1 lượt làm bài ra Word (nội bộ): điểm tổng, theo phần/mức độ, nhận xét tổng, hành vi,
   * bảng trắc nghiệm, bài làm + điểm + nhận xét từng câu tự luận/code. r = kết quả adminGetAttempt.
   */
  function exportResult(r) {
    const a = r.attempt, c = r.candidate;
    const chk = (id, label, on, hint) => '<label class="check"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '> ' + label + (hint ? ' <span class="sub">' + hint + '</span>' : '') + '</label>';
    const ungraded = r.items.filter(q => q.type !== 'mcq_single' && q.type !== 'mcq_multi' && (q.manual_score == null || q.manual_score === '')).length;
    const html =
      '<p class="help" style="margin-top:0">Báo cáo <b>nội bộ</b> (có đáp án và nhận xét chấm), dùng cho hội đồng phỏng vấn và lưu hồ sơ. <b>Không gửi cho ứng viên.</b></p>' +
      '<div class="res-sum"><div><span class="k">Ứng viên</span><b>' + esc(c.full_name) + '</b> · ' + esc(c.candidate_id) + '</div>' +
      '<div><span class="k">Tổng điểm</span><b>' + a.total_score + ' / ' + a.max_score + '</b> ' + (a.graded_at ? '<span class="pill submitted">Đã chấm xong</span>' : '<span class="pill warn">Đang chấm</span>') + '</div></div>' +
      (ungraded ? '<p class="help warn-text">Còn ' + ungraded + ' câu tự luận/code chưa chấm: báo cáo sẽ ghi "chưa chấm" ở các câu này.</p>' : '') +
      '<div class="form-sep">Nội dung đưa vào</div>' +
      chk('rs-review', 'Nhận xét tổng (đề xuất, điểm mạnh, cần lưu ý)', true, a.ai_review ? '' : '(chưa có)') +
      chk('rs-behavior', 'Hành vi làm bài (rời màn hình, thời gian vắng, dán, cố sao chép)', true) +
      chk('rs-mcq', 'Bảng trắc nghiệm', true) +
      chk('rs-key', 'Cột đáp án đúng của trắc nghiệm', true) +
      chk('rs-prompt', 'Đề bài của câu tự luận/code', true) +
      chk('rs-answers', 'Bài làm của ứng viên', true) +
      chk('rs-rubric', 'Tiêu chí chấm & dấu hiệu trừ điểm', false, '(dài; dùng khi cần đối chiếu)');
    return modal('Xuất kết quả ra Word · ' + a.test_name, html, [
      { label: 'Huỷ', value: null },
      { label: 'Xuất .docx', kind: 'primary', onClick: async () => {
        if (!(await loadDocx())) { toast('Không tải được thư viện tạo Word. Tải lại trang rồi thử lại.', 'err'); return false; }
        const o = {
          brand: A.brand || 'Routine', test: { name: a.test_name, id: a.test_id },
          candidate: { name: c.full_name, id: c.candidate_id, email: c.email }, attempt: a, review: a.ai_review, items: r.items,
          opts: { review: $('#rs-review').checked, behavior: $('#rs-behavior').checked, scope: $('#rs-mcq').checked ? 'all' : 'open', key: $('#rs-key').checked,
            prompt: $('#rs-prompt').checked, answers: $('#rs-answers').checked, rubric: $('#rs-rubric').checked },
          exportedBy: A.me.username, exportedAt: new Date().toISOString(),
          adminUrl: location.origin + location.pathname
        };
        try {
          const blob = await RTExport.exportResult(window.docx, o), name = RTExport.resultFileName(o);
          const url = URL.createObjectURL(blob), el = document.createElement('a');
          el.href = url; el.download = name; document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
          toast('Đã xuất ' + name, 'ok');
          call('adminLogExport', { kind: 'result', test_id: a.test_id, candidate_id: c.candidate_id });
        } catch (e) { toast('Lỗi tạo file: ' + e.message, 'err'); return false; }
      } }
    ], 'md');
  }

  /* ------------------------------ tests & import ------------------------------ */
  async function viewTests() {
    const r = await call('adminListTests'); if (!r.ok) return;
    $('#panel').innerHTML = '<div class="panel-head"><h1>Bài test</h1></div>' +
      table(['Mã', 'Tên bài test', 'Thời lượng', 'Số câu', 'Điểm tối đa', 'Nhóm', 'Đang làm / Đã nộp', 'Trạng thái', ''], r.tests.map(t => [
        '<span class="mono">' + esc(t.test_id) + '</span>', esc(t.test_name) + '<div class="sub">Import ' + fmt(t.imported_at) + (t.upload_folder ? ' · 📁 thư mục riêng' : '') + '</div>',
        t.duration_min + ' phút', String(t.question_count), String(t.max_score), t.groups.map(esc).join(', ') || '<span class="sub">chưa gán</span>',
        t.in_progress + ' / ' + t.submitted, t.active ? pill('ACTIVE') : pill('DISABLED'),
        '<div class="actions">' + (can('tests_view', 'tests_manage') ? '<button class="btn xs" data-preview="' + esc(t.test_id) + '">Xem đề</button><button class="btn xs" data-export="' + esc(t.test_id) + '">Xuất .docx</button>' : '') +
        (can('tests_manage') ? '<button class="btn xs" data-tedit="' + esc(t.test_id) + '">Sửa</button><button class="btn xs" data-scale="' + esc(t.test_id) + '">Thang điểm</button>' : '') +
        (can('tests_manage') ? '<button class="btn xs" data-toggle="' + esc(t.test_id) + '|' + (t.active ? '0' : '1') + '">' + (t.active ? 'Tắt' : 'Bật') + '</button>' : '') + '</div>'])) +
      (can('tests_manage') ? importBlock() : '');
    $$('[data-preview]').forEach(b => b.onclick = () => previewTest(b.dataset.preview));
    $$('[data-export]').forEach(b => b.onclick = async () => {
      b.disabled = true; const x = await call('adminPreviewTest', { test_id: b.dataset.export }); b.disabled = false; if (!x.ok) return;
      exportQuestions({ test: x.test, questions: x.questions });
    });
    $$('[data-tedit]').forEach(b => b.onclick = () => editTest(r.tests.find(t => t.test_id === b.dataset.tedit)));
    $$('[data-scale]').forEach(b => b.onclick = () => editScale(r.tests.find(t => t.test_id === b.dataset.scale)));
    $$('[data-toggle]').forEach(b => b.onclick = async () => {
      const [id, on] = b.dataset.toggle.split('|');
      if (on === '0' && !(await confirmBox('Tắt bài test?', '<p>Ứng viên sẽ không thấy bài này nữa, kể cả người đang làm dở.</p>', 'Tắt', true))) return;
      const x = await call('adminSetTestActive', { test_id: id, active: on === '1' }); if (x.ok) viewTests();
    });
    if (can('tests_manage')) bindImport();
  }

  function editTest(t) {
    const chips = [30, 45, 60, 90, 105, 120].map(m => '<button type="button" class="btn' + (m === t.duration_min ? ' on' : '') + '" data-min="' + m + '">' + m + '</button>').join('');
    modal('Sửa bài test ' + t.test_id,
      '<label>Tên bài test *<input id="t-name" maxlength="150" value="' + esc(t.test_name) + '"></label>' +
      '<label>Thời lượng làm bài *</label>' +
      '<div class="with-unit" style="max-width:200px"><input id="t-dur" type="number" min="5" max="600" step="1" value="' + esc(t.duration_min) + '" aria-label="Thời lượng (phút)"><span class="unit">phút</span></div>' +
      '<div class="quick" aria-label="Chọn nhanh (phút)">' + chips + '</div>' +
      '<span class="help">Tính từ lúc ứng viên bấm Bắt đầu. Áp dụng cho người <b>bắt đầu sau khi lưu</b>' +
      (t.in_progress ? '; <b>' + t.in_progress + ' người đang làm</b> giữ hạn nộp cũ (dùng <b>Gia hạn</b> ở Tổng quan nếu cần)' : '') + '.</span>' +
      '<label>Thư mục lưu file nộp (riêng bài này)<input id="t-folder" placeholder="Để trống = theo Cấu hình" value="' + esc(t.upload_folder || '') + '">' +
      '<span class="help" id="t-folder-info">Đang kiểm tra…</span></label>' +
      '<label>Hướng dẫn làm bài<textarea id="t-ins" rows="9" maxlength="5000">' + esc(t.instructions) + '</textarea>' +
      '<span class="help">Hiện ở màn hình trước khi ứng viên bấm Bắt đầu. Hỗ trợ gạch đầu dòng (-), **in đậm**. Nếu có ghi số phút, nhớ sửa cho khớp.</span></label>' +
      '<p class="notice" style="margin-top:16px">Import lại file đề sẽ ghi đè tên, thời lượng và hướng dẫn theo nội dung file.</p><div class="error" id="t-err"></div>',
      [{ label: 'Huỷ', value: null }, { label: 'Lưu', kind: 'primary', onClick: async () => {
        const x = await api('adminSaveTest', { test: { test_id: t.test_id, test_name: $('#t-name').value, duration_min: Number($('#t-dur').value), instructions: $('#t-ins').value, upload_folder: $('#t-folder').value.trim() } });
        if (!x.ok) { $('#t-err').textContent = errText(x); return false; }
        toast('Đã lưu bài test', 'ok'); viewTests();
      } }], 'md');
    const SRC = { test: 'riêng bài này', settings: 'theo Cấu hình', auto: 'thư mục tự tạo', input: 'riêng bài này' };
    let fT = null;
    const checkFolder = async () => {
      const v = $('#t-folder').value.trim(), el = $('#t-folder-info'); if (!el) return;
      const x = await api('adminCheckFolder', { folder: v });
      if (!$('#t-folder-info')) return;
      el.innerHTML = x.ok ? (v ? '✓ ' : 'Đang dùng ' + SRC[x.source] + ': ') + (x.url ? '<a href="' + esc(x.url) + '" target="_blank" rel="noopener">📁 ' + esc(x.name) + '</a>' : '📁 ' + esc(x.name))
        : '<span style="color:var(--err)">' + esc(errText(x)) + '</span>';
    };
    $('#t-folder').oninput = () => { clearTimeout(fT); fT = setTimeout(checkFolder, 600); };
    checkFolder();
    const markChip = () => $$('[data-min]').forEach(b => b.classList.toggle('on', b.dataset.min === $('#t-dur').value));
    $$('[data-min]').forEach(b => b.onclick = () => { $('#t-dur').value = b.dataset.min; markChip(); });
    $('#t-dur').oninput = markChip;
  }

  /* ---------- Thang điểm: điểm tối đa + mức độ từng câu ---------- */
  async function editScale(t) {
    const r = await call('adminPreviewTest', { test_id: t.test_id }); if (!r.ok) return;
    const qs = r.questions, old = qs.map(q => q.max_score);
    const TYPE = { mcq_single: 'Trắc nghiệm 1 đáp án', mcq_multi: 'Trắc nghiệm nhiều đáp án', text: 'Tự luận', code: 'Code / SQL', file: 'Nộp file' };
    const fmtN = n => String(Math.round(n * 2) / 2).replace('.', ',');
    let rows = '', sec = null;
    qs.forEach((q, i) => {
      if ((q.section || '') !== sec) { sec = q.section || ''; rows += '<tr class="sec-row"><td colspan="4">' + esc(sec || 'Không phân phần') + '</td><td class="num" data-sec-total="' + esc(sec) + '"></td></tr>'; }
      rows += '<tr><td class="num sub">' + (i + 1) + '</td><td><b>' + esc(q.title || q.question_id) + '</b><div class="sub">' + esc(q.question_id) + '</div></td>' +
        '<td class="sub">' + esc(TYPE[q.type] || q.type) + '</td>' +
        '<td><select class="sel-sm" data-lv="' + i + '">' + [1, 2, 3].map(l => '<option value="' + l + '"' + (q.level === l ? ' selected' : '') + '>' + LEVEL[l] + '</option>').join('') + '</select></td>' +
        '<td class="num"><input class="inp-num" type="number" min="0" max="1000" step="0.5" data-max="' + i + '" value="' + q.max_score + '"></td></tr>';
    });
    const body =
      '<div class="scale-sum" id="sc-sum"></div>' +
      '<div class="tbl-wrap" style="margin:12px 0"><table class="data scale"><thead><tr><th class="num">#</th><th>Câu hỏi</th><th>Loại</th><th>Mức độ</th><th class="num">Điểm tối đa</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      (t.submitted ? '<label class="check"><input type="checkbox" id="sc-recalc" checked> <span>Tính lại điểm cho <b>' + t.submitted + ' bài đã nộp</b> theo thang mới' +
        '<span class="help">Trắc nghiệm chấm lại theo đáp án với điểm mới. Điểm chấm tay quy đổi theo tỉ lệ (vd. 8/10 → 12/15), làm tròn 0,5. Bỏ chọn = bài đã nộp giữ nguyên điểm và thang cũ.</span></span></label>' : '') +
      (t.in_progress ? '<p class="help">' + t.in_progress + ' người đang làm bài sẽ được chấm theo thang mới khi nộp.</p>' : '') +
      '<p class="notice" style="margin-top:12px">Nếu phần Hướng dẫn có ghi số điểm (vd. "25 câu trắc nghiệm (76 điểm)"), nhớ sửa cho khớp ở nút <b>Sửa</b>. Import lại file đề sẽ ghi đè thang điểm này.</p>' +
      '<div class="error" id="sc-err"></div>';
    const refresh = () => {
      let total = 0; const lv = { 1: 0, 2: 0, 3: 0 }, secs = {};
      qs.forEach((q, i) => {
        const m = Number($('[data-max="' + i + '"]').value) || 0, l = Number($('[data-lv="' + i + '"]').value);
        total += m; lv[l] += m; secs[q.section || ''] = (secs[q.section || ''] || 0) + m;
        $('[data-max="' + i + '"]').classList.toggle('changed', m !== old[i] || l !== q.level);
      });
      $$('[data-sec-total]').forEach(td => { td.textContent = fmtN(secs[td.dataset.secTotal] || 0); });
      const before = old.reduce((s, x) => s + x, 0);
      $('#sc-sum').innerHTML = '<div class="ss-main"><span>Tổng điểm</span><b>' + fmtN(total) + '</b>' + (total !== before ? '<em>trước: ' + fmtN(before) + '</em>' : '') + '</div>' +
        [1, 2, 3].map(l => '<div class="ss-lv">' + lvlTag(l) + '<b>' + fmtN(lv[l]) + '</b><span class="sub">' + (total ? Math.round(lv[l] * 100 / total) : 0) + '%</span></div>').join('');
    };
    modal('Thang điểm · ' + t.test_name, body, [{ label: 'Huỷ', value: null }, { label: 'Lưu thang điểm', kind: 'primary', onClick: async () => {
      const items = qs.map((q, i) => ({ question_id: q.question_id, max_score: Number($('[data-max="' + i + '"]').value), level: Number($('[data-lv="' + i + '"]').value) }));
      const bad = items.find(x => !(x.max_score >= 0) || Math.round(x.max_score * 2) !== x.max_score * 2);
      if (bad) { $('#sc-err').textContent = bad.question_id + ': điểm tối đa là số ≥ 0, bước 0,5'; return false; }
      const recalc = !!($('#sc-recalc') && $('#sc-recalc').checked);
      const x = await api('adminSaveScale', { test_id: t.test_id, items: items, recalc: recalc });
      if (!x.ok) { $('#sc-err').textContent = errText(x); return false; }
      toast('Đã lưu thang điểm · tổng ' + fmtN(x.max_score) + (x.recalculated ? ' · tính lại ' + x.recalculated + ' bài' : ''), 'ok'); viewTests();
    } }], 'lg');
    $$('[data-max], [data-lv]').forEach(el => el.addEventListener('input', refresh));
    refresh();
  }

  function importBlock() {
    return '<h2>Import bài test</h2>' +
      '<div class="dropzone" id="dz"><p><b>Kéo thả file vào đây</b> hoặc <label class="btn ghost sm" style="display:inline-flex;margin:0">Chọn file<input type="file" id="imp-file" accept=".csv,.xlsx,.xls" hidden></label></p>' +
      '<p class="sub">Hỗ trợ .xlsx và .csv (UTF-8) theo đúng tiêu đề cột của template. Thông tin bài test chỉ cần ghi ở dòng đầu mỗi bài. ' +
      '<a href="import-template.csv" download>Tải template</a></p></div><div id="imp-result"></div>';
  }

  function bindImport() {
    const dz = $('#dz');
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('drag'); }));
    dz.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) handleImportFile(f); });
    $('#imp-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) handleImportFile(f); });
  }

  function parseCsv(text) {
    text = text.replace(/^﻿/, '');
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n') { row.push(f.replace(/\r$/, '')); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f.replace(/\r$/, '')); rows.push(row); }
    return rows;
  }

  const readAs = (file, kind) => new Promise((res, rej) => {
    const rd = new FileReader(); rd.onload = () => res(rd.result); rd.onerror = () => rej(new Error('Không đọc được file.'));
    if (kind === 'text') rd.readAsText(file, 'UTF-8'); else rd.readAsArrayBuffer(file);
  });

  async function readImportFile(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.csv')) return parseCsv(await readAs(file, 'text'));
    await loadXlsx();
    if (!window.XLSX) throw new Error('Không tải được thư viện đọc Excel. Dùng file .csv hoặc tải lại trang.');
    const wb = XLSX.read(await readAs(file, 'buffer'), { type: 'array' });
    return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: true });
  }

  async function handleImportFile(file) {
    const out = $('#imp-result');
    out.innerHTML = '<p class="muted">Đang đọc ' + esc(file.name) + '…</p>';
    let grid;
    try { grid = await readImportFile(file); } catch (e) { out.innerHTML = '<div class="notice">' + esc(e.message || e) + '</div>'; return; }
    if (!grid.length) { out.innerHTML = '<div class="notice">File trống.</div>'; return; }
    const head = grid[0].map(h => String(h).replace(/^﻿/, '').trim().toLowerCase());
    const missing = ['test_id', 'question_id', 'type', 'prompt', 'max_score'].filter(h => head.indexOf(h) < 0);
    if (missing.length) { out.innerHTML = '<div class="notice">Thiếu cột bắt buộc: <b>' + missing.join(', ') + '</b>. Hãy dùng đúng template.</div>'; return; }
    const rows = grid.slice(1).filter(r => r.some(v => String(v).trim() !== '')).map(r => {
      const o = {}; IMPORT_COLS.forEach(c => { const i = head.indexOf(c); o[c] = i >= 0 ? r[i] : ''; }); return o;
    });
    A.importRows = rows;
    const r = await call('adminImport', { rows: rows, dryRun: true });
    if (!r.ok) { out.innerHTML = ''; return; }
    renderImportResult(file.name, rows, r);
  }

  function renderImportResult(fname, rows, r) {
    const out = $('#imp-result');
    const replacing = r.summary.filter(s => s.exists);
    out.innerHTML = '<h3>Kết quả kiểm tra: ' + esc(fname) + '</h3>' +
      table(['Mã bài test', 'Tên', 'Thời lượng', 'Số câu', 'Điểm tối đa', 'Hành động'], r.summary.map(s => [
        '<span class="mono">' + esc(s.test_id) + '</span>', esc(s.test_name), (s.duration_min || '?') + ' phút', String(s.question_count), String(s.max_score),
        s.exists ? '<span class="pill warn">Thay toàn bộ câu hỏi</span>' : '<span class="pill ok">Tạo mới</span>'])) +
      (r.valid ? '' : '<div class="notice"><b>' + r.error_count + ' dòng lỗi.</b> Sửa file rồi tải lên lại.</div>') +
      (replacing.length && r.valid ? '<div class="notice">Bài test đã tồn tại sẽ bị thay câu hỏi: ' + replacing.map(s => esc(s.test_id)).join(', ') +
        '. Bài đã nộp vẫn giữ câu trả lời, nhưng nếu đổi mã câu hỏi thì sẽ không khớp khi chấm. Nên đặt mã mới (vd _V2) khi đổi đề.</div>' : '') +
      table(['Dòng', 'test_id', 'question_id', 'type', 'Điểm', 'Kết quả'], rows.map((x, i) => [String(i + 2), esc(x.test_id), esc(x.question_id), esc(x.type), esc(x.max_score),
        r.messages[i] === 'OK' ? '<span class="pill ok">OK</span>' : '<span class="small" style="color:var(--err)">' + esc(r.messages[i]) + '</span>']),
      i => r.messages[i] === 'OK' ? '' : 'err') +
      '<div class="row-end"><button class="btn ghost" id="imp-cancel">Huỷ</button>' +
      '<button class="btn primary" id="imp-go"' + (r.valid ? '' : ' disabled') + '>Import ' + r.summary.length + ' bài test</button></div>';
    $('#imp-cancel').onclick = () => { out.innerHTML = ''; A.importRows = null; };
    $('#imp-go').onclick = async () => {
      if (!(await confirmBox('Xác nhận import', '<p>Import ' + r.summary.map(s => '<b>' + esc(s.test_id) + '</b> (' + s.question_count + ' câu)').join(', ') + '?</p>', 'Import'))) return;
      $('#imp-go').disabled = true;
      const x = await call('adminImport', { rows: A.importRows, dryRun: false });
      if (x.ok && x.imported) { toast('Đã import ' + x.summary.length + ' bài test', 'ok'); viewTests(); }
      else $('#imp-go').disabled = false;
    };
  }

  async function previewTest(id) {
    const r = await call('adminPreviewTest', { test_id: id }); if (!r.ok) return;
    const body = '<p class="muted">' + r.questions.length + ' câu · ' + r.test.duration_min + ' phút</p><div class="small">' + md(r.test.instructions) + '</div>' +
      r.questions.map((q, i) => '<div class="g-item"><h3>' + (i + 1) + '. ' + esc(q.question_id) + ' · ' + esc(q.title) + ' ' + lvlTag(q.level) + ' <span class="sub">(' + esc(q.type) + ', ' + q.max_score + ' điểm' +
        (q.allow_attachment ? ', ≤' + q.allow_attachment + ' file' : '') + ')</span></h3>' + (q.section ? '<div class="sub">' + esc(q.section) + '</div>' : '') +
        (q.context ? md(q.context) : '') + '<div><b>' + md(q.prompt) + '</b></div>' +
        (q.options.length ? q.options.map((o, j) => { const L = String.fromCharCode(65 + j); return '<div class="g-opt' + (String(q.answer_key).split(',').indexOf(L) >= 0 ? ' key' : '') + '">' + L + '. ' + esc(o) + '</div>'; }).join('') : '') +
        (q.rubric_expected || q.rubric_redflags ? '<div class="rubric" style="margin-top:8px"><b>Kỳ vọng</b>' + esc(q.rubric_expected) + '<b>Red flags</b>' + esc(q.rubric_redflags) + '</div>' : '') + '</div>').join('');
    modal(r.test.test_name + ' (' + r.test.test_id + ')', body, null, 'lg');
  }

  /* ------------------------------ grading ------------------------------ */
  async function viewGrade(cid, tid, autoFile) {
    const r = await call('adminGetAttempt', { candidate_id: cid, test_id: tid });
    if (!r.ok) { $('#panel').innerHTML = '<p>Không tải được bài làm. <a href="#candidates">Về danh sách ứng viên</a></p>'; return; }
    const a = r.attempt, canGrade = a.status === 'SUBMITTED' && can('grade');
    $('#panel').innerHTML = '<div class="panel-head"><h1>Chấm bài</h1><div class="actions"><button class="btn ghost sm" id="g-result" title="Báo cáo kết quả nội bộ: điểm, bài làm, nhận xét">Xuất kết quả .docx</button><button class="btn ghost sm" id="g-export" title="Xuất câu ra Word để gửi ứng viên làm bổ sung qua email">Xuất câu làm bổ sung</button><a class="btn ghost sm" href="#candidates">← Ứng viên</a></div></div>' +
      '<div class="g-head"><div><b style="font-size:17px">' + esc(r.candidate.full_name) + '</b> <span class="sub">' + esc(r.candidate.candidate_id) + ' · ' + esc(r.candidate.username) + '</span>' +
      '<div>' + esc(a.test_name) + ' · ' + pill(a.status) + (a.submit_reason === 'auto_timeout' ? ' <span class="pill warn">tự nộp khi hết giờ</span>' : '') + '</div></div>' +
      '<div class="small">' + timeBlock(a) + '<br>Rời màn hình <b>' + (a.tab_switch_count || 0) + '</b> lần' +
      (a.events && a.events.away_secs ? ' (tổng ' + dur(a.events.away_secs) + ', lâu nhất ' + dur(a.events.longest_away) + ')' : '') +
      (a.events ? ' · Cố sao chép đề <b' + (a.events.copy_blocked ? ' style="color:var(--err)"' : '') + '>' + a.events.copy_blocked + '</b> lần · Dán đoạn dài <b>' + a.events.paste + '</b> lần' : '') +
      (a.graded_by ? '<br>Chấm bởi ' + esc(a.graded_by) + ' lúc ' + fmt(a.graded_at) : '') + '</div></div>' +
      (canGrade ? '' : '<div class="notice">Ứng viên chưa nộp bài. Bạn đang xem bản lưu tự động; chỉ chấm được sau khi nộp.</div>') +
      (canGrade && a.claude_draft ? '<div class="ai-bar cd"><button class="btn primary" id="g-imp">✦ Nhập nháp Claude</button>' +
        '<label class="check" style="margin:0"><input type="checkbox" id="g-imp-over"> <span class="small">Ghi đè cả câu đã chấm tay</span></label>' +
        '<span class="sub">Claude đã chấm nháp bài này trong chat. Nhập vào để xem điểm và nhận xét từng câu.</span></div>' : '') +
      (canGrade && r.ai && r.ai.ready ? '<div class="ai-bar"><button class="btn" id="g-ai">✦ ' + (a.ai_review ? 'AI chấm lại' : 'AI chấm') + ' &amp; lưu nháp</button>' +
        '<label class="check" style="margin:0"><input type="checkbox" id="g-ai-over"> <span class="small">Ghi đè cả câu đã chấm tay</span></label>' +
        '<span class="sub">AI chấm các câu tự luận / SQL theo tiêu chí của đề, chỉ gửi đề + bài làm (không gửi họ tên, email, SĐT).</span></div>'
        : (canGrade && can('grade') && r.ai && !r.ai.ready && isAdmin() ? '<p class="sub">✦ Muốn AI chấm nháp? Nhập API key ở <a href="#settings">Cấu hình → AI chấm bài</a>.</p>' : '')) +
      '<div id="g-ai-panel">' + aiPanel(a.ai_review) + '</div>' +
      '<div id="g-break"></div>' +
      '<div id="g-items"></div>' +
      '<div class="g-foot"><div class="g-total" id="g-total"></div>' + (canGrade ? '<div class="actions"><button class="btn ghost" id="g-draft">Lưu nháp</button><button class="btn primary" id="g-done">Lưu & hoàn tất chấm</button></div>' : '') + '</div>';

    $('#g-items').innerHTML = r.items.map((it, i) => {
      let ans = '';
      if (it.type.indexOf('mcq') === 0) {
        const key = String(it.answer_key || '').split(','), got = String(it.answer || '').split(',').filter(Boolean);
        ans = it.options.map((o, j) => { const L = String.fromCharCode(65 + j), k = key.indexOf(L) >= 0, p = got.indexOf(L) >= 0;
          return '<div class="g-opt' + (k ? ' key' : '') + (p && !k ? ' picked wrong' : '') + '">' + (p ? '☑' : '☐') + ' ' + L + '. ' + esc(o) + (k ? ' ✓' : '') + '</div>'; }).join('') +
          '<div class="sub" style="margin-top:6px">Tự động: ' + (it.auto_score == null ? (canGrade ? 0 : '—') : it.auto_score) + ' / ' + it.max_score + (got.length ? '' : ' · không trả lời') + '</div>';
      } else if (it.type === 'text') {
        ans = it.answer ? cleanHtml(it.answer) : '<span class="muted">(trống)</span>';
      } else if (it.type === 'code') {
        ans = '<div class="sub">' + esc(it.language) + '</div><pre class="code">' + (it.answer ? esc(it.answer) : '(trống)') + '</pre>';
      } else if (!it.attachments.length) ans = '<span class="muted">(không nộp file)</span>';
      if (it.attachments.length) ans += '<div style="margin-top:8px">' + it.attachments.map(f =>
        '<button class="chip" data-file="' + esc(f.id) + '" data-name="' + esc(f.name) + '">📎 ' + esc(f.name) + ' · ' + Math.max(1, Math.round(f.size / 1024)) + ' KB</button>').join('') + '</div>';
      const isMcq = it.type.indexOf('mcq') === 0;
      return '<div class="g-item"><h3>' + (i + 1) + '. ' + esc(it.title || it.question_id) + ' ' + lvlTag(it.level) + ' <span class="sub">' + esc(it.question_id) + ' · ' + esc(it.type) + ' · tối đa ' + it.max_score + ' điểm</span></h3>' +
        (it.section ? '<div class="sub">' + esc(it.section) + '</div>' : '') +
        (it.context ? '<details class="ctx"><summary>Xem dữ liệu đề bài</summary>' + md(it.context) + '</details>' : '') +
        '<div class="small">' + md(it.prompt) + '</div>' +
        '<div class="g-cols"><div class="g-answer">' + ans + '</div><div>' +
        (it.rubric_expected || it.rubric_redflags ? '<div class="rubric">' + (it.rubric_expected ? '<b>Kỳ vọng</b>' + esc(it.rubric_expected) : '') + (it.rubric_redflags ? '<b>Red flags</b>' + esc(it.rubric_redflags) : '') + '</div>' : '') +
        '<div class="score-row">Điểm <input type="number" min="0" max="' + it.max_score + '" step="0.5" data-score="' + i + '" value="' + (it.manual_score == null ? '' : it.manual_score) + '"' + (canGrade ? '' : ' disabled') +
        (isMcq ? ' placeholder="' + (it.auto_score == null ? 0 : it.auto_score) + '"' : '') + '> / ' + it.max_score + '</div>' +
        (isMcq ? '<div class="sub">Để trống = dùng điểm tự động</div>' : '') +
        '<textarea class="inp" data-note="' + i + '" placeholder="Nhận xét / bằng chứng"' + (canGrade ? '' : ' disabled') + '>' + esc(it.grader_note) + '</textarea></div></div></div>';
    }).join('');

    if ($('#g-ai')) $('#g-ai').onclick = async () => {
      const dirty = r.items.some((it, i) => String(it.manual_score == null ? '' : it.manual_score) !== $('[data-score="' + i + '"]').value ||
        String(it.grader_note || '') !== $('[data-note="' + i + '"]').value);
      if (dirty && !(await confirmBox('Có thay đổi chưa lưu', '<p>Bạn đang sửa điểm / nhận xét mà chưa lưu. AI chấm xong sẽ tải lại trang và <b>bỏ các thay đổi này</b>.</p><p class="sub">Bấm Huỷ rồi "Lưu nháp" trước nếu muốn giữ.</p>', 'Vẫn chạy AI'))) return;
      if (await aiGrade(cid, tid, $('#g-ai'), $('#g-ai-over').checked)) viewGrade(cid, tid);
    };
    if ($('#g-result')) $('#g-result').onclick = async () => {
      const dirty = r.items.some((it, i) => $('[data-score="' + i + '"]') && (String(it.manual_score == null ? '' : it.manual_score) !== $('[data-score="' + i + '"]').value ||
        String(it.grader_note || '') !== $('[data-note="' + i + '"]').value));
      if (dirty && !(await confirmBox('Có thay đổi chưa lưu', '<p>Báo cáo dùng <b>điểm và nhận xét đã lưu</b>. Bấm <b>Lưu nháp</b> trước nếu muốn đưa thay đổi đang sửa vào báo cáo.</p>', 'Vẫn xuất'))) return;
      exportResult(r);
    };
    if ($('#g-export')) $('#g-export').onclick = () => exportQuestions({
      test: { test_id: tid, test_name: a.test_name, duration_min: a.duration_min, instructions: a.instructions || '' },
      questions: r.items, candidate: r.candidate,
      preselect: r.items.filter(it => !String(it.type === 'text' ? stripHtml(it.answer) : it.answer || '').trim() && !(it.attachments || []).length).map(it => it.question_id)
    });
    if ($('#g-imp')) $('#g-imp').onclick = async () => {
      const dirty = r.items.some((it, i) => String(it.manual_score == null ? '' : it.manual_score) !== $('[data-score="' + i + '"]').value ||
        String(it.grader_note || '') !== $('[data-note="' + i + '"]').value);
      if (dirty && !(await confirmBox('Có thay đổi chưa lưu', '<p>Nhập nháp sẽ tải lại trang và <b>bỏ các thay đổi chưa lưu</b>.</p>', 'Vẫn nhập'))) return;
      if (await importDrafts({ candidate_id: cid, test_id: tid, overwrite: $('#g-imp-over').checked }, $('#g-imp'))) viewGrade(cid, tid);
    };
    r.items.forEach((it, i) => { if (/^AI:/.test(it.grader_note || '')) { const n = $('[data-note="' + i + '"]'); if (n) n.classList.add('ai-note'); } });

    const total = () => r.items.reduce((s, it, i) => { const v = $('[data-score="' + i + '"]').value;
      return s + (v === '' ? (it.auto_score || 0) : Number(v) || 0); }, 0);
    const maxAll = r.items.reduce((s, it) => s + (it.max_score || 0), 0);
    const ungraded = () => r.items.filter((it, i) => it.type.indexOf('mcq') !== 0 && $('[data-score="' + i + '"]').value === '').length;
    const scoreOf = (it, i) => { const v = $('[data-score="' + i + '"]').value; return v === '' ? (it.auto_score || 0) : (Number(v) || 0); };
    const refresh = () => {
      $('#g-total').textContent = 'Tổng: ' + total() + ' / ' + maxAll + (canGrade && ungraded() ? ' · còn ' + ungraded() + ' câu tự luận chưa chấm' : '');
      $('#g-break').innerHTML = breakdownHtml(r.items, scoreOf, canGrade && ungraded() > 0);
    };
    $$('[data-score]').forEach(el => el.addEventListener('input', refresh)); refresh();
    $$('[data-file]').forEach(b => b.onclick = () => downloadFile(b.dataset.file, b.dataset.name));
    // Link "Tải qua webapp" trong báo cáo Word: #grade/<mã>/<đề>/file/<id> → tự tải đúng file của bài này
    if (autoFile) {
      const f = r.items.reduce((acc, it) => acc || (it.attachments || []).find(x => x.id === autoFile), null);
      history.replaceState(null, '', '#grade/' + encodeURIComponent(cid) + '/' + encodeURIComponent(tid));
      if (f) downloadFile(f.id, f.name); else toast('Không tìm thấy file này trong bài làm', 'err');
    }

    const save = async final => {
      for (const [i, it] of r.items.entries()) {
        const v = $('[data-score="' + i + '"]').value;
        if (v !== '' && (Number(v) < 0 || Number(v) > it.max_score)) { toast(it.question_id + ': điểm từ 0 đến ' + it.max_score, 'err'); return; }
      }
      if (final && ungraded() && !(await confirmBox('Còn câu chưa chấm', '<p>Còn ' + ungraded() + ' câu tự luận chưa có điểm (sẽ tính 0). Vẫn hoàn tất?</p>', 'Hoàn tất'))) return;
      const grades = r.items.map((it, i) => ({ question_id: it.question_id, manual_score: $('[data-score="' + i + '"]').value, grader_note: $('[data-note="' + i + '"]').value }));
      const x = await call('adminSaveGrades', { candidate_id: cid, test_id: tid, grades: grades, mark_graded: final });
      if (x.ok) { toast((final ? 'Đã hoàn tất chấm. ' : 'Đã lưu nháp. ') + 'Tổng ' + x.total_score + '/' + x.max_score, 'ok'); if (final) location.hash = '#dashboard'; }
    };
    if (canGrade) { $('#g-draft').onclick = () => save(false); $('#g-done').onclick = () => save(true); }
  }

  /** Bảng điểm theo nhóm × mức độ + xếp loại gợi ý. */
  function breakdownHtml(items, scoreOf, provisional) {
    const secs = [], cell = {}, lv = { 1: [0, 0], 2: [0, 0], 3: [0, 0] };
    items.forEach((it, i) => {
      const sec = it.section || '(Khác)', l = it.level || 1, k = sec + '|' + l, s = scoreOf(it, i);
      if (secs.indexOf(sec) < 0) secs.push(sec);
      cell[k] = cell[k] || [0, 0]; cell[k][0] += s; cell[k][1] += it.max_score || 0;
      lv[l][0] += s; lv[l][1] += it.max_score || 0;
    });
    const pct = a => a && a[1] ? Math.round(a[0] / a[1] * 100) : null;
    const fmtCell = a => a && a[1] ? '<b>' + a[0] + '</b>/' + a[1] + ' <span class="sub">(' + pct(a) + '%)</span>' : '<span class="sub">—</span>';
    const p1 = pct(lv[1]), p2 = pct(lv[2]), p3 = pct(lv[3]);
    let cls = '—', note = '';
    if (p1 != null) {
      if (p1 < 60) { cls = 'Chưa đạt nền tảng'; note = 'Cơ bản < 60%'; }
      else if (p2 == null || p2 < 50) { cls = 'Cơ bản'; note = 'Vững câu cơ bản, chưa vượt câu nâng cao'; }
      else if (p3 == null || p3 < 50) { cls = 'Khá'; note = 'Nâng cao ≥ 50%, chuyên sâu < 50%'; }
      else { cls = 'Giỏi'; note = 'Chuyên sâu ≥ 50%'; }
    }
    return '<div class="g-item"><div class="panel-head" style="margin:0 0 8px"><h3 style="margin:0">Phân loại theo mức độ</h3>' +
      '<div><span class="pill ' + (cls === 'Giỏi' ? 'ok' : cls === 'Khá' ? 'active' : cls === 'Chưa đạt nền tảng' ? 'bad' : 'warn') + '" style="font-size:14px;padding:4px 12px">' + cls + '</span>' +
      (provisional ? ' <span class="sub">tạm tính (còn câu chưa chấm)</span>' : '') + '</div></div>' +
      '<div class="tbl-wrap" style="margin:0"><table class="data"><thead><tr><th>Nhóm năng lực</th><th>' + LEVEL[1] + '</th><th>' + LEVEL[2] + '</th><th>' + LEVEL[3] + '</th></tr></thead><tbody>' +
      secs.map(s => '<tr><td>' + esc(s) + '</td>' + [1, 2, 3].map(l => '<td>' + fmtCell(cell[s + '|' + l]) + '</td>').join('') + '</tr>').join('') +
      '<tr><td><b>Tổng theo mức độ</b></td>' + [1, 2, 3].map(l => '<td>' + fmtCell(lv[l]) + '</td>').join('') + '</tr></tbody></table></div>' +
      '<p class="sub" style="margin:8px 0 0">Gợi ý: Cơ bản &lt; 60% → Chưa đạt nền tảng · Nâng cao ≥ 50% → Khá · Chuyên sâu ≥ 50% → Giỏi. ' + esc(note) + '</p></div>';
  }

  async function downloadFile(id, name) {
    toast('Đang tải ' + name + '…');
    const r = await call('adminGetFile', { file_id: id }); if (!r.ok) return;
    const bin = atob(r.data), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: r.mime || 'application/octet-stream' }));
    const a = document.createElement('a'); a.href = url; a.download = r.name || name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  /* ------------------------------ admins ------------------------------ */
  async function viewAdmins() {
    const r = await call('adminListAdmins'); if (!r.ok) return;
    $('#panel').innerHTML = '<div class="panel-head"><h1>Quản trị viên</h1><button class="btn primary" id="btn-new-admin">+ Thêm tài khoản</button></div>' +
      '<p class="muted small"><b>Quản trị viên</b>: toàn quyền. Quyền của <b>Tuyển dụng</b> và <b>Người chấm</b> chỉnh ở <a href="#settings">Cấu hình → Phân quyền</a>.</p>' +
      table(['Tài khoản', 'Vai trò', 'Trạng thái', 'Đăng nhập gần nhất', ''], r.admins.map(x => [
        '<b>' + esc(x.full_name) + '</b><div class="sub">' + esc(x.username) + (x.email ? ' · ' + esc(x.email) : '') + (x.admin_id === A.me.admin_id ? ' · (bạn)' : '') + '</div>',
        esc(ROLE_LABEL[x.role] || x.role), pill(x.status) + (x.must_change_pw ? ' <span class="pill warn">chờ đổi MK</span>' : ''), fmt(x.last_login_at),
        x.admin_id === A.me.admin_id ? '' : '<div class="actions"><button class="btn xs" data-aedit="' + esc(x.admin_id) + '">Sửa</button><button class="btn xs" data-apw="' + esc(x.admin_id) + '">Cấp lại MK</button>' +
          (x.status === 'ACTIVE' ? '<button class="btn xs danger" data-ast="' + esc(x.admin_id) + '|DISABLED">Vô hiệu</button>' : '<button class="btn xs" data-ast="' + esc(x.admin_id) + '|ACTIVE">Kích hoạt</button>') + '</div>']));
    $('#btn-new-admin').onclick = () => editAdmin(null);
    $$('[data-aedit]').forEach(b => b.onclick = () => editAdmin(r.admins.find(x => x.admin_id === b.dataset.aedit)));
    $$('[data-apw]').forEach(b => b.onclick = async () => {
      if (!(await confirmBox('Cấp lại mật khẩu tạm?', '<p>Người dùng phải đổi mật khẩu ở lần đăng nhập tới.</p>', 'Cấp lại'))) return;
      const x = await call('adminResetAdminPassword', { admin_id: b.dataset.apw }); if (x.ok) adminCred(x).then(viewAdmins);
    });
    $$('[data-ast]').forEach(b => b.onclick = async () => {
      const [id, st] = b.dataset.ast.split('|');
      const x = await call('adminSetAdminStatus', { admin_id: id, status: st }); if (x.ok) viewAdmins();
    });
  }

  function adminCred(x) {
    const msg = 'Trang quản trị: ' + location.href.replace(/#.*$/, '') + '\nTên đăng nhập: ' + x.username + '\nMật khẩu tạm: ' + x.password;
    return modal('Tài khoản quản trị', '<p>Mật khẩu tạm chỉ hiện 1 lần; người dùng phải đổi khi đăng nhập lần đầu.</p><div class="cred">' + esc(msg) + '</div>',
      [{ label: 'Copy', onClick: async () => { try { await navigator.clipboard.writeText(msg); toast('Đã copy', 'ok'); } catch (e) {} return false; } }, { label: 'Đóng', kind: 'primary' }], 'md');
  }

  function editAdmin(x) {
    const isNew = !x; x = x || { role: 'GRADER' };
    return modal(isNew ? 'Thêm tài khoản quản trị' : 'Sửa tài khoản',
      '<div class="form-grid"><label>Họ tên *<input id="a-name" value="' + esc(x.full_name) + '"></label><label>Email<input id="a-email" value="' + esc(x.email) + '"></label>' +
      '<label>Tên đăng nhập *<input id="a-user" value="' + esc(x.username) + '"></label><label>Vai trò<select id="a-role">' +
      ['GRADER', 'HR', 'ADMIN'].map(k => '<option value="' + k + '"' + (x.role === k ? ' selected' : '') + '>' + ROLE_LABEL[k] + '</option>').join('') +
      '</select></label></div><div class="error" id="a-err"></div>',
      [{ label: 'Huỷ', value: null }, { label: isNew ? 'Tạo tài khoản' : 'Lưu', kind: 'primary', onClick: async () => {
        const r = await api('adminSaveAdmin', { admin: { admin_id: x.admin_id, full_name: $('#a-name').value, email: $('#a-email').value, username: $('#a-user').value, role: $('#a-role').value } });
        if (!r.ok) { $('#a-err').textContent = errText(r); return false; }
        if (r.password) setTimeout(() => adminCred(r).then(viewAdmins), 0); else { toast('Đã lưu', 'ok'); viewAdmins(); }
      } }], 'md');
  }

  /* ------------------------------ cấu hình ------------------------------ */
  async function viewSettings() {
    const r = await call('adminGetSettings'); if (!r.ok) return;
    const sys = r.system;
    const vRow = (k, v, warn) => '<tr><th>' + k + '</th><td>' + v + (warn ? ' <span class="pill warn">' + warn + '</span>' : '') + '</td></tr>';
    const mismatch = sys.be_version !== FE_VERSION;
    const roles = ['HR', 'GRADER'];
    $('#panel').innerHTML = '<div class="panel-head"><h1>Cấu hình</h1></div>' +
      // --- thương hiệu
      '<section class="cfg"><h2>Thương hiệu</h2><p class="muted small">Hiện ở trang đăng nhập, trang làm bài của ứng viên và trang quản trị.</p>' +
      '<div class="cfg-brand"><div class="logo-box" id="logo-box"></div><div class="cfg-fields">' +
      '<label>Tên hiển thị<input id="s-brand" maxlength="40" value="' + esc(r.brand_name) + '"></label>' +
      '<div class="actions"><label class="btn ghost file-btn">Chọn logo…<input type="file" id="s-logo" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden></label>' +
      '<button class="btn ghost danger" id="s-logo-rm"' + (r.logo ? '' : ' disabled') + '>Bỏ logo</button></div>' +
      '<p class="muted small">PNG / JPG / WebP / SVG, nên dùng logo nền trong suốt. Ảnh được thu nhỏ còn cao tối đa 120 px trước khi lưu.</p>' +
      '<div class="actions"><button class="btn primary" id="s-brand-save">Lưu thương hiệu</button></div></div></div></section>' +
      // --- thư mục lưu file nộp
      '<section class="cfg"><h2>Lưu file nộp</h2><p class="muted small">Thư mục Google Drive mặc định chứa file ứng viên đính kèm (mỗi ứng viên 1 thư mục con). Bài test có thể đặt thư mục riêng ở <b>Bài test &amp; Import → Sửa</b>.</p>' +
      '<div class="folder-now" id="fd-now"></div>' +
      '<label>ID hoặc link thư mục Google Drive<input id="s-folder" placeholder="https://drive.google.com/drive/folders/… hoặc ID" value="' + esc(r.upload.mode === 'custom' ? r.upload.id : '') + '">' +
      '<span class="help">Chia sẻ thư mục cho tài khoản chủ Apps Script với quyền <b>Người chỉnh sửa</b>. Để trống = dùng thư mục tự tạo. File đã nộp trước đó vẫn ở chỗ cũ.</span></label>' +
      '<div class="actions" style="margin-top:12px"><button class="btn ghost" id="s-folder-check">Kiểm tra</button><button class="btn primary" id="s-folder-save">Lưu thư mục</button></div>' +
      '<div class="form-grid" style="max-width:560px;margin-top:8px">' +
      '<label>Tối đa mỗi file<div class="with-unit"><input id="s-file-mb" type="number" min="1" max="' + r.upload_limits.file_mb_cap + '" step="1" value="' + r.upload_limits.file_mb + '"><span class="unit">MB</span></div><span class="help">Tối đa ' + r.upload_limits.file_mb_cap + ' MB (giới hạn kỹ thuật của Apps Script)</span></label>' +
      '<label>Tổng mỗi ứng viên<div class="with-unit"><input id="s-total-mb" type="number" min="1" max="2000" step="1" value="' + r.upload_limits.total_mb + '"><span class="unit">MB</span></div><span class="help">Cộng mọi file ở mọi bài test</span></label></div>' +
      '<div class="actions" style="margin-top:12px"><button class="btn primary" id="s-limit-save">Lưu giới hạn dung lượng</button></div>' +
      (r.test_folder_count ? '<p class="sub" style="margin-top:10px">' + r.test_folder_count + ' bài test đang dùng thư mục riêng.</p>' : '') + '</section>' +
      // --- AI chấm bài
      '<section class="cfg"><h2>AI chấm bài</h2><p class="muted small">Dùng Claude (Anthropic) để chấm nháp câu tự luận / SQL theo tiêu chí của đề và viết nhận xét. Người chấm luôn xem lại trước khi hoàn tất.</p>' +
      '<label class="check"><input type="checkbox" id="s-ai-on"' + (r.ai.enabled ? ' checked' : '') + '> <span>Bật AI chấm bài</span></label>' +
      '<div class="form-grid" style="max-width:640px">' +
      '<label>API key Anthropic<input id="s-ai-key" type="password" autocomplete="off" placeholder="' + (r.ai.key_hint ? 'Đã lưu ' + esc(r.ai.key_hint) + ' – để trống nếu không đổi' : 'sk-ant-…') + '">' +
      '<span class="help">Lấy ở console.anthropic.com → API Keys. Chỉ lưu trên máy chủ Apps Script, không hiện lại.</span></label>' +
      '<label>Model<select id="s-ai-model">' + r.ai.models.map(m => '<option value="' + m + '"' + (m === r.ai.model ? ' selected' : '') + '>' + m +
        (m.indexOf('sonnet') > 0 ? ' (khuyến nghị)' : m.indexOf('opus') > 0 ? ' (kỹ nhất, chậm hơn)' : ' (nhanh, rẻ)') + '</option>').join('') + '</select></label>' +
      '<label class="full">Hướng dẫn chấm thêm (tuỳ chọn)<textarea id="s-ai-ins" rows="3" maxlength="3000" placeholder="vd. Ưu tiên tư duy dữ liệu bán lẻ thời trang; SQL chấp nhận cả PostgreSQL và MySQL…">' + esc(r.ai.instructions) + '</textarea></label></div>' +
      '<p class="notice" style="margin-top:12px">Khi bấm AI chấm, đề + bài làm + số liệu hành vi được gửi tới Anthropic API (không gửi họ tên, email, SĐT, file đính kèm). Chi phí tính theo tài khoản Anthropic của bạn, thường vài trăm đồng đến vài nghìn đồng / bài.</p>' +
      '<div class="actions" style="margin-top:12px"><button class="btn ghost" id="s-ai-test"' + (r.ai.key_hint ? '' : ' disabled') + '>Kiểm tra kết nối</button><button class="btn primary" id="s-ai-save">Lưu cấu hình AI</button></div></section>' +
      // --- phân quyền
      '<section class="cfg"><h2>Phân quyền</h2><p class="muted small"><b>Quản trị viên</b> luôn có toàn quyền, gồm cả quản lý tài khoản quản trị và trang Cấu hình.</p>' +
      '<div class="tbl"><table class="perm"><thead><tr><th>Quyền</th><th>Quản trị viên</th>' + roles.map(k => '<th>' + esc(r.role_label[k]) + '</th>').join('') + '</tr></thead><tbody>' +
      Object.keys(r.perm_defs).map(p => '<tr><td>' + esc(r.perm_defs[p]) + '</td><td class="c"><input type="checkbox" checked disabled></td>' +
        roles.map(k => '<td class="c"><input type="checkbox" data-perm="' + k + '|' + p + '"' + (r.perms[k].indexOf(p) >= 0 ? ' checked' : '') + '></td>').join('') + '</tr>').join('') +
      '</tbody></table></div><div class="actions"><button class="btn ghost" id="s-perm-default">Khôi phục mặc định</button><button class="btn primary" id="s-perm-save">Lưu phân quyền</button></div>' +
      '<p class="muted small">Áp dụng ở lần thao tác tiếp theo của người dùng (không cần đăng nhập lại).</p></section>' +
      // --- phiên bản
      '<section class="cfg"><h2>Phiên bản</h2><div class="tbl"><table class="kv">' +
      vRow('Giao diện (GitHub)', '<span class="mono">' + FE_VERSION + '</span>', mismatch ? 'lệch với máy chủ' : '') +
      vRow('Máy chủ (Apps Script)', '<span class="mono">' + esc(sys.be_version) + '</span>', mismatch ? 'cần cập nhật bên còn lại' : '') +
      vRow('Cấu trúc dữ liệu', '<span class="mono">' + esc(sys.layout) + '</span>', sys.layout_applied ? '' : 'chưa chạy menu Cài đặt') +
      vRow('Google Sheet', '<a href="' + esc(sys.spreadsheet.url) + '" target="_blank" rel="noopener">' + esc(sys.spreadsheet.name) + '</a> <span class="sub mono">' + esc(sys.spreadsheet.id) + '</span>') +
      vRow('API', '<span class="mono small">' + esc(String(CFG.API_URL || '').replace(/^(https:\/\/script\.google\.com\/macros\/s\/.{8}).*(.{6}\/exec)$/, '$1…$2')) + '</span>') +
      vRow('Trang làm bài', '<a href="' + esc(candidateUrl()) + '" target="_blank" rel="noopener">' + esc(candidateUrl()) + '</a>') +
      vRow('Múi giờ máy chủ', esc(sys.timezone)) +
      (r.updated_at ? vRow('Cấu hình sửa lần cuối', fmt(r.updated_at) + ' · ' + esc(r.updated_by)) : '') +
      '</table></div></section>';

    const drawFolder = u => {
      $('#fd-now').innerHTML = '<span class="pill ' + (u.mode === 'custom' ? 'active' : '') + '">' + (u.mode === 'custom' ? 'Chỉ định' : 'Tự tạo') + '</span> ' +
        (u.url ? '<a href="' + esc(u.url) + '" target="_blank" rel="noopener">📁 ' + esc(u.name) + '</a>' : '📁 ' + esc(u.name)) +
        (u.id ? ' <span class="sub mono">' + esc(u.id) + '</span>' : '') + (u.error ? '<div class="error">' + esc(u.error) + '</div>' : '');
    };
    drawFolder(r.upload);
    $('#s-folder-check').onclick = async () => {
      const v = $('#s-folder').value.trim(); if (!v) return toast('Để trống = dùng thư mục tự tạo', 'ok');
      const x = await api('adminCheckFolder', { folder: v });
      if (x.ok) toast('Mở được: ' + x.name, 'ok'); else toast(errText(x), 'err');
    };
    $('#s-ai-save').onclick = async () => {
      const ai = { enabled: $('#s-ai-on').checked, model: $('#s-ai-model').value, instructions: $('#s-ai-ins').value };
      const k = $('#s-ai-key').value.trim(); if (k) ai.api_key = k;
      const x = await call('adminSaveSettings', { ai: ai }); if (!x.ok) return;
      $('#s-ai-key').value = ''; $('#s-ai-key').placeholder = x.ai.key_hint ? 'Đã lưu ' + x.ai.key_hint + ' – để trống nếu không đổi' : 'sk-ant-…';
      $('#s-ai-test').disabled = !x.ai.key_hint;
      toast('Đã lưu cấu hình AI' + (x.ai.ready ? '' : (x.ai.enabled ? ' – còn thiếu API key' : ' (đang tắt)')), 'ok');
    };
    $('#s-ai-test').onclick = async () => {
      const b = $('#s-ai-test'); b.disabled = true; b.textContent = 'Đang kiểm tra…';
      const x = await api('adminAiTest'); b.disabled = false; b.textContent = 'Kiểm tra kết nối';
      toast(x.ok ? 'Kết nối OK · ' + x.model + ' · ' + (x.ms / 1000).toFixed(1) + ' giây' : errText(x) + (x.detail ? ': ' + x.detail : ''), x.ok ? 'ok' : 'err');
    };
    $('#s-limit-save').onclick = async () => {
      const x = await call('adminSaveSettings', { upload_limits: { file_mb: Number($('#s-file-mb').value), total_mb: Number($('#s-total-mb').value) } }); if (!x.ok) return;
      toast('Đã lưu: ' + x.upload_limits.file_mb + ' MB/file, tổng ' + x.upload_limits.total_mb + ' MB/ứng viên', 'ok');
    };
    $('#s-folder-save').onclick = async () => {
      const x = await call('adminSaveSettings', { upload_folder: $('#s-folder').value.trim() }); if (!x.ok) return;
      drawFolder(x.upload); toast(x.upload.mode === 'custom' ? 'Đã lưu: ' + x.upload.name : 'Đã chuyển về thư mục tự tạo', 'ok');
    };
    let logo = r.logo || '';
    const drawLogo = () => { $('#logo-box').innerHTML = logo ? '<img alt="logo" src="' + esc(logo) + '">' : '<span class="brand">' + esc($('#s-brand').value || 'ROUTINE') + '</span>'; $('#s-logo-rm').disabled = !logo; };
    drawLogo();
    $('#s-brand').oninput = () => { if (!logo) drawLogo(); };
    $('#s-logo').onchange = async e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try { logo = await shrinkLogo(f); drawLogo(); toast('Đã nạp logo (' + Math.round(logo.length * 0.75 / 1024) + ' KB). Bấm "Lưu thương hiệu" để áp dụng.', 'ok'); }
      catch (err) { toast(err.message || 'Không đọc được ảnh', 'err'); }
    };
    $('#s-logo-rm').onclick = () => { logo = ''; drawLogo(); };
    $('#s-brand-save').onclick = async () => {
      const x = await call('adminSaveSettings', { brand_name: $('#s-brand').value, logo: logo }); if (!x.ok) return;
      applyBrand({ brand_name: x.brand_name, logo: x.logo }); toast('Đã lưu thương hiệu', 'ok');
    };
    const setBoxes = perms => $$('[data-perm]').forEach(c => { const [k, p] = c.dataset.perm.split('|'); c.checked = (perms[k] || []).indexOf(p) >= 0; });
    $('#s-perm-default').onclick = () => setBoxes(r.default_perms);
    $('#s-perm-save').onclick = async () => {
      const perms = { HR: [], GRADER: [] };
      $$('[data-perm]').forEach(c => { if (c.checked) { const [k, p] = c.dataset.perm.split('|'); perms[k].push(p); } });
      const x = await call('adminSaveSettings', { perms: perms }); if (x.ok) toast('Đã lưu phân quyền', 'ok');
    };
  }

  /** Thu nhỏ logo trên trình duyệt (cao ≤ 120px, rộng ≤ 480px) → data URL WebP/PNG nhỏ gọn. */
  function shrinkLogo(file) {
    return new Promise((resolve, reject) => {
      if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) return reject(new Error('Chỉ nhận PNG, JPG, WebP hoặc SVG'));
      if (file.size > 5 * 1024 * 1024) return reject(new Error('Ảnh tối đa 5 MB'));
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const k = Math.min(1, 120 / (img.naturalHeight || 120), 480 / (img.naturalWidth || 480));
        const w = Math.max(1, Math.round((img.naturalWidth || 480) * k)), h = Math.max(1, Math.round((img.naturalHeight || 120) * k));
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h); URL.revokeObjectURL(url);
        let out = cv.toDataURL('image/webp', 0.9);
        if (!/^data:image\/webp/.test(out)) out = cv.toDataURL('image/png');
        if (out.length > 88000) out = cv.toDataURL('image/jpeg', 0.85);
        if (out.length > 88000) return reject(new Error('Logo quá chi tiết, hãy dùng ảnh đơn giản hơn'));
        resolve(out);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Không đọc được ảnh')); };
      img.src = url;
    });
  }

  /* ------------------------------ thương hiệu + phiên bản ------------------------------ */
  function applyBrand(cfg) {
    if (!cfg) return;
    try { localStorage.setItem('rt_brand', JSON.stringify(cfg)); } catch (e) {}
    $$('.brand').filter(el => !el.closest('#logo-box')).forEach(el => {
      el.classList.toggle('has-logo', !!cfg.logo);
      A.brand = cfg.brand_name || A.brand;
      el.innerHTML = cfg.logo ? '<img class="brand-logo" alt="' + esc(cfg.brand_name) + '" src="' + esc(cfg.logo) + '">' : esc(cfg.brand_name || 'ROUTINE');
    });
  }
  function renderVersion() {
    const el = $('#side-ver'); if (!el || !A.me) return;
    const be = A.me.be_version;
    el.innerHTML = 'v' + esc(FE_VERSION) + (be && be !== FE_VERSION ? ' <span class="pill warn" title="Giao diện ' + esc(FE_VERSION) + ' · Máy chủ ' + esc(be) + '">lệch máy chủ ' + esc(be) + '</span>' : '');
    el.title = 'Giao diện ' + FE_VERSION + ' · Máy chủ ' + (be || '?');
  }

  /* ------------------------------ logs ------------------------------ */
  async function viewLogs() {
    $('#panel').innerHTML = '<div class="panel-head"><h1>Nhật ký</h1><div class="toolbar"><input id="log-q" placeholder="Lọc theo người, sự kiện, nội dung…"><button class="btn ghost sm" id="log-go">Lọc</button></div></div><div id="log-table"></div>';
    const load = async () => {
      const r = await call('adminLogs', { q: $('#log-q').value, limit: 300 }); if (!r.ok) return;
      $('#log-table').innerHTML = table(['Thời gian', 'Người thực hiện', 'Sự kiện', 'Chi tiết'], r.logs.map(l => [fmt(l.timestamp), esc(l.actor), '<span class="mono">' + esc(l.event) + '</span>', '<span class="small">' + esc(l.detail) + '</span>']));
    };
    $('#log-go').onclick = load; $('#log-q').addEventListener('keydown', e => { if (e.key === 'Enter') load(); });
    load();
  }

  // Logo / tên hiển thị: dùng bản lưu trên máy ngay, cập nhật từ máy chủ chạy ngầm (đồng thời đánh thức Apps Script)
  try { applyBrand(JSON.parse(localStorage.getItem('rt_brand') || 'null')); } catch (e) {}
  if (CFG.API_URL && !/PASTE_DEPLOYMENT_ID/.test(CFG.API_URL)) api('publicConfig').then(r => { if (r && r.ok) applyBrand({ brand_name: r.brand_name, logo: r.logo }); });
  /* ------------------------------ boot ------------------------------ */
  (async function boot() {
    if (!CFG.API_URL || /PASTE_DEPLOYMENT_ID/.test(CFG.API_URL)) { $('#login-error').textContent = 'Chưa cấu hình API_URL trong config.js.'; return; }
    A.token = store.get('rt_admin_token');
    if (!A.token) return showView('login');
    // Có sẵn thông tin phiên (vừa đăng nhập ở trang chính) → hiện ngay, xác nhận lại với server chạy ngầm
    let cached = null; try { cached = JSON.parse(store.get('rt_admin_me') || 'null'); } catch (e) {}
    if (cached) { A.me = cached; afterAuth(); }
    const r = await api('adminMe');
    if (!r.ok) return logout(r.error === 'SESSION_EXPIRED' ? '' : errText(r));
    const changed = !cached || cached.must_change_pw !== r.me.must_change_pw || cached.role !== r.me.role ||
      JSON.stringify(cached.perms || []) !== JSON.stringify(r.me.perms || []) || cached.be_version !== r.me.be_version;
    A.me = r.me; store.set('rt_admin_me', JSON.stringify(r.me));
    if (changed) afterAuth();
  })();
})();
