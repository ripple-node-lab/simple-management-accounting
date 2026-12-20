-- CreateEnum
CREATE TYPE "OutcomeEvidenceKind" AS ENUM ('LINK', 'DOCUMENT', 'MEASUREMENT');

-- CreateEnum
CREATE TYPE "OutcomeLinkRelation" AS ENUM ('USED_BY', 'PROPAGATED_TO');

-- CreateTable
CREATE TABLE "OutcomeEvidence" (
    "id" TEXT NOT NULL,
    "outcomeId" TEXT NOT NULL,
    "kind" "OutcomeEvidenceKind" NOT NULL,
    "content" TEXT NOT NULL,
    "url" TEXT,
    "recordedOn" DATE NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutcomeEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutcomeLink" (
    "id" TEXT NOT NULL,
    "outcomeId" TEXT NOT NULL,
    "departmentId" TEXT,
    "projectId" TEXT,
    "relation" "OutcomeLinkRelation" NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutcomeLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutcomeEvidence_outcomeId_recordedOn_idx" ON "OutcomeEvidence"("outcomeId", "recordedOn");

-- CreateIndex
CREATE INDEX "OutcomeLink_outcomeId_idx" ON "OutcomeLink"("outcomeId");

-- CreateIndex
CREATE UNIQUE INDEX "OutcomeLink_outcomeId_departmentId_projectId_relation_key" ON "OutcomeLink"("outcomeId", "departmentId", "projectId", "relation");

-- AddForeignKey
ALTER TABLE "OutcomeEvidence" ADD CONSTRAINT "OutcomeEvidence_outcomeId_fkey" FOREIGN KEY ("outcomeId") REFERENCES "Outcome"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutcomeEvidence" ADD CONSTRAINT "OutcomeEvidence_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutcomeLink" ADD CONSTRAINT "OutcomeLink_outcomeId_fkey" FOREIGN KEY ("outcomeId") REFERENCES "Outcome"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutcomeLink" ADD CONSTRAINT "OutcomeLink_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutcomeLink" ADD CONSTRAINT "OutcomeLink_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
