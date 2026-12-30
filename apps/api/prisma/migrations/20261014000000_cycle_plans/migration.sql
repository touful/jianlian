CREATE TABLE "TrainingCyclePlan" (
  "id" SERIAL NOT NULL,
  "userId" INTEGER NOT NULL,
  "name" VARCHAR(40) NOT NULL,
  "startDate" DATE NOT NULL,
  "endDate" DATE NOT NULL,
  "dayTypeIds" INTEGER[] NOT NULL,
  "isArchived" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TrainingCyclePlan_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TrainingCyclePlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "TrainingCyclePlan_userId_id_idx" ON "TrainingCyclePlan"("userId", "id");
ALTER TABLE "TrainingDaySchedule" ADD COLUMN "cyclePlanId" INTEGER;
ALTER TABLE "TrainingDaySchedule" ADD CONSTRAINT "TrainingDaySchedule_cyclePlanId_fkey" FOREIGN KEY ("cyclePlanId") REFERENCES "TrainingCyclePlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "TrainingDaySchedule_cyclePlanId_date_idx" ON "TrainingDaySchedule"("cyclePlanId", "date");
