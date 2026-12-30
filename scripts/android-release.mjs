// 本地生成发布清单；APK 必须另行由 apksigner 验签，上传顺序仍为 APK → 清单。
// 检查传入 APK 的实际入口和 bundle，绝不以 cap:sync 目录代替成品检查。
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function releaseMetadata(apkPath, code, name, notes = '修复与体验优化') {
  if (!apkPath || !/^[1-9]\d*$/.test(code ?? '') || Number(code) > 2147483647 ||
      !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(name ?? '') || notes.length > 2000) {
    throw new Error('用法：node scripts/android-release.mjs releases/jiansheng-v0.1.3-vc7.apk 7 0.1.3 "更新说明"');
  }
  const fileName = basename(apkPath);
  if (!/^jiansheng-[A-Za-z0-9.-]+\.apk$/.test(fileName)) throw new Error('APK 文件名不合法');
  return { versionName: name, versionCode: Number(code), fileName, notes };
}

export function apiBaseFromEnv(text) {
  const value = text.match(/^VITE_API_BASE_URL=(\S+)\s*$/m)?.[1];
  if (!value) throw new Error('.env.android 缺少 VITE_API_BASE_URL');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('发布 API 地址必须为无凭据、查询或片段的 HTTPS URL');
  }
  return value.replace(/\/$/, '');
}

export function jarExecutable() {
  // JAVA_HOME 支持含空格路径；不经 shell 解释参数。
  return process.env.JAVA_HOME
    ? join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'jar.exe' : 'jar')
    : 'jar';
}

export function mainBundles(indexHtml) {
  const scripts = [...indexHtml.matchAll(/<script\b[^>]*>/gi)];
  const paths = scripts.flatMap(([tag]) => {
    if (!/\btype\s*=\s*["']module["']/i.test(tag)) return [];
    const src = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!src || !/^(?:\/|\.\/)?assets\/index-[A-Za-z0-9_-]+\.js$/.test(src)) return [];
    return ['assets/public/' + src.replace(/^(?:\/|\.\/)/, '')];
  });
  if (!paths.length) throw new Error('APK index.html 未引用有效主 bundle');
  return [...new Set(paths)];
}

export function assertBundleApi(bundle, base) {
  // 比较完整地址而非 host 子串，拒绝 https://api.example.evil 等伪匹配。
  const literals = [...bundle.matchAll(/(["'`])(https:\/\/[^"'`\s]+)\1/g)].map(match => match[2].replace(/\/$/, ''));
  if (!literals.includes(base)) throw new Error(`APK 主 bundle 不含 API 地址 ${base}，拒绝发布`);
}

export async function validateApk(bytes, base, jar = jarExecutable()) {
  if (!bytes.length || bytes.length > 50 * 1024 * 1024) throw new Error('APK 大小必须在 0–50MiB 内');
  // 使用 JDK ZIP 实现；快照保证校验与摘要针对同一份字节。临时数据仅在系统临时目录。
  const scratch = await mkdtemp(join(tmpdir(), 'jiansheng-apk-check-'));
  try {
    const snapshot = join(scratch, 'input.apk');
    await writeFile(snapshot, bytes);
    const run = args => execFileSync(jar, args, {
      cwd: scratch, encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let entries;
    try { entries = run(['tf', snapshot]).split(/\r?\n/).filter(Boolean); }
    catch (error) { throw new Error('无法读取 APK ZIP：请确认 APK 完整且 JDK jar 可用（JAVA_HOME）', { cause: error }); }
    if (new Set(entries).size !== entries.length || entries.some(entry =>
      entry.startsWith('/') || entry.includes('\\') || entry.includes(':') || entry.split('/').includes('..'))) {
      throw new Error('APK 含重复或不安全 ZIP 路径');
    }
    const index = 'assets/public/index.html';
    if (!entries.includes(index)) throw new Error('APK 缺少 assets/public/index.html');
    run(['xf', snapshot, index]);
    const bundles = mainBundles(await readFile(join(scratch, index), 'utf8'));
    for (const bundle of bundles) {
      if (!entries.includes(bundle)) throw new Error(`APK 缺少入口引用的主 bundle：${bundle}`);
      run(['xf', snapshot, bundle]);
      assertBundleApi(await readFile(join(scratch, bundle), 'utf8'), base);
    }
    return bundles;
  } finally {
    // 仅清理 mkdtemp 创建的系统临时目录，不删除任何项目文件。
    await rm(scratch, { recursive: true, force: true });
  }
}

export async function generateRelease(args, { envPath = 'apps/web/.env.android', jar = jarExecutable() } = {}) {
  const [apkPath, code, name, notes] = args;
  const metadata = releaseMetadata(apkPath, code, name, notes);
  const base = apiBaseFromEnv(await readFile(envPath, 'utf8'));
  const bytes = await readFile(apkPath);
  await validateApk(bytes, base, jar);
  // 校验期间若原产物被替换，不给另一个 APK 写清单。
  if (!(await readFile(apkPath)).equals(bytes)) throw new Error('APK 在校验期间发生变化，拒绝发布');
  const manifest = { ...metadata, sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
  const output = resolve(apkPath, '..', 'android-latest.json');
  await writeFile(output, `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(`${apkPath}.sha256`, `${manifest.sha256}  ${metadata.fileName}\n`);
  return { output, manifest };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { output, manifest } = await generateRelease(process.argv.slice(2));
  console.log(output, manifest);
}
