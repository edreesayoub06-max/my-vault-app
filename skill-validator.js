(()=>{
 'use strict';
 const NAME_RE=/^[a-z0-9]+(?:-[a-z0-9]+)*$/,SPEC_RE=/[:#\[\]{}]/,START_RE=/^[&*!|>%@`'"]/,enc=new TextEncoder();
 const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 function unquote(raw){
  const s=String(raw??'').trim();
  if(s.length>=2&&s[0]==='"'&&s[s.length-1]==='"'){
   let o='';for(let i=1;i<s.length-1;i++){if(s[i]==='\\'&&i+1<s.length-1){const c=s[++i];o+=c==='n'?'\n':c==='t'?' ':c;}else o+=s[i];}
   return o;
  }
  return(s.length>=2&&s[0]==="'"&&s[s.length-1]==="'")?s.slice(1,-1).replace(/''/g,"'"):s;
 }
 function balanced(v){
  const s=String(v??'').trim();if(!s||(s[0]!=='"'&&s[0]!=="'"))return true;
  const q=s[0];
  for(let i=1;i<s.length;i++){
   if(q==='"'&&s[i]==='\\'){i++;continue;}
   if(q==="'"&&s[i]==="'"&&s[i+1]==="'"){i++;continue;}
   if(s[i]===q){const r=s.slice(i+1).trim();return i===s.length-1||r===''||r.startsWith('#');}
  }
  return false;
 }
 function dblEscOk(raw){
  const s=String(raw??'').trim();if(s.length<2||s[0]!=='"'||s[s.length-1]!=='"')return false;
  let bs=0;for(let i=1;i<s.length-1;i++){if(s[i]==='\\'){bs++;continue;}if(s[i]==='"'&&bs%2===0)return false;bs=0;}
  return bs%2===0;
 }
 const quoteYamlDouble=s=>`"${unquote(s).replace(/[\r\n\t]+/g,' ').replace(/\s{2,}/g,' ').trim().slice(0,1024).replace(/\\/g,'\\\\').replace(/"/g,'\\"')}"`;
 const slug=v=>String(v||'').replace(/\.md$/i,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64).replace(/-+$/g,'');
 const toKebabName=(inp,fb='custom-skill')=>slug(inp)||slug(fb)||'custom-skill';
 function parseFM(lines){
  const map={},rawMap={},dups=[];let hasTab=false,unbal=false,bad='',last='';
  for(let i=0;i<lines.length;i++){
   const ln=lines[i];if(ln.includes('\t'))hasTab=true;
   const t=ln.trim();if(!t||t.startsWith('#'))continue;
   if(/^\s+/.test(ln)){
    if(!last)bad=`السطر ${i+2} يبدأ بمسافات بدون مفتاح`;
    else{rawMap[last]+='\n'+t;map[last]=unquote(rawMap[last]);}
    continue;
   }
   const m=ln.match(/^([A-Za-z0-9_-]+)\s*:(.*)$/);
   if(!m){bad=`صياغة YAML غير صالحة في السطر ${i+2}`;continue;}
   const[,k,rv]=m;if(has(map,k))dups.push(k);if(!balanced(rv))unbal=true;
   last=k;rawMap[k]=rv.trim();map[k]=unquote(rv.trim());
  }
  return{map,rawMap,dups,hasTab,unbal,bad};
 }
 function validate(rawText){
  const t=typeof rawText==='string'?rawText:'',bom=t.startsWith('\uFEFF'),cr=t.includes('\r');
  const lines=(bom?t.slice(1):t).replace(/\r\n?/g,'\n').split('\n');
  let close=-1,hr='';
  if(!t)hr='النص فارغ';
  else if(bom)hr='يوجد رمز UTF-8 BOM قبل ---';
  else if(cr)hr='توجد فواصل CRLF (استخدم الإصلاح التلقائي لـ LF)';
  else if(lines[0]!=='---')hr=lines[0].trim()===''?'سطر فارغ قبل ---':lines[0].trim()==='---'?'مسافات زائدة حول ---':lines[0].trim().startsWith('#')?'عنوان # قبل ---':'يجب أن يبدأ الملف بـ --- في السطر الأول';
  else{close=lines.indexOf('---',1);if(close===-1)hr='الترويسة غير مغلقة بسطر ---';}
  const hOk=!hr,fm=parseFM(hOk?lines.slice(1,close):[]);
  const yr=!hOk?'أصلح الترويسة أولاً':fm.hasTab?'يُمنع استخدام Tab داخل الترويسة':fm.unbal?'علامات التنصيص غير متوازنة':fm.bad||(fm.dups.length?`تكرار المفتاح "${fm.dups[0]}"`:'');
  const nv=has(fm.map,'name')?fm.map.name:'';
  const nr=!hOk?'الترويسة غير صالحة':(!has(fm.map,'name')||!String(fm.rawMap.name||'').trim())?'حقل name مفقود':nv.length>64?`الطول (${nv.length}) > 64`:!NAME_RE.test(nv)?'أحرف صغيرة وأرقام وشرطات (-) فقط بدون مسافات أو _':'';
  const hd=has(fm.map,'description'),rd=hd?String(fm.rawMap.description||'').trim():'',dv=hd?String(fm.map.description||''):'';
  const dbl=rd.startsWith('"')&&rd.endsWith('"')&&rd.length>=2;
  const dr=!hOk?'الترويسة غير صالحة':(!hd||!dv.trim())?'حقل description مفقود أو فارغ':dv.length>1024?`الطول (${dv.length}) > 1024`:(rd.startsWith('"')&&!dblEscOk(rd))?'استخدم \\" للهروب من التنصيص الداخلي':((SPEC_RE.test(dv)||START_RE.test(rd))&&!dbl)?'الرموز الخاصة (: # [ {) تتطلب تنصيص "..."':'';
  const body=hOk?lines.slice(close+1).join('\n'):'';
  const br=!hOk?'لا يوجد خط إغلاق ---':!body.trim()?'جسم التعليمات Markdown فارغ':'';
  const checks=[
   {id:'header',label:'بداية وإغلاق الترويسة ---',passed:hOk,reason:hr},
   {id:'yaml',label:'سلامة صياغة YAML',passed:!yr,reason:yr},
   {id:'name',label:'حقل name (kebab-case ≤ 64)',passed:!nr,reason:nr},
   {id:'description',label:'حقل description (آمن ≤ 1024)',passed:!dr,reason:dr},
   {id:'body',label:'جسم التعليمات Markdown',passed:!br,reason:br}
  ];
  return{valid:checks.every(c=>c.passed),checks,parsed:{name:nv,description:dv,body}};
 }
 function autoFix(rawText,fb=''){
  const lines=String(rawText??'').replace(/\uFEFF/g,'').replace(/\r\n?/g,'\n').replace(/\t/g,'  ').replace(/^\s*\n+/,'').split('\n');
  let i=0;while(i<lines.length&&!lines[i].trim())i++;
  const tl=lines.slice(i),fm={},ex=[];let body='';
  if(tl.length&&tl[0].trim()==='---'){
   let ci=-1;for(let j=1;j<tl.length;j++)if(tl[j].trim()==='---'){ci=j;break;}
   if(ci!==-1){
    for(const ln of tl.slice(1,ci)){const m=ln.match(/^([A-Za-z0-9_-]+)\s*:(.*)$/);if(m&&!has(fm,m[1])){fm[m[1]]=m[2].trim();if(m[1]!=='name'&&m[1]!=='description')ex.push(m[1]);}}
    body=tl.slice(ci+1).join('\n').trim();
   }else body=tl.slice(1).join('\n').trim();
  }else body=tl.join('\n').trim();
  const hm=body.match(/^#+\s*(.+)$/m);
  const cn=toKebabName(fm.name?unquote(fm.name):(hm?hm[1]:fb),fb||'custom-skill');
  let id=fm.description?unquote(fm.description):'';
  if(!id){const fl=body.split('\n').map(x=>x.trim()).find(x=>x&&!x.startsWith('#')&&!x.startsWith('```'));id=fl?fl.slice(0,180):'وصف المهارة ومتى يتم استخدامها';}
  const out=[`name: ${cn}`,`description: ${quoteYamlDouble(id)}`];
  for(const k of ex){const v=unquote(fm[k]);out.push(`${k}: ${SPEC_RE.test(v)||START_RE.test(fm[k])?quoteYamlDouble(v):v}`);}
  return`---\n${out.join('\n')}\n---\n\n${body||`# ${cn}\n\nاكتب تعليمات المهارة هنا.`}\n`;
 }
 const buildStructured=({name='',description='',body=''})=>{
  const cn=String(name).replace(/[\r\n\t]/g,'').trim(),rd=String(description).replace(/[\r\n\t]+/g,' ').trim();
  const cb=String(body).replace(/\uFEFF/g,'').replace(/\r\n?/g,'\n').trim();
  return`---\nname: ${cn}\ndescription: ${rd?quoteYamlDouble(rd):''}\n---\n\n${cb}${cb?'\n':''}`;
 };
 const toExportBytes=t=>enc.encode(String(t??'').replace(/\uFEFF/g,'').replace(/\r\n?/g,'\n'));
 window.SkillValidator={validate,autoFix,toKebabName,quoteYamlDouble,buildStructured,toExportBytes};
})();
