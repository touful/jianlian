// @vitest-environment jsdom
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
const mocked = vi.hoisted(() => ({ resume: vi.fn(), start: vi.fn(), construct: vi.fn() }));
vi.mock('../src/lib/platform', () => ({ isNative: () => false }));
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks();
  class Context {
    state = 'suspended'; currentTime = 0; destination = {};
    constructor() { mocked.construct(); }
    async resume() { mocked.resume(); this.state = 'running'; }
    createOscillator() { return { connect() {}, frequency: { value: 0 }, type: '', start: mocked.start, stop() {} }; }
    createGain() { return { connect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }; }
  }
  vi.stubGlobal('AudioContext', Context);
});
afterEach(() => vi.unstubAllGlobals());
it('完成本组时解锁，多个休息结束复用上下文并真正启动振荡器', async () => {
  const feedback = await import('../src/lib/feedback');
  feedback.prepareBeep(); feedback.playBeep(); feedback.prepareBeep(); feedback.playBeep();
  expect(mocked.construct).toHaveBeenCalledTimes(1); expect(mocked.resume).toHaveBeenCalledTimes(1);
  expect(mocked.start).toHaveBeenCalledTimes(6);
});
