(() => {
 'use strict';
 // Paste your deployed Cloudflare Worker URL below to skip GitHub setup on new devices:
 // e.g. 'https://my-vault-worker.<subdomain>.workers.dev'
 const DEFAULT_WORKER_URL = 'https://my-vault-worker.edreesayoub06.workers.dev';

 const DB = 'PersonalVaultDB';
 const DB_VER = 2;
 const ST = 'kv';
 const SST = 'session';
 const SESS_KEY = 'pv_sess';
 const LOCK_KEY = 'pv_lockout';
 const FILE = 'vault.enc.json';
 const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
 const API_KEY_PREFIX_RE = /^(?:AIza|sk-ant-|sk-|gsk_|ghp_|github_pat_|xai-|AKIA)[A-Za-z0-9_-]{8,}/;

 let dbP = null;
 let deb = null;
 let busy = false;
 let queued = false;
 let onStatus = () => {};
 let onMerged = () => {};
 let onLockout = () => {};
 let getSess = () => ({ vault: null, key: null, authHash: null, pin: null, salt: null });

 function generateUUID() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
 }

 const createDefaultVault = () => ({
  schemaVersion: 1,
  settings: {
   sessionMinutes: 15,
   autoLockMinutes: 15,
   clearClipboardSeconds: 60,
   muteSounds: false,
   haptics: true,
   updatedAt: 0
  },
  collections: [
   { id: 'col_api', name: 'مفاتيح API', icon: '🔑', template: 'api_key', order: 1, updatedAt: 0 },
   { id: 'col_links', name: 'المواقع', icon: '🌐', template: 'link', order: 2, updatedAt: 0 },
   { id: 'col_prompts', name: 'البرومبتات', icon: '✨', template: 'prompt', order: 3, updatedAt: 0 },
   { id: 'col_skills', name: 'Skills', icon: '⚡', template: 'skill', order: 4, updatedAt: 0 },
   { id: 'col_notes', name: 'ملاحظات', icon: '📝', template: 'note', order: 5, updatedAt: 0 }
  ],
  items: []
 });

 const openDB = () =>
  dbP ||
  (dbP = new Promise((res, rej) => {
   const r = indexedDB.open(DB, DB_VER);
   r.onupgradeneeded = () => {
    const db = r.result;
    if (!db.objectStoreNames.contains(ST)) db.createObjectStore(ST);
    if (!db.objectStoreNames.contains(SST)) db.createObjectStore(SST);
   };
   r.onsuccess = () => {
    const db = r.result;
    db.onversionchange = () => { try { db.close(); } catch {} dbP = null; };
    db.onclose = () => { dbP = null; };
    res(db);
   };
   r.onerror = () => { dbP = null; rej(r.error || new Error('IndexedDB open failed')); };
   r.onblocked = () => { dbP = null; rej(new Error('IndexedDB open blocked')); };
  }));

 async function runTx(store, mode, fn) {
  const db = await openDB();
  return new Promise((res, rej) => {
   let tx;
   try {
    tx = db.transaction(store, mode);
   } catch (err) {
    dbP = null;
    rej(err || new Error('IndexedDB transaction failed'));
    return;
   }
   const s = tx.objectStore(store);
   const req = fn(s);
   tx.onabort = () => rej(tx.error || new Error('IndexedDB transaction aborted'));
   if (mode === 'readonly') {
    req.onsuccess = () => res(req.result ?? null);
    req.onerror = () => rej(req.error || new Error('IndexedDB read failed'));
   } else {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error || new Error('IndexedDB write failed'));
   }
  });
 }

 const kvGet = (k) => runTx(ST, 'readonly', (s) => s.get(k));
 const kvSet = (k, v) => runTx(ST, 'readwrite', (s) => s.put(v, k));

 async function wipeLocalAll() {
  await runTx(ST, 'readwrite', (s) => s.clear());
  try { await clearSession(); } catch {}
 }

 /* Session Store (AES-GCM CryptoKey + one-way authHash + expiresAt; NEVER plaintext PIN) */
 async function saveSession({ key, salt, authHash = '', expiresAt }) {
  if (!key || !salt || !expiresAt) return;
  const rawKeyB64 = await window.VaultCrypto.exportKeyB64(key);
  const rec = { key, rawKeyB64, salt, authHash: String(authHash || ''), expiresAt };
  try {
   await runTx(SST, 'readwrite', (s) => s.put(rec, 'active'));
  } catch {
   try {
    await runTx(SST, 'readwrite', (s) => s.put({ rawKeyB64, salt, authHash: rec.authHash, expiresAt }, 'active'));
   } catch {}
  }
  try {
   sessionStorage.setItem(SESS_KEY, JSON.stringify({ rawKeyB64, salt, authHash: rec.authHash, expiresAt }));
  } catch {}
 }

 async function clearSession() {
  try { await runTx(SST, 'readwrite', (s) => s.clear()); } catch {}
  try { sessionStorage.removeItem(SESS_KEY); } catch {}
 }

 async function loadSession() {
  let ssRec = null;
  try {
   const raw = sessionStorage.getItem(SESS_KEY);
   if (raw) ssRec = JSON.parse(raw);
  } catch {}
  let idbRec = null;
  try { idbRec = await runTx(SST, 'readonly', (s) => s.get('active')); } catch {}

  let rec = null;
  if (idbRec && ssRec) {
   rec = (Number(ssRec.expiresAt) || 0) > (Number(idbRec.expiresAt) || 0) ? ssRec : idbRec;
  } else {
   rec = idbRec || ssRec;
  }
  if (!rec || !rec.salt || !rec.expiresAt) return null;
  if (Date.now() >= Number(rec.expiresAt)) {
   await clearSession();
   return null;
  }
  let key = rec.key && rec.key.type === 'secret' ? rec.key : null;
  if (!key && rec.rawKeyB64) {
   try { key = await window.VaultCrypto.importKeyB64(rec.rawKeyB64); }
   catch { await clearSession(); return null; }
  }
  if (!key) { await clearSession(); return null; }
  return { key, salt: rec.salt, authHash: rec.authHash || '', expiresAt: Number(rec.expiresAt) };
 }

 /* Persisted Lockout / Ban State */
 function getLockoutState() {
  try {
   const raw = localStorage.getItem(LOCK_KEY);
   if (!raw) return { attempts: 0, lockedUntil: 0, banned: false };
   const p = JSON.parse(raw);
   return {
    attempts: Number(p.attempts) || 0,
    lockedUntil: Number(p.lockedUntil) || 0,
    banned: Boolean(p.banned)
   };
  } catch {
   return { attempts: 0, lockedUntil: 0, banned: false };
  }
 }
 function saveLockoutState(obj) {
  try { localStorage.setItem(LOCK_KEY, JSON.stringify(obj)); } catch {}
 }
 function clearLockoutState() {
  try { localStorage.removeItem(LOCK_KEY); } catch {}
 }

 const hasLocalVault = async () => Boolean(await kvGet('encrypted_vault'));
 const getEncryptedVault = () => kvGet('encrypted_vault');
 const getSyncConfig = async () =>
  (await kvGet('sync_config')) || { repo: '', token: '', workerUrl: '', localGeminiKey: '' };
 const saveSyncConfig = (c) =>
  kvSet('sync_config', {
   repo: String(c.repo || '').trim(),
   token: String(c.token || '').trim(),
   workerUrl: String(c.workerUrl || '').trim().replace(/\/+$/, ''),
   localGeminiKey: String(c.localGeminiKey || '').trim()
  });
 const getActiveWorkerUrl = (cfg) =>
  String((cfg && cfg.workerUrl) || DEFAULT_WORKER_URL || '').trim().replace(/\/+$/, '');
 const getSyncMeta = async () =>
  (await kvGet('sync_meta')) || { lastRemoteSha: null, dirty: false, lastSyncedAt: 0 };
 const saveSyncMeta = (m) => kvSet('sync_meta', m);

 async function saveEncryptedVault(env, markDirty = true) {
  await kvSet('encrypted_vault', env);
  if (markDirty) {
   const m = await getSyncMeta();
   m.dirty = true;
   await saveSyncMeta(m);
  }
 }

 /* Item-Level Merge with Tombstones */
 function mergeById(lArr, rArr) {
  const map = new Map();
  let chL = false;
  let chR = false;
  for (const x of lArr || []) if (x && x.id) map.set(x.id, x);
  const rIds = new Set();
  for (const x of rArr || []) {
   if (!x || !x.id) continue;
   rIds.add(x.id);
   const cur = map.get(x.id);
   if (!cur) { map.set(x.id, x); chL = true; continue; }
   const lt = +cur.updatedAt || 0;
   const rt = +x.updatedAt || 0;
   if (rt > lt || (rt === lt && x.deleted && !cur.deleted)) { map.set(x.id, x); chL = true; }
   else if (lt > rt || (rt === lt && cur.deleted && !x.deleted)) chR = true;
  }
  for (const x of lArr || []) if (x && x.id && !rIds.has(x.id)) chR = true;
  return { list: Array.from(map.values()), chL, chR };
 }

 function mergeVaults(l, r) {
  const lv = l || createDefaultVault();
  const rv = r || createDefaultVault();
  const it = mergeById(lv.items, rv.items);
  const co = mergeById(lv.collections, rv.collections);
  const ls = +(lv.settings && lv.settings.updatedAt) || 0;
  const rs = +(rv.settings && rv.settings.updatedAt) || 0;
  const settings = rs > ls ? { ...rv.settings } : { ...lv.settings };
  return {
   merged: {
    schemaVersion: Math.max(lv.schemaVersion || 1, rv.schemaVersion || 1),
    settings,
    collections: co.list.sort((a, b) => (a.order || 99) - (b.order || 99)),
    items: it.list
   },
   changedFromLocal: it.chL || co.chL || rs > ls,
   changedFromRemote: it.chR || co.chR || ls > rs
  };
 }

 /* Worker Proxy Endpoints */
 async function parseWorkerError(res) {
  let data = {};
  try { data = await res.json(); } catch {}
  if (data.error === 'PERMANENTLY_BANNED' || data.banned === true) {
   const st = { attempts: Number(data.attempts) || 16, lockedUntil: 0, banned: true };
   saveLockoutState(st);
   const err = new Error('تم حظر الوصول نهائياً لتجاوز 15 محاولة خاطئة');
   err.status = 403; err.banned = true; err.attempts = st.attempts;
   return err;
  }
  if (res.status === 403) {
   const err = new Error(data.message || 'رُفض الطلب من الخادم (403)');
   err.status = 403;
   return err;
  }
  if (res.status === 429 || data.error === 'LOCKED_OUT') {
   const retryAfter = Number(data.retryAfter) || 300;
   const lockedUntil = Number(data.lockedUntil) || Date.now() + retryAfter * 1000;
   const st = { attempts: Number(data.attempts) || 3, lockedUntil, banned: false };
   saveLockoutState(st);
   const err = new Error('تم القفل المؤقت لكثرة المحاولات الخاطئة');
   err.status = 429; err.lockedUntil = lockedUntil; err.attempts = st.attempts; err.retryAfter = retryAfter;
   return err;
  }
  if (res.status === 401 && data && data.error === 'INVALID_AUTH') {
   const attempts = Number(data.attempts) || 1;
   const maxAttempts = Number(data.maxAttempts) || 15;
   saveLockoutState({ attempts, lockedUntil: 0, banned: false });
   const err = new Error(`الرقم السري غير صحيح (المحاولة ${attempts} من ${maxAttempts})`);
   err.code = 'WRONG_PIN'; err.status = 401; err.attempts = attempts; err.maxAttempts = maxAttempts;
   return err;
  }
  if (res.status === 409 || res.status === 422) {
   const err = new Error('CONFLICT');
   err.status = 409;
   return err;
  }
  const err = new Error(
   data.message || (data.error ? `خطأ من الخادم (${res.status}: ${data.error})` : `خطأ من الخادم (${res.status})`)
  );
  err.status = res.status;
  if (data && data.error) err.code = data.error;
  return err;
 }

 async function fetchWorkerVault(workerUrl, authHash) {
  const res = await fetch(`${workerUrl}/vault?t=${Date.now()}`, {
   headers: { 'X-Vault-Auth': authHash },
   cache: 'no-store'
  });
  if (!res.ok) throw await parseWorkerError(res);
  clearLockoutState();
  return res.json();
 }

 async function pushWorkerVault(workerUrl, authHash, env, sha) {
  const res = await fetch(`${workerUrl}/vault`, {
   method: 'PUT',
   headers: { 'Content-Type': 'application/json', 'X-Vault-Auth': authHash },
   body: JSON.stringify({ envelope: env, sha: sha || null })
  });
  if (!res.ok) throw await parseWorkerError(res);
  clearLockoutState();
  const out = await res.json();
  return out.sha || sha;
 }

 /* Direct GitHub Fallback Endpoints */
 const ghHdr = (t) => ({
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${t}`,
  'X-GitHub-Api-Version': '2022-11-28'
 });
 const assertRepo = (r) => {
  if (!REPO_RE.test(r)) throw new Error('صيغة المستودع: username/repo-name');
 };

 async function fetchRemoteEnvelope(repo, token) {
  assertRepo(repo);
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${FILE}?t=${Date.now()}`, {
   headers: ghHdr(token), cache: 'no-store'
  });
  if (res.status === 401 || res.status === 403) throw new Error('رمز GitHub غير صالح أو تنقصه صلاحية Contents');
  if (res.status === 404) {
   const rr = await fetch(`https://api.github.com/repos/${repo}`, { headers: ghHdr(token), cache: 'no-store' });
   if (!rr.ok) throw new Error('تعذر الوصول للمستودع — تحقق من الاسم و PAT');
   return { exists: false, sha: null, envelope: null };
  }
  if (!res.ok) throw new Error(`خطأ GitHub (${res.status})`);
  const d = await res.json();
  let raw = '';
  if (d.content) raw = window.VaultCrypto.base64ToUtf8(d.content);
  else if (d.sha) {
   const br = await fetch(`https://api.github.com/repos/${repo}/git/blobs/${d.sha}`, {
    headers: ghHdr(token), cache: 'no-store'
   });
   if (!br.ok) throw new Error('تعذر تنزيل ملف الخزنة من GitHub');
   raw = window.VaultCrypto.base64ToUtf8((await br.json()).content || '');
  }
  return { exists: true, sha: d.sha, envelope: JSON.parse(raw) };
 }

 async function pushRemoteEnvelope(repo, token, env, sha) {
  assertRepo(repo);
  const body = {
   message: 'sync: update vault.enc.json',
   content: window.VaultCrypto.utf8ToBase64(JSON.stringify(env, null, 2))
  };
  if (sha) body.sha = sha;
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${FILE}`, {
   method: 'PUT',
   headers: { ...ghHdr(token), 'Content-Type': 'application/json' },
   body: JSON.stringify(body)
  });
  if (res.status === 401 || res.status === 403) throw new Error('تحقق من صلاحية Contents: Read & Write');
  if (res.status === 409 || res.status === 422) { const e = new Error('CONFLICT'); e.status = res.status; throw e; }
  if (!res.ok) throw new Error(`فشل الرفع (${res.status})`);
  const out = await res.json();
  return out.content && out.content.sha ? out.content.sha : sha;
 }

 /* Gemini Auto-Fill (Strictly Blocks API Keys) */
 function hasApiKeyPattern(rawText) {
  const lines = String(rawText || '').replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0 || lines.length >= 6) return false;
  for (const line of lines) {
   const m = line.match(/^(?:export\s+)?[A-Z][A-Z0-9_]{1,40}\s*=\s*["']?([^\s"']+)["']?$/);
   const cand = m ? m[1] : line.split(/\s+/)[0];
   if (API_KEY_PREFIX_RE.test(cand)) return true;
  }
  return false;
 }

 const LOCAL_AI_PROMPT = `You are a structured metadata extractor for a personal Arabic/English text vault.
Return ONLY valid JSON matching:
{"type":"note"|"skill"|"prompt"|"link","title":"strictly 2 to 4 words in input language","summary":"one crisp line summary in input language","priority":"normal"|"important"|"urgent","tags":["2 to 4 concise tags without #"],"skillName":"kebab-case-ascii-only max 64 chars","skillDescription":"single line description under 300 chars","skillTarget":"Claude Code"|"Gemini"|"Antigravity"|"عام","useCase":"one line prompt goal","modelHint":"Gemini"|"Claude"|"عام","url":"full https:// URL if present","subType":"أداة AI"|"توثيق"|"استضافة"|"عام"}
Never omit original content and never classify API keys. Title MUST be 2 to 4 words only.`;

 async function callAiFill({ rawText, forcedType = null, authHash = '' }) {
  const clean = String(rawText || '').trim();
  if (!clean) throw { code: 'EMPTY', message: 'أدخل نصاً أولاً للتحليل' };
  if (forcedType === 'api_key' || hasApiKeyPattern(clean)) {
   throw { code: 'API_KEY_BLOCKED', message: 'يُمنع إرسال مفاتيح API إلى Gemini' };
  }
  if (!navigator.onLine) {
   throw { code: 'OFFLINE', message: 'لا يوجد إنترنت — يمكنك التعبئة يدوياً' };
  }
  const cfg = await getSyncConfig();
  const workerUrl = getActiveWorkerUrl(cfg);
  if (workerUrl && authHash) {
   const res = await fetch(`${workerUrl}/ai/fill`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Vault-Auth': authHash },
    body: JSON.stringify({ rawText: clean, forcedType })
   });
   if (!res.ok) {
    const err = await parseWorkerError(res);
    if (err.status === 429 || err.banned === true) onLockout(err);
    throw err;
   }
   return res.json();
  }
  if (cfg.localGeminiKey) {
   const apiUrl = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
   const res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.localGeminiKey },
    body: JSON.stringify({
     systemInstruction: { parts: [{ text: LOCAL_AI_PROMPT }] },
     contents: [{ role: 'user', parts: [{ text: `forcedType: ${forcedType || 'auto'}\n\nTEXT:\n${clean.slice(0, 24000)}` }] }],
     generationConfig: { responseMimeType: 'application/json', temperature: 0.2 }
    })
   });
   if (!res.ok) throw new Error(`خطأ من Gemini API (${res.status})`);
   const data = await res.json();
   const textOut =
    data && data.candidates && data.candidates[0] && data.candidates[0].content &&
    data.candidates[0].content.parts && data.candidates[0].content.parts[0] &&
    data.candidates[0].content.parts[0].text;
   if (!textOut) throw new Error('استجابة فارغة من Gemini');
   return JSON.parse(textOut.replace(/^```(?:json)?\s*|\s*```$/g, '').trim());
  }
  throw { code: 'AI_UNAVAILABLE', message: 'أضف رابط Worker أو مفتاح Gemini الاحتياطي في الإعدادات (أو أكمل يدوياً)' };
 }

 /* Unified Sync Cycle (Worker preferred, direct GitHub PAT fallback) */
 function buildCred(sess) {
  if (sess.pin) return sess.pin;
  if (sess.key && sess.salt) return { key: sess.key, salt: sess.salt };
  return null;
 }

 async function cycle(cfg, att) {
  const meta = await getSyncMeta();
  const sess = getSess();
  const lv = sess.vault;
  const cred = buildCred(sess);
  if (!lv || !cred) return;
  const workerUrl = getActiveWorkerUrl(cfg);
  const useWorker = Boolean(workerUrl && sess.authHash);
  let useSalt = sess.salt;

  const rem = useWorker
   ? await fetchWorkerVault(workerUrl, sess.authHash)
   : await fetchRemoteEnvelope(cfg.repo, cfg.token);

  if (rem.exists && rem.sha === meta.lastRemoteSha && !meta.dirty) return;

  let fv = lv;
  let push = !rem.exists;
  if (rem.exists) {
   const dec = await window.VaultCrypto.decryptVault(rem.envelope, cred);
   if (!useSalt) useSalt = dec.salt;
   const m = mergeVaults(lv, dec.vault);
   fv = m.merged;
   if (m.changedFromLocal) {
    const me = await window.VaultCrypto.encryptVault(fv, cred, useSalt);
    await saveEncryptedVault(me, false);
    onMerged(fv, useSalt);
   }
   push = m.changedFromRemote || meta.dirty;
  }

  if (push) {
   const env = await window.VaultCrypto.encryptVault(fv, cred, useSalt);
   await saveEncryptedVault(env, false);
   try {
    const sha = useWorker
     ? await pushWorkerVault(workerUrl, sess.authHash, env, rem.sha)
     : await pushRemoteEnvelope(cfg.repo, cfg.token, env, rem.sha);
    await saveSyncMeta({ lastRemoteSha: sha, dirty: false, lastSyncedAt: Date.now() });
   } catch (e) {
    if (e && (e.status === 409 || e.status === 422) && att < 3) {
     await saveSyncMeta({ ...meta, dirty: true });
     await new Promise((r) => setTimeout(r, 250 * (att + 1)));
     return cycle(cfg, att + 1);
    }
    throw e;
   }
  } else {
   await saveSyncMeta({ lastRemoteSha: rem.sha, dirty: false, lastSyncedAt: Date.now() });
  }
 }

 async function syncNow() {
  if (busy) { queued = true; return; }
  const cfg = await getSyncConfig();
  const sess = getSess();
  const cred = buildCred(sess);
  const workerUrl = getActiveWorkerUrl(cfg);
  const canWorker = Boolean(workerUrl && sess.authHash);
  const canDirect = Boolean(cfg.repo && cfg.token);
  if (!canWorker && !canDirect) { onStatus('offline', 'وضع محلي (غير مربوط)'); return; }
  if (!navigator.onLine) { onStatus('offline', 'وضع أوفلاين (محفوظ محلياً)'); return; }
  if (!sess.vault || !cred) return;

  busy = true;
  onStatus('syncing', 'جاري التشفير والمزامنة...');
  try {
   await cycle(cfg, 0);
   onStatus('synced', canWorker ? 'متزامن (Worker)' : 'متزامن مع GitHub');
  } catch (e) {
   if (e && (e.status === 429 || e.banned === true)) onLockout(e);
   if (!navigator.onLine || e instanceof TypeError) onStatus('offline', 'وضع أوفلاين (محفوظ محلياً)');
   else onStatus('error', (e && e.message) || 'خطأ في المزامنة');
  } finally {
   busy = false;
   if (queued) { queued = false; syncNow(); }
  }
 }

 const scheduleAutoSync = (ms = 2000) => { clearTimeout(deb); deb = setTimeout(syncNow, ms); };

 function initHooks(o) {
  if (o.onStatus) onStatus = o.onStatus;
  if (o.onMerged) onMerged = o.onMerged;
  if (o.onLockout) onLockout = o.onLockout;
  if (o.getSession) getSess = o.getSession;
  window.addEventListener('online', syncNow);
  window.addEventListener('offline', () => onStatus('offline', 'وضع أوفلاين (محفوظ محلياً)'));
 }

 window.VaultSync = {
  DEFAULT_WORKER_URL,
  generateUUID,
  createDefaultVault,
  hasLocalVault,
  getEncryptedVault,
  saveEncryptedVault,
  getSyncConfig,
  saveSyncConfig,
  getActiveWorkerUrl,
  getSyncMeta,
  saveSyncMeta,
  saveSession,
  loadSession,
  clearSession,
  getLockoutState,
  saveLockoutState,
  clearLockoutState,
  wipeLocalAll,
  mergeVaults,
  fetchWorkerVault,
  pushWorkerVault,
  fetchRemoteEnvelope,
  pushRemoteEnvelope,
  hasApiKeyPattern,
  callAiFill,
  syncNow,
  scheduleAutoSync,
  initHooks
 };
})();
