// Cloudflare Worker proxy for Personal Local-First Vault PWA
// Bindings required:
//   KV Namespace : VAULT_LOCKOUT
//   Secrets      : GITHUB_PAT, GEMINI_API_KEY, AUTH_HASH
//   Vars         : GITHUB_REPO, ALLOWED_ORIGIN, GEMINI_MODEL

const LOCKOUT_KEY = 'lockout:global';
const VAULT_FILE = 'vault.enc.json';
const MAX_ATTEMPTS = 15;
const DELAY_MAP = {
 3: 300,
 6: 900,
 9: 3600,
 12: 21600,
 15: 86400
};
const API_KEY_PREFIX_RE = /^(?:AIza|sk-ant-|sk-|gsk_|ghp_|github_pat_|xai-|AKIA)[A-Za-z0-9_-]{8,}/;

function corsHeaders(request, env) {
 const allowed = String(env.ALLOWED_ORIGIN || 'https://edreesayoub06-max.github.io').trim();
 const origin = request.headers.get('Origin') || '';
 let allowOrigin = allowed;
 if (origin === allowed) {
  allowOrigin = origin;
 } else if (env.ALLOW_DEV === '1' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
  allowOrigin = origin;
 }
 return {
  'Access-Control-Allow-Origin': allowOrigin,
  'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Vault-Auth',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin'
 };
}

function jsonResp(body, status, cors, extraHeaders = {}) {
 return new Response(JSON.stringify(body), {
  status,
  headers: {
   'Content-Type': 'application/json; charset=utf-8',
   'Cache-Control': 'no-store',
   ...cors,
   ...extraHeaders
  }
 });
}

function hexToBytes(hex) {
 const clean = String(hex || '').trim().toLowerCase();
 if (!/^[0-9a-f]+$/.test(clean) || clean.length % 2 !== 0) return null;
 const out = new Uint8Array(clean.length / 2);
 for (let i = 0; i < out.length; i++) {
  out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
 }
 return out;
}

function timingSafeHexEqual(a, b) {
 const ba = hexToBytes(a);
 const bb = hexToBytes(b);
 if (!ba || !bb || ba.length !== bb.length || ba.length === 0) return false;
 if (crypto.subtle && typeof crypto.subtle.timingSafeEqual === 'function') {
  return crypto.subtle.timingSafeEqual(ba, bb);
 }
 let diff = 0;
 for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
 return diff === 0;
}

function utf8ToBase64(str) {
 const bytes = new TextEncoder().encode(String(str));
 let bin = '';
 for (let i = 0; i < bytes.length; i += 8192) {
  bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
 }
 return btoa(bin);
}

