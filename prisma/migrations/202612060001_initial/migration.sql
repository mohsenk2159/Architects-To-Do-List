-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('OWNER', 'ADMIN', 'PM', 'MEMBER', 'FINANCE', 'CLIENT');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "DeploymentMode" AS ENUM ('CLOUD', 'PRIVATE', 'HYBRID');

-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ProjectRole" AS ENUM ('PM', 'MEMBER');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "Priority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "ScanStatus" AS ENUM ('PENDING', 'CLEAN', 'INFECTED', 'FAILED');

-- CreateEnum
CREATE TYPE "DocumentAccess" AS ENUM ('PROJECT', 'CONTRACT', 'FINANCE');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ContractStatus" AS ENUM ('DRAFT', 'ACTIVE', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'VOID');

-- CreateEnum
CREATE TYPE "PaymentKind" AS ENUM ('RECEIPT', 'REVERSAL');

-- CreateEnum
CREATE TYPE "TimeEntryStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "UploadStatus" AS ENUM ('INITIATED', 'FINALIZED', 'EXPIRED', 'FAILED');

-- CreateEnum
CREATE TYPE "ChatPresenceStatus" AS ENUM ('ONLINE', 'BUSY', 'DND', 'AWAY', 'OFFLINE');

-- CreateEnum
CREATE TYPE "ChatAttachmentKind" AS ENUM ('FILE', 'VOICE');

-- CreateTable
CREATE TABLE "Tenant" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "locale" VARCHAR(20) NOT NULL DEFAULT 'fa',
    "timezone" VARCHAR(80) NOT NULL DEFAULT 'Asia/Tehran',
    "defaultCurrency" CHAR(3) NOT NULL DEFAULT 'IRR',
    "deploymentMode" "DeploymentMode" NOT NULL DEFAULT 'HYBRID',
    "primaryDeploymentId" UUID NOT NULL,
    "authorityEpoch" INTEGER NOT NULL DEFAULT 1,
    "maintenanceReadOnly" BOOLEAN NOT NULL DEFAULT false,
    "allowCloudHeartbeat" BOOLEAN NOT NULL DEFAULT false,
    "storageQuotaBytes" BIGINT NOT NULL DEFAULT 107374182400,
    "auditRetentionDays" INTEGER NOT NULL DEFAULT 365,
    "backupRetentionDays" INTEGER NOT NULL DEFAULT 30,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "identityIssuer" VARCHAR(512) NOT NULL,
    "identitySubject" VARCHAR(255) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "displayName" VARCHAR(160) NOT NULL,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "locale" VARCHAR(20) NOT NULL DEFAULT 'fa',
    "timezone" VARCHAR(80) NOT NULL DEFAULT 'Asia/Tehran',
    "clientId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserRole" (
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "Role" NOT NULL,

    CONSTRAINT "UserRole_pkey" PRIMARY KEY ("tenantId","userId","role")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "csrfHash" CHAR(64) NOT NULL,
    "authEpoch" INTEGER NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invitation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "role" "Role" NOT NULL,
    "clientId" UUID,
    "tokenHash" CHAR(64) NOT NULL,
    "invitedById" UUID NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "acceptedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Client" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "email" VARCHAR(254),
    "phone" VARCHAR(40),
    "address" VARCHAR(1000),
    "notes" TEXT,
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contact" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "email" VARCHAR(254),
    "phone" VARCHAR(40),
    "position" VARCHAR(100),
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "managerId" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "status" "ProjectStatus" NOT NULL DEFAULT 'DRAFT',
    "startDate" DATE,
    "endDate" DATE,
    "currency" CHAR(3) NOT NULL DEFAULT 'IRR',
    "budget" DECIMAL(20,4),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectMember" (
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "ProjectRole" NOT NULL DEFAULT 'MEMBER',

    CONSTRAINT "ProjectMember_pkey" PRIMARY KEY ("tenantId","projectId","userId")
);

