"use strict";
const assert=require("node:assert/strict");
const path=require("node:path");
const chat=require("../chat.cjs");
const {validChatFile}=chat;

const good=[
  ["report.pdf",Buffer.from("%PDF-1.7")],
  ["drawing.png",Buffer.from("89504e470d0a1a0a00000000","hex")],
  ["photo.jpg",Buffer.from("ffd8ff00","hex")],
  ["photo.webp",Buffer.from("524946460000000057454250","hex")],
  ["animation.gif",Buffer.from("GIF89a")],
  ["report.doc",Buffer.from("d0cf11e0a1b11ae1","hex")],
  ...["docx","xlsx","pptx","odt","ods","zip"].map(ext=>[`office.${ext}`,Buffer.from("504b0304","hex")]),
  ["archive.7z",Buffer.from("377abcaf271c00","hex")],
  ["archive.rar",Buffer.from("526172211a070100","hex")],
  ["drawing.dwg",Buffer.from("AC1032")],
  ["voice.mp3",Buffer.from("ID3")],
  ["voice.wav",Buffer.from("524946460000000057415645","hex")],
  ["voice.ogg",Buffer.from("OggS")],
  ["voice.webm",Buffer.from("1a45dfa3","hex")],
  ["voice.m4a",Buffer.from("00000018667479706d7034320000","hex")],
  ["clip.mp4",Buffer.from("00000018667479706d7034320000","hex")],
  ["notes.txt",Buffer.from("ordinary text")],
  ["table.csv",Buffer.from("a,b\n1,2")]
];
for(const [name,bytes] of good)assert.equal(validChatFile(bytes,name),true,`${name} should have a recognized header`);

const fake=Buffer.from("4d5a900003000000","hex");
for(const name of ["fake.pdf","fake.png","fake.jpg","fake.webp","fake.gif","fake.doc","fake.docx","fake.xlsx","fake.pptx","fake.zip","fake.7z","fake.rar","fake.dwg","fake.mp3","fake.wav","fake.ogg","fake.webm","fake.m4a","fake.mp4","fake.txt","fake.csv"])
  assert.equal(validChatFile(fake,name),false,`${name} must reject an executable signature`);
assert.equal(validChatFile(Buffer.from("AC1015"),"drawing.DWG"),true,"extension checks are case-insensitive");
assert.equal(validChatFile(Buffer.from("%PDF"),"short.pdf"),false,"truncated signatures are rejected");
assert.equal(validChatFile(Buffer.from("x"),"unknown.rvt"),true,"architectural formats without a stable signature remain supported");
assert.equal(validChatFile("%PDF-1.7","report.pdf"),false,"the byte checker accepts buffers only");

const oldRoot=path.resolve(path.parse(process.cwd()).root,"office-restore-test","old-chat-root");
const tempDataDir=path.resolve("..","..","work","chat-file-signature-test");
const state={chat:{version:1,settings:{version:1,enabled:false,allowedUserIds:[],maxFileMB:20,retentionDays:7,storagePath:path.join(tempDataDir,"chat-files")},preferences:{},roots:[{id:"11111111-1111-4111-8111-111111111111",path:oldRoot}],attachments:[],messages:[]}};
const service=chat({getDb:()=>state,dataDir:tempDataDir,assert:(condition,message)=>{if(!condition)throw new Error(message);},id:()=>"22222222-2222-4222-8222-222222222222",now:()=>new Date().toISOString(),isOwner:()=>false,find:()=>null,afterCommit:()=>{},onRollback:()=>{}});
assert.equal(service.needsCleanup(),false,"an unavailable legacy chat directory must not force empty cleanup writes");
assert.doesNotThrow(()=>service.validState(state),"restored metadata with a different-machine path remains valid and can be reconfigured by the owner");
console.log(`Chat file signature and restore checks passed (${good.length} valid fixtures and 22 forged headers).`);
