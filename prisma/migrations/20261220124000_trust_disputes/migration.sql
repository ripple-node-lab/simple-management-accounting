-- CreateEnum
CREATE TYPE "TrustDisputeStatus" AS ENUM ('OPEN', 'RESOLVED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "TrustDispute" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "trustEventId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "TrustDisputeStatus" NOT NULL DEFAULT 'OPEN',
    "resolutionNote" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "TrustDispute_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TrustDispute_organizationId_trustEventId_idx" ON "TrustDispute"("organizationId", "trustEventId");

-- AddForeignKey
ALTER TABLE "TrustDispute" ADD CONSTRAINT "TrustDispute_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrustDispute" ADD CONSTRAINT "TrustDispute_trustEventId_fkey" FOREIGN KEY ("trustEventId") REFERENCES "TrustEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrustDispute" ADD CONSTRAINT "TrustDispute_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
