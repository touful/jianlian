import { describe, expect, it, vi } from 'vitest';
import { coalescedTask } from '../src/lib/coalesced-task';
describe('前台恢复事件合并', () => {
  it('两种事件同一恢复只检查一次，工作未完成不重入，退出后不再运行', async () => {
    vi.useFakeTimers();
    let done!: () => void;
    const task = vi.fn(() => new Promise<void>(resolve => { done = resolve; }));
    const job = coalescedTask(task);
    job.request(); job.request(); await vi.advanceTimersByTimeAsync(120);
    job.request(); await vi.advanceTimersByTimeAsync(200); expect(task).toHaveBeenCalledTimes(1);
    done(); await Promise.resolve(); await Promise.resolve();
    job.request(); job.dispose(); await vi.advanceTimersByTimeAsync(120); expect(task).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
