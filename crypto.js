(()=>{
 'use strict';
 const ITERATIONS=250000,SALT_B=16,IV_B=12,FMT='personal-vault-v1';
 const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:false}),cache=new Map();
 const bytesToBase64=b=>{
  const a=b instanceof Uint8Array?b:new Uint8Array(b);let s='';
  for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode.apply(null,a.subarray(i,i+8192));
  return btoa(s);
 };
 const base64ToBytes=b64=>{
  const s=atob(String(b64||'').replace(/\s+/g,'')),o=new Uint8Array(s.length);
  for(let i=0;i<s.length;i++)o[i]=s.charCodeAt(i);
  return o;
 };
 const utf8ToBase64=s=>bytesToBase64(enc.encode(String(s)));
 const base64ToUtf8=b=>dec.decode(base64ToBytes(b));
 async function deriveKey(pin,salt,iters=ITERATIONS){
  const id=`${bytesToBase64(salt)}:${iters}:${pin}`;
  if(cache.has(id))return cache.get(id);
  const bk=await crypto.subtle.importKey('raw',enc.encode(String(pin)),'PBKDF2',false,['deriveKey']);
  const k=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:iters,hash:'SHA-256'},bk,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  cache.set(id,k);return k;
 }
 const clearKeyCache=()=>cache.clear();
 async function encryptVault(obj,pin,existingSalt=null){
  if(!pin)throw{code:'INVALID_PIN',message:'الرقم السري مطلوب للتشفير'};
  const salt=existingSalt?base64ToBytes(existingSalt):crypto.getRandomValues(new Uint8Array(SALT_B));
  const iv=crypto.getRandomValues(new Uint8Array(IV_B));
  const key=await deriveKey(pin,salt,ITERATIONS);
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,tagLength:128},key,enc.encode(JSON.stringify(obj)));
  return{format:FMT,v:1,kdf:'PBKDF2-SHA256',iterations:ITERATIONS,cipher:'AES-256-GCM',salt:bytesToBase64(salt),iv:bytesToBase64(iv),ct:bytesToBase64(new Uint8Array(ct)),updatedAt:Date.now()};
 }
 async function decryptVault(env,pin){
  if(!env||typeof env!=='object'||typeof env.salt!=='string'||typeof env.iv!=='string'||typeof env.ct!=='string'||env.cipher!=='AES-256-GCM')
   throw{code:'INVALID_FORMAT',message:'ملف الخزنة غير صالح أو تالف'};
  let s,iv,ct;
  try{s=base64ToBytes(env.salt);iv=base64ToBytes(env.iv);ct=base64ToBytes(env.ct);}
  catch{throw{code:'INVALID_FORMAT',message:'بيانات التشفير غير صالحة'};}
  const key=await deriveKey(pin,s,Number(env.iterations)||ITERATIONS);
  let pt;
  try{pt=await crypto.subtle.decrypt({name:'AES-GCM',iv,tagLength:128},key,ct);}
  catch{clearKeyCache();throw{code:'WRONG_PIN',message:'الرقم السري غير صحيح'};}
  try{return{vault:JSON.parse(dec.decode(pt)),salt:env.salt};}
  catch{throw{code:'INVALID_FORMAT',message:'تعذر قراءة محتوى الخزنة'};}
 }
 window.VaultCrypto={ITERATIONS,bytesToBase64,base64ToBytes,utf8ToBase64,base64ToUtf8,deriveKey,clearKeyCache,encryptVault,decryptVault};
})();
