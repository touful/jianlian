CREATE TABLE "WorkoutTemplate" (
  "id" SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "name" VARCHAR(40) NOT NULL,
  "exerciseIds" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "WorkoutTemplate_userId_idx" ON "WorkoutTemplate"("userId");
CREATE TABLE "WorkoutMutation" (
  "id" SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "key" VARCHAR(36) NOT NULL,
  "fingerprint" CHAR(64) NOT NULL,
  "result" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "WorkoutMutation_userId_key_key" ON "WorkoutMutation"("userId", "key");
