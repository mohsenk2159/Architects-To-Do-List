"use strict";
// One inert file policy is shared by uploads, imports and image responses.
const fs=require("node:fs"),path=require("node:path");
const MiB=1024*1024,MAX_FILE_BYTES=8*MiB,MAX_MOTION_FILE_BYTES=20*MiB,MAX_PROFILE_BYTES=5*MiB,MAX_BACKUP_STATE_BYTES=16*MiB,MAX_BACKUP_RAW_BYTES=80*MiB;
// The archive also contains base64, metadata and an encrypted JSON envelope.
// Keep room for those encodings and the maximum supported state, even for
// incompressible documents. Retained revisions and recycle-bin bytes count.
const MAX_STORED_FILE_BYTES=48*MiB;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const FILE_TYPES=Object.freeze({
  ".pdf":"application/pdf",".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",
  ".docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document",".xlsx":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".dwg":"application/acad",".dxf":"application/dxf",".txt":"text/plain"
});
const MOTION_TYPES=Object.freeze({".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",".gif":"image/gif",".mp4":"video/mp4",".webm":"video/webm"});
const RASTER_TYPES=Object.freeze(["image/png","image/jpeg","image/webp"]);
function validRaster(bytes,mime,totalLength){
  if(!Buffer.isBuffer(bytes))return false;
  const len=totalLength===undefined?bytes.length:totalLength;
  return mime==="image/png"?len>=24&&bytes.length>=8&&bytes.subarray(0,8).toString("hex")==="89504e470d0a1a0a":mime==="image/jpeg"?len>=4&&bytes.length>=3&&bytes.subarray(0,3).toString("hex")==="ffd8ff":mime==="image/webp"?len>=12&&bytes.length>=12&&bytes.subarray(0,4).toString()==="RIFF"&&bytes.subarray(8,12).toString()==="WEBP":false;
}
function validMotion(bytes,mime,totalLength){
  if(!Buffer.isBuffer(bytes))return false;
  const len=totalLength===undefined?bytes.length:totalLength;
  return mime==="image/png"||mime==="image/jpeg"||mime==="image/webp"?validRaster(bytes,mime,len):mime==="image/gif"?len>=10&&bytes.length>=6&&["GIF87a","GIF89a"].includes(bytes.subarray(0,6).toString("ascii")):mime==="video/mp4"?len>=12&&bytes.length>=8&&bytes.subarray(4,8).toString("ascii")==="ftyp":mime==="video/webm"?len>=4&&bytes.length>=4&&bytes.subarray(0,4).toString("hex")==="1a45dfa3":false;
}
function inspectDiskFile(filename,maxHeaderBytes=64){
  if(!fs.existsSync(filename))return null;
  const stat=fs.lstatSync(filename);
  if(!stat.isFile()||stat.isSymbolicLink())return null;
  const len=Math.min(stat.size,maxHeaderBytes),header=Buffer.allocUnsafe(len),fd=fs.openSync(filename,"r");
  try{
    let offset=0;
    while(offset<len){const n=fs.readSync(fd,header,offset,len-offset,offset);if(!n)break;offset+=n;}
    return{stat,size:stat.size,header:header.subarray(0,offset)};
  }finally{fs.closeSync(fd);}
}
function validateFileMeta(file,assert){
  assert(file&&typeof file==="object"&&["PROJECT","FINANCE","BRAND","PROFILE","MOTION"].includes(file.scope),"محدوده فایل معتبر نیست.");
  assert(typeof file.name==="string"&&file.name.trim().length>0&&file.name.length<=240&&!/[\x00-\x1f\\/]/.test(file.name),"نام فایل معتبر نیست.");
  const ext=path.extname(file.name).toLowerCase(),mime=(file.scope==="MOTION"?MOTION_TYPES:FILE_TYPES)[ext];
  assert(mime&&file.mime===mime,"نوع محتوای فایل با پسوند مجاز آن سازگار نیست.",415);
  const limit=file.scope==="PROFILE"?MAX_PROFILE_BYTES:file.scope==="MOTION"?MAX_MOTION_FILE_BYTES:MAX_FILE_BYTES;
  assert(Number.isInteger(file.size)&&file.size>0&&file.size<=limit,"حجم فایل بیش از حد مجاز است.",413);
  if(file.scope==="PROFILE")assert(RASTER_TYPES.includes(mime),"عکس پروفایل باید PNG، JPEG یا WebP باشد.",415);
  // PDF remains supported for the office's existing letterhead documents.
  if(file.scope==="BRAND")assert(RASTER_TYPES.includes(mime)||mime==="application/pdf","نشان یا سربرگ باید تصویر یا PDF باشد.",415);
  if(file.scope==="MOTION")assert(Object.values(MOTION_TYPES).includes(mime),"رسانه ورود باید PNG، JPG، WebP، GIF، MP4 یا WebM باشد.",415);
  return{ext,mime};
}
function validateBytesMagic(file,ext,mime,bytes,totalLength,assert){
  const starts=value=>bytes.length>=value.length&&bytes.subarray(0,value.length).equals(Buffer.from(value,"binary"));
  if(ext===".pdf")assert(starts("%PDF-"),"ساختار PDF معتبر نیست.",415);
  if(ext===".png")assert(starts("\x89PNG\r\n\x1a\n"),"ساختار PNG معتبر نیست.",415);
  if(ext===".jpg"||ext===".jpeg")assert(starts("\xff\xd8\xff"),"ساختار JPEG معتبر نیست.",415);
  if(ext===".webp")assert(starts("RIFF")&&bytes.length>=12&&bytes.subarray(8,12).toString()==="WEBP","ساختار WebP معتبر نیست.",415);
  if(file.scope==="MOTION")assert(validMotion(bytes,mime,totalLength),"ساختار فایل تصویر یا پویانمایی معتبر نیست.",415);
  if(ext===".docx"||ext===".xlsx")assert(starts("PK\x03\x04"),"ساختار سند Office معتبر نیست.",415);
  if(ext===".dwg")assert(bytes.length>=6&&/^AC\d{4}/.test(bytes.subarray(0,6).toString()),"ساختار DWG معتبر نیست.",415);
  if(file.scope==="PROFILE")assert(validRaster(bytes,mime,totalLength),"ساختار عکس پروفایل معتبر نیست.",415);
}
function validateFile(file,bytes,assert){
  const{ext,mime}=validateFileMeta(file,assert);
  if(bytes!==undefined){
    assert(Buffer.isBuffer(bytes)&&bytes.length===file.size,"اندازه محتوای فایل معتبر نیست.");
    validateBytesMagic(file,ext,mime,bytes,bytes.length,assert);
  }
  return mime;
}
function validateFileHeader(file,header,actualSize,assert){
  const{ext,mime}=validateFileMeta(file,assert);
  assert(Buffer.isBuffer(header)&&Number.isInteger(actualSize)&&actualSize===file.size&&header.length>=Math.min(actualSize,24),"اندازه محتوای فایل معتبر نیست.");
  validateBytesMagic(file,ext,mime,header,actualSize,assert);
  return mime;
}
function fileRecords(state){
  const rows=[...(state.files||[])];
  for(const entry of state.reliability?.trash||[]){
    if(entry.collection==="files")rows.push(entry.record);
    for(const item of entry.removed||[])if(item.collection==="files")rows.push(item.record);
  }
  return rows;
}
function storageUsage(state,fileDir,assert){
  const logical=new Map();
  for(const file of fileRecords(state)){
    assert(file&&UUID.test(file.id)&&Number.isInteger(file.size)&&file.size>0,"اطلاعات ظرفیت اسناد معتبر نیست.",409);
    logical.set(file.id,Math.max(logical.get(file.id)||0,file.size));
  }
  const physical=new Map();
  if(fs.existsSync(fileDir))for(const name of fs.readdirSync(fileDir)){
    const match=/^([a-f0-9-]{36})\.bin(?:\.(?:deleted|restore)-[a-f0-9-]{36})?$/.exec(name);
    if(!match)continue;
    const stat=fs.lstatSync(path.join(fileDir,name));
    assert(stat.isFile()&&!stat.isSymbolicLink(),"فایل نگهداری‌شده روی دیسک معتبر نیست.",409);
    physical.set(match[1],(physical.get(match[1])||0)+stat.size);
  }
  let usedBytes=0;
  for(const fid of new Set([...logical.keys(),...physical.keys()]))usedBytes+=Math.max(logical.get(fid)||0,physical.get(fid)||0);
  return{usedBytes,limitBytes:MAX_STORED_FILE_BYTES,remainingBytes:Math.max(0,MAX_STORED_FILE_BYTES-usedBytes),overLimit:usedBytes>MAX_STORED_FILE_BYTES};
}
function assertUploadCapacity(state,fileDir,incomingBytes,assert,options={}){
  const limit=options.maxFileBytes||MAX_FILE_BYTES,creditId=options.creditFileId||"";
  assert(Number.isInteger(incomingBytes)&&incomingBytes>0&&incomingBytes<=limit,"حجم فایل معتبر نیست.",413);
  // Reserve enough for the new row, revision decorations, and audit entry.
  assert(Buffer.byteLength(JSON.stringify(state))+64*1024<=MAX_BACKUP_STATE_BYTES,"ظرفیت اطلاعات نصب محلی تکمیل شده است؛ مدیر دفتر پشتیبان و ظرفیت را بررسی کند.",413);
  const usage=storageUsage(state,fileDir,assert);
  let credit=0;
  if(creditId){
    const logical=fileRecords(state).filter(file=>file.id===creditId).reduce((max,file)=>Math.max(max,file.size||0),0);
    let physical=0;
    if(fs.existsSync(fileDir))for(const name of fs.readdirSync(fileDir))if(name.startsWith(creditId+".bin")){const stat=fs.lstatSync(path.join(fileDir,name));assert(stat.isFile()&&!stat.isSymbolicLink(),"فایل نگهداری‌شده روی دیسک معتبر نیست.",409);physical+=stat.size;}
    credit=Math.max(logical,physical);
  }
  const usedBytes=Math.max(0,usage.usedBytes-credit);
  assert(usedBytes+incomingBytes<=MAX_STORED_FILE_BYTES,"ظرفیت ۴۸ مگابایتی اسناد این نصب محلی تکمیل می‌شود؛ برای حفظ پشتیبان‌گیری، بارگذاری متوقف شد. نسخه‌های قبلی و اسناد بازیافت نیز محاسبه می‌شوند؛ با مدیر دفتر هماهنگ کنید.",413);
  return{...usage,remainingBytes:Math.max(0,usage.remainingBytes+credit-incomingBytes)};
}
module.exports={FILE_TYPES,MOTION_TYPES,RASTER_TYPES,MAX_FILE_BYTES,MAX_MOTION_FILE_BYTES,MAX_PROFILE_BYTES,MAX_BACKUP_STATE_BYTES,MAX_BACKUP_RAW_BYTES,MAX_STORED_FILE_BYTES,validRaster,validMotion,inspectDiskFile,validateFile,validateFileHeader,fileRecords,storageUsage,assertUploadCapacity};
