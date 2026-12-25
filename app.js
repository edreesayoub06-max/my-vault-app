(() => {
  'use strict';
  const C = window.VaultCrypto;
  const V = window.SkillValidator;
  const S = window.VaultSync;
  const $ = (id) => document.getElementById(id);
  const ga = (el, k) => el.getAttribute(k);
  const sh = (id, on) => $(id).classList.toggle('hidden', !on);
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const bt = (cls, txt, attrs = '') => `<button type="button" class="${cls}" ${attrs}>${txt}</button>`;
  const fld = (id, lbl, val = '', ph = '', ltr = 0) =>
    `<div class="field"><label for="${id}">${lbl}</label><input id="${id}"${ltr ? ' dir="ltr" class="ltr"' : ''} value="${esc(val)}" placeholder="${esc(ph)}"></div>`;
  const taf = (id, lbl, val = '', ph = '', rows = 5, dir = 'auto', cls = '') =>
    `<div class="field"><label for="${id}">${lbl}</label><textarea id="${id}" rows="${rows}" dir="${dir}"${cls ? ` class="${cls}"` : ''} placeholder="${esc(ph)}">${esc(val)}</textarea></div>`;

  const ICONS = ['📁', '🔑', '🌐', '✨', '⚡', '📝', '🧠', '🛠️', '📚', '💼', '🎯', '🚀', '🛡️', '🔖', '💻', '🧪'];
  const KP = [
    [/^AIza[A-Za-z0-9_-]{8,}/, 'Google Gemini', 'GEMINI_API_KEY'],
    [/^sk-ant-[A-Za-z0-9_-]{8,}/, 'Anthropic Claude', 'ANTHROPIC_API_KEY'],
    [/^sk-[A-Za-z0-9_-]{8,}/, 'OpenAI', 'OPENAI_API_KEY'],
    [/^gsk_[A-Za-z0-9_-]{8,}/, 'Groq', 'GROQ_API_KEY'],
    [/^ghp_[A-Za-z0-9_]{8,}/, 'GitHub PAT', 'GITHUB_TOKEN'],
    [/^github_pat_[A-Za-z0-9_]{8,}/, 'GitHub Fine-Grained PAT', 'GITHUB_TOKEN'],
    [/^xai-[A-Za-z0-9_-]{8,}/, 'xAI Grok', 'XAI_API_KEY'],
    [/^AKIA[A-Z0-9]{8,}/, 'AWS Access Key', 'AWS_ACCESS_KEY_ID']
  ];
  const VR = /\{\{\s*([^{}\n]+?)\s*\}\}/g;
  const EXT_RE = /\.(md|markdown|txt)$/i;
  const MD_RE = /\.(md|markdown)$/i;
  const MAX_FB = 524288;
  const SK_TAG = 'skill-يحتاج-تعديل';
  const PIN_LEN = 6;
  const VALID_SESS_MINS = [5, 15, 30, 60];
  const FX_KEY = 'pv_fx';

  const st = {
    v: null,
    key: null,
    s: null,
    exp: 0,
    expT: 0,
    lastSessSave: 0,
    unlocking: false,
    errT: 0,
    f: 'all',
    q: '',
    ia: false,
    rv: new Set(),
    pb: '',
    pm: false,
    ed: null,
    sm: 'structured',
    sf: '',
    sv: false,
    vt: 0,
    ct: 0,
    pc: false,
    tt: 0,
    pal: [],
    pi: 0,
    dd: 0
  };

  /* Lightweight Web Audio API Sound & Haptic Engine (sub-medium gain 0.09–0.11) */
  let audioCtx = null;
  function fxEnabled() {
    if (st.v && st.v.settings && typeof st.v.settings.soundHaptics === 'boolean') {
      return st.v.settings.soundHaptics;
    }
    try {
      return localStorage.getItem(FX_KEY) !== '0';
    } catch {
      return true;
    }
  }
  function setFxPref(on) {
    try {
      localStorage.setItem(FX_KEY, on ? '1' : '0');
    } catch {}
  }
  function ensureAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return audioCtx;
    } catch {
      return null;
    }
  }
  function playTone(f1, f2, durMs, peak, type = 'sine', delay = 0) {
    if (!fxEnabled()) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + delay;
      const dur = durMs / 1000;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f1, t0);
      if (f2 !== f1) osc.frequency.exponentialRampToValueAtTime(Math.max(40, f2), t0 + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.01);
    } catch {}
  }
  function vibrate(pat) {
    if (!fxEnabled()) return;
    try {
      if (navigator.vibrate) navigator.vibrate(pat);
    } catch {}
  }
  const SFX = {
    drop() {
      playTone(580, 320, 55, 0.11, 'sine');
      vibrate(18);
    },
    back() {
      playTone(340, 210, 45, 0.09, 'sine');
      vibrate(14);
    },
    ok() {
      playTone(520, 560, 55, 0.10, 'sine', 0);
      playTone(740, 780, 85, 0.10, 'sine', 0.06);
      vibrate(20);
    },
    err() {
      playTone(220, 150, 110, 0.11, 'triangle');
      vibrate([22, 35, 22]);
    }
  };
  function flashTap(el) {
    if (!el) return;
    el.classList.add('tap');
    setTimeout(() => el.classList.remove('tap'), 40);
  }

  /* Helpers */
  const sUrl = (raw) => {
    let s = String(raw || '').trim();
    if (!s) return '';
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) s = 'https://' + s;
    try {
      const u = new URL(s);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
    } catch {
      return '';
    }
  };
  const mKey = (k) => {
    const s = String(k || '');
    return !s ? '••••••' : s.length <= 7 ? s.slice(0, 2) + '••••' : s.slice(0, 4) + '••••••' + s.slice(-3);
  };
  const xVars = (t) => {
    const o = [];
    const seen = new Set();
    let m;
    VR.lastIndex = 0;
    while ((m = VR.exec(String(t || ''))) !== null) {
      const n = m[1].trim();
      if (n && !seen.has(n)) {
        seen.add(n);
        o.push(n);
      }
    }
    return o;
  };
  const pTags = (s) => String(s || '').split(/[,،]/).map((t) => t.trim()).filter(Boolean);
  const toast = (m, ms = 2400) => {
    $('toast').textContent = m;
    sh('toast', 1);
    clearTimeout(st.tt);
    st.tt = setTimeout(() => sh('toast', 0), ms);
  };
  const closeAll = () => ['itemModal', 'colModal', 'varModal', 'settingsModal', 'paletteModal'].forEach((i) => sh(i, 0));
  const cols = () => (st.v ? st.v.collections : []).filter((c) => !c.deleted).sort((a, b) => (a.order || 99) - (b.order || 99));
  const items = () => (st.v ? st.v.items : []).filter((i) => !i.deleted);
  const gCol = (id) => cols().find((c) => c.id === id) || cols()[0];
  const arm = () => {
    st.sv = true;
    clearTimeout(st.vt);
    window.addEventListener('focus', () => {
      clearTimeout(st.vt);
      st.vt = setTimeout(() => (st.sv = false), 600);
    }, { once: true });
    st.vt = setTimeout(() => (st.sv = false), 60000);
  };
  const pk = (id) => {
    arm();
    $(id).value = '';
    $(id).click();
  };

  /* Session Persistence (No plaintext PIN stored in memory or storage) */
  function getSessionMinutes() {
    const m = Number(st.v && st.v.settings && st.v.settings.sessionMinutes);
    return VALID_SESS_MINS.includes(m) ? m : 15;
  }
  async function touchSession(forceWrite = false) {
    if (!st.v || !st.key || !st.s) return;
    const mins = getSessionMinutes();
    const now = Date.now();
    st.exp = now + mins * 60000;
    clearTimeout(st.expT);
    st.expT = setTimeout(() => lock('انتهت مدة الجلسة'), mins * 60000);
    if (forceWrite || now - st.lastSessSave > 15000) {
      st.lastSessSave = now;
      await S.saveSession({ key: st.key, salt: st.s, expiresAt: st.exp });
    }
  }
  function lock(msg = '') {
    clearTimeout(st.expT);
    clearTimeout(st.errT);
    st.v = null;
    st.key = null;
    st.s = null;
    st.exp = 0;
    st.lastSessSave = 0;
    st.unlocking = false;
    st.pb = '';
    st.dd = 0;
    st.ed = null;
    st.rv.clear();
    C.clearKeyCache();
    S.clearSession();
    closeAll();
    sh('dropOverlay', 0);
    ['cardsGrid', 'pillsBar', 'paletteList', 'itemFormFields'].forEach((i) => ($(i).innerHTML = ''));
    sh('appShell', 0);
    sh('setupScreen', 0);
    sh('lockScreen', 1);
    sh('lockError', 0);
    $('pinPassInput').value = '';
    rDots();
    if (msg) toast(msg);
  }

  /* Clipboard */
  async function clrClip() {
    st.pc = false;
    try {
      await navigator.clipboard.writeText('');
    } catch {
      st.pc = true;
      window.addEventListener('focus', () => {
        if (st.pc) clrClip();
      }, { once: true });
    }
  }
  async function copy(t, l = 'تم النسخ', sec = 0) {
    try {
      await navigator.clipboard.writeText(String(t));
    } catch {
      const a = document.createElement('textarea');
      a.value = String(t);
      a.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(a);
      a.select();
      document.execCommand('copy');
      a.remove();
    }
    SFX.ok();
    toast(l);
    if (sec && st.v) {
      const s = Number(st.v.settings && st.v.settings.clearClipboardSeconds);
      const w = Number.isFinite(s) ? s : 60;
      if (w > 0) {
        clearTimeout(st.ct);
        st.ct = setTimeout(clrClip, w * 1000);
      }
    }
  }

  /* Sync Status & Local Persist */
  const setSync = (sc, tx) => {
    $('syncDot').className = 'sync-dot ' + sc;
    $('syncText').textContent = tx;
    $('syncPill').title = tx;
    sh('syncRetryBtn', sc === 'error');
  };
  async function persist() {
    if (!st.v || !st.key || !st.s) return;
    const e = await C.encryptVault(st.v, { key: st.key, salt: st.s }, st.s);
    st.s = e.salt;
    await S.saveEncryptedVault(e, true);
    const c = await S.getSyncConfig();
    if (c.repo && c.token) {
      if (navigator.onLine) {
        setSync('syncing', 'جاري المزامنة...');
        S.scheduleAutoSync(2000);
      } else {
        setSync('offline', 'وضع أوفلاين (محفوظ محلياً)');
      }
    } else {
      setSync('offline', 'وضع محلي (محفوظ بالجهاز)');
    }
  }

  /* Screens & Lock Keypad (6 Fixed Dots + Auto-Unlock) */
  const showSetup = () => {
    sh('lockScreen', 0);
    sh('appShell', 0);
    sh('setupScreen', 1);
  };
  const showApp = () => {
    sh('setupScreen', 0);
    sh('lockScreen', 0);
    sh('appShell', 1);
    rAll();
  };
  const rDots = () => {
    $('pinDots').innerHTML = Array.from({ length: PIN_LEN }, (_, i) =>
      `<span class="pin-dot ${i < st.pb.length ? 'filled' : ''}"></span>`
    ).join('');
  };

  async function doSetup(loc) {
    const er = $('setupError');
    sh('setupError', 0);
    const pin = $('setupPin').value;
    const cf = $('setupPinConfirm').value;
    const repo = loc ? '' : $('setupRepo').value.trim();
    const tok = loc ? '' : $('setupToken').value.trim();
    const fl = (m) => {
      SFX.err();
      er.textContent = m;
      sh('setupError', 1);
    };
    if (pin.length < 4) return fl('الرقم السري 4+ أحرف/أرقام');
    if (pin !== cf) return fl('تأكيد الرقم غير مطابق');
    if (!loc && ((repo && !tok) || (!repo && tok))) return fl('أدخل المستودع و PAT معاً أو اختر محلياً');

    const b = $(loc ? 'setupLocalBtn' : 'setupSubmitBtn');
    const orig = b.textContent;
    b.disabled = true;
    b.textContent = 'جاري التجهيز...';
    try {
      let v = S.createDefaultVault();
      let salt = null;
      let sha = null;
      if (repo && tok) {
        const rem = await S.fetchRemoteEnvelope(repo, tok);
        if (rem.exists) {
          const d = await C.decryptVault(rem.envelope, pin);
          v = d.vault;
          salt = d.salt;
          sha = rem.sha;
        }
        await S.saveSyncConfig({ repo, token: tok });
      } else {
        await S.saveSyncConfig({ repo: '', token: '' });
      }
      const env = await C.encryptVault(v, pin, salt);
      const key = await C.deriveKey(pin, C.base64ToBytes(env.salt), C.ITERATIONS);
      const dt = Boolean(repo && tok && !sha);
      await S.saveEncryptedVault(env, dt);
      await S.saveSyncMeta({ lastRemoteSha: sha, dirty: dt, lastSyncedAt: sha ? Date.now() : 0 });

      st.v = v;
      st.key = key;
      st.s = env.salt;
      setFxPref(st.v.settings.soundHaptics !== false);
      ['setupPin', 'setupPinConfirm', 'setupToken'].forEach((i) => ($(i).value = ''));
      C.clearKeyCache();
      await touchSession(true);
      SFX.ok();
      showApp();

      if (repo && tok) {
        S.syncNow();
        toast(sha ? 'تم فك تشفير وربط خزنتك' : 'تم إنشاء الخزنة وجاري رفعها');
      } else {
        setSync('offline', 'وضع محلي (محفوظ بالجهاز)');
        toast('تم إنشاء الخزنة المحلية');
      }
    } catch (e) {
      fl((e && e.message) || 'تعذر إعداد الخزنة');
    } finally {
      b.disabled = false;
      b.textContent = orig;
    }
  }

  async function unlock(raw) {
    const pin = String(raw || '');
    if (!pin || st.unlocking) return;
    st.unlocking = true;
    sh('lockError', 0);
    try {
      const env = await S.getEncryptedVault();
      if (!env) {
        st.unlocking = false;
        return showSetup();
      }
      const d = await C.decryptVault(env, pin);
      st.v = d.vault;
      st.key = d.key;
      st.s = d.salt;
      st.pb = '';
      st.unlocking = false;
      $('pinPassInput').value = '';
      C.clearKeyCache();
      setFxPref(st.v.settings && st.v.settings.soundHaptics !== false);
      await touchSession(true);
      SFX.ok();
      showApp();
      const c = await S.getSyncConfig();
      if (c.repo && c.token) S.syncNow();
      else setSync('offline', 'وضع محلي (محفوظ بالجهاز)');
    } catch (e) {
      SFX.err();
      $('lockError').textContent = (e && e.message) || 'الرقم السري غير صحيح';
      sh('lockError', 1);
      const dots = $('pinDots');
      const card = document.querySelector('.lock-card');
      dots.classList.remove('shake');
      card.classList.remove('shake');
      void dots.offsetWidth;
      dots.classList.add('shake');
      clearTimeout(st.errT);
      st.errT = setTimeout(() => {
        st.pb = '';
        st.unlocking = false;
        rDots();
      }, 450);
    }
  }

  /* Rendering */
  const rPills = () => {
    const all = items();
    const un = all.filter((i) => !i.archived);
    const p = (f, l, n) => bt(`pill ${st.f === f ? 'active' : ''}`, `${l} <span class="pill-count">${n}</span>`, `data-filter="${esc(f)}"`);
    $('pillsBar').innerHTML = [
      p('all', 'الكل', un.length),
      ...cols().map((c) => p(c.id, `${esc(c.icon)} ${esc(c.name)}`, un.filter((i) => i.collectionId === c.id).length)),
      p('archive', '📦 الأرشيف', all.length - un.length),
      bt('pill pill-add', '+ قسم جديد', 'data-action="new-col"')
    ].join('');
  };
  const mQ = (it, q) => {
    if (!q) return 1;
    const d = it.data || {};
    return [it.title, (it.tags || []).join(' '), d.service, d.label, d.envName, d.note, d.url, d.description, d.content, d.name, d.raw]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q);
  };
  const flt = () => {
    const q = st.q.trim().toLowerCase();
    let l = items();
    if (st.f === 'archive') l = l.filter((i) => i.archived);
    else {
      if (!st.ia) l = l.filter((i) => !i.archived);
      if (st.f !== 'all') l = l.filter((i) => i.collectionId === st.f);
    }
    return (q ? l.filter((i) => mQ(i, q)) : l).sort(
      (a, b) => Boolean(b.pinned) - Boolean(a.pinned) || (+b.updatedAt || 0) - (+a.updatedAt || 0)
    );
  };

  function cHtml(it) {
    const d = it.data || {};
    const col = gCol(it.collectionId);
    const tpl = it.template || (col ? col.template : 'note');
    const id = esc(it.id);
    const da = `data-id="${id}"`;
    const tg = (it.tags || []).length ? `<div class="tags-row">${it.tags.map((t) => `<span class="tag">#${esc(t)}</span>`).join('')}</div>` : '';
    const ic = (a, ti, em, cl = '') => bt(`mini-ico ${cl}`, em, `data-act="${a}" ${da} title="${ti}"`);
    const tl = `<div class="card-tools">${ic('pin', it.pinned ? 'إلغاء التثبيت' : 'تثبيت', '📌', it.pinned ? 'active' : '')}${ic('archive', it.archived ? 'استرجاع' : 'أرشفة', it.archived ? '↩️' : '📦')}${ic('edit', 'تعديل', '✏️')}${ic('delete', 'حذف', '🗑️')}</div>`;
    let bd = '';
    let ac = '';
    let ti = it.title || d.service || d.name || (tpl === 'note' ? 'ملاحظة' : 'عنصر');
    let mt = '';
    if (tpl === 'api_key') {
      const rv = st.rv.has(it.id);
      ti = it.title || d.service || 'مفتاح API';
      mt = (d.label ? `<span class="badge b-am">${esc(d.label)}</span>` : '') + (d.envName ? `<span class="badge ltr">${esc(d.envName)}</span>` : '');
      bd = `<div class="secret-row"><span class="secret-val ${rv ? 'revealed' : ''}">${esc(rv ? d.key || '' : mKey(d.key))}</span>${ic('toggle-eye', rv ? 'إخفاء' : 'إظهار', rv ? '🙈' : '👁')}${bt('btn bp bsm', 'نسخ', `data-act="copy-key" ${da}`)}</div>${d.note ? `<p class="card-desc">${esc(d.note)}</p>` : ''}`;
      ac = d.envName ? bt('btn bs bsm', `نسخ <span class="ltr">${esc(d.envName)}=•••</span>`, `data-act="copy-env" ${da}`) : '';
    } else if (tpl === 'link') {
      const u = sUrl(d.url);
      bd = `<div class="url-text">${esc(d.url || '')}</div>${d.description ? `<p class="card-desc clamp-3">${esc(d.description)}</p>` : ''}`;
      ac = `${u ? `<a class="btn bp bsm" href="${esc(u)}" target="_blank" rel="noopener noreferrer">فتح ↗</a>` : ''}${bt('btn bs bsm', 'نسخ الرابط', `data-act="copy-url" ${da}`)}`;
    } else if (tpl === 'prompt') {
      const vs = xVars(d.content);
      mt = vs.length ? `<span class="badge b-am">${vs.length} متغيرات</span>` : '';
      bd = `<p class="card-desc clamp-3">${esc(d.content || '')}</p>`;
      ac = bt('btn bs bsm', 'نسخ كامل', `data-act="copy-content" ${da}`) + (vs.length ? bt('btn bp bsm', 'تعبئة ونسخ ⚡', `data-act="fill-vars" ${da}`) : '');
    } else if (tpl === 'skill') {
      ti = d.name || it.title || 'skill';
      mt = d.status === 'ready' ? '<span class="badge b-ok">✅ جاهز</span>' : '<span class="badge b-wn">⚠️ مسودة</span>';
      bd = `<p class="card-desc clamp-3">${esc(d.description || 'بدون وصف')}</p>`;
      ac = bt('btn bs bsm', 'نسخ كامل', `data-act="copy-skill" ${da}`) + bt('btn bp bsm', 'تحميل .md ⬇', `data-act="download-skill" ${da}`);
    } else {
      const ns = (it.tags || []).includes(SK_TAG) || Boolean(d.skillIssue);
      if (ns) mt = '<span class="badge b-wn">⚠️ قريب من Skill</span>';
      bd = `<p class="card-desc clamp-3" dir="auto">${esc(d.content || '')}</p>${ns && d.skillIssue ? `<div class="sk-err">${esc(d.skillIssue)}</div>` : ''}`;
      ac = bt('btn bs bsm', 'نسخ النص', `data-act="copy-content" ${da}`) + (ns ? bt('btn bp bsm', 'تعديل ونقل إلى Skills ⚡', `data-act="promote-skill" ${da}`) : '');
    }
    const cb = st.f === 'all' || st.f === 'archive' ? `<span class="badge">${esc(col ? col.icon + ' ' + col.name : tpl)}</span>` : '';
    return `<article class="card ${it.pinned ? 'pinned' : ''}"><div class="card-head"><div class="card-title-wrap"><h3 class="card-title ${tpl === 'skill' ? 'ltr' : ''}">${it.pinned ? '📌 ' : ''}${esc(ti)}</h3><div class="card-meta">${cb}${mt}${it.archived ? '<span class="badge">مؤرشف</span>' : ''}</div></div>${tl}</div>${bd}${tg}${ac ? `<div class="card-actions">${ac}</div>` : ''}</article>`;
  }

  const rCards = () => {
    const l = flt();
    const g = $('cardsGrid');
    if (!l.length) {
      g.innerHTML = `<div class="empty-state"><div class="big-ico">🗂️</div><p>${st.q ? 'لا توجد نتائج مطابقة.' : 'لا توجد عناصر بعد.'}</p>${bt('btn bp bsm', '+ إضافة عنصر', 'id="emptyAddBtn"')}</div>`;
      $('emptyAddBtn').onclick = () => openItem();
      return;
    }
    g.innerHTML = l.map(cHtml).join('');
  };
  const rAll = () => {
    rPills();
    rCards();
  };

  /* Item Modal & Skill Validator */
  const popCols = () => {
    const s = $('itemCollection');
    s.innerHTML = cols().map((c) => `<option value="${esc(c.id)}" data-tpl="${esc(c.template)}">${esc(c.icon)} ${esc(c.name)}</option>`).join('');
    return s;
  };
  const cTpl = () => {
    const s = $('itemCollection');
    const o = s.options[s.selectedIndex];
    return o ? ga(o, 'data-tpl') : 'note';
  };
  const skRaw = () =>
    st.sm === 'raw'
      ? $('fSkillRaw')
        ? $('fSkillRaw').value
        : ''
      : V.buildStructured({
          name: $('fSkillName') ? $('fSkillName').value : '',
          description: $('fSkillDesc') ? $('fSkillDesc').value : '',
          body: $('fSkillBody') ? $('fSkillBody').value : ''
        });
  const chkSk = () => {
    const r = V.validate(skRaw());
    const el = $('skillValList');
    if (el) {
      el.innerHTML = r.checks
        .map((c) => `<li class="val-item ${c.passed ? 'pass' : 'fail'}"><span>${c.passed ? '✅' : '❌'}</span><span><strong>${esc(c.label)}</strong>${!c.passed && c.reason ? ': ' + esc(c.reason) : ''}</span></li>`)
        .join('');
    }
    if ($('saveSkillReadyBtn')) $('saveSkillReadyBtn').disabled = !r.valid;
    return r;
  };

  function rFields(tpl, d = {}) {
    const w = $('itemFormFields');
    const f = $('itemModalFoot');
    if (tpl === 'api_key') {
      w.innerHTML = `<div class="row-2">${fld('fService', 'اسم الخدمة *', d.service, 'Google Gemini')}${fld('fLabel', 'التسمية', d.label, 'مجاني / مدفوع')}</div>${fld('fKey', 'المفتاح *', d.key, 'AIzaSy... / sk-...', 1)}<div class="row-2">${fld('fEnvName', 'متغير البيئة', d.envName, 'GEMINI_API_KEY', 1)}${fld('fNote', 'ملاحظة', d.note, 'الحد المجاني')}</div>`;
    } else if (tpl === 'link') {
      w.innerHTML = fld('fUrl', 'الرابط *', d.url, 'example.com', 1) + fld('fLinkTitle', 'اسم الموقع *', d.title, 'اسم الموقع') + taf('fLinkDesc', 'وصف مختصر', d.description, 'وصف...', 2);
    } else if (tpl === 'prompt') {
      w.innerHTML = fld('fPromptTitle', 'العنوان *', d.title, 'مراجعة كود') + taf('fPromptBody', 'نص البرومبت * ({{متغير}})', d.content, 'اكتب البرومبت...', 6) + '<small id="pVH" class="hint"></small>';
      const u = () => {
        const v = xVars($('fPromptBody').value);
        $('pVH').textContent = v.length ? 'المتغيرات: ' + v.join('، ') : '';
      };
      $('fPromptBody').oninput = u;
      u();
    } else if (tpl === 'skill') {
      const rv = d.raw || '';
      const p = rv ? V.validate(rv).parsed : {};
      w.innerHTML = `<div class="mode-tabs">${bt(`mode-tab ${st.sm === 'structured' ? 'active' : ''}`, 'المنظّم', 'data-sm="structured"')}${bt(`mode-tab ${st.sm === 'raw' ? 'active' : ''}`, 'المباشر / .md', 'data-sm="raw"')}</div><div id="skS" class="${st.sm === 'structured' ? '' : 'hidden'}">${fld('fSkillName', 'name (kebab-case) *', d.name || p.name || '', 'code-review', 1)}${fld('fSkillDesc', 'description *', d.description || p.description || '', 'وصف المهارة')}${taf('fSkillBody', 'تعليمات Markdown *', d.body || p.body || '', '# Instructions', 6)}</div><div id="skR" class="${st.sm === 'raw' ? '' : 'hidden'}">${bt('btn bs bsm', '📂 استيراد .md', 'id="impSk" style="margin-bottom:8px"')}${taf('fSkillRaw', 'محتوى Skill (UTF-8/LF)', rv, '---\nname: my-skill\ndescription: "desc"\n---\n\n# Body', 9, 'ltr', 'ltr')}</div><div class="val-panel"><div class="val-head"><span>فحص YAML المباشر</span>${bt('btn bs bsm', '✨ إصلاح تلقائي', 'id="fixSk"')}</div><ul id="skillValList" class="val-list"></ul></div>`;
      w.querySelectorAll('[data-sm]').forEach((t) => {
        t.onclick = () => {
          const nx = ga(t, 'data-sm');
          if (nx === st.sm) return;
          if (nx === 'raw') $('fSkillRaw').value = skRaw();
          else {
            const pp = V.validate($('fSkillRaw').value).parsed;
            $('fSkillName').value = pp.name || '';
            $('fSkillDesc').value = pp.description || '';
            $('fSkillBody').value = pp.body || '';
          }
          st.sm = nx;
          w.querySelectorAll('[data-sm]').forEach((b) => b.classList.toggle('active', ga(b, 'data-sm') === nx));
          sh('skS', nx === 'structured');
          sh('skR', nx === 'raw');
          chkSk();
        };
      });
      ['fSkillName', 'fSkillDesc', 'fSkillBody', 'fSkillRaw'].forEach((i) => ($(i).oninput = chkSk));
      $('impSk').onclick = () => pk('skillFileInput');
      $('fixSk').onclick = () => {
        const fx = V.autoFix(skRaw(), st.sf);
        if (st.sm === 'raw') $('fSkillRaw').value = fx;
        else {
          const pp = V.validate(fx).parsed;
          $('fSkillName').value = pp.name;
          $('fSkillDesc').value = pp.description;
          $('fSkillBody').value = pp.body;
          $('fSkillRaw').value = fx;
        }
        chkSk();
        SFX.ok();
        toast('تم الإصلاح التلقائي ✨');
      };
    } else {
      w.innerHTML = fld('fNoteTitle', 'عنوان (اختياري)', d.title, 'عنوان الملاحظة') + taf('fNoteBody', 'النص *', d.content, 'اكتب ملاحظتك...', 6);
    }

    if (tpl === 'skill') {
      f.innerHTML = bt('btn bg', 'إلغاء', 'data-close="itemModal"') + bt('btn bs', 'حفظ كمسودة', 'id="saveDr"') + bt('btn bp', 'حفظ كـ Skill جاهز', 'id="saveSkillReadyBtn" disabled');
      $('saveDr').onclick = () => saveItem('draft');
      $('saveSkillReadyBtn').onclick = () => saveItem('ready');
      chkSk();
    } else {
      f.innerHTML = bt('btn bg', 'إلغاء', 'data-close="itemModal"') + bt('btn bp', 'حفظ', 'id="saveIt"');
      $('saveIt').onclick = () => saveItem();
    }
  }

  function openItem(it = null) {
    st.ed = it ? it.id : null;
    st.sf = '';
    $('itemModalTitle').textContent = it ? 'تعديل العنصر' : 'إضافة عنصر جديد';
    sh('smartBox', !it);
    $('smartInput').value = '';
    sh('smartHint', 0);
    $('itemTags').value = it ? (it.tags || []).join(', ') : '';
    const s = popCols();
    const def = it ? it.collectionId : st.f !== 'all' && st.f !== 'archive' ? st.f : (cols()[0] || {}).id;
    if (def && cols().some((c) => c.id === def)) s.value = def;
    const tpl = it ? it.template : cTpl();
    st.sm = it && tpl === 'skill' && it.data && it.data.raw ? 'raw' : 'structured';
    rFields(tpl, it ? { ...(it.data || {}), title: it.title } : {});
    sh('itemModal', 1);
  }

  const pCol = (t) => {
    const c = cols().find((x) => x.template === t);
    if (c) $('itemCollection').value = c.id;
  };

  function smart(text) {
    const raw = String(text || '');
    const t = raw.replace(/^\uFEFF/, '').trim();
    if (!t) return;
    const sH = (m) => {
      $('smartHint').textContent = m;
      sh('smartHint', 1);
    };
    if (t.startsWith('---') && /(^|\n)\s*(name|description)\s*:/i.test(t)) {
      pCol('skill');
      st.sm = 'raw';
      rFields('skill', { raw: raw.replace(/^\uFEFF/, '') });
      return sH('✨ تم اكتشاف Skill وتشغيل الفاحص.');
    }
    const em = t.match(/^([A-Z][A-Z0-9_]{1,40})\s*=\s*(\S+)$/);
    const ck = em ? em[2] : t.split(/\s+/)[0];
    const kp = KP.find((p) => p[0].test(ck));
    if (kp) {
      pCol('api_key');
      rFields('api_key', { service: kp[1], key: ck, envName: em ? em[1] : kp[2] });
      return sH(`🔑 تم اكتشاف مفتاح API (${kp[1]}).`);
    }
    if (!/\s/.test(t) && /^(https?:\/\/|www\.)/i.test(t)) {
      const u = sUrl(t);
      let ho = '';
      try { ho = new URL(u).hostname.replace(/^www\./, ''); } catch {}
      pCol('link');
      rFields('link', { url: u, title: ho });
      return sH('🌐 تم اكتشاف رابط موقع.');
    }
    if (xVars(t).length) {
      pCol('prompt');
      rFields('prompt', { content: raw });
      sH('✨ تم اكتشاف برومبت بمتغيرات.');
    }
  }

  /* Auto-Classify & Smart File Import */
  function classifyFileText(raw, fn = '') {
    const c = String(raw || '').replace(/^\uFEFF/, '');
    const b = String(fn || '').replace(EXT_RE, '').trim() || 'ملف-نصي';
    const md = MD_RE.test(fn || '');
    const lf = c.replace(/\r\n?/g, '\n');
    const lns = lf.split('\n');
    const ne = lns.map((l) => l.trim()).filter(Boolean);
    const t15 = lns.slice(0, 15).join('\n');
    const v = V.validate(c);
    if (v.valid) {
      return {
        tpl: 'skill',
        title: v.parsed.name,
        tags: [],
        data: { name: v.parsed.name, description: v.parsed.description, raw: lf, status: 'ready' },
        dest: 'Skills (جاهز ✅)'
      };
    }
    if (
      (ne[0] || '') === '---' ||
      /(^|\n)\s*(name|description)\s*:/i.test(t15) ||
      (md && /^---\s*$/m.test(t15) && /(^|\n)\s*[A-Za-z0-9_-]+\s*:/m.test(t15))
    ) {
      return {
        tpl: 'note',
        title: b,
        tags: [SK_TAG],
        data: { content: c, skillIssue: v.checks.filter((x) => !x.passed).map((x) => x.reason || x.label).join(' • '), fileName: b },
        dest: 'الملاحظات (قريب من Skill ويحتاج تعديل)'
      };
    }
    if (ne.length > 0 && ne.length < 5) {
      const eRe = /^(?:export\s+)?([A-Z][A-Z0-9_]{1,40})\s*=\s*["']?([^\s"']+)["']?$/;
      let fb = null;
      for (let i = 0; i < ne.length; i++) {
        const em = ne[i].match(eRe);
        const ck = em ? em[2] : ne[i];
        const kp = KP.find((p) => p[0].test(ck));
        const ot = ne.filter((_, j) => j !== i).join(' | ');
        if (kp) {
          return {
            tpl: 'api_key',
            title: kp[1],
            tags: [],
            data: { service: kp[1], label: '', key: ck, envName: em ? em[1] : kp[2], note: ot },
            dest: 'مفاتيح API'
          };
        }
        if (!fb && ne.length <= 2 && em && em[1].length > 2 && em[2].length >= 8) {
          fb = {
            tpl: 'api_key',
            title: b || em[1],
            tags: [],
            data: { service: b || em[1], label: '', key: em[2], envName: em[1], note: ot },
            dest: 'مفاتيح API'
          };
        }
      }
      if (fb) return fb;
    }
    if (ne.length > 0 && ne.length <= 3 && !/\s/.test(ne[0]) && /^(https?:\/\/|www\.)/i.test(ne[0])) {
      const u = sUrl(ne[0]);
      if (u) {
        return {
          tpl: 'link',
          title: b || new URL(u).hostname.replace(/^www\./, ''),
          tags: [],
          data: { url: u, description: ne.slice(1).join('\n') },
          dest: 'المواقع'
        };
      }
    }
    if (xVars(c).length || /^(system|user|assistant|role|prompt|act as|you are an? |أنت خبير|تصرف كـ|البرومبت)\s*[:：]?/im.test(lns.slice(0, 10).join('\n'))) {
      return { tpl: 'prompt', title: b, tags: [], data: { content: c }, dest: 'البرومبتات' };
    }
    return { tpl: 'note', title: b, tags: [], data: { content: c }, dest: 'الملاحظات' };
  }
  window.VaultClassify = classifyFileText;

  async function importFiles(fl) {
    if (!st.v || !fl || !fl.length) return;
    const ad = [];
    const rj = [];
    const now = Date.now();
    for (const f of Array.from(fl)) {
      const n = f.name || 'file';
      if (!EXT_RE.test(n)) { rj.push(`رُفض "${n}": يُسمح بـ .md/.markdown/.txt فقط`); continue; }
      if (f.size > MAX_FB) { rj.push(`رُفض "${n}": يتجاوز 512 KB`); continue; }
      let t = '';
      try { t = await f.text(); } catch { rj.push(`تعذر قراءة "${n}"`); continue; }
      if (/\x00/.test(t)) { rj.push(`رُفض "${n}": ملف ثنائي غير مدعوم`); continue; }
      const r = classifyFileText(t, n);
      const co = cols().find((x) => x.template === r.tpl) || cols()[0];
      st.v.items.push({
        id: S.generateUUID(),
        collectionId: co.id,
        template: r.tpl,
        title: r.title,
        pinned: false,
        archived: false,
        deleted: false,
        tags: r.tags,
        data: r.data,
        createdAt: now,
        updatedAt: now
      });
      ad.push({ n, d: r.dest });
    }
    if (ad.length) {
      SFX.ok();
      rAll();
      await persist();
    } else if (rj.length) {
      SFX.err();
    }
    const ex = rj.length ? ` (ورُفض ${rj.length})` : '';
    if (ad.length === 1) toast(`أُضيف "${ad[0].n}" إلى ${ad[0].d}${ex}`, 3800);
    else if (ad.length > 1) toast(`تم فرز وإضافة ${ad.length} ملفات${ex}`, 3600);
    else if (rj.length) toast(rj.length === 1 ? rj[0] : `رُفض ${rj.length} ملفات غير مدعومة (.md/.markdown/.txt فقط)`, 4000);
  }

  function openPromoteSkill(it) {
    st.ed = it.id;
    st.sf = it.title || (it.data && it.data.fileName) || '';
    $('itemModalTitle').textContent = 'تعديل ونقل إلى Skills';
    sh('smartBox', 0);
    $('smartInput').value = '';
    sh('smartHint', 0);
    popCols();
    pCol('skill');
    $('itemTags').value = (it.tags || []).filter((t) => t !== SK_TAG).join(', ');
    st.sm = 'raw';
    rFields('skill', { raw: (it.data && it.data.content) || '' });
    sh('itemModal', 1);
  }

  async function saveItem(ss = null) {
    const cid = $('itemCollection').value;
    const tpl = cTpl();
    const now = Date.now();
    let tags = pTags($('itemTags').value);
    let title = '';
    let data = {};
    if (tpl === 'api_key') {
      const s = $('fService').value.trim();
      const k = $('fKey').value.trim();
      if (!s || !k) return toast('أدخل الخدمة والمفتاح');
      title = s;
      data = { service: s, label: $('fLabel').value.trim(), key: k, envName: $('fEnvName').value.trim(), note: $('fNote').value.trim() };
    } else if (tpl === 'link') {
      const u = sUrl($('fUrl').value);
      if (!u) return toast('أدخل رابطاً صالحاً');
      title = $('fLinkTitle').value.trim() || new URL(u).hostname.replace(/^www\./, '');
      data = { url: u, description: $('fLinkDesc').value.trim() };
    } else if (tpl === 'prompt') {
      title = $('fPromptTitle').value.trim() || 'برومبت';
      const c = $('fPromptBody').value.trim();
      if (!c) return toast('أدخل نص البرومبت');
      data = { content: c };
    } else if (tpl === 'skill') {
      const raw = skRaw().replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
      const v = V.validate(raw);
      if (ss === 'ready' && !v.valid) return toast('أصلح الأخطاء أولاً');
      if (ss === 'ready' && v.valid) tags = tags.filter((t) => t !== SK_TAG);
      title = v.parsed.name || ($('fSkillName') ? $('fSkillName').value.trim() : '') || 'skill-draft';
      data = { name: title, description: v.parsed.description || ($('fSkillDesc') ? $('fSkillDesc').value.trim() : ''), raw, status: ss === 'ready' && v.valid ? 'ready' : 'draft' };
    } else {
      title = $('fNoteTitle').value.trim();
      const c = $('fNoteBody').value.trim();
      if (!c && !title) return toast('اكتب نصاً');
      data = { content: c };
    }
    if (st.ed) {
      const i = st.v.items.findIndex((x) => x.id === st.ed);
      if (i !== -1) st.v.items[i] = { ...st.v.items[i], collectionId: cid, template: tpl, title, tags, data, updatedAt: now };
    } else {
      st.v.items.push({ id: S.generateUUID(), collectionId: cid, template: tpl, title, pinned: false, archived: false, deleted: false, tags, data, createdAt: now, updatedAt: now });
    }
    sh('itemModal', 0);
    rAll();
    SFX.ok();
    await persist();
    toast(st.ed ? 'تم التحديث' : 'تمت الإضافة');
  }

  function openVar(it) {
    const vs = xVars(it.data.content);
    $('varModalTitle').textContent = it.title || 'تعبئة البرومبت';
    $('varFields').innerHTML = vs.map((n, i) => fld(`vI${i}`, n, '', n)).join('');
    const u = () => {
      let o = it.data.content;
      vs.forEach((n, i) => {
        o = o.replace(new RegExp(`\\{\\{\\s*${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\}\\}`, 'g'), $(`vI${i}`).value || `{{${n}}}`);
      });
      $('varPreview').textContent = o;
    };
    vs.forEach((_, i) => ($(`vI${i}`).oninput = u));
    u();
    sh('varModal', 1);
  }

  const dl = (b, n, m) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([b], { type: m }));
    a.download = n;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };

  async function cAct(a, id) {
    const it = st.v.items.find((x) => x.id === id && !x.deleted);
    if (!it) return;
    const d = it.data || {};
    if (a === 'toggle-eye') { st.rv.has(id) ? st.rv.delete(id) : st.rv.add(id); rCards(); }
    else if (a === 'copy-key') await copy(d.key || '', 'تم نسخ المفتاح (سيُمسح تلقائياً)', 1);
    else if (a === 'copy-env') await copy(`${d.envName}=${d.key || ''}`, `تم نسخ ${d.envName}=...`, 1);
    else if (a === 'copy-url') await copy(d.url || '', 'تم نسخ الرابط');
    else if (a === 'copy-content') await copy(d.content || '', 'تم النسخ');
    else if (a === 'copy-skill') await copy((d.raw || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), 'تم نسخ Skill');
    else if (a === 'download-skill') {
      const fn = V.toKebabName(d.name || it.title || 'skill');
      dl(V.toExportBytes(d.raw || ''), `${fn}.md`, 'text/markdown;charset=utf-8');
      SFX.ok();
      toast(`تم تحميل ${fn}.md`);
    } else if (a === 'fill-vars') openVar(it);
    else if (a === 'promote-skill') openPromoteSkill(it);
    else if (a === 'pin') { it.pinned = !it.pinned; it.updatedAt = Date.now(); rAll(); await persist(); toast(it.pinned ? 'تم التثبيت' : 'تم إلغاء التثبيت'); }
    else if (a === 'archive') { it.archived = !it.archived; it.updatedAt = Date.now(); rAll(); await persist(); toast(it.archived ? 'نُقل للأرشيف' : 'تم الاسترجاع'); }
    else if (a === 'edit') openItem(it);
    else if (a === 'delete') {
      if (!confirm('حذف العنصر؟')) return;
      it.deleted = true;
      it.updatedAt = Date.now();
      rAll();
      await persist();
      toast('تم الحذف');
    }
  }

  /* Command Palette */
  const rPal = () => {
    const q = $('paletteInput').value.trim().toLowerCase();
    const l = items().filter((i) => mQ(i, q)).slice(0, 20);
    st.pal = l;
    st.pi = Math.min(st.pi, Math.max(0, l.length - 1));
    $('paletteList').innerHTML = l.length
      ? l.map((it, i) => {
          const c = gCol(it.collectionId);
          const a = it.template === 'link' ? 'فتح ↗' : it.template === 'prompt' && xVars(it.data.content).length ? 'تعبئة' : 'نسخ';
          return bt(`pal-item ${i === st.pi ? 'selected' : ''}`, `<div><div class="pal-title">${esc(c ? c.icon : '•')} ${esc(it.title || it.data.name || 'عنصر')}</div><div class="pal-sub">${esc(it.data.service || it.data.url || it.data.description || (it.tags || []).join(' '))}</div></div><span class="badge b-am">${a}</span>`, `data-pi="${i}"`);
        }).join('')
      : '<div class="pal-sub" style="padding:14px;text-align:center">لا توجد نتائج</div>';
  };
  const exPal = (it) => {
    if (!it) return;
    sh('paletteModal', 0);
    if (it.template === 'api_key') cAct('copy-key', it.id);
    else if (it.template === 'link') { const u = sUrl(it.data.url); if (u) window.open(u, '_blank', 'noopener,noreferrer'); }
    else if (it.template === 'prompt' && xVars(it.data.content).length) openVar(it);
    else if (it.template === 'skill') cAct('copy-skill', it.id);
    else cAct('copy-content', it.id);
  };
  const openPal = () => {
    st.pi = 0;
    $('paletteInput').value = '';
    rPal();
    sh('paletteModal', 1);
    $('paletteInput').focus();
  };

  /* Settings & Encrypted Backup */
  async function openSet() {
    const c = await S.getSyncConfig();
    const m = await S.getSyncMeta();
    $('setSessionMins').value = String(getSessionMinutes());
    $('setClipClear').value = st.v.settings.clearClipboardSeconds ?? 60;
    $('setSoundHaptics').checked = st.v.settings.soundHaptics !== false;
    $('setRepo').value = c.repo || '';
    $('setToken').value = c.token || '';
    $('lastSyncInfo').textContent = m.lastSyncedAt ? 'آخر مزامنة: ' + new Date(m.lastSyncedAt).toLocaleString('ar-JO') : 'لم تتم المزامنة بعد.';
    sh('settingsModal', 1);
  }
  async function saveSet() {
    const rawMins = Number($('setSessionMins').value);
    const sm = VALID_SESS_MINS.includes(rawMins) ? rawMins : 15;
    const cc = Math.max(0, +$('setClipClear').value || 0);
    const fx = $('setSoundHaptics').checked;
    const repo = $('setRepo').value.trim();
    const tok = $('setToken').value.trim();
    if ((repo && !tok) || (!repo && tok)) return toast('أدخل المستودع و PAT معاً');
    st.v.settings = { sessionMinutes: sm, autoLockMinutes: sm, clearClipboardSeconds: cc, soundHaptics: fx, updatedAt: Date.now() };
    setFxPref(fx);
    await S.saveSyncConfig({ repo, token: tok });
    await persist();
    await touchSession(true);
    sh('settingsModal', 0);
    SFX.ok();
    toast('تم الحفظ');
    if (repo && tok) S.syncNow();
  }
  async function impBak(f) {
    let env;
    try { env = JSON.parse(await f.text()); } catch { return toast('ملف JSON غير صالح'); }
    if (!st.v) {
      const p = prompt('الرقم السري للملف المشفّر:');
      if (!p) return;
      try {
        const d = await C.decryptVault(env, p);
        await S.saveEncryptedVault(env, false);
        st.v = d.vault;
        st.key = d.key;
        st.s = d.salt;
        C.clearKeyCache();
        setFxPref(st.v.settings && st.v.settings.soundHaptics !== false);
        await touchSession(true);
        SFX.ok();
        showApp();
        setSync('offline', 'وضع محلي (تم الاستيراد)');
        toast('تم الاستيراد');
      } catch (e) {
        SFX.err();
        toast((e && e.message) || 'الرقم غير صحيح');
      }
      return;
    }
    try {
      let d;
      try { d = await C.decryptVault(env, { key: st.key, salt: st.s }); }
      catch {
        const p = prompt('رقم سري مختلف — أدخله:');
        if (!p) return;
        d = await C.decryptVault(env, p);
      }
      st.v = S.mergeVaults(st.v, d.vault).merged;
      await persist();
      rAll();
      SFX.ok();
      toast('تم دمج النسخة');
    } catch (e) {
      SFX.err();
      toast((e && e.message) || 'تعذر فك التشفير');
    }
  }

  /* Boot & Event Bindings */
  async function boot() {
    const ks = [...'123456789', ['clear', 'مسح', 'key-fn'], '0', ['enter', '✓ فتح', 'key-ok']];
    $('keypad').innerHTML = ks.map((k) => (Array.isArray(k) ? bt(`key-btn ${k[2]}`, k[1], `data-k="${k[0]}"`) : bt('key-btn', k, `data-k="${k}"`))).join('');
    $('iconPicker').innerHTML = ICONS.map((ic, i) => bt(`ico-opt ${i ? '' : 'selected'}`, ic, `data-ic="${ic}"`)).join('');
    $('iconPicker').onclick = (e) => {
      const b = e.target.closest('[data-ic]');
      if (!b) return;
      $('colIcon').value = ga(b, 'data-ic');
      $('iconPicker').querySelectorAll('.ico-opt').forEach((x) => x.classList.toggle('selected', x === b));
    };

    // Fast tactile press + soft drop sound for app buttons
    document.body.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('.btn, .pill, .toggle-chip, .icon-btn, .fab');
      if (!el || el.disabled) return;
      flashTap(el);
      if (!el.closest('#keypad')) SFX.drop();
    }, { passive: true });

    // Instant pointerdown keypad (no 300ms delay) + Auto-Unlock at 6th digit
    $('keypad').addEventListener('pointerdown', (e) => {
      const b = e.target.closest('[data-k]');
      if (!b) return;
      e.preventDefault();
      flashTap(b);
      if (st.unlocking) return;
      const k = ga(b, 'data-k');
      if (k === 'clear') {
        SFX.back();
        st.pb = '';
        rDots();
      } else if (k === 'enter') {
        SFX.drop();
        unlock(st.pm ? $('pinPassInput').value : st.pb);
      } else if (st.pb.length < PIN_LEN) {
        SFX.drop();
        st.pb += k;
        rDots();
        if (st.pb.length === PIN_LEN) unlock(st.pb);
      }
    });

    $('setupForm').onsubmit = (e) => { e.preventDefault(); doSetup(0); };
    $('setupLocalBtn').onclick = () => doSetup(1);
    $('setupImportBtn').onclick = () => pk('backupFileInput');
    $('togglePassModeBtn').onclick = () => {
      st.pm = !st.pm;
      sh('pinPassInput', st.pm);
      sh('pinDots', !st.pm);
      sh('unlockBtn', st.pm);
      $('togglePassModeBtn').textContent = st.pm ? 'لوحة الأرقام' : 'لوحة المفاتيح النصية';
      if (st.pm) $('pinPassInput').focus();
    };
    $('unlockBtn').onclick = () => unlock($('pinPassInput').value);
    $('pinPassInput').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); unlock($('pinPassInput').value); } };

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && st.v) {
        e.preventDefault();
        return openPal();
      }
      if (e.key === 'Escape') return closeAll();
      if (!$('lockScreen').classList.contains('hidden') && !st.pm && !st.unlocking) {
        if (/^[0-9]$/.test(e.key) && st.pb.length < PIN_LEN) {
          SFX.drop();
          st.pb += e.key;
          rDots();
          if (st.pb.length === PIN_LEN) unlock(st.pb);
        } else if (e.key === 'Backspace') {
          SFX.back();
          st.pb = st.pb.slice(0, -1);
          rDots();
        } else if (e.key === 'Enter' && st.pb) {
          e.preventDefault();
          unlock(st.pb);
        }
      }
    });

    // Session persistence: NEVER lock on visibilitychange hidden; renew on interaction/return
    ['pointerdown', 'keydown', 'scroll'].forEach((ev) => {
      document.addEventListener(ev, () => {
        if (st.v) {
          if (Date.now() >= st.exp) lock('انتهت مدة الجلسة');
          else touchSession(false);
        }
      }, { passive: true });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && st.v) {
        if (Date.now() >= st.exp) lock('انتهت مدة الجلسة');
        else touchSession(false);
      }
    });

    $('lockBtn').onclick = () => lock('تم قفل الخزنة');
    $('syncRetryBtn').onclick = () => S.syncNow();
    $('settingsBtn').onclick = openSet;
    $('openPaletteBtn').onclick = openPal;
    $('searchInput').oninput = (e) => { st.q = e.target.value; sh('searchClearBtn', !!st.q); rCards(); };
    $('searchClearBtn').onclick = () => { st.q = ''; $('searchInput').value = ''; sh('searchClearBtn', 0); rCards(); };
    $('includeArchiveBtn').onclick = (e) => { st.ia = !st.ia; e.currentTarget.setAttribute('aria-pressed', String(st.ia)); rCards(); };
    $('pillsBar').onclick = (e) => {
      if (e.target.closest('[data-action="new-col"]')) { $('colName').value = ''; return sh('colModal', 1); }
      const p = e.target.closest('[data-filter]');
      if (p) { st.f = ga(p, 'data-filter'); rAll(); }
    };
    $('cardsGrid').onclick = (e) => {
      const b = e.target.closest('[data-act]');
      if (b) cAct(ga(b, 'data-act'), ga(b, 'data-id'));
    };
    $('fabAdd').onclick = () => openItem();
    $('itemCollection').onchange = () => { if (!st.ed) rFields(cTpl(), {}); };
    $('smartInput').oninput = (e) => smart(e.target.value);
    $('colForm').onsubmit = async (e) => {
      e.preventDefault();
      const n = $('colName').value.trim();
      if (!n) return;
      const id = 'col_' + S.generateUUID().slice(0, 8);
      const mo = cols().reduce((m, c) => Math.max(m, c.order || 0), 0);
      st.v.collections.push({ id, name: n, icon: $('colIcon').value.trim() || '📁', template: $('colTemplate').value, order: mo + 1, updatedAt: Date.now() });
      st.f = id;
      sh('colModal', 0);
      rAll();
      SFX.ok();
      await persist();
      toast(`تم إنشاء "${n}"`);
    };
    $('varForm').onsubmit = async (e) => {
      e.preventDefault();
      await copy($('varPreview').textContent, 'تم نسخ البرومبت الجاهز');
      sh('varModal', 0);
    };
    $('saveSettingsBtn').onclick = saveSet;
    $('manualSyncBtn').onclick = () => S.syncNow();
    $('exportBackupBtn').onclick = async () => {
      const e = await C.encryptVault(st.v, { key: st.key, salt: st.s }, st.s);
      dl(new TextEncoder().encode(JSON.stringify(e, null, 2)), 'vault.enc.json', 'application/json');
      SFX.ok();
      toast('تم تصدير vault.enc.json');
    };
    $('importBackupBtn').onclick = () => pk('backupFileInput');
    $('backupFileInput').onchange = (e) => { if (e.target.files && e.target.files[0]) impBak(e.target.files[0]); };
    $('importFileBtn').onclick = () => pk('smartFileInput');
    $('smartFileInput').onchange = (e) => importFiles(e.target.files);

    const hasF = (e) => Array.from((e.dataTransfer && e.dataTransfer.types) || []).includes('Files');
    window.addEventListener('dragenter', (e) => { if (!st.v || !hasF(e)) return; e.preventDefault(); st.dd++; sh('dropOverlay', 1); });
    window.addEventListener('dragover', (e) => { e.preventDefault(); if (st.v && hasF(e)) { e.dataTransfer.dropEffect = 'copy'; sh('dropOverlay', 1); } else if (e.dataTransfer) e.dataTransfer.dropEffect = 'none'; });
    window.addEventListener('dragleave', (e) => { if (!st.v) return; st.dd = Math.max(0, st.dd - 1); if (!st.dd) sh('dropOverlay', 0); });
    window.addEventListener('drop', (e) => { e.preventDefault(); st.dd = 0; sh('dropOverlay', 0); if (st.v && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) importFiles(e.dataTransfer.files); });

    $('skillFileInput').onchange = async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      st.sf = f.name.replace(/\.md$/i, '');
      if ($('fSkillRaw')) { $('fSkillRaw').value = await f.text(); chkSk(); }
      toast(`تم استيراد ${f.name}`);
    };
    $('resetDeviceBtn').onclick = async () => {
      if (!confirm('مسح البيانات المحلية؟')) return;
      await S.wipeLocalAll();
      location.reload();
    };
    $('paletteInput').oninput = () => { st.pi = 0; rPal(); };
    $('paletteInput').onkeydown = (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); st.pi = Math.min(st.pi + 1, Math.max(0, st.pal.length - 1)); rPal(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); st.pi = Math.max(0, st.pi - 1); rPal(); }
      else if (e.key === 'Enter' && st.pal[st.pi]) { e.preventDefault(); exPal(st.pal[st.pi]); }
    };
    $('paletteList').onclick = (e) => { const b = e.target.closest('[data-pi]'); if (b) exPal(st.pal[+ga(b, 'data-pi')]); };
    document.body.addEventListener('click', (e) => { const c = e.target.closest('[data-close]'); if (c) sh(ga(c, 'data-close'), 0); });

    S.initHooks({
      onStatus: setSync,
      onMerged: (v, s) => { st.v = v; if (s) st.s = s; rAll(); },
      getSession: () => ({ vault: st.v, key: st.key, salt: st.s })
    });
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

    if (await S.hasLocalVault()) {
      try {
        const sess = await S.loadSession();
        if (sess) {
          const env = await S.getEncryptedVault();
          if (env) {
            const d = await C.decryptVault(env, { key: sess.key, salt: sess.salt });
            st.v = d.vault;
            st.key = sess.key;
            st.s = sess.salt;
            setFxPref(st.v.settings && st.v.settings.soundHaptics !== false);
            await touchSession(true);
            showApp();
            const cfg = await S.getSyncConfig();
            if (cfg.repo && cfg.token) S.syncNow();
            else setSync('offline', 'وضع محلي (محفوظ بالجهاز)');
            return;
          }
        }
      } catch {
        await S.clearSession();
      }
      sh('lockScreen', 1);
      rDots();
    } else {
      showSetup();
    }
  }
  boot();
})();
