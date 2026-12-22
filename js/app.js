/* ============================================================
   Madrasa Reports — app (SAMPLE)
   Hash router + views. Talks only to DB (data.js), so the
   Supabase swap later touches nothing here.
   ============================================================ */
(function () {
  'use strict';

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function nameDisplay(s) {
    return esc(String(s == null ? '' : s).replace(/Sheikh\s*/gi, 'Ustad ')).replace(/\s+/g, ' ').trim();
  }
  function nameClean(s) {
    return String(s == null ? '' : s).replace(/Sheikh\s*/gi, 'Ustad ').replace(/\s+/g, ' ').trim();
  }
  /* two-letter initials: Ustad/Sheikh is a title prefix, the name starts after
     it; hyphenated parts count (Atta-ul-Rahman → AR, Anees → A) */
  function initialsOf(name) {
    const parts = String(name || '').replace(/^(sheikh|ustad)\s+/i, '').trim().split(/[\s\-]+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  function num(n) {
    if (n === null || n === undefined || n === '') return '—';
    return I18N.digits(n);
  }

  const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_UR = ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'];
  const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

  function fmtDate(ds) {
    const p = ds.split('-').map(Number);
    const m = p[1] - 1;
    if (I18N.get() === 'ur') {
      return I18N.urDigits(p[2]) + ' ' + MONTHS_UR[m] + ' ' + I18N.urDigits(p[0]);
    }
    if (I18N.get() === 'ar') {
      return I18N.arDigits(p[2]) + ' ' + MONTHS_AR[m] + ' ' + I18N.arDigits(p[0]);
    }
    return p[2] + ' ' + MONTHS_EN[m] + ' ' + p[0];
  }

  function monthLabel(y, m) {
    if (I18N.get() === 'ur') return MONTHS_UR[m - 1] + ' ' + I18N.urDigits(y);
    if (I18N.get() === 'ar') return MONTHS_AR[m - 1] + ' ' + I18N.arDigits(y);
    return MONTHS_EN[m - 1] + ' ' + y;
  }

  function todayDs() { return DB.todayStr(); }
  function yesterdayDs() { return DB.addDays(todayDs(), -1); }

  function dstr(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  /* ---------- toast ---------- */
  let toastTimer = null;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  /* ---------- router ---------- */
  function parseHash() {
    const h = location.hash.replace(/^#\/?/, '');
    const parts = h.split('?');
    const seg = parts[0].split('/').filter(Boolean);
    const q = {};
    if (parts[1]) parts[1].split('&').forEach(function (kv) {
      const i = kv.indexOf('=');
      if (i > 0) q[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1));
    });
    return { seg: seg, q: q };
  }

  function nav(path) {
    location.hash = '#/' + path;
  }

  let suppressRecord = false;
  function redirect(path) {
    const target = '#/' + path;
    if (location.hash !== target) {
      suppressRecord = true;
      location.replace(target);
    }
  }

  /* ---------- export group (one Export button that expands to options) ---------- */
  function exportGroup(items) {
    return '<span class="export-group no-print">' +
      '<button class="btn btn-ghost btn-sm" data-action="export-menu">⬇ ' + I18N.t('export') + '<span class="export-caret">▾</span></button>' +
      '<span class="export-menu">' +
        items.map(function (it) {
          return '<button class="export-item" data-action="' + it.action + '">' + it.label + '</button>';
        }).join('') +
      '</span>' +
    '</span>';
  }

  function exportButton(action, label) {
    return '<button class="btn btn-ghost btn-sm" data-action="' + action + '">⬇ ' + label + '</button>';
  }

  function importButton() {
    return '<button class="btn btn-ghost btn-sm" data-action="import-data">⬆ ' + I18N.t('import') + '</button>';
  }

  /* ---------- action registries (replaced on every render → no stacking) ---------- */
  let viewActions = {};
  let changeActions = {};
  var collapsedShifts = {};

  document.addEventListener('click', function (e) {
    const btn = e.target.closest('[data-action]');
    /* close all open export menus (except for export-menu which toggles) */
    if (!btn || btn.getAttribute('data-action') !== 'export-menu') {
      document.querySelectorAll('.export-group.open').forEach(function (g) { g.classList.remove('open'); });
    }
    if (!btn) return;
    const a = btn.getAttribute('data-action');
    if (viewActions[a]) { viewActions[a](btn, e); return; }
    if (a === 'toggle-lang') {
      const langs = ['en', 'ur', 'ar'];
      const cur = I18N.get();
      const next = langs[(langs.indexOf(cur) + 1) % langs.length];
      I18N.set(next);
      route();
    } else if (a === 'toggle-theme') {
      const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('mdm_theme', cur); } catch (e) {}
      applyLangTheme();
      route();
    } else if (a === 'home') {
      const s = DB.getSession();
      redirect(s && s.role === 'principal' ? 'principal' : 'dashboard');
    } else if (a === 'logout') {
      DB.logout();
      nav('login');
    } else if (a === 'back') {
      if (lastRouteHash && lastRouteHash !== location.hash) {
        isBackNav = true;
        location.hash = lastRouteHash;
      } else {
        const s = DB.getSession();
        redirect(s && s.role === 'principal' ? 'principal' : 'dashboard');
      }
    } else if (a === 'export-menu') {
      document.querySelectorAll('.export-group.open').forEach(function (g) {
        if (g !== btn.closest('.export-group')) g.classList.remove('open');
      });
      const group = btn.closest('.export-group');
      if (group) group.classList.toggle('open');
    } else if (a === 'import-data') {
      const input = document.getElementById('import-file');
      if (input) input.click();
    } else if (a === 'export-excel') {
      exportAllExcel();
    } else if (a === 'export-pdf') {
      exportAllPdf();
    } else if (a === 'export-data') {
      exportData();
    } else if (a === 'go-password') {
      nav('password');
    } else if (a === 'install-app') {
      handleInstallClick();
    }
  });

  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'import-file') {
      handleImportFile(e.target);
      return;
    }
    const el = e.target.closest('[data-change]');
    if (!el) return;
    const fn = changeActions[el.getAttribute('data-change')];
    if (fn) fn(el, e);
  });

  function applyLangTheme() {
    document.documentElement.setAttribute('lang', I18N.get());
    document.documentElement.setAttribute('dir', I18N.get() === 'ur' || I18N.get() === 'ar' ? 'rtl' : 'ltr');
    let theme = 'light';
    try { theme = localStorage.getItem('mdm_theme') || 'light'; } catch (e) {}
    document.documentElement.setAttribute('data-theme', theme);
  }

  /* ---------- main render ---------- */
  const app = document.getElementById('app');

  async function route() {
    const { seg, q } = parseHash();
    viewActions = {};
    changeActions = {};
    const session = DB.getSession();
    if (seg.length === 0 || seg[0] === 'login') {
      if (session) redirect('dashboard');
      else renderLogin();
      return;
    }
    if (!session) {
      if (seg[0] === 'signup') { renderSignup(); return; }
      redirect('login'); return;
    }

    /* parents only see their own portal (+ password change + invite/profile) */
    if (session.role === 'parent' && seg[0] !== 'parent' && seg[0] !== 'invite' && seg[0] !== 'signup' && seg[0] !== 'profile' && seg[0] !== 'password') {
      redirect('parent');
      return;
    }
    if (session.role !== 'parent' && (seg[0] === 'parent' || seg[0] === 'invite')) {
      redirect('dashboard');
      return;
    }

    try {
      if (seg[0] === 'dashboard') await renderDashboard(session);
      else if (seg[0] === 'student' && seg[1]) await renderStudentForm(session, seg[1], q.date || todayDs());
      else if (seg[0] === 'history' && seg[1]) await renderHistory(session, seg[1], q);
      else if (seg[0] === 'principal') await renderPrincipal(session);
      else if (seg[0] === 'classes') await renderClasses(session);
      else if (seg[0] === 'class' && seg[1]) await renderClass(session, seg[1]);
      else if (seg[0] === 'pfees') await renderPrincipalFees(session);
      else if (seg[0] === 'fees') await renderQariFees(session);
      else if (seg[0] === 'reports') await renderReports(session);
      else if (seg[0] === 'weekly' && seg[1]) await renderWeekly(session, seg[1]);
      else if (seg[0] === 'monthly' && seg[1]) await renderMonthly(session, seg[1]);
      else if (seg[0] === 'attendance' && seg[1]) await renderAttendance(session, seg[1]);
      else if (seg[0] === 'attendance-class') await renderClassAttendance(session);
      else if (seg[0] === 'quick') await renderQuickEntry(session);
      else if (seg[0] === 'classday') await renderClassDay(session);
      else if (seg[0] === 'progress' && seg[1]) await renderClassProgress(session, seg[1]);
      else if (seg[0] === 'trash') await renderTrash(session);
      else if (seg[0] === 'huffaz') await renderHuffaz(session);
      else if (seg[0] === 'password') await renderChangePassword(session);
      else if (seg[0] === 'invite') await renderInvite(session);
      else if (seg[0] === 'profile') await renderParentProfile(session);
      else if (seg[0] === 'parent') await renderParentDashboard(session);
      else redirect('dashboard');
    } catch (e) {
      console.error('Route render failed:', e);
      toast(I18N.get() === 'ur' ? 'کچھ غلط ہو گیا، دوبارہ کوشش کریں' : 'Something went wrong, try again');
      redirect('dashboard');
    }
  }

  let lastRouteHash = null;
  let isBackNav = false;
  window.addEventListener('hashchange', function (e) {
    const old = e.oldURL ? e.oldURL.split('#')[1] : null;
    if (old && old !== 'login' && !isBackNav && !suppressRecord) lastRouteHash = '#' + old;
    isBackNav = false;
    suppressRecord = false;
    route();
  });

  /* quick-entry day guard: a PWA left open overnight still shows yesterday —
     snap it to the new day as soon as the app becomes visible again */
  function qeDayRolled() {
    try {
      if (parseHash().seg[0] !== 'quick' || !qeRenderDay) return false;
      return todayDs() !== qeRenderDay;
    } catch (e) { return false; }
  }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && qeDayRolled()) route();
  });
  window.addEventListener('focus', function () { if (qeDayRolled()) route(); });

  /* ---------- LOGIN ---------- */
  async function renderLogin() {
    applyLangTheme();
    const t = I18N.t;
    app.innerHTML = '' +
      '<div class="login-wrap">' +
        '<div class="auth-tools">' +
          (DB.installHint ? '<button class="icon-btn" data-action="install-app" title="' + esc(t('parentInstallApp')) + '">📲</button>' : '') +
          '<button class="icon-btn" data-action="toggle-lang">' + nextLangLabel() + '</button>' +
          '<button class="icon-btn" data-action="toggle-theme">' + (document.documentElement.getAttribute('data-theme') === 'dark' ? '☀' : '☾') + '</button>' +
        '</div>' +
        '<div class="plaque"><img src="assets/logo.png" alt="' + esc(t('appName')) + '"></div>' +
        '<div class="login-title">' +
          '<span class="urdu">' + t('urduName') + '</span>' +
          '<div class="h-display" style="margin-top:4px">' + esc(t('appName')) + '</div>' +
          '<div class="tag">' + esc(t('tagline')) + '</div>' +
        '</div>' +
        '<form class="card login-card" id="login-form">' +
          '<div class="field">' +
            '<label for="uid">' + t('userId') + '</label>' +
            '<input id="uid" name="uid" autocomplete="username" inputmode="email" placeholder="you@madrasa.com" required>' +
          '</div>' +
          '<div class="field">' +
            '<label for="pwd">' + t('password') + '</label>' +
            '<input id="pwd" name="pwd" type="password" autocomplete="current-password" required>' +
          '</div>' +
          '<button type="submit" class="btn btn-primary btn-block">' + t('login') + '</button>' +
        '</form>' +
        '<div style="margin-top:10px;text-align:center">' +
          '<a href="#/signup" style="font-size:.85rem;color:var(--gold)">👨‍👩‍👧 ' + t('signupTitle') + '</a>' +
        '</div>' +
        '<div class="login-foot">' + t('sampleOnly') + '</div>' +
      '</div>';

    document.getElementById('login-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      const uid = document.getElementById('uid').value.trim();
      const pwd = document.getElementById('pwd').value;
      const session = await DB.login(uid, pwd);
      if (!session) { toast(t('loginError')); return; }
      nav('dashboard');
    });
  }

  /* ---------- CHANGE PASSWORD ---------- */
  async function renderChangePassword(session) {
    const t = I18N.t;
    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">🔐</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + t('changePassword') + '</h1>' +
        '<div class="card" style="margin-top:14px">' +
          '<div class="field">' +
            '<label for="cp-cur">' + t('currentPassword') + '</label>' +
            '<input id="cp-cur" type="password" autocomplete="current-password">' +
          '</div>' +
          '<div class="field">' +
            '<label for="cp-new">' + t('newPassword') + '</label>' +
            '<input id="cp-new" type="password" autocomplete="new-password">' +
          '</div>' +
          '<div class="field">' +
            '<label for="cp-conf">' + t('confirmPassword') + '</label>' +
            '<input id="cp-conf" type="password" autocomplete="new-password">' +
          '</div>' +
          '<button class="btn btn-primary btn-block" data-action="cp-save">' + t('changePassword') + '</button>' +
        '</div>' +
      '</main>';

    viewActions['cp-save'] = async function () {
      const cur = document.getElementById('cp-cur').value;
      const nw = document.getElementById('cp-new').value;
      const conf = document.getElementById('cp-conf').value;
      if (nw.length < 6) { toast(t('passwordShort')); return; }
      if (nw !== conf) { toast(t('passwordMismatch')); return; }
      const res = await DB.changePassword(cur, nw);
      if (!res.ok) {
        if (res.error === 'wrong_password') toast(t('wrongPassword'));
        else toast(t('saveFailed'));
        return;
      }
      toast(t('passwordChanged'));
      nav('dashboard');
    };
  }

  /* ---------- PARENT PROFILE ---------- */
  async function renderParentProfile(session) {
    const t = I18N.t;
    const prof = await DB.getProfile(session.id);
    const students = await DB.getParentStudents();
    const kids = students.map(function (st) {
      return '<button class="student-row" style="width:100%;text-align:left;margin-bottom:8px;cursor:pointer" data-action="pf-kid" data-id="' + st.id + '">' +
        '<div style="display:flex;align-items:center;gap:10px">' +
          '<span style="font-size:1.1rem">👦</span>' +
          '<div>' +
            '<div style="font-weight:600">' + nameDisplay(st.name) + '</div>' +
            (st.parentNumber ? '<div style="font-size:.8rem;color:var(--ink-soft)">📞 ' + esc(st.parentNumber) + '</div>' : '') +
          '</div>' +
        '</div>' +
      '</button>';
    }).join('') || '<div class="card" style="margin-top:14px;border-color:var(--gold);background:var(--gold-soft)">' + t('profileNoKids') + '</div>';

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">👤</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + t('profile') + '</h1>' +
        '<div class="card" style="margin-top:14px">' +
          '<div class="section-title">' + t('profileWelcome') + '</div>' +
          '<div class="field">' +
            '<label for="pf-name">' + t('profileEditName') + '</label>' +
            '<input id="pf-name" value="' + esc((prof && prof.name) || '') + '" autocomplete="name">' +
          '</div>' +
          '<div class="field">' +
            '<label for="pf-phone">' + t('profileEditPhone') + '</label>' +
            '<input id="pf-phone" type="tel" inputmode="tel" autocomplete="tel" value="' + esc((prof && prof.phone) || '') + '" placeholder="' + esc(t('parentPhonePlaceholder')) + '">' +
          '</div>' +
          '<button class="btn btn-primary btn-block" data-action="pf-save">' + t('profileSave') + '</button>' +
          '<a class="btn btn-ghost btn-block" href="#/password" style="margin-top:8px">🔐 ' + t('changePassword') + '</a>' +
        '</div>' +
        '<div class="card" style="margin-top:14px">' +
          '<div class="section-title">' + t('profileMyKids') + '</div>' +
          '<div style="font-size:.85rem;color:var(--ink-soft);margin-bottom:10px">' + t('profileKidsSub') + '</div>' +
          kids +
        '</div>' +
      '</main>';

    viewActions['pf-save'] = async function () {
      const name = document.getElementById('pf-name').value.trim();
      const phone = document.getElementById('pf-phone').value.trim();
      if (!name) { toast(t('nameRequired')); return; }
      if (phone && !/^[+0-9][0-9\s\-()]{5,19}$/.test(phone)) { toast(t('parentPhoneBad')); return; }
      const res = await DB.updateParentProfile(session.id, { name: name, phone: phone });
      if (!res.ok) { toast(t('saveFailed')); return; }
      toast(t('profileSaved'));
      nav('parent');
    };
    viewActions['pf-kid'] = function (btn) {
      nav('parent?c=' + btn.getAttribute('data-id') + '&v=overview');
    };
  }

  /* ---------- INVITE (parent onboarding) ---------- */
  async function renderInvite(session) {
    const t = I18N.t;
    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">' + t('invite') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + t('inviteTitle') + '</h1>' +
        '<div class="card" style="margin-top:14px">' +
          '<div style="font-size:.9rem;color:var(--ink-soft);margin-bottom:10px">' + t('inviteSub') + '</div>' +
          '<div class="field">' +
            '<label for="iv-code">' + t('inviteCode') + '</label>' +
            '<input id="iv-code" placeholder="' + t('inviteCodePlaceholder') + '" style="text-transform:uppercase">' +
          '</div>' +
          '<button class="btn btn-primary btn-block" data-action="iv-lookup">' + t('inviteLookup') + '</button>' +
        '</div>' +
        '<div id="iv-result"></div>' +
      '</main>';

    viewActions['iv-lookup'] = async function () {
      const code = document.getElementById('iv-code').value.trim();
      if (!code) return;
      const stu = await DB.lookupInvite(code);
      const box = document.getElementById('iv-result');
      if (!stu) {
        box.innerHTML = '<div class="card" style="margin-top:14px;border-color:var(--bad)">' + t('inviteNotFound') + '</div>';
        return;
      }
      box.innerHTML =
        '<div class="card" style="margin-top:14px">' +
          '<div class="section-title">' + t('inviteConfirmTitle') + '</div>' +
          '<div style="font-size:.9rem;color:var(--ink-soft);margin-bottom:10px">' + t('inviteConfirmSub') + '</div>' +
          '<div class="student-row" style="padding:12px"><div>' +
            '<div style="font-weight:600">' + nameDisplay(stu.name) + '</div>' +
          '</div></div>' +
          '<button class="btn btn-primary btn-block" data-action="iv-claim" style="margin-top:10px">' + t('inviteCreateAccount') + '</button>' +
          '<div style="font-size:.8rem;color:var(--ink-soft);margin-top:8px">' + t('inviteAccountSub') + '</div>' +
        '</div>';
      viewActions['iv-claim'] = async function () {
        /* staff accounts must never be flipped to parent: a qari testing a
           code here would permanently lose the qari role */
        if (session && (session.role === 'qari' || session.role === 'principal')) { toast(t('inviteStaffBlock')); return; }
        const res = await DB.claimInvite(code);
        if (!res.ok) { toast(t('saveFailed')); return; }
        toast(t('inviteLinked'));
        nav('parent');
      };
    };
  }

  /* ---------- PARENT SELF-SIGNUP (guest-accessible) ---------- */
  async function renderSignup() {
    applyLangTheme();
    const t = I18N.t;
    app.innerHTML = '' +
      '<div class="login-wrap">' +
        '<div class="auth-tools">' +
          (DB.installHint ? '<button class="icon-btn" data-action="install-app" title="' + esc(t('parentInstallApp')) + '">📲</button>' : '') +
          '<button class="icon-btn" data-action="toggle-lang">' + nextLangLabel() + '</button>' +
          '<button class="icon-btn" data-action="toggle-theme">' + (document.documentElement.getAttribute('data-theme') === 'dark' ? '☀' : '☾') + '</button>' +
        '</div>' +
        '<div class="plaque"><img src="assets/logo.png" alt="' + esc(t('appName')) + '"></div>' +
        '<div class="login-title">' +
          '<span class="urdu">' + t('urduName') + '</span>' +
          '<div class="h-display" style="margin-top:4px">' + esc(t('signupTitle')) + '</div>' +
          '<div class="tag">' + esc(t('signupSub')) + '</div>' +
        '</div>' +
        '<div class="card login-card">' +
          '<div class="field">' +
            '<label for="su-code">' + t('inviteCode') + '</label>' +
            '<input id="su-code" placeholder="' + t('inviteCodePlaceholder') + '" style="text-transform:uppercase">' +
          '</div>' +
          '<button class="btn btn-primary btn-block" data-action="su-lookup">' + t('inviteLookup') + '</button>' +
        '</div>' +
        '<div id="su-result"></div>' +
        '<div style="margin-top:10px;text-align:center">' +
          '<a href="#/login" style="font-size:.85rem;color:var(--gold)">' + t('signupHaveAccount') + '</a>' +
        '</div>' +
      '</div>';

    viewActions['su-lookup'] = async function () {
      const code = document.getElementById('su-code').value.trim().toUpperCase();
      if (!code) return;
      const stu = await DB.lookupInvite(code);
      const box = document.getElementById('su-result');
      if (!stu) {
        box.innerHTML = '<div class="card" style="margin-top:14px;border-color:var(--bad)">' + t('inviteNotFound') + '</div>';
        return;
      }
      box.innerHTML =
        '<div class="card" style="margin-top:14px">' +
          '<div class="section-title">' + t('inviteConfirmTitle') + '</div>' +
          '<div class="student-row" style="padding:12px"><div>' +
            '<div style="font-weight:600">' + nameDisplay(stu.name) + '</div>' +
          '</div></div>' +
          '<div class="field">' +
            '<label for="su-name">' + t('parentName') + '</label>' +
            '<input id="su-name" autocomplete="name" placeholder="' + esc(t('parentNamePlaceholder')) + '">' +
          '</div>' +
          '<div class="field">' +
            '<label for="su-phone">' + t('parentPhone') + '</label>' +
            '<input id="su-phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="' + esc(t('parentPhonePlaceholder')) + '">' +
          '</div>' +
          '<div class="field">' +
            '<label for="su-email">' + t('parentEmail') + '</label>' +
            '<input id="su-email" type="email" autocomplete="email" placeholder="you@madrasa.com">' +
            '<div style="font-size:.78rem;color:var(--ink-soft);margin-top:4px">' + t('parentEmailHint') + '</div>' +
          '</div>' +
          '<div class="field">' +
            '<label for="su-pwd">' + t('password') + '</label>' +
            '<input id="su-pwd" type="password" autocomplete="new-password">' +
          '</div>' +
          '<div class="field">' +
            '<label for="su-pwd2">' + t('confirmPassword') + '</label>' +
            '<input id="su-pwd2" type="password" autocomplete="new-password">' +
          '</div>' +
          '<button class="btn btn-primary btn-block" data-action="su-create" style="margin-top:4px">' + t('inviteCreateAccount') + '</button>' +
        '</div>';
      viewActions['su-create'] = async function () {
        const name = document.getElementById('su-name').value.trim();
        const phone = document.getElementById('su-phone').value.trim();
        const email = document.getElementById('su-email').value.trim();
        const pwd = document.getElementById('su-pwd').value;
        const pwd2 = document.getElementById('su-pwd2').value;
        if (!name) { toast(t('nameRequired')); return; }
        if (phone && !/^[+0-9][0-9\s\-()]{5,19}$/.test(phone)) { toast(t('parentPhoneBad')); return; }
        if (!email) { toast(t('emailRequired')); return; }
        if (pwd.length < 6) { toast(t('passwordShort')); return; }
        if (pwd !== pwd2) { toast(t('passwordMismatch')); return; }
        const res = await DB.signupParent(code, name, phone, email, pwd);
        if (!res.ok) {
          toast(res.error === 'bad_email' ? t('parentEmailBad') : res.error === 'invalid_code' ? t('inviteNotFound') : res.error === 'email_taken' ? t('emailTaken') : t('saveFailed'));
          return;
        }
        toast(t('inviteLinked'));
        nav('parent');
      };
    };
  }

  /* ---------- PARENT DASHBOARD ---------- */
  async function renderParentDashboard(session) {
    const t = I18N.t;
    const students = await DB.getParentStudents();
    const classes = await DB.getParentClasses();
    const now = new Date();
    const ym = ymOf(now.getFullYear(), now.getMonth() + 1);
    const { q } = parseHash();

    const VIEWS = ['overview', 'daily', 'weekly', 'monthly', 'attendance'];

    let cur = students[0] || null;
    if (q && q.c) {
      const hit = students.filter(function (s) { return s.id === q.c; })[0];
      if (hit) cur = hit;
    }
    const view = (q && VIEWS.indexOf(q.v) >= 0) ? q.v : 'overview';

    const chips = students.map(function (st) {
      const on = cur && st.id === cur.id;
      return '<button class="p-chip' + (on ? ' on' : '') + '" data-action="p-child" data-id="' + st.id + '">' + nameDisplay(st.name) + '</button>';
    }).join('');

    const tabLabels = {};
    tabLabels.overview = t('parentOverview');
    tabLabels.daily = t('parentDaily');
    tabLabels.weekly = t('parentWeekly');
    tabLabels.monthly = t('parentMonthly');
    tabLabels.attendance = t('parentAttendance');
    const tabBar = VIEWS.map(function (v) {
      return '<button class="p-tab' + (v === view ? ' on' : '') + '" data-action="p-tab" data-view="' + v + '">' + tabLabels[v] + '</button>';
    }).join('');

    let content = '';
    if (!cur) {
      content = '<div class="card" style="margin-top:14px;border-color:var(--gold);background:var(--gold-soft)">' + t('parentNoStudents') + '</div>';
} else if (view === 'overview') {
      content = await parentOverview(cur, classes);
    } else if (view === 'daily') {
      content = await parentDaily(cur, classes, q);
    } else if (view === 'weekly') {
      content = await parentWeekly(cur, classes, q);
    } else if (view === 'monthly') {
      content = await parentMonthly(cur, classes, q);
    } else if (view === 'attendance') {
      content = await parentAttendance(cur, q);
    }

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">' + t('parentPortal') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + nameDisplay(session.name) + '</h1>' +
        '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap" class="no-print">' +
          '<button class="btn btn-primary btn-sm" data-action="invite-more">+ ' + t('invite') + '</button>' +
          '<a class="btn btn-ghost btn-sm" href="#/profile">👤 ' + t('profile') + '</a>' +
          (DB.installHint ?
            '<button class="btn btn-ghost btn-sm" data-action="install-app">📲 ' + t('parentInstallApp') + '</button>' : '') +
          '<a class="btn btn-ghost btn-sm" href="#/password">🔐 ' + t('changePassword') + '</a>' +
        '</div>' +
        (students.length > 1 ? '<div class="p-chips">' + chips + '</div>' : '') +
        '<div class="p-tabs">' + tabBar + '</div>' +
        content +
      '</main>';
    viewActions['invite-more'] = function () { nav('invite'); };
    viewActions['install-app'] = function () {
      handleInstallClick();
    };
    viewActions['p-child'] = function (btn) {
      nav('parent?c=' + btn.getAttribute('data-id') + '&v=' + view);
    };
    viewActions['p-tab'] = function (btn) {
      nav('parent?c=' + (cur ? cur.id : '') + '&v=' + btn.getAttribute('data-view'));
    };
    changeActions['p-month'] = function (el) {
      nav('parent?c=' + (cur ? cur.id : '') + '&v=' + view + '&ym=' + el.value);
    };
    changeActions['p-week'] = function (el) {
      nav('parent?c=' + (cur ? cur.id : '') + '&v=' + view + '&wk=' + el.value);
    };
  }

  /* ---------- PARENT portal views ---------- */

  function parentTrack(st, classes) {
    return st.type || (classes[st.classId] && classes[st.classId].type) || 'hifz';
  }

  function parentManzilName(r, manzilIsTri) {
    if (!r.present || !r.manzilDone) return '—';
    if (manzilIsTri) return (r.manzilPara ? I18N.t('manzilPara') + ' ' + num(r.manzilPara) + ' · ' : '') + manzilDisplay(r.manzil);
    const parts = [];
    if (r.manzilPages) parts.push(num(r.manzilPages) + 'p');
    if (r.manzilLines) parts.push(num(r.manzilLines) + 'l');
    return parts.join('+') || '—';
  }

  function parentSabaqCell(r, isQaida) {
    if (!r.present) return '—';
    if (!r.sabaqDone) return I18N.t('notDone');
    if (isQaida) return I18N.t('lessonNo') + ' ' + num(r.pages || 0);
    const parts = [];
    if (r.pages) parts.push(num(r.pages) + 'p');
    if (r.lines) parts.push(num(r.lines) + 'l');
    return parts.join('+') || '—';
  }

  /* Late (tilawa/qaida) + Test (hifz) markers appended to a present status */
  function presentMark(r) {
    if (!r.present) return '';
    return (r.late ? ' (' + I18N.t('late') + ' ✓)' : '') + (r.testDone ? ' (' + I18N.t('test') + ' ✓)' : '');
  }

  async function parentOverview(st, classes) {
    const t = I18N.t;
    const cls = classes[st.classId];
    const manzilIsTri = parentTrack(st, classes) === 'hifz';
    const isQaida = parentTrack(st, classes) === 'qaida';
    const daysBack = 13;
    const fromDs = DB.addDays(todayDs(), -daysBack);
    const reps = await DB.getParentReportRange(st.id, fromDs, todayDs());
    const keys = Object.keys(reps).sort();
    let present = 0, absent = 0;
    keys.forEach(function (k) { if (reps[k].present) present++; else absent++; });

    const rows = keys.slice(-10).reverse().map(function (k) {
      const r = reps[k];
      return '<tr class="' + (r.present ? '' : 'absent') + '">' +
        '<td>' + fmtDate(k) + '</td>' +
        '<td>' + (r.present ? '✓ ' + t('present') + presentMark(r) : '✗ ' + t('absent')) + '</td>' +
        '<td>' + parentSabaqCell(r, isQaida) + '</td>' +
        '<td>' + (r.present ? (r.sabqiDone ? '✓' : '—') : '—') + '</td>' +
        '<td>' + (r.present ? parentManzilName(r, manzilIsTri) : '—') + '</td>' +
      '</tr>';
    }).join('');

    return (
      '<div class="card p-card">' +
        '<div class="p-card-top">' +
          '<div>' +
            '<div style="font-weight:800;font-size:1.05rem">' + nameDisplay(st.name) + '</div>' +
            '<div class="meta">' + t('parentClass') + ': ' + nameDisplay(cls ? cls.name : '—') + ' · ' + (isQaida ? t('lessonNo') : t('para')) + ' ' + num(st.para) +
              (st.currentPage && !isQaida ? ' · ' + t('page') + ' ' + num(st.currentPage) : '') +
              (!isQaida && (st.fromStart != null || st.fromEnd != null) ? ' · ' + t('fromStart') + ' ' + num(st.fromStart || 0) + ' · ' + t('fromEnd') + ' ' + num(st.fromEnd || 0) : '') +
              (st.testsPassed > 0 ? ' · ✓ ' + t('tests') + ' ' + num(st.testsPassed) : '') + '</div>' +
          '</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
'<span class="badge badge-ok">' + t('parentPresentCount') + ': ' + num(present) + '</span>' +
            '<span class="badge badge-miss">' + t('parentAbsentCount') + ': ' + num(absent) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="section-title" style="margin:12px 0 6px">' + t('parentRecentDays') + '</div>' +
        (rows ? '<div class="tbl-wrap"><table class="tbl">' +
          '<thead><tr><th>' + t('date') + '</th><th>' + t('status') + '</th><th>' + t('sabaq') + '</th><th>' + t('sabqi') + '</th><th>' + t('manzil') + '</th></tr></thead>' +
          '<tbody>' + rows + '</tbody></table></div>' :
          '<div class="empty-note">' + t('noReports') + '</div>') +
      '</div>'
    );
  }

  async function parentDaily(st, classes, q) {
    const t = I18N.t;
const manzilIsTri = parentTrack(st, classes) === 'hifz';
    const isQaida = parentTrack(st, classes) === 'qaida';
    const now = new Date();
    const months = feeMonths(6);
    const sel = safeYm(q);
    const reps = await DB.getMonthReports(st.id, sel.y, sel.m);
    const daysInMonth = new Date(sel.y, sel.m, 0).getDate();
    const today = todayDs();
    let presentCount = 0, absentCount = 0;
    const rows = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = sel.y + '-' + String(sel.m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      if (ds > today) continue;
      const r = reps[ds];
      if (!r) continue;
      if (r.present) presentCount++; else absentCount++;
      rows.push({ ds: ds, r: r });
    }

    return (
      '<div class="stat-row">' +
        '<div class="stat"><div class="n">' + num(presentCount) + '</div><div class="l">' + t('presentCount') + '</div></div>' +
        '<div class="stat"><div class="n">' + num(absentCount) + '</div><div class="l">' + t('absentDays') + '</div></div>' +
        '<div class="stat"><div class="n">' + num(rows.length) + '</div><div class="l">' + t('totalDays') + '</div></div>' +
      '</div>' +
      '<div class="field">' +
        '<label>' + t('month') + '</label>' +
        '<select id="p-month" data-change="p-month">' +
          months.map(function (mo) {
            const mv = ymOf(mo.y, mo.m);
            return '<option value="' + mv + '"' + (mv === ymOf(sel.y, sel.m) ? ' selected' : '') + '>' + monthLabel(mo.y, mo.m) + '</option>';
          }).join('') +
        '</select>' +
      '</div>' +
      (rows.length === 0 ?
        '<div class="empty-note">' + t('noReports') + '</div>' :
        '<div class="tbl-wrap"><table class="tbl">' +
          '<thead><tr><th>' + t('day') + '</th><th>' + t('date') + '</th><th>' + t('status') + '</th><th>' + t('sabaq') + '</th><th>' + t('sabqi') + '</th><th>' + t('manzil') + '</th><th>' + t('comment') + '</th></tr></thead>' +
          '<tbody>' + rows.map(function (row) {
            const r = row.r;
            return '<tr class="' + (r.present ? '' : 'absent') + '">' +
              '<td class="num">' + num(parseInt(row.ds.slice(8), 10)) + '</td>' +
              '<td>' + fmtDate(row.ds) + '</td>' +
              '<td>' + (r.present ? '✓ ' + t('present') + presentMark(r) : '✗ ' + t('absent')) + '</td>' +
              '<td>' + parentSabaqCell(r, isQaida) + '</td>' +
              '<td>' + (r.present ? (r.sabqiDone ? '✓' : '—') : '—') + '</td>' +
              '<td>' + (r.present ? parentManzilName(r, manzilIsTri) : '—') + '</td>' +
              '<td class="cmt">' + (r.comment ? esc(r.comment) : '—') + '</td>' +
            '</tr>';
          }).join('') + '</tbody></table></div>')
    );
  }

  async function parentWeekly(st, classes, q) {
    const t = I18N.t;
    const weekStarts = lastNWeekStarts(6);
    let wk = weekStartOf(todayDs());
    if (q && q.wk && weekStarts.indexOf(q.wk) >= 0) wk = q.wk;
    const auto = { newSafa: 0, sabaqDays: 0 };
    const weekReps = await DB.getReportRange(st.id, wk, DB.addDays(wk, 6));
    for (let i = 0; i < 7; i++) {
      const ds = DB.addDays(wk, i);
      const rep = weekReps[ds];
      if (rep && rep.present && rep.sabaqDone) {
        auto.newSafa += (rep.pages || 0);
        auto.sabaqDays++;
      }
    }
    const saved = await DB.getWeekly(st.id, wk);

    return (
      '<div class="field">' +
        '<label>' + t('weekOf') + '</label>' +
        '<select id="p-week" data-change="p-week">' +
          weekStarts.map(function (m) {
            return '<option value="' + m + '"' + (m === wk ? ' selected' : '') + '>' + weekLabel(m) + '</option>';
          }).join('') +
        '</select>' +
      '</div>' +
      '<div class="card p-card">' +
        '<div class="p-card-top">' +
          '<div style="font-weight:800">' + weekLabel(wk) + '</div>' +
        '</div>' +
        '<div class="stat-row">' +
          '<div class="stat"><div class="n">' + num(saved && saved.newSafa != null ? saved.newSafa : auto.newSafa) + '</div><div class="l">' + t('newSafa') + '</div></div>' +
          '<div class="stat"><div class="n">' + num(saved && saved.sabaqDays != null ? saved.sabaqDays : auto.sabaqDays) + '</div><div class="l">' + t('sabaqDays') + '</div></div>' +
        '</div>' +
        '<div class="field" style="margin-top:10px"><label>' + t('manzilComment') + '</label><div class="meta">' + (saved && saved.manzilComment ? esc(saved.manzilComment) : '—') + '</div></div>' +
        '<div class="field"><label>' + t('bigComment') + '</label><div class="meta">' + (saved && saved.bigComment ? esc(saved.bigComment) : '—') + '</div></div>' +
        '<p style="color:var(--ink-soft);font-size:.8rem;margin-top:8px">' + (saved ? t('savedReport') : t('parentReportNotSaved')) + '</p>' +
      '</div>'
    );
  }

  async function parentMonthly(st, classes, q) {
    const t = I18N.t;
    const sel = safeYm(q);
    const ym = ymOf(sel.y, sel.m);
    const reps = await DB.getMonthReports(st.id, sel.y, sel.m);
    let present = 0, absent = 0, total = 0;
    Object.keys(reps).forEach(function (ds) {
      const r = reps[ds];
      if (r.present) present++; else absent++;
      total++;
    });
    const saved = await DB.getMonthlyReport(st.id, ym);
    const months = feeMonths(6);

    return (
      '<div class="field">' +
        '<label>' + t('month') + '</label>' +
        '<select id="p-month" data-change="p-month">' +
          months.map(function (mo) {
            const mv = ymOf(mo.y, mo.m);
            return '<option value="' + mv + '"' + (mv === ym ? ' selected' : '') + '>' + monthLabel(mo.y, mo.m) + '</option>';
          }).join('') +
        '</select>' +
      '</div>' +
      '<div class="card p-card">' +
        '<div class="section-title">' + t('attendanceSummary') + '</div>' +
        '<div class="stat-row">' +
          '<div class="stat"><div class="n">' + num(present) + '</div><div class="l">' + t('presentDaysShort') + '</div></div>' +
          '<div class="stat"><div class="n">' + num(absent) + '</div><div class="l">' + t('absentDaysShort') + '</div></div>' +
          '<div class="stat"><div class="n">' + num(total) + '</div><div class="l">' + t('totalDaysShort') + '</div></div>' +
        '</div>' +
        '<div class="section-title" style="margin-top:12px">' + t('educationalSituation') + '</div>' +
        '<div class="meta">' + (saved && saved.comment ? esc(saved.comment) : '—') + '</div>' +
        '<p style="color:var(--ink-soft);font-size:.8rem;margin-top:8px">' + (saved ? t('savedReport') : t('noMonthData')) + '</p>' +
      '</div>'
    );
  }

  async function parentAttendance(st, q) {
    const t = I18N.t;
    const months = feeMonths(6);
    const sel = safeYm(q);
    const reps = await DB.getMonthReports(st.id, sel.y, sel.m);
    const daysInMonth = new Date(sel.y, sel.m, 0).getDate();
    const today = todayDs();
    const firstDay = new Date(sel.y, sel.m - 1, 1).getDay();
    const firstCol = (firstDay + 6) % 7;
    let presentCount = 0, absentCount = 0, marked = 0;
    const cells = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = sel.y + '-' + String(sel.m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      let state = null;
      if (ds <= today) {
        const r = reps[ds];
        if (r) {
          state = r.present ? 'p' : 'a';
          if (r.present) presentCount++; else absentCount++;
          marked++;
        }
      }
      cells.push({ d: d, state: state, future: ds > today });
    }
    const grid = [];
    for (let i = 0; i < firstCol; i++) grid.push('<span class="att-cell empty"></span>');
    cells.forEach(function (c) {
      const cls = c.future ? 'empty' : (c.state === 'p' ? 'ok' : c.state === 'a' ? 'bad' : 'none');
      grid.push('<span class="att-cell ' + cls + '"><b>' + num(c.d) + '</b></span>');
    });

    return (
      '<div class="stat-row">' +
        '<div class="stat"><div class="n">' + num(presentCount) + '</div><div class="l">' + t('presentCount') + '</div></div>' +
        '<div class="stat"><div class="n">' + num(absentCount) + '</div><div class="l">' + t('absentDays') + '</div></div>' +
        '<div class="stat"><div class="n">' + num(marked) + '</div><div class="l">' + t('totalDays') + '</div></div>' +
      '</div>' +
      '<div class="field">' +
        '<label>' + t('month') + '</label>' +
        '<select id="p-month" data-change="p-month">' +
          months.map(function (mo) {
            const mv = ymOf(mo.y, mo.m);
            return '<option value="' + mv + '"' + (mo.y === sel.y && mo.m === sel.m ? ' selected' : '') + '>' + monthLabel(mo.y, mo.m) + '</option>';
          }).join('') +
        '</select>' +
      '</div>' +
      '<div class="att-grid">' + grid.join('') + '</div>' +
      '<div style="display:flex;gap:14px;margin-top:10px;font-size:.8rem;color:var(--ink-soft);flex-wrap:wrap">' +
        '<span><span class="att-key ok"></span> ' + t('present') + '</span>' +
        '<span><span class="att-key bad"></span> ' + t('absent') + '</span>' +
        '<span><span class="att-key none"></span> ' + t('noMark') + '</span>' +
      '</div>'
    );
  }

  /* ---------- DASHBOARD (qari) ---------- */
  async function renderDashboard(session) {
    const t = I18N.t;
    if (session.role === 'principal') { redirect('principal'); return; }
    const cls = await DB.getClass(session.classId);
    if (!cls) {
      app.innerHTML = '' +
        topbar(false) +
        '<main class="app-main">' +
          '<div class="greet">' +
            '<span class="eyebrow">' + t('welcome') + '</span>' +
            '<h1>' + nameDisplay(session.name) + '</h1>' +
          '</div>' +
          '<div class="empty-note">' + t('noClassAssigned') + '</div>' +
        '</main>';
      return;
    }
    const students = await DB.getStudents(session.classId);
    const today = todayDs();
    const dayReps = await DB.getDayReports(students.map(function (s) { return s.id; }), today);
    let todayReportCount = 0, presentCount = 0;
    const hasReports = {};
    for (const s of students) {
      const rep = dayReps[s.id];
      if (rep) { todayReportCount++; if (rep.present) presentCount++; hasReports[s.id] = true; }
      else hasReports[s.id] = false;
    }

    app.innerHTML = '' +
      topbar(false) +
      '<main class="app-main">' +
        '<div class="greet">' +
          '<span class="eyebrow">' + t('welcome') + '</span>' +
          '<h1>' + nameDisplay(session.name) + '</h1>' +
          '<span class="pill">' + nameDisplay(cls.name) + '</span>' +
        '</div>' +
        '<div class="stat-row">' +
          '<div class="stat"><div class="n">' + num(students.length) + '</div><div class="l">' + t('students') + '</div></div>' +
          '<div class="stat"><div class="n">' + num(presentCount) + '</div><div class="l">' + t('presentToday') + '</div></div>' +
          '<div class="stat"><div class="n">' + num(students.length - todayReportCount) + '</div><div class="l">' + t('pendingToday') + '</div></div>' +
        '</div>' +
        '<div class="dash-actions">' +
          '<a class="btn btn-red btn-block" href="#/reports">📊 ' + t('reports') + '</a>' +
          '<a class="btn btn-blue btn-block" href="#/attendance-class">📅 ' + t('attendance') + '</a>' +
          '<a class="btn btn-gold btn-block" href="#/fees">💰 ' + t('qariFees') + '</a>' +
          '<a class="btn btn-ghost btn-block" href="#/quick">⚡ ' + t('quickEntry') + '</a>' +
          '<a class="btn btn-ghost btn-block" href="#/classday">🗓 ' + t('classDay') + '</a>' +
          '<div class="dash-sub-actions">' +
          (DB.installHint ?
            '<button class="btn btn-ghost btn-sm" data-action="install-app">📲 ' + t('parentInstallApp') + '</button>' : '') +
          '<a class="btn btn-ghost btn-sm" href="#/password">🔐 ' + t('changePassword') + '</a>' +
          '</div>' +
        '</div>' +
        (students.length - todayReportCount > 0 ?
          '<div class="card" style="margin-top:14px;border-color:var(--gold);background:var(--gold-soft)">' +
            '<div style="font-weight:700;font-size:.95rem;margin-bottom:6px">⚠️ ' + t('reminder') + '</div>' +
            '<div style="margin-bottom:6px;font-size:.85rem">' + t('reminderSub') + '</div>' +
            '<div style="margin-bottom:8px">' +
              students.filter(function (s) { return !hasReports[s.id]; }).map(function (s) {
                return '<a href="#/student/' + s.id + '?date=' + today + '" style="color:var(--link);text-decoration:underline;margin-right:10px;font-size:.85rem">' + nameDisplay(s.name) + '</a>';
              }).join('') +
            '</div>' +
            '<a class="btn btn-primary btn-sm" href="#/quick">⚡ ' + t('enterNow') + '</a>' +
          '</div>' : '') +
        '<div class="section-title">' + t('myStudents') + '</div>' +
        '<div class="student-grid">' +
          students.map(function (s) {
            const done = hasReports[s.id];
            const stTrack = s.type || cls.type || 'hifz';
            return (
              '<a class="student-card" href="#/student/' + s.id + '?date=' + today + '">' +
                '<span class="avatar">' + esc(s.name.charAt(0)) + '</span>' +
                '<span class="s-card-body">' +
                  '<span class="n">' + nameDisplay(s.name) + '</span><br>' +
                  '<span class="m">' + t('para') + ' ' + num(s.para) + ' · ' + t('page') + ' ' + num(s.currentPage || '—') +
                  ' · ' + (stTrack === 'hifz' ? (s.fullTime ? t('fullTime') : t('partTime')) : (s.shift ? (t('shift' + s.shift.replace('sh', '')) + ' (' + (s.shift === 'sh1' ? '8-10' : s.shift === 'sh2' ? '10-12' : s.shift === 'sh3' ? '4-6' : '6-8') + ')') : t('shiftNone'))) + '</span>' +
                '</span>' +
                '<span class="status-dot' + (done ? ' done' : '') + '" title="' + (done ? t('done') : t('pendingToday')) + '"></span>' +
              '</a>'
            );
          }).join('') +
        '</div>' +
      '</main>';
  }

  /* quick-entry day guard: which date was rendered, on which device-day */
  let qeDs = null, qeRenderDay = null, qeDirty = false;
  /* principal fees: last viewable month, so year-switching restores it */
  let lastFeeYm = null;

  /* ---------- STUDENT FORM ---------- */
  let draft = null;

  function draftKey(sid, ds) { return 'md-draft:' + sid + ':' + ds; }

  function loadDraft(sid, ds) {
    try {
      const raw = localStorage.getItem(draftKey(sid, ds));
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function saveDraft(d) {
    if (!d) return;
    try { localStorage.setItem(draftKey(d.sid, d.ds), JSON.stringify(d)); }
    catch (e) { /* storage full/unavailable — ignore */ }
  }

  function clearDraft(sid, ds) {
    try { localStorage.removeItem(draftKey(sid, ds)); } catch (e) { /* ignore */ }
  }

  function buildDraft(sid, ds, existing) {
    const r = existing || {};
    const base = {
      sid: sid, ds: ds,
      present: r.present !== undefined ? r.present : true,
      sabaqDone: !!r.sabaqDone,
      sabqiDone: !!r.sabqiDone,
      manzilDone: !!r.manzilDone,
      manzil: r.manzil || 'half',
      manzilPara: r.manzilPara || 0,
      pages: r.pages || 0,
      lines: r.lines || 0,
      manzilPages: r.manzilPages || 0,
      manzilLines: r.manzilLines || 0,
      comment: r.comment || '',
      reason: !!r.reason,
      late: !!r.late,
      testDone: !!r.testDone
    };
    /* merge a previously saved draft over defaults (never raw) so stale or
       legacy draft shapes — missing keys, null comment — can never crash
       the form on open or on save */
    const saved = loadDraft(sid, ds);
    if (saved && saved.sid === sid && saved.ds === ds) {
      Object.keys(base).forEach(function (k) {
        if (k === 'sid' || k === 'ds') return;
        if (saved[k] !== undefined) base[k] = saved[k];
      });
    }
    if (base.comment == null) base.comment = '';
    else base.comment = String(base.comment);
    return base;
  }

  function captureWidgets() {
    const g = function (id) { return document.getElementById(id); };
    const s1 = g('sw-sabaq'), s2 = g('sw-sabqi'), s3 = g('sw-manzil');
    if (s1) draft.sabaqDone = s1.checked;
    if (s2) draft.sabqiDone = s2.checked;
    if (s3) draft.manzilDone = s3.checked;
    const pg = g('f-pages'), ln = g('f-lines');
    if (pg) draft.pages = parseInt(pg.value, 10) || 0;
    if (ln) draft.lines = parseFloat(ln.value) || 0; /* parseFloat: qaida lines include 0.5 */
    const mpg = g('f-mpages'), mln = g('f-mlines');
    if (mpg) draft.manzilPages = parseInt(mpg.value, 10) || 0;
    if (mln) draft.manzilLines = parseInt(mln.value, 10) || 0;
    const fmanz = g('f-manzil');
    if (fmanz) draft.manzil = fmanz.value;
    const fmp2 = g('f-manzil-para');
    if (fmp2) draft.manzilPara = parseInt(fmp2.value, 10) || 0;
    const cm = g('f-comment');
    if (cm) draft.comment = cm.value;
    const rsn = g('sw-reason');
    if (rsn) draft.reason = rsn.checked;
    const lt = g('sw-late');
    if (lt) draft.late = lt.checked;
    const tst = g('sw-test');
    if (tst) draft.testDone = tst.checked;
    saveDraft(draft);
  }

  function wireDraftAutosave() {
    const ids = ['sw-sabaq', 'sw-sabqi', 'sw-manzil', 'f-pages', 'f-lines', 'f-mpages', 'f-mlines', 'f-manzil', 'f-manzil-para', 'f-comment', 'sw-reason', 'sw-late', 'sw-test'];
    ids.forEach(function (id) {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('change', function () {
        if (draft && draft.sid) {
          captureWidgets();
          const badge = document.getElementById('draft-badge');
          if (badge) badge.style.display = 'inline-flex';
        }
      });
      el.addEventListener('input', function () {
        if (draft && draft.sid) {
          captureWidgets();
          const badge = document.getElementById('draft-badge');
          if (badge) badge.style.display = 'inline-flex';
        }
      });
    });
  }

  async function renderStudentForm(session, sid, ds) {
    const t = I18N.t;
    if (session.role === 'principal') { redirect('history/' + sid); return; }
    const student = await DB.getStudent(sid);
    if (!student) { redirect('dashboard'); return; }
    if (session.role === 'qari' && session.classId !== student.classId) { redirect('dashboard'); return; }
    const cls = await DB.getClass(student.classId);
    const track = student.type || (cls && cls.type) || 'hifz';

    const existing = await DB.getReport(sid, ds);
    if (!draft || draft.sid !== sid || draft.ds !== ds) draft = buildDraft(sid, ds, existing);
    const rep = draft;
    const today = todayDs();
    const minDs = DB.addDays(today, -2);
    const locked = ds < minDs;

    /* which fields a student of this track gets */
    const isQaida = track === 'qaida';
    const showSabqi = track === 'hifz';
    const showManzil = track !== 'qaida';
    const manzilIsTri = track === 'hifz';
    const trackLabel = t(track === 'hifz' ? 'hifz' : track === 'tilawa' ? 'tilawa' : 'qaida');
    const sabaqRange = isQaida ? 17 : 10;

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">' + t('reportFor') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + nameDisplay(student.name) + '</h1>' +
        '<div class="pill" style="margin-top:8px">' + (isQaida ? t('lessonNo') : t('para')) + ' ' + num(student.para) +
          (track === 'hifz' ? ' · ' + t('category') + ' ' + esc(student.category) : '') + ' · ' + esc(trackLabel) +
          (track !== 'qaida' && (student.fromStart != null || student.fromEnd != null) ? ' · ' + t('fromStart') + ' ' + num(student.fromStart || 0) + ' · ' + t('fromEnd') + ' ' + num(student.fromEnd || 0) : '') +
          (track === 'hifz' && student.testsPassed > 0 ? ' · ✓ ' + t('tests') + ' ' + num(student.testsPassed) : '') +
          (track !== 'hifz' && student.shift ? ' · 🕗 ' + esc(t('shift' + student.shift.replace('sh', '')) + ' (' + (student.shift === 'sh1' ? '8-10' : student.shift === 'sh2' ? '10-12' : student.shift === 'sh3' ? '4-6' : '6-8') + ')') : '') + '</div>' +
        (locked ? '<div class="card" style="margin-top:14px;border-color:var(--bad)">' + t('locked') + '</div>' : '') +
        (!existing ? '<div class="card" style="margin-top:14px;border-color:var(--gold);background:var(--gold-soft)">' + t('noReportForDay') + '</div>' : '') +
        '<div class="card" style="margin-top:14px">' +
          '<div class="field">' +
            '<label for="f-date">' + t('date') + '</label>' +
            '<input type="date" id="f-date" data-change="f-date" value="' + ds + '" max="' + today + '" min="' + minDs + '"' + (locked ? ' disabled' : '') + '>' +
          '</div>' +
          '<div class="section-title" style="margin-top:6px">' + t('attendance') + '</div>' +
          '<div class="seg">' +
            '<button type="button" class="opt present' + (rep.present ? ' on present' : '') + '" data-action="set-present" data-v="1">' + t('present') + '</button>' +
            '<button type="button" class="opt absent' + (!rep.present ? ' on absent' : '') + '" data-action="set-present" data-v="0">' + t('absent') + '</button>' +
          '</div>' +
          '</div>' +
          (rep.present ?
            '<div class="card" style="margin-top:14px">' +
            '<div class="tick-row">' +
              '<div><div class="lbl">' + t('sabaq') + '</div><div class="sub">' + t('sabaqSub') + '</div></div>' +
              '<label class="switch"><input type="checkbox" id="sw-sabaq"' + (rep.sabaqDone ? ' checked' : '') + (locked ? ' disabled' : '') + '><span class="track"></span></label>' +
            '</div>' +
            '<div class="reveal' + (rep.sabaqDone ? ' open' : '') + '" id="reveal-sabaq">' +
              '<div class="sub-row">' +
                '<div class="field"><label for="f-pages">' + (isQaida ? t('lessonNo') : t('pages')) + '</label>' +
                  '<select id="f-pages"' + (locked ? ' disabled' : '') + '>' + rangeOpts(sabaqRange, rep.pages) + '</select></div>' +
                '<div class="field"><label for="f-lines">' + t('lines') + '</label>' +
                  '<select id="f-lines"' + (locked ? ' disabled' : '') + '>' + (isQaida ? linesOpts(rep.lines) : rangeOpts(20, rep.lines)) + '</select></div>' +
              '</div>' +
            '</div>' +
            (showSabqi ?
              '<div class="tick-row">' +
                '<div><div class="lbl">' + t('sabqi') + '</div><div class="sub">' + t('sabqiSub') + '</div></div>' +
                '<label class="switch"><input type="checkbox" id="sw-sabqi"' + (rep.sabqiDone ? ' checked' : '') + (locked ? ' disabled' : '') + '><span class="track"></span></label>' +
              '</div>' : '') +
            (showManzil ?
              '<div class="tick-row">' +
                '<div><div class="lbl">' + t('manzil') + '</div><div class="sub">' + t('manzilSub') + '</div></div>' +
                '<label class="switch"><input type="checkbox" id="sw-manzil"' + (rep.manzilDone ? ' checked' : '') + (locked ? ' disabled' : '') + '><span class="track"></span></label>' +
              '</div>' : '') +
            (showManzil && manzilIsTri ?
              '<div class="reveal' + (rep.manzilDone ? ' open' : '') + '" id="reveal-manzil">' +
                '<div class="sub-row">' +
                  '<div class="field"><label for="f-manzil-para">' + t('manzilPara') + '</label>' +
                    '<select id="f-manzil-para"' + (locked ? ' disabled' : '') + '>' + rangeOpts(30, rep.manzilPara) + '</select></div>' +
                  '<div class="field"><label for="f-manzil">' + t('manzil') + '</label>' +
                    '<select id="f-manzil"' + (locked ? ' disabled' : '') + '>' + manzilOptsHtml(manzilDisplay(rep.manzil)) + '</select></div>' +
                '</div>' +
              '</div>' : '') +
            (showManzil && !manzilIsTri ?
              '<div class="reveal' + (rep.manzilDone ? ' open' : '') + '" id="reveal-manzil">' +
                '<div class="sub-row">' +
                  '<div class="field"><label for="f-mpages">' + t('pages') + '</label>' +
                    '<select id="f-mpages"' + (locked ? ' disabled' : '') + '>' + rangeOpts(10, rep.manzilPages) + '</select></div>' +
                  '<div class="field"><label for="f-mlines">' + t('lines') + '</label>' +
                    '<select id="f-mlines"' + (locked ? ' disabled' : '') + '>' + rangeOpts(20, rep.manzilLines) + '</select></div>' +
                '</div>' +
              '</div>' : '') +
            (manzilIsTri ?
              '<div class="tick-row">' +
                '<div><div class="lbl">' + t('test') + '</div><div class="sub">' + t('testSub') + '</div></div>' +
                '<label class="switch"><input type="checkbox" id="sw-test"' + (rep.testDone ? ' checked' : '') + (locked ? ' disabled' : '') + '><span class="track"></span></label>' +
              '</div>' :
              '<div class="tick-row">' +
                '<div><div class="lbl">' + t('late') + '</div><div class="sub">' + t('lateSub') + '</div></div>' +
                '<label class="switch"><input type="checkbox" id="sw-late"' + (rep.late ? ' checked' : '') + (locked ? ' disabled' : '') + '><span class="track"></span></label>' +
              '</div>') +
            '<div class="field" style="margin-top:12px">' +
              '<label for="f-comment">' + t('commentForParents') + ' <small style="color:var(--ink-soft)">' + t('commentHint') + '</small></label>' +
              '<textarea id="f-comment" rows="2" placeholder="' + t('commentHint') + '"' + (locked ? ' disabled' : '') + '>' + esc(rep.comment || '') + '</textarea>' +
            '</div>' +
          '</div>' : '') +
          (!rep.present ?
            '<div class="card" style="margin-top:14px">' +
            '<div class="tick-row">' +
              '<div><div class="lbl">' + t('reason') + '</div><div class="sub">' + t('reasonSub') + '</div></div>' +
              '<label class="switch"><input type="checkbox" id="sw-reason"' + (rep.reason ? ' checked' : '') + (locked ? ' disabled' : '') + '><span class="track"></span></label>' +
            '</div>' +
            '<div class="field" style="margin-top:12px">' +
              '<label for="f-comment">' + t('commentForParents') + ' <small style="color:var(--ink-soft)">' + t('commentHint') + '</small></label>' +
              '<textarea id="f-comment" rows="2" placeholder="' + t('commentHint') + '"' + (locked ? ' disabled' : '') + '>' + esc(rep.comment || '') + '</textarea>' +
            '</div>' +
          '</div>' : '') +
        '<div style="display:flex;gap:10px;margin-top:16px;align-items:center">' +
          (!locked ? '<button class="btn btn-primary btn-block" data-action="save-report">' + t('save') + '</button>' : '') +
          '<a class="btn btn-ghost" href="#/history/' + sid + '">' + t('viewHistory') + '</a>' +
        '</div>' +
        '<div id="draft-badge" style="display:none;margin-top:10px;align-items:center;gap:6px;color:var(--gold);font-size:.8rem">💾 ' + t('draftSaved') + '</div>' +
      '</main>';

    changeActions['f-date'] = function (el) {
      draft = null;
      const v = el.value;
      if (v) nav('student/' + sid + '?date=' + v);
    };
    if (rep.present) {
      document.getElementById('sw-sabaq').addEventListener('change', function () {
        draft.sabaqDone = this.checked;
        document.getElementById('reveal-sabaq').classList.toggle('open', this.checked);
      });
      if (showSabqi) {
        document.getElementById('sw-sabqi').addEventListener('change', function () { draft.sabqiDone = this.checked; });
      }
      if (showManzil) {
        document.getElementById('sw-manzil').addEventListener('change', function () {
          draft.manzilDone = this.checked;
          document.getElementById('reveal-manzil').classList.toggle('open', this.checked);
        });
      }
      if (manzilIsTri) {
        document.getElementById('sw-test').addEventListener('change', function () { draft.testDone = this.checked; });
      } else {
        document.getElementById('sw-late').addEventListener('change', function () { draft.late = this.checked; });
      }
    }
    wireDraftAutosave();

    viewActions['set-present'] = function (btn) {
      captureWidgets();
      draft.present = btn.getAttribute('data-v') === '1';
      renderStudentForm(session, sid, ds);
    };
    viewActions['save-report'] = function () {
      captureWidgets();
      const rep2 = {
        present: draft.present,
        sabaqDone: draft.present && draft.sabaqDone,
        pages: draft.present && draft.sabaqDone ? (draft.pages || null) : null,
        lines: draft.present && draft.sabaqDone ? (draft.lines || null) : null,
        sabqiDone: draft.present && draft.sabqiDone,
        manzilDone: draft.present && draft.manzilDone,
        manzil: draft.present && draft.manzilDone && manzilIsTri ? draft.manzil : null,
        manzilPara: draft.present && draft.manzilDone && manzilIsTri ? (draft.manzilPara || null) : null,
        manzilPages: draft.present && draft.manzilDone && !manzilIsTri ? (draft.manzilPages || null) : null,
        manzilLines: draft.present && draft.manzilDone && !manzilIsTri ? (draft.manzilLines || null) : null,
        comment: ((draft.comment == null ? '' : String(draft.comment)).trim() || null),
        reason: !draft.present && !!draft.reason,
        late: draft.present && !manzilIsTri && !!draft.late,
        testDone: draft.present && manzilIsTri && !!draft.testDone
      };
      if (rep2.sabaqDone && !rep2.pages && !rep2.lines) {
        toast(I18N.get() === 'ur' ? 'سبق کے لیے صفحات یا سطریں منتخب کریں' : 'Select pages or lines for Sabaq.');
        return;
      }
      if (rep2.manzilDone && manzilIsTri && !rep2.manzilPara) {
        toast(t('manzilParaRequired'));
        return;
      }
      DB.saveReport(sid, ds, rep2).then(function (res) {
        if (res && res.ok === false) { toast(t('saveFailed')); return; }
        clearDraft(sid, ds);
        draft = null;
        toast(t('saved'));
        nav('dashboard');
      });
    };
  }

  function rangeOpts(max, selected) {
    let out = '<option value="0">—</option>';
    for (let i = 1; i <= max; i++) {
      out += '<option value="' + i + '"' + (selected === i ? ' selected' : '') + '>' + num(i) + '</option>';
    }
    return out;
  }

  /* qaida lines: —, 0.5 (half line), 1–20. 0.5 needs the
     reports.lines numeric migration (see migration-qaida-half-line.sql). */
  function linesOpts(selected) {
    let out = '<option value="0">—</option>';
    const sel = Number(selected) || 0;
    const vals = [0.5];
    for (let i = 1; i <= 20; i++) vals.push(i);
    vals.forEach(function (v) {
      out += '<option value="' + v + '"' + (sel === v ? ' selected' : '') + '>' + num(v) + '</option>';
    });
    return out;
  }

  const MANZIL_OPTS = ['0.25', '0.5', '0.75', '1', '1.25', '1.5'];
  function manzilOptsHtml(selected) {
    return MANZIL_OPTS.map(function (v) {
      return '<option value="' + v + '"' + (selected === v ? ' selected' : '') + '>' + v + '</option>';
    }).join('');
  }
  function manzilDisplay(v) {
    if (MANZIL_OPTS.indexOf(v) >= 0) return v;
    if (v === 'half') return '0.5';
    if (v === 'third') return '0.75';
    if (v === 'full') return '1';
    return '—';
  }

  /* ---------- HISTORY ---------- */
  async function renderHistory(session, sid, q) {
    const t = I18N.t;
    const student = await DB.getStudent(sid);
    if (!student) { redirect('dashboard'); return; }
    if (session.role === 'qari' && session.classId !== student.classId) { redirect('dashboard'); return; }
    const clsH = await DB.getClass(student.classId);
    const trackH = student.type || (clsH && clsH.type) || 'hifz';
    const manzilIsTri = trackH === 'hifz';

    const now = new Date();
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({ y: d.getFullYear(), m: d.getMonth() + 1 });
    }
    const sel = safeYm(q);
    const reps = await DB.getMonthReports(sid, sel.y, sel.m);
    const daysInMonth = new Date(sel.y, sel.m, 0).getDate();
    const today = todayDs();

    let presentCount = 0, absentCount = 0;
    const canEdit = session.role !== 'principal';
    const rows = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = sel.y + '-' + String(sel.m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      if (ds > today) continue;
      const r = reps[ds];
      if (!r) continue;
      if (r.present) presentCount++; else absentCount++;
      rows.push({ ds: ds, r: r });
    }

    const manzilName = function (r) {
      if (!r.present || !r.manzilDone) return '—';
      if (manzilIsTri) return (r.manzilPara ? t('manzilPara') + ' ' + num(r.manzilPara) + ' · ' : '') + manzilDisplay(r.manzil);
      const parts = [];
      if (r.manzilPages) parts.push(num(r.manzilPages) + 'p');
      if (r.manzilLines) parts.push(num(r.manzilLines) + 'l');
      return parts.join('+') || '—';
    };
    const sabaqCell = function (r) {
      if (!r.present) return '—';
      if (!r.sabaqDone) return t('notDone');
      if (trackH === 'qaida') return t('lessonNo') + ' ' + num(r.pages || 0);
      const parts = [];
      if (r.pages) parts.push(num(r.pages) + 'p');
      if (r.lines) parts.push(num(r.lines) + 'l');
      return parts.join('+') || '—';
    };

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">' + t('historyTitle') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + nameDisplay(student.name) + '</h1>' +
        '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap" class="no-print">' +
          '<a class="btn btn-ghost btn-sm" href="#/attendance/' + sid + '">📅 ' + t('attendance') + '</a>' +
          '<button class="btn btn-ghost btn-sm" data-action="report-card">🖨 ' + t('reportCard') + '</button>' +
        '</div>' +
        '<div class="stat-row">' +
          '<div class="stat"><div class="n">' + num(presentCount) + '</div><div class="l">' + t('presentCount') + '</div></div>' +
          '<div class="stat"><div class="n">' + num(absentCount) + '</div><div class="l">' + t('absentDays') + '</div></div>' +
          '<div class="stat"><div class="n">' + num(rows.length) + '</div><div class="l">' + t('totalDays') + '</div></div>' +
        '</div>' +
        '<div class="field">' +
          '<label>' + t('month') + '</label>' +
          '<select id="f-month" data-change="f-month">' +
            months.map(function (mo) {
              return '<option value="' + ymOf(mo.y, mo.m) + '"' + (mo.y === sel.y && mo.m === sel.m ? ' selected' : '') + '>' + monthLabel(mo.y, mo.m) + '</option>';
            }).join('') +
          '</select>' +
        '</div>' +
        (rows.length === 0 ?
          '<div class="empty-note">' + t('noReports') + '</div>' :
          '<div class="tbl-wrap"><table class="tbl">' +
            '<thead><tr><th>' + t('day') + '</th><th>' + t('date') + '</th><th>' + t('status') + '</th><th>' + t('sabaq') + '</th><th>' + t('sabqi') + '</th><th>' + t('manzil') + '</th><th>' + t('comment') + '</th></tr></thead>' +
            '<tbody>' +
              rows.map(function (row) {
                const r = row.r;
                return (
                  '<tr class="' + (r.present ? '' : 'absent') + '"' + (canEdit ? ' style="cursor:pointer" data-row="' + row.ds + '" data-action="row-open"' : '') + '>' +
                    '<td class="num">' + num(parseInt(row.ds.slice(8), 10)) + '</td>' +
                    '<td>' + fmtDate(row.ds) + '</td>' +
                    '<td>' + (r.present ? '✓ ' + t('present') + presentMark(r) : '✗ ' + t('absent') + (r.reason ? ' (' + t('excused') + ' ✓)' : '')) + '</td>' +
                    '<td>' + sabaqCell(r) + '</td>' +
                    '<td>' + (r.present ? (r.sabqiDone ? '✓' : '—') : '—') + '</td>' +
                    '<td>' + (r.present ? manzilName(r) : '—') + '</td>' +
                    '<td class="cmt">' + (r.comment ? esc(r.comment) : '—') + '</td>' +
                  '</tr>'
                );
              }).join('') +
            '</tbody></table></div>') +
      '</main>';

    changeActions['f-month'] = function (el) {
      const parts = el.value.split('-');
      let mm = parts[1] || '';
      if (mm.length < 2) mm = '0' + mm; /* tolerate unpadded values (old bookmarks) */
      nav('history/' + sid + '?ym=' + parts[0] + '-' + mm);
    };
    viewActions['row-open'] = function (btn) {
      if (!canEdit) return;
      const tr = btn.closest('[data-row]');
      if (tr) nav('student/' + sid + '?date=' + tr.getAttribute('data-row'));
    };
    viewActions['report-card'] = function () {
      exportStudentReportCard(sid);
    };
  }

  /* ---------- PRINCIPAL hub ---------- */
  async function renderPrincipal(session) {
    const t = I18N.t;
    if (session.role !== 'principal') { redirect('dashboard'); return; }
    const classes = await DB.getClasses();
    const byClass = await DB.getStudentsByClass(classes.map(function (c) { return c.id; }));
    let totalStudents = 0;
    const clsById = {};
    classes.forEach(function (c) { clsById[c.id] = c; });
    let nHifz = 0, nTilawa = 0, nQaida = 0, nFull = 0, nPart = 0;
    Object.keys(byClass).forEach(function (cid) {
      const ct = (clsById[cid] && clsById[cid].type) || 'hifz';
      (byClass[cid] || []).forEach(function (s) {
        totalStudents++;
        const ty = s.type || ct;
        if (ty === 'tilawa') { nTilawa++; return; }
        if (ty === 'qaida') { nQaida++; return; }
        nHifz++;
        if (s.fullTime) nFull++; else nPart++;
      });
    });

    app.innerHTML = '' +
      topbar(false, true) +
      '<main class="app-main">' +
        '<div class="greet">' +
          '<span class="eyebrow">' + t('welcome') + '</span>' +
          '<h1>' + nameDisplay(session.name) + '</h1>' +
          '<span class="pill">' + t('principal') + '</span>' +
        '</div>' +
        '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;align-items:center" class="no-print">' +
          exportGroup([
            { action: 'export-excel', label: '⬇ ' + t('exportExcel') },
            { action: 'export-pdf', label: '⬇ ' + t('exportPdf') },
            { action: 'export-data', label: '⬇ ' + t('exportData') }
          ]) +
          importButton() +
          '<span class="pill" style="margin-inline-start:auto">' + t('totalStudents') + ': ' + num(totalStudents) + '</span>' +
        '</div>' +
        '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;align-items:center">' +
          '<span class="pill">' + t('hifz') + ': ' + num(nHifz) + '</span>' +
          '<span class="pill" style="font-size:.82rem;opacity:.92">' + t('fullTime') + ': ' + num(nFull) + '</span>' +
          '<span class="pill" style="font-size:.82rem;opacity:.92">' + t('partTime') + ': ' + num(nPart) + '</span>' +
          '<span class="pill">' + t('tilawa') + ': ' + num(nTilawa) + '</span>' +
          '<span class="pill">' + t('qaida') + ': ' + num(nQaida) + '</span>' +
        '</div>' +
        '<div style="display:grid;gap:10px;margin-top:18px">' +
          '<a class="class-row" href="#/classes">' +
            '<span class="avatar">🗂</span>' +
            '<span><span class="nm">' + t('classes') + '</span><br><span class="sub">' + num(classes.length) + ' ' + t('classes') + '</span></span>' +
            '<span style="margin-inline-start:auto;color:var(--gold)">&rsaquo;</span>' +
          '</a>' +
          '<a class="class-row" href="#/reports">' +
            '<span class="avatar">📊</span>' +
            '<span><span class="nm">' + t('reports') + '</span><br><span class="sub">' + t('reportsSub') + '</span></span>' +
            '<span style="margin-inline-start:auto;color:var(--gold)">&rsaquo;</span>' +
          '</a>' +
          '<a class="class-row" href="#/pfees">' +
            '<span class="avatar">💰</span>' +
            '<span><span class="nm">' + t('fees') + '</span><br><span class="sub">' + t('principalFees') + '</span></span>' +
            '<span style="margin-inline-start:auto;color:var(--gold)">&rsaquo;</span>' +
          '</a>' +
          '<a class="class-row" href="#/huffaz">' +
            '<span class="avatar">🎓</span>' +
            '<span><span class="nm">' + t('huffaz') + '</span><br><span class="sub">' + t('huffazSub') + '</span></span>' +
            '<span style="margin-inline-start:auto;color:var(--gold)">&rsaquo;</span>' +
          '</a>' +
          '<a class="class-row" href="https://dawnuser.github.io/madrasa-visit/" target="_blank" rel="noopener">' +
            '<span class="avatar">🌐</span>' +
            '<span><span class="nm">' + t('visitSite') + '</span><br><span class="sub">' + t('visitSiteSub') + '</span></span>' +
            '<span style="margin-inline-start:auto;color:var(--gold)">&rsaquo;</span>' +
          '</a>' +
          '<a class="class-row" href="site-editor.html" target="_blank" rel="noopener">' +
            '<span class="avatar">✏️</span>' +
            '<span><span class="nm">' + t('editSite') + '</span><br><span class="sub">' + t('editSiteSub') + '</span></span>' +
            '<span style="margin-inline-start:auto;color:var(--gold)">&rsaquo;</span>' +
          '</a>' +
          '<a class="class-row" href="#/trash">' +
            '<span class="avatar">🗃</span>' +
            '<span><span class="nm">' + t('trash') + '</span><br><span class="sub">' + t('trashSub') + '</span></span>' +
            '<span style="margin-inline-start:auto;color:var(--gold)">&rsaquo;</span>' +
          '</a>' +
        '</div>' +
        '<div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap" class="no-print">' +
          (DB.installHint ?
            '<button class="btn btn-ghost btn-sm" data-action="install-app">📲 ' + t('parentInstallApp') + '</button>' : '') +
          '<a class="btn btn-ghost btn-sm" href="#/password">🔐 ' + t('changePassword') + '</a>' +
        '</div>' +
      '</main>';
  }

  /* ---------- CLASS LIST (principal, full management) ---------- */
  async function renderClasses(session) {
    const t = I18N.t;
    if (session.role !== 'principal') { redirect('dashboard'); return; }
    const classes = await DB.getClasses();
    const classOrder = ['atta','anees','hussain','taj','ahsan','osama'];
    classes.sort(function (a, b) {
      var ia = classOrder.indexOf(a.name.toLowerCase());
      var ib = classOrder.indexOf(b.name.toLowerCase());
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      var ta = a.type === 'hifz' ? 0 : a.type === 'tilawa' ? 1 : 2;
      var tb = b.type === 'hifz' ? 0 : b.type === 'tilawa' ? 1 : 2;
      return ta - tb;
    });
    const studentsByClass = await DB.getStudentsByClass(classes.map(function (c) { return c.id; }));
    const counts = {};
    for (const c of classes) {
      counts[c.id] = (studentsByClass[c.id] || []).length;
    }

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<div class="greet">' +
          '<span class="eyebrow">' + t('welcome') + '</span>' +
          '<h1>' + nameDisplay(session.name) + '</h1>' +
          '<span class="pill">' + t('principal') + '</span>' +
        '</div>' +
        '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap" class="no-print">' +
          '<button class="btn btn-primary btn-sm" data-action="add-class">+ ' + t('addClass') + '</button>' +
        '</div>' +
        '<div class="section-title">' + t('classes') + '</div>' +
        classes.map(function (c) {
          const typeLabel = t(c.type === 'hifz' ? 'hifz' : c.type === 'tilawa' ? 'tilawa' : c.type === 'qaida' ? 'qaida' : 'hifz');
          return (
            '<div class="class-card" style="margin-bottom:10px">' +
              '<a class="class-row" href="#/class/' + c.id + '" style="flex:1">' +
                '<span class="avatar">' + esc(initialsOf(c.name)) + '</span>' +
                '<span><span class="nm">' + nameDisplay(c.name) + '</span><br><span class="sub">' + num(counts[c.id]) + ' ' + t('students') + ' · ' + esc(typeLabel) + '</span></span>' +
                '<span style="color:var(--gold)">&rsaquo;</span>' +
              '</a>' +
              '<div class="row-actions" style="padding:10px">' +
                '<button class="icon-mini" data-action="edit-class" data-id="' + c.id + '" title="' + t('editClass') + '">✎</button>' +
                '<button class="icon-mini danger" data-action="del-class" data-id="' + c.id + '" title="' + t('deleteClass') + '">🗑</button>' +
              '</div>' +
            '</div>'
          );
        }).join('') +
      '</main>';

    const openClassModal = function (cls) {
      const isEdit = !!cls;
      const b = document.createElement('div');
      b.className = 'modal-back';
      b.innerHTML =
          '<div class="modal">' +
          '<h3>' + (isEdit ? t('editClass') : t('addClass')) + '</h3>' +
          '<div class="field"><label>' + t('classQari') + '</label><input id="m-cname" value="' + esc(cls ? cls.name : '') + '" placeholder="Ustad ' + t('name') + '"></div>' +
          '<div class="field"><label>' + t('classType') + '</label>' +
            '<select id="m-ctype">' +
              '<option value="hifz"' + ((cls ? cls.type : 'hifz') === 'hifz' ? ' selected' : '') + '>' + t('hifz') + '</option>' +
              '<option value="tilawa"' + ((cls ? cls.type : '') === 'tilawa' ? ' selected' : '') + '>' + t('tilawa') + '</option>' +
              '<option value="qaida"' + ((cls ? cls.type : '') === 'qaida' ? ' selected' : '') + '>' + t('qaida') + '</option>' +
            '</select>' +
          '</div>' +
          '<div style="display:flex;gap:10px">' +
            '<button class="btn btn-primary btn-block" data-action="m-c-save">' + t('saveOk') + '</button>' +
            '<button class="btn btn-ghost" data-action="m-c-cancel">' + t('cancel') + '</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(b);
      b.addEventListener('click', function (e) {
        const a = e.target.closest('[data-action]');
        if (!a) return;
        if (a.getAttribute('data-action') === 'm-c-cancel' || e.target === b) {
          b.remove();
          return;
        }
        if (a.getAttribute('data-action') === 'm-c-save') {
          const name = document.getElementById('m-cname').value.trim();
          if (!name) { toast(I18N.get() === 'ur' ? 'قاری صاحب کا نام درج کریں' : 'Enter the Qari Sahab name'); return; }
          if (!isEdit && classes.some(function (c) { return c.name.toLowerCase() === name.toLowerCase(); })) {
            toast(I18N.get() === 'ur' ? 'یہ قاری صاحب پہلے سے موجود ہیں' : 'This Qari Sahab already has a class');
            return;
          }
          const ctype = document.getElementById('m-ctype').value;
          DB.saveClass(Object.assign({}, cls || {}, { name: name, type: ctype })).then(function () {
            b.remove();
            renderClasses(session);
          });
        }
      });
    };

    viewActions['add-class'] = function () { openClassModal(null); };
    viewActions['edit-class'] = function (btn) {
      const c = classes.find(function (x) { return x.id === btn.getAttribute('data-id'); });
      if (c) openClassModal(c);
    };
    viewActions['del-class'] = function (btn) {
      const c = classes.find(function (x) { return x.id === btn.getAttribute('data-id'); });
      if (!c) return;
      if (!confirm(t('confirmFirstDelete') + '\n\n' + c.name)) return;
      if (!confirm(t('confirmSecondDelete'))) return;
      DB.deleteClass(c.id).then(function () { renderClasses(session); });
    };
  }

  /* ---------- RECENTLY DELETED (TRASH) ---------- */
  async function renderTrash(session) {
    const t = I18N.t;
    if (session.role !== 'principal') { redirect('dashboard'); return; }
    const items = await DB.getTrash();

    function fmtDate(ts) {
      const d = new Date(ts);
      return d.toLocaleDateString(I18N.get() === 'ur' ? 'ur-PK' : I18N.get() === 'ar' ? 'ar-SA' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    }

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">' + t('principal') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">🗃 ' + esc(t('trash')) + '</h1>' +
        '<div class="meta" style="margin-bottom:16px">' + t('trashSub') + '</div>' +
        (items.length === 0 ?
          '<div class="empty-note">' + t('trashEmpty') + '</div>' :
            items.map(function (item) {
              const p = item.payload;
              const label = item.kind === 'class' ? (p.cls ? nameDisplay(p.cls.name) : '?') : (p.st ? nameDisplay(p.st.name) : '?');
              const sub = item.kind === 'class' ? t('trashClass') + ' · ' + (p.students ? p.students.length : 0) + ' ' + t('students') : t('trashStudent');
              return (
                '<div class="class-card" style="margin-bottom:10px">' +
                  '<div class="class-row" style="flex:1;padding:14px">' +
                    '<span class="avatar" style="background:var(--ink-soft);color:#fff">' + (item.kind === 'class' ? '🏫' : '👤') + '</span>' +
                    '<span>' +
                      '<span class="nm">' + label + '</span><br>' +
                      '<span class="sub">' + sub + ' · ' + t('deletedOn') + ' ' + fmtDate(item.deletedAt) + '</span>' +
                    '</span>' +
                  '</div>' +
                  '<div class="row-actions" style="padding:10px">' +
                    '<button class="icon-mini" data-action="restore-item" data-id="' + item.id + '" title="' + t('restore') + '">↩</button>' +
                  '</div>' +
                '</div>'
              );
            }).join('')
        ) +
      '</main>';

    viewActions['restore-item'] = function (btn) {
      const id = btn.getAttribute('data-id');
      DB.restoreTrashItem(id).then(function (r) {
        if (r.ok) { toast(t('restoreOk')); renderTrash(session); }
        else toast(r.error === 'exists' ? (I18N.get() === 'ur' ? 'یہ آئٹم پہلے سے موجود ہے' : 'Item already exists') : (I18N.get() === 'ur' ? 'بحال نہیں ہو سکا' : 'Could not restore'));
      });
    };
  }

  /* ---------- HUFFAZ (principal only, graduated Hafiz students) ---------- */
  async function renderHuffaz(session) {
    const t = I18N.t;
    if (session.role !== 'principal') { redirect('dashboard'); return; }
    const list = await DB.getHuffaz();
    /* oldest graduation year first (no year sorts last) */
    list.sort(function (a, b) { return (a.graduationYear == null ? 9999 : a.graduationYear) - (b.graduationYear == null ? 9999 : b.graduationYear); });

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">' + t('huffaz') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">🎓 ' + esc(t('huffaz')) + '</h1>' +
        '<p style="color:var(--ink-soft);font-size:.88rem;margin-top:6px">' + t('huffazSub') + '</p>' +
        '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;align-items:center" class="no-print">' +
          '<button class="btn btn-primary btn-sm" data-action="add-hafiz">+ ' + t('addHafiz') + '</button>' +
          exportGroup([
            { action: 'export-huffaz', label: '⬇ ' + t('exportExcel') }
          ]) +
        '</div>' +
        '<div class="section-title">' + t('huffaz') + ' (' + num(list.length) + ')</div>' +
        (list.length === 0 ?
          '<div class="empty-note">' + t('noHuffaz') + '</div>' :
          list.map(function (h) {
            return (
              '<div class="student-row">' +
                '<div>' +
                  '<div style="font-weight:600">' + nameDisplay(h.name) +
                    (h.graduationYear ? ' <span class="badge badge-cat">' + num(h.graduationYear) + '</span>' : '') + '</div>' +
                  '<div class="meta">' + esc(h.parentName || '—') + ' · ' + esc(h.parentNumber || '—') +
                    (h.completedUnder ? ' · ' + esc(h.completedUnder) : '') + (h.notes ? ' · ' + esc(h.notes) : '') + '</div>' +
                '</div>' +
                '<div class="row-actions">' +
                  '<button class="icon-mini" data-action="view-hafiz" data-id="' + h.id + '" title="' + t('view') + '">👁</button>' +
                  '<button class="icon-mini" data-action="edit-hafiz" data-id="' + h.id + '" title="' + t('edit') + '">✎</button>' +
                  '<button class="icon-mini danger" data-action="del-hafiz" data-id="' + h.id + '" title="' + t('remove') + '">🗑</button>' +
                '</div>' +
              '</div>'
            );
          }).join('')) +
      '</main>';

    const openHafizModal = function (h) {
      const isEdit = !!h.id;
      const b = document.createElement('div');
      b.className = 'modal-back';
      b.innerHTML =
        '<div class="modal">' +
          '<h3>' + (isEdit ? t('editHafiz') : t('addHafiz')) + '</h3>' +
          '<div class="field"><label>' + t('name') + '</label><input id="h-name" value="' + esc(h.name || '') + '"></div>' +
          '<div class="field"><label>' + t('parentName') + '</label><input id="h-pname" value="' + esc(h.parentName || '') + '"></div>' +
          '<div class="field"><label>' + t('parentNumber') + '</label><input id="h-pphone" type="tel" value="' + esc(h.parentNumber || '') + '"></div>' +
          '<div class="field"><label>' + t('graduationYear') + '</label><input id="h-year" type="number" min="2000" max="2100" value="' + (h.graduationYear != null ? h.graduationYear : '') + '"></div>' +
          '<div class="field"><label>' + t('address') + '</label><input id="h-notes" value="' + esc(h.notes || '') + '"></div>' +
          '<div style="display:flex;gap:10px">' +
            '<button class="btn btn-primary btn-block" data-action="h-save">' + t('saveOk') + '</button>' +
            '<button class="btn btn-ghost" data-action="h-cancel">' + t('cancel') + '</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(b);
      b.addEventListener('click', function (e) {
        const a = e.target.closest('[data-action]');
        if (!a) return;
        if (a.getAttribute('data-action') === 'h-cancel' || e.target === b) {
          b.remove();
          return;
        }
        if (a.getAttribute('data-action') === 'h-save') {
          const name = document.getElementById('h-name').value.trim();
          if (!name) { toast(t('nameRequired')); return; }
          const yrRaw = document.getElementById('h-year').value;
          DB.saveHafiz({
            id: h.id || null,
            name: name,
            graduationYear: yrRaw === '' ? null : (parseInt(yrRaw, 10) || null),
            parentName: document.getElementById('h-pname').value.trim(),
            parentNumber: document.getElementById('h-pphone').value.replace(/[^\d+]/g, ''),
            completedUnder: h.completedUnder || '',
            notes: document.getElementById('h-notes').value.trim()
          }).then(function () {
            b.remove();
            renderHuffaz(session);
          });
        }
      });
    };

    const openHafizView = function (h) {
      const b = document.createElement('div');
      b.className = 'modal-back';
      const row = function (label, val) {
        return '<div class="field"><label>' + label + '</label><div class="meta" style="font-size:1rem;color:var(--ink)">' + (val ? esc(val) : '—') + '</div></div>';
      };
      b.innerHTML =
        '<div class="modal">' +
          '<h3>🎓 ' + nameDisplay(h.name) + '</h3>' +
          row(t('parentName'), h.parentName) +
          row(t('parentNumber'), h.parentNumber) +
          row(t('graduationYear'), h.graduationYear != null ? String(h.graduationYear) : '') +
          row(t('address'), h.notes) +
          row(t('completedUnder'), h.completedUnder) +
          '<div style="display:flex;justify-content:flex-end;margin-top:12px">' +
            '<button class="btn btn-ghost" data-action="h-close">' + t('close') + '</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(b);
      b.addEventListener('click', function (e) {
        const a = e.target.closest('[data-action]');
        if ((a && a.getAttribute('data-action') === 'h-close') || e.target === b) b.remove();
      });
    };

    viewActions['add-hafiz'] = function () { openHafizModal({}); };
    viewActions['edit-hafiz'] = function (btn) {
      const h = list.find(function (x) { return x.id === btn.getAttribute('data-id'); });
      if (h) openHafizModal(h);
    };
    viewActions['view-hafiz'] = function (btn) {
      const h = list.find(function (x) { return x.id === btn.getAttribute('data-id'); });
      if (h) openHafizView(h);
    };
    viewActions['del-hafiz'] = function (btn) {
      const h = list.find(function (x) { return x.id === btn.getAttribute('data-id'); });
      if (!h) return;
      if (!confirm(t('confirmFirstDelete') + '\n\n' + nameClean(h.name))) return;
      if (!confirm(t('confirmSecondDelete'))) return;
      DB.deleteHafiz(h.id).then(function () { renderHuffaz(session); });
    };
    viewActions['export-huffaz'] = function () {
      const head = ['Name', 'Parent Name', 'Parent Number', 'Graduation Year', 'Completed Under', 'Address'];
      const rows = list.map(function (h) {
        return [nameClean(h.name), h.parentName || '', h.parentNumber || '', h.graduationYear != null ? h.graduationYear : '', h.completedUnder || '', h.notes || ''].map(csvCell).join(',');
      });
      download('madrasa-huffaz.csv', '﻿' + head.map(csvCell).join(',') + '\n' + rows.join('\n'));
      toast(t('exportExcel'));
    };
  }

  /* ---------- CLASS VIEW (principal) ---------- */
  async function renderClass(session, cid) {
    const t = I18N.t;
    if (session.role !== 'principal') { redirect('dashboard'); return; }
    const cls = await DB.getClass(cid);
    if (!cls) { redirect('principal'); return; }
    const students = await DB.getStudents(cid);
    const typeLabel = function (c) { return t(c.type === 'hifz' ? 'hifz' : c.type === 'tilawa' ? 'tilawa' : c.type === 'qaida' ? 'qaida' : 'hifz'); };
    const trackLabel = function (st) { var ty = st.type || cls.type || 'hifz'; return t(ty === 'hifz' ? 'hifz' : ty === 'tilawa' ? 'tilawa' : 'qaida'); };

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">' + t('classes') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + nameDisplay(cls.name) + '</h1>' +
        '<div class="pill" style="margin-top:8px">' + typeLabel(cls) + '</div>' +
        '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;align-items:center" class="no-print">' +
          '<button class="btn btn-primary btn-sm" data-action="add-student">+ ' + t('addStudent') + '</button>' +
          '<a class="btn btn-ghost btn-sm" href="#/progress/' + cid + '">📈 ' + t('classProgress') + '</a>' +
          '<a class="btn btn-ghost btn-sm" href="#/classday?cid=' + cid + '">🗓 ' + t('classDay') + '</a>' +
          exportGroup([
            { action: 'export-excel-class', label: '⬇ ' + t('exportExcel') },
            { action: 'export-pdf-class', label: '⬇ ' + t('exportPdf') }
          ]) +
          (cls.type === 'hifz' ? '<span style="flex:1"></span><span class="pill">' + t('fullTime') + ': ' + num(students.filter(function (x) { return x.fullTime; }).length) + '</span><span class="pill">' + t('partTime') + ': ' + num(students.filter(function (x) { return !x.fullTime; }).length) + '</span>' : '') +
        '</div>' +
        '<div class="section-title">' + t('students') + '</div>' +
        (students.length === 0 ?
          '<div class="empty-note">' + t('noStudents') + ' — <a href="#" data-action="add-student">' + t('addFirst') + '</a></div>' :
          renderStudentGroups(students)) +
      '</main>';

    function renderStudentGroups(list) {
      const shifts = [
        { key: 'sh1', label: t('shift1') + ' (8-10)' },
        { key: 'sh2', label: t('shift2') + ' (10-12)' },
        { key: 'sh3', label: t('shift3') + ' (4-6)' },
        { key: 'sh4', label: t('shift4') + ' (6-8)' }
      ];
      if ((cls.type || 'hifz') === 'hifz') {
        return list.map(studentRow).join('');
      }
      var out = '';
      shifts.forEach(function (sh) {
        var grp = list.filter(function (s) { return (s.shift || '') === sh.key; });
        if (!grp.length) return;
        out += '<div class="shift-group">' +
               '<div class="shift-header" data-action="toggle-shift" data-shift="' + sh.key + '" style="cursor:pointer"><span class="shift-arrow">' + (collapsedShifts[sh.key] ? '▸' : '▾') + '</span> 🕗 ' + sh.label + ' <span class="badge">' + grp.length + ' ' + t('shiftStudents') + '</span></div>' +
               '<div class="shift-body" id="shift-body-' + sh.key + '"' + (collapsedShifts[sh.key] ? ' style="display:none"' : '') + '>' +
               grp.map(studentRow).join('') +
               '</div></div>';
      });
      var unassigned = list.filter(function (s) {
        return !s.shift;
      });
      if (unassigned.length) {
        out += '<div class="shift-group">' +
               '<div class="shift-header" data-action="toggle-shift" data-shift="un" style="cursor:pointer"><span class="shift-arrow">' + (collapsedShifts['un'] ? '▸' : '▾') + '</span> — ' + t('shiftNone') + ' <span class="badge">' + unassigned.length + ' ' + t('shiftStudents') + '</span></div>' +
               '<div class="shift-body" id="shift-body-un"' + (collapsedShifts['un'] ? ' style="display:none"' : '') + '>' +
               unassigned.map(studentRow).join('') +
               '</div></div>';
      }
      return out;
    }

    viewActions['toggle-shift'] = function (btn) {
      const key = btn.getAttribute('data-shift');
      collapsedShifts[key] = !collapsedShifts[key];
      const body = document.getElementById('shift-body-' + key);
      if (body) body.style.display = collapsedShifts[key] ? 'none' : '';
      const arrow = btn.querySelector('.shift-arrow');
      if (arrow) arrow.textContent = collapsedShifts[key] ? '▸' : '▾';
    };

    function studentRow(s) {
      var ty = s.type || cls.type || 'hifz';
      return (
        '<div class="student-row">' +
          '<div>' +
            '<div style="font-weight:600">' + nameDisplay(s.name) + (ty === 'hifz' ? ' <span class="badge badge-cat">' + esc(s.category) + '</span> ' : '') +
              (ty === 'hifz' && s.testsPassed > 0 ? '<span class="badge badge-ok">✓ ' + t('tests') + ' ' + num(s.testsPassed) + '</span> ' : '') +
              (ty === 'hifz'
                ? '<span class="badge">' + (s.fullTime ? t('fullTime') : t('partTime')) + '</span>'
                : '<span class="badge badge-shift">' + esc(s.shift ? (t('shift' + s.shift.replace('sh', '')) + ' (' + (s.shift === 'sh1' ? '8-10' : s.shift === 'sh2' ? '10-12' : s.shift === 'sh3' ? '4-6' : '6-8') + ')') : t('shiftNone')) + '</span>') +
              ' <span class="badge badge-track">' + esc(trackLabel(s)) + '</span></div>' +
            '<div class="meta">' + (ty === 'qaida' ? t('lessonNo') + ' ' + num(s.para) : t('para') + ' ' + num(s.para) + ' · ' + t('page') + ' ' + num(s.currentPage || '—')) + ' · ' + t('age') + ' ' + num(s.age) + ((ty !== 'qaida' && (s.fromStart != null || s.fromEnd != null)) ? ' · ' + t('fromStart') + ' ' + num(s.fromStart || 0) + ' · ' + t('fromEnd') + ' ' + num(s.fromEnd || 0) : '') + ' · ' + esc(s.parentName) + ' · ' + esc(s.parentNumber) + '</div>' +
          '</div>' +
          '<div class="row-actions">' +
            '<a class="icon-mini" href="#/attendance/' + s.id + '" title="' + t('attendance') + '">📅</a>' +
            '<button class="icon-mini" data-action="view-student" data-id="' + s.id + '" title="' + t('view') + '">👁</button>' +
            '<button class="icon-mini" data-action="edit-student" data-id="' + s.id + '" title="' + t('edit') + '">✎</button>' +
            '<button class="icon-mini danger" data-action="del-student" data-id="' + s.id + '" title="' + t('remove') + '">🗑</button>' +
          '</div>' +
        '</div>'
      );
    }


    viewActions['add-student'] = function () { openModal({ classId: cid, category: 'A' }); };
    viewActions['edit-student'] = function (btn) {
      const st = students.find(function (s) { return s.id === btn.getAttribute('data-id'); });
      if (st) openModal(st);
    };
    viewActions['del-student'] = function (btn) {
      const st = students.find(function (s) { return s.id === btn.getAttribute('data-id'); });
      if (!st) return;
      if (!confirm(t('confirmFirstDelete') + '\n\n' + nameClean(st.name))) return;
      if (!confirm(t('confirmSecondDelete'))) return;
      DB.deleteStudent(st.id).then(function () { renderClass(session, cid); });
    };
    viewActions['view-student'] = function (btn) {
      nav('history/' + btn.getAttribute('data-id'));
    };
    viewActions['export-excel-class'] = function () { exportClassExcel(cid); };
    viewActions['export-pdf-class'] = function () { exportClassPdf(cid); };

    let currentEdit = null;
    let testsCur = 0;
    const openModal = async function (st) {
      currentEdit = st;
      testsCur = st.testsPassed || 0;
      const isEdit = !!st.id;
      /* transfer target list (edit only): all classes with qari + track */
      const allClasses = isEdit ? await DB.getClasses() : [];
      const classOpts = function (cur) {
        return allClasses.map(function (c) {
          return '<option value="' + c.id + '"' + (c.id === cur ? ' selected' : '') + '>' + nameDisplay(c.name) + ' · ' + typeLabel(c) + '</option>';
        }).join('');
      };
      const opts = Object.keys(DB.categories).map(function (c) {
        return '<option value="' + c + '"' + (st.category === c ? ' selected' : '') + '>' + c + ' (' + DB.categories[c] + ' ' + t('day') + ')</option>';
      }).join('');
      const fullSel = function (full) {
        return '<option value="full"' + (full !== false ? ' selected' : '') + '>' + t('fullTime') + '</option>' +
               '<option value="part"' + (full === false ? ' selected' : '') + '>' + t('partTime') + '</option>';
      };
      const trackOpts = function (cur) {
        return '<option value=""' + (!cur ? ' selected' : '') + '>' + t('trackDefault') + ' (' + t(cls.type === 'hifz' ? 'hifz' : cls.type === 'tilawa' ? 'tilawa' : cls.type === 'qaida' ? 'qaida' : 'hifz') + ')</option>' +
               '<option value="hifz"' + (cur === 'hifz' ? ' selected' : '') + '>' + t('hifz') + '</option>' +
               '<option value="tilawa"' + (cur === 'tilawa' ? ' selected' : '') + '>' + t('tilawa') + '</option>' +
               '<option value="qaida"' + (cur === 'qaida' ? ' selected' : '') + '>' + t('qaida') + '</option>';
      };
      const shiftSel = function (cur) {
        return '<option value=""' + (!cur ? ' selected' : '') + '>' + t('shiftNone') + '</option>' +
               '<option value="sh1"' + (cur === 'sh1' ? ' selected' : '') + '>' + t('shift1') + ' (8-10)</option>' +
               '<option value="sh2"' + (cur === 'sh2' ? ' selected' : '') + '>' + t('shift2') + ' (10-12)</option>' +
               '<option value="sh3"' + (cur === 'sh3' ? ' selected' : '') + '>' + t('shift3') + ' (4-6)</option>' +
               '<option value="sh4"' + (cur === 'sh4' ? ' selected' : '') + '>' + t('shift4') + ' (6-8)</option>';
      };
      const defTrack = st.type || cls.type || 'hifz';
      const applyTrackUi = function () {
        const tr = document.getElementById('m-track').value || defTrack;
        const isHifz = tr === 'hifz';
        const isQaida = tr === 'qaida';
        document.getElementById('m-full-wrap').style.display = isHifz ? '' : 'none';
        document.getElementById('m-shift-wrap').style.display = isHifz ? 'none' : '';
        document.getElementById('m-para-wrap').style.display = isHifz || isQaida ? '' : 'none';
        document.getElementById('m-page-wrap').style.display = isHifz ? '' : 'none';
        document.getElementById('m-cat-wrap').style.display = isHifz ? '' : 'none';
        document.getElementById('m-tests-wrap').style.display = isHifz ? '' : 'none';
        document.getElementById('m-from-wrap').style.display = isQaida ? 'none' : '';
        const pin = document.getElementById('m-para');
        if (pin) pin.max = isQaida ? 17 : 30;
        const plabel = document.getElementById('m-para-label');
        if (plabel) plabel.textContent = isQaida ? t('currentLesson') : t('currentPara');
      };
      const b = document.createElement('div');
      b.className = 'modal-back';
      b.innerHTML =
        '<div class="modal">' +
          '<h3>' + (isEdit ? t('editStudent') : t('addStudent')) + '</h3>' +
          (isEdit ? '<div class="field"><label>' + t('classOf') + '</label>' +
            '<select id="m-class">' + classOpts(st.classId) + '</select></div>' : '') +
          '<div class="field"><label>' + t('name') + '</label><input id="m-name" value="' + esc(st.name || '') + '"></div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
            '<div class="field"><label>' + t('age') + '</label><input id="m-age" type="number" min="3" max="30" value="' + (st.age || '') + '"></div>' +
            '<div class="field" id="m-para-wrap"><label id="m-para-label">' + t('currentPara') + '</label><input id="m-para" type="number" min="1" max="30" value="' + (st.para || '') + '"></div>' +
          '</div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px" id="m-from-wrap">' +
            '<div class="field"><label>' + t('fromStart') + '</label><input id="m-fromstart" type="number" min="0" max="30" value="' + (st.fromStart != null ? st.fromStart : '') + '"></div>' +
            '<div class="field"><label>' + t('fromEnd') + '</label><input id="m-fromend" type="number" min="0" max="30" value="' + (st.fromEnd != null ? st.fromEnd : '') + '"></div>' +
          '</div>' +
          '<div class="field" id="m-page-wrap"><label>' + t('currentPage') + ' — <small style="color:var(--ink-soft)">' + t('currentPageHint') + '</small></label>' +
            '<input id="m-page" type="number" min="1" max="604" value="' + (st.currentPage || '') + '"></div>' +
          '<div class="field" id="m-full-wrap"><label>' + t('fullTime') + ' / ' + t('partTime') + '</label>' +
            '<select id="m-full">' + fullSel(st.fullTime) + '</select></div>' +
          '<div class="field" id="m-shift-wrap" style="display:none"><label>' + t('shift') + ' — <small style="color:var(--ink-soft)">' + t('shiftHint') + '</small></label>' +
            '<select id="m-shift">' + shiftSel(st.shift) + '</select></div>' +
          '<div class="field"><label>' + t('trackLabel') + ' — <small style="color:var(--ink-soft)">' + t('trackHint') + '</small></label>' +
            '<select id="m-track">' + trackOpts(st.type) + '</select></div>' +
          (st.inviteCode ?
            '<div class="field"><label>' + t('inviteCode') + '</label>' +
              '<div style="display:flex;gap:8px">' +
                '<input id="m-invite" value="' + esc(st.inviteCode) + '" readonly style="background:var(--surface-2)">' +
                '<button class="btn btn-ghost btn-sm" data-action="m-copy-invite">📋</button>' +
              '</div>' +
            '</div>' : '') +
          '<div class="field"><label>' + t('parentName') + '</label><input id="m-pname" value="' + esc(st.parentName || '') + '"></div>' +
          '<div class="field"><label>' + t('parentNumber') + '</label><input id="m-pphone" type="tel" value="' + esc(st.parentNumber || '') + '"></div>' +
          '<div class="field" id="m-cat-wrap"><label>' + t('category') + ' — <small style="color:var(--ink-soft)">' + t('catHint') + '</small></label>' +
            '<select id="m-cat">' + opts + '</select></div>' +
          '<div class="field" id="m-tests-wrap"><label>' + t('tests') + ' — <small style="color:var(--ink-soft)">' + t('testsHint') + '</small></label>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
              [5, 10, 15, 20, 25, 30].map(function (ms) {
                return '<label style="display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:8px;padding:8px 12px;cursor:pointer">' +
                  '<input type="checkbox" id="m-test-' + ms + '"' + (testsCur >= ms ? ' checked' : '') + '> ' + num(ms) +
                '</label>';
              }).join('') +
            '</div></div>' +
          '<div style="display:flex;gap:10px">' +
            '<button class="btn btn-primary btn-block" data-action="m-save">' + t('saveOk') + '</button>' +
            '<button class="btn btn-ghost" data-action="m-cancel">' + t('cancel') + '</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(b);
      applyTrackUi();
      b.addEventListener('change', function (e) {
        if (e.target && e.target.id === 'm-track') applyTrackUi();
        if (e.target && e.target.id && e.target.id.indexOf('m-test-') === 0) {
          const mv = parseInt(e.target.id.replace('m-test-', ''), 10);
          if (e.target.checked) {
            if (testsCur >= mv - 5) { testsCur = mv; }
            else { e.target.checked = false; toast(t('testOrderErr')); return; }
          } else {
            if (testsCur >= mv) testsCur = mv - 5;
          }
          [5, 10, 15, 20, 25, 30].forEach(function (ms) {
            const box = document.getElementById('m-test-' + ms);
            if (box) box.checked = testsCur >= ms;
          });
        }
      });
      b.addEventListener('click', function (e) {
        const a = e.target.closest('[data-action]');
        if (!a) return;
        if (a.getAttribute('data-action') === 'm-cancel' || e.target === b) {
          b.remove();
          return;
        }
        if (a.getAttribute('data-action') === 'm-copy-invite') {
          const iv = document.getElementById('m-invite');
          if (iv && iv.value) {
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(iv.value);
            toast(I18N.t('inviteCopied'));
          }
          return;
        }
        if (a.getAttribute('data-action') === 'm-save') {
          const trv = document.getElementById('m-track').value || defTrack;
          const isHifz = trv === 'hifz';
          const isQaida = trv === 'qaida';
          const fsRaw = document.getElementById('m-fromstart').value;
          const feRaw = document.getElementById('m-fromend').value;
          const fsV = fsRaw === '' ? null : (parseInt(fsRaw, 10) || 0);
          const feV = feRaw === '' ? null : (parseInt(feRaw, 10) || 0);
          if (!isQaida && (fsV || 0) + (feV || 0) > 30) { toast(t('fromStartEndBad')); return; }
          const st2 = Object.assign({}, currentEdit, {
            name: document.getElementById('m-name').value.trim(),
            age: parseInt(document.getElementById('m-age').value, 10) || null,
            para: (isHifz || isQaida) ? (parseInt(document.getElementById('m-para').value, 10) || null) : null,
            fromStart: !isQaida ? fsV : null,
            fromEnd: !isQaida ? feV : null,
            currentPage: isHifz ? (parseInt(document.getElementById('m-page').value, 10) || null) : null,
            fullTime: document.getElementById('m-full').value === 'full',
            type: document.getElementById('m-track').value || null,
            shift: document.getElementById('m-shift').value || null,
            parentName: document.getElementById('m-pname').value.trim(),
            parentNumber: document.getElementById('m-pphone').value.replace(/[^\d+]/g, ''),
            category: isHifz ? document.getElementById('m-cat').value : null,
            testsPassed: isHifz ? testsCur : (currentEdit.testsPassed || 0)
          });
          if (!st2.name) { toast(I18N.get() === 'ur' ? 'نام درج کریں' : 'Enter a name'); return; }
          /* transfer: class changed → confirm, move with history/fees/parent intact */
          let movedTo = null;
          const mcls = document.getElementById('m-class');
          if (isEdit && mcls && mcls.value && mcls.value !== currentEdit.classId) {
            const target = allClasses.find(function (c) { return c.id === mcls.value; });
            const targetLabel = target ? nameDisplay(target.name) + ' · ' + typeLabel(target) : '';
            if (!window.confirm(nameClean(currentEdit.name) + '\n\n' + t('transferConfirm') + '\n\n→ ' + targetLabel)) return;
            st2.classId = mcls.value;
            movedTo = mcls.value;
          }
          DB.saveStudent(st2).then(function () {
            b.remove();
            if (movedTo) toast(t('transferDone'));
            renderClass(session, movedTo || cid);
          });
        }
      });
    };
  }

  /* ---------- FEES — qari (mark paid, amounts hidden) ---------- */
  function feeMonths(count) {
    const now = new Date();
    const out = [];
    const n = count || 6;
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      out.push({ y: d.getFullYear(), m: d.getMonth() + 1 });
    }
    return out;
  }

  function ymOf(y, m) {
    return y + '-' + String(m).padStart(2, '0');
  }

  function safeYm(q) {
    const now = new Date();
    if (!q || !q.ym) return { y: now.getFullYear(), m: now.getMonth() + 1 };
    const m = String(q.ym).match(/^(\d{4})-(\d{2})$/);
    if (!m) return { y: now.getFullYear(), m: now.getMonth() + 1 };
    const mo = parseInt(m[2], 10);
    if (mo < 1 || mo > 12) return { y: now.getFullYear(), m: now.getMonth() + 1 };
    return { y: parseInt(m[1], 10), m: mo };
  }

  /* shared in-place button painter */
  function paintFeeBtns(row, paid, t) {
    const btns = row.querySelectorAll('[data-v]');
    const b1 = btns[0], b2 = btns[1];
    if (b1) {
      b1.className = 'btn btn-sm ' + (paid ? 'btn-ok' : 'btn-ghost');
      b1.innerHTML = (paid ? '✓ ' : '') + t('paid');
    }
    if (b2) {
      b2.className = 'btn btn-sm ' + (!paid ? 'btn-bad' : 'btn-ghost');
      b2.innerHTML = (!paid ? '✗ ' : '') + t('unpaid');
    }
  }

  async function renderQariFees(session) {
    const t = I18N.t;
    if (session.role !== 'qari') { redirect('dashboard'); return; }
    const cls = await DB.getClass(session.classId);
    if (!cls) { redirect('dashboard'); return; }
    const students = await DB.getStudents(session.classId);
    const fees = await DB.getAllFees();
    const months = feeMonths(12);
    const { q } = parseHash();
    const sel = safeYm(q);
    const ym = ymOf(sel.y, sel.m);
    /* past months are locked: greyed, dead controls. Unlock (per month)
       re-enables them for corrections; it never touches other months. */
    const nowYm = DB.currentYm();
    const isPast = ym < nowYm;
    const feeUnlockKey = 'mdm_fee_unlock:' + ym;
    const unlocked = isPast && sessionStorage.getItem(feeUnlockKey) === '1';

    const payStatus = function (sid) {
      const f = fees[sid] || {};
      return f.payments && f.payments[ym];
    };
    let paidCount = 0, leaveCount = 0;
    const paidBy = {}, leaveBy = {};
    students.forEach(function (s) {
      const ps = payStatus(s.id);
      const isLeave = !!(ps && ps.onLeave);
      const isPaid = !!(ps && ps.paid) && !isLeave;
      paidBy[s.id] = isPaid; leaveBy[s.id] = isLeave;
      if (isPaid) paidCount++; if (isLeave) leaveCount++;
    });

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">' + t('fees') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + t('qariFees') + '</h1>' +
        '<p style="color:var(--ink-soft);font-size:.88rem;margin-top:6px">' + t('qariFeesSub') + '</p>' +
        '<div class="stat-row">' +
          '<div class="stat"><div class="n">' + num(students.length) + '</div><div class="l">' + t('students') + '</div></div>' +
          '<div class="stat"><div class="n" id="paid-count">' + num(paidCount) + '</div><div class="l">' + t('paid') + '</div></div>' +
          '<div class="stat"><div class="n" id="unpaid-count">' + num(students.length - paidCount - leaveCount) + '</div><div class="l">' + t('unpaid') + '</div></div>' +
          '<div class="stat"><div class="n" id="leave-count">' + num(leaveCount) + '</div><div class="l">' + t('leave') + '</div></div>' +
        '</div>' +
        '<div class="field">' +
          '<label>' + t('month') + '</label>' +
          '<select id="f-month" data-change="f-month">' +
            months.map(function (mo) {
              return '<option value="' + ymOf(mo.y, mo.m) + '"' + (mo.y === sel.y && mo.m === sel.m ? ' selected' : '') + '>' + monthLabel(mo.y, mo.m) + '</option>';
            }).join('') +
          '</select>' +
        '</div>' +
        (isPast ?
          '<div class="unlock-bar no-print"><button class="btn btn-sm ' + (unlocked ? 'btn-ok' : 'btn-ghost') + '" data-action="fee-unlock">' +
            (unlocked ? '✓ ' + t('lockAgain') : t('unlockPast')) + '</button></div>' +
          (unlocked ? '<p style="color:var(--ink-soft);font-size:.82rem">' + t('unlockedOnly') + '</p>'
                     : '<p style="color:var(--ink-soft);font-size:.82rem">🔒 ' + t('pastLocked') + '</p>') : '') +
        '<div class="section-title">' + nameDisplay(cls.name) + '</div>' +
        (students.length === 0 ?
          '<div class="empty-note">' + t('noStudents') + '</div>' :
          students.map(function (s) {
            const ps = payStatus(s.id);
            const isLeave = !!(ps && ps.onLeave);
            const paid = !!(ps && ps.paid) && !isLeave;
            const dis = (isPast && !unlocked) ? ' disabled' : '';
            return (
              '<div class="student-row fee-row' + ((isPast && !unlocked) ? ' fee-locked' : '') + '" data-sid="' + s.id + '">' +
                '<div>' +
                  '<div style="font-weight:600"><button class="linky" data-action="fee-history" data-sid="' + s.id + '">' + nameDisplay(s.name) + '</button></div>' +
                  '<label style="display:inline-flex;align-items:center;gap:6px;font-size:.82rem;color:var(--ink-soft);margin-top:4px;cursor:pointer">' +
                    '<input type="checkbox" data-change="fee-leave" data-sid="' + s.id + '"' + (isLeave ? ' checked' : '') + dis + '> ' + t('leave') +
                  '</label>' +
                '</div>' +
                (isLeave ?
                  '<div class="fee-toggle"><span class="badge">' + t('onLeave') + ' — 0</span></div>' :
                '<div class="fee-toggle">' +
                  '<button class="btn btn-sm ' + (paid ? 'btn-ok' : 'btn-ghost') + '" data-action="set-fee" data-v="1"' + dis + '>' + (paid ? '✓ ' : '') + t('paid') + '</button>' +
                  '<button class="btn btn-sm ' + (!paid ? 'btn-bad' : 'btn-ghost') + '" data-action="set-fee" data-v="0"' + dis + '>' + (!paid ? '✗ ' : '') + t('unpaid') + '</button>' +
                '</div>') +
              '</div>'
            );
          }).join('')) +
      '</main>';

    changeActions['f-month'] = function (el) {
      nav('fees?ym=' + el.value);
    };
    viewActions['set-fee'] = function (btn) {
      const row = btn.closest('.fee-row');
      const sid = row.getAttribute('data-sid');
      const paid = btn.getAttribute('data-v') === '1';
      DB.markFee(sid, ym, paid, session.id, unlocked).then(function (res) {
        if (res && res.ok === false) { toast(res.error === 'locked' ? t('pastLocked') : t('saveFailed')); return; }
        paintFeeBtns(row, paid, t);
        if (paidBy[sid] !== paid) { /* re-tapping the current state must not drift the counters */
          paidBy[sid] = paid;
          paidCount += paid ? 1 : -1;
          const pc = document.getElementById('paid-count');
          const uc = document.getElementById('unpaid-count');
          pc.textContent = num(paidCount);
          uc.textContent = num(students.length - paidCount - leaveCount);
        }
        toast(paid ? t('markPaid') : t('markUnpaid'));
      });
    };
    changeActions['fee-leave'] = function (el) {
      const sid = el.getAttribute('data-sid');
      const on = !!el.checked;
      DB.setLeave(sid, ym, on, session.id, unlocked).then(function (res) {
        if (res && res.ok === false) { toast(res.error === 'locked' ? t('pastLocked') : t('saveFailed')); el.checked = !on; return; }
        toast(on ? t('onLeave') : t('saved'));
        renderQariFees(session);
      });
    };
    viewActions['fee-unlock'] = function () {
      if (unlocked) sessionStorage.removeItem(feeUnlockKey);
      else sessionStorage.setItem(feeUnlockKey, '1');
      renderQariFees(session);
    };
    viewActions['fee-history'] = function (btn) {
      const sid = btn.getAttribute('data-sid');
      openFeeHistory(session, sid, false);
    };
  }

  /* ---------- FEES — principal (define amounts + see all payments) ---------- */
  async function renderPrincipalFees(session) {
    const t = I18N.t;
    if (session.role !== 'principal') { redirect('dashboard'); return; }
    const classes = await DB.getClasses();
    const fees = await DB.getAllFees();
    const nowY = new Date().getFullYear();
    const yearOpts = [];
    for (let yy = 2026; yy <= nowY + 1; yy++) yearOpts.push(yy);
    const { q } = parseHash();
    const sel = safeYm(q);
    let year = sel.y;
    if (year < 2026) year = 2026;
    if (year > nowY + 1) year = nowY + 1;
    /* future years open only once they start: selecting one now shows a note */
    const months = [];
    if (year <= nowY) { for (let m = 1; m <= 12; m++) months.push({ y: year, m: m }); }
    let ym = ymOf(sel.y, sel.m);
    if (year !== sel.y || !months.some(function (mo) { return mo.m === sel.m; })) {
      ym = months.length ? ymOf(year, months[months.length - 1].m) : ymOf(year, 1);
    }
    const selM = parseInt(ym.split('-')[1], 10);
    if (months.length) lastFeeYm = ym;
    let cid = (q && q.cid) || (classes[0] ? classes[0].id : '');
    const students = cid ? await DB.getStudents(cid) : [];
    /* past months are locked: greyed, dead controls. Unlock (per month)
       re-enables them for corrections; past amount edits write only that
       month's stamp, never fee_settings, so upcoming months cannot move. */
    const nowYm = DB.currentYm();
    const isPast = ym < nowYm;
    const feeUnlockKey = 'mdm_fee_unlock:' + ym;
    const unlocked = isPast && sessionStorage.getItem(feeUnlockKey) === '1';

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">' + t('fees') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + t('principalFees') + '</h1>' +
        '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;align-items:center" class="no-print">' +
          exportGroup([
            { action: 'export-data', label: '⬇ ' + t('exportData') }
          ]) +
          importButton() +
          (isPast ? '<span style="flex:1"></span><button class="btn btn-sm ' + (unlocked ? 'btn-ok' : 'btn-ghost') + '" data-action="fee-unlock">' +
            (unlocked ? '✓ ' + t('lockAgain') : t('unlockPast')) + '</button>' : '') +
        '</div>' +
        '<div class="field" style="margin-top:12px"><label>' + t('classes') + '</label>' +
          '<select id="f-class" data-change="f-class">' +
            classes.map(function (c) {
              return '<option value="' + c.id + '"' + (c.id === cid ? ' selected' : '') + '>' + nameDisplay(c.name) + '</option>';
            }).join('') +
          '</select></div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px">' +
          '<div class="field"><label>' + t('year') + '</label>' +
            '<select id="f-year" data-change="f-year">' +
              yearOpts.map(function (yy) {
                return '<option value="' + yy + '"' + (yy === year ? ' selected' : '') + '>' + num(yy) + '</option>';
              }).join('') +
            '</select></div>' +
          '<div class="field"><label>' + t('month') + '</label>' +
            '<select id="f-month" data-change="f-month"' + (months.length ? '' : ' disabled') + '>' +
              months.map(function (mo) {
                return '<option value="' + ymOf(mo.y, mo.m) + '"' + (mo.y === sel.y && mo.m === sel.m ? ' selected' : '') + '>' + monthLabel(mo.y, mo.m) + '</option>';
              }).join('') +
            '</select></div>' +
        '</div>' +
        '<div class="section-title">' + t('students') + '</div>' +
        (months.length === 0 ?
          '<div class="empty-note">' + t('feeNotOpen') + '</div>' :
          students.length === 0 ?
          '<div class="empty-note">' + t('noStudents') + '</div>' :
          '<div class="tbl-wrap"><table class="tbl">' +
            '<thead><tr><th>' + t('student') + '</th><th>' + t('feeAmount') + '</th><th>' + monthLabel(year, selM) + '</th><th>' + t('leave') + '</th></tr></thead>' +
            '<tbody>' +
              students.map(function (s) {
                const f = fees[s.id] || {};
                const ps = f.payments && f.payments[ym];
                /* past keeps its stamp; if never marked (no row) fall back to the
                   live fee_settings as greyed reference — never blank. Locked
                   box is disabled; unlocked edits still write only the stamp. */
                const amt = !isPast ? (f.amount != null ? f.amount : '')
                  : ((ps && ps.amount != null) ? ps.amount
                    : (f.amount != null ? f.amount : ''));
                const isLeave = !!(ps && ps.onLeave);
                const paid = !!(ps && ps.paid) && !isLeave;
                const dis = (isPast && !unlocked) ? ' disabled' : '';
                return (
                  '<tr data-sid="' + s.id + '"' + ((isPast && !unlocked) ? ' class="fee-locked"' : '') + '>' +
                    '<td><button class="linky" data-action="p-fee-history" data-sid="' + s.id + '">' + nameDisplay(s.name) + '</button></td>' +
                    '<td><input class="amt-in" type="number" step="0.5" min="0" data-sid="' + s.id + '" value="' + amt + '" placeholder="—"' + dis + '></td>' +
                    '<td>' + (isLeave ?
                      '<span class="badge">' + t('onLeave') + ' — 0</span>' :
                      '<button class="btn btn-sm ' + (paid ? 'btn-ok' : 'btn-ghost') + '" data-action="p-fee" data-v="1"' + dis + '>' + (paid ? '✓ ' : '') + t('paid') + '</button>' +
                      '<button class="btn btn-sm ' + (!paid ? 'btn-bad' : 'btn-ghost') + '" data-action="p-fee" data-v="0"' + dis + '>' + (!paid ? '✗ ' : '') + t('unpaid') + '</button>') +
                    '</td>' +
                    '<td><input type="checkbox" data-change="fee-leave" data-sid="' + s.id + '"' + (isLeave ? ' checked' : '') + dis + ' aria-label="' + t('leave') + '"></td>' +
                  '</tr>'
                );
              }).join('') +
            '</tbody></table></div>') +
          (isPast ? (unlocked ? '<p style="color:var(--ink-soft);font-size:.82rem">' + t('unlockedOnly') + '</p>'
                              : '<p style="color:var(--ink-soft);font-size:.82rem">🔒 ' + t('pastLocked') + '</p>')
                   : '<p style="color:var(--ink-soft);font-size:.82rem">' + t('currentFeeApplies') + '</p>') +
      '</main>';

    changeActions['f-class'] = function (el) {
      nav('pfees?cid=' + el.value + '&ym=' + ym);
    };
    changeActions['f-month'] = function (el) {
      nav('pfees?cid=' + cid + '&ym=' + el.value);
    };
    changeActions['f-year'] = function (el) {
      const mm = lastFeeYm ? lastFeeYm.split('-')[1] : String(selM).padStart(2, '0');
      nav('pfees?cid=' + cid + '&ym=' + el.value + '-' + (mm.length === 2 ? mm : '0' + mm));
    };
    changeActions['fee-leave'] = function (el) {
      const sid = el.getAttribute('data-sid');
      const on = !!el.checked;
      DB.setLeave(sid, ym, on, session.id, unlocked).then(function (res) {
        if (res && res.ok === false) { toast(res.error === 'locked' ? t('pastLocked') : t('saveFailed')); el.checked = !on; return; }
        toast(on ? t('onLeave') : t('saved'));
        renderPrincipalFees(session);
      });
    };
    viewActions['fee-unlock'] = function () {
      if (unlocked) sessionStorage.removeItem(feeUnlockKey);
      else sessionStorage.setItem(feeUnlockKey, '1');
      renderPrincipalFees(session);
    };
    viewActions['p-fee'] = function (btn) {
      const tr = btn.closest('tr');
      const sid = tr.getAttribute('data-sid');
      const paid = btn.getAttribute('data-v') === '1';
      DB.markFee(sid, ym, paid, session.id, unlocked).then(function (res) {
        if (res && res.ok === false) { toast(res.error === 'locked' ? t('pastLocked') : t('saveFailed')); return; }
        paintFeeBtns(tr, paid, t);
        toast(paid ? t('markPaid') : t('markUnpaid'));
      });
    };
    viewActions['p-fee-history'] = function (btn) {
      const sid = btn.getAttribute('data-sid');
      openFeeHistory(session, sid, true);
    };
    app.querySelectorAll('.amt-in').forEach(function (inp) {
      inp.addEventListener('change', function () {
        const sid = inp.getAttribute('data-sid');
        const v = inp.value === '' ? null : parseFloat(inp.value);
        /* past + unlocked: fix only this month's stamp — fee_settings
           (and every upcoming month) cannot move. */
        if (isPast) {
          if (!unlocked) return;
          DB.setPastAmount(sid, ym, v, session.id).then(function (res) {
            toast(res && res.ok === false ? t('saveFailed') : t('saved'));
          });
          return;
        }
        DB.setFeeAmount(sid, v).then(function () {
          toast(t('saved'));
        });
      });
    });
  }

  /* ---------- FEES — student history modal (last 12 months) ---------- */
  async function openFeeHistory(session, sid, isPrincipal) {
    const t = I18N.t;
    const student = await DB.getStudent(sid);
    if (!student) return;
    const fees = await DB.getAllFees();
    const f = fees[sid] || {};
    const users = await DB.getUsers();
    const months = feeMonths(12);
    const now = new Date();

    const rows = months.map(function (mo) {
      const ym = ymOf(mo.y, mo.m);
      const ps = (f.payments || {})[ym];
      const onLeave = !!(ps && ps.onLeave);
      const paid = ps && ps.paid && !onLeave;
      const who = ps && ps.markedBy ? (users[ps.markedBy] ? nameDisplay(users[ps.markedBy].name) : ps.markedBy) : '—';
      const when = ps && ps.markedAt ? new Date(ps.markedAt).toLocaleDateString() : '—';
      const amt = onLeave ? 0 : (ps && ps.amount != null ? ps.amount : null);
      return { ym: ym, paid: paid, onLeave: onLeave, amount: amt, who: who, when: when, label: monthLabel(mo.y, mo.m) };
    });

    const b = document.createElement('div');
    b.className = 'modal-back';
    b.innerHTML =
      '<div class="modal modal-wide">' +
        '<h3>' + nameDisplay(student.name) + ' — ' + t('feeHistory') + '</h3>' +
        '<p style="color:var(--ink-soft);font-size:.85rem">' + t('feeHistorySub') + (isPrincipal && f.amount != null ? ' · ' + t('feeAmount') + ' ' + f.amount : '') + '<br>🔒 ' + t('pastLocked') + '</p>' +
        '<div class="tbl-wrap" style="max-height:60vh;overflow:auto">' +
          '<table class="tbl">' +
            '<thead><tr><th>' + t('month') + '</th><th>' + t('feePaidMark') + ' / ' + t('feeUnpaidMark') + '</th><th>' + t('feeAmount') + '</th>' +
              (isPrincipal ? '<th>' + t('markedBy') + '</th><th>' + t('markedAt') + '</th>' : '') +
            '</tr></thead>' +
            '<tbody>' +
              rows.map(function (r) {
                return (
                  '<tr class="' + (r.onLeave || r.paid ? '' : (r.paid === false ? 'absent' : '')) + '">' +
                    '<td>' + esc(r.label) + '</td>' +
                    '<td>' + (r.onLeave ? t('onLeave') : (r.paid === undefined || r.paid === null ? '—' : (r.paid ? '✓ ' + t('feePaidMark') : '✗ ' + t('feeUnpaidMark')))) + '</td>' +
                    '<td>' + (r.amount != null ? r.amount : '—') + '</td>' +
                    (isPrincipal ? '<td>' + esc(r.who) + '</td><td>' + esc(r.when) + '</td>' : '') +
                  '</tr>'
                );
              }).join('') +
            '</tbody></table>' +
        '</div>' +
        '<div style="display:flex;justify-content:flex-end;margin-top:12px">' +
          '<button class="btn btn-ghost" data-action="m-fh-close">' + t('close') + '</button>' +
        '</div>' +
      '</div>';
      document.body.appendChild(b);
      b.addEventListener('click', function (e) {
      const a = e.target.closest('[data-action]');
      if ((a && a.getAttribute('data-action') === 'm-fh-close') || e.target === b) b.remove();
    });
  }

  function showInstallHelp(hint) {
    const t = I18N.t;
    const b = document.createElement('div');
    b.className = 'modal-back';
    var steps;
    if (hint === 'ios') {
      steps = t('installHelpIOS');
    } else {
      steps = t('installHelpAndroid');
    }
    b.innerHTML =
      '<div class="modal">' +
        '<h3>📲 ' + t('installHelpTitle') + '</h3>' +
        '<p style="margin-bottom:12px;line-height:1.7">' + esc(steps) + '</p>' +
        '<p style="color:var(--ink-soft);font-size:.85rem">' + esc(t('installHelpNote')) + '</p>' +
        '<div style="display:flex;justify-content:flex-end;margin-top:16px">' +
          '<button class="btn btn-ghost" data-action="install-close">' + t('close') + '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(b);
    b.addEventListener('click', function (e) {
      const a = e.target.closest('[data-action]');
      if ((a && a.getAttribute('data-action') === 'install-close') || e.target === b) b.remove();
    });
  }

  async function handleInstallClick() {
    const hint = DB.installHint();
    if (hint === 'native') {
      const ok = await DB.installApp();
      if (!ok) showInstallHelp(DB.installHint());
    } else {
      showInstallHelp(hint);
    }
  }

  /* ---------- ATTENDANCE — per student, monthly grid ---------- */
  async function renderAttendance(session, sid) {
    const t = I18N.t;
    const student = await DB.getStudent(sid);
    if (!student) { redirect('dashboard'); return; }
    if (session.role === 'qari' && session.classId !== student.classId) { redirect('dashboard'); return; }

    const months = feeMonths(6);
    const { q } = parseHash();
    const sel = safeYm(q);
    const reps = await DB.getMonthReports(sid, sel.y, sel.m);
    const daysInMonth = new Date(sel.y, sel.m, 0).getDate();
    const today = todayDs();
    const firstDay = new Date(sel.y, sel.m - 1, 1).getDay();
    const firstCol = (firstDay + 6) % 7;

    let presentCount = 0, absentCount = 0, marked = 0;
    const cells = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = sel.y + '-' + String(sel.m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      let state = null;
      if (ds <= today) {
        const r = reps[ds];
        if (r) {
          state = r.present ? 'p' : 'a';
          if (r.present) presentCount++; else absentCount++;
          marked++;
        }
      }
      cells.push({ d: d, state: state, future: ds > today });
    }

    const grid = [];
    for (let i = 0; i < firstCol; i++) grid.push('<span class="att-cell empty"></span>');
    cells.forEach(function (c) {
      const cls = c.future ? 'empty' : (c.state === 'p' ? 'ok' : c.state === 'a' ? 'bad' : 'none');
      grid.push('<span class="att-cell ' + cls + '"><b>' + num(c.d) + '</b></span>');
    });

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">' + t('attendance') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + nameDisplay(student.name) + '</h1>' +
        '<div class="stat-row">' +
          '<div class="stat"><div class="n">' + num(presentCount) + '</div><div class="l">' + t('presentCount') + '</div></div>' +
          '<div class="stat"><div class="n">' + num(absentCount) + '</div><div class="l">' + t('absentDays') + '</div></div>' +
          '<div class="stat"><div class="n">' + num(marked) + '</div><div class="l">' + t('totalDays') + '</div></div>' +
        '</div>' +
        '<div class="field">' +
          '<label>' + t('month') + '</label>' +
          '<select id="f-month" data-change="f-month">' +
            months.map(function (mo) {
              return '<option value="' + ymOf(mo.y, mo.m) + '"' + (mo.y === sel.y && mo.m === sel.m ? ' selected' : '') + '>' + monthLabel(mo.y, mo.m) + '</option>';
            }).join('') +
          '</select>' +
        '</div>' +
        '<div class="att-grid">' + grid.join('') + '</div>' +
        '<div style="display:flex;gap:14px;margin-top:10px;font-size:.8rem;color:var(--ink-soft);flex-wrap:wrap">' +
          '<span><span class="att-key ok"></span> ' + t('present') + '</span>' +
          '<span><span class="att-key bad"></span> ' + t('absent') + '</span>' +
          '<span><span class="att-key none"></span> ' + t('noMark') + '</span>' +
        '</div>' +
      '</main>';

    changeActions['f-month'] = function (el) {
      nav('attendance/' + sid + '?ym=' + el.value);
    };
  }

  /* ---------- REPORTS hub ---------- */
  async function renderReports(session) {
    const t = I18N.t;
    const users = await DB.getUsers();
    let students = [];
    let classes = [];
    let title = t('reports');
    let cid = null;
    const { q } = parseHash();

    if (session.role === 'qari') {
      students = await DB.getStudents(session.classId);
      title = (users[session.id] ? nameDisplay(users[session.id].name) : t('reports'));
    } else {
      classes = await DB.getClasses();
      cid = (q && q.cid) || (classes[0] ? classes[0].id : '');
      students = cid ? await DB.getStudents(cid) : [];
    }

    const studentRows = students.map(function (s) {
      return (
        '<div class="student-row">' +
          '<div>' +
            '<div style="font-weight:600">' + nameDisplay(s.name) + '</div>' +
            '<div class="meta">' + t('para') + ' ' + num(s.para) + ' · ' + t('page') + ' ' + num(s.currentPage || '—') + '</div>' +
          '</div>' +
          '<div class="row-actions" style="flex-wrap:wrap">' +
            '<a class="btn btn-sm btn-ghost" href="#/' + (session.role === 'principal' ? 'history' : 'student') + '/' + s.id + '">📋 ' + t('dailyReport') + '</a>' +
            '<a class="btn btn-sm btn-ghost" href="#/weekly/' + s.id + '">🗓 ' + t('weeklyReport') + '</a>' +
            '<a class="btn btn-sm btn-ghost" href="#/monthly/' + s.id + '">📆 ' + t('monthlyReport') + '</a>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">' + t('reports') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + esc(title) + '</h1>' +
        '<p style="color:var(--ink-soft);font-size:.88rem;margin-top:6px">' + t('reportsSub') + '</p>' +
        (session.role === 'principal' ?
          '<div class="field" style="margin-top:10px"><label>' + t('classes') + '</label>' +
            '<select id="f-class" data-change="f-class">' +
              classes.map(function (c) {
                return '<option value="' + c.id + '"' + (c.id === cid ? ' selected' : '') + '>' + nameDisplay(c.name) + '</option>';
              }).join('') +
            '</select></div>' : '') +
        '<div class="section-title">' + t('students') + '</div>' +
        (students.length === 0 ? '<div class="empty-note">' + t('noStudents') + '</div>' : studentRows) +
      '</main>';

    changeActions['f-class'] = function (el) {
      nav('reports?cid=' + el.value);
    };
  }

  /* ---------- WEEKLY report ---------- */
  function weekStartOf(ds) {
    const parts = ds.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    const day = d.getDay();
    const diff = (day + 2) % 7; // days since Friday (Fri=5 → diff=0)
    d.setDate(d.getDate() - diff);
    return dstr(d);
  }

  function lastNWeekStarts(n) {
    const out = [];
    const today = new Date();
    const thisStart = weekStartOf(todayDs());
    const parts = thisStart.split('-').map(Number);
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(parts[0], parts[1] - 1, parts[2] - 7 * i);
      out.push(dstr(d));
    }
    return out;
  }

  function weekLabel(friDs) {
    const parts = friDs.split('-').map(Number);
    const start = new Date(parts[0], parts[1] - 1, parts[2]);
    const end = new Date(parts[0], parts[1] - 1, parts[2] + 6);
    return monthLabel(start.getFullYear(), start.getMonth() + 1) + ' ' + start.getDate() + ' – ' +
      monthLabel(end.getFullYear(), end.getMonth() + 1) + ' ' + end.getDate() + ', ' + end.getFullYear();
  }

  async function renderWeekly(session, sid) {
    const t = I18N.t;
    const student = await DB.getStudent(sid);
    if (!student) { redirect('dashboard'); return; }
    const isQari = session.role === 'qari' && session.classId === student.classId;
    const isPrincipal = session.role === 'principal';
    if (!isQari && !isPrincipal) { redirect('dashboard'); return; }

    const weekStarts = lastNWeekStarts(6);
    let wk = weekStartOf(todayDs());
    const { q } = parseHash();
    if (q && q.wk && weekStarts.indexOf(q.wk) >= 0) wk = q.wk;

    const auto = { newSafa: 0, sabaqDays: 0 };
    const weekReps = await DB.getReportRange(sid, wk, DB.addDays(wk, 6));
    for (let i = 0; i < 7; i++) {
      const ds = DB.addDays(wk, i);
      const rep = weekReps[ds];
      if (rep && rep.present && rep.sabaqDone) {
        auto.newSafa += (rep.pages || 0);
        auto.sabaqDays++;
      }
    }
    const saved = await DB.getWeekly(sid, wk);

    const f = function (name, value) {
      const v = saved && saved[name] != null ? saved[name] : (auto[name] != null ? auto[name] : value);
      return '<div class="field"><label>' + t(name) + '</label>' +
        '<input id="w-' + name + '" type="number" min="0" value="' + v + '"' + (isPrincipal ? ' disabled' : '') + '></div>';
    };
    const ta = function (name, hint) {
      const v = saved && saved[name] ? saved[name] : '';
      return '<div class="field"><label>' + t(name) + '</label>' +
        '<textarea id="w-' + name + '" rows="3" placeholder="' + hint + '"' + (isPrincipal ? ' disabled' : '') + '>' + esc(v) + '</textarea></div>';
    };

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">' + t('weeklyReport') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + nameDisplay(student.name) + '</h1>' +
        '<p style="color:var(--ink-soft);font-size:.88rem;margin-top:6px">' + t('weeklySub') + '</p>' +
        '<div class="field" style="margin-top:10px"><label>' + t('weekOf') + '</label>' +
          '<select id="w-week" data-change="w-week">' +
            weekStarts.map(function (m) {
              return '<option value="' + m + '"' + (m === wk ? ' selected' : '') + '>' + weekLabel(m) + '</option>';
            }).join('') +
          '</select></div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' + f('newSafa', 0) + f('sabaqDays', 0) + '</div>' +
        '<p style="color:var(--ink-soft);font-size:.8rem;margin:4px 0 10px">' + t('autoFilled') + '</p>' +
        ta('manzilComment', t('manzilComment')) +
        ta('bigComment', t('bigComment')) +
        (isQari ? '<button class="btn btn-gold btn-block" data-action="save-weekly">' + t('save') + '</button>' : '') +
        '<p style="color:var(--ink-soft);font-size:.8rem;margin-top:8px">' + (saved ? t('savedReport') : t('noWeekData')) + '</p>' +
      '</main>';

    changeActions['w-week'] = function (el) {
      nav('weekly/' + sid + '?wk=' + el.value);
    };
    viewActions['save-weekly'] = function () {
      DB.saveWeekly(sid, wk, {
        newSafa: parseInt(document.getElementById('w-newSafa').value, 10) || 0,
        sabaqDays: parseInt(document.getElementById('w-sabaqDays').value, 10) || 0,
        manzilComment: document.getElementById('w-manzilComment').value.trim(),
        bigComment: document.getElementById('w-bigComment').value.trim()
      }).then(function (res) {
        if (res && res.ok === false) { toast(t('saveFailed')); return; }
        toast(t('savedReport'));
        renderWeekly(session, sid);
      });
    };
  }

  /* ---------- MONTHLY report ---------- */
  async function renderMonthly(session, sid) {
    const t = I18N.t;
    const student = await DB.getStudent(sid);
    if (!student) { redirect('dashboard'); return; }
    const isQari = session.role === 'qari' && session.classId === student.classId;
    const isPrincipal = session.role === 'principal';
    if (!isQari && !isPrincipal) { redirect('dashboard'); return; }

    const { q } = parseHash();
    const sel = safeYm(q);
    const ym = ymOf(sel.y, sel.m);
    const reps = await DB.getMonthReports(sid, sel.y, sel.m);
    let present = 0, absent = 0, total = 0;
    Object.keys(reps).forEach(function (ds) {
      const r = reps[ds];
      if (r.present) present++; else absent++;
      total++;
    });
    const saved = await DB.getMonthlyReport(sid, ym);

    const months = feeMonths(6);

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">' + t('monthlyReport') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + nameDisplay(student.name) + '</h1>' +
        '<p style="color:var(--ink-soft);font-size:.88rem;margin-top:6px">' + t('monthlySub') + '</p>' +
        '<div class="field" style="margin-top:10px"><label>' + t('month') + '</label>' +
          '<select id="m-month" data-change="m-month">' +
            months.map(function (mo) {
              const mv = ymOf(mo.y, mo.m);
              return '<option value="' + mv + '"' + (mv === ym ? ' selected' : '') + '>' + monthLabel(mo.y, mo.m) + '</option>';
            }).join('') +
          '</select></div>' +
        '<div class="section-title">' + t('attendanceSummary') + '</div>' +
        '<div class="stat-row">' +
          '<div class="stat"><div class="n">' + num(present) + '</div><div class="l">' + t('presentDaysShort') + '</div></div>' +
          '<div class="stat"><div class="n">' + num(absent) + '</div><div class="l">' + t('absentDaysShort') + '</div></div>' +
          '<div class="stat"><div class="n">' + num(total) + '</div><div class="l">' + t('totalDaysShort') + '</div></div>' +
        '</div>' +
        '<div class="section-title">' + t('educationalSituation') + '</div>' +
        '<div class="field">' +
          '<textarea id="m-comment" rows="4" placeholder="' + t('educationalSituation') + '"' + (isPrincipal ? ' disabled' : '') + '>' + esc(saved ? (saved.comment || '') : '') + '</textarea>' +
        '</div>' +
        (isQari ? '<button class="btn btn-gold btn-block" data-action="save-monthly">' + t('save') + '</button>' : '') +
        '<p style="color:var(--ink-soft);font-size:.8rem;margin-top:8px">' + (saved ? t('savedReport') : t('noMonthData')) + '</p>' +
      '</main>';

    changeActions['m-month'] = function (el) {
      nav('monthly/' + sid + '?ym=' + el.value);
    };
    viewActions['save-monthly'] = function () {
      DB.saveMonthlyReport(sid, ym, {
        present: present,
        absent: absent,
        total: total,
        comment: document.getElementById('m-comment').value.trim()
      }).then(function (res) {
        if (res && res.ok === false) { toast(t('saveFailed')); return; }
        toast(t('savedReport'));
        renderMonthly(session, sid);
      });
    };
  }

  /* ---------- CLASS ATTENDANCE grid ---------- */
  async function renderClassAttendance(session) {
    const t = I18N.t;
    let classes = [];
    let cid = null;
    const { q } = parseHash();

    if (session.role === 'qari') {
      cid = session.classId;
    } else {
      classes = await DB.getClasses();
      cid = (q && q.cid) || (classes[0] ? classes[0].id : '');
    }
    const students = await DB.getStudents(cid);
    const sel = safeYm(q);
    const ym = ymOf(sel.y, sel.m);
    const months = feeMonths(6);
    const daysInMonth = new Date(sel.y, sel.m, 0).getDate();
    const today = todayDs();

    const gridRows = [];
    const monthReps = await DB.getMonthReportsForStudents(students.map(function (s) { return s.id; }), sel.y, sel.m);
    for (const s of students) {
      const reps = monthReps[s.id] || {};
      let present = 0, absent = 0;
      let cells = '';
      for (let d = 1; d <= daysInMonth; d++) {
        const ds = sel.y + '-' + String(sel.m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        const r = reps[ds];
        if (ds <= today) {
          if (r) {
            if (r.present) { present++; cells += '<span class="att-cell ok" style="aspect-ratio:auto;min-height:22px">' + num(d) + '</span>'; }
            else { absent++; cells += '<span class="att-cell bad" style="aspect-ratio:auto;min-height:22px">' + num(d) + '</span>'; }
          } else {
            cells += '<span class="att-cell none" style="aspect-ratio:auto;min-height:22px">' + num(d) + '</span>';
          }
        } else {
          cells += '<span class="att-cell empty" style="aspect-ratio:auto;min-height:22px"></span>';
        }
      }
      gridRows.push(
        '<div class="class-att-row">' +
          '<div class="ca-name"><span style="font-weight:600">' + nameDisplay(s.name) + '</span>' +
            '<span class="ca-stats">' + num(present) + '✓ · ' + num(absent) + '✗</span></div>' +
          '<div class="att-grid">' + cells + '</div>' +
        '</div>'
      );
    }

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">' + t('attendance') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + t('attendance') + '</h1>' +
        '<div style="display:grid;grid-template-columns:' + (session.role === 'principal' ? '1fr 1fr' : '1fr') + ';gap:10px;margin-top:12px">' +
          (session.role === 'principal' ?
            '<div class="field"><label>' + t('classes') + '</label>' +
              '<select id="f-class" data-change="f-class">' +
                classes.map(function (c) {
                  return '<option value="' + c.id + '"' + (c.id === cid ? ' selected' : '') + '>' + nameDisplay(c.name) + '</option>';
                }).join('') +
              '</select></div>' : '') +
          '<div class="field"><label>' + t('month') + '</label>' +
            '<select id="f-month" data-change="f-month">' +
              months.map(function (mo) {
                const mv = ymOf(mo.y, mo.m);
                return '<option value="' + mv + '"' + (mv === ym ? ' selected' : '') + '>' + monthLabel(mo.y, mo.m) + '</option>';
              }).join('') +
            '</select></div>' +
        '</div>' +
        '<div style="display:flex;gap:14px;margin:12px 0;font-size:.8rem;color:var(--ink-soft)">' +
          '<span><span class="att-key ok"></span> ' + t('present') + '</span>' +
          '<span><span class="att-key bad"></span> ' + t('absent') + '</span>' +
          '<span><span class="att-key none"></span> ' + t('noMark') + '</span>' +
        '</div>' +
        gridRows.join('') +
      '</main>';

    changeActions['f-class'] = function (el) {
      nav('attendance-class?cid=' + el.value + '&ym=' + ym);
    };
    changeActions['f-month'] = function (el) {
      nav('attendance-class?cid=' + (cid || '') + '&ym=' + el.value);
    };
  }

  /* ---------- QUICK ENTRY (qari) ---------- */
  async function renderQuickEntry(session) {
    const t = I18N.t;
    if (session.role === 'principal') { redirect('dashboard'); return; }
    const cls = await DB.getClass(session.classId);
    if (!cls) { redirect('dashboard'); return; }
    const students = await DB.getStudents(session.classId);
    const today = todayDs();
    const minDs = DB.addDays(today, -2);
    const qh = parseHash().q || {};
    let selDs = (qh.date && typeof qh.date === 'string') ? qh.date : today;
    if (selDs < minDs || selDs > today) selDs = today;
    const dayReps = await DB.getDayReports(students.map(function (s) { return s.id; }), selDs);
    qeDs = selDs; qeRenderDay = today; qeDirty = false;
    const trackOf = function (s) { return s.type || cls.type || 'hifz'; };
    const savedIds = new Set(students.filter(function (s) { return dayReps[s.id]; }).map(function (s) { return s.id; }));
    const state = {};
    students.forEach(function (s) {
      const r = dayReps[s.id] || {};
      state[s.id] = {
        present: r.present !== undefined ? r.present : true,
        sabqiDone: !!r.sabqiDone,
        manzilDone: !!r.manzilDone,
        manzil: manzilDisplay(r.manzil),
        manzilPara: r.manzilPara || 0,
        pages: r.pages || 0,
        lines: r.lines || 0,
        manzilPages: r.manzilPages || 0,
        manzilLines: r.manzilLines || 0,
        comment: r.comment || '',
        reason: !!r.reason,
        late: !!r.late,
        testDone: !!r.testDone
      };
    });

    const bodyFor = function (s) {
      const st = state[s.id];
      const track = trackOf(s);
      const manzilIsTri = track === 'hifz';
      const sw = function (id, field, checked, label) {
        return '<div style="display:inline-flex;align-items:center;gap:8px">' +
          '<label class="switch"><input type="checkbox" id="' + id + '" data-qe="' + field + '" data-sid="' + s.id + '"' + (checked ? ' checked' : '') + '><span class="track"></span></label>' +
          '<span class="lbl" style="font-size:.88rem">' + label + '</span>' +
        '</div>';
      };
      let out = '';
      out += manzilIsTri
        ? sw('qe-test-' + s.id, 'testDone', st.testDone, t('test'))
        : sw('qe-late-' + s.id, 'late', st.late, t('late'));
      out += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div class="field"><label for="qe-pages-' + s.id + '">' + t('sabaq') + ' — ' + (track === 'qaida' ? t('lessonNo') : t('pages')) + '</label>' +
          '<select id="qe-pages-' + s.id + '" data-qe="pages" data-sid="' + s.id + '">' + rangeOpts(track === 'qaida' ? 17 : 10, st.pages) + '</select></div>' +
        '<div class="field"><label for="qe-lines-' + s.id + '">' + t('lines') + '</label>' +
          '<select id="qe-lines-' + s.id + '" data-qe="lines" data-sid="' + s.id + '">' + (track === 'qaida' ? linesOpts(st.lines) : rangeOpts(20, st.lines)) + '</select></div>' +
      '</div>';
      out += '<div style="display:flex;gap:14px;margin-top:10px;flex-wrap:wrap">';
      if (track === 'hifz') out += sw('qe-sabqi-' + s.id, 'sabqi', st.sabqiDone, t('sabqi'));
      if (track !== 'qaida') out += sw('qe-manzil-' + s.id, 'manzil', st.manzilDone, t('manzil'));
      out += '</div>';
      if (track !== 'qaida') {
        if (manzilIsTri) {
          out += '<div style="margin-top:8px' + (st.manzilDone ? '' : ';display:none') + '" id="qe-trim-' + s.id + '">' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
            '<div class="field"><label for="qe-mzpara-' + s.id + '">' + t('manzilPara') + '</label>' +
              '<select id="qe-mzpara-' + s.id + '" data-qe="manzilPara" data-sid="' + s.id + '">' + rangeOpts(30, st.manzilPara) + '</select></div>' +
            '<div class="field"><label for="qe-mzsel-' + s.id + '">' + t('manzil') + '</label>' +
              '<select id="qe-mzsel-' + s.id + '" data-qe="manzil" data-sid="' + s.id + '">' + manzilOptsHtml(st.manzil) + '</select></div>' +
            '</div>' +
          '</div>';
        } else {
          out += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px' + (st.manzilDone ? '' : ';display:none') + '" id="qe-trim-' + s.id + '">' +
            '<div class="field"><label for="qe-mpages-' + s.id + '">' + t('manzil') + ' — ' + t('pages') + '</label>' +
              '<select id="qe-mpages-' + s.id + '" data-qe="manzilPages" data-sid="' + s.id + '">' + rangeOpts(10, st.manzilPages) + '</select></div>' +
            '<div class="field"><label for="qe-mlines-' + s.id + '">' + t('lines') + '</label>' +
              '<select id="qe-mlines-' + s.id + '" data-qe="manzilLines" data-sid="' + s.id + '">' + rangeOpts(20, st.manzilLines) + '</select></div>' +
          '</div>';
        }
      }
      const commentBox = '<div class="field" style="margin-top:8px">' +
        '<input id="qe-comment-' + s.id + '" data-qe="comment" data-sid="' + s.id + '" placeholder="' + t('commentHint') + '" value="' + esc(st.comment) + '">' +
      '</div>';
      const absentBox =
        '<div id="qe-absent-' + s.id + '"' + (st.present ? ' style="display:none"' : '') + '>' +
          '<div style="display:inline-flex;align-items:center;gap:8px;margin-top:10px">' +
            '<label class="switch"><input type="checkbox" id="qe-reason-' + s.id + '" data-qe="reason" data-sid="' + s.id + '"' + (st.reason ? ' checked' : '') + '><span class="track"></span></label>' +
            '<span class="lbl" style="font-size:.88rem">' + t('reason') + '</span>' +
          '</div>' +
        '</div>';
      return (
        '<div id="qe-body-' + s.id + '">' +
          '<div id="qe-detail-' + s.id + '"' + (st.present ? '' : ' style="display:none"') + '">' +
            out +
          '</div>' +
          absentBox +
          commentBox +
        '</div>'
      );
    };

    /* shift classes (tilawa/qaida) save per shift — a global Save All would
       wrongly mark other shifts present. hifz has no shifts: single button. */
    const shifts = [
      { key: 'sh1', label: t('shift1') + ' (8-10)' },
      { key: 'sh2', label: t('shift2') + ' (10-12)' },
      { key: 'sh3', label: t('shift3') + ' (4-6)' },
      { key: 'sh4', label: t('shift4') + ' (6-8)' }
    ];
    const hasShiftStudents = cls.type !== 'hifz';

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">⚡ ' + t('quickEntry') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + nameDisplay(cls.name) + '</h1>' +
        '<div class="field" style="margin-top:8px;max-width:300px"><label for="qe-date">' + t('date') + '</label>' +
          '<select id="qe-date" data-change="qe-date">' +
          [today, DB.addDays(today, -1), minDs].map(function (ds) {
            const lbl = ds === today ? t('today') : (ds === DB.addDays(today, -1) ? t('yesterday') : t('dayBefore'));
            return '<option value="' + ds + '"' + (ds === selDs ? ' selected' : '') + '>' + lbl + ' · ' + ds + '</option>';
          }).join('') +
          '</select></div>' +
        '<div class="card" style="margin-top:14px;border-color:var(--gold);background:var(--gold-soft)">' + t('quickEntrySub') + '</div>' +
        quickEntryGroups() +
        (hasShiftStudents ? '' : '<button class="btn btn-primary btn-block" data-action="qe-save-all" style="margin-top:14px">💾 ' + t('saveAll') + '</button>') +
      '</main>';

    function quickEntryGroups() {
      const cardFor = function (s) {
        return (
          '<div class="card" style="margin-top:12px">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">' +
              '<div>' +
                '<div style="font-weight:700">' + nameDisplay(s.name) + '</div>' +
'<div class="meta">' + (trackOf(s) === 'qaida' ? t('lessonNo') + ' ' + num(s.para) : t('para') + ' ' + num(s.para) + ' · ' + t('page') + ' ' + num(s.currentPage || '—')) + '</div>' +
              '</div>' +
              '<div class="seg">' +
                '<button type="button" class="opt present' + (st(s.id).present ? ' on' : '') + '" data-action="qe-present" data-sid="' + s.id + '" data-v="1">' + t('present') + '</button>' +
                '<button type="button" class="opt absent' + (!st(s.id).present ? ' on' : '') + '" data-action="qe-present" data-sid="' + s.id + '" data-v="0">' + t('absent') + '</button>' +
              '</div>' +
            '</div>' +
            bodyFor(s) +
          '</div>'
        );
      };
      function shiftSaveBtn(key, label) {
        return '<button class="btn btn-primary btn-block" data-action="qe-save-shift" data-shift="' + key + '" style="margin:10px 0 4px">💾 ' + t('saveAll') + ' — ' + label + '</button>';
      }
      if (!hasShiftStudents) return students.map(cardFor).join('');
      var out = '';
      shifts.forEach(function (sh) {
        var grp = students.filter(function (s) { return (s.shift || '') === sh.key; });
        if (!grp.length) return;
        out += '<div class="shift-group" data-shift="' + sh.key + '">' +
               '<div class="shift-header" data-action="toggle-shift" data-shift="' + sh.key + '" style="cursor:pointer"><span class="shift-arrow">' + (collapsedShifts[sh.key] ? '▸' : '▾') + '</span> 🕗 ' + sh.label + ' <span class="badge">' + grp.length + ' ' + t('shiftStudents') + '</span>' +
               ' <span class="shift-done-badge">' + shiftStatusBadge(sh.key) + '</span></div>' +
               '<div class="shift-body" id="shift-body-' + sh.key + '"' + (collapsedShifts[sh.key] ? ' style="display:none"' : '') + '>' +
               grp.map(cardFor).join('') +
               shiftSaveBtn(sh.key, sh.label) +
               '</div></div>';
      });
      var unassigned = students.filter(function (s) { return !s.shift; });
      if (unassigned.length) {
        out += '<div class="shift-group" data-shift="un">' +
               '<div class="shift-header" data-action="toggle-shift" data-shift="un" style="cursor:pointer"><span class="shift-arrow">' + (collapsedShifts['un'] ? '▸' : '▾') + '</span> — ' + t('shiftNone') + ' <span class="badge">' + unassigned.length + ' ' + t('shiftStudents') + '</span>' +
               ' <span class="shift-done-badge">' + shiftStatusBadge('un') + '</span></div>' +
               '<div class="shift-body" id="shift-body-un"' + (collapsedShifts['un'] ? ' style="display:none"' : '') + '>' +
                unassigned.map(cardFor).join('') +
                shiftSaveBtn('un', t('shiftNone')) +
                '</div></div>';
      }
      return out;
    }

    changeActions['qe-date'] = function (el) {
      if (qeDirty && !window.confirm(t('discardChanges'))) { el.value = qeDs || selDs; return; }
      nav('quick?date=' + el.value);
    };

    viewActions['toggle-shift'] = function (btn) {
      const key = btn.getAttribute('data-shift');
      collapsedShifts[key] = !collapsedShifts[key];
      const body = document.getElementById('shift-body-' + key);
      if (body) body.style.display = collapsedShifts[key] ? 'none' : '';
      const arrow = btn.querySelector('.shift-arrow');
      if (arrow) arrow.textContent = collapsedShifts[key] ? '▸' : '▾';
    };

    function shiftStatusBadge(key) {
      var ids = key === 'un'
        ? students.filter(function (s) { return !s.shift; }).map(function (s) { return s.id; })
        : students.filter(function (s) { return (s.shift || '') === key; }).map(function (s) { return s.id; });
      if (!ids.length) return '';
      var done = ids.filter(function (id) { return savedIds.has(id); }).length;
      var all = done === ids.length;
      return all
        ? '<span class="badge badge-done">✅ ' + done + '/' + ids.length + ' ' + t('shiftDone') + '</span>'
        : '<span class="badge badge-pending">' + done + '/' + ids.length + '</span>';
    }

    function updateShiftBadges() {
      document.querySelectorAll('.shift-group').forEach(function (g) {
        var key = g.getAttribute('data-shift');
        var el = g.querySelector('.shift-done-badge');
        if (el) el.innerHTML = shiftStatusBadge(key);
      });
    }

    function st(sid) { return state[sid]; }

    /* keep DOM widgets in sync with state so a present/absent toggle never loses data */
    function wireWidgets() {
      students.forEach(function (s) {
        const ids = ['qe-pages-' + s.id, 'qe-lines-' + s.id, 'qe-mpages-' + s.id, 'qe-mlines-' + s.id, 'qe-mzsel-' + s.id, 'qe-mzpara-' + s.id, 'qe-comment-' + s.id];
        ids.forEach(function (id) {
          const el = document.getElementById(id);
          if (el) {
            el.addEventListener('input', function () {
              qeDirty = true;
              if (id.indexOf('comment') > -1) state[s.id].comment = el.value;
              else if (id.indexOf('mzpara') > -1) state[s.id].manzilPara = parseInt(el.value, 10) || 0;
              else if (id.indexOf('mzsel') > -1) state[s.id].manzil = el.value;
              else if (id.indexOf('mpages') > -1) state[s.id].manzilPages = parseInt(el.value, 10) || 0;
              else if (id.indexOf('mlines') > -1) state[s.id].manzilLines = parseInt(el.value, 10) || 0;
              else if (id.indexOf('qe-lines-') === 0) state[s.id].lines = parseFloat(el.value) || 0; /* qaida 0.5 */
              else state[s.id][id.indexOf('pages') > -1 ? 'pages' : 'lines'] = parseInt(el.value, 10) || 0;
            });
            el.addEventListener('change', function () {
              qeDirty = true;
              if (id.indexOf('comment') > -1) state[s.id].comment = el.value;
              else if (id.indexOf('mzpara') > -1) state[s.id].manzilPara = parseInt(el.value, 10) || 0;
              else if (id.indexOf('mzsel') > -1) state[s.id].manzil = el.value;
              else if (id.indexOf('mpages') > -1) state[s.id].manzilPages = parseInt(el.value, 10) || 0;
              else if (id.indexOf('mlines') > -1) state[s.id].manzilLines = parseInt(el.value, 10) || 0;
              else if (id.indexOf('qe-lines-') === 0) state[s.id].lines = parseFloat(el.value) || 0; /* qaida 0.5 */
              else state[s.id][id.indexOf('pages') > -1 ? 'pages' : 'lines'] = parseInt(el.value, 10) || 0;
            });
          }
        });
        const sabqi = document.getElementById('qe-sabqi-' + s.id);
        if (sabqi) sabqi.addEventListener('change', function () { qeDirty = true; state[s.id].sabqiDone = sabqi.checked; });
        const manzil = document.getElementById('qe-manzil-' + s.id);
        if (manzil) manzil.addEventListener('change', function () {
          qeDirty = true;
          state[s.id].manzilDone = manzil.checked;
          const tri = document.getElementById('qe-trim-' + s.id);
          if (tri) tri.style.display = manzil.checked ? '' : 'none';
        });
        const rsn = document.getElementById('qe-reason-' + s.id);
        if (rsn) rsn.addEventListener('change', function () { qeDirty = true; state[s.id].reason = rsn.checked; });
        const qlate = document.getElementById('qe-late-' + s.id);
        if (qlate) qlate.addEventListener('change', function () { qeDirty = true; state[s.id].late = qlate.checked; });
        const qtest = document.getElementById('qe-test-' + s.id);
        if (qtest) qtest.addEventListener('change', function () { qeDirty = true; state[s.id].testDone = qtest.checked; });
      });
    }
    wireWidgets();

    viewActions['qe-present'] = function (btn) {
      const sid = btn.getAttribute('data-sid');
      qeDirty = true;
      state[sid].present = btn.getAttribute('data-v') === '1';
      const seg = btn.closest('.seg');
      if (seg) {
        seg.querySelectorAll('[data-action="qe-present"]').forEach(function (b) {
          b.classList.toggle('on', b === btn);
        });
      }
      const det = document.getElementById('qe-detail-' + sid);
      if (det) det.style.display = state[sid].present ? '' : 'none';
      const abs = document.getElementById('qe-absent-' + sid);
      if (abs) abs.style.display = state[sid].present ? 'none' : '';
    };
    /* shared saver: whole class (hifz) or one shift group. stay=true keeps
       the qari on the page so the next shift can be entered afterwards. */
    function saveStudentList(list, stay, okMsg) {
      const today2 = todayDs();
      /* day guard: the device-day rolled over while this screen sat open —
         re-render instead of stamping the new day onto stale state */
      if (today2 !== qeRenderDay) { toast(t('dayChanged')); route(); return; }
      const floor = DB.addDays(today2, -2);
      if (selDs < floor || selDs > today2) { toast(t('dayChanged')); nav('quick'); return; }
      for (const s of list) {
        const chk = state[s.id];
        const trk = trackOf(s);
        if (chk.present && chk.manzilDone && trk === 'hifz' && !chk.manzilPara) {
          toast(t('manzilParaRequired') + ' — ' + nameClean(s.name));
          return;
        }
      }
      const jobs = list.map(function (s) {
        const st2 = state[s.id];
        const track = trackOf(s);
        const manzilIsTri = track === 'hifz';
        const rep = {
          present: st2.present,
          sabaqDone: st2.present && st2.pages + st2.lines > 0,
          pages: st2.present && st2.pages > 0 ? st2.pages : null,
          lines: st2.present && st2.lines > 0 ? st2.lines : null,
          sabqiDone: st2.present && st2.sabqiDone,
          manzilDone: st2.present && st2.manzilDone,
          manzil: st2.present && st2.manzilDone && manzilIsTri ? st2.manzil : null,
          manzilPara: st2.present && st2.manzilDone && manzilIsTri ? (st2.manzilPara > 0 ? st2.manzilPara : null) : null,
          manzilPages: st2.present && st2.manzilDone && !manzilIsTri ? (st2.manzilPages > 0 ? st2.manzilPages : null) : null,
          manzilLines: st2.present && st2.manzilDone && !manzilIsTri ? (st2.manzilLines > 0 ? st2.manzilLines : null) : null,
          comment: st2.comment.trim() ? st2.comment.trim() : null,
          reason: !st2.present && !!st2.reason,
          late: st2.present && !manzilIsTri && !!st2.late,
          testDone: st2.present && manzilIsTri && !!st2.testDone
        };
        return DB.saveReport(s.id, selDs, rep);
      });
      Promise.all(jobs).then(function (results) {
        const failed = results.filter(function (r) { return r && r.ok === false; }).length;
        if (failed) { toast(t('saveFailed')); return; }
        toast(okMsg || t('savedAll'));
        list.forEach(function (s) { savedIds.add(s.id); });
        updateShiftBadges();
        if (!stay) nav('dashboard');
      });
    }

    viewActions['qe-save-all'] = function () { saveStudentList(students, false); };
    viewActions['qe-save-shift'] = function (btn) {
      const key = btn.getAttribute('data-shift');
      const grp = key === 'un'
        ? students.filter(function (s) { return !s.shift; })
        : students.filter(function (s) { return (s.shift || '') === key; });
      if (!grp.length) return;
      let label = t('shiftNone');
      shifts.forEach(function (sh) { if (sh.key === key) label = sh.label; });
      saveStudentList(grp, true, t('savedAll') + ' — ' + label);
    };
  }

  /* ---------- CLASS DAY REPORT (qari: own class, principal: picker) ---------- */
  async function renderClassDay(session) {
    const t = I18N.t;
    if (session.role !== 'qari' && session.role !== 'principal') { redirect('dashboard'); return; }
    const { q } = parseHash();
    let cid = session.role === 'principal' ? ((q && q.cid) || '') : session.classId;
    const classes = session.role === 'principal' ? await DB.getClasses() : [];
    if (session.role === 'principal' && !cid && classes[0]) cid = classes[0].id;
    const cls = cid ? await DB.getClass(cid) : null;
    if (!cls) { redirect(session.role === 'principal' ? 'principal' : 'dashboard'); return; }
    const students = await DB.getStudents(cid);
    const today = todayDs();
    let selDs = (q && q.date && typeof q.date === 'string') ? q.date : DB.addDays(today, -1);
    if (selDs > today) selDs = today;
    const dayReps = await DB.getDayReports(students.map(function (s) { return s.id; }), selDs);
    const prev = DB.addDays(selDs, -1), next = DB.addDays(selDs, 1);
    const base = '#/classday?' + (session.role === 'principal' ? 'cid=' + cid + '&' : '');

    let present = 0, absent = 0, missing = 0;
    students.forEach(function (s) {
      const r = dayReps[s.id];
      if (!r) missing++;
      else if (r.present) present++;
      else absent++;
    });

    const sumFor = function (s) {
      const r = dayReps[s.id];
      if (!r) return '<span class="badge badge-pending">–</span>';
      const track = s.type || cls.type || 'hifz';
      const bits = [];
      bits.push(r.present
        ? '<span class="badge badge-ok">' + t('present') + '</span>'
        : '<span class="badge badge-miss">' + t('absent') + '</span>');
      if (r.present) {
        if (track === 'qaida') {
          if (r.pages) bits.push(t('lessonNo') + ' ' + num(r.pages));
          if (r.lines) bits.push(num(r.lines) + ' ' + t('lines'));
        } else {
          if (r.pages) bits.push(num(r.pages) + ' ' + t('pages'));
          if (r.lines) bits.push(num(r.lines) + ' ' + t('lines'));
        }
        if (r.sabqiDone) bits.push('✓ ' + t('sabqi'));
        if (r.manzilDone) {
          if (track === 'hifz') bits.push('✓ ' + t('manzil') + ' ' + t('para') + ' ' + num(r.manzilPara) + ' × ' + esc(manzilDisplay(r.manzil)));
          else bits.push('✓ ' + t('manzil') + ' ' + (r.manzilPages ? num(r.manzilPages) + ' ' + t('pages') : '') + ' ' + (r.manzilLines ? num(r.manzilLines) + ' ' + t('lines') : ''));
        }
        if (r.testDone) bits.push('✓ ' + t('test'));
        if (r.late) bits.push('⚠ ' + t('late'));
      } else if (r.reason) {
        bits.push(t('reason'));
      }
      return bits.join(' · ') + (r.comment ? ' <span class="badge" title="' + esc(r.comment) + '">💬</span>' : '');
    };

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">🗓 ' + t('classDay') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + nameDisplay(cls.name) + '</h1>' +
        '<p style="color:var(--ink-soft);font-size:.88rem;margin-top:6px">' + t('classDaySub') + '</p>' +
        (session.role === 'principal' ?
          '<div class="field" style="margin-top:10px"><label>' + t('classes') + '</label>' +
            '<select id="f-class" data-change="f-class">' +
              classes.map(function (c) {
                return '<option value="' + c.id + '"' + (c.id === cid ? ' selected' : '') + '>' + nameDisplay(c.name) + '</option>';
              }).join('') +
            '</select></div>' : '') +
        '<div class="field" style="margin-top:10px"><label>' + t('date') + '</label>' +
          '<div style="display:flex;gap:8px;align-items:center">' +
            '<a class="btn btn-sm btn-ghost" href="' + base + 'date=' + prev + '">‹</a>' +
            '<input type="date" id="f-cday" data-change="f-cday" value="' + selDs + '" max="' + today + '" style="flex:1">' +
            (next <= today ? '<a class="btn btn-sm btn-ghost" href="' + base + 'date=' + next + '">›</a>' : '') +
          '</div></div>' +
        '<div class="stat-row">' +
          '<div class="stat"><div class="n">' + num(present) + '</div><div class="l">' + t('present') + '</div></div>' +
          '<div class="stat"><div class="n">' + num(absent) + '</div><div class="l">' + t('absent') + '</div></div>' +
          '<div class="stat"><div class="n">' + num(missing) + '</div><div class="l">' + t('noMark') + '</div></div>' +
        '</div>' +
        '<div class="section-title">' + t('students') + '</div>' +
        (students.length === 0 ? '<div class="empty-note">' + t('noStudents') + '</div>' :
          '<div class="tbl-wrap"><table class="tbl">' +
          '<thead><tr><th>' + t('student') + '</th><th>' + t('status') + '</th></tr></thead>' +
          '<tbody>' +
            students.map(function (s) {
              const ty = s.type || cls.type || 'hifz';
              return (
                '<tr>' +
                  '<td><div style="font-weight:600">' + nameDisplay(s.name) + '</div>' +
                  '<div class="meta">' + (ty === 'qaida' ? t('lessonNo') + ' ' + num(s.para) : t('para') + ' ' + num(s.para) + ' · ' + t('page') + ' ' + num(s.currentPage || '—')) + '</div></td>' +
                  '<td>' + sumFor(s) + '</td>' +
                '</tr>'
              );
            }).join('') +
          '</tbody></table></div>') +
      '</main>';

    changeActions['f-class'] = function (el) {
      nav('classday?cid=' + el.value + '&date=' + selDs);
    };
    changeActions['f-cday'] = function (el) {
      if (el.value) nav(base + 'date=' + el.value);
    };
  };

  /* ---------- CLASS PROGRESS (principal) ---------- */
  async function renderClassProgress(session, cid) {
    const t = I18N.t;
    if (session.role === 'principal') {
      if (!cid) { redirect('principal'); return; }
    } else {
      redirect('dashboard');
      return;
    }
    const cls = await DB.getClass(cid);
    if (!cls) { redirect('principal'); return; }
    const students = await DB.getStudents(cid);
    const { q } = parseHash();
    const sel = safeYm(q);
    const ym = ymOf(sel.y, sel.m);
    const months = feeMonths(6);
    const today = todayDs();
    const monthReps = await DB.getMonthReportsForStudents(students.map(function (s) { return s.id; }), sel.y, sel.m);

    /* elapsed days of the viewed month: today for the current month, full length for past months */
    const nowParts = today.split('-');
    const nowY = +nowParts[0], nowM = +nowParts[1], nowD = +nowParts[2];
    const dim = new Date(sel.y, sel.m, 0).getDate();
    const elapsed = (sel.y === nowY && sel.m === nowM) ? nowD : ((sel.y < nowY || (sel.y === nowY && sel.m < nowM)) ? dim : 0);

    const cards = students.map(function (s) {
      const ty = s.type || cls.type || 'hifz';
      const reps = monthReps[s.id] || {};
      let present = 0, pages = 0;
      Object.keys(reps).forEach(function (ds) {
        if (ds > today) return;
        const r = reps[ds];
        if (r.present) present++;
        if (r.present && r.sabaqDone) pages += (r.pages || 0) + (r.lines > 0 ? r.lines / 20 : 0);
      });
      /* attendance strip: green = present, red = absent, gray = no report, outline = future day */
      let dots = '';
      for (let d = 1; d <= dim; d++) {
        const ds = ym + '-' + (d < 10 ? '0' + d : '' + d);
        const dc = ds > today ? 'dot-f' : (!reps[ds] ? 'dot-n' : (reps[ds].present ? 'dot-p' : 'dot-a'));
        dots += '<span class="att-dot ' + dc + '" title="' + ds + '"></span>';
      }
      const strip = '<div class="att-strip">' + dots + '</div>';
      /* hifz: full meta + memorized badge · qaida: current lesson on the left,
         attendance only on the right · tilawa: attendance only */
      const meta = ty === 'qaida' ? t('currentLesson') + ' ' + num(s.para) :
        (ty === 'hifz' ? t('para') + ' ' + num(s.para) + ' · ' + t('page') + ' ' + num(s.currentPage || '—') : '');
      const pagesBadge = ty === 'hifz'
        ? '<span class="badge badge-ok">' + t('pagesMemorized') + ': ' + num(Math.round(pages)) + '</span>'
        : '';
      return (
        '<div class="student-row" style="display:block;padding:14px">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">' +
            '<div>' +
              '<div style="font-weight:700">' + nameDisplay(s.name) + (s.category ? ' <span class="badge badge-cat">' + esc(s.category) + '</span>' : '') + '</div>' +
              (meta ? '<div class="meta">' + meta + '</div>' : '') +
            '</div>' +
            '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
              '<span class="pill" style="background:var(--gold-soft);color:var(--ink)">' + t('attendance') + ': ' + num(present) + '/' + num(elapsed) + '</span>' +
              pagesBadge +
            '</div>' +
          '</div>' +
          '<div style="margin-top:10px">' + strip + '</div>' +
        '</div>'
      );
    }).join('');

    app.innerHTML = '' +
      topbar(true) +
      '<main class="app-main">' +
        '<span class="eyebrow">📈 ' + t('classProgress') + '</span>' +
        '<h1 class="h-display" style="font-size:1.3rem">' + nameDisplay(cls.name) + '</h1>' +
        '<div class="field" style="margin-top:12px">' +
          '<label>' + t('month') + '</label>' +
          '<select id="f-month" data-change="f-month">' +
            months.map(function (mo) {
              const mv = ymOf(mo.y, mo.m);
              return '<option value="' + mv + '"' + (mv === ym ? ' selected' : '') + '>' + monthLabel(mo.y, mo.m) + '</option>';
            }).join('') +
          '</select>' +
        '</div>' +
        '<div style="display:flex;gap:14px;margin:12px 0 4px;font-size:.8rem;color:var(--ink-soft);flex-wrap:wrap">' +
          '<span><span class="att-key ok"></span> ' + t('present') + '</span>' +
          '<span><span class="att-key bad"></span> ' + t('absent') + '</span>' +
          '<span><span class="att-key none"></span> ' + t('noMark') + '</span>' +
        '</div>' +
        (students.length === 0 ? '<div class="empty-note" style="margin-top:14px">' + t('noStudents') + '</div>' : cards) +
      '</main>';

    changeActions['f-month'] = function (el) {
      nav('progress/' + cid + '?ym=' + el.value);
    };
  }

  /* ---------- EXPORTS ---------- */
  function presentEn(r) {
    if (!r.present) return 'Absent';
    if (r.late) return 'Present (Late)';
    if (r.testDone) return 'Present (Test)';
    return 'Present';
  }

  function manzilEn(rep, manzilIsTri) {
    if (!rep.manzilDone) return 'Not done';
    if (manzilIsTri) return (rep.manzilPara ? 'Para ' + rep.manzilPara + ' · ' : '') + manzilDisplay(rep.manzil);
    const parts = [];
    if (rep.manzilPages) parts.push(rep.manzilPages + 'p');
    if (rep.manzilLines) parts.push(rep.manzilLines + 'l');
    return parts.join('+') || 'Not done';
  }

  function csvCell(v) {
    let s = String(v == null ? '' : v);
    /* neutralize spreadsheet formula injection: a leading = + - @ (or tab/CR)
       in a name/comment would run as a formula on the principal's machine.
       The quote prefix forces plain text and stays invisible in Excel/Sheets. */
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function download(name, content) {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function shiftEn(sh) {
    if (!sh) return '';
    return sh === 'sh1' ? '8-10' : sh === 'sh2' ? '10-12' : sh === 'sh3' ? '4-6' : sh === 'sh4' ? '6-8' : '';
  }

  function buildCsvRows(all, cid) {
    const rows = [];
    all.students.forEach(function (s) {
      if (cid && s.classId !== cid) return;
      const cls = all.classes.find(function (c) { return c.id === s.classId; });
      const track = s.type || (cls && cls.type) || 'hifz';
      const manzilIsTri = track === 'hifz';
      Object.keys(all.reports).forEach(function (k) {
        if (k.indexOf(s.id + '|') !== 0) return;
        const ds = k.split('|')[1];
        const r = all.reports[k];
        rows.push([nameClean(cls ? cls.name : ''), nameClean(s.name), s.para, s.currentPage || '', s.fullTime ? 'Full Time' : 'Part Time', shiftEn(s.shift), s.category, s.parentName, s.parentNumber, ds,
          presentEn(r), r.pages || '', r.lines || '',
          r.present ? (r.sabqiDone ? 'Done' : 'Not done') : '',
          r.present ? manzilEn(r, manzilIsTri) : '',
          !manzilIsTri && r.present ? (r.manzilPages || '') : '',
          !manzilIsTri && r.present ? (r.manzilLines || '') : '',
          r.comment || ''].map(csvCell).join(','));
      });
    });
    return rows;
  }

  async function exportClassExcel(cid) {
    const all = await DB.getAllData();
    const cls = all.classes.find(function (c) { return c.id === cid; });
    const csv = '\uFEFFClass,Student,Para,Current Page,Type,Shift,Category,Parent Name,Parent Number,Date,Present,Sabaq Pages,Sabaq Lines,Sabqi,Manzil,Manzil Pages,Manzil Lines,Comment\n' +
      buildCsvRows(all, cid).join('\n');
    download('madrasa-' + nameClean(cls ? cls.name : 'class').replace(/\s+/g, '-') + '-reports.csv', csv);
    toast(I18N.t('exportExcel'));
  }

  async function exportAllExcel() {
    const all = await DB.getAllData();
    const csv = '\uFEFFClass,Student,Para,Current Page,Type,Shift,Category,Parent Name,Parent Number,Date,Present,Sabaq Pages,Sabaq Lines,Sabqi,Manzil,Manzil Pages,Manzil Lines,Comment\n' +
      buildCsvRows(all, null).join('\n');
    download('madrasa-all-reports.csv', csv);
    toast(I18N.t('exportExcel'));
  }

  function printHtml(title, rows, thead) {
    const w = window.open('', '_blank');
    if (!w) { toast(I18N.t('popupBlocked')); return; }
    w.document.write('<!DOCTYPE html><html><head><title>' + title + '</title><style>' +
      'body{font-family:Georgia,serif;color:#111;padding:30px}h1{font-size:20px;border-bottom:2px solid #0E6B3C;padding-bottom:8px}' +
      'table{width:100%;border-collapse:collapse;margin-top:16px;font-size:13px}' +
      'th,td{border:1px solid #bbb;padding:6px 8px;text-align:left}th{background:#f0ead7}' +
      '.head{margin-top:24px;font-size:11px;color:#666}</style></head><body>' +
      '<h1>Madrasa Dar ul Ma\'arij — ' + esc(title) + '</h1>' +
      '<div class="head">Generated: ' + new Date().toLocaleString() + '</div>' +
      '<table><thead>' + thead + '</thead><tbody>' + rows + '</tbody></table>' +
      '</body></html>');
    w.document.close();
    setTimeout(function () { w.print(); }, 300);
  }

  async function exportClassPdf(cid) {
    const all = await DB.getAllData();
    const students = all.students.filter(function (s) { return s.classId === cid; });
    const cls = all.classes.find(function (c) { return c.id === cid; });
    const track = cls && cls.type || 'hifz';
    const manzilIsTri = track === 'hifz';
    let rows = '';
    students.forEach(function (s) {
      Object.keys(all.reports).forEach(function (k) {
        if (k.indexOf(s.id + '|') !== 0) return;
        const ds = k.split('|')[1];
        const r = all.reports[k];
        rows += '<tr><td>' + nameDisplay(s.name) + (s.shift ? ' <span class="sh">(' + shiftEn(s.shift) + ')</span>' : '') + '</td><td>' + ds + '</td><td>' + presentEn(r) + '</td>' +
          '<td>' + (r.pages || '') + (r.lines ? '+' + r.lines : '') + '</td>' +
          '<td>' + (r.sabqiDone ? '✓' : '') + '</td><td>' + manzilEn(r, manzilIsTri) + '</td></tr>';
      });
    });
    printHtml(nameDisplay(cls ? cls.name : '') + ' — Reports', rows, '<tr><th>Student</th><th>Date</th><th>Status</th><th>Sabaq</th><th>Sabqi</th><th>Manzil</th></tr>');
  }

  async function exportAllPdf() {
    const all = await DB.getAllData();
    let rows = '';
    all.students.forEach(function (s) {
      const cls = all.classes.find(function (c) { return c.id === s.classId; });
      const track = s.type || (cls && cls.type) || 'hifz';
      const manzilIsTri = track === 'hifz';
      Object.keys(all.reports).forEach(function (k) {
        if (k.indexOf(s.id + '|') !== 0) return;
        const ds = k.split('|')[1];
        const r = all.reports[k];
        rows += '<tr><td>' + nameDisplay(cls ? cls.name : '') + '</td><td>' + nameDisplay(s.name) + (s.shift ? ' <span class="sh">(' + shiftEn(s.shift) + ')</span>' : '') + '</td><td>' + ds + '</td>' +
'<td>' + presentEn(r) + '</td>' +
          '<td>' + (r.pages || '') + (r.lines ? '+' + r.lines : '') + '</td>' +
          '<td>' + (r.sabqiDone ? '✓' : '') + '</td><td>' + manzilEn(r, manzilIsTri) + '</td></tr>';
      });
    });
    printHtml('All Classes — Reports', rows, '<tr><th>Class</th><th>Student</th><th>Date</th><th>Status</th><th>Sabaq</th><th>Sabqi</th><th>Manzil</th></tr>');
  }

  async function exportStudentReportCard(sid) {
    const all = await DB.getAllData();
    const st = all.students.find(function (s) { return s.id === sid; });
    if (!st) return;
    const cls = all.classes.find(function (c) { return c.id === st.classId; });
    if (!cls) { toast(I18N.t('classNotFound')); return; }
    const trackRc = st.type || cls.type || 'hifz';
    const manzilIsTri = trackRc === 'hifz';
    const reps = [];
    let presentCount = 0, absentCount = 0, sabaqDays = 0, sabqiDays = 0, manzilDays = 0, totalPages = 0, totalLines = 0;
    Object.keys(all.reports).forEach(function (k) {
      if (k.indexOf(sid + '|') !== 0) return;
      const r = all.reports[k];
      reps.push({ ds: k.split('|')[1], r: r });
      if (r.present) { presentCount++; if (r.sabaqDone) { sabaqDays++; totalPages += r.pages || 0; totalLines += r.lines || 0; } if (r.sabqiDone) sabqiDays++; if (r.manzilDone) { manzilDays++; if (!manzilIsTri) { totalPages += r.manzilPages || 0; totalLines += r.manzilLines || 0; } } }
      else absentCount++;
    });
    reps.sort(function (a, b) { return a.ds < b.ds ? -1 : 1; });
    const fees = all.fees[sid];
    const nowD = new Date();
    const curYm = ymOf(nowD.getFullYear(), nowD.getMonth() + 1);
    const curPaid = fees && fees.payments && fees.payments[curYm] ? fees.payments[curYm].paid : null;

    let repRows = '';
    reps.forEach(function (x) {
      const r = x.r;
      repRows += '<tr>' +
        '<td>' + x.ds + '</td>' +
        '<td>' + (r.present ? presentEn(r) : 'Absent' + (r.reason ? ' (Excused)' : '')) + '</td>' +
        '<td>' + (r.present && r.sabaqDone ? (r.pages ? r.pages + 'p' : '') + (r.lines ? '+' + r.lines + 'l' : '') : '—') + '</td>' +
        '<td>' + (r.present ? (r.sabqiDone ? '✓' : '—') : '—') + '</td>' +
        '<td>' + (r.present ? (r.manzilDone ? manzilEn(r, manzilIsTri) : '—') : '—') + '</td>' +
        '<td>' + (r.comment ? esc(r.comment) : '—') + '</td>' +
      '</tr>';
    });

    const w = window.open('', '_blank');
    if (!w) { toast(I18N.t('popupBlocked')); return; }
    w.document.write('<!DOCTYPE html><html><head><title>' + nameDisplay(st.name) + ' — Report Card</title><style>' +
      'body{font-family:Georgia,serif;color:#111;padding:26px 30px}' +
      '.head{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #0E6B3C;padding-bottom:8px}' +
      'h1{font-size:22px;margin:0;color:#0E6B3C}' +
      '.sub{font-size:12px;color:#555;margin-top:4px}' +
      '.right{font-size:11px;color:#666;text-align:right}' +
      'h2{font-size:13px;text-transform:uppercase;letter-spacing:.5px;color:#0E6B3C;border-bottom:1px solid #ccc;padding-bottom:3px;margin:18px 0 8px}' +
      '.grid{display:flex;gap:18px;flex-wrap:wrap;margin-top:10px}' +
      '.g{font-size:12px}.g b{display:block;font-size:15px}' +
      '.box{border:1px solid #ccc;padding:8px 10px;border-radius:4px;font-size:12px;display:flex;justify-content:space-between;margin-top:6px}' +
      'table{width:100%;border-collapse:collapse;margin-top:8px;font-size:11px}' +
      'th,td{border:1px solid #ccc;padding:4px 6px;text-align:left}th{background:#f0ead7}' +
      '.absent{background:#fdf0f0}' +
      '.foot{margin-top:20px;font-size:10px;color:#888;text-align:center;border-top:1px solid #ddd;padding-top:6px}' +
      '@media print{.no-print{display:none}}' +
      '</style></head><body>' +
      '<div class="head"><div>' +
        '<h1>Madrasa Dar ul Ma\'arij</h1>' +
        '<div class="sub">Report Card — ' + nameDisplay(cls.name) + '</div>' +
      '</div><div class="right">Generated: ' + new Date().toLocaleDateString() + '</div></div>' +

      '<h2>Student</h2>' +
      '<div class="grid">' +
        '<div class="g"><b>' + nameDisplay(st.name) + '</b>' + 'Student Name</div>' +
        '<div class="g"><b>' + st.para + '</b>' + (((st.type || (cls && cls.type)) || 'hifz') === 'qaida' ? t('lessonNo') : 'Current Para') + '</div>' +
        '<div class="g"><b>' + (st.currentPage || '—') + '</b>Current Page</div>' +
        '<div class="g"><b>' + (st.fullTime ? 'Full-time' : 'Part-time') + '</b>Type</div>' +
        ((st.fromStart != null || st.fromEnd != null) ? '<div class="g"><b>' + (st.fromStart || 0) + ' + ' + (st.fromEnd || 0) + '</b>From Start + From End</div>' : '') +
        (st.testsPassed > 0 ? '<div class="g"><b>' + st.testsPassed + '</b>Tests Passed</div>' : '') +
        (st.shift ? '<div class="g"><b>' + shiftEn(st.shift) + '</b>Shift</div>' : '') +
        '<div class="g"><b>' + esc(st.parentName || '—') + '</b>Parent</div>' +
        '<div class="g"><b>' + esc(st.parentNumber || '—') + '</b>Contact</div>' +
      '</div>' +

      '<h2>Attendance & Memorization</h2>' +
      '<div class="grid">' +
        '<div class="g"><b>' + presentCount + '</b>Present Days</div>' +
        '<div class="g"><b>' + absentCount + '</b>Absent Days</div>' +
        '<div class="g"><b>' + (presentCount + absentCount) + '</b>Total Days</div>' +
        '<div class="g"><b>' + sabaqDays + '</b>Sabaq Days</div>' +
        '<div class="g"><b>' + sabqiDays + '</b>Sabqi Days</div>' +
        '<div class="g"><b>' + manzilDays + '</b>Manzil Days</div>' +
        '<div class="g"><b>' + totalPages + 'p + ' + totalLines + 'l</b>Total Memorized</div>' +
      '</div>' +

      (fees ? '<h2>Fees (' + (fees.amount != null ? fees.amount + ' OMR' : 'not set') + ')</h2>' +
        '<div class="box"><span>This month (current):</span><b>' + (curPaid === null ? 'Not marked' : curPaid ? 'PAID ✓' : 'Unpaid ✗') + '</b></div>' : '') +

      '<h2>Daily Records' + (reps.length ? ' (' + reps.length + ')' : '') + '</h2>' +
      (reps.length === 0 ? '<div style="font-size:12px;color:#666">No daily reports recorded.</div>' :
      '<table><thead><tr><th>Date</th><th>Status</th><th>Sabaq</th><th>Sabqi</th><th>Manzil</th><th>Comment</th></tr></thead><tbody>' +
      repRows + '</tbody></table>') +

      '<div class="foot">Madrasa Dar ul Ma\'arij — Student Report Card</div>' +
      '</body></html>');
    w.document.close();
    setTimeout(function () { w.print(); }, 300);
    toast(I18N.t('reportCard'));
  }

  /* ---------- Export Data (JSON dump for the database) ---------- */
  function exportData() {
    DB.getAllData().then(function (all) {
      const payload = {
        app: 'madrasa-reports',
        version: 2,
        exportedAt: new Date().toISOString(),
        data: all
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'madrasa-data-' + todayDs() + '.json';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      toast(I18N.t('exportData'));
    });
  }

  function handleImportFile(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      const text = String(reader.result || '');
      try {
        const parsed = JSON.parse(text.trim());
        DB.importData(parsed).then(function (res) {
          if (res.ok) {
            toast(I18N.t('importOk'));
            setTimeout(function () { route(); }, 500);
          } else {
            toast(I18N.t('importBad'));
          }
        });
      } catch (e) {
        toast(I18N.t('importBad'));
      }
    };
    reader.readAsText(file);
  }

  /* ---------- topbar ---------- */
  function nextLangLabel() {
    const langs = ['en', 'ur', 'ar'];
    const next = langs[(langs.indexOf(I18N.get()) + 1) % langs.length];
    if (next === 'ur') return I18N.t('urdu');
    if (next === 'ar') return I18N.t('arabic');
    return I18N.t('english');
  }

  function topbar(showBack, visitLink) {
    return '' +
      '<header class="topbar no-print">' +
        '<div class="brand" data-action="home" style="cursor:pointer" title="Home">' +
          (showBack ? '<button class="icon-btn" data-action="back" aria-label="back">&larr;</button>' : '') +
          '<img src="assets/logo.png" alt="">' +
          '<span class="t1">' + esc(I18N.t('appName')) + '</span>' +
        '</div>' +
        '<div class="spacer"></div>' +
        (visitLink ? '<a class="icon-btn" href="https://dawnuser.github.io/madrasa-visit/" target="_blank" rel="noopener" style="text-decoration:none">🌐 ' + esc(I18N.t('visitSite')) + '</a>' : '') +
        (visitLink ? '<a class="icon-btn" href="site-editor.html" target="_blank" rel="noopener" style="text-decoration:none">✏️ ' + esc(I18N.t('editSite')) + '</a>' : '') +
        '<button class="icon-btn" data-action="toggle-lang" title="Language">' +
          esc(nextLangLabel()) +
        '</button>' +
        '<button class="icon-btn" data-action="toggle-theme" title="Theme">' +
          (document.documentElement.getAttribute('data-theme') === 'dark' ? '☀' : '☾') +
        '</button>' +
        '<button class="icon-btn" data-action="logout">' + esc(I18N.t('logout')) + '</button>' +
      '</header>';
  }

  /* ---------- boot ---------- */
  (async function boot() {
    const input = document.createElement('input');
    input.type = 'file';
    input.id = 'import-file';
    input.accept = '*';
    input.style.display = 'none';
    document.body.appendChild(input);

    window.addEventListener('beforeinstallprompt', function (e) { DB.captureInstallPrompt(e); });
    if (DB.registerPush) DB.registerPush();

    applyLangTheme();
    if (DB.restoreSession) await DB.restoreSession();
    await route();
  })();
})();
