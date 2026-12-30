import { SAFE_RETRY_MS } from './training-persistence';

export function newLocalId(): number {
  const random = crypto.getRandomValues(new Uint32Array(2));
  return -(random[0]! % 0x200000 * 0x100000000 + random[1]! || 1);
}
export function isSyncExpired(createdAt: number): boolean {
  return Date.now() - createdAt > SAFE_RETRY_MS || createdAt > Date.now() + 600000;
}