function base64ToUtf8(b64) {
 const clean = String(b64 || '').replace(/\s+/g, '');
 const bin = atob(clean);
 const bytes = new Uint8Array(bin.length);
 for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
 return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

async function readLockout(env) {
 try {
  const raw = await env.VAULT_LOCKOUT.get(LOCKOUT_KEY);
  if (raw) {
   const parsed = JSON.parse(raw);
   return {
    attempts: Number(parsed.attempts) || 0,
    lockedUntil: Number(parsed.lockedUntil) || 0,
    banned: Boolean(parsed.banned),
    updatedAt: Number(parsed.updatedAt) || 0
   };
  }
 } catch {}
 return { attempts: 0, lockedUntil: 0, banned: false, updatedAt: 0 };
}

async function writeLockout(env, rec) {
 await env.VAULT_LOCKOUT.put(LOCKOUT_KEY, JSON.stringify(rec));
}

async function checkAuthWithLockout(request, env, cors) {
 if (!env.VAULT_LOCKOUT || !env.AUTH_HASH) {
  return {
   ok: false,
   response: jsonResp({ error: 'WORKER_MISCONFIGURED', message: 'Missing VAULT_LOCKOUT binding or AUTH_HASH secret' }, 500, cors)
  };
 }
 const now = Date.now();
 const rec = await readLockout(env);

 if (rec.banned || rec.attempts > MAX_ATTEMPTS) {
  return {
   ok: false,
   response: jsonResp({ error: 'PERMANENTLY_BANNED', banned: true, attempts: rec.attempts }, 403, cors)
  };
 }
 if (rec.lockedUntil > now) {
  const retryAfter = Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000));
  return {
   ok: false,
   response: jsonResp(
    { error: 'LOCKED_OUT', attempts: rec.attempts, lockedUntil: rec.lockedUntil, retryAfter },
    429,
    cors,
    { 'Retry-After': String(retryAfter) }
   )
  };
 }

 const presented = request.headers.get('X-Vault-Auth') || '';
 if (!timingSafeHexEqual(presented, env.AUTH_HASH)) {
  rec.attempts += 1;
  rec.updatedAt = now;
  if (rec.attempts > MAX_ATTEMPTS) {
   rec.banned = true;
   rec.lockedUntil = 0;
   await writeLockout(env, rec);
   return {
    ok: false,
    response: jsonResp({ error: 'PERMANENTLY_BANNED', banned: true, attempts: rec.attempts }, 403, cors)
   };
  }
  const delaySec = DELAY_MAP[rec.attempts] || 0;
  if (delaySec > 0) {
   rec.lockedUntil = now + delaySec * 1000;
   await writeLockout(env, rec);
   return {
    ok: false,
    response: jsonResp(
     { error: 'LOCKED_OUT', attempts: rec.attempts, lockedUntil: rec.lockedUntil, retryAfter: delaySec },
     429,
     cors,
     { 'Retry-After': String(delaySec) }
    )
   };
  }
  await writeLockout(env, rec);
  return {
   ok: false,
   response: jsonResp({ error: 'INVALID_AUTH', attempts: rec.attempts, maxAttempts: MAX_ATTEMPTS }, 401, cors)
  };
 }

 if (rec.attempts > 0 || rec.lockedUntil > 0) {
  await env.VAULT_LOCKOUT.delete(LOCKOUT_KEY);
 }
 return { ok: true };
}

