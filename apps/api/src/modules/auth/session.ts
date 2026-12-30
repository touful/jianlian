import type { Prisma } from '../../generated/prisma';
import { HttpError } from '../../plugins/error-handler';

export function activeSessionWhere(userId: number, familyId: string) {
  return { userId, familyId, revokedAt: null, consumedAt: null, expiresAt: { gt: new Date() } };
}

/** 用户锁内/外复用同一有效会话谓词；写入必须在取得锁后再次调用。 */
export async function requireActiveSession(db: Pick<Prisma.TransactionClient, 'session'>, userId: number, familyId: string,
  message = '会话已撤销或过期'): Promise<void> {
  if (!await db.session.findFirst({ where: activeSessionWhere(userId, familyId), select: { id: true } })) {
    throw new HttpError(message, 401);
  }
}
