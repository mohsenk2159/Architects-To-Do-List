-- CreateTable
CREATE TABLE "WorkOrder" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "senderId" UUID NOT NULL,
    "assigneeId" UUID NOT NULL,
    "clientRequestId" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "companyName" VARCHAR(160) NOT NULL,
    "senderName" VARCHAR(160) NOT NULL,
    "assigneeName" VARCHAR(160) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'ASSIGNED',
    "items" JSONB NOT NULL,
    "seenAt" TIMESTAMPTZ(3),
    "reportedAt" TIMESTAMPTZ(3),
    "reportSeenAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WorkOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkOrderReport" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "workOrderId" UUID NOT NULL,
    "items" JSONB NOT NULL,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkOrderReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WorkOrder_tenantId_assigneeId_seenAt_createdAt_idx" ON "WorkOrder"("tenantId", "assigneeId", "seenAt", "createdAt");

-- CreateIndex
CREATE INDEX "WorkOrder_tenantId_status_reportSeenAt_reportedAt_idx" ON "WorkOrder"("tenantId", "status", "reportSeenAt", "reportedAt");

-- CreateIndex
CREATE INDEX "WorkOrder_tenantId_deletedAt_idx" ON "WorkOrder"("tenantId", "deletedAt");

-- CreateIndex

-- CreateIndex
CREATE UNIQUE INDEX "WorkOrder_tenantId_id_key" ON "WorkOrder"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WorkOrder_tenantId_senderId_clientRequestId_assigneeId_key" ON "WorkOrder"("tenantId", "senderId", "clientRequestId", "assigneeId");

-- CreateIndex
CREATE INDEX "WorkOrderReport_tenantId_workOrderId_submittedAt_idx" ON "WorkOrderReport"("tenantId", "workOrderId", "submittedAt");

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_tenantId_senderId_fkey" FOREIGN KEY ("tenantId", "senderId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_tenantId_assigneeId_fkey" FOREIGN KEY ("tenantId", "assigneeId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "WorkOrderReport" ADD CONSTRAINT "WorkOrderReport_tenantId_workOrderId_fkey" FOREIGN KEY ("tenantId", "workOrderId") REFERENCES "WorkOrder"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;-- Retain company-issued checklists and immutable submitted reports.
ALTER TABLE "WorkOrder" ADD CONSTRAINT work_order_values CHECK (
  version > 0 AND revision >= version AND status IN ('ASSIGNED','REPORTED') AND
  ("deletedAt" IS NULL OR "deletedAt" >= "createdAt") AND
  CASE WHEN jsonb_typeof(items) = 'array' THEN jsonb_array_length(items) BETWEEN 1 AND 50 ELSE FALSE END);
ALTER TABLE "WorkOrderReport" ADD CONSTRAINT work_order_report_items CHECK (
  CASE WHEN jsonb_typeof(items) = 'array' THEN jsonb_array_length(items) BETWEEN 1 AND 50 ELSE FALSE END);
ALTER TABLE "WorkOrder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WorkOrder" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "WorkOrder" USING ("tenantId" = arch_tenant()) WITH CHECK ("tenantId" = arch_tenant());
ALTER TABLE "WorkOrderReport" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WorkOrderReport" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "WorkOrderReport" USING ("tenantId" = arch_tenant()) WITH CHECK ("tenantId" = arch_tenant());
CREATE TRIGGER work_order_report_append_only BEFORE UPDATE OR DELETE ON "WorkOrderReport"
  FOR EACH ROW EXECUTE FUNCTION arch_reject_change();
