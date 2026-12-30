-- 兼容既有刷新令牌：旧记录各自成为一个逻辑会话，不要求用户重新登录。
ALTER TABLE "Session" ADD COLUMN "familyId" TEXT;
UPDATE "Session" SET "familyId" = 'legacy-' || "id"::text;
ALTER TABLE "Session" ALTER COLUMN "familyId" SET NOT NULL;
ALTER TABLE "Session" ADD COLUMN "consumedAt" TIMESTAMP(3);
ALTER TABLE "Session" ADD COLUMN "requestHash" CHAR(64);
ALTER TABLE "Session" ADD COLUMN "successorId" INTEGER;
CREATE INDEX "Session_familyId_revokedAt_idx" ON "Session"("familyId", "revokedAt");
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");
