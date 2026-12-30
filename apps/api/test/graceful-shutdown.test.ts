import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';

const apiRoot = fileURLToPath(new URL('..', import.meta.url));

describe('停机', () => {
  it('关闭应用释放连接池，之后共享客户端仍可按需重连', async () => {
    const app = await buildApp();
    await app.ready();
    await app.close();
    expect(await prisma.user.count()).toBeGreaterThanOrEqual(0);
  });

  it('SIGTERM后完成关闭并以0退出，重复信号不报错', async () => {
    // Windows 的 kill('SIGTERM') 会直接终止进程。仅在测试进程中触发真实注册的信号处理器。
    // POSIX 直接向运行服务的 Node 进程发送两次信号，不经额外的 CLI 进程。
    const windows = process.platform === 'win32';
    const args = windows ? ['--input-type=module', '--eval', `
      await import('./src/index.ts');
      process.stdin.once('data', () => {
        if (!process.emit('SIGTERM', 'SIGTERM')) process.exit(2);
        process.emit('SIGTERM', 'SIGTERM');
      });
    `] : ['src/index.ts'];
    const child = spawn(process.execPath, ['--import', 'tsx', ...args], {
      cwd: apiRoot, env: { ...process.env, PORT: '0' }, timeout: 32000,
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    const exited = new Promise<number | null>(resolve => child.on('exit', code => resolve(code)));
    try {
      for (let i = 0; i < 100 && !output.includes('Server listening') && child.exitCode === null; i++) {
        await new Promise(r => setTimeout(r, 200));
      }
      expect(output).toContain('Server listening');
      const started = Date.now();
      if (windows) child.stdin.end('shutdown');
      else { child.kill('SIGTERM'); child.kill('SIGTERM'); }
      expect(await exited).toBe(0);
      expect(Date.now() - started).toBeLessThan(8000);
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
  }, 40000);
});