CREATE FUNCTION arch_work_order_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'work orders are retained as history' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - ARRAY['title','status','items','seenAt','reportedAt','reportSeenAt','version','revision','deletedAt','updatedAt']) IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['title','status','items','seenAt','reportedAt','reportSeenAt','version','revision','deletedAt','updatedAt']) THEN
      RAISE EXCEPTION 'work order identity and recipient are immutable' USING ERRCODE = '23514';
    END IF;
    IF OLD."deletedAt" IS NOT NULL AND NEW."deletedAt" IS DISTINCT FROM OLD."deletedAt" THEN
      RAISE EXCEPTION 'deleted work orders cannot be restored' USING ERRCODE = '23514';
    END IF;
    IF NEW."deletedAt" IS DISTINCT FROM OLD."deletedAt" THEN
      IF OLD."deletedAt" IS NOT NULL OR NEW."deletedAt" IS NULL OR
         (to_jsonb(NEW) - ARRAY['deletedAt','updatedAt']) IS DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['deletedAt','updatedAt']) THEN
        RAISE EXCEPTION 'work order deletion must be a one-way soft delete' USING ERRCODE = '23514';
      END IF;
    ELSIF NEW.version = OLD.version + 1 THEN
      IF NEW.revision <> OLD.revision + 1 OR NEW.status <> 'REPORTED' OR NEW."reportedAt" IS NULL OR
         NEW."reportedAt" < coalesce(OLD."reportedAt", OLD."createdAt") OR
         (SELECT jsonb_agg(jsonb_build_object('id',item->'id','text',item->'text') ORDER BY ordinal)
            FROM jsonb_array_elements(NEW.items) WITH ORDINALITY AS new_items(item,ordinal)) IS DISTINCT FROM
         (SELECT jsonb_agg(jsonb_build_object('id',item->'id','text',item->'text') ORDER BY ordinal)
            FROM jsonb_array_elements(OLD.items) WITH ORDINALITY AS old_items(item,ordinal)) OR
         NOT EXISTS (SELECT 1 FROM "WorkOrderReport" r WHERE r."tenantId"=NEW."tenantId" AND
           r."workOrderId"=NEW.id AND r."submittedAt"=NEW."reportedAt" AND r.items=NEW.items) OR
         (SELECT count(*) FROM "WorkOrderReport" r WHERE r."tenantId"=NEW."tenantId" AND r."workOrderId"=NEW.id) <> NEW.version - 1 THEN
        RAISE EXCEPTION 'work order reports must append an immutable checklist snapshot' USING ERRCODE = '23514';
      END IF;
    ELSIF NEW.version = OLD.version AND NEW.revision = OLD.revision + 1 THEN
      IF NEW.status IS DISTINCT FROM OLD.status OR NEW."reportedAt" IS DISTINCT FROM OLD."reportedAt" THEN
        RAISE EXCEPTION 'editing a work order cannot change report status' USING ERRCODE = '23514';
      END IF;
      IF (SELECT count(*) FROM "WorkOrderReport" r WHERE r."tenantId"=NEW."tenantId" AND r."workOrderId"=NEW.id) > 0 AND
         (SELECT jsonb_agg(jsonb_build_object('id',item->'id','text',item->'text') ORDER BY ordinal)
            FROM jsonb_array_elements(NEW.items) WITH ORDINALITY AS new_items(item,ordinal)) IS DISTINCT FROM
         (SELECT jsonb_agg(jsonb_build_object('id',item->'id','text',item->'text') ORDER BY ordinal)
            FROM jsonb_array_elements(OLD.items) WITH ORDINALITY AS old_items(item,ordinal)) THEN
        RAISE EXCEPTION 'checklist items are immutable after a report' USING ERRCODE = '23514';
      END IF;
      IF (SELECT count(*) FROM "WorkOrderReport" r WHERE r."tenantId"=NEW."tenantId" AND r."workOrderId"=NEW.id) = 0 AND
         EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.items) AS pending(item)
           WHERE pending.item->>'status' <> 'PENDING' OR coalesce(pending.item->>'note','') <> '') THEN
        RAISE EXCEPTION 'an edited checklist must reset every item to pending' USING ERRCODE = '23514';
      END IF;
    ELSIF NEW.version = OLD.version AND NEW.revision = OLD.revision THEN
      IF NEW.title IS DISTINCT FROM OLD.title OR NEW.status IS DISTINCT FROM OLD.status OR
         NEW.items IS DISTINCT FROM OLD.items OR NEW."reportedAt" IS DISTINCT FROM OLD."reportedAt" THEN
        RAISE EXCEPTION 'work order content edits must advance its revision' USING ERRCODE = '23514';
      END IF;
    ELSE
      RAISE EXCEPTION 'invalid work order version or revision' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER work_order_guard BEFORE UPDATE OR DELETE ON "WorkOrder" FOR EACH ROW EXECUTE FUNCTION arch_work_order_guard();
