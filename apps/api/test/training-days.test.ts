import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getApp, resetDb, createUser, authHeader, opKey } from './helpers';

beforeEach(async () => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-01T00:00:00Z')); await resetDb(); });
afterEach(() => vi.useRealTimers());

describe('训练日类型与日程', () => {
  it('按账号隔离，修改说明覆盖已安排日期，停用类型不能新安排', async () => {
    const app = await getApp();
    const a = await createUser(app, 'day-a');
    const b = await createUser(app, 'day-b');
    // 每次写请求独立操作标识（复用同一标识且内容不同会被 mutate 以 409 拒绝）
    const headers = () => ({ ...authHeader(a), 'x-operation-id': opKey(), 'x-operation-created-at': String(Date.now()) });
    const created = await app.inject({
      method: 'POST',
      url: '/api/training-days/types',
      headers: headers(),
      payload: { name: '练背日', kind: 'training', color: '#3b82f6', plan: '高位下拉\n坐姿划船', notes: '控制离心' },
    });
    expect(created.statusCode).toBe(201);
    const type = created.json().type as { id: number };
    expect((await app.inject({ method: 'GET', url: '/api/training-days/types', headers: authHeader(b) })).json().types).toEqual([]);

    const assigned = await app.inject({
      method: 'PUT', url: '/api/training-days/schedules/2026-09-25', headers: headers(),
      payload: { dayTypeId: type.id },
    });
    expect(assigned.statusCode).toBe(200);
    expect(assigned.json().schedule).toMatchObject({ date: '2026-09-25', typeName: '练背日', plan: '高位下拉\n坐姿划船' });

    expect((await app.inject({ method: 'PATCH', url: `/api/training-days/types/${type.id}`, headers: headers(), payload: { plan: '新计划' } })).statusCode).toBe(200);
    const saved = await app.inject({ method: 'GET', url: '/api/training-days/schedules?from=2026-09-01&to=2026-10-01', headers: authHeader(a) });
    expect(saved.json().schedules[0]).toMatchObject({ plan: '新计划', notes: '控制离心' });

    expect((await app.inject({ method: 'PATCH', url: `/api/training-days/types/${type.id}`, headers: headers(), payload: { isActive: false } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: '/api/training-days/schedules/2026-09-26', headers: headers(), payload: { dayTypeId: type.id } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/training-days/schedules?from=2026-09-01&to=2026-10-01' })).statusCode).toBe(401);
  });

  it('同一天重复选择会替换安排，清除安排不影响训练数据接口', async () => {
    const app = await getApp();
    const user = await createUser(app, 'day-replace');
    const headers = () => ({ ...authHeader(user), 'x-operation-id': opKey(), 'x-operation-created-at': String(Date.now()) });
    const make = async (name: string, kind: 'training' | 'rest') => (await app.inject({
      method: 'POST', url: '/api/training-days/types', headers: headers(),
      payload: { name, kind, color: '#64748b', plan: name, notes: '' },
    })).json().type as { id: number };
    const training = await make('练腿日', 'training');
    const rest = await make('休息日', 'rest');
    await app.inject({ method: 'PUT', url: '/api/training-days/schedules/2026-09-27', headers: headers(), payload: { dayTypeId: training.id } });
    const replaced = await app.inject({ method: 'PUT', url: '/api/training-days/schedules/2026-09-27', headers: headers(), payload: { dayTypeId: rest.id } });
    expect(replaced.json().schedule).toMatchObject({ typeName: '休息日', kind: 'rest' });
    expect((await app.inject({ method: 'DELETE', url: '/api/training-days/schedules/2026-09-27', headers: headers() })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: '/api/training-days/schedules?from=2026-09-27&to=2026-09-28', headers: authHeader(user) })).json().schedules).toEqual([]);
  });
});
