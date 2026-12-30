import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

describe('构建与设备安全配置回归', () => {
  it('Docker 递归排除环境文件及签名材料，保留示例', () => {
    const rules = read('.dockerignore').split(/\r?\n/);
    for (const rule of ['**/.env', '**/.env.*', '**/*.pem', '**/*.key', '**/*.keystore', '**/keystore.properties', '**/.safe-delete']) {
      expect(rules).toContain(rule);
    }
    expect(rules).toContain('!**/.env.example');
  });
  it('待发布加固overlay：所有服务禁止提权，API无能力只读根文件系统，web仅保留所需能力', () => {
    const overlay = read('docker/compose.hardening.yml');
    expect(overlay.match(/security_opt: \['no-new-privileges:true'\]/g)).toHaveLength(3);
    const api = /\n {2}api:\n([\s\S]*?)\n {2}web:/.exec(overlay)?.[1] ?? '';
    expect(api).toContain('cap_drop: [ALL]'); expect(api).toContain('read_only: true'); expect(api).toMatch(/tmpfs: \['\/tmp/);
    const web = overlay.slice(overlay.indexOf('\n  web:'));
    expect(web).toContain('cap_drop: [ALL]'); expect(web).toContain('cap_add: [CHOWN, SETUID, SETGID, NET_BIND_SERVICE]');
  });
  it('发布版本只有一处来源：shared RELEASE_VERSION与Web包版本一致', () => {
    const web = JSON.parse(read('apps/web/package.json')).version;
    expect(read('packages/shared/src/constants.ts')).toContain(`export const RELEASE_VERSION = '${web}';`);
    expect(read('apps/api/src/modules/mcp/tools.ts')).toContain('version: RELEASE_VERSION');
  });
  it('Docker 只复制源码白名单，API 使用非 root 用户', () => {
    const api = read('docker/api.Dockerfile');
    const web = read('docker/web.Dockerfile');
    expect(api).not.toContain('COPY apps/api apps/api');
    expect(web).not.toContain('COPY apps/web apps/web');
    expect(api).toContain('USER node');
  });
  it('应用内更新要求v1签名：minSdk≤23或release显式启用v1，包名保持', () => {
    // 不改签名配置；本用例只防止日后提高minSdk时AGP默认停用v1，使所有在线更新在设备上被拒绝。
    const updater = read('apps/web/android/app/src/main/java/cn/touful/jiansheng/AppUpdaterPlugin.java');
    expect(updater).toContain('verifyV1Contents');
    const minSdk = Number(/minSdkVersion\s*=\s*(\d+)/.exec(read('apps/web/android/variables.gradle'))?.[1]);
    expect(Number.isInteger(minSdk)).toBe(true);
    const gradle = read('apps/web/android/app/build.gradle');
    const release = /signingConfigs\s*\{\s*release\s*\{([\s\S]*?)\n {8}\}/.exec(gradle)?.[1] ?? '';
    expect(minSdk <= 23 || /enableV1Signing\s*(=\s*)?true/.test(release), `minSdk ${minSdk} 需在 signingConfigs.release 显式 enableV1Signing true`).toBe(true);
    expect(gradle).toMatch(/applicationId\s+"cn\.touful\.jiansheng"/);
  });
  it('Android 禁止备份认证状态但不清除日常本地存储', () => {
    const manifest = read('apps/web/android/app/src/main/AndroidManifest.xml');
    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).toContain('@xml/data_extraction_rules');
    const rules = read('apps/web/android/app/src/main/res/xml/data_extraction_rules.xml');
    expect(rules).toContain('<cloud-backup>');
    expect(rules).toContain('<device-transfer>');
  });
  it('备份收紧权限且不使用直接删除命令', () => {
    const script = read('scripts/backup-db.sh');
    expect(script).toContain('umask 077');
    expect(script).toContain('chmod 700');
    expect(script).not.toMatch(/\s-delete(?:\s|$)/);
    expect(script).toContain('safe-delete');
  });
  it('Android依赖补丁受lockfile管理，输入脚本使用JSON编码，剪贴板标记敏感', () => {
    const config = read('pnpm-workspace.yaml');
    expect(config).toContain('@capacitor/android@7.6.9');
    expect(config).toContain('@capacitor/clipboard@7.0.4');
    expect(read('patches/@capacitor__android@7.6.9.patch')).toContain('JSONObject.quote(characters)');
    expect(read('patches/@capacitor__clipboard@7.0.4.patch')).toContain('android.content.extra.IS_SENSITIVE');
  });
  it('下载仅白名单APK/摘要和双清单，HTML重验证，资源头不依赖继承', () => {
    const nginx = read('docker/nginx.conf');
    expect(nginx).toContain('location /downloads/ { return 404; }');
    expect(nginx).toContain('server_tokens off');
    expect(nginx).toContain('Cache-Control "no-cache"');
    expect(nginx.match(/include \/etc\/nginx\/security-headers.conf/g)?.length).toBeGreaterThanOrEqual(5);
  });
  it('SPA 禁止嵌入、对象执行和外源脚本', () => {
    const nginx = read('docker/security-headers.conf');
    expect(nginx).toContain('frame-ancestors \'none\'');
    expect(nginx).toContain('script-src \'self\'');
    expect(nginx).toContain('nosniff');
  });
});
