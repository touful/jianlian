// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_REST_SECONDS, isRestSeconds } from '@jiansheng/shared';

vi.mock('../src/lib/platform', () => ({ isNative: () => false }));
afterEach(() => { localStorage.clear(); vi.resetModules(); });

describe('组间休息秒数校验', () => {
  it('只接受10–600的整数', () => {
    for (const ok of [10, 90, 600]) expect(isRestSeconds(ok)).toBe(true);
    for (const bad of [9, 601, 90.5, NaN, '90', null, undefined]) expect(isRestSeconds(bad)).toBe(false);
  });
  it('本机默认时长为小数等非法值时回到默认90秒，合法值原样读取', async () => {
    localStorage.setItem('js_rest_default_sec', '90.5');
    expect((await import('../src/stores/timer')).useTimerStore.getState().defaultSeconds).toBe(DEFAULT_REST_SECONDS);
    vi.resetModules(); localStorage.setItem('js_rest_default_sec', '120');
    expect((await import('../src/stores/timer')).useTimerStore.getState().defaultSeconds).toBe(120);
  });
});
