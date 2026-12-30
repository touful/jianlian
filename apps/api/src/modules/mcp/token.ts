import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { PrismaClient, McpToken } from '../../generated/prisma';
import { sha256Hex } from '../auth/password';
import { lockUser } from '../mutate';
import { HttpError } from '../../plugins/error-handler';
import { config } from '../../config';
import { requireActiveSession } from '../auth/session';

// 复用服务端已有密钥并做用途隔离；不增加手机存储或额外环境配置。
const key = createHash('sha256').update(`jianlian:mcp-token:${config.jwtAccessSecret}`).digest();
function seal(token: string, userId: number): string {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(String(userId)));
  const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url');
}
export function readMcpSecret(row: McpToken | null): string | null {
  if (!row || row.revokedAt || !row.tokenCiphertext) return null;
  try {
    const data = Buffer.from(row.tokenCiphertext, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
    decipher.setAAD(Buffer.from(String(row.userId))); decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
  } catch { return null; } // 更换服务端密钥后，旧凭据仍可鉴权；需重置才能查看。
}

export function tokenStatus(row: McpToken | null) {
  return row ? { active: !row.revokedAt, createdAt: row.createdAt.toISOString() } : null;
}
/** 返回长期秘密也与改密/撤销串行化，不能让旧会话读到新一代凭据。 */
export async function getMcpToken(db: PrismaClient, userId: number, familyId: string) {
  return db.$transaction(async tx => {
    await lockUser(tx, userId);
    await requireActiveSession(tx, userId, familyId);
    const row = await tx.mcpToken.findUnique({ where: { userId } });
    return { status: tokenStatus(row), token: readMcpSecret(row) };
  });
}

/** 与改密共用用户锁；锁内再次检查会话，不能让改密前通过鉴权的旧请求重新签发。 */
export async function changeMcpToken(db: PrismaClient, userId: number, familyId: string, revoke = false) {
  return db.$transaction(async tx => {
    await lockUser(tx, userId);
    await requireActiveSession(tx, userId, familyId, '会话已变更，请重新登录');
    if (revoke) {
      await tx.mcpToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(), tokenCiphertext: null } });
      return { token: null, status: tokenStatus(await tx.mcpToken.findUnique({ where: { userId } })) };
    }
    const token = `jl_mcp_${randomBytes(32).toString('base64url')}`;
    const data = { tokenHash: sha256Hex(token), tokenCiphertext: seal(token, userId), createdAt: new Date(), revokedAt: null };
    const row = await tx.mcpToken.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    return { token, status: tokenStatus(row) };
  });
}
export async function authenticateMcpToken(db: Pick<PrismaClient, 'mcpToken'>, authorization?: string): Promise<number> {
  const match = authorization?.match(/^([A-Za-z]+)[ \t]+(jl_mcp_[A-Za-z0-9_-]{43})$/);
  const token = match?.[1]?.toLowerCase() === 'bearer' ? match[2] : undefined;
  if (!token) throw new HttpError('缺少有效私人 Token，请在简练“MCP工具”中生成', 401);
  const row = await db.mcpToken.findUnique({ where: { tokenHash: sha256Hex(token) }, select: { userId: true, revokedAt: true } });
  if (!row || row.revokedAt) throw new HttpError('私人 Token 已失效，请重新生成并更新 Agent 配置', 401);
  return row.userId;
}
