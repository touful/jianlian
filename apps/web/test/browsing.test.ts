import { describe, expect, it, vi } from 'vitest';
import { matchesExercise, matchesProfile } from '@jiansheng/shared';
import { readPreference, writePreference } from '../src/lib/view-preferences';

describe('动作搜索和账号界面偏好', () => {
  it('名称、别名、大小写、空白及空格多关键词组合匹配', () => {
    expect(matchesExercise('蝴蝶机夹胸', '夹胸机')).toBe(true);
    expect(matchesExercise('T杠划船', 't 杆')).toBe(true);
    expect(matchesExercise('深蹲', '卧推')).toBe(false);
    const ex = { name: '上斜哑铃卧推', muscleTags: ['胸肌' as const], aliases: ['哑铃上斜推'] };
    expect(matchesProfile(ex, '胸肌 哑铃')).toBe(true);
    expect(matchesProfile(ex, '胸肌 杠铃')).toBe(false);
    // 同一对象多次匹配命中缓存，属性更新后缓存自动刷新
    expect(matchesProfile(ex, '哑铃上斜')).toBe(true);
    expect(matchesProfile({ ...ex, aliases: ['新别名'] }, '新别名')).toBe(true);
  });
  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf'])('特殊合法名称 %s 不读取原型别名', name => {
    expect(matchesExercise(name, '')).toBe(true);
    expect(matchesExercise(name, name)).toBe(true);
    expect(matchesExercise(name, '不匹配的查询')).toBe(false);
  });
  it('偏好按账号隔离，损坏或不可用存储不影响页面', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) });
    writePreference(1, 'stats', { exerciseId: 7 });
    expect(readPreference(1, 'stats', { exerciseId: 0 }).exerciseId).toBe(7);
    expect(readPreference(2, 'stats', { exerciseId: 0 }).exerciseId).toBe(0);
    store.set('js_view_1_stats', 'invalid');
    expect(readPreference(1, 'stats', { exerciseId: 0 }).exerciseId).toBe(0);
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('unavailable'); }, setItem: () => { throw new Error('unavailable'); } });
    expect(() => writePreference(1, 'stats', {})).not.toThrow();
    expect(readPreference(1, 'stats', { exerciseId: 0 }).exerciseId).toBe(0);
    vi.unstubAllGlobals();
  });
});
