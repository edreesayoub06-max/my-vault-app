(() => {
  'use strict';
  const ITERATIONS = 250000;
  const AUTH_SALT = 'edrees-vault-auth-v1';
  const SALT_B = 16;
  const IV_B = 12;
  const FMT = 'personal-vault-v1';
  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8', { fatal: false });
  const cache = new Map();

  function bytesToBase64(b) {
    const a = b instanceof Uint8Array ? b : new Uint8Array(b);
    let s = '';
    for (let i = 0; i < a.length; i += 8192) {
      s += String.fromCharCode.apply(null, a.subarray(i, i + 8192));
    }
    return btoa(s);
  }

  function base64ToBytes(b64) {
    const s = atob(String(b64 || '').replace(/\s+/g, ''));
    const o = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i);
    return o;
  }

  const utf8ToBase64 = (s) => bytesToBase64(enc.encode(String(s)));
  const base64ToUtf8 = (b) => dec.decode(base64ToBytes(b));

  async function deriveKey(pin, salt, iters = ITERATIONS) {
    const id = `${bytesToBase64(salt)}:${iters}:${pin}`;
    if (cache.has(id)) return cache.get(id);
    const bk = await crypto.subtle.importKey(
      'raw',
      enc.encode(String(pin)),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    const k = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: iters, hash: 'SHA-256' },
      bk,
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt']
    );
    cache.set(id, k);
    return k;
  }

  async function exportKeyB64(key) {
    const buf = await crypto.subtle.exportKey('raw', key);
    return bytesToBase64(new Uint8Array(buf));
  }

  async function importKeyB64(b64) {
    return crypto.subtle.importKey(
      'raw',
      base64ToBytes(b64),
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt']
    );
  }

  const clearKeyCache = () => cache.clear();
  const isCredObj = (x) => Boolean(x && typeof x === 'object' && x.key && typeof x.salt === 'string');

  async function encryptVault(obj, pinOrCred, existingSalt = null) {
    let key;
    let saltB64;
    if (isCredObj(pinOrCred)) {
      key = pinOrCred.key;
      saltB64 = existingSalt || pinOrCred.salt;
    } else {
      if (!pinOrCred) throw { code: 'INVALID_PIN', message: 'الرقم السري مطلوب للتشفير' };
      const salt = existingSalt
        ? base64ToBytes(existingSalt)
        : crypto.getRandomValues(new Uint8Array(SALT_B));
      saltB64 = bytesToBase64(salt);
      key = await deriveKey(pinOrCred, salt, ITERATIONS);
    }
    const iv = crypto.getRandomValues(new Uint8Array(IV_B));
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, tagLength: 128 },
      key,
      enc.encode(JSON.stringify(obj))
    );
    return {
      format: FMT,
      v: 1,
      kdf: 'PBKDF2-SHA256',
      iterations: ITERATIONS,
      cipher: 'AES-256-GCM',
      salt: saltB64,
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(ct)),
      updatedAt: Date.now()
    };
  }

  async function decryptVault(env, pinOrCred) {
    if (
      !env ||
      typeof env !== 'object' ||
      typeof env.salt !== 'string' ||
      typeof env.iv !== 'string' ||
      typeof env.ct !== 'string' ||
      env.cipher !== 'AES-256-GCM'
    ) {
      throw { code: 'INVALID_FORMAT', message: 'ملف الخزنة غير صالح أو تالف' };
    }
    let s, iv, ct;
    try {
      s = base64ToBytes(env.salt);
      iv = base64ToBytes(env.iv);
      ct = base64ToBytes(env.ct);
    } catch {
      throw { code: 'INVALID_FORMAT', message: 'بيانات التشفير غير صالحة' };
    }

    let key;
    if (isCredObj(pinOrCred)) {
      if (env.salt !== pinOrCred.salt) {
        throw { code: 'NEEDS_PIN', message: 'يلزم إعادة إدخال الرقم السري للمزامنة' };
      }
      key = pinOrCred.key;
    } else {
      key = await deriveKey(pinOrCred, s, Number(env.iterations) || ITERATIONS);
    }

    let pt;
    try {
      pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, tagLength: 128 }, key, ct);
    } catch (err) {
      if (!isCredObj(pinOrCred)) clearKeyCache();
      if (err && err.name === 'OperationError') {
        throw { code: 'WRONG_PIN', message: 'الرقم السري غير صحيح' };
      }
      const detail = err ? `${err.name || 'CryptoError'}${err.message ? ': ' + err.message : ''}` : 'Unknown WebCrypto error';
      throw { code: 'CRYPTO_ERROR', name: (err && err.name) || 'CryptoError', message: `خطأ تشفير محلي (${detail})` };
    }
    try {
      return { vault: JSON.parse(dec.decode(pt)), salt: env.salt, key };
    } catch {
      throw { code: 'INVALID_FORMAT', message: 'تعذر قراءة محتوى الخزنة' };
    }
  }

  async function computeAuthHash(pin) {
    const bk = await crypto.subtle.importKey(
      'raw',
      enc.encode(String(pin ?? '')),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: enc.encode(AUTH_SALT), iterations: ITERATIONS, hash: 'SHA-256' },
      bk,
      256
    );
    return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  window.VaultCrypto = {
    ITERATIONS,
    bytesToBase64,
    base64ToBytes,
    utf8ToBase64,
    base64ToUtf8,
    deriveKey,
    computeAuthHash,
    exportKeyB64,
    importKeyB64,
    clearKeyCache,
    encryptVault,
    decryptVault
  };
})();