function ghHeaders(pat) {
 return {
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${pat}`,
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'my-vault-worker/1.0'
 };
}

async function handleVaultGet(env, cors) {
 const repo = env.GITHUB_REPO || 'edreesayoub06-max/my-vault-data';
 const url = `https://api.github.com/repos/${repo}/contents/${VAULT_FILE}?t=${Date.now()}`;
 const res = await fetch(url, { headers: ghHeaders(env.GITHUB_PAT) });
 if (res.status === 404) {
  return jsonResp({ exists: false, sha: null, envelope: null }, 200, cors);
 }
 if (!res.ok) {
  const outStatus = (res.status >= 500 || res.status === 401 || res.status === 403) ? 502 : res.status;
  return jsonResp({ error: 'GITHUB_READ_ERROR', status: res.status }, outStatus, cors);
 }
 const data = await res.json();
 let raw = '';
 if (data.content) {
  raw = base64ToUtf8(data.content);
 } else if (data.sha) {
  const br = await fetch(`https://api.github.com/repos/${repo}/git/blobs/${data.sha}`, {
   headers: ghHeaders(env.GITHUB_PAT)
  });
  if (!br.ok) return jsonResp({ error: 'GITHUB_BLOB_ERROR', status: br.status }, 502, cors);
  const bd = await br.json();
  raw = base64ToUtf8(bd.content || '');
 }
 return jsonResp({ exists: true, sha: data.sha, envelope: JSON.parse(raw) }, 200, cors);
}

async function handleVaultPut(request, env, cors) {
 let payload;
 try {
  payload = await request.json();
 } catch {
  return jsonResp({ error: 'INVALID_JSON' }, 400, cors);
 }
 if (!payload || !payload.envelope || typeof payload.envelope !== 'object') {
  return jsonResp({ error: 'MISSING_ENVELOPE' }, 400, cors);
 }
 const repo = env.GITHUB_REPO || 'edreesayoub06-max/my-vault-data';
 const url = `https://api.github.com/repos/${repo}/contents/${VAULT_FILE}`;
 const body = {
  message: 'sync: update vault.enc.json',
  content: utf8ToBase64(JSON.stringify(payload.envelope, null, 2))
 };
 if (payload.sha) body.sha = String(payload.sha);

 const res = await fetch(url, {
  method: 'PUT',
  headers: { ...ghHeaders(env.GITHUB_PAT), 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
 });
 if (res.status === 409 || res.status === 422) {
  return jsonResp({ error: 'CONFLICT' }, 409, cors);
 }
 if (!res.ok) {
  const outStatus = (res.status >= 500 || res.status === 401 || res.status === 403) ? 502 : res.status;
  return jsonResp({ error: 'GITHUB_WRITE_ERROR', status: res.status }, outStatus, cors);
 }
 const out = await res.json();
 return jsonResp({ ok: true, sha: out.content && out.content.sha ? out.content.sha : payload.sha || null }, 200, cors);
}

function containsApiKeySecret(rawText) {
 const lines = String(rawText || '').replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
 if (lines.length === 0 || lines.length >= 6) return false;
 for (const line of lines) {
  const m = line.match(/^(?:export\s+)?[A-Z][A-Z0-9_]{1,40}\s*=\s*["']?([^\s"']+)["']?$/);
  const candidate = m ? m[1] : line.split(/\s+/)[0];
  if (API_KEY_PREFIX_RE.test(candidate)) return true;
 }
 return false;
}

const AI_SYSTEM_PROMPT = `You are a structured metadata extractor for a personal Arabic/English text vault.
Given raw text and an optional forcedType ("note" | "skill" | "prompt" | "link" | null), return ONLY valid JSON matching this schema:
{
 "type": "note" | "skill" | "prompt" | "link",
 "title": "short accurate title, strictly 2 to 4 words, in the SAME language as the input text",
 "summary": "one crisp sentence summarizing the note or website benefit, in the input language",
 "priority": "normal" | "important" | "urgent",
 "tags": ["2 to 4 concise lowercase tags without #"],
 "skillName": "kebab-case-ascii-only max 64 chars (for skill)",
 "skillDescription": "single line description under 300 chars (for skill)",
 "skillTarget": "Claude Code" | "Gemini" | "Antigravity" | "عام",
 "useCase": "one line prompt goal (for prompt)",
 "modelHint": "Gemini" | "Claude" | "عام",
 "url": "full https:// URL if present (for link)",
 "subType": "أداة AI" | "توثيق" | "استضافة" | "عام"
}
Rules:
- NEVER omit, rewrite, or truncate the user's original content (the client preserves it).
- NEVER classify or output API keys.
- If forcedType is provided, set "type" to forcedType.
- "title" MUST be 2 to 4 words only.`;

async function handleAiFill(request, env, cors) {
 const apiKey = String(env.GEMINI_API_KEY || '').trim();
 if (!apiKey) {
  return jsonResp({ error: 'GEMINI_NOT_CONFIGURED', message: 'GEMINI_API_KEY is missing in Worker secrets' }, 500, cors);
 }
 let payload;
 try {
  payload = await request.json();
 } catch {
  return jsonResp({ error: 'INVALID_JSON', message: 'Invalid JSON request body' }, 400, cors);
 }
 const rawText = String((payload && payload.rawText) || '').trim();
 const forcedType = payload && payload.forcedType ? String(payload.forcedType) : null;
 if (!rawText) return jsonResp({ error: 'EMPTY_TEXT', message: 'rawText is empty' }, 400, cors);
 if (forcedType === 'api_key' || containsApiKeySecret(rawText)) {
  return jsonResp({ error: 'API_KEY_BLOCKED', message: 'API keys must never be sent to Gemini' }, 400, cors);
 }

 const model = String(env.GEMINI_MODEL || 'gemini-2.5-flash').trim().replace(/^models\//i, '');
 const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
 const userMsg = `forcedType: ${forcedType || 'auto'}\n\nTEXT:\n${rawText.slice(0, 24000)}`;

 let res;
 try {
  res = await fetch(apiUrl, {
   method: 'POST',
   headers: {
    'Content-Type': 'application/json',
    'x-goog-api-key': apiKey
   },
   body: JSON.stringify({
    systemInstruction: { parts: [{ text: AI_SYSTEM_PROMPT }] },
    contents: [{ role: 'user', parts: [{ text: userMsg }] }],
    generationConfig: {
     responseMimeType: 'application/json',
     temperature: 0.2
    }
   })
  });
 } catch (netErr) {
  const detail = String((netErr && netErr.message) || netErr || 'Network error');
  return jsonResp({ error: 'GEMINI_FETCH_ERROR', model, message: `Gemini fetch failed: ${detail}`, details: detail }, 502, cors);
 }

 if (!res.ok) {
  const rawErr = await res.text().catch(() => '');
  let errObj = null;
  try { errObj = JSON.parse(rawErr); } catch {}
  const gErr = (errObj && errObj.error) || {};
  const gStatus = gErr.status || '';
  const detail = String(gErr.message || rawErr || res.statusText || 'Unknown Gemini error')
   .replaceAll(apiKey, '[REDACTED]')
   .slice(0, 600);
  return jsonResp({
   error: 'GEMINI_API_ERROR',
   status: res.status,
   upstreamStatus: res.status,
   geminiStatus: gStatus || null,
   model,
   message: `Gemini (${res.status}${gStatus ? ' ' + gStatus : ''}): ${detail}`,
   details: detail
  }, 502, cors);
 }

 let data;
 try {
  data = await res.json();
 } catch {
  return jsonResp({ error: 'GEMINI_BAD_BODY', model, message: 'Gemini returned non-JSON HTTP 200 body' }, 502, cors);
 }

 const cand = data && data.candidates && data.candidates[0];
 const parts = (cand && cand.content && Array.isArray(cand.content.parts)) ? cand.content.parts : [];
 const nonThought = parts.filter((p) => p && !p.thought && typeof p.text === 'string').map((p) => p.text).join('\n').trim();
 const textOut = nonThought || parts.filter((p) => p && typeof p.text === 'string').map((p) => p.text).join('\n').trim();
 if (!textOut) {
  const finishReason = (cand && cand.finishReason) || null;
  const blockReason = (data && data.promptFeedback && data.promptFeedback.blockReason) || null;
  return jsonResp({
   error: 'GEMINI_EMPTY_RESPONSE',
   model,
   finishReason,
   blockReason,
   message: `Gemini returned empty text (finishReason: ${finishReason || 'none'}, blockReason: ${blockReason || 'none'})`
  }, 502, cors);
 }

 const cleaned = textOut.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
 let parsed;
 try {
  parsed = JSON.parse(cleaned);
 } catch {
  const s = cleaned.indexOf('{');
  const e = cleaned.lastIndexOf('}');
  if (s !== -1 && e > s) {
   try { parsed = JSON.parse(cleaned.slice(s, e + 1)); } catch {}
  }
  if (!parsed) {
   return jsonResp({
    error: 'GEMINI_INVALID_JSON',
    model,
    message: 'Gemini returned invalid JSON',
    rawPreview: cleaned.slice(0, 300)
   }, 502, cors);
  }
 }
 return jsonResp(parsed, 200, cors);
}

export default {
 async fetch(request, env) {
  const cors = corsHeaders(request, env);
  if (request.method === 'OPTIONS') {
   return new Response(null, { status: 204, headers: cors });
  }
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  if (path === '/health' && request.method === 'GET') {
   return jsonResp({ ok: true }, 200, cors);
  }

  if (path === '/vault' && (request.method === 'GET' || request.method === 'PUT')) {
   const auth = await checkAuthWithLockout(request, env, cors);
   if (!auth.ok) return auth.response;
   if (!env.GITHUB_PAT) return jsonResp({ error: 'GITHUB_PAT_MISSING' }, 500, cors);
   return request.method === 'GET' ? handleVaultGet(env, cors) : handleVaultPut(request, env, cors);
  }

  if (path === '/ai/fill' && request.method === 'POST') {
   const auth = await checkAuthWithLockout(request, env, cors);
   if (!auth.ok) return auth.response;
   return handleAiFill(request, env, cors);
  }

  return jsonResp({ error: 'NOT_FOUND' }, 404, cors);
 }
};
