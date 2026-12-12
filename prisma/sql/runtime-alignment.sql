-- Align runtime operations, reliability, document review/confidentiality, and design review invariants.
ALTER TABLE "Tenant" ADD CONSTRAINT tenant_workday_hours CHECK ("workdayHours" >= 1 AND "workdayHours" <= 24);
ALTER TABLE "User" ADD CONSTRAINT user_capacity_hours CHECK ("capacityHours" >= 1 AND "capacityHours" <= 24);
ALTER TABLE "DocumentReview" ADD CONSTRAINT document_review_values CHECK (version > 0 AND char_length("reviewNote") <= 1000);
ALTER TABLE "TrashEntry" ADD CONSTRAINT trash_entry_values CHECK (version > 0 AND "recordCount" >= 1);
ALTER TABLE "FinancialPeriod" ADD CONSTRAINT financial_period_values CHECK (version > 0 AND char_length(btrim(reason)) >= 3);
ALTER TABLE "BackupArchive" ADD CONSTRAINT backup_archive_values CHECK ("sizeBytes" > 0 AND "fileCount" >= 0 AND sha256 ~ '^[a-f0-9]{64}$');
ALTER TABLE "ChangeRequest" ADD CONSTRAINT change_request_values CHECK (version > 0 AND fee >= 0 AND "extraDays" >= 0 AND "extraDays" <= 3650);
ALTER TABLE "ProjectBaseline" ADD CONSTRAINT project_baseline_values CHECK (version > 0);
ALTER TABLE "EmployeeRate" ADD CONSTRAINT employee_rate_values CHECK (version > 0 AND "hourlyCost" >= 0);
ALTER TABLE "InternalCost" ADD CONSTRAINT internal_cost_values CHECK (version > 0 AND amount >= 0 AND status IN ('ACTIVE', 'CANCELLED'));
ALTER TABLE "CostSnapshot" ADD CONSTRAINT cost_snapshot_values CHECK (hours > 0 AND hours <= 24 AND "hourlyCost" >= 0 AND amount >= 0);
ALTER TABLE "WorkTimer" ADD CONSTRAINT work_timer_values CHECK (version > 0 AND ("stoppedAt" IS NULL OR "stoppedAt" >= "startedAt"));
ALTER TABLE "DesignReviewIssue" ADD CONSTRAINT design_review_issue_values CHECK (
  version > 0 AND "revisionNumber" > 0 AND
  (page IS NULL OR (page >= 1 AND page <= 100000)) AND
  (page IS NOT NULL OR char_length(position) > 0 OR char_length("modelViewpoint") > 0)
);
ALTER TABLE "DesignTextIndex" ADD CONSTRAINT design_text_index_values CHECK (language IN ('fas+eng', 'fas', 'eng'));

DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'DocumentReview','TrashEntry','FinancialPeriod','FinancialAuditEntry','BackupArchive',
    'ChangeRequest','ProjectBaseline','EmployeeRate','InternalCost','CostSnapshot',
    'WorkTimer','MeetingTaskLink','DesignReviewIssue','DesignTextIndex'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('CREATE POLICY tenant_scope ON %I USING ("tenantId" = arch_tenant()) WITH CHECK ("tenantId" = arch_tenant())', tbl);
  END LOOP;
END $$;

CREATE TRIGGER financial_audit_append_only BEFORE UPDATE OR DELETE ON "FinancialAuditEntry"
  FOR EACH ROW EXECUTE FUNCTION arch_reject_change();
CREATE TRIGGER backup_archive_append_only BEFORE UPDATE OR DELETE ON "BackupArchive"
  FOR EACH ROW EXECUTE FUNCTION arch_reject_change();
CREATE TRIGGER cost_snapshot_append_only BEFORE UPDATE OR DELETE ON "CostSnapshot"
  FOR EACH ROW EXECUTE FUNCTION arch_reject_change();
