-- ADDITIVE SQL: append after Prisma-generated DDL in the initial migration.
-- Not a standalone initial migration. Apply once to a clean PostgreSQL DB.
-- Table names are Prisma's unmapped PascalCase names. No role is created here.

ALTER TABLE "Tenant" ADD CONSTRAINT tenant_limits CHECK (
  "storageQuotaBytes" > 0 AND "auditRetentionDays" > 0 AND
  "backupRetentionDays" > 0 AND "authorityEpoch" > 0 AND "version" > 0);
ALTER TABLE "User" ADD CONSTRAINT user_email_normalized CHECK (email = lower(btrim(email)));
ALTER TABLE "Invitation" ADD CONSTRAINT invitation_client_role CHECK (
  (role = 'CLIENT' AND "clientId" IS NOT NULL) OR (role <> 'CLIENT' AND "clientId" IS NULL));
ALTER TABLE "Project" ADD CONSTRAINT project_dates CHECK (
  "startDate" IS NULL OR "endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "Project" ADD CONSTRAINT project_budget CHECK (budget IS NULL OR budget >= 0);
ALTER TABLE "Phase" ADD CONSTRAINT phase_position_dates CHECK (
  position >= 0 AND ("startDate" IS NULL OR "endDate" IS NULL OR "endDate" >= "startDate"));
ALTER TABLE "DocumentVersion" ADD CONSTRAINT version_file_size CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 262144000);
ALTER TABLE "UploadSession" ADD CONSTRAINT upload_file_size CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 262144000);
ALTER TABLE "UploadSession" ADD CONSTRAINT upload_checksum CHECK (sha256 ~ '^[a-f0-9]{64}$');
ALTER TABLE "DocumentVersion" ADD CONSTRAINT version_number_checksum CHECK (number > 0 AND sha256 ~ '^[a-f0-9]{64}$');
ALTER TABLE "DocumentVersion" ADD CONSTRAINT publish_clean_only CHECK ("publishedAt" IS NULL OR "scanStatus" = 'CLEAN');
ALTER TABLE "Approval" ADD CONSTRAINT approval_decision CHECK (
  (status = 'PENDING' AND "decidedAt" IS NULL) OR
  (status <> 'PENDING' AND "decidedAt" IS NOT NULL));
ALTER TABLE "Approval" ADD CONSTRAINT approval_rejection_reason CHECK (
  status <> 'REJECTED' OR length(btrim(coalesce(reason, ''))) > 0);
CREATE UNIQUE INDEX approval_one_pending_per_document
  ON "Approval" ("tenantId", "documentId") WHERE status = 'PENDING';

ALTER TABLE "Contract" ADD CONSTRAINT contract_amount_dates CHECK (amount >= 0 AND
  ("startDate" IS NULL OR "endDate" IS NULL OR "endDate" >= "startDate"));
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_totals CHECK (subtotal >= 0 AND tax >= 0 AND total = subtotal + tax);
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_issued_fields CHECK (
  status = 'DRAFT' OR (number IS NOT NULL AND "issueDate" IS NOT NULL AND "issuedSnapshot" IS NOT NULL));
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_project_client_fkey FOREIGN KEY
  ("tenantId", "projectId", "clientId") REFERENCES "Project" ("tenantId", id, "clientId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "InvoiceItem" ADD CONSTRAINT invoice_item_values CHECK (
  position >= 0 AND qty > 0 AND "unitPrice" >= 0 AND "taxRate" BETWEEN 0 AND 100 AND
  subtotal >= 0 AND tax >= 0 AND total = subtotal + tax);
ALTER TABLE "Payment" ADD CONSTRAINT payment_values CHECK (amount > 0 AND
  ((kind = 'RECEIPT' AND "reversesId" IS NULL) OR
   (kind = 'REVERSAL' AND "reversesId" IS NOT NULL AND length(btrim(coalesce(reason, ''))) > 0)));
ALTER TABLE "Expense" ADD CONSTRAINT expense_amount CHECK (amount > 0);
ALTER TABLE "TimeEntry" ADD CONSTRAINT time_entry_values CHECK (minutes BETWEEN 1 AND 1440 AND
  ("reviewerId" IS NULL OR "reviewerId" <> "userId"));
