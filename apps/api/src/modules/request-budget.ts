import { HttpError } from '../plugins/error-handler';

/** 进程级无等待并发预算；超额明确重试，不把队列堆积转嫁给数据库连接池。 */
export class RequestBudget {
  private active = 0;
  private readonly users = new Map<number, number>();
  constructor(private readonly globalLimit: number, private readonly userLimit: number) {}
  async run<T>(userId: number, task: () => Promise<T>): Promise<T> {
    const release = this.acquire(userId);
    try { return await task(); } finally { release(); }
  }
  acquire(userId: number): () => void {
    const count = this.users.get(userId) ?? 0;
    if (this.active >= this.globalLimit || count >= this.userLimit) throw new HttpError('请求繁忙，请稍后使用原操作标识重试', 429);
    this.active++; this.users.set(userId, count + 1);
    let released = false;
    return () => {
      if (released) return; released = true; this.active--;
      const remaining = this.users.get(userId)! - 1;
      if (remaining) this.users.set(userId, remaining); else this.users.delete(userId);
    };
  }
}
