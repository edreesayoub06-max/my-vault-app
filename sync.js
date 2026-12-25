(()=>{
 'use strict';
 const DB='PersonalVaultDB',ST='kv',FILE='vault.enc.json',REPO_RE=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
 let dbP=null,deb=null,busy=false,queued=false;
 let onStatus=()=>{},onMerged=()=>{},getSess=()=>({vault:null,pin:null,salt:null});
 function generateUUID(){
  if(typeof crypto!=='undefined'&&crypto.randomUUID)return crypto.randomUUID();
  const b=crypto.getRandomValues(new Uint8Array(16));b[6]=b[6]&15|64;b[8]=b[8]&63|128;
  const h=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
  return`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
 }
 const createDefaultVault=()=>({
  schemaVersion:1,
  settings:{autoLockMinutes:2,clearClipboardSeconds:60,updatedAt:0},
  collections:[
   {id:'col_api',name:'مفاتيح API',icon:'🔑',template:'api_key',order:1,updatedAt:0},
   {id:'col_links',name:'المواقع',icon:'🌐',template:'link',order:2,updatedAt:0},
   {id:'col_prompts',name:'البرومبتات',icon:'✨',template:'prompt',order:3,updatedAt:0},
   {id:'col_skills',name:'Skills',icon:'⚡',template:'skill',order:4,updatedAt:0},
   {id:'col_notes',name:'ملاحظات',icon:'📝',template:'note',order:5,updatedAt:0}
  ],items:[]
 });
 const openDB=()=>dbP||(dbP=new Promise((res,rej)=>{
  const r=indexedDB.open(DB,1);
  r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(ST))r.result.createObjectStore(ST);};
  r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);
 }));
 async function runTx(mode,fn){
  const db=await openDB();
  return new Promise((res,rej)=>{
   const tx=db.transaction(ST,mode),st=tx.objectStore(ST),req=fn(st);
   if(mode==='readonly'){req.onsuccess=()=>res(req.result??null);req.onerror=()=>rej(req.error);}
   else{tx.oncomplete=()=>res();tx.onerror=()=>rej(tx.error);}
  });
 }
 const kvGet=k=>runTx('readonly',s=>s.get(k));
 const kvSet=(k,v)=>runTx('readwrite',s=>s.put(v,k));
 const wipeLocalAll=()=>runTx('readwrite',s=>s.clear());
 const hasLocalVault=async()=>Boolean(await kvGet('encrypted_vault'));
 const getEncryptedVault=()=>kvGet('encrypted_vault');
 const getSyncConfig=async()=>(await kvGet('sync_config'))||{repo:'',token:''};
 const saveSyncConfig=c=>kvSet('sync_config',{repo:String(c.repo||'').trim(),token:String(c.token||'').trim()});
 const getSyncMeta=async()=>(await kvGet('sync_meta'))||{lastRemoteSha:null,dirty:false,lastSyncedAt:0};
 const saveSyncMeta=m=>kvSet('sync_meta',m);
 async function saveEncryptedVault(env,markDirty=true){
  await kvSet('encrypted_vault',env);
  if(markDirty){const m=await getSyncMeta();m.dirty=true;await saveSyncMeta(m);}
 }
 function mergeById(lArr,rArr){
  const map=new Map();let chL=false,chR=false;
  for(const x of lArr||[])if(x&&x.id)map.set(x.id,x);
  const rIds=new Set();
  for(const x of rArr||[]){
   if(!x||!x.id)continue;rIds.add(x.id);
   const cur=map.get(x.id);
   if(!cur){map.set(x.id,x);chL=true;continue;}
   const lt=+cur.updatedAt||0,rt=+x.updatedAt||0;
   if(rt>lt||(rt===lt&&x.deleted&&!cur.deleted)){map.set(x.id,x);chL=true;}
   else if(lt>rt||(rt===lt&&cur.deleted&&!x.deleted))chR=true;
  }
  for(const x of lArr||[])if(x&&x.id&&!rIds.has(x.id))chR=true;
  return{list:Array.from(map.values()),chL,chR};
 }
 function mergeVaults(l,r){
  const lv=l||createDefaultVault(),rv=r||createDefaultVault();
  const it=mergeById(lv.items,rv.items);
  const co=mergeById(lv.collections,rv.collections);
  const ls=+(lv.settings&&lv.settings.updatedAt)||0,rs=+(rv.settings&&rv.settings.updatedAt)||0;
  const settings=rs>ls?{...rv.settings}:{...lv.settings};
  return{
   merged:{schemaVersion:Math.max(lv.schemaVersion||1,rv.schemaVersion||1),settings,collections:co.list.sort((a,b)=>(a.order||99)-(b.order||99)),items:it.list},
   changedFromLocal:it.chL||co.chL||rs>ls,
   changedFromRemote:it.chR||co.chR||ls>rs
  };
 }
 const ghHdr=t=>({Accept:'application/vnd.github+json',Authorization:`Bearer ${t}`,'X-GitHub-Api-Version':'2022-11-28'});
 const assertRepo=r=>{if(!REPO_RE.test(r))throw new Error('صيغة المستودع: username/repo-name');};
 async function fetchRemoteEnvelope(repo,token){
  assertRepo(repo);
  const res=await fetch(`https://api.github.com/repos/${repo}/contents/${FILE}?t=${Date.now()}`,{headers:ghHdr(token),cache:'no-store'});
  if(res.status===401||res.status===403)throw new Error('رمز GitHub غير صالح أو تنقصه صلاحية Contents');
  if(res.status===404){
   const rr=await fetch(`https://api.github.com/repos/${repo}`,{headers:ghHdr(token),cache:'no-store'});
   if(!rr.ok)throw new Error('تعذر الوصول للمستودع — تحقق من الاسم و PAT');
   return{exists:false,sha:null,envelope:null};
  }
  if(!res.ok)throw new Error(`خطأ GitHub (${res.status})`);
  const d=await res.json();let raw='';
  if(d.content)raw=window.VaultCrypto.base64ToUtf8(d.content);
  else if(d.sha){
   const br=await fetch(`https://api.github.com/repos/${repo}/git/blobs/${d.sha}`,{headers:ghHdr(token),cache:'no-store'});
   if(!br.ok)throw new Error('تعذر تنزيل ملف الخزنة من GitHub');
   raw=window.VaultCrypto.base64ToUtf8((await br.json()).content||'');
  }
  return{exists:true,sha:d.sha,envelope:JSON.parse(raw)};
 }
 async function pushRemoteEnvelope(repo,token,env,sha){
  assertRepo(repo);
  const body={message:'sync: update vault.enc.json',content:window.VaultCrypto.utf8ToBase64(JSON.stringify(env,null,2))};
  if(sha)body.sha=sha;
  const res=await fetch(`https://api.github.com/repos/${repo}/contents/${FILE}`,{method:'PUT',headers:{...ghHdr(token),'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(res.status===401||res.status===403)throw new Error('تحقق من صلاحية Contents: Read & Write');
  if(res.status===409||res.status===422){const e=new Error('CONFLICT');e.status=res.status;throw e;}
  if(!res.ok)throw new Error(`فشل الرفع (${res.status})`);
  const out=await res.json();
  return out.content&&out.content.sha?out.content.sha:sha;
 }
 async function cycle(cfg,pin,att){
  const meta=await getSyncMeta(),{vault:lv,salt:curSalt}=getSess();
  let useSalt=curSalt;
  const rem=await fetchRemoteEnvelope(cfg.repo,cfg.token);
  if(rem.exists&&rem.sha===meta.lastRemoteSha&&!meta.dirty)return;
  let fv=lv,push=!rem.exists;
  if(rem.exists){
   const dec=await window.VaultCrypto.decryptVault(rem.envelope,pin);
   if(!useSalt)useSalt=dec.salt;
   const m=mergeVaults(lv,dec.vault);fv=m.merged;
   if(m.changedFromLocal){
    const me=await window.VaultCrypto.encryptVault(fv,pin,useSalt);
    await saveEncryptedVault(me,false);onMerged(fv,useSalt);
   }
   push=m.changedFromRemote||meta.dirty;
  }
  if(push){
   const env=await window.VaultCrypto.encryptVault(fv,pin,useSalt);
   await saveEncryptedVault(env,false);
   try{
    const sha=await pushRemoteEnvelope(cfg.repo,cfg.token,env,rem.sha);
    await saveSyncMeta({lastRemoteSha:sha,dirty:false,lastSyncedAt:Date.now()});
   }catch(e){
    if(e&&(e.status===409||e.status===422)&&att<3){
     await saveSyncMeta({...meta,dirty:true});
     await new Promise(r=>setTimeout(r,250*(att+1)));
     return cycle(cfg,pin,att+1);
    }
    throw e;
   }
  }else await saveSyncMeta({lastRemoteSha:rem.sha,dirty:false,lastSyncedAt:Date.now()});
 }
 async function syncNow(){
  if(busy){queued=true;return;}
  const cfg=await getSyncConfig(),{vault,pin}=getSess();
  if(!cfg.repo||!cfg.token){onStatus('offline','وضع محلي (غير مربوط)');return;}
  if(!navigator.onLine){onStatus('offline','وضع أوفلاين (محفوظ محلياً)');return;}
  if(!vault||!pin)return;
  busy=true;onStatus('syncing','جاري التشفير والمزامنة...');
  try{await cycle(cfg,pin,0);onStatus('synced','متزامن مع GitHub');}
  catch(e){
   if(!navigator.onLine||e instanceof TypeError)onStatus('offline','وضع أوفلاين (محفوظ محلياً)');
   else onStatus('error',(e&&e.message)||'خطأ في المزامنة');
  }finally{busy=false;if(queued){queued=false;syncNow();}}
 }
 const scheduleAutoSync=(ms=2000)=>{clearTimeout(deb);deb=setTimeout(syncNow,ms);};
 function initHooks(o){
  if(o.onStatus)onStatus=o.onStatus;if(o.onMerged)onMerged=o.onMerged;if(o.getSession)getSess=o.getSession;
  window.addEventListener('online',syncNow);
  window.addEventListener('offline',()=>onStatus('offline','وضع أوفلاين (محفوظ محلياً)'));
 }
 window.VaultSync={generateUUID,createDefaultVault,hasLocalVault,getEncryptedVault,saveEncryptedVault,getSyncConfig,saveSyncConfig,getSyncMeta,saveSyncMeta,wipeLocalAll,mergeVaults,fetchRemoteEnvelope,pushRemoteEnvelope,syncNow,scheduleAutoSync,initHooks};
})();
