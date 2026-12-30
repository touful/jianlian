import { createHmac } from 'node:crypto';
import type { Prisma, PrismaClient, Session, User } from '../../generated/prisma';
import type { ChangePasswordInput, LoginInput, RegisterInput, UpdateMeInput, UserDTO } from '@jiansheng/shared';
import { config } from '../../config';
import { fakeVerify, generateRefreshToken, hashPassword, sha256Hex, verifyPassword } from './password';
import { lockUser } from '../mutate';
import { HttpError } from '../../plugins/error-handler';
import { activeSessionWhere, requireActiveSession } from './session';
import { pruneUserReceipts } from '../receipts';
import { DAY_MS } from '../calendar-time';

export class AuthError extends HttpError {}

export function toUserDTO(user: User): UserDTO {
  return {
    id: user.id, username: user.username, email: user.email,
    defaultRestSeconds: user.defaultRestSeconds, createdAt: user.createdAt.toISOString(),
  };
}

export async function updateUserSettings(db: PrismaClient, userId: number, familyId: string, input: UpdateMeInput): Promise<User> {
  return db.$transaction(async tx => {
    await lockUser(tx, userId);
    await requireActiveSession(tx, userId, familyId);
    return tx.user.update({ where: { id: userId }, data: { defaultRestSeconds: input.defaultRestSeconds } });
  });
}

export interface IssuedTokens { refreshToken: string; session: Session; }
export interface AuthSession extends IssuedTokens { user: User; }
type Tx = Prisma.TransactionClient;

async function createSession(tx: Tx, userId: number, familyId?: string, token = generateRefreshToken()): Promise<IssuedTokens> {
  const session = await tx.session.create({
    data: {
      userId, familyId, tokenHash: sha256Hex(token),
      expiresAt: new Date(Date.now() + config.refreshTokenDays * DAY_MS),
    },
  });
  // 仅清理本用户过期历史，不在每次登录时扫描全站会话。
  await tx.session.deleteMany({ where: { userId, expiresAt: { lt: new Date(Date.now() - 7 * DAY_MS) } } });
  // 幂等回执按 7 天保留（重试合理窗口上限），防止回执表与备份体积无限增长。
  await pruneUserReceipts(tx, userId);
  return { refreshToken: token, session };
}

/** 登录校验与签发间若发生改密，拒绝基于旧密码校验结果签发。 */
export async function issueRefreshToken(db: PrismaClient, userId: number, expectedHash?: string): Promise<IssuedTokens> {
  return db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    if (expectedHash && user.passwordHash !== expectedHash) throw new AuthError('请使用新密码重新登录', 401);
    return createSession(tx, userId);
  });
}

export async function registerUser(db: PrismaClient, input: RegisterInput): Promise<User> {
  const exists = await db.user.findFirst({
    where: { OR: [{ username: input.username }, ...(input.email ? [{ email: input.email }] : [])] },
    select: { username: true, email: true },
  });
  if (exists) throw new AuthError(exists.username === input.username ? '用户名已存在' : '邮箱已被使用', 409);
  return db.user.create({ data: {
    username: input.username, passwordHash: await hashPassword(input.password), email: input.email ?? null,
  } });
}

export async function loginUser(db: PrismaClient, input: LoginInput): Promise<User> {
  const user = await db.user.findUnique({ where: { username: input.username } });
  if (!user) {
    await fakeVerify();
    throw new AuthError('用户名或密码错误', 401);
  }
  if (!await verifyPassword(user.passwordHash, input.password)) throw new AuthError('用户名或密码错误', 401);
  return user;
}

/** 同一旧令牌 + 随机请求标识只能恢复同一个后继令牌，不在数据库保存明文。 */
function successorToken(oldToken: string, requestId: string): string {
  return createHmac('sha384', config.jwtAccessSecret)
    .update('refresh-v1\0').update(oldToken).update('\0').update(requestId).digest('base64url');
}

export async function rotateRefreshToken(db: PrismaClient, oldToken: string, requestId?: string): Promise<AuthSession> {
  const tokenHash = sha256Hex(oldToken);
  const hint = await db.session.findUnique({ where: { tokenHash }, select: { userId: true } });
  if (!hint) throw new AuthError('登录已过期，请重新登录', 401);
  const result = await db.$transaction(async (tx) => {
    await lockUser(tx, hint.userId);
    const session = await tx.session.findUnique({ where: { tokenHash }, include: { user: true } });
    const now = new Date();
    if (!session || session.revokedAt || session.expiresAt <= now) return null;
    if (session.consumedAt) {
      // 仅接受 120 秒内同一随机请求的重试；后继已消费/撤销时不得复活。
      if (requestId && session.requestHash === sha256Hex(requestId) &&
          now.getTime() - session.consumedAt.getTime() <= 120000 && session.successorId) {
        const next = await tx.session.findUnique({ where: { id: session.successorId } });
        const token = successorToken(oldToken, requestId);
        if (next && !next.revokedAt && !next.consumedAt && next.expiresAt > now && next.tokenHash === sha256Hex(token)) {
          return { user: session.user, session: next, refreshToken: token };
        }
      }
      await tx.session.updateMany({ where: { userId: session.userId, revokedAt: null }, data: { revokedAt: now } });
      // 返回失败结果而非在事务中抛出，确保重放撤销不会回滚。
      return null;
    }
    const consumed = await tx.session.updateMany({
      where: { id: session.id, revokedAt: null, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now, lastUsedAt: now, requestHash: requestId ? sha256Hex(requestId) : null },
    });
    if (consumed.count !== 1) return null;
    const issued = await createSession(tx, session.userId, session.familyId,
      requestId ? successorToken(oldToken, requestId) : generateRefreshToken());
    await tx.session.update({ where: { id: session.id }, data: { successorId: issued.session.id } });
    return { ...issued, user: session.user };
  });
  if (!result) throw new AuthError('登录已失效，请重新登录', 401);
  return result;
}

export async function revokeRefreshToken(db: PrismaClient, token: string): Promise<void> {
  const hint = await db.session.findUnique({ where: { tokenHash: sha256Hex(token) } });
  if (!hint) return;
  await db.$transaction(async (tx) => {
    await lockUser(tx, hint.userId);
    await tx.session.updateMany({
      where: { userId: hint.userId, familyId: hint.familyId, revokedAt: null }, data: { revokedAt: new Date() },
    });
  });
}

export async function changePassword(db: PrismaClient, userId: number, familyId: string, input: ChangePasswordInput): Promise<AuthSession> {
  const before = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (!await verifyPassword(before.passwordHash, input.oldPassword)) throw new AuthError('原密码错误', 400);
  const passwordHash = await hashPassword(input.newPassword);
  return db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const current = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    const active = await tx.session.findFirst({ where: activeSessionWhere(userId, familyId) });
    if (!active || current.passwordHash !== before.passwordHash) throw new AuthError('会话已变更，请重试', 401);
    const user = await tx.user.update({ where: { id: userId }, data: { passwordHash } });
    await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.mcpToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    return { user, ...await createSession(tx, userId) };
  });
}
