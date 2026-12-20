-- NULLを含む複合一意キーでは重複を防止できないため、
-- 部門・プロジェクトそれぞれに部分一意インデックスを張り直す
DROP INDEX "OutcomeLink_outcomeId_departmentId_projectId_relation_key";
CREATE UNIQUE INDEX "OutcomeLink_outcome_department_relation_key" ON "OutcomeLink"("outcomeId", "departmentId", "relation") WHERE "departmentId" IS NOT NULL;
CREATE UNIQUE INDEX "OutcomeLink_outcome_project_relation_key" ON "OutcomeLink"("outcomeId", "projectId", "relation") WHERE "projectId" IS NOT NULL;
