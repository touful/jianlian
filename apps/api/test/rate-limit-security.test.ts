import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';

describe('可信代理与限流隔离', () => {
  it('受信任代理后的不同客户端额度独立，伪造最左侧地址不能改变身份', async () => {
    const app = await buildApp({ trustedProxies: ['10.20.0.2/32', '10.20.0.3/32'] });
    try {
      const request = (client: string, forged = '198.51.100.99') => app.inject({
        method: 'POST', url: '/api/auth/login', remoteAddress: '10.20.0.2',
        headers: { 'x-forwarded-for': `${forged}, ${client}, 10.20.0.3` }, payload: {},
      });
      for (let i = 0; i < 10; i++) expect((await request('203.0.113.1')).statusCode).toBe(400);
      expect((await request('203.0.113.1', '192.0.2.88')).statusCode).toBe(429);
      expect((await request('203.0.113.2')).statusCode).toBe(400);
    } finally { await app.close(); }
  });

  it('不受信任的直连请求不能通过转发头绕过限流', async () => {
    const app = await buildApp({ trustedProxies: ['10.20.0.2/32'] });
    try {
      for (let i = 0; i < 11; i++) {
        const res = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '203.0.113.9',
          headers: { 'x-forwarded-for': `192.0.2.${i}` }, payload: {} });
        expect(res.statusCode).toBe(i < 10 ? 400 : 429);
      }
      expect((await app.inject({ method: 'GET', url: '/api/health', remoteAddress: '203.0.113.9' })).statusCode).toBe(200);
    } finally { await app.close(); }
  });
});