ALTER TABLE "Meeting" ADD CONSTRAINT meeting_dates CHECK ("endsAt" > "startsAt");
ALTER TABLE "NumberCounter" ADD CONSTRAINT counter_value CHECK (value >= 0 AND year BETWEEN 2000 AND 9999);
-- A data plane MUST set this inside each transaction using set_config(..., true).
-- The server derives tenant ID from the validated session; no browser-supplied ID.
CREATE FUNCTION arch_tenant() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.tenant_id', true), '')::uuid
$$;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'User','UserRole','Session','Invitation','Client','Contact','Project','ProjectMember',
    'Phase','Task','TaskComment','Document','DocumentVersion','UploadSession','Approval','Contract','Invoice',
    'InvoiceItem','Payment','Expense','TimeEntry','Meeting','MeetingAttendee','MeetingAction',
    'Notification','AuditEvent','OutboxEvent','IdempotencyRecord','ExportJob','DeploymentStatus','NumberCounter'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('CREATE POLICY tenant_scope ON %I USING ("tenantId" = arch_tenant()) WITH CHECK ("tenantId" = arch_tenant())', table_name);
  END LOOP;
END $$;
ALTER TABLE "Tenant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Tenant" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "Tenant" USING (id = arch_tenant()) WITH CHECK (id = arch_tenant());

CREATE FUNCTION arch_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '23514';
END $$;
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION arch_reject_change();
CREATE TRIGGER payment_append_only BEFORE UPDATE OR DELETE ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION arch_reject_change();
CREATE TRIGGER document_version_no_delete BEFORE DELETE ON "DocumentVersion"
  FOR EACH ROW EXECUTE FUNCTION arch_reject_change();
CREATE TRIGGER contract_no_delete BEFORE DELETE ON "Contract"
  FOR EACH ROW EXECUTE FUNCTION arch_reject_change();
CREATE TRIGGER invoice_no_delete BEFORE DELETE ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION arch_reject_change();
CREATE FUNCTION arch_document_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE upload "UploadSession"%ROWTYPE;
access_class "DocumentAccess";
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO STRICT upload FROM "UploadSession"
      WHERE "tenantId" = NEW."tenantId" AND id = NEW."uploadId" FOR UPDATE;
    IF upload.status <> 'INITIATED' OR upload."expiresAt" <= clock_timestamp() OR
       NEW."objectKey" = upload."objectKey" OR
       (NEW."sizeBytes", NEW.sha256, NEW."contentType", NEW."originalName", NEW."createdById") IS DISTINCT FROM
       (upload."sizeBytes", upload.sha256, upload."contentType", upload."originalName", upload."createdById") OR
       NEW."scanStatus" <> 'PENDING' OR NEW."publishedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'version requires live upload, matching metadata and a different sealed key' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - ARRAY['scanStatus','scanCompletedAt','publishedAt']) IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['scanStatus','scanCompletedAt','publishedAt']) THEN
    RAISE EXCEPTION 'document version file identity is immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD."publishedAt" IS NOT NULL AND NEW."publishedAt" IS DISTINCT FROM OLD."publishedAt" THEN
    RAISE EXCEPTION 'published version timestamp is immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW."publishedAt" IS NOT NULL THEN
    SELECT "accessClass" INTO STRICT access_class FROM "Document"
      WHERE "tenantId" = NEW."tenantId" AND "projectId" = NEW."projectId" AND id = NEW."documentId";
    IF access_class = 'FINANCE' THEN
      RAISE EXCEPTION 'finance documents cannot be published' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER document_version_guard BEFORE INSERT OR UPDATE ON "DocumentVersion"
  FOR EACH ROW EXECUTE FUNCTION arch_document_version_guard();

