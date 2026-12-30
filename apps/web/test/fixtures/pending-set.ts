import type { PendingSet } from '../../src/lib/training-persistence';

/** 构造升级前的磁盘记录。生产代码只恢复这些记录，不再创建旧单组凭据。 */
export function pendingSet(input: Omit<PendingSet, 'id' | 'createdAt' | 'attempted'>): PendingSet {
  return { ...input, id: crypto.randomUUID(), revision: crypto.randomUUID(), createdAt: Date.now(), attempted: false };
}
