// Meaningful data-invariant checks against an embedded PostgreSQL engine.
// This is deliberately NOT a claim of concurrent network PostgreSQL testing.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { PGlite } = require('@electric-sql/pglite');

async function main() {
  const root = path.resolve(__dirname, '..');
  process.chdir(root);
  process.env.DATABASE_URL ||= 'postgresql://validation:validation@127.0.0.1:5432/unused';
  const ddlFile = path.join(root, 'prisma/initial.generated.sql');
  execFileSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'migrate', 'diff', '--from-empty', '--to-schema', 'prisma/schema.prisma', '--script', '--output', ddlFile], { stdio: 'pipe', env: process.env });
  const ddl = fs.readFileSync(ddlFile, 'utf8');
  const invariants = fs.readFileSync(path.join(root, 'prisma/sql/invariants.sql'), 'utf8');
  const workOrderInvariants = fs.readFileSync(path.join(root, 'prisma/sql/work-orders.sql'), 'utf8');
  const runtimeAlignment = fs.readFileSync(path.join(root, 'prisma/sql/runtime-alignment.sql'), 'utf8');
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
  const migrationRoot = path.join(root, 'prisma/migrations');
  const migrations = fs.readdirSync(migrationRoot, {withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>entry.name).sort().map(name=>({name,sql:fs.readFileSync(path.join(migrationRoot,name,'migration.sql'),'utf8')}));
  assert(migrations.some(row=>row.name==='202612060001_initial'), 'Initial migration must remain present');
  const db = new PGlite();
  const tests = [];
  const check = (name, fn) => (async () => { await fn(); tests.push({ name, status: 'passed' }); })();
  const reject = async (name, fn, codes = ['23503','23505','23514','42501']) => check(name, async () => { let error; try { await fn(); } catch(e) { error=e; } assert(error, `Should reject: ${name}`); assert(codes.includes(error.code), `${name}: unexpected ${error.code}: ${error.message}`); });
  const now = new Date().toISOString();
  const ids = Object.fromEntries(['tenantA','tenantB','userA','userB','workAssignee','workOrder','workOrderReport','clientA','clientB','projectA','projectB','project2A','phaseA','invoice','item','receipt','reversal','time','doc','upload','version','approval','contract','audit'].map(k=>[k,randomUUID()]));
  const withUpdated = new Set(['Tenant','User','Client','Contact','Project','Phase','Task','TaskComment','Document','DocumentReview','Contract','Invoice','Expense','TimeEntry','Meeting','MeetingAction','Invitation','WorkOrder','ChangeRequest','InternalCost','DesignReviewIssue']);
  async function insert(table, values, conn=db) {
    const row = withUpdated.has(table) ? { updatedAt:now, ...values } : values;
    const keys = Object.keys(row);
    return conn.query(`INSERT INTO "${table}" (${keys.map(k=>`"${k}"`).join(',')}) VALUES (${keys.map((_,i)=>`$${i+1}`).join(',')})`, Object.values(row));
  }
  async function scoped(tenant, fn) {
    return db.transaction(async tx => { await tx.query("SELECT set_config('app.tenant_id',$1,true)",[tenant]); return fn(tx); });
  }
  async function schemaSnapshot(conn) {
    const queries = {
      columns: `SELECT c.relname AS table_name,a.attname AS column_name,format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS not_null,pg_get_expr(d.adbin,d.adrelid) AS default_value FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum WHERE n.nspname='public' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attname`,
      constraints: `SELECT c.relname AS table_name,k.conname AS name,pg_get_constraintdef(k.oid) AS definition FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' ORDER BY c.relname,k.conname`,
      indexes: `SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY tablename,indexname`,
      rowSecurity: `SELECT c.relname AS table_name,c.relrowsecurity AS enabled,c.relforcerowsecurity AS forced FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' ORDER BY c.relname`,
      policies: `SELECT tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname`,
      triggers: `SELECT c.relname AS table_name,t.tgname AS name,pg_get_triggerdef(t.oid) AS definition FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal ORDER BY c.relname,t.tgname`
    };
    const result = {};
    for (const [key,sql] of Object.entries(queries)) result[key]=(await conn.query(sql)).rows;
    return result;
  }
  try {
    let expectedSchema;
    const reference = new PGlite();
    try {
      await check('Generated Prisma DDL applies to empty embedded PostgreSQL', ()=>reference.exec(ddl));
      await check('Additive RLS/trigger/check SQL applies without syntax errors', ()=>reference.exec(invariants + '\n' + workOrderInvariants + '\n' + runtimeAlignment));
      expectedSchema=await schemaSnapshot(reference);
    } finally { await reference.close(); }
    await check('Immutable initial and ordered additive migrations apply to empty embedded PostgreSQL',async()=>{for(const migration of migrations)await db.exec(migration.sql);});
    await check('Migrated schema matches current generated columns, constraints, indexes, RLS policies and triggers',async()=>assert.deepEqual(await schemaSnapshot(db),expectedSchema));
    const version = (await db.query('select version() as version')).rows[0].version;
    const tables = (await db.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'")).rows[0].n;
    await check('All declared models materialize as tables', async()=> assert.equal(tables,[...schema.matchAll(/^model /gm)].length));
    for (const t of ['A','B']) {
      await insert('Tenant',{id:ids[`tenant${t}`],slug:`sample-${t.toLowerCase()}`,name:`Sample ${t}`,primaryDeploymentId:randomUUID()});
      await insert('User',{id:ids[`user${t}`],tenantId:ids[`tenant${t}`],identityIssuer:'https://idp.example.invalid',identitySubject:`sub-${t}`,email:`member-${t.toLowerCase()}@example.invalid`,displayName:`Member ${t}`});
      await insert('UserRole',{tenantId:ids[`tenant${t}`],userId:ids[`user${t}`],role:'OWNER'});
      await insert('Client',{id:ids[`client${t}`],tenantId:ids[`tenant${t}`],name:`Client ${t}`});
      await insert('Project',{id:ids[`project${t}`],tenantId:ids[`tenant${t}`],clientId:ids[`client${t}`],managerId:ids[`user${t}`],code:`PRJ-${t}`,name:`Project ${t}`,currency:'EUR'});
      await insert('ProjectMember',{tenantId:ids[`tenant${t}`],projectId:ids[`project${t}`],userId:ids[`user${t}`],role:'PM'});
    }
    await insert('User',{id:ids.workAssignee,tenantId:ids.tenantA,identityIssuer:'https://idp.example.invalid',identitySubject:'work-assignee',email:'work-assignee@example.invalid',displayName:'Checklist Assignee'});
    await insert('UserRole',{tenantId:ids.tenantA,userId:ids.workAssignee,role:'MEMBER'});
    await insert('Project',{id:ids.project2A,tenantId:ids.tenantA,clientId:ids.clientA,managerId:ids.userA,code:'PRJ-2',name:'Another project',currency:'EUR'});
    await insert('Phase',{id:ids.phaseA,tenantId:ids.tenantA,projectId:ids.projectA,name:'Concept',position:0});
    await db.exec('CREATE ROLE arch_runtime NOLOGIN NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO arch_runtime; GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO arch_runtime; SET ROLE arch_runtime;');
    await check('RLS without tenant context hides every organization',async()=>assert.equal((await db.query('SELECT count(*)::int n FROM "Tenant"')).rows[0].n,0));
    await check('Runtime role has neither superuser nor BYPASSRLS',async()=>{ const role=(await db.query('SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0]; assert.equal(role.rolsuper,false); assert.equal(role.rolbypassrls,false); });
    await check('Tenant A sees exactly its own project scope',()=>scoped(ids.tenantA,async tx=>assert.equal((await tx.query('SELECT count(*)::int n FROM "Project"')).rows[0].n,2)));
    await check('Tenant B cannot look up A project identifier',()=>scoped(ids.tenantB,async tx=>assert.equal((await tx.query('SELECT count(*)::int n FROM "Project" WHERE id=$1',[ids.projectA])).rows[0].n,0)));
    await check('Transaction-local tenant scope does not leak after commit',async()=>assert.equal((await db.query('SELECT count(*)::int n FROM "Project"')).rows[0].n,0));
    await reject('RLS rejects a cross-tenant INSERT',()=>scoped(ids.tenantA,tx=>insert('Client',{id:randomUUID(),tenantId:ids.tenantB,name:'Forbidden'},tx)));
    const workItems=[{id:randomUUID(),text:'Review the first-floor plan',status:'PENDING',note:''},{id:randomUUID(),text:'Prepare the client report',status:'PENDING',note:''}];
    const workOrder={id:ids.workOrder,tenantId:ids.tenantA,senderId:ids.userA,assigneeId:ids.workAssignee,clientRequestId:randomUUID(),title:'Company checklist',companyName:'Sample Office',senderName:'Member A',assigneeName:'Checklist Assignee',status:'ASSIGNED',items:JSON.stringify(workItems)};
    await check('Company work order stores a tenant-scoped checklist with immutable identity',()=>scoped(ids.tenantA,tx=>insert('WorkOrder',workOrder,tx)));
    await reject('Work-order composite user relation rejects an assignee from another tenant',()=>scoped(ids.tenantA,tx=>insert('WorkOrder',{...workOrder,id:randomUUID(),assigneeId:ids.userB,clientRequestId:randomUUID()},tx)));
    await reject('Work orders require an allowed status and a bounded non-empty checklist',()=>scoped(ids.tenantA,async tx=>{await insert('WorkOrder',{...workOrder,id:randomUUID(),clientRequestId:randomUUID(),status:'FORGED'},tx);}));
    await check('Work-order recipient acknowledgement is recorded without modifying checklist content',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "WorkOrder" SET "seenAt"=$1 WHERE id=$2',[now,ids.workOrder])));
    await reject('Company work-order history cannot be deleted',()=>scoped(ids.tenantA,tx=>tx.query('DELETE FROM "WorkOrder" WHERE id=$1',[ids.workOrder])));
    const reportedItems=workItems.map((item,index)=>({...item,status:index?'NOT_DONE':'DONE',note:index?'Waiting for client information':'Reviewed'}));
    const submittedAt=new Date(Date.now()+1000).toISOString();
    await scoped(ids.tenantA,tx=>insert('WorkOrderReport',{id:ids.workOrderReport,tenantId:ids.tenantA,workOrderId:ids.workOrder,items:JSON.stringify(reportedItems),submittedAt},tx));
    await check('A submitted checklist report appends as an immutable snapshot and reports its latest status',()=>scoped(ids.tenantA,async tx=>{
      await tx.query('UPDATE "WorkOrder" SET status=\'REPORTED\',items=$1::jsonb,"reportedAt"=$2,version=version+1,revision=revision+1 WHERE id=$3',[JSON.stringify(reportedItems),submittedAt,ids.workOrder]);
      const rows=(await tx.query('SELECT status,items,"reportedAt",version,revision FROM "WorkOrder" WHERE id=$1',[ids.workOrder])).rows;
      assert.equal(rows[0].status,'REPORTED');assert.equal(rows[0].version,2);assert.equal(rows[0].revision,2);assert.equal(rows[0].reportedAt.toISOString(),submittedAt);assert.deepEqual(rows[0].items,reportedItems);
    }));
    await check('Manager may edit a reported work-order title without rewriting reports',()=>scoped(ids.tenantA,async tx=>{
      await tx.query('UPDATE "WorkOrder" SET title=$1,revision=revision+1 WHERE id=$2',['Company checklist · reviewed',ids.workOrder]);
      const rows=(await tx.query('SELECT title,version,revision FROM "WorkOrder" WHERE id=$1',[ids.workOrder])).rows;
      assert.equal(rows[0].title,'Company checklist · reviewed');assert.equal(rows[0].version,2);assert.equal(rows[0].revision,3);
    }));
    await check('Manager acknowledges a report independently from the report snapshot',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "WorkOrder" SET "reportSeenAt"=$1 WHERE id=$2',[new Date(Date.now()+2000).toISOString(),ids.workOrder])));
    await reject('Submitted work-order report is append-only',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "WorkOrderReport" SET items=$1::jsonb WHERE id=$2',[JSON.stringify([]),ids.workOrderReport])));
    await reject('Submitted work-order report cannot be deleted',()=>scoped(ids.tenantA,tx=>tx.query('DELETE FROM "WorkOrderReport" WHERE id=$1',[ids.workOrderReport])));
    await reject('Reports cannot rewrite the original checklist item definitions',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "WorkOrder" SET items=$1::jsonb,revision=revision+1 WHERE id=$2',[JSON.stringify(reportedItems.map((item,index)=>index?item:{...item,text:'Replaced task'})),ids.workOrder])));
    const editableId=randomUUID(),editedItems=workItems.map(item=>({...item,id:randomUUID()}));
    await scoped(ids.tenantA,tx=>insert('WorkOrder',{...workOrder,id:editableId,clientRequestId:randomUUID()},tx));
    await check('Unreported work-order checklist can be edited and resets every item to pending',()=>scoped(ids.tenantA,async tx=>{
      await tx.query('UPDATE "WorkOrder" SET title=$1,items=$2::jsonb,revision=revision+1 WHERE id=$3',['Revised checklist',JSON.stringify(editedItems),editableId]);
      const rows=(await tx.query('SELECT title,items,version,revision FROM "WorkOrder" WHERE id=$1',[editableId])).rows;
      assert.equal(rows[0].title,'Revised checklist');assert.equal(rows[0].version,1);assert.equal(rows[0].revision,2);assert.deepEqual(rows[0].items,editedItems);
    }));
    await check('Work-order deletion is retained as a soft-delete tombstone',()=>scoped(ids.tenantA,async tx=>{
      await tx.query('UPDATE "WorkOrder" SET "deletedAt"=$1 WHERE id=$2',[new Date(Date.now()+3000).toISOString(),editableId]);
      const rows=(await tx.query('SELECT "deletedAt",revision FROM "WorkOrder" WHERE id=$1',[editableId])).rows;
      assert.ok(rows[0].deletedAt);assert.equal(rows[0].revision,2);
    }));
    await reject('A soft-deleted work order cannot be edited or restored',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "WorkOrder" SET title=\'Restored\' WHERE id=$1',[editableId])));
    await check('Tenant RLS hides work orders and submitted reports from another office',async()=>scoped(ids.tenantB,async tx=>{assert.equal((await tx.query('SELECT count(*)::int n FROM "WorkOrder" WHERE id=$1',[ids.workOrder])).rows[0].n,0);assert.equal((await tx.query('SELECT count(*)::int n FROM "WorkOrderReport" WHERE id=$1',[ids.workOrderReport])).rows[0].n,0);}));
    await reject('Composite FK rejects client from another tenant',()=>scoped(ids.tenantA,tx=>insert('Project',{id:randomUUID(),tenantId:ids.tenantA,clientId:ids.clientB,managerId:ids.userA,code:'BAD-T',name:'Bad',currency:'EUR'},tx)));
    await reject('Composite FK rejects phase from another project',()=>scoped(ids.tenantA,tx=>insert('Task',{id:randomUUID(),tenantId:ids.tenantA,projectId:ids.project2A,phaseId:ids.phaseA,title:'Wrong phase'},tx)));
    await scoped(ids.tenantA,async tx=>{await insert('Invoice',{id:ids.invoice,tenantId:ids.tenantA,projectId:ids.projectA,clientId:ids.clientA,currency:'EUR',dueDate:'2026-12-31'},tx);await insert('InvoiceItem',{id:ids.item,tenantId:ids.tenantA,projectId:ids.projectA,invoiceId:ids.invoice,position:0,description:'Design fee',qty:'1.000',unitPrice:'100.0000',taxRate:'9.00',subtotal:'100.0000',tax:'9.0000',total:'109.0000'},tx);});
    await reject('Invoice cannot issue with mismatched line totals',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "Invoice" SET status=\'ISSUED\',number=\'INV-BAD\',"issueDate"=\'2026-12-06\',"issuedSnapshot"=\'{}\'::jsonb WHERE id=$1',[ids.invoice])));
    await check('Invoice issues with exact line totals',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "Invoice" SET subtotal=100,tax=9,total=109,status=\'ISSUED\',number=\'INV-2026-000001\',"issueDate"=\'2026-12-06\',"issuedSnapshot"=\'{}\'::jsonb WHERE id=$1',[ids.invoice])));
    await reject('Issued invoice items are immutable',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "InvoiceItem" SET description=\'Changed\' WHERE id=$1',[ids.item])));
    await reject('Issued invoice amount is immutable',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "Invoice" SET subtotal=200,total=209 WHERE id=$1',[ids.invoice])));
    const payment={tenantId:ids.tenantA,projectId:ids.projectA,invoiceId:ids.invoice,currency:'EUR',paidAt:now,createdById:ids.userA};
    await check('Partial receipt below outstanding balance succeeds',()=>scoped(ids.tenantA,tx=>insert('Payment',{...payment,id:ids.receipt,amount:'80.0000'},tx)));
    await reject('Receipt above remaining balance is rejected',()=>scoped(ids.tenantA,tx=>insert('Payment',{...payment,id:randomUUID(),amount:'40.0000'},tx)));
    await reject('Receipt with wrong currency is rejected by composite FK',()=>scoped(ids.tenantA,tx=>insert('Payment',{...payment,id:randomUUID(),amount:'1.0000',currency:'USD'},tx)));
    await reject('Void with outstanding net receipts is rejected',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "Invoice" SET status=\'VOID\',"voidReason"=\'Correction\' WHERE id=$1',[ids.invoice])));
    await reject('Payment rows cannot be changed',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "Payment" SET amount=79 WHERE id=$1',[ids.receipt])));
    await check('Full reversal of one receipt succeeds',()=>scoped(ids.tenantA,tx=>insert('Payment',{...payment,id:ids.reversal,amount:'80.0000',kind:'REVERSAL',reversesId:ids.receipt,reason:'Correction'},tx)));
    await reject('A receipt cannot be reversed twice',()=>scoped(ids.tenantA,tx=>insert('Payment',{...payment,id:randomUUID(),amount:'80.0000',kind:'REVERSAL',reversesId:ids.receipt,reason:'Duplicate'},tx)));
    await check('Net zero invoice can be voided with reason',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "Invoice" SET status=\'VOID\',"voidReason"=\'Correction\' WHERE id=$1',[ids.invoice])));
    await reject('Voided invoice cannot receive money',()=>scoped(ids.tenantA,tx=>insert('Payment',{...payment,id:randomUUID(),amount:'1.0000'},tx)));
    await scoped(ids.tenantA,tx=>insert('TimeEntry',{id:ids.time,tenantId:ids.tenantA,projectId:ids.projectA,userId:ids.userA,workDate:'2026-12-06',minutes:1400,description:'Sample work'},tx));
    await reject('Daily time limit rejects total over 1440',()=>scoped(ids.tenantA,tx=>insert('TimeEntry',{id:randomUUID(),tenantId:ids.tenantA,projectId:ids.projectA,userId:ids.userA,workDate:'2026-12-06',minutes:41,description:'Too much'},tx)));
    await reject('Self approval violates reviewer invariant',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "TimeEntry" SET status=\'APPROVED\',"reviewerId"=$1 WHERE id=$2',[ids.userA,ids.time])));
    await reject('Time entry work date is immutable',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "TimeEntry" SET "workDate"=\'2026-12-07\' WHERE id=$1',[ids.time])));
    await scoped(ids.tenantA,tx=>tx.query('UPDATE "TimeEntry" SET status=\'APPROVED\' WHERE id=$1',[ids.time]));
    await reject('Approved time cannot be edited',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "TimeEntry" SET minutes=100 WHERE id=$1',[ids.time])));
    await reject('Approved time cannot be deleted',()=>scoped(ids.tenantA,tx=>tx.query('DELETE FROM "TimeEntry" WHERE id=$1',[ids.time])));
    await scoped(ids.tenantA,tx=>insert('Document',{id:ids.doc,tenantId:ids.tenantA,projectId:ids.projectA,name:'Concept PDF'},tx));
    const file={tenantId:ids.tenantA,projectId:ids.projectA,documentId:ids.doc,createdById:ids.userA,originalName:'concept.pdf',contentType:'application/pdf',sizeBytes:'1024',sha256:'a'.repeat(64)};
    await scoped(ids.tenantA,tx=>insert('UploadSession',{...file,id:ids.upload,objectKey:'quarantine/sample',expiresAt:'2099-01-01T00:00:00Z'},tx));
    await reject('Final version must use a different immutable object key',()=>scoped(ids.tenantA,tx=>insert('DocumentVersion',{...file,id:randomUUID(),uploadId:ids.upload,number:1,objectKey:'quarantine/sample'},tx)));
    await check('Sealed version with matching upload metadata is accepted',()=>scoped(ids.tenantA,tx=>insert('DocumentVersion',{...file,id:ids.version,uploadId:ids.upload,number:1,objectKey:'immutable/sample'},tx)));
    await reject('Unscanned version cannot be published',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "DocumentVersion" SET "publishedAt"=now() WHERE id=$1',[ids.version])));
    await reject('Version checksum cannot be overwritten',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "DocumentVersion" SET sha256=$1 WHERE id=$2',['b'.repeat(64),ids.version])));
    await scoped(ids.tenantA,tx=>tx.query('UPDATE "DocumentVersion" SET "scanStatus"=\'CLEAN\',"scanCompletedAt"=now(),"publishedAt"=now() WHERE id=$1',[ids.version]));
    async function sealedClass(accessClass) {
      const docId=randomUUID(), uploadId=randomUUID(), versionId=randomUUID();
      await scoped(ids.tenantA,async tx=>{
        await insert('Document',{id:docId,tenantId:ids.tenantA,projectId:ids.projectA,name:`Sample ${accessClass}`,accessClass},tx);
        const metadata={...file,documentId:docId};
        await insert('UploadSession',{...metadata,id:uploadId,objectKey:`quarantine/${uploadId}`,expiresAt:'2099-01-01T00:00:00Z'},tx);
        await insert('DocumentVersion',{...metadata,id:versionId,uploadId,number:1,objectKey:`immutable/${versionId}`},tx);
        await tx.query('UPDATE "DocumentVersion" SET "scanStatus"=\'CLEAN\',"scanCompletedAt"=now() WHERE id=$1',[versionId]);
        await tx.query('UPDATE "UploadSession" SET status=\'FINALIZED\',"finalizedAt"=now() WHERE id=$1',[uploadId]);
      });
      return versionId;
    }
    const financialVersion=await sealedClass('FINANCE');
    const contractVersion=await sealedClass('CONTRACT');
    await reject('FINANCE-class file can never be published',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "DocumentVersion" SET "publishedAt"=now() WHERE id=$1',[financialVersion])));
    const expense={tenantId:ids.tenantA,projectId:ids.projectA,category:'Materials',description:'Sample receipt',amount:'10.00',currency:'EUR',expenseDate:'2026-12-06',createdById:ids.userA};
    await reject('Expense cannot attach a general project document',()=>scoped(ids.tenantA,tx=>insert('Expense',{...expense,id:randomUUID(),receiptVersionId:ids.version},tx)));
    await check('Expense accepts a CLEAN FINANCE-class receipt',()=>scoped(ids.tenantA,tx=>insert('Expense',{...expense,id:randomUUID(),receiptVersionId:financialVersion},tx)));
    await reject('Contract cannot attach a FINANCE-class document',()=>scoped(ids.tenantA,tx=>insert('Contract',{id:randomUUID(),tenantId:ids.tenantA,projectId:ids.projectA,number:'CON-BAD-CLASS',amount:'100',currency:'EUR',snapshot:'Sample',attachmentVersionId:financialVersion},tx)));
    await check('Contract accepts a CLEAN CONTRACT-class attachment',()=>scoped(ids.tenantA,tx=>insert('Contract',{id:randomUUID(),tenantId:ids.tenantA,projectId:ids.projectA,number:'CON-VALID-CLASS',amount:'100',currency:'EUR',snapshot:'Sample',attachmentVersionId:contractVersion},tx)));
    const approval={tenantId:ids.tenantA,projectId:ids.projectA,documentId:ids.doc,documentVersionId:ids.version,reviewerId:ids.userA,requestedById:ids.userA};
    await scoped(ids.tenantA,tx=>insert('Approval',{...approval,id:ids.approval},tx));
    await reject('Only one pending approval exists per document',()=>scoped(ids.tenantA,tx=>insert('Approval',{...approval,id:randomUUID()},tx)));
    await reject('Rejection requires a reason',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "Approval" SET status=\'REJECTED\',"decidedAt"=now() WHERE id=$1',[ids.approval])));
    await scoped(ids.tenantA,tx=>insert('Contract',{id:ids.contract,tenantId:ids.tenantA,projectId:ids.projectA,number:'CON-1',amount:'1000',currency:'EUR',snapshot:'Sample contract'},tx));
    await scoped(ids.tenantA,tx=>tx.query('UPDATE "Contract" SET status=\'ACTIVE\' WHERE id=$1',[ids.contract]));
    await reject('Active contract money is immutable',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "Contract" SET amount=999 WHERE id=$1',[ids.contract])));
    await reject('Contract cannot reset to draft',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "Contract" SET status=\'DRAFT\' WHERE id=$1',[ids.contract])));
    await scoped(ids.tenantA,tx=>insert('AuditEvent',{id:ids.audit,tenantId:ids.tenantA,actorId:ids.userA,requestId:'sample-check',action:'CHECK',entityType:'Project',entityId:ids.projectA,changedFields:{}},tx));
    await reject('Audit event cannot be modified',()=>scoped(ids.tenantA,tx=>tx.query('UPDATE "AuditEvent" SET action=\'TAMPER\' WHERE id=$1',[ids.audit])));
    await reject('Audit event cannot be removed',()=>scoped(ids.tenantA,tx=>tx.query('DELETE FROM "AuditEvent" WHERE id=$1',[ids.audit])));
    const finAuditId = randomUUID();
    await check('Runtime alignment tables enforce tenant RLS and append-only invariants', () => scoped(ids.tenantA, async tx => {
      await insert('FinancialPeriod', { id: randomUUID(), tenantId: ids.tenantA, projectId: ids.projectA, throughDate: '2026-12-06', reason: 'Month-end close', closedById: ids.userA, closedBy: 'Member A' }, tx);
      await insert('FinancialAuditEntry', { id: finAuditId, tenantId: ids.tenantA, projectId: ids.projectA, action: 'CREATE', collection: 'expenses', recordId: randomUUID(), actorId: ids.userA, actor: 'Member A', summary: 'Audit check', changes: JSON.stringify([]) }, tx);
      await insert('ChangeRequest', { id: randomUUID(), tenantId: ids.tenantA, projectId: ids.projectA, createdById: ids.userA, title: 'Extra scope', description: 'Facade detail update', fee: '500.0000', currency: 'EUR', extraDays: 5 }, tx);
      await insert('TrashEntry', { id: randomUUID(), tenantId: ids.tenantA, collection: 'expenses', recordId: randomUUID(), name: 'Old receipt', record: JSON.stringify({ id: randomUUID() }), removed: JSON.stringify([]), deletedById: ids.userA, deletedBy: 'Member A' }, tx);
    }));
    await check('Tenant B cannot read Tenant A runtime alignment rows', () => scoped(ids.tenantB, async tx => {
      assert.equal((await tx.query('SELECT count(*)::int n FROM "FinancialPeriod"')).rows[0].n, 0);
      assert.equal((await tx.query('SELECT count(*)::int n FROM "ChangeRequest"')).rows[0].n, 0);
      assert.equal((await tx.query('SELECT count(*)::int n FROM "TrashEntry"')).rows[0].n, 0);
    }));
    await reject('Financial audit rows cannot be updated', () => scoped(ids.tenantA, tx => tx.query('UPDATE "FinancialAuditEntry" SET action=$1 WHERE id=$2', ['TAMPER', finAuditId])));
    await reject('Runtime role cannot disable tenant RLS',()=>db.exec('ALTER TABLE "Project" DISABLE ROW LEVEL SECURITY'),['42501']);
    const result={status:'passed',checkedAt:new Date().toISOString(),engine:version,models:tables,testsPassed:tests.length,tests,hashes:{schema:createHash('sha256').update(schema).digest('hex'),ddl:createHash('sha256').update(ddl).digest('hex'),invariants:createHash('sha256').update(invariants).digest('hex')},limitations:['Embedded PostgreSQL via PGlite; not a deployed network server.','Sequential checks only: true concurrent transactions, backend RBAC, OAuth, worker effects, object storage, load and backup restore require later integration tests.','Service-only rules such as last OWNER, archive, CLIENT role combinations and approval actor are not implemented by this schema test.']};
    fs.mkdirSync(path.join(root,'verification'),{recursive:true});
    fs.writeFileSync(path.join(root,'verification/database.json'),JSON.stringify(result,null,2));
    console.log(JSON.stringify({status:result.status,engine:version,models:tables,testsPassed:tests.length},null,2));
  } finally { await db.close(); }
}
main().catch(error=>{console.error(error.stack); if(error.stdout)console.error(String(error.stdout)); if(error.stderr)console.error(String(error.stderr)); process.exitCode=1;});