CREATE FUNCTION arch_payment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE inv "Invoice"%ROWTYPE;
original "Payment"%ROWTYPE;
received numeric;
BEGIN
  -- One lock serializes every receipt/reversal/void operation for this invoice.
  SELECT * INTO STRICT inv FROM "Invoice"
    WHERE "tenantId" = NEW."tenantId" AND id = NEW."invoiceId" FOR UPDATE;
  IF inv.status <> 'ISSUED' THEN
    RAISE EXCEPTION 'payment requires issued invoice' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'REVERSAL' THEN
    SELECT * INTO STRICT original FROM "Payment" WHERE "tenantId" = NEW."tenantId" AND id = NEW."reversesId";
    IF original.kind <> 'RECEIPT' OR original."invoiceId" <> NEW."invoiceId" OR original.amount <> NEW.amount THEN
      RAISE EXCEPTION 'reversal must exactly reverse one receipt from this invoice' USING ERRCODE = '23514';
    END IF;
  END IF;
  SELECT coalesce(sum(CASE WHEN kind = 'RECEIPT' THEN amount ELSE -amount END), 0)
    INTO received FROM "Payment" WHERE "tenantId" = NEW."tenantId" AND "invoiceId" = NEW."invoiceId";
  received := received + CASE WHEN NEW.kind = 'RECEIPT' THEN NEW.amount ELSE -NEW.amount END;
  IF received < 0 OR received > inv.total THEN
    RAISE EXCEPTION 'payment exceeds outstanding balance' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_guard BEFORE INSERT ON "Payment" FOR EACH ROW EXECUTE FUNCTION arch_payment_guard();

CREATE FUNCTION arch_invoice_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sums record;
net numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'new invoice must start as draft' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status <> 'DRAFT' AND
     (to_jsonb(NEW) - ARRAY['status','voidReason','version','updatedAt']) IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['status','voidReason','version','updatedAt']) THEN
    RAISE EXCEPTION 'issued invoice is immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> NEW.status AND NOT
     ((OLD.status = 'DRAFT' AND NEW.status = 'ISSUED') OR (OLD.status = 'ISSUED' AND NEW.status = 'VOID')) THEN
    RAISE EXCEPTION 'invalid invoice transition' USING ERRCODE = '23514';
  END IF;
  IF OLD.status = 'DRAFT' AND NEW.status = 'ISSUED' THEN
    SELECT count(*) AS n, sum(subtotal) AS s, sum(tax) AS t, sum(total) AS g INTO sums
      FROM "InvoiceItem" WHERE "tenantId" = NEW."tenantId" AND "invoiceId" = NEW.id;
    IF sums.n = 0 OR NEW.subtotal <> sums.s OR NEW.tax <> sums.t OR NEW.total <> sums.g THEN
      RAISE EXCEPTION 'issued invoice must equal item totals' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF OLD.status = 'ISSUED' AND NEW.status = 'VOID' THEN
    SELECT coalesce(sum(CASE WHEN kind = 'RECEIPT' THEN amount ELSE -amount END), 0) INTO net
      FROM "Payment" WHERE "tenantId" = NEW."tenantId" AND "invoiceId" = NEW.id;
    IF net <> 0 OR length(btrim(coalesce(NEW."voidReason", ''))) = 0 THEN
      RAISE EXCEPTION 'void requires zero net receipts and reason' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invoice_guard BEFORE INSERT OR UPDATE ON "Invoice" FOR EACH ROW EXECUTE FUNCTION arch_invoice_guard();

CREATE FUNCTION arch_invoice_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status "InvoiceStatus";
row_data jsonb;
BEGIN
  row_data := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  IF TG_OP = 'UPDATE' AND (NEW."tenantId", NEW."projectId", NEW."invoiceId") IS DISTINCT FROM
     (OLD."tenantId", OLD."projectId", OLD."invoiceId") THEN
    RAISE EXCEPTION 'invoice item cannot be moved' USING ERRCODE = '23514';
  END IF;
  SELECT status INTO STRICT parent_status FROM "Invoice" WHERE
    "tenantId" = (row_data->>'tenantId')::uuid AND id = (row_data->>'invoiceId')::uuid FOR UPDATE;
  IF parent_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'issued invoice items are immutable' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
