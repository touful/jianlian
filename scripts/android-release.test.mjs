import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { apiBaseFromEnv, assertBundleApi, generateRelease, jarExecutable, mainBundles, releaseMetadata, validateApk } from './android-release.mjs';

const base = 'https://api.example.test';
const jar = jarExecutable();
const entry = 'assets/public/index.html';
const bundle = 'assets/public/assets/index-fixture.js';
const html = '<script type="module" crossorigin src="/assets/index-fixture.js"></script>';

async function fixture(t, files) {
  const root = await mkdtemp(join(tmpdir(), 'jiansheng-release-test-'));
  // 仅清理系统临时测试产物，不触及项目发布文件。
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source');
  await mkdir(source);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(source, path, '..'), { recursive: true });
    await writeFile(join(source, path), content);
  }
  const apk = join(root, 'jiansheng-fixture.apk');
  execFileSync(jar, ['cf', apk, '-C', source, '.'], { timeout: 30000, stdio: 'pipe' });
  const envPath = join(root, '.env.android');
  await writeFile(envPath, `VITE_API_BASE_URL=${base}\n`);
  return { root, apk, envPath, bytes: await readFile(apk) };
}

test('参数边界与文件名拒绝', () => {
  assert.equal(releaseMetadata('jiansheng-v1.apk', '2147483647', '1.2.3').versionCode, 2147483647);
  for (const code of ['0', '-1', '01', '2147483648', '1.2', undefined]) {
    assert.throws(() => releaseMetadata('jiansheng-v1.apk', code, '1.2.3'));
  }
  for (const name of ['01.2.3', 'v1.2.3', '1.2', '1.2.3-beta']) {
    assert.throws(() => releaseMetadata('jiansheng-v1.apk', '1', name));
  }
  assert.throws(() => releaseMetadata('other.apk', '1', '1.2.3'));
  assert.throws(() => releaseMetadata('jiansheng-v1.apk', '1', '1.2.3', 'x'.repeat(2001)));
});

test('API 环境配置校验与 CRLF', () => {
  assert.equal(apiBaseFromEnv(`VITE_API_BASE_URL=${base}/\r\n`), base);
  for (const value of ['', 'http://api.example.test', 'https://u:p@api.example.test', `${base}?x=1`, `${base}#hash`]) {
    assert.throws(() => apiBaseFromEnv(`VITE_API_BASE_URL=${value}\n`));
  }
});

test('完整地址匹配，不把错误协议、host 后缀或其他路径当作目标', () => {
  assertBundleApi(`const base="${base}";`, base);
  assertBundleApi(`const base='${base}/';`, base);
  for (const value of ['http://api.example.test', `${base}.evil`, `${base}/wrong`, '//api.example.test']) {
    assert.throws(() => assertBundleApi(`const base="${value}";`, base), /不含 API/);
  }
});

test('只接受 HTML 引用的安全主入口', () => {
  assert.deepEqual(mainBundles(html), [bundle]);
  assert.deepEqual(mainBundles(html.replace('/assets/', './assets/')), [bundle]);
  for (const invalid of ['<script src="/assets/index-a.js">', html.replace('/assets/', '/../../'), '<!-- empty -->']) {
    assert.throws(() => mainBundles(invalid), /未引用/);
  }
});

test('真实 ZIP 成品生成清单及 SHA256，输出只在临时目录', async t => {
  const f = await fixture(t, { [entry]: html, [bundle]: `const api="${base}";` });
  const { output, manifest } = await generateRelease([f.apk, '17', '0.2.8', '测试'], { envPath: f.envPath, jar });
  assert.equal(output, join(f.root, 'android-latest.json'));
  assert.equal(manifest.sha256, createHash('sha256').update(f.bytes).digest('hex'));
  assert.equal(manifest.size, f.bytes.length);
  assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), manifest);
  assert.equal(await readFile(`${f.apk}.sha256`, 'utf8'), `${manifest.sha256}  jiansheng-fixture.apk\n`);
});

for (const [label, files, error] of [
  ['缺少 HTML', { [bundle]: `"${base}"` }, /缺少.*index.html/],
  ['缺少引用 bundle', { [entry]: html }, /缺少入口引用/],
  ['错误 API', { [entry]: html, [bundle]: 'const api="http://localhost";' }, /不含 API/],
  ['未引用旧 bundle 不能掩盖坏入口', { [entry]: html, [bundle]: 'const api="";', 'assets/public/assets/index-old.js': `"${base}"` }, /不含 API/],
  ['无主入口', { [entry]: '<html></html>', [bundle]: `"${base}"` }, /未引用/],
]) {
  test(`反例：${label}；拒绝且不覆盖既有清单和摘要`, async t => {
    const f = await fixture(t, files);
    const output = join(f.root, 'android-latest.json');
    await writeFile(output, 'existing-manifest');
    await writeFile(`${f.apk}.sha256`, 'existing-checksum');
    await assert.rejects(generateRelease([f.apk, '17', '0.2.8'], { envPath: f.envPath, jar }), error);
    assert.equal(await readFile(output, 'utf8'), 'existing-manifest');
    assert.equal(await readFile(`${f.apk}.sha256`, 'utf8'), 'existing-checksum');
  });
}

test('CLI 使用传入 APK，在临时工作区成功生成；坏 APK 返回非零且不写产物', async t => {
  const f = await fixture(t, { [entry]: html, [bundle]: `"${base}"` });
  await mkdir(join(f.root, 'apps/web'), { recursive: true });
  await writeFile(join(f.root, 'apps/web/.env.android'), `VITE_API_BASE_URL=${base}\n`);
  const script = fileURLToPath(new URL('./android-release.mjs', import.meta.url));
  execFileSync(process.execPath, [script, f.apk, '17', '0.2.8'], { cwd: f.root, stdio: 'pipe' });
  assert.equal(JSON.parse(await readFile(join(f.root, 'android-latest.json'), 'utf8')).versionCode, 17);
  const bad = await fixture(t, { [entry]: html, [bundle]: 'const api="";' });
  await mkdir(join(bad.root, 'apps/web'), { recursive: true });
  await writeFile(join(bad.root, 'apps/web/.env.android'), `VITE_API_BASE_URL=${base}\n`);
  assert.throws(() => execFileSync(process.execPath, [script, bad.apk, '17', '0.2.8'], { cwd: bad.root, stdio: 'pipe' }));
  await assert.rejects(readFile(join(bad.root, 'android-latest.json')), { code: 'ENOENT' });
  await assert.rejects(readFile(`${bad.apk}.sha256`), { code: 'ENOENT' });
});

test('成品被截断、空文件和超限大小均拒绝', async t => {
  const f = await fixture(t, { [entry]: html, [bundle]: `"${base}"` });
  await assert.rejects(validateApk(f.bytes.subarray(0, 40), base, jar), /无法读取 APK ZIP/);
  await assert.rejects(validateApk(Buffer.alloc(0), base, jar), /大小/);
  await assert.rejects(validateApk(Buffer.alloc(50 * 1024 * 1024 + 1), base, jar), /大小/);
});

test('JDK 不可用时 fail closed，不跳过 ZIP 校验', async t => {
  const f = await fixture(t, { [entry]: html, [bundle]: `"${base}"` });
  await assert.rejects(validateApk(f.bytes, base, join(f.root, 'missing-jar')), /JDK jar 可用/);
});
