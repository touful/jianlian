import { hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';
import { createHash, randomBytes } from 'node:crypto';

/**
 * Argon2id 参数取 OWASP 2024 推荐基线：memoryCost 19 MiB / timeCost 2 / parallelism 1。
 * 不自行实现加密算法，仅调用成熟库。
 */
const ARGON2_OPTS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(plain: string): Promise<string> {
  return argon2Hash(plain, ARGON2_OPTS);
}

export function verifyPassword(digest: string, plain: string): Promise<boolean> {
  return argon2Verify(digest, plain);
}

/** 惰性生成真实哑哈希：用户名不存在时也执行一次完整校验，抹平响应时间差 */
let dummyHashPromise: Promise<string> | null = null;

function getDummyHash(): Promise<string> {
  dummyHashPromise ??= argon2Hash('dummy-password-not-used', ARGON2_OPTS);
  return dummyHashPromise;
}

export async function fakeVerify(): Promise<void> {
  try {
    await argon2Verify(await getDummyHash(), `wrong-${Date.now()}`);
  } catch {
    // 预期走不到这里；即使走到也只吞掉异常，不影响恒时行为
  }
}

/** Refresh Token：48 字节密码学随机数（base64url）；服务端只保存其 SHA-256 哈希 */
export function generateRefreshToken(): string {
  return randomBytes(48).toString('base64url');
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}