CREATE TRIGGER invoice_item_guard BEFORE INSERT OR UPDATE OR DELETE ON "InvoiceItem"
  FOR EACH ROW EXECUTE FUNCTION arch_invoice_item_guard();

CREATE FUNCTION arch_contract_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."attachmentVersionId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "DocumentVersion" v JOIN "Document" d
      ON d."tenantId" = v."tenantId" AND d."projectId" = v."projectId" AND d.id = v."documentId"
    WHERE v."tenantId" = NEW."tenantId" AND v."projectId" = NEW."projectId" AND v.id = NEW."attachmentVersionId"
      AND v."scanStatus" = 'CLEAN' AND d."accessClass" = 'CONTRACT'
  ) THEN
    RAISE EXCEPTION 'contract attachment requires clean CONTRACT-class version' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'new contract must start as draft' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status <> NEW.status AND NOT (
    (OLD.status = 'DRAFT' AND NEW.status IN ('ACTIVE', 'CANCELLED')) OR
    (OLD.status = 'ACTIVE' AND NEW.status IN ('COMPLETED', 'CANCELLED'))
  ) THEN
    RAISE EXCEPTION 'invalid contract transition' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'DRAFT' AND
     (to_jsonb(NEW) - ARRAY['status','version','updatedAt']) IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['status','version','updatedAt']) THEN
    RAISE EXCEPTION 'active contract snapshot is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contract_guard BEFORE INSERT OR UPDATE ON "Contract" FOR EACH ROW EXECUTE FUNCTION arch_contract_guard();

CREATE FUNCTION arch_expense_receipt_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."receiptVersionId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "DocumentVersion" v JOIN "Document" d
      ON d."tenantId" = v."tenantId" AND d."projectId" = v."projectId" AND d.id = v."documentId"
    WHERE v."tenantId" = NEW."tenantId" AND v."projectId" = NEW."projectId" AND v.id = NEW."receiptVersionId"
      AND v."scanStatus" = 'CLEAN' AND d."accessClass" = 'FINANCE'
  ) THEN
    RAISE EXCEPTION 'expense receipt requires clean FINANCE-class version' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER expense_receipt_guard BEFORE INSERT OR UPDATE ON "Expense"
  FOR EACH ROW EXECUTE FUNCTION arch_expense_receipt_guard();

CREATE FUNCTION arch_time_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE daily_minutes integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status NOT IN ('DRAFT', 'REJECTED') THEN
      RAISE EXCEPTION 'only draft or rejected time may be deleted' USING ERRCODE = '23514';
    END IF;
    PERFORM id FROM "User" WHERE "tenantId" = OLD."tenantId" AND id = OLD."userId" FOR UPDATE;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW."tenantId", NEW."userId", NEW."workDate") IS DISTINCT FROM
    (OLD."tenantId", OLD."userId", OLD."workDate") THEN
    RAISE EXCEPTION 'time entry owner and work date immutable; recreate draft instead' USING ERRCODE = '23514';
  END IF;
  -- Stable parent row serializes all time-entry changes for a person/day.
  PERFORM id FROM "User" WHERE "tenantId" = NEW."tenantId" AND id = NEW."userId" FOR UPDATE;
  SELECT coalesce(sum(minutes), 0) INTO daily_minutes FROM "TimeEntry"
    WHERE "tenantId" = NEW."tenantId" AND "userId" = NEW."userId" AND "workDate" = NEW."workDate" AND id <> NEW.id;
  IF daily_minutes + NEW.minutes > 1440 THEN
    RAISE EXCEPTION 'daily time exceeds 1440 minutes' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'APPROVED' AND
     (to_jsonb(NEW) - ARRAY['status','reviewerId','reviewedAt','reviewReason','version','updatedAt']) IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['status','reviewerId','reviewedAt','reviewReason','version','updatedAt']) THEN
    RAISE EXCEPTION 'approved time values immutable; reopen first' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER time_guard BEFORE INSERT OR UPDATE OR DELETE ON "TimeEntry" FOR EACH ROW EXECUTE FUNCTION arch_time_guard();

-- Further role/state/project/archive/active-user checks intentionally live in
-- the policy/service layer; this file does not claim to implement those checks.