-- CreateTable
CREATE TABLE "Phase" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "position" INTEGER NOT NULL,
    "startDate" DATE,
    "endDate" DATE,
    "deliverable" VARCHAR(2000),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Phase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Task" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "phaseId" UUID,
    "assigneeId" UUID,
    "title" VARCHAR(240) NOT NULL,
    "description" TEXT,
    "status" "TaskStatus" NOT NULL DEFAULT 'TODO',
    "priority" "Priority" NOT NULL DEFAULT 'NORMAL',
    "dueDate" DATE,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskComment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "body" VARCHAR(5000) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "TaskComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "name" VARCHAR(240) NOT NULL,
    "description" TEXT,
    "accessClass" "DocumentAccess" NOT NULL DEFAULT 'PROJECT',
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentVersion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "uploadId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "originalName" VARCHAR(255) NOT NULL,
    "objectKey" VARCHAR(1024) NOT NULL,
    "contentType" VARCHAR(160) NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "scanStatus" "ScanStatus" NOT NULL DEFAULT 'PENDING',
    "scanCompletedAt" TIMESTAMPTZ(3),
    "publishedAt" TIMESTAMPTZ(3),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UploadSession" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "originalName" VARCHAR(255) NOT NULL,
    "objectKey" VARCHAR(1024) NOT NULL,
    "contentType" VARCHAR(160) NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "status" "UploadStatus" NOT NULL DEFAULT 'INITIATED',
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "finalizedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UploadSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Approval" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "documentVersionId" UUID NOT NULL,
    "reviewerId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "reason" VARCHAR(2000),
    "decidedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Approval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contract" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "number" VARCHAR(80) NOT NULL,
    "amount" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "startDate" DATE,
    "endDate" DATE,
    "snapshot" TEXT NOT NULL,
    "status" "ContractStatus" NOT NULL DEFAULT 'DRAFT',
    "supersedesId" UUID,
    "attachmentVersionId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Contract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "contractId" UUID,
    "number" VARCHAR(80),
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "currency" CHAR(3) NOT NULL,
    "issueDate" DATE,
    "dueDate" DATE NOT NULL,
    "subtotal" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "tax" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "total" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "issuedSnapshot" JSONB,
    "notes" VARCHAR(2000),
    "voidReason" VARCHAR(2000),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceItem" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "description" VARCHAR(1000) NOT NULL,
    "qty" DECIMAL(12,3) NOT NULL,
    "unitPrice" DECIMAL(20,4) NOT NULL,
    "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "subtotal" DECIMAL(20,4) NOT NULL,
    "tax" DECIMAL(20,4) NOT NULL,
    "total" DECIMAL(20,4) NOT NULL,

    CONSTRAINT "InvoiceItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "kind" "PaymentKind" NOT NULL DEFAULT 'RECEIPT',
    "amount" DECIMAL(20,4) NOT NULL,
    "paidAt" TIMESTAMPTZ(3) NOT NULL,
    "reversesId" UUID,
    "reference" VARCHAR(160),
    "reason" VARCHAR(2000),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "category" VARCHAR(80) NOT NULL,
    "description" VARCHAR(1000) NOT NULL,
    "amount" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "expenseDate" DATE NOT NULL,
    "receiptVersionId" UUID,
    "createdById" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeEntry" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "taskId" UUID,
    "userId" UUID NOT NULL,
    "workDate" DATE NOT NULL,
    "minutes" INTEGER NOT NULL,
    "description" VARCHAR(2000) NOT NULL,
    "status" "TimeEntryStatus" NOT NULL DEFAULT 'DRAFT',
    "reviewerId" UUID,
    "reviewedAt" TIMESTAMPTZ(3),
    "reviewReason" VARCHAR(2000),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TimeEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Meeting" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "title" VARCHAR(240) NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "timezone" VARCHAR(80) NOT NULL,
    "location" VARCHAR(500),
    "minutes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Meeting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeetingAttendee" (
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "userId" UUID NOT NULL,

    CONSTRAINT "MeetingAttendee_pkey" PRIMARY KEY ("tenantId","meetingId","userId")
);

