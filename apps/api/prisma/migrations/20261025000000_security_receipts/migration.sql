-- 仅扩展恢复存储，不改既有训练/回执/历史迁移。旧API不能写入新引用格式，发布后优先前向修复。
CREATE TABLE "ReceiptSnapshot" (
  "userId" INTEGER NOT NULL,
  "hash" CHAR(64) NOT NULL,
  "result" JSONB NOT NULL,
  "byteSize" INTEGER NOT NULL CHECK ("byteSize" BETWEEN 1 AND 4194304),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReceiptSnapshot_pkey" PRIMARY KEY ("userId", "hash"),
  CONSTRAINT "ReceiptSnapshot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
ALTER TABLE "WorkoutMutation" ADD COLUMN "snapshotHash" CHAR(64), ADD COLUMN "chargedBytes" INTEGER NOT NULL DEFAULT 0 CHECK ("chargedBytes" >= 0);
ALTER TABLE "WorkoutMutation" ADD CONSTRAINT "WorkoutMutation_userId_snapshotHash_fkey" FOREIGN KEY ("userId", "snapshotHash") REFERENCES "ReceiptSnapshot"("userId", "hash") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "WorkoutMutation_userId_createdAt_idx" ON "WorkoutMutation"("userId", "createdAt");
CREATE INDEX "WorkoutMutation_createdAt_idx" ON "WorkoutMutation"("createdAt");
CREATE TABLE "ReceiptBudget" (
  "scope" VARCHAR(32) NOT NULL PRIMARY KEY,
  "window" TIMESTAMP(3) NOT NULL,
  "count" INTEGER NOT NULL CHECK ("count" >= 0),
  "bytes" BIGINT NOT NULL CHECK ("bytes" >= 0)
);
