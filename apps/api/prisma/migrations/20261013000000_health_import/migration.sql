-- 新增独立健康摘要，不改写训练表、旧迁移或历史数据。
CREATE TABLE "HealthConnection" (
 "id" SERIAL PRIMARY KEY, "userId" INTEGER NOT NULL,
 "sourceAccount" CHAR(64) NOT NULL, "lastCollectedAt" TIMESTAMP(3) NOT NULL,
 "lastImportedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "HealthConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "HealthConnection_userId_sourceAccount_key" ON "HealthConnection"("userId", "sourceAccount");
CREATE TABLE "HealthDay" (
 "id" SERIAL PRIMARY KEY, "connectionId" INTEGER NOT NULL,
 "date" VARCHAR(10) NOT NULL, "timeZone" VARCHAR(64) NOT NULL, "steps" INTEGER NOT NULL,
 "sourceUpdatedAt" TIMESTAMP(3) NOT NULL, "collectedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "HealthDay_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "HealthConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "HealthDay_steps_check" CHECK ("steps" BETWEEN 0 AND 200000)
);
CREATE UNIQUE INDEX "HealthDay_connectionId_date_key" ON "HealthDay"("connectionId", "date");
CREATE TABLE "HealthActivity" (
 "id" SERIAL PRIMARY KEY, "connectionId" INTEGER NOT NULL, "sourceKey" CHAR(64) NOT NULL,
 "type" VARCHAR(64) NOT NULL, "startedAt" TIMESTAMP(3) NOT NULL, "durationSeconds" INTEGER NOT NULL,
 "distanceMeters" DOUBLE PRECISION, "calories" DOUBLE PRECISION, "averageHeartRate" DOUBLE PRECISION,
 "sourceUpdatedAt" TIMESTAMP(3) NOT NULL, "collectedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "HealthActivity_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "HealthConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "HealthActivity_duration_check" CHECK ("durationSeconds" BETWEEN 0 AND 604800)
);
CREATE UNIQUE INDEX "HealthActivity_connectionId_sourceKey_key" ON "HealthActivity"("connectionId", "sourceKey");
CREATE INDEX "HealthActivity_connectionId_startedAt_idx" ON "HealthActivity"("connectionId", "startedAt");
