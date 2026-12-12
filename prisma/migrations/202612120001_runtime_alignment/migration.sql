-- Runtime alignment: extended roles, branding/profile fields, document review & confidentiality, operations, reliability & design review.

ALTER TYPE "Role" ADD VALUE 'ARCHITECT';

ALTER TYPE "Role" ADD VALUE 'DRAFTER';

ALTER TYPE "Role" ADD VALUE 'ENGINEER';

ALTER TYPE "Role" ADD VALUE 'SUPERVISOR';

-- CreateEnum
CREATE TYPE "DocumentVisibility" AS ENUM ('PROJECT', 'MANAGERS', 'SELECTED');

-- CreateEnum
CREATE TYPE "DocumentReviewStatus" AS ENUM ('DRAFT', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "FinancialPeriodStatus" AS ENUM ('CLOSED', 'REOPENED');

-- CreateEnum
CREATE TYPE "ChangeRequestStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "WorkTimerStatus" AS ENUM ('RUNNING', 'STOPPED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DesignIssueStatus" AS ENUM ('OPEN', 'RESOLVED');

-- CreateEnum
CREATE TYPE "DesignIndexStatus" AS ENUM ('QUEUED', 'RUNNING', 'READY', 'EMPTY', 'UNAVAILABLE', 'UNSUPPORTED', 'FAILED');

ALTER TABLE "Tenant"
    ADD COLUMN "calendar" VARCHAR(20) NOT NULL DEFAULT 'persian',
    ADD COLUMN "workdayHours" DOUBLE PRECISION NOT NULL DEFAULT 8,
    ADD COLUMN "workdays" INTEGER[] DEFAULT ARRAY[6, 0, 1, 2, 3]::INTEGER[],
    ADD COLUMN "logoFileId" UUID,
    ADD COLUMN "letterheadFileId" UUID,
    ADD COLUMN "loginMotion" JSONB;

ALTER TABLE "User"
    ADD COLUMN "login" VARCHAR(100),
    ADD COLUMN "title" VARCHAR(160),
    ADD COLUMN "capacityHours" DOUBLE PRECISION NOT NULL DEFAULT 8,
    ADD COLUMN "financeAccess" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "photoFileId" UUID,
    ADD COLUMN "deletedAt" TIMESTAMPTZ(3);

ALTER TABLE "Document"
    ADD COLUMN "visibility" "DocumentVisibility" NOT NULL DEFAULT 'PROJECT',
    ADD COLUMN "allowedUserIds" UUID[] DEFAULT ARRAY[]::UUID[],
    ADD COLUMN "versionGroupId" UUID;

-- CreateTable
CREATE TABLE "DocumentReview" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "documentVersionId" UUID NOT NULL,
    "status" "DocumentReviewStatus" NOT NULL DEFAULT 'DRAFT',
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMPTZ(3),
    "reviewNote" VARCHAR(1000) NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DocumentReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrashEntry" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "collection" VARCHAR(40) NOT NULL,
    "recordId" UUID NOT NULL,
    "name" VARCHAR(240) NOT NULL,
    "recordCount" INTEGER NOT NULL DEFAULT 1,
    "record" JSONB NOT NULL,
    "removed" JSONB NOT NULL,
    "links" JSONB NOT NULL DEFAULT '[]',
    "deletedById" UUID,
    "deletedBy" VARCHAR(160) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "TrashEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialPeriod" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "throughDate" DATE NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "status" "FinancialPeriodStatus" NOT NULL DEFAULT 'CLOSED',
    "closedById" UUID NOT NULL,
    "closedBy" VARCHAR(160) NOT NULL,
    "closedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reopenedAt" TIMESTAMPTZ(3),
    "reopenedBy" VARCHAR(160),
    "reopenReason" VARCHAR(1000),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "FinancialPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialAuditEntry" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "collection" VARCHAR(40) NOT NULL,
    "recordId" UUID NOT NULL,
    "actorId" UUID,
    "actor" VARCHAR(160) NOT NULL,
    "summary" VARCHAR(500) NOT NULL,
    "changes" JSONB NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinancialAuditEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BackupArchive" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "portable" BOOLEAN NOT NULL DEFAULT false,
    "sha256" CHAR(64) NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "fileCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BackupArchive_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRequest" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "decidedById" UUID,
    "title" VARCHAR(200) NOT NULL,
    "description" VARCHAR(20000) NOT NULL,
    "fee" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "extraDays" INTEGER NOT NULL DEFAULT 0,
    "evidenceFileIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "status" "ChangeRequestStatus" NOT NULL DEFAULT 'DRAFT',
    "reason" VARCHAR(2000),
    "clientApprovalReference" VARCHAR(1000),
    "decidedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectBaseline" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectBaseline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeRate" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "hourlyCost" DECIMAL(20,4) NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "createdById" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InternalCost" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    "createdById" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "InternalCost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CostSnapshot" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "timeEntryId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "amount" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "hours" DOUBLE PRECISION NOT NULL,
    "hourlyCost" DECIMAL(20,4) NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CostSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkTimer" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stoppedAt" TIMESTAMPTZ(3),
    "status" "WorkTimerStatus" NOT NULL DEFAULT 'RUNNING',
    "reason" VARCHAR(2000),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkTimer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeetingTaskLink" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeetingTaskLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignReviewIssue" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(4000) NOT NULL,
    "page" INTEGER,
    "position" VARCHAR(300) NOT NULL DEFAULT '',
    "modelViewpoint" VARCHAR(1000) NOT NULL DEFAULT '',
    "resolution" VARCHAR(1000) NOT NULL DEFAULT '',
    "status" "DesignIssueStatus" NOT NULL DEFAULT 'OPEN',
    "dueDate" DATE NOT NULL,
    "assigneeId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "history" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DesignReviewIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignTextIndex" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "language" VARCHAR(20) NOT NULL,
    "status" "DesignIndexStatus" NOT NULL DEFAULT 'QUEUED',
    "text" TEXT NOT NULL DEFAULT '',
    "engine" VARCHAR(40) NOT NULL DEFAULT '',
    "truncated" BOOLEAN NOT NULL DEFAULT false,
    "message" VARCHAR(1000) NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DesignTextIndex_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "User_tenantId_login_idx" ON "User"("tenantId", "login");

-- CreateIndex
CREATE INDEX "DocumentReview_tenantId_documentId_status_idx" ON "DocumentReview"("tenantId", "documentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentReview_tenantId_documentVersionId_key" ON "DocumentReview"("tenantId", "documentVersionId");

-- CreateIndex
CREATE INDEX "TrashEntry_tenantId_deletedAt_id_idx" ON "TrashEntry"("tenantId", "deletedAt", "id");

-- CreateIndex
CREATE INDEX "TrashEntry_tenantId_collection_recordId_idx" ON "TrashEntry"("tenantId", "collection", "recordId");

-- CreateIndex
CREATE INDEX "FinancialPeriod_tenantId_projectId_status_throughDate_idx" ON "FinancialPeriod"("tenantId", "projectId", "status", "throughDate");

-- CreateIndex
CREATE INDEX "FinancialAuditEntry_tenantId_projectId_at_id_idx" ON "FinancialAuditEntry"("tenantId", "projectId", "at", "id");

-- CreateIndex
CREATE INDEX "BackupArchive_tenantId_createdAt_id_idx" ON "BackupArchive"("tenantId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "ChangeRequest_tenantId_projectId_status_createdAt_idx" ON "ChangeRequest"("tenantId", "projectId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ProjectBaseline_tenantId_projectId_createdAt_idx" ON "ProjectBaseline"("tenantId", "projectId", "createdAt");

-- CreateIndex
CREATE INDEX "EmployeeRate_tenantId_employeeId_effectiveDate_idx" ON "EmployeeRate"("tenantId", "employeeId", "effectiveDate");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeRate_tenantId_employeeId_currency_effectiveDate_key" ON "EmployeeRate"("tenantId", "employeeId", "currency", "effectiveDate");

-- CreateIndex
CREATE INDEX "InternalCost_tenantId_projectId_status_date_idx" ON "InternalCost"("tenantId", "projectId", "status", "date");

-- CreateIndex
CREATE INDEX "CostSnapshot_tenantId_projectId_recordedAt_idx" ON "CostSnapshot"("tenantId", "projectId", "recordedAt");

-- CreateIndex
CREATE INDEX "CostSnapshot_tenantId_timeEntryId_idx" ON "CostSnapshot"("tenantId", "timeEntryId");

-- CreateIndex
CREATE INDEX "WorkTimer_tenantId_employeeId_status_idx" ON "WorkTimer"("tenantId", "employeeId", "status");

-- CreateIndex
CREATE INDEX "WorkTimer_tenantId_projectId_taskId_idx" ON "WorkTimer"("tenantId", "projectId", "taskId");

-- CreateIndex
CREATE UNIQUE INDEX "MeetingTaskLink_tenantId_meetingId_taskId_key" ON "MeetingTaskLink"("tenantId", "meetingId", "taskId");

-- CreateIndex
CREATE INDEX "DesignReviewIssue_tenantId_projectId_status_dueDate_idx" ON "DesignReviewIssue"("tenantId", "projectId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "DesignReviewIssue_tenantId_documentId_revisionNumber_idx" ON "DesignReviewIssue"("tenantId", "documentId", "revisionNumber");

-- CreateIndex
CREATE INDEX "DesignTextIndex_tenantId_projectId_status_idx" ON "DesignTextIndex"("tenantId", "projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DesignTextIndex_tenantId_projectId_documentId_key" ON "DesignTextIndex"("tenantId", "projectId", "documentId");

-- CreateIndex
CREATE UNIQUE INDEX "DesignTextIndex_tenantId_jobId_key" ON "DesignTextIndex"("tenantId", "jobId");

-- AddForeignKey
ALTER TABLE "DocumentReview" ADD CONSTRAINT "DocumentReview_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DocumentReview" ADD CONSTRAINT "DocumentReview_tenantId_projectId_documentId_fkey" FOREIGN KEY ("tenantId", "projectId", "documentId") REFERENCES "Document"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DocumentReview" ADD CONSTRAINT "DocumentReview_tenantId_projectId_documentVersionId_fkey" FOREIGN KEY ("tenantId", "projectId", "documentVersionId") REFERENCES "DocumentVersion"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DocumentReview" ADD CONSTRAINT "DocumentReview_tenantId_reviewedById_fkey" FOREIGN KEY ("tenantId", "reviewedById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TrashEntry" ADD CONSTRAINT "TrashEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TrashEntry" ADD CONSTRAINT "TrashEntry_tenantId_deletedById_fkey" FOREIGN KEY ("tenantId", "deletedById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialPeriod" ADD CONSTRAINT "FinancialPeriod_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialPeriod" ADD CONSTRAINT "FinancialPeriod_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialPeriod" ADD CONSTRAINT "FinancialPeriod_tenantId_closedById_fkey" FOREIGN KEY ("tenantId", "closedById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialAuditEntry" ADD CONSTRAINT "FinancialAuditEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialAuditEntry" ADD CONSTRAINT "FinancialAuditEntry_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FinancialAuditEntry" ADD CONSTRAINT "FinancialAuditEntry_tenantId_actorId_fkey" FOREIGN KEY ("tenantId", "actorId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "BackupArchive" ADD CONSTRAINT "BackupArchive_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "BackupArchive" ADD CONSTRAINT "BackupArchive_tenantId_createdById_fkey" FOREIGN KEY ("tenantId", "createdById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChangeRequest" ADD CONSTRAINT "ChangeRequest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChangeRequest" ADD CONSTRAINT "ChangeRequest_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChangeRequest" ADD CONSTRAINT "ChangeRequest_tenantId_createdById_fkey" FOREIGN KEY ("tenantId", "createdById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChangeRequest" ADD CONSTRAINT "ChangeRequest_tenantId_decidedById_fkey" FOREIGN KEY ("tenantId", "decidedById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ProjectBaseline" ADD CONSTRAINT "ProjectBaseline_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ProjectBaseline" ADD CONSTRAINT "ProjectBaseline_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ProjectBaseline" ADD CONSTRAINT "ProjectBaseline_tenantId_createdById_fkey" FOREIGN KEY ("tenantId", "createdById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EmployeeRate" ADD CONSTRAINT "EmployeeRate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EmployeeRate" ADD CONSTRAINT "EmployeeRate_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "EmployeeRate" ADD CONSTRAINT "EmployeeRate_tenantId_createdById_fkey" FOREIGN KEY ("tenantId", "createdById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "InternalCost" ADD CONSTRAINT "InternalCost_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "InternalCost" ADD CONSTRAINT "InternalCost_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "InternalCost" ADD CONSTRAINT "InternalCost_tenantId_createdById_fkey" FOREIGN KEY ("tenantId", "createdById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CostSnapshot" ADD CONSTRAINT "CostSnapshot_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CostSnapshot" ADD CONSTRAINT "CostSnapshot_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CostSnapshot" ADD CONSTRAINT "CostSnapshot_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "WorkTimer" ADD CONSTRAINT "WorkTimer_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "WorkTimer" ADD CONSTRAINT "WorkTimer_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "WorkTimer" ADD CONSTRAINT "WorkTimer_tenantId_projectId_taskId_fkey" FOREIGN KEY ("tenantId", "projectId", "taskId") REFERENCES "Task"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "WorkTimer" ADD CONSTRAINT "WorkTimer_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MeetingTaskLink" ADD CONSTRAINT "MeetingTaskLink_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MeetingTaskLink" ADD CONSTRAINT "MeetingTaskLink_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MeetingTaskLink" ADD CONSTRAINT "MeetingTaskLink_tenantId_projectId_meetingId_fkey" FOREIGN KEY ("tenantId", "projectId", "meetingId") REFERENCES "Meeting"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MeetingTaskLink" ADD CONSTRAINT "MeetingTaskLink_tenantId_projectId_taskId_fkey" FOREIGN KEY ("tenantId", "projectId", "taskId") REFERENCES "Task"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MeetingTaskLink" ADD CONSTRAINT "MeetingTaskLink_tenantId_createdById_fkey" FOREIGN KEY ("tenantId", "createdById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DesignReviewIssue" ADD CONSTRAINT "DesignReviewIssue_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DesignReviewIssue" ADD CONSTRAINT "DesignReviewIssue_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DesignReviewIssue" ADD CONSTRAINT "DesignReviewIssue_tenantId_projectId_documentId_fkey" FOREIGN KEY ("tenantId", "projectId", "documentId") REFERENCES "Document"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DesignReviewIssue" ADD CONSTRAINT "DesignReviewIssue_tenantId_assigneeId_fkey" FOREIGN KEY ("tenantId", "assigneeId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DesignReviewIssue" ADD CONSTRAINT "DesignReviewIssue_tenantId_createdById_fkey" FOREIGN KEY ("tenantId", "createdById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DesignTextIndex" ADD CONSTRAINT "DesignTextIndex_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DesignTextIndex" ADD CONSTRAINT "DesignTextIndex_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DesignTextIndex" ADD CONSTRAINT "DesignTextIndex_tenantId_projectId_documentId_fkey" FOREIGN KEY ("tenantId", "projectId", "documentId") REFERENCES "Document"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DesignTextIndex" ADD CONSTRAINT "DesignTextIndex_tenantId_requestedById_fkey" FOREIGN KEY ("tenantId", "requestedById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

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

