-- 已有摘要继续有效；摘要无法还原，用户重置后才能重复查看原值。
ALTER TABLE "McpToken" ADD COLUMN "tokenCiphertext" TEXT;
ALTER TABLE "McpToken" DROP COLUMN "expiresAt", DROP COLUMN "suffix", DROP COLUMN "lastUsedAt";