-- CreateTable
CREATE TABLE "MeetingAction" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "description" VARCHAR(2000) NOT NULL,
    "assigneeId" UUID,
    "dueDate" DATE,
    "taskId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MeetingAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatSettings" (
    "tenantId" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "maxFileBytes" BIGINT NOT NULL DEFAULT 20971520,
    "retentionDays" INTEGER NOT NULL DEFAULT 7,
    "storagePath" VARCHAR(1024) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ChatSettings_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "ChatAccess" (
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "grantedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "grantedById" UUID,

    CONSTRAINT "ChatAccess_pkey" PRIMARY KEY ("tenantId","userId")
);

-- CreateTable
CREATE TABLE "ChatPresence" (
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "ChatPresenceStatus" NOT NULL DEFAULT 'OFFLINE',
    "lastSeenAt" TIMESTAMPTZ(3),
    "idleAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ChatPresence_pkey" PRIMARY KEY ("tenantId","userId")
);

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "senderId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "text" VARCHAR(10000) NOT NULL,
    "style" JSONB NOT NULL,
    "clientRequestId" UUID,
    "readAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatAttachment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "messageId" UUID,
    "senderId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "kind" "ChatAttachmentKind" NOT NULL DEFAULT 'FILE',
    "name" VARCHAR(180) NOT NULL,
    "mime" VARCHAR(160) NOT NULL,
    "bytes" BIGINT NOT NULL,
    "objectKey" VARCHAR(1024) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "eventKey" VARCHAR(255) NOT NULL,
    "messageKey" VARCHAR(100) NOT NULL,
    "messageArgs" JSONB NOT NULL,
    "targetType" VARCHAR(80) NOT NULL,
    "targetId" UUID NOT NULL,
    "readAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "actorId" UUID,
    "requestId" VARCHAR(100) NOT NULL,
    "action" VARCHAR(100) NOT NULL,
    "entityType" VARCHAR(80) NOT NULL,
    "entityId" UUID NOT NULL,
    "changedFields" JSONB NOT NULL,
    "reason" VARCHAR(2000),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "eventKey" VARCHAR(255) NOT NULL,
    "topic" VARCHAR(100) NOT NULL,
    "aggregateType" VARCHAR(80) NOT NULL,
    "aggregateId" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMPTZ(3),
    "processedAt" TIMESTAMPTZ(3),
    "lastErrorCode" VARCHAR(100),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyRecord" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "route" VARCHAR(255) NOT NULL,
    "key" VARCHAR(128) NOT NULL,
    "requestHash" CHAR(64) NOT NULL,
    "responseStatus" INTEGER,
    "responseBody" JSONB,
    "completedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExportJob" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "reportType" VARCHAR(80) NOT NULL,
    "filters" JSONB NOT NULL,
    "authorizationSnapshot" JSONB NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "objectKey" VARCHAR(1024),
    "rowCount" INTEGER,
    "errorCode" VARCHAR(100),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ExportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeploymentStatus" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "deploymentId" UUID NOT NULL,
    "releaseVersion" VARCHAR(80) NOT NULL,
    "lastBackupAt" TIMESTAMPTZ(3),
    "lastRestoreDrillAt" TIMESTAMPTZ(3),
    "healthy" BOOLEAN NOT NULL DEFAULT false,
    "lastCheckedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DeploymentStatus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NumberCounter" (
    "tenantId" UUID NOT NULL,
    "series" VARCHAR(40) NOT NULL,
    "year" INTEGER NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "NumberCounter_pkey" PRIMARY KEY ("tenantId","series","year")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_slug_key" ON "Tenant"("slug");

-- CreateIndex
CREATE INDEX "User_tenantId_status_idx" ON "User"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "User_tenantId_id_key" ON "User"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "User_tenantId_email_key" ON "User"("tenantId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "User_tenantId_identityIssuer_identitySubject_key" ON "User"("tenantId", "identityIssuer", "identitySubject");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_tenantId_userId_expiresAt_idx" ON "Session"("tenantId", "userId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_tokenHash_key" ON "Invitation"("tokenHash");

-- CreateIndex
CREATE INDEX "Invitation_tenantId_email_expiresAt_idx" ON "Invitation"("tenantId", "email", "expiresAt");

-- CreateIndex
CREATE INDEX "Client_tenantId_archivedAt_name_idx" ON "Client"("tenantId", "archivedAt", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Client_tenantId_id_key" ON "Client"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Contact_tenantId_clientId_idx" ON "Contact"("tenantId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "Contact_tenantId_id_key" ON "Contact"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Project_tenantId_status_updatedAt_id_idx" ON "Project"("tenantId", "status", "updatedAt", "id");

-- CreateIndex
CREATE INDEX "Project_tenantId_clientId_idx" ON "Project"("tenantId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "Project_tenantId_id_key" ON "Project"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Project_tenantId_id_clientId_key" ON "Project"("tenantId", "id", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "Project_tenantId_id_currency_key" ON "Project"("tenantId", "id", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "Project_tenantId_code_key" ON "Project"("tenantId", "code");

-- CreateIndex
CREATE INDEX "ProjectMember_tenantId_userId_idx" ON "ProjectMember"("tenantId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Phase_tenantId_projectId_id_key" ON "Phase"("tenantId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Phase_tenantId_projectId_position_key" ON "Phase"("tenantId", "projectId", "position");

-- CreateIndex
CREATE INDEX "Task_tenantId_projectId_status_dueDate_id_idx" ON "Task"("tenantId", "projectId", "status", "dueDate", "id");

-- CreateIndex
CREATE INDEX "Task_tenantId_assigneeId_status_idx" ON "Task"("tenantId", "assigneeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Task_tenantId_projectId_id_key" ON "Task"("tenantId", "projectId", "id");

-- CreateIndex
CREATE INDEX "TaskComment_tenantId_taskId_createdAt_id_idx" ON "TaskComment"("tenantId", "taskId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Document_tenantId_projectId_updatedAt_id_idx" ON "Document"("tenantId", "projectId", "updatedAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Document_tenantId_projectId_id_key" ON "Document"("tenantId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_uploadId_key" ON "DocumentVersion"("uploadId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_objectKey_key" ON "DocumentVersion"("objectKey");

-- CreateIndex
CREATE INDEX "DocumentVersion_tenantId_scanStatus_createdAt_idx" ON "DocumentVersion"("tenantId", "scanStatus", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_tenantId_projectId_documentId_id_key" ON "DocumentVersion"("tenantId", "projectId", "documentId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_tenantId_projectId_documentId_uploadId_key" ON "DocumentVersion"("tenantId", "projectId", "documentId", "uploadId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_tenantId_projectId_id_key" ON "DocumentVersion"("tenantId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_tenantId_documentId_number_key" ON "DocumentVersion"("tenantId", "documentId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "UploadSession_objectKey_key" ON "UploadSession"("objectKey");

-- CreateIndex
CREATE INDEX "UploadSession_tenantId_status_expiresAt_idx" ON "UploadSession"("tenantId", "status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "UploadSession_tenantId_projectId_documentId_id_key" ON "UploadSession"("tenantId", "projectId", "documentId", "id");

-- CreateIndex
CREATE INDEX "Approval_tenantId_reviewerId_status_createdAt_idx" ON "Approval"("tenantId", "reviewerId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Approval_tenantId_documentId_status_idx" ON "Approval"("tenantId", "documentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Contract_supersedesId_key" ON "Contract"("supersedesId");

-- CreateIndex
CREATE INDEX "Contract_tenantId_projectId_status_idx" ON "Contract"("tenantId", "projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Contract_tenantId_projectId_id_key" ON "Contract"("tenantId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Contract_tenantId_number_key" ON "Contract"("tenantId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Contract_tenantId_projectId_supersedesId_key" ON "Contract"("tenantId", "projectId", "supersedesId");

-- CreateIndex
CREATE INDEX "Invoice_tenantId_status_dueDate_id_idx" ON "Invoice"("tenantId", "status", "dueDate", "id");

-- CreateIndex
CREATE INDEX "Invoice_tenantId_clientId_idx" ON "Invoice"("tenantId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_tenantId_projectId_id_key" ON "Invoice"("tenantId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_tenantId_projectId_id_currency_key" ON "Invoice"("tenantId", "projectId", "id", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_tenantId_number_key" ON "Invoice"("tenantId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceItem_tenantId_invoiceId_position_key" ON "InvoiceItem"("tenantId", "invoiceId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_reversesId_key" ON "Payment"("reversesId");

-- CreateIndex
CREATE INDEX "Payment_tenantId_invoiceId_createdAt_id_idx" ON "Payment"("tenantId", "invoiceId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_tenantId_projectId_invoiceId_id_key" ON "Payment"("tenantId", "projectId", "invoiceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_tenantId_projectId_invoiceId_reversesId_key" ON "Payment"("tenantId", "projectId", "invoiceId", "reversesId");

-- CreateIndex
CREATE INDEX "Expense_tenantId_projectId_expenseDate_id_idx" ON "Expense"("tenantId", "projectId", "expenseDate", "id");

-- CreateIndex
CREATE INDEX "TimeEntry_tenantId_userId_workDate_idx" ON "TimeEntry"("tenantId", "userId", "workDate");

-- CreateIndex
CREATE INDEX "TimeEntry_tenantId_projectId_status_workDate_idx" ON "TimeEntry"("tenantId", "projectId", "status", "workDate");

-- CreateIndex
CREATE INDEX "Meeting_tenantId_projectId_startsAt_idx" ON "Meeting"("tenantId", "projectId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "Meeting_tenantId_projectId_id_key" ON "Meeting"("tenantId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MeetingAction_taskId_key" ON "MeetingAction"("taskId");

-- CreateIndex
CREATE INDEX "MeetingAction_tenantId_meetingId_idx" ON "MeetingAction"("tenantId", "meetingId");

-- CreateIndex
CREATE INDEX "ChatAccess_tenantId_grantedAt_idx" ON "ChatAccess"("tenantId", "grantedAt");

-- CreateIndex
CREATE INDEX "ChatPresence_tenantId_status_lastSeenAt_idx" ON "ChatPresence"("tenantId", "status", "lastSeenAt");

-- CreateIndex
CREATE INDEX "ChatMessage_tenantId_senderId_recipientId_createdAt_id_idx" ON "ChatMessage"("tenantId", "senderId", "recipientId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "ChatMessage_tenantId_recipientId_readAt_createdAt_id_idx" ON "ChatMessage"("tenantId", "recipientId", "readAt", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ChatMessage_tenantId_id_key" ON "ChatMessage"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ChatMessage_tenantId_senderId_clientRequestId_key" ON "ChatMessage"("tenantId", "senderId", "clientRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "ChatAttachment_objectKey_key" ON "ChatAttachment"("objectKey");

-- CreateIndex
CREATE INDEX "ChatAttachment_tenantId_messageId_idx" ON "ChatAttachment"("tenantId", "messageId");

-- CreateIndex
CREATE INDEX "ChatAttachment_tenantId_expiresAt_deletedAt_idx" ON "ChatAttachment"("tenantId", "expiresAt", "deletedAt");

-- CreateIndex
CREATE INDEX "ChatAttachment_tenantId_senderId_recipientId_createdAt_idx" ON "ChatAttachment"("tenantId", "senderId", "recipientId", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_tenantId_userId_readAt_createdAt_id_idx" ON "Notification"("tenantId", "userId", "readAt", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_tenantId_userId_eventKey_key" ON "Notification"("tenantId", "userId", "eventKey");

-- CreateIndex
CREATE INDEX "AuditEvent_tenantId_createdAt_id_idx" ON "AuditEvent"("tenantId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "AuditEvent_tenantId_entityType_entityId_idx" ON "AuditEvent"("tenantId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "OutboxEvent_tenantId_processedAt_availableAt_lockedUntil_idx" ON "OutboxEvent"("tenantId", "processedAt", "availableAt", "lockedUntil");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_tenantId_eventKey_key" ON "OutboxEvent"("tenantId", "eventKey");

-- CreateIndex
CREATE INDEX "IdempotencyRecord_tenantId_expiresAt_idx" ON "IdempotencyRecord"("tenantId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyRecord_tenantId_userId_route_key_key" ON "IdempotencyRecord"("tenantId", "userId", "route", "key");

-- CreateIndex
CREATE UNIQUE INDEX "ExportJob_objectKey_key" ON "ExportJob"("objectKey");

-- CreateIndex
CREATE INDEX "ExportJob_tenantId_requestedById_createdAt_id_idx" ON "ExportJob"("tenantId", "requestedById", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DeploymentStatus_tenantId_deploymentId_key" ON "DeploymentStatus"("tenantId", "deploymentId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_tenantId_clientId_fkey" FOREIGN KEY ("tenantId", "clientId") REFERENCES "Client"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_tenantId_clientId_fkey" FOREIGN KEY ("tenantId", "clientId") REFERENCES "Client"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_tenantId_invitedById_fkey" FOREIGN KEY ("tenantId", "invitedById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_tenantId_clientId_fkey" FOREIGN KEY ("tenantId", "clientId") REFERENCES "Client"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_tenantId_clientId_fkey" FOREIGN KEY ("tenantId", "clientId") REFERENCES "Client"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_tenantId_managerId_fkey" FOREIGN KEY ("tenantId", "managerId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Phase" ADD CONSTRAINT "Phase_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_tenantId_projectId_phaseId_fkey" FOREIGN KEY ("tenantId", "projectId", "phaseId") REFERENCES "Phase"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_tenantId_projectId_assigneeId_fkey" FOREIGN KEY ("tenantId", "projectId", "assigneeId") REFERENCES "ProjectMember"("tenantId", "projectId", "userId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_tenantId_projectId_taskId_fkey" FOREIGN KEY ("tenantId", "projectId", "taskId") REFERENCES "Task"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_tenantId_authorId_fkey" FOREIGN KEY ("tenantId", "authorId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_tenantId_projectId_documentId_fkey" FOREIGN KEY ("tenantId", "projectId", "documentId") REFERENCES "Document"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_tenantId_projectId_documentId_uploadId_fkey" FOREIGN KEY ("tenantId", "projectId", "documentId", "uploadId") REFERENCES "UploadSession"("tenantId", "projectId", "documentId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_tenantId_createdById_fkey" FOREIGN KEY ("tenantId", "createdById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "UploadSession" ADD CONSTRAINT "UploadSession_tenantId_projectId_documentId_fkey" FOREIGN KEY ("tenantId", "projectId", "documentId") REFERENCES "Document"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "UploadSession" ADD CONSTRAINT "UploadSession_tenantId_createdById_fkey" FOREIGN KEY ("tenantId", "createdById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Approval" ADD CONSTRAINT "Approval_tenantId_projectId_documentId_fkey" FOREIGN KEY ("tenantId", "projectId", "documentId") REFERENCES "Document"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Approval" ADD CONSTRAINT "Approval_tenantId_projectId_documentId_documentVersionId_fkey" FOREIGN KEY ("tenantId", "projectId", "documentId", "documentVersionId") REFERENCES "DocumentVersion"("tenantId", "projectId", "documentId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Approval" ADD CONSTRAINT "Approval_tenantId_reviewerId_fkey" FOREIGN KEY ("tenantId", "reviewerId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Approval" ADD CONSTRAINT "Approval_tenantId_requestedById_fkey" FOREIGN KEY ("tenantId", "requestedById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_tenantId_projectId_currency_fkey" FOREIGN KEY ("tenantId", "projectId", "currency") REFERENCES "Project"("tenantId", "id", "currency") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_tenantId_projectId_supersedesId_fkey" FOREIGN KEY ("tenantId", "projectId", "supersedesId") REFERENCES "Contract"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_tenantId_projectId_attachmentVersionId_fkey" FOREIGN KEY ("tenantId", "projectId", "attachmentVersionId") REFERENCES "DocumentVersion"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_tenantId_projectId_currency_fkey" FOREIGN KEY ("tenantId", "projectId", "currency") REFERENCES "Project"("tenantId", "id", "currency") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_tenantId_clientId_fkey" FOREIGN KEY ("tenantId", "clientId") REFERENCES "Client"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_tenantId_projectId_contractId_fkey" FOREIGN KEY ("tenantId", "projectId", "contractId") REFERENCES "Contract"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "InvoiceItem" ADD CONSTRAINT "InvoiceItem_tenantId_projectId_invoiceId_fkey" FOREIGN KEY ("tenantId", "projectId", "invoiceId") REFERENCES "Invoice"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_tenantId_projectId_invoiceId_currency_fkey" FOREIGN KEY ("tenantId", "projectId", "invoiceId", "currency") REFERENCES "Invoice"("tenantId", "projectId", "id", "currency") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_tenantId_projectId_invoiceId_reversesId_fkey" FOREIGN KEY ("tenantId", "projectId", "invoiceId", "reversesId") REFERENCES "Payment"("tenantId", "projectId", "invoiceId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_tenantId_createdById_fkey" FOREIGN KEY ("tenantId", "createdById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_tenantId_projectId_currency_fkey" FOREIGN KEY ("tenantId", "projectId", "currency") REFERENCES "Project"("tenantId", "id", "currency") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_tenantId_projectId_receiptVersionId_fkey" FOREIGN KEY ("tenantId", "projectId", "receiptVersionId") REFERENCES "DocumentVersion"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_tenantId_createdById_fkey" FOREIGN KEY ("tenantId", "createdById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_tenantId_projectId_taskId_fkey" FOREIGN KEY ("tenantId", "projectId", "taskId") REFERENCES "Task"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_tenantId_reviewerId_fkey" FOREIGN KEY ("tenantId", "reviewerId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_tenantId_projectId_fkey" FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MeetingAttendee" ADD CONSTRAINT "MeetingAttendee_tenantId_projectId_meetingId_fkey" FOREIGN KEY ("tenantId", "projectId", "meetingId") REFERENCES "Meeting"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MeetingAttendee" ADD CONSTRAINT "MeetingAttendee_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MeetingAction" ADD CONSTRAINT "MeetingAction_tenantId_projectId_meetingId_fkey" FOREIGN KEY ("tenantId", "projectId", "meetingId") REFERENCES "Meeting"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MeetingAction" ADD CONSTRAINT "MeetingAction_tenantId_projectId_taskId_fkey" FOREIGN KEY ("tenantId", "projectId", "taskId") REFERENCES "Task"("tenantId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MeetingAction" ADD CONSTRAINT "MeetingAction_tenantId_projectId_assigneeId_fkey" FOREIGN KEY ("tenantId", "projectId", "assigneeId") REFERENCES "ProjectMember"("tenantId", "projectId", "userId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChatSettings" ADD CONSTRAINT "ChatSettings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChatAccess" ADD CONSTRAINT "ChatAccess_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChatAccess" ADD CONSTRAINT "ChatAccess_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChatAccess" ADD CONSTRAINT "ChatAccess_tenantId_grantedById_fkey" FOREIGN KEY ("tenantId", "grantedById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChatPresence" ADD CONSTRAINT "ChatPresence_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChatPresence" ADD CONSTRAINT "ChatPresence_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_tenantId_senderId_fkey" FOREIGN KEY ("tenantId", "senderId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_tenantId_recipientId_fkey" FOREIGN KEY ("tenantId", "recipientId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChatAttachment" ADD CONSTRAINT "ChatAttachment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChatAttachment" ADD CONSTRAINT "ChatAttachment_tenantId_messageId_fkey" FOREIGN KEY ("tenantId", "messageId") REFERENCES "ChatMessage"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChatAttachment" ADD CONSTRAINT "ChatAttachment_tenantId_senderId_fkey" FOREIGN KEY ("tenantId", "senderId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ChatAttachment" ADD CONSTRAINT "ChatAttachment_tenantId_recipientId_fkey" FOREIGN KEY ("tenantId", "recipientId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_tenantId_actorId_fkey" FOREIGN KEY ("tenantId", "actorId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OutboxEvent" ADD CONSTRAINT "OutboxEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "IdempotencyRecord" ADD CONSTRAINT "IdempotencyRecord_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExportJob" ADD CONSTRAINT "ExportJob_tenantId_requestedById_fkey" FOREIGN KEY ("tenantId", "requestedById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DeploymentStatus" ADD CONSTRAINT "DeploymentStatus_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "NumberCounter" ADD CONSTRAINT "NumberCounter_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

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

