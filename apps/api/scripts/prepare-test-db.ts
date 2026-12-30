import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { TEST_DATABASE, testDatabaseUrl } from './test-database';

const root = fileURLToPath(new URL('../', import.meta.url));
const url = testDatabaseUrl();
const database = TEST_DATABASE;
url.pathname = '/postgres';
const admin = new pg.Client({ connectionString: url.toString() });
await admin.connect();
try {
  const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
  if (!exists.rowCount) await admin.query(`CREATE DATABASE "${TEST_DATABASE}"`);
} finally { await admin.end(); }
url.pathname = `/${database}`;
const require = createRequire(import.meta.url);
const childEnv = { ...process.env, DATABASE_URL: url.toString() };
execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
  cwd: root, env: childEnv, stdio: 'inherit',
});
execFileSync(process.execPath, [require.resolve('tsx/cli'), 'prisma/seed.ts'], {
  cwd: root, env: childEnv, stdio: 'inherit',
});
console.log('隔离测试库已就绪；未修改开发或生产业务库');
