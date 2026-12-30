CREATE TABLE "TrainingDayType" (
  "id" SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "name" VARCHAR(40) NOT NULL,
  "kind" VARCHAR(8) NOT NULL,
  "color" VARCHAR(16) NOT NULL,
  "plan" TEXT NOT NULL,
  "notes" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "TrainingDayType_userId_isActive_name_idx" ON "TrainingDayType"("userId", "isActive", "name");

CREATE TABLE "TrainingDaySchedule" (
  "id" SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "dayTypeId" INTEGER REFERENCES "TrainingDayType"("id") ON DELETE SET NULL,
  "date" DATE NOT NULL,
  "typeName" VARCHAR(40) NOT NULL,
  "kind" VARCHAR(8) NOT NULL,
  "color" VARCHAR(16) NOT NULL,
  "plan" TEXT NOT NULL,
  "notes" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "TrainingDaySchedule_userId_date_key" ON "TrainingDaySchedule"("userId", "date");
CREATE INDEX "TrainingDaySchedule_userId_date_idx" ON "TrainingDaySchedule"("userId", "date");
