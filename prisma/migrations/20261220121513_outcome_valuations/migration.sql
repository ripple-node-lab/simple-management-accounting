-- CreateEnum
CREATE TYPE "ValuationMethod" AS ENUM ('COST_SAVING', 'MARKET_PRICE', 'REPLACEMENT_COST', 'OTHER');

-- CreateEnum
CREATE TYPE "ValuationUncertainty" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateTable
CREATE TABLE "OutcomeValuation" (
    "id" TEXT NOT NULL,
    "outcomeId" TEXT NOT NULL,
    "method" "ValuationMethod" NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'JPY',
    "assumptions" TEXT NOT NULL,
    "uncertainty" "ValuationUncertainty" NOT NULL,
    "valuedOn" DATE NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutcomeValuation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutcomeValuation_outcomeId_idx" ON "OutcomeValuation"("outcomeId");

-- AddForeignKey
ALTER TABLE "OutcomeValuation" ADD CONSTRAINT "OutcomeValuation_outcomeId_fkey" FOREIGN KEY ("outcomeId") REFERENCES "Outcome"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutcomeValuation" ADD CONSTRAINT "OutcomeValuation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
