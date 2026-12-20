-- CreateEnum
CREATE TYPE "OutcomeKind" AS ENUM ('TECHNOLOGY', 'IP', 'SOFTWARE', 'KNOWLEDGE', 'CAPABILITY', 'PRODUCTIVITY', 'FUTURE_OPPORTUNITY', 'ORG_CONTRIBUTION');

-- CreateEnum
CREATE TYPE "OutcomeStatus" AS ENUM ('PROPOSED', 'IN_PROGRESS', 'DELIVERED', 'OBSERVING', 'VERIFIED', 'REALIZED');

-- CreateTable
CREATE TABLE "Outcome" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "kind" "OutcomeKind" NOT NULL,
    "status" "OutcomeStatus" NOT NULL DEFAULT 'PROPOSED',
    "originDepartmentId" TEXT,
    "originProjectId" TEXT,
    "startedOn" DATE,
    "completedOn" DATE,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Outcome_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Outcome_organizationId_status_idx" ON "Outcome"("organizationId", "status");

-- CreateIndex
CREATE INDEX "Outcome_organizationId_kind_idx" ON "Outcome"("organizationId", "kind");

-- AddForeignKey
ALTER TABLE "Outcome" ADD CONSTRAINT "Outcome_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Outcome" ADD CONSTRAINT "Outcome_originDepartmentId_fkey" FOREIGN KEY ("originDepartmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Outcome" ADD CONSTRAINT "Outcome_originProjectId_fkey" FOREIGN KEY ("originProjectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Outcome" ADD CONSTRAINT "Outcome_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
