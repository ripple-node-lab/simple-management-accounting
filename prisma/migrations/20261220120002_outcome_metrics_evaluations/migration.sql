-- CreateEnum
CREATE TYPE "EvaluationAxis" AS ENUM ('ORIGINALITY', 'REUSABILITY', 'STRATEGIC_IMPORTANCE', 'OTHER');

-- CreateEnum
CREATE TYPE "EvaluationRating" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "EvaluatorKind" AS ENUM ('SELF', 'THIRD_PARTY');

-- CreateTable
CREATE TABLE "OutcomeMetric" (
    "id" TEXT NOT NULL,
    "outcomeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "value" DECIMAL(19,4) NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutcomeMetric_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutcomeEvaluation" (
    "id" TEXT NOT NULL,
    "outcomeId" TEXT NOT NULL,
    "axis" "EvaluationAxis" NOT NULL,
    "rating" "EvaluationRating" NOT NULL,
    "rationale" TEXT NOT NULL,
    "evaluatedOn" DATE NOT NULL,
    "evaluatorId" TEXT,
    "evaluatorKind" "EvaluatorKind" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutcomeEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutcomeMetric_outcomeId_idx" ON "OutcomeMetric"("outcomeId");

-- CreateIndex
CREATE UNIQUE INDEX "OutcomeMetric_outcomeId_name_unit_period_key" ON "OutcomeMetric"("outcomeId", "name", "unit", "period");

-- CreateIndex
CREATE INDEX "OutcomeEvaluation_outcomeId_evaluatedOn_idx" ON "OutcomeEvaluation"("outcomeId", "evaluatedOn");

-- AddForeignKey
ALTER TABLE "OutcomeMetric" ADD CONSTRAINT "OutcomeMetric_outcomeId_fkey" FOREIGN KEY ("outcomeId") REFERENCES "Outcome"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutcomeMetric" ADD CONSTRAINT "OutcomeMetric_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutcomeEvaluation" ADD CONSTRAINT "OutcomeEvaluation_outcomeId_fkey" FOREIGN KEY ("outcomeId") REFERENCES "Outcome"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutcomeEvaluation" ADD CONSTRAINT "OutcomeEvaluation_evaluatorId_fkey" FOREIGN KEY ("evaluatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
