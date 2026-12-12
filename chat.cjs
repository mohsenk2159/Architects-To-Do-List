"use strict";
// Private, local office messaging. Attachments are deliberately temporary and
// kept outside the document store; office backups preserve messages, not blobs.
const fs=require("node:fs"),fsp=fs.promises,path=require("node:path"),crypto=require("node:crypto");
const MiB=1024*1024,GiB=1024*MiB,LOW_SPACE=10*GiB,PRESENCE_TTL=65000,IDLE_TTL=5*60000,PENDING_TTL=30*60000,DELETE_WINDOW=60000,EDIT_WINDOW=15*60000;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const STATUSES=new Set(["ONLINE","BUSY","DND","AWAY","OFFLINE"]),FONTS=new Set(["vazir","tahoma","arial","system"]);
const MARKER=".architects-chat-owner.json",BLOB=/^([a-f0-9-]{36})\.chatblob$/,STAGE=/^([a-f0-9-]{36})\.chatblob\.expired-([a-f0-9-]{36})$/;
const TYPES=Object.freeze({".pdf":"application/pdf",".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",".gif":"image/gif",".txt":"text/plain",".csv":"text/csv",".doc":"application/msword",".docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document",".xls":"application/vnd.ms-excel",".xlsx":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",".ppt":"application/vnd.ms-powerpoint",".pptx":"application/vnd.openxmlformats-officedocument.presentationml.presentation",".odt":"application/vnd.oasis.opendocument.text",".ods":"application/vnd.oasis.opendocument.spreadsheet",".zip":"application/zip",".7z":"application/x-7z-compressed",".rar":"application/vnd.rar",".dwg":"application/acad",".dxf":"application/dxf",".rvt":"application/octet-stream",".rfa":"application/octet-stream",".ifc":"application/octet-stream",".skp":"application/octet-stream",".3dm":"application/octet-stream",".obj":"application/octet-stream",".stl":"application/octet-stream",".max":"application/octet-stream",".mp3":"audio/mpeg",".wav":"audio/wav",".ogg":"audio/ogg",".webm":"audio/webm",".m4a":"audio/mp4",".mp4":"video/mp4"});
function zipMagic(b){return b.length>=4&&b[0]===0x50&&b[1]===0x4b&&((b[2]===0x03&&b[3]===0x04)||(b[2]===0x05&&b[3]===0x06)||(b[2]===0x07&&b[3]===0x08));}
function mp4Magic(b){return b.length>=12&&b.subarray(4,8).toString("ascii")==="ftyp";}
const MAGIC=Object.freeze({
  ".pdf":b=>b.subarray(0,5).toString("ascii")==="%PDF-",
  ".png":b=>b.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex")),
  ".jpg":b=>b.subarray(0,3).equals(Buffer.from("ffd8ff","hex")),".jpeg":b=>b.subarray(0,3).equals(Buffer.from("ffd8ff","hex")),
  ".webp":b=>b.length>=12&&b.subarray(0,4).toString("ascii")==="RIFF"&&b.subarray(8,12).toString("ascii")==="WEBP",
  ".gif":b=>["GIF87a","GIF89a"].includes(b.subarray(0,6).toString("ascii")),
  ".doc":b=>b.subarray(0,8).equals(Buffer.from("d0cf11e0a1b11ae1","hex")),
  ".docx":zipMagic,".xlsx":zipMagic,".pptx":zipMagic,".odt":zipMagic,".ods":zipMagic,".zip":zipMagic,
  ".7z":b=>b.subarray(0,6).equals(Buffer.from("377abcaf271c","hex")),
  ".rar":b=>b.subarray(0,7).equals(Buffer.from("526172211a0700","hex"))||b.subarray(0,8).equals(Buffer.from("526172211a070100","hex")),
  ".dwg":b=>/^AC\d{4}$/.test(b.subarray(0,6).toString("ascii")),
  ".mp3":b=>b.subarray(0,3).toString("ascii")==="ID3"||(b.length>=2&&b[0]===0xff&&(b[1]&0xe0)===0xe0),
  ".wav":b=>b.length>=12&&b.subarray(0,4).toString("ascii")==="RIFF"&&b.subarray(8,12).toString("ascii")==="WAVE",
  ".ogg":b=>b.subarray(0,4).toString("ascii")==="OggS",
  ".webm":b=>b.subarray(0,4).equals(Buffer.from("1a45dfa3","hex")),
  ".m4a":mp4Magic,".mp4":mp4Magic
});
function validChatFile(bytes,name){if(!Buffer.isBuffer(bytes)||typeof name!=="string")return false;const ext=path.extname(name).toLowerCase(),check=MAGIC[ext];if(check)return check(bytes);if(ext===".txt"||ext===".csv")return bytes.length>0&&!bytes.subarray(0,2).equals(Buffer.from("4d5a","hex"));return true;}
function createChat(ctx){
  const {getDb,dataDir,assert,id,now,isOwner,find,afterCommit,onRollback}=ctx;
  const present=new Map(),pending=new Map(),rate=new Map(),events=new Map();let pendingBytes=0,lastCleanup=0,cleanupError="";
  const MAX_SSE_TOTAL=200,MAX_SSE_PER_USER=5,SSE_KEEPALIVE_MS=20000;
  function sseCount(){let n=0;for(const set of events.values())n+=set.size;return n;}
  function closeEntry(entry){
    if(!entry||entry.closed)return;
    entry.closed=true;clearInterval(entry.timer);
    const set=events.get(entry.userId);
    if(set){set.delete(entry);if(!set.size)events.delete(entry.userId);}
    try{if(!entry.res.writableEnded&&!entry.res.destroyed)entry.res.end();}catch{}
  }
  function writeSse(entry,event,data){
    if(entry.closed||entry.res.writableEnded||entry.res.destroyed)return false;
    try{entry.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);return true;}catch{closeEntry(entry);return false;}
  }
  function subscribe(u,sessionKey,req,res){
    u=person(u);assert(typeof sessionKey==="string"&&sessionKey.length<=256&&sessionKey,"نشست معتبر نیست.",401);
    let set=events.get(u.id);
    if(set&&set.size>=MAX_SSE_PER_USER){const oldest=set.values().next().value;if(oldest)closeEntry(oldest);}
    assert(sseCount()<MAX_SSE_TOTAL,"ظرفیت اتصال‌های زنده گفت‌وگو پر است؛ کمی بعد تلاش کنید.",429);
    req.setTimeout?.(0);req.socket?.setTimeout?.(0);res.setTimeout?.(0);
    res.writeHead(200,{"Content-Type":"text/event-stream; charset=utf-8","Cache-Control":"no-cache, no-transform","Connection":"keep-alive","X-Accel-Buffering":"no"});
    if(!set)events.set(u.id,set=new Set());
    const entry={userId:u.id,sessionKey,req,res,closed:false,timer:null};set.add(entry);
    entry.timer=setInterval(()=>{
      if(entry.closed||!sessionLive(sessionKey,u.id)){closeEntry(entry);return;}
      try{entry.res.write(": keepalive\n\n");}catch{closeEntry(entry);}
    },SSE_KEEPALIVE_MS);
    entry.timer.unref?.();
    const onClose=()=>closeEntry(entry);
    req.on("close",onClose);res.on("close",onClose);res.on("error",onClose);
    writeSse(entry,"ready",{available:allowed(u),enabled:state().settings.enabled,at:now()});
    return entry;
  }
  function notifyUsers(userIds,event,payloadOrFactory){
    for(const uid of new Set(userIds)){
      if(!uid)continue;
      const set=events.get(uid);if(!set||!set.size)continue;
      if(event!=="settings"&&!allowed({id:uid}))continue;
      for(const entry of [...set]){
        if(!sessionLive(entry.sessionKey,uid)){closeEntry(entry);continue;}
        const data=typeof payloadOrFactory==="function"?payloadOrFactory(uid):payloadOrFactory;
        if(data!==undefined)writeSse(entry,event,data);
      }
    }
  }
  function notifyAllowed(event,payloadOrFactory){notifyUsers([...events.keys()],event,payloadOrFactory);}
  function closeEvents(){for(const set of [...events.values()])for(const entry of [...set])closeEntry(entry);}
  const defaultPath=path.join(dataDir,"chat-files");
  const empty=()=>({version:1,settings:{version:1,enabled:false,allowedUserIds:[],maxFileMB:20,retentionDays:7,storagePath:defaultPath},preferences:{},roots:[],attachments:[],messages:[]});
  function state(write=false){const db=getDb();if(!db.chat&&write)db.chat=empty();const s=db.chat||empty();assert(s.version===1&&s.settings&&Array.isArray(s.messages)&&Array.isArray(s.attachments)&&Array.isArray(s.roots)&&s.preferences&&typeof s.preferences==="object"&&!Array.isArray(s.preferences),"اطلاعات گفت‌وگو معتبر نیست؛ پشتیبان را بررسی کنید.",500);return s;}
  function person(u){const p=u&&find("employees",u.id);assert(p?.active===true,"حساب کاربری غیرفعال است.",403);return p;}
  function owner(u){const p=person(u);assert(isOwner(p),"فقط مدیر دفتر می‌تواند تنظیمات گفت‌وگو را تغییر دهد.",403);return p;}
  function allowed(u){const p=u&&find("employees",u.id),c=state().settings;return !!(p?.active===true&&c.enabled&&(isOwner(p)||c.allowedUserIds.includes(p.id)));}
  function access(u){const p=person(u);assert(allowed(p),"گفت‌وگو غیرفعال است یا مجوز استفاده از آن را ندارید.",403);return p;}
  function peer(u,peerId,send=false){access(u);assert(typeof peerId==="string"&&UUID.test(peerId)&&peerId!==u.id,"همکار مقصد معتبر نیست.");const p=find("employees",peerId)||(!send&&(getDb().history?.employees||[]).find(e=>e.id===peerId));assert(p,"همکار یافت نشد.",404);if(send)assert(p.active===true&&allowed(p)&&p.login&&p.passwordHash,"این همکار در حال حاضر مجوز یا حساب فعال گفت‌وگو ندارد.",403);return p;}
  function throttle(key,limit,window=60000){const t=Date.now(),r=rate.get(key);if(rate.size>10000)for(const [k,v]of rate)if(v.until<t)rate.delete(k);if(!r||r.until<t){rate.set(key,{count:1,until:t+window});return;}assert(r.count<limit,"تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.",429);r.count++;}
  function safe(p){return{id:p.id,name:p.name||"",englishName:p.englishName||"",title:p.title||"",photoUrl:p.photoFileId&&p.active===true?`/api/employees/${encodeURIComponent(p.id)}/photo?v=${Number(p.version)||1}`:""};}
  function preference(uid){return state().preferences[uid]||"ONLINE";}
  function sessionLive(key,uid){return !ctx.isSessionActive||ctx.isSessionActive(key,uid);}
  function presence(uid){const pref=preference(uid);if(!allowed({id:uid})||pref==="OFFLINE")return{status:"OFFLINE",online:false};const tabs=present.get(uid),t=Date.now();if(!tabs)return{status:"OFFLINE",online:false};for(const [key,value]of tabs)if(t-value.at>PRESENCE_TTL||!sessionLive(key,uid))tabs.delete(key);if(!tabs.size){present.delete(uid);return{status:"OFFLINE",online:false};}const active=Math.max(...[...tabs.values()].map(x=>x.activeAt));return{status:pref==="ONLINE"&&t-active>IDLE_TTL?"AWAY":pref,online:true};}
  function disconnectSession(key){
    for(const set of [...events.values()])for(const entry of [...set])if(entry.sessionKey===key)closeEntry(entry);
    for(const [uid,tabs]of [...present]){
      if(!tabs.has(key))continue;
      const before=presence(uid);
      tabs.delete(key);if(!tabs.size)present.delete(uid);
      const after=presence(uid);
      if(after.status!==before.status||after.online!==before.online)notifyAllowed("presence",{userId:uid,...after});
    }
  }
  function forgetUser(uid){
    const set=events.get(uid);if(set)for(const entry of [...set])closeEntry(entry);
    const had=present.has(uid);present.delete(uid);
    if(had)notifyAllowed("presence",{userId:uid,status:"OFFLINE",online:false});
  }
  function heartbeat(u,input={},sessionKey=""){u=access(u);assert(input&&typeof input==="object"&&!Array.isArray(input),"درخواست حضور معتبر نیست.");assert(input.status===undefined||STATUSES.has(input.status),"وضعیت حضور معتبر نیست.");assert(input.active===undefined||typeof input.active==="boolean","وضعیت فعالیت معتبر نیست.");assert(typeof sessionKey==="string"&&sessionKey.length<=256&&sessionKey,"نشست حضور معتبر نیست.");const before=presence(u.id);if(input.status!==undefined&&preference(u.id)!==input.status)state(true).preferences[u.id]=input.status;const tick=()=>{let tabs=present.get(u.id);if(!tabs)present.set(u.id,tabs=new Map());const t=Date.now(),prior=tabs.get(sessionKey);tabs.set(sessionKey,{at:t,activeAt:input.active===false?(prior?.activeAt||t-IDLE_TTL-1):t});const after=presence(u.id);if(after.status!==before.status||after.online!==before.online)notifyAllowed("presence",{userId:u.id,...after,preference:preference(u.id)});};afterCommit(tick);return{...presence(u.id),preference:preference(u.id)};}
  function unread(u){const groups=new Map();for(const m of state().messages)if(m.recipientId===u.id&&!m.readAt&&!m.deletedAt){let row=groups.get(m.senderId);if(!row)groups.set(m.senderId,row={peerId:m.senderId,count:0,lastMessageAt:m.createdAt});row.count++;if(m.createdAt>row.lastMessageAt)row.lastMessageAt=m.createdAt;}return[...groups.values()].sort((a,b)=>b.lastMessageAt.localeCompare(a.lastMessageAt));}
  const total=rows=>rows.reduce((n,r)=>n+r.count,0);
  function bootstrap(u){u=person(u);const c=state().settings,available=allowed(u),notifications=available?unread(u):[];return{enabled:c.enabled,available,unreadTotal:total(notifications),notifications,presence:available?{...presence(u.id),preference:preference(u.id)}:{status:"OFFLINE",online:false,preference:preference(u.id)},...(isOwner(u)?{settings:structuredClone(c),storage:storage()}:{}),maxFileMB:available?c.maxFileMB:undefined,retentionDays:available?c.retentionDays:undefined};}
  function getParam(params,name,fallback=""){return params instanceof URLSearchParams?params.get(name)??fallback:params?.[name]??fallback;}
  function directory(u,params={}){u=access(u);const q=String(getParam(params,"search")).trim().toLocaleLowerCase(),sort=getParam(params,"sort","name"),onlineOnly=[true,"true","1",1].includes(getParam(params,"onlineOnly",false));assert(q.length<=200&&["name","surname","online"].includes(sort),"جستجو یا ترتیب همکاران معتبر نیست.");const unreadRows=unread(u),counts=new Map(unreadRows.map(r=>[r.peerId,r.count])),last=new Map();for(const m of state().messages)if(!m.deletedAt&&(m.senderId===u.id||m.recipientId===u.id)){const other=m.senderId===u.id?m.recipientId:m.senderId;if(!last.has(other)||m.createdAt>last.get(other))last.set(other,m.createdAt);}let employees=getDb().employees.filter(p=>p.active===true&&p.id!==u.id).map(p=>({...safe(p),...presence(p.id),chatAllowed:allowed(p)&&!!p.login&&!!p.passwordHash,unreadCount:counts.get(p.id)||0,lastMessageAt:last.get(p.id)||null})).filter(p=>(!q||[p.name,p.englishName,p.title].some(v=>String(v).toLocaleLowerCase().includes(q)))&&(!onlineOnly||p.online));const collator=new Intl.Collator("fa",{numeric:true,sensitivity:"base"}),surname=name=>String(name).trim().split(/\s+/).at(-1)||"";employees.sort((a,b)=>(sort==="online"?Number(b.online)-Number(a.online):0)||(sort==="surname"?collator.compare(surname(a.name),surname(b.name)):0)||collator.compare(a.name,b.name)||a.id.localeCompare(b.id));return{employees,self:{...safe(u),...presence(u.id),preference:preference(u.id)},unreadTotal:total(unreadRows)};}
  function attachmentPublic(a){const expired=!!a.deletedAt||Date.parse(a.createdAt)+state().settings.retentionDays*86400000<=Date.now();return{id:a.id,name:a.name,mime:a.mime,size:a.size,kind:a.kind,createdAt:a.createdAt,expiresAt:new Date(Date.parse(a.createdAt)+state().settings.retentionDays*86400000).toISOString(),deletedAt:a.deletedAt||null,available:!expired};}
  function messagePublic(m,u){const t=Date.now(),created=Date.parse(m.createdAt),own=m.senderId===u?.id,live=!m.deletedAt,age=t-created;return{id:m.id,senderId:m.senderId,recipientId:m.recipientId,text:live?m.text:"",style:live?{...m.style}:{},attachments:live?m.attachmentIds.map(fid=>state().attachments.find(a=>a.id===fid)).filter(Boolean).map(attachmentPublic):[],createdAt:m.createdAt,readAt:m.readAt||null,clientId:m.clientId||null,editedAt:m.editedAt||null,deletedAt:m.deletedAt||null,canEdit:own&&live&&age>=0&&age<=EDIT_WINDOW,canDelete:own&&live&&age>=0&&age<=DELETE_WINDOW,editUntil:new Date(created+EDIT_WINDOW).toISOString(),deleteUntil:new Date(created+DELETE_WINDOW).toISOString(),serverNow:new Date(t).toISOString()};}
  function messages(u,peerId,params={}){
    u=access(u);const syncAt=new Date(Date.now()).toISOString(),p=peer(u,peerId),limit=Number(getParam(params,"limit",50)),before=getParam(params,"before"),changedSince=getParam(params,"changedSince");
    assert(Number.isInteger(limit)&&limit>=1&&limit<=100&&(!before||UUID.test(before)),"صفحه پیام‌ها معتبر نیست.");
    assert(typeof changedSince==="string"&&(!changedSince||(changedSince.length<=40&&Number.isFinite(Date.parse(changedSince)))),"زمان همگام‌سازی پیام‌ها معتبر نیست.");
    const conversation=state().messages.filter(m=>(m.senderId===u.id&&m.recipientId===peerId)||(m.recipientId===u.id&&m.senderId===peerId));
    let rows=conversation;if(before){const cut=rows.findIndex(m=>m.id===before);assert(cut>=0,"نشانگر پیام یافت نشد.",404);rows=rows.slice(0,cut);}
    const sliced=rows.slice(-limit),since=changedSince?Date.parse(changedSince):null,changes=since===null?[]:conversation.filter(m=>[m.editedAt,m.deletedAt].some(at=>at&&Date.parse(at)>=since));
    return{peer:{...safe(p),...presence(p.id),chatAllowed:allowed(p)&&p.active===true&&!!p.login&&!!p.passwordHash},messages:sliced.map(m=>messagePublic(m,u)),nextBefore:rows.length>limit?sliced[0].id:null,changes:changes.map(m=>messagePublic(m,u)),syncAt};
  }
  function send(u,peerId,input){u=access(u);peer(u,peerId,true);assert(input&&typeof input==="object"&&!Array.isArray(input),"پیام معتبر نیست.");if(input.clientId!==undefined){assert(UUID.test(input.clientId),"شناسه ارسال معتبر نیست.");const old=state().messages.find(m=>m.senderId===u.id&&m.clientId===input.clientId);if(old){assert(old.recipientId===peerId,"شناسه ارسال پیش‌تر برای گفت‌وگوی دیگری استفاده شده است.",409);return messagePublic(old,u);}}
    throttle("send:"+u.id,90);const text=input.text??"",ids=input.attachmentIds??[];assert(typeof text==="string"&&text.length<=10000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text),"متن پیام باید حداکثر ۱۰٬۰۰۰ نویسه و بدون نویسه کنترلی باشد.");assert(Array.isArray(ids)&&ids.length<=8&&new Set(ids).size===ids.length&&ids.every(x=>typeof x==="string"&&UUID.test(x)),"پیوست‌های پیام معتبر نیستند.");assert(text.trim()||ids.length,"متن یا فایل برای ارسال لازم است.");const style={fontFamily:"vazir",fontSize:16,color:"#172b3a",...(input.style||{})};assert(input.style===undefined||(input.style&&typeof input.style==="object"&&!Array.isArray(input.style)),"قالب پیام معتبر نیست.");assert(FONTS.has(style.fontFamily)&&Number.isInteger(style.fontSize)&&style.fontSize>=10&&style.fontSize<=24&&typeof style.color==="string"&&/^#[0-9a-f]{6}$/i.test(style.color),"فونت، رنگ یا اندازه متن معتبر نیست.");const s=state(true),attachments=ids.map(fid=>{const a=s.attachments.find(x=>x.id===fid);assert(a&&a.senderId===u.id&&a.recipientId===peerId&&!a.messageId&&!a.deletedAt&&Date.parse(a.createdAt)+PENDING_TTL>Date.now(),"پیوست قابل ارسال نیست یا به این گفت‌وگو تعلق ندارد.",403);verifiedFile(a);return a;});assert(attachments.reduce((n,a)=>n+a.size,0)<=s.settings.maxFileMB*MiB,"مجموع فایل‌های همین ارسال از سقف تعیین‌شده بیشتر است.",413);assert(s.messages.length<50000&&Buffer.byteLength(JSON.stringify(getDb()))+Buffer.byteLength(text)+16384<=16*MiB,"ظرفیت پیام‌های این نصب تکمیل شده است؛ با مدیر دفتر هماهنگ کنید.",413);const m={id:id(),senderId:u.id,recipientId:peerId,text:text.trim(),style:{fontFamily:style.fontFamily,fontSize:style.fontSize,color:style.color.toLowerCase()},attachmentIds:[...ids],clientId:input.clientId||null,createdAt:now(),readAt:null,editedAt:null,deletedAt:null};s.messages.push(m);for(const a of attachments)a.messageId=m.id;afterCommit(()=>notifyUsers([u.id,peerId],"message",uid=>({type:"created",senderId:u.id,recipientId:peerId,message:messagePublic(m,{id:uid})})));return messagePublic(m,u);
  }
  function ownMessage(u,messageId){u=access(u);assert(typeof messageId==="string"&&UUID.test(messageId),"پیام یافت نشد.",404);const m=state().messages.find(m=>m.id===messageId);assert(m&&m.senderId===u.id,"فقط فرستنده می‌تواند پیام خودش را تغییر دهد.",403);return{u,m};}
  function withinWindow(m,milliseconds,label){const t=Date.now(),age=t-Date.parse(m.createdAt);assert(Number.isFinite(age)&&age>=0&&age<=milliseconds,`مهلت ${label} این پیام تمام شده است.`,409);return new Date(t).toISOString();}
  function editMessage(u,messageId,input){const target=ownMessage(u,messageId);u=target.u;const m=target.m;assert(!m.deletedAt,"پیام حذف شده است و قابل ویرایش نیست.",409);const editedAt=withinWindow(m,EDIT_WINDOW,"پانزده‌دقیقه‌ای ویرایش");assert(input&&typeof input==="object"&&!Array.isArray(input)&&Object.keys(input).every(k=>["text","style"].includes(k)),"اطلاعات ویرایش پیام معتبر نیست.");const text=input.text;assert(typeof text==="string"&&text.length<=10000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text),"متن پیام باید حداکثر ۱۰٬۰۰۰ نویسه و بدون نویسه کنترلی باشد.");assert(text.trim()||m.attachmentIds.length,"متن پیام نمی‌تواند خالی باشد.");assert(input.style===undefined||(input.style&&typeof input.style==="object"&&!Array.isArray(input.style)&&Object.keys(input.style).every(k=>["fontFamily","fontSize","color"].includes(k))),"قالب پیام معتبر نیست.");const style={...m.style,...input.style};assert(FONTS.has(style.fontFamily)&&Number.isInteger(style.fontSize)&&style.fontSize>=10&&style.fontSize<=24&&typeof style.color==="string"&&/^#[0-9a-f]{6}$/i.test(style.color),"فونت، رنگ یا اندازه متن معتبر نیست.");const normalized={fontFamily:style.fontFamily,fontSize:style.fontSize,color:style.color.toLowerCase()};throttle("edit:"+u.id,90);if(m.text!==text.trim()||JSON.stringify(m.style)!==JSON.stringify(normalized)){assert(Buffer.byteLength(JSON.stringify(getDb()))+Math.max(0,Buffer.byteLength(text)-Buffer.byteLength(m.text))+1024<=16*MiB,"ظرفیت اطلاعات گفت‌وگو تکمیل شده است.",413);m.text=text.trim();m.style=normalized;m.editedAt=editedAt;afterCommit(()=>notifyUsers([m.senderId,m.recipientId],"message",uid=>({type:"edited",senderId:m.senderId,recipientId:m.recipientId,message:messagePublic(m,{id:uid})})));}return messagePublic(m,u);}
  function deleteMessage(u,messageId){const target=ownMessage(u,messageId);u=target.u;const m=target.m;if(m.deletedAt)return messagePublic(m,u);const at=withinWindow(m,DELETE_WINDOW,"یک‌دقیقه‌ای حذف");throttle("delete:"+u.id,90);for(const fid of m.attachmentIds){const a=state().attachments.find(a=>a.id===fid);if(!a||a.deletedAt)continue;try{stageRemoval(a);}catch{afterCommit(()=>{cleanupError="حذف برخی فایل‌ها هنوز انجام نشده است؛ سرور دوباره تلاش می‌کند.";lastCleanup=0;});}a.deletedAt=at;a.deleteReason="MESSAGE_DELETED";}m.text="";m.style={fontFamily:"vazir",fontSize:16,color:"#172b3a"};m.deletedAt=at;afterCommit(()=>notifyUsers([m.senderId,m.recipientId],"message",uid=>({type:"deleted",senderId:m.senderId,recipientId:m.recipientId,message:messagePublic(m,{id:uid})})));return messagePublic(m,u);}
  function markRead(u,peerId,input={}){u=access(u);peer(u,peerId);assert(input&&typeof input.throughId==="string"&&UUID.test(input.throughId),"آخرین پیام نمایش‌داده‌شده را مشخص کنید.");const s=state(true),index=s.messages.findIndex(m=>m.id===input.throughId&&((m.senderId===peerId&&m.recipientId===u.id)||(m.senderId===u.id&&m.recipientId===peerId)));assert(index>=0,"پیام مشاهده‌شده یافت نشد.",404);const at=now(),updatedIds=[];for(let i=0;i<=index;i++){const m=s.messages[i];if(m.senderId===peerId&&m.recipientId===u.id&&!m.readAt&&!m.deletedAt){m.readAt=at;updatedIds.push(m.id);}}const unreadTotal=total(unread(u));if(updatedIds.length)afterCommit(()=>notifyUsers([u.id,peerId],"read",uid=>({readerId:u.id,peerId,throughId:input.throughId,readAt:at,messageIds:updatedIds,unreadTotal:uid===u.id?unreadTotal:undefined})));return{ok:true,count:updatedIds.length,unreadTotal};}
  function validatePathDeclaration(value){assert(typeof value==="string"&&value.trim()&&value.length<=600&&!/[\x00-\x1f]/.test(value)&&path.isAbsolute(value),"مسیر کامل یک پوشه محلی روی سرور را وارد کنید.");const root=path.resolve(value.trim()),norm=v=>process.platform==="win32"?path.resolve(v).toLowerCase():path.resolve(v),inside=(parent,child)=>{const r=path.relative(norm(parent),norm(child));return !r||(!r.startsWith(".."+path.sep)&&r!==".."&&!path.isAbsolute(r));};assert(root!==path.parse(root).root&&!/^\\\\/.test(root),"ریشه درایو یا مسیر شبکه برای ذخیره گفت‌وگو مجاز نیست.");assert(!inside(__dirname,root)&&!inside(root,__dirname),"پوشه گفت‌وگو را خارج از پوشه نصب برنامه انتخاب کنید.");assert(norm(root)!==norm(dataDir)&&!inside(root,dataDir),"پوشه اصلی اطلاعات برای فایل موقت مجاز نیست.");for(const name of["files","backups"])assert(!inside(path.join(dataDir,name),root)&&!inside(root,path.join(dataDir,name)),"پوشه اسناد یا پشتیبان برای فایل موقت مجاز نیست.");return root;}
  function normalizePath(value){const root=validatePathDeclaration(value);checkAncestors(root);return root;}
  function checkAncestors(root){let walk=path.parse(root).root;for(const part of path.relative(walk,root).split(path.sep).filter(Boolean)){walk=path.join(walk,part);if(fs.existsSync(walk)){const stat=fs.lstatSync(walk);assert(stat.isDirectory()&&!stat.isSymbolicLink(),"مسیر ذخیره باید یک پوشه واقعی و بدون پیوند باشد.",409);}else break;}}
  function markerIdentity(){return getDb().security?.officeId||crypto.createHash("sha256").update(path.resolve(dataDir)).digest("hex");}
  function markerOK(root){const filename=path.join(root,MARKER);assert(fs.existsSync(filename),"شناسه پوشه فایل‌های گفت‌وگو یافت نشد؛ مسیر ذخیره را بررسی کنید.",409);const stat=fs.lstatSync(filename);assert(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=2048,"شناسه پوشه گفت‌وگو معتبر نیست.",409);let value;try{value=JSON.parse(fs.readFileSync(filename,"utf8"));}catch{assert(false,"شناسه پوشه گفت‌وگو معتبر نیست.",409);}assert(value?.format==="office-private-chat-v1"&&value.officeId===markerIdentity(),"این پوشه متعلق به گفت‌وگوی نصب دیگری است.",409);}
  function prepareRoot(root){root=normalizePath(root);const existed=fs.existsSync(root),marker=path.join(root,MARKER);fs.mkdirSync(root,{recursive:true,mode:0o700});checkAncestors(root);if(fs.existsSync(marker))markerOK(root);else{assert(!fs.readdirSync(root).some(n=>BLOB.test(n)||STAGE.test(n)),"این پوشه فایل‌های گفت‌وگوی بدون شناسه دارد؛ پوشه دیگری انتخاب کنید.",409);fs.writeFileSync(marker,JSON.stringify({format:"office-private-chat-v1",officeId:markerIdentity()}),{flag:"wx",mode:0o600});onRollback(()=>{try{fs.unlinkSync(marker);}catch{}if(!existed)try{fs.rmdirSync(root);}catch{}});}let r=state(true).roots.find(r=>r.path===root);if(!r){r={id:id(),path:root,createdAt:now()};state(true).roots.push(r);}return r;}
  function rootFor(a){assert(a&&UUID.test(a.id)&&UUID.test(a.rootId),"شناسه فایل گفت‌وگو معتبر نیست.",409);const r=state().roots.find(r=>r.id===a.rootId);assert(r,"پوشه فایل گفت‌وگو یافت نشد.",404);normalizePath(r.path);markerOK(r.path);return r.path;}
  function verifiedFile(a){const root=rootFor(a),filename=path.join(root,a.id+".chatblob");assert(fs.existsSync(filename),"فایل موقت حذف شده یا در دسترس نیست.",410);const stat=fs.lstatSync(filename);assert(stat.isFile()&&!stat.isSymbolicLink()&&stat.size===a.size,"فایل موقت معتبر نیست.",410);return filename;}
  function stageRemoval(a){const root=rootFor(a),original=path.join(root,a.id+".chatblob"),stage=original+".expired-"+id();if(!fs.existsSync(original))return;const stat=fs.lstatSync(original);assert(stat.isFile()&&!stat.isSymbolicLink(),"فایل موقت معتبر نیست.",409);fs.renameSync(original,stage);onRollback(()=>{if(fs.existsSync(stage)&&!fs.existsSync(original))fs.renameSync(stage,original);});afterCommit(()=>{try{fs.unlinkSync(stage);}catch{cleanupError="حذف برخی فایل‌ها به علت باز بودن فایل یا مجوز پوشه ناموفق بود؛ دوباره تلاش می‌شود.";lastCleanup=0;}});}
  function blobExists(a){const r=state().roots.find(x=>x.id===a?.rootId);if(!r)return false;try{normalizePath(r.path);markerOK(r.path);return fs.existsSync(path.join(r.path,a.id+".chatblob"));}catch{return false;}}
  function attachmentStatus(a,retentionMs,t){if(a.deletedAt)return "DELETED";const ttl=a.messageId?retentionMs:PENDING_TTL;if(Date.parse(a.createdAt)+ttl<=t)return "EXPIRED";return a.messageId?"ACTIVE":"PENDING";}
  function employeeLookup(){const map=new Map();for(const e of getDb().history?.employees||[])map.set(e.id,e);for(const e of getDb().employees||[])map.set(e.id,e);return map;}
  function adminAttachmentRow(a,retentionMs,empMap,t){
    const ttl=a.messageId?retentionMs:PENDING_TTL,created=Date.parse(a.createdAt),status=attachmentStatus(a,retentionMs,t),onDisk=blobExists(a);
    const sender=empMap.get(a.senderId),recipient=empMap.get(a.recipientId);
    return{id:a.id,name:a.name,mime:a.mime,kind:a.kind,size:a.size,createdAt:a.createdAt,expiresAt:new Date(created+ttl).toISOString(),deletedAt:a.deletedAt||null,deleteReason:a.deleteReason||null,status,onDisk,attached:!!a.messageId,senderId:a.senderId,recipientId:a.recipientId,senderName:sender?.name||"همکار",senderEnglishName:sender?.englishName||"",recipientName:recipient?.name||"همکار",recipientEnglishName:recipient?.englishName||""};
  }
  function adminAttachments(u,params={}){
    u=owner(u);
    const statusFilter=String(getParam(params,"status","stored")),kindFilter=String(getParam(params,"kind","all")),sort=String(getParam(params,"sort","largest")),search=String(getParam(params,"search","")).trim().toLocaleLowerCase(),limit=Number(getParam(params,"limit",500));
    assert(["stored","all","ACTIVE","EXPIRED","PENDING","DELETED"].includes(statusFilter),"فیلتر وضعیت فایل معتبر نیست.");
    assert(["all","FILE","VOICE"].includes(kindFilter),"فیلتر نوع فایل معتبر نیست.");
    assert(["largest","smallest","newest","oldest","expiring"].includes(sort),"ترتیب نمایش فایل معتبر نیست.");
    assert(search.length<=200,"عبارت جست‌وجو معتبر نیست.");
    assert(Number.isInteger(limit)&&limit>=1&&limit<=1000,"تعداد نمایش فایل‌ها معتبر نیست.");
    const s=state(),c=s.settings,t=Date.now(),retentionMs=c.retentionDays*86400000,empMap=employeeLookup();
    const rows=s.attachments.map(a=>adminAttachmentRow(a,retentionMs,empMap,t));
    const summary={totalRecords:rows.length,storedCount:0,deletableCount:0,activeCount:0,expiredCount:0,pendingCount:0,deletedCount:0,fileCount:0,voiceCount:0,activeBytes:0,expiredBytes:0,pendingBytes:0,reclaimableBytes:0,fileBytes:0,voiceBytes:0,usedBytes:0};
    for(const row of rows){
      const stored=!row.deletedAt||row.onDisk;
      if(stored)summary.storedCount++;
      if(!row.deletedAt||row.onDisk)summary.deletableCount++;
      if(row.status==="ACTIVE"){summary.activeCount++;summary.activeBytes+=row.size;}
      else if(row.status==="EXPIRED"){summary.expiredCount++;summary.expiredBytes+=row.size;summary.reclaimableBytes+=row.size;}
      else if(row.status==="PENDING"){summary.pendingCount++;summary.pendingBytes+=row.size;}
      else if(row.status==="DELETED"){summary.deletedCount++;if(row.onDisk)summary.reclaimableBytes+=row.size;}
      if(!row.deletedAt){summary.usedBytes+=row.size;if(row.kind==="VOICE"){summary.voiceCount++;summary.voiceBytes+=row.size;}else{summary.fileCount++;summary.fileBytes+=row.size;}}
    }
    const filtered=rows.filter(row=>{
      if(statusFilter==="stored"&&!(!row.deletedAt||row.onDisk))return false;
      if(["ACTIVE","EXPIRED","PENDING","DELETED"].includes(statusFilter)&&row.status!==statusFilter)return false;
      if(kindFilter!=="all"&&row.kind!==kindFilter)return false;
      if(search&&![row.name,row.senderName,row.senderEnglishName,row.recipientName,row.recipientEnglishName].some(v=>String(v||"").toLocaleLowerCase().includes(search)))return false;
      return true;
    });
    filtered.sort((a,b)=>{
      if(sort==="largest")return b.size-a.size||b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id);
      if(sort==="smallest")return a.size-b.size||b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id);
      if(sort==="oldest")return a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id);
      if(sort==="expiring")return a.expiresAt.localeCompare(b.expiresAt)||a.id.localeCompare(b.id);
      return b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id);
    });
    return{attachments:filtered.slice(0,limit),totalMatched:filtered.length,summary,storage:storage(),settings:{enabled:c.enabled,maxFileMB:c.maxFileMB,retentionDays:c.retentionDays,storagePath:c.storagePath,version:c.version}};
  }
  function purgeTargets(u,selectRows,requireFound=false){
    u=owner(u);
    const s=state(true),t=Date.now(),matches=selectRows(s.attachments,s.settings,t);
    if(requireFound)assert(matches.length>0,"فایل یافت نشد.",404);
    const actionable=matches.filter(a=>!a.deletedAt||blobExists(a)),batch=actionable.slice(0,500),remaining=Math.max(0,actionable.length-batch.length);
    const at=now();let removed=0,unlinkedOnly=0,freedBytes=0;const removedIds=[],affectedMessages=new Set();
    for(const a of batch){
      stageRemoval(a);
      if(!a.deletedAt){a.deletedAt=at;a.deleteReason="ADMIN_PURGE";removed++;freedBytes+=a.size;removedIds.push(a.id);if(a.messageId)affectedMessages.add(a.messageId);}
      else unlinkedOnly++;
    }
    if(removed>0)getDb().audit.push({id:id(),at,userId:u.id,actor:u.name,action:"delete",collection:"chatAttachments",recordId:removed===1?removedIds[0]:"bulk",summary:`پاکسازی ${removed} فایل موقت گفت‌وگو`});
    if(removed>0||unlinkedOnly>0)afterCommit(()=>{
      lastCleanup=0;
      for(const mid of affectedMessages){const m=state().messages.find(row=>row.id===mid);if(m&&!m.deletedAt)notifyUsers([m.senderId,m.recipientId],"message",uid=>({type:"edited",senderId:m.senderId,recipientId:m.recipientId,message:messagePublic(m,{id:uid})}));}
    });
    return{removed,unlinkedOnly,freedBytes,remaining,storage:storage()};
  }
  function adminDeleteAttachment(u,fid){
    u=owner(u);
    assert(typeof fid==="string"&&UUID.test(fid),"فایل یافت نشد.",404);
    return purgeTargets(u,list=>list.filter(a=>a.id===fid),true);
  }
  function adminPurgeAttachments(u,input={}){
    u=owner(u);
    assert(input&&typeof input==="object"&&!Array.isArray(input),"درخواست پاکسازی معتبر نیست.");
    const mode=input.mode||(Array.isArray(input.ids)?"selected":"");
    assert(["selected","expired","all"].includes(mode),"نوع پاکسازی معتبر نیست.");
    if(mode==="selected"){
      assert(Array.isArray(input.ids)&&input.ids.length>=1&&input.ids.length<=500&&new Set(input.ids).size===input.ids.length&&input.ids.every(x=>typeof x==="string"&&UUID.test(x)),"فهرست فایل‌های انتخاب‌شده معتبر نیست.");
      const selectedIds=new Set(input.ids);
      return purgeTargets(u,list=>list.filter(a=>selectedIds.has(a.id)),false);
    }
    if(mode==="expired"){
      return purgeTargets(u,(list,c,t)=>list.filter(a=>(!a.deletedAt&&Date.parse(a.createdAt)+(a.messageId?c.retentionDays*86400000:PENDING_TTL)<=t)||(!!a.deletedAt&&blobExists(a))),false);
    }
    return purgeTargets(u,list=>list.filter(a=>!a.deletedAt||blobExists(a)),false);
  }
  function spaceAt(root){let at=normalizePath(root);while(!fs.existsSync(at)){const parent=path.dirname(at);assert(parent!==at,"درایو پوشه ذخیره یافت نشد.",409);at=parent;}const st=fs.statfsSync(at,{bigint:true}),clamp=v=>Number(v>BigInt(Number.MAX_SAFE_INTEGER)?BigInt(Number.MAX_SAFE_INTEGER):v);return{freeBytes:clamp(st.bavail*st.bsize),totalBytes:clamp(st.blocks*st.bsize)};}
  function storage(){const c=state().settings;let physical=0;for(const a of state().attachments)if(!a.deletedAt)physical+=a.size;try{const bytes=spaceAt(c.storagePath);return{...bytes,usedBytes:physical,pendingBytes,lowSpace:bytes.freeBytes<=LOW_SPACE,thresholdBytes:LOW_SPACE,error:cleanupError||null};}catch{return{freeBytes:null,totalBytes:null,usedBytes:physical,pendingBytes,lowSpace:false,thresholdBytes:LOW_SPACE,error:"فضای پوشه گفت‌وگو قابل بررسی نیست؛ مسیر و مجوز نوشتن سرور را بررسی کنید."};}}
  function settings(u){owner(u);return{settings:structuredClone(state().settings),employees:getDb().employees.filter(e=>e.active===true).map(safe),storage:storage()};}
  function updateSettings(u,input){u=owner(u);assert(input&&typeof input==="object"&&!Array.isArray(input),"تنظیمات گفت‌وگو معتبر نیست.");const s=state(true),old=s.settings;assert(input.version===old.version,"تنظیمات گفت‌وگو تغییر کرده است؛ دوباره بارگیری کنید.",409);const next={...old,...Object.fromEntries(["enabled","allowedUserIds","maxFileMB","retentionDays","storagePath"].filter(k=>Object.hasOwn(input,k)).map(k=>[k,input[k]]))};assert(typeof next.enabled==="boolean"&&Array.isArray(next.allowedUserIds)&&next.allowedUserIds.length<=1000&&new Set(next.allowedUserIds).size===next.allowedUserIds.length&&next.allowedUserIds.every(fid=>typeof fid==="string"&&UUID.test(fid)&&find("employees",fid)?.active===true),"فهرست کارکنان مجاز معتبر نیست.");assert(Number.isInteger(next.maxFileMB)&&next.maxFileMB>=1&&next.maxFileMB<=100,"سقف فایل هر ارسال باید ۱ تا ۱۰۰ مگابایت باشد.");assert(Number.isInteger(next.retentionDays)&&next.retentionDays>=1&&next.retentionDays<=365,"زمان نگهداری فایل باید ۱ تا ۳۶۵ روز باشد.");next.storagePath=normalizePath(next.storagePath);prepareRoot(next.storagePath);const probe=path.join(next.storagePath,id()+".probe");try{fs.writeFileSync(probe,"",{flag:"wx",mode:0o600});fs.unlinkSync(probe);}catch{assert(false,"سرور اجازه نوشتن در پوشه انتخاب‌شده را ندارد.",409);}next.version=old.version+1;next.allowedUserIds=[...next.allowedUserIds];s.settings=next;getDb().audit.push({id:id(),at:now(),userId:u.id,actor:u.name,action:"update",collection:"chatSettings",recordId:"office-chat",changedFields:["enabled","allowedUserIds","maxFileMB","retentionDays","storagePath"].filter(k=>JSON.stringify(old[k])!==JSON.stringify(next[k])),summary:"ویرایش دسترسی و تنظیمات گفت‌وگو"});afterCommit(()=>{for(const uid of present.keys())if(!allowed({id:uid}))present.delete(uid);lastCleanup=0;notifyAllowed("settings",uid=>({enabled:next.enabled,available:allowed({id:uid}),maxFileMB:next.maxFileMB,retentionDays:next.retentionDays}));});return settings(u);}
  async function stageUpload(req,u,peerId,meta={}){u=access(u);peer(u,peerId,true);throttle("upload:"+u.id,30);assert(pending.size<4&&[...pending.values()].filter(p=>p.senderId===u.id).length<2,"آپلود دیگری در جریان است؛ کمی بعد تلاش کنید.",429);const c={...state().settings},name=typeof meta.name==="string"?meta.name.normalize("NFC").trim():"",ext=path.extname(name).toLowerCase(),kind=["audio","VOICE","voice"].includes(meta.kind)?"VOICE":"FILE";assert(name&&name.length<=180&&!/[\x00-\x1f\\/:]/.test(name)&&TYPES[ext],"نوع یا نام فایل مجاز نیست؛ سند، تصویر، فایل معماری، آرشیو یا صدا ارسال کنید.",415);if(kind==="VOICE")assert([".webm",".ogg",".mp3",".wav",".m4a"].includes(ext),"فرمت پیام صوتی معتبر نیست.",415);const header=req.headers["content-length"],declared=header===undefined?null:Number(header);assert(declared===null||(/^\d+$/.test(header)&&Number.isSafeInteger(declared)&&declared>0&&declared<=c.maxFileMB*MiB),"حجم فایل از سقف این ارسال بیشتر است.",413);const root=state().roots.find(r=>r.path===c.storagePath);assert(root,"ابتدا مدیر دفتر تنظیمات گفت‌وگو را ذخیره کند.",409);normalizePath(root.path);markerOK(root.path);const free=spaceAt(root.path).freeBytes,reserved=declared??c.maxFileMB*MiB;assert(free-pendingBytes-reserved>=64*MiB,"فضای کافی برای ذخیره این فایل وجود ندارد؛ به مدیر دفتر اطلاع دهید.",507);const token=id(),fid=id(),filename=path.join(root.path,fid+".uploadpart"),entry={token,id:fid,senderId:u.id,recipientId:peerId,rootId:root.id,rootPath:root.path,name,mime:TYPES[ext],kind,size:0,reserved,filename,createdAt:now(),committed:false};pending.set(token,entry);pendingBytes+=reserved;let handle;
    try{handle=await fsp.open(filename,"wx",0o600);let first=Buffer.alloc(0);const deadline=Date.now()+120000;for await(const value of req){assert(Date.now()<=deadline,"زمان بارگذاری تمام شد.",408);const bytes=Buffer.isBuffer(value)?value:Buffer.from(value);entry.size+=bytes.length;assert(entry.size<=c.maxFileMB*MiB,"حجم فایل از سقف این ارسال بیشتر است.",413);if(first.length<32)first=Buffer.concat([first,bytes.subarray(0,32-first.length)]);await handle.write(bytes);}assert(entry.size>0&&(declared===null||declared===entry.size),"فایل ناقص یا خالی است.",400);assert(!req.aborted,"بارگذاری متوقف شد.",400);assert(validChatFile(first,name),"محتوای فایل با پسوند آن سازگار نیست.",415);await handle.sync();await handle.close();handle=null;return entry;}catch(error){if(handle)try{await handle.close();}catch{}discardUpload(entry);throw error;}
  }
  function commitUpload(u,entry){u=access(u);assert(entry&&pending.get(entry.token)===entry&&!entry.committed,"بارگذاری معتبر نیست.",409);peer(u,entry.recipientId,true);assert(entry.senderId===u.id,"این بارگذاری متعلق به شما نیست.",403);const s=state(true);assert(s.settings.storagePath===entry.rootPath&&entry.size<=s.settings.maxFileMB*MiB,"تنظیمات آپلود تغییر کرده است؛ دوباره فایل را ارسال کنید.",409);assert(s.attachments.length<50000&&Buffer.byteLength(JSON.stringify(getDb()))+8192<=16*MiB,"ظرفیت اطلاعات فایل گفت‌وگو تکمیل شده است.",413);normalizePath(entry.rootPath);markerOK(entry.rootPath);const stat=fs.lstatSync(entry.filename);assert(stat.isFile()&&!stat.isSymbolicLink()&&stat.size===entry.size,"فایل بارگذاری‌شده معتبر نیست.",409);const dest=path.join(entry.rootPath,entry.id+".chatblob");assert(!fs.existsSync(dest),"شناسه فایل تکراری است.",409);fs.renameSync(entry.filename,dest);onRollback(()=>{if(fs.existsSync(dest)&&!fs.existsSync(entry.filename))fs.renameSync(dest,entry.filename);});const a={id:entry.id,rootId:entry.rootId,senderId:u.id,recipientId:entry.recipientId,name:entry.name,mime:entry.mime,kind:entry.kind,size:entry.size,messageId:null,createdAt:entry.createdAt,deletedAt:null};s.attachments.push(a);afterCommit(()=>{entry.committed=true;pending.delete(entry.token);pendingBytes=Math.max(0,pendingBytes-entry.reserved);});return attachmentPublic(a);}
  function discardUpload(entry){if(!entry||entry.committed||pending.get(entry.token)!==entry)return;try{fs.unlinkSync(entry.filename);}catch{}pending.delete(entry.token);pendingBytes=Math.max(0,pendingBytes-entry.reserved);}
  function downloadMeta(u,fid){u=access(u);assert(typeof fid==="string"&&UUID.test(fid),"فایل یافت نشد.",404);const a=state().attachments.find(a=>a.id===fid&&(a.senderId===u.id||a.recipientId===u.id)&&((a.messageId&&state().messages.some(m=>m.id===a.messageId&&!m.deletedAt))||(!a.messageId&&a.senderId===u.id)));assert(a,"فایل یافت نشد.",404);assert(!a.deletedAt&&Date.parse(a.createdAt)+state().settings.retentionDays*86400000>Date.now()&&(a.messageId||Date.parse(a.createdAt)+PENDING_TTL>Date.now()),"زمان نگهداری فایل تمام شده است.",410);return{path:verifiedFile(a),name:a.name,mime:a.mime,size:a.size,kind:a.kind};}
  function needsCleanup(){
    const s=getDb().chat;if(!s||Date.now()-lastCleanup<60000)return false;
    const t=Date.now(),retention=s.settings.retentionDays*86400000;
    if(s.attachments.some(a=>!a.deletedAt&&Date.parse(a.createdAt)+(a.messageId?retention:PENDING_TTL)<=t))return true;
    for(const root of s.roots){
      let dir;try{dir=normalizePath(root.path);}catch{continue;}
      try{
        for(const a of s.attachments){if(a.rootId!==root.id)continue;const blob=path.join(dir,a.id+".chatblob");if(a.deletedAt&&fs.existsSync(blob))return true;}
        for(const name of fs.readdirSync(dir)){
          if(STAGE.test(name))return true;
          if(!/^[a-f0-9-]{36}\.uploadpart$/.test(name)||[...pending.values()].some(p=>p.filename===path.join(dir,name)))continue;
          const stat=fs.lstatSync(path.join(dir,name));if(stat.isFile()&&!stat.isSymbolicLink()&&t-stat.mtimeMs>PENDING_TTL)return true;
        }
      }catch{}
    }
    return false;
  }
  function cleanup(){const s=state(),t=Date.now();lastCleanup=t;let removed=0,deletedBudget=100;cleanupError="";for(const r of s.roots){try{normalizePath(r.path);markerOK(r.path);for(const a of s.attachments){if(!deletedBudget)break;if(a.rootId!==r.id||!a.deletedAt||!fs.existsSync(path.join(r.path,a.id+".chatblob")))continue;deletedBudget--;try{stageRemoval(a);}catch{cleanupError="حذف برخی فایل‌های پیام حذف‌شده ناموفق بود؛ دوباره تلاش می‌شود.";}}for(const name of fs.readdirSync(r.path)){const match=STAGE.exec(name);if(!match||!UUID.test(match[1])||!UUID.test(match[2]))continue;const a=s.attachments.find(a=>a.id===match[1]&&a.rootId===r.id),source=path.join(r.path,name),dest=path.join(r.path,match[1]+".chatblob"),stat=fs.lstatSync(source);if(!stat.isFile()||stat.isSymbolicLink())continue;if(a?.deletedAt)fs.unlinkSync(source);else if(a&&!fs.existsSync(dest))fs.renameSync(source,dest);}for(const name of fs.readdirSync(r.path)){if(!/^[a-f0-9-]{36}\.uploadpart$/.test(name)||[...pending.values()].some(p=>p.filename===path.join(r.path,name)))continue;const filename=path.join(r.path,name),stat=fs.lstatSync(filename);if(stat.isFile()&&!stat.isSymbolicLink()&&t-stat.mtimeMs>PENDING_TTL)fs.unlinkSync(filename);}}catch{cleanupError="برخی فایل‌های منقضی حذف نشدند؛ دسترسی پوشه و درایو را بررسی کنید.";}}
    const expired=s.attachments.filter(a=>!a.deletedAt&&Date.parse(a.createdAt)+(a.messageId?s.settings.retentionDays*86400000:PENDING_TTL)<=t).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id)).slice(0,100);
    for(const a of expired){try{stageRemoval(a);a.deletedAt=now();a.deleteReason=a.messageId?"RETENTION":"UNSENT";removed++;}catch{cleanupError="برخی فایل‌های منقضی حذف نشدند؛ دسترسی پوشه و درایو را بررسی کنید.";}}
    for(const [key,r]of rate)if(r.until<t)rate.delete(key);return{removed,pending:Math.max(0,expired.length-removed),error:cleanupError||null};
  }
  function validMutationTime(value,createdAt,window){return value===undefined||value===null||(typeof value==="string"&&Number.isFinite(Date.parse(value))&&Date.parse(value)>=Date.parse(createdAt)&&Date.parse(value)-Date.parse(createdAt)<=window);}
  function validState(db){if(!db.chat)return;const s=db.chat,c=s.settings;assert(s.version===1&&c&&Number.isInteger(c.version)&&c.version>=1&&typeof c.enabled==="boolean"&&Array.isArray(c.allowedUserIds)&&c.allowedUserIds.length<=1000&&new Set(c.allowedUserIds).size===c.allowedUserIds.length&&c.allowedUserIds.every(v=>typeof v==="string"&&UUID.test(v))&&Number.isInteger(c.maxFileMB)&&c.maxFileMB>=1&&c.maxFileMB<=100&&Number.isInteger(c.retentionDays)&&c.retentionDays>=1&&c.retentionDays<=365&&typeof c.storagePath==="string","تنظیمات گفت‌وگو در پشتیبان معتبر نیست.");validatePathDeclaration(c.storagePath);assert(Array.isArray(s.roots)&&s.roots.length<=1000&&Array.isArray(s.attachments)&&s.attachments.length<=50000&&Array.isArray(s.messages)&&s.messages.length<=50000&&s.preferences&&typeof s.preferences==="object"&&!Array.isArray(s.preferences)&&Object.values(s.preferences).every(v=>STATUSES.has(v)),"ساختار گفت‌وگو در پشتیبان معتبر نیست.");const roots=new Set(),files=new Set(),messages=new Set(),clientIds=new Set();for(const r of s.roots){assert(UUID.test(r.id)&&!roots.has(r.id)&&typeof r.path==="string"&&r.path.length<=600,"پوشه گفت‌وگو در پشتیبان معتبر نیست.");validatePathDeclaration(r.path);roots.add(r.id);}for(const a of s.attachments){assert(UUID.test(a.id)&&!files.has(a.id)&&roots.has(a.rootId)&&UUID.test(a.senderId)&&UUID.test(a.recipientId)&&a.senderId!==a.recipientId&&typeof a.name==="string"&&a.name.length<=180&&!/[\x00-\x1f\\/:]/.test(a.name)&&TYPES[path.extname(a.name).toLowerCase()]===a.mime&&["FILE","VOICE"].includes(a.kind)&&Number.isInteger(a.size)&&a.size>0&&a.size<=100*MiB&&Number.isFinite(Date.parse(a.createdAt))&&(!a.messageId||UUID.test(a.messageId))&&(!a.deletedAt||Number.isFinite(Date.parse(a.deletedAt))),"فایل گفت‌وگو در پشتیبان معتبر نیست.");files.add(a.id);}for(const m of s.messages){const key=m.senderId+":"+m.clientId;assert(UUID.test(m.id)&&!messages.has(m.id)&&UUID.test(m.senderId)&&UUID.test(m.recipientId)&&m.senderId!==m.recipientId&&typeof m.text==="string"&&m.text.length<=10000&&m.style&&FONTS.has(m.style.fontFamily)&&Number.isInteger(m.style.fontSize)&&m.style.fontSize>=10&&m.style.fontSize<=24&&/^#[0-9a-f]{6}$/i.test(m.style.color)&&Array.isArray(m.attachmentIds)&&m.attachmentIds.length<=8&&new Set(m.attachmentIds).size===m.attachmentIds.length&&m.attachmentIds.every(fid=>files.has(fid)&&s.attachments.some(a=>a.id===fid&&a.messageId===m.id&&a.senderId===m.senderId&&a.recipientId===m.recipientId))&&(m.deletedAt?m.text===""&&m.attachmentIds.every(fid=>s.attachments.some(a=>a.id===fid&&!!a.deletedAt)):(m.text.trim()||m.attachmentIds.length))&&Number.isFinite(Date.parse(m.createdAt))&&(!m.readAt||Number.isFinite(Date.parse(m.readAt)))&&validMutationTime(m.editedAt,m.createdAt,EDIT_WINDOW)&&validMutationTime(m.deletedAt,m.createdAt,DELETE_WINDOW)&&(!m.deletedAt||!m.editedAt||Date.parse(m.editedAt)<=Date.parse(m.deletedAt))&&(!m.clientId||(UUID.test(m.clientId)&&!clientIds.has(key))),"پیام گفت‌وگو در پشتیبان معتبر نیست.");messages.add(m.id);if(m.clientId)clientIds.add(key);}for(const a of s.attachments)assert(!a.messageId||messages.has(a.messageId),"ارتباط فایل و پیام در پشتیبان معتبر نیست.");}
  validState(getDb());
  return{bootstrap,directory,messages,send,editMessage,deleteMessage,markRead,heartbeat,settings,updateSettings,adminAttachments,adminDeleteAttachment,adminPurgeAttachments,stageUpload,commitUpload,discardUpload,downloadMeta,cleanup,needsCleanup,validState,allowed,disconnectSession,forgetUser,presence,subscribe,closeEvents,LOW_SPACE,MAX_FILE_MB:100};
}
module.exports=createChat;
module.exports.validChatFile=validChatFile;
