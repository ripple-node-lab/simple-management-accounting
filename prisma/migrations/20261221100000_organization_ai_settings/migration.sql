-- CreateEnum
CREATE TYPE "AiDataScope" AS ENUM ('MINIMAL', 'STANDARD');

-- CreateTable
CREATE TABLE "OrganizationAiSettings" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "aiEnabled" BOOLEAN NOT NULL DEFAULT false,
    "dataScope" "AiDataScope" NOT NULL DEFAULT 'MINIMAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationAiSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationAiSettings_organizationId_key" ON "OrganizationAiSettings"("organizationId");

-- AddForeignKey
ALTER TABLE "OrganizationAiSettings" ADD CONSTRAINT "OrganizationAiSettings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
