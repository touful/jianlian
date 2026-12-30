// 独立临时 Android 测试宿主；不构建/安装正式包，不清除任何应用数据。
// Windows Node 24: node scripts/secure-storage-native-test.mjs --plugin <patched package root> [--serial emulator-5554]
// 不传 --serial 仅编译；临时目录保留作为证据。--plugin 可指向 pnpm patch 的临时副本以免干扰父任务安装。
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function option(name) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  if (!args[index + 1] || args[index + 1].startsWith('--')) throw new Error(`Missing ${name} value`);
  return args[index + 1];
}
const plugin = resolve(option('--plugin') ?? join(root, 'apps/web/node_modules/@aparajita/capacitor-secure-storage'));
const serial = option('--serial');
if (serial && !/^emulator-\d+$/.test(serial)) throw new Error('仅允许显式选择 emulator 测试设备');
const version = JSON.parse(readFileSync(join(plugin, 'package.json'), 'utf8')).version;
if (version !== '7.1.6') throw new Error(`需要 7.1.6，实际 ${version}`);
const source = readFileSync(join(plugin, 'android/src/main/java/com/aparajita/capacitor/securestorage/SecureStorage.java'), 'utf8');
if (source.includes('.apply()') || !source.includes('Failed to persist secure storage data')) {
  throw new Error('未发现同步持久化 patch；拒绝把未修复依赖当作验证对象');
}
const javaHome = process.env.JAVA_HOME;
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
if (!javaHome || !sdk) throw new Error('请配置 JAVA_HOME 和 ANDROID_HOME');
const java = join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
const adb = join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
const work = mkdtempSync(join(tmpdir(), 'jiansheng-secure-native-'));
console.log(`TEST_WORKSPACE=${work}`);
const quoted = (value) => `'${value.replaceAll('\\', '/').replaceAll("'", "\\'")}'`;
function write(path, text) { mkdirSync(dirname(join(work, path)), { recursive: true }); writeFileSync(join(work, path), text); }
function run(command, argv) {
  const result = spawnSync(command, argv, { cwd: work, encoding: 'utf8', env: { ...process.env, JAVA_HOME: javaHome, ANDROID_HOME: sdk }, maxBuffer: 16 * 1024 * 1024 });
  process.stdout.write(result.stdout ?? '');
  process.stderr.write(result.stderr ?? '');
  if (result.error || result.status !== 0) throw result.error ?? new Error(`${command} failed: ${result.status}`);
  return result.stdout;
}
write('settings.gradle', `pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
rootProject.name = 'secure-storage-native-test'
include ':app', ':capacitor-android', ':aparajita-capacitor-secure-storage'
project(':capacitor-android').projectDir = new File(${quoted(join(root, 'apps/web/node_modules/@capacitor/android/capacitor'))})
project(':aparajita-capacitor-secure-storage').projectDir = new File(${quoted(join(plugin, 'android'))})
`);
// 将依赖构建输出也重定向到临时目录，避免共享工作区写入。
write('build.gradle', `buildscript {
  repositories { google(); mavenCentral() }
  dependencies { classpath 'com.android.tools.build:gradle:8.13.0' }
}
allprojects {
  repositories { google(); mavenCentral() }
  layout.buildDirectory = new File(rootProject.projectDir, 'outputs/' + project.name)
}
`);
write('gradle.properties', 'android.useAndroidX=true\norg.gradle.jvmargs=-Xmx2048m\n');
write('app/build.gradle', `apply plugin: 'com.android.application'
android {
  namespace 'cn.touful.jiansheng.securitytest'
  compileSdk 35
  defaultConfig {
    applicationId 'cn.touful.jiansheng.securitytest'
    versionCode 16
    versionName '0.2.7-storage-test'
    minSdk 23
    targetSdk 35
    testInstrumentationRunner 'androidx.test.runner.AndroidJUnitRunner'
  }
  compileOptions { sourceCompatibility JavaVersion.VERSION_21; targetCompatibility JavaVersion.VERSION_21 }
  sourceSets.androidTest.java.srcDirs = [${quoted(join(root, 'apps/web/android/app/src/androidTest/java'))}]
  sourceSets.androidTest.java.includes = ['**/SecureStorageDurabilityTest.java']
}
dependencies {
  implementation project(':aparajita-capacitor-secure-storage')
  implementation project(':capacitor-android')
  androidTestImplementation 'androidx.test.ext:junit:1.2.1'
  androidTestImplementation 'androidx.test:runner:1.6.2'
}
`);
write('app/src/main/AndroidManifest.xml', '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:label="Secure storage tests" android:allowBackup="false" /></manifest>\n');
write('gradle/wrapper/gradle-wrapper.properties', 'distributionBase=GRADLE_USER_HOME\ndistributionPath=wrapper/dists\ndistributionUrl=https\\://services.gradle.org/distributions/gradle-8.14.3-bin.zip\nzipStoreBase=GRADLE_USER_HOME\nzipStorePath=wrapper/dists\n');
copyFileSync(join(root, 'apps/web/android/gradle/wrapper/gradle-wrapper.jar'), join(work, 'gradle/wrapper/gradle-wrapper.jar'));
run(java, ['-classpath', join(work, 'gradle/wrapper/gradle-wrapper.jar'), 'org.gradle.wrapper.GradleWrapperMain', '--no-daemon', ':app:assembleDebug', ':app:assembleDebugAndroidTest']);
if (serial) {
  const devices = run(adb, ['devices']);
  if (!devices.split(/\r?\n/).some((line) => line === `${serial}\tdevice`)) throw new Error('指定测试模拟器未就绪');
  for (const apk of ['debug/app-debug.apk', 'androidTest/debug/app-debug-androidTest.apk']) {
    const path = join(work, 'outputs/app/outputs/apk', apk);
    if (!existsSync(path)) throw new Error(`Missing ${path}`);
    run(adb, ['-s', serial, 'install', '-r', '-t', path]);
  }
  const output = run(adb, ['-s', serial, 'shell', 'am', 'instrument', '-w', '-r', '-e', 'class',
    'com.getcapacitor.myapp.SecureStorageDurabilityTest',
    'cn.touful.jiansheng.securitytest.test/androidx.test.runner.AndroidJUnitRunner']);
  write('instrumentation.txt', output);
  if (!/OK \(11 tests\)/.test(output) || /FAILURES!!!|INSTRUMENTATION_FAILED/.test(output)) throw new Error('原生测试未全部通过');
} else {
  console.log('COMPILE_ONLY: 未执行设备测试；传 --serial emulator-5554 执行 11 个原生测试。');
}
