"use strict";
/* Document revisions are independent, immutable uploaded files. Context and access
 * stay attached to the original logical document; old bytes are never replaced. */
module.exports = function createDocumentVersions(ctx) {
  const {getDb,upload,assert,audit,now,requireRef,liveUser,isOwner,fileAllowed,versionMatches}=ctx;
  const statuses=new Set(["DRAFT","APPROVED","REJECTED"]);
  const uuid=/^[a-f0-9-]{36}$/;
  const baseline=file=>({...file,versionGroupId:file.versionGroupId||file.id,revisionNumber:Number.isSafeInteger(file.revisionNumber)&&file.revisionNumber>0?file.revisionNumber:1,reviewStatus:statuses.has(file.reviewStatus)?file.reviewStatus:"DRAFT"});
  const eligible=file=>["PROJECT","FINANCE"].includes(file.scope);
  const groupOf=file=>file.versionGroupId||file.id;
  const members=file=>getDb().files.filter(other=>groupOf(other)===groupOf(file)).map(baseline).sort((a,b)=>b.revisionNumber-a.revisionNumber||b.createdAt.localeCompare(a.createdAt));
  function validateGroup(file,rows){
    const keys=["scope","projectId","taskId","meetingId","financeType","financeId"];
    assert(rows.every(row=>keys.every(key=>(row[key]||"")===(file[key]||""))),"ارتباط نسخه‌های این سند ناسازگار است؛ مدیر باید اسناد را بررسی کند.",409);
    assert(new Set(rows.map(row=>row.revisionNumber)).size===rows.length,"شماره نسخه‌های سند تکراری است؛ مدیر باید اسناد را بررسی کند.",409);
  }
  function allowed(rid,user){
    const u=liveUser(user),file=requireRef("files",rid);
    assert(eligible(file),"نسخه‌بندی فقط برای اسناد پروژه و اسناد مالی فعال است.");
    assert(fileAllowed(u,file),"به این سند دسترسی ندارید.",403);
    const rows=members(file);validateGroup(file,rows);
    assert(rows.every(row=>fileAllowed(u,row)),"به همه نسخه‌های این سند دسترسی ندارید.",403);
    return {u,file,rows};
  }
  function canReview(u,file){const project=getDb().projects.find(p=>p.id===file.projectId);return isOwner(u)||!!project&&project.managerId===u.id;}
  function project(file){
    const result=baseline(file);if(!eligible(file))return result;
    const rows=members(file),approved=rows.find(row=>row.reviewStatus==="APPROVED");
    return {...result,latestRevisionId:rows[0]?.id||file.id,approvedRevisionId:approved?.id||"",revisionCount:rows.length,isLatestRevision:rows[0]?.id===file.id,isCurrentApproved:approved?.id===file.id};
  }
  function decorate(file){
    if(!eligible(file))return file;
    Object.assign(file,baseline(file));
    return file;
  }
  function history(rid,user){
    const {u,file,rows}=allowed(rid,user),approved=rows.find(row=>row.reviewStatus==="APPROVED");
    return {groupId:groupOf(file),latestId:rows[0].id,approvedId:approved?.id||"",canReview:canReview(u,file),canUpload:!!getDb().projects.find(p=>p.id===file.projectId),revisions:rows.map(project)};
  }
  function newRevision(rid,input,user,created=[]){
    const {u,file,rows}=allowed(rid,user),latest=rows[0];
    assert(file.id===latest.id,"نسخه جدیدتری وجود دارد؛ فهرست اسناد را تازه کنید.",409);versionMatches(input,latest);
    assert(getDb().projects.some(p=>p.id===file.projectId),"به پروژه حذف‌شده نمی‌توان نسخه جدید اضافه کرد.",409);
    const permitted=new Set(["version","name","description","base64","mime"]);
    assert(Object.keys(input).every(key=>permitted.has(key)),"مشخصات ارتباط سند در نسخه جدید قابل تغییر نیست.");
    const db=getDb(),groupId=groupOf(file);
    assert(uuid.test(groupId),"شناسه گروه سند معتبر نیست.");
    const prior=db.documentSequences?.[groupId];
    const sequence=Math.max(latest.revisionNumber,Number.isSafeInteger(prior)&&prior>0?prior:0)+1;
    assert(Number.isSafeInteger(sequence)&&sequence<1000000,"تعداد نسخه‌های سند بیش از حد است.");
    const next=upload({name:input.name,description:input.description,base64:input.base64,mime:input.mime,...Object.fromEntries(["scope","projectId","taskId","meetingId","financeType","financeId"].map(key=>[key,file[key]]))},u,file);
    created.push(next.id);
    Object.assign(next,{versionGroupId:groupId,revisionNumber:sequence,supersedesId:latest.id,reviewStatus:"DRAFT",revisionNote:input.description.trim()});
    db.documentSequences||={};db.documentSequences[groupId]=sequence;
    audit(u,"revision","files",next.id,latest,next);
    const entry=db.audit.at(-1);if(entry){entry.summary="ثبت نسخه جدید سند";entry.fromRevision=latest.revisionNumber;entry.toRevision=sequence;}
    return project(next);
  }
  function review(rid,input,user){
    const {u,file}=allowed(rid,user);assert(canReview(u,file),"فقط مدیر دفتر یا مدیر همین پروژه می‌تواند سند را تأیید یا رد کند.",403);
    versionMatches(input,file);assert(Object.keys(input).every(key=>["version","reviewStatus","reviewNote"].includes(key)),"در بازبینی فقط وضعیت و توضیح قابل تغییر است.");
    assert(statuses.has(input.reviewStatus),"وضعیت بازبینی معتبر نیست.");
    const note=typeof input.reviewNote==="string"?input.reviewNote.trim():"";
    assert(note.length<=500,"توضیح بازبینی حداکثر ۵۰۰ نویسه است.");
    assert(input.reviewStatus!=="REJECTED"||note.length>0,"علت رد سند را بنویسید.");
    const before=structuredClone(file);Object.assign(file,baseline(file),{reviewStatus:input.reviewStatus,reviewNote:note,reviewedBy:u.id,reviewedAt:now(),updatedAt:now(),version:file.version+1});
    audit(u,"review","files",file.id,before,file);
    const entry=getDb().audit.at(-1);if(entry){entry.summary={APPROVED:"تأیید نسخه سند",REJECTED:"رد نسخه سند",DRAFT:"بازگرداندن سند به پیش‌نویس"}[file.reviewStatus];entry.fromReviewStatus=before.reviewStatus||"DRAFT";entry.toReviewStatus=file.reviewStatus;}
    return project(file);
  }
  return {decorate,project,history,newRevision,review};
};
