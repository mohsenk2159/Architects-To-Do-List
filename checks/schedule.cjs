"use strict";
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),ctx={window:{},localStorage:{getItem:()=>null},location:{hash:''},document:{addEventListener:()=>{}},Intl,Date,console,setTimeout,clearTimeout};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(root,'ui/core.js'),'utf8'),ctx);
const A=ctx.window.AO,checks=[];A.data={office:{workdays:[1,2,3,4,5],workdayHours:8,timezone:'Europe/Berlin'},tasks:[],timeEntries:[]};
function check(name,fn){fn();checks.push({name,passed:true});}
try{
check('Weekend start moves to next working Monday',()=>assert.equal(A.workdate('2026-12-05'),'2026-12-07'));
check('Two working days across weekend end Monday',()=>assert.equal(A.workdate('2026-12-04',1),'2026-12-07'));
check('Six workdays starting Monday end next Monday',()=>assert.equal(A.workdate('2026-12-07',5),'2026-12-14'));
check('Leap day counts as working Tuesday',()=>assert.equal(A.workdate('2028-02-28',2),'2028-03-01'));
check('Long weekday arithmetic keeps complete weeks exact',()=>assert.equal(A.workdate('2026-12-07',3650),'2040-12-03'));
check('Positive and negative delivery buffers are symmetric',()=>{assert.equal(A.workdiff('2026-12-04','2026-12-07'),1);assert.equal(A.workdiff('2026-12-07','2026-12-04'),-1);assert.equal(A.workdiff('2026-12-07','2026-12-07'),0);});
check('Single workday per week calendar advances correctly',()=>{A.data.office.workdays=[3];assert.equal(A.workdate('2026-12-07',1),'2026-12-16');A.data.office.workdays=[1,2,3,4,5];});
const p={id:'p',startDate:'2026-12-07',dueDate:'2026-12-30'},t1={id:'t1',projectId:'p',title:'Survey',durationDays:2,status:'TODO'},t2={id:'t2',projectId:'p',title:'Design',durationDays:3,status:'TODO'};
check('Parallel effort is five person-days but only three elapsed workdays',()=>{const s=A.schedule(p,[t1,t2]);assert.equal(s.days,5);assert.equal(s.hours,40);assert.equal(s.end,'2026-12-09');});
check('Dependency starts next workday and serial tasks finish Friday',()=>{const s=A.schedule(p,[t1,{...t2,predecessorId:'t1'}]);assert.equal(s.tasks[1].start,'2026-12-09');assert.equal(s.end,'2026-12-11');});
check('Actual time reduces remaining estimate without affecting commitment',()=>{A.data.timeEntries=[{projectId:'p',hours:3.5}];const s=A.schedule(p,[t1,t2]);assert.equal(s.actual,3.5);assert.equal(s.remaining,36.5);assert.equal(p.dueDate,'2026-12-30');});
check('Remaining estimate does not become negative',()=>{A.data.timeEntries=[{projectId:'p',hours:50}];assert.equal(A.schedule(p,[t1,t2]).remaining,0);});
check('Dependency cycles fail instead of recursing indefinitely',()=>assert.throws(()=>A.schedule(p,[{...t1,predecessorId:'t2'},{...t2,predecessorId:'t1'}]),/حلقه|cycle/));
const report={passed:true,checks,finishedAt:new Date().toISOString()};fs.writeFileSync(path.join(root,'verification/schedule.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:true,checks:checks.length}));
}catch(err){console.error(err);process.exitCode=1;}
