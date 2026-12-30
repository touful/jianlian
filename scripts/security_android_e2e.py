# -*- coding: utf-8 -*-
"""独立 securitytest 包原生回归；WebView 使用页面 CDP，不依赖 Browser API。"""
import json
import os
import secrets
import shutil
import subprocess
import time
import urllib.request
from pathlib import Path

from cdp_client import CdpPage

def find_adb():
    """ADB > ANDROID_HOME/ANDROID_SDK_ROOT > PATH。"""
    if os.environ.get('ADB'):
        return os.environ['ADB']
    for root in (os.environ.get('ANDROID_HOME'), os.environ.get('ANDROID_SDK_ROOT')):
        if root:
            candidate = Path(root) / 'platform-tools' / ('adb.exe' if os.name == 'nt' else 'adb')
            if candidate.is_file():
                return str(candidate)
    path = shutil.which('adb')
    if not path:
        raise SystemExit('请设置 ADB 或安装 Android SDK platform-tools')
    return path


ADB = find_adb()
PKG = 'cn.touful.jiansheng.securitytest'
ROOT = Path(__file__).resolve().parents[1]


def adb(*args):
    return subprocess.check_output([ADB, '-s', 'emulator-5554', *args], text=True).strip()


class Page:
    """securitytest 包的 WebView 会话：独立调试口 9223，随 App 重启重建连接。"""

    def __init__(self):
        adb('shell', 'am', 'start', '-n', PKG + '/cn.touful.jiansheng.MainActivity')
        for _ in range(100):
            try:
                pid = adb('shell', 'pidof', PKG)
                adb('forward', 'tcp:9223', 'localabstract:webview_devtools_remote_' + pid)
                self.cdp = CdpPage(port=9223, ws_timeout=10)
                return
            except Exception:
                time.sleep(0.3)
        raise RuntimeError('未找到测试 WebView')

    def js(self, expression):
        # 原生回归断言场景：JS 异常必须立即暴露，不能静默返回 None
        return self.cdp.js(expression, strict=True)

    def call(self, method, params=None):
        return self.cdp.call(method, params)

    def wait(self, t):
        for _ in range(100):
            if t in (self.js('document.body?.innerText') or ''):
                return
            time.sleep(0.2)
        raise AssertionError(f'页面未出现：{t}；页面内容：{self.js("document.body.innerText")}')

    def fill(self, placeholder, value):
        assert self.cdp.fill(placeholder, value, exact=True)

    def click(self, t):
        if t == '我的':
            self.js("document.querySelector('a[href=\"/profile\"]').click()")
            return
        assert self.cdp.click(t, exact=True, tags=('button', 'a'))

    def restart(self):
        self.cdp.close()
        adb('shell', 'am', 'force-stop', PKG)
        return Page()


def main():
    adb('install', '-r', str(ROOT / 'apps/web/android/app/build/outputs/apk/debug/app-debug.apk'))
    adb('reverse', 'tcp:3101', 'tcp:3101')
    username = 'apksec_' + secrets.token_hex(5)
    password = secrets.token_urlsafe(20)
    req = urllib.request.Request('http://127.0.0.1:3101/api/auth/register',
        json.dumps({'username': username, 'password': password}).encode(), {'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=10):
        pass
    try:
        page = Page()
        for _ in range(100):
            body = page.js('document.body?.innerText') or ''
            if '添加动作' in body:
                page.js("document.querySelector('a[href=\"/profile\"]').click()")
                page.wait('退出登录')
                page.click('退出登录')
                time.sleep(0.3)
                page.click('退出')
                break
            if page.js('!!document.querySelector("button[type=submit]")'):
                break
            time.sleep(0.2)
        page.wait('登录')
        page.fill('用户名（3-32 位字母/数字）', username)
        page.fill('密码', password)
        page.js('document.querySelector("button[type=submit]").click()')
        page.wait('添加动作')
        print('PASS APK 安全存储登录成功')
        page.call('Network.clearBrowserCookies')
        page.call('Page.reload')
        time.sleep(1)
        page.wait('添加动作')
        print('PASS APK 无 Cookie 静默恢复')
        page = page.restart()
        page.wait('添加动作')
        print('PASS APK 杀进程重开保持登录')
        page.click('我的')
        page.wait('修改密码')
        page.js("[...document.querySelectorAll('button')].find(e=>e.textContent.includes('修改密码')).click()")
        time.sleep(0.3)
        page.fill('当前密码', password)
        new_password = secrets.token_urlsafe(20)
        page.fill('新密码（至少 8 位）', new_password)
        page.fill('确认新密码', new_password)
        page.click('确认修改')
        page.wait('密码已修改')
        page = page.restart()
        page.wait('添加动作')
        print('PASS APK 改密后杀进程重开保持登录')
        page.click('我的')
        page.wait('退出登录')
        page.click('退出登录')
        time.sleep(0.3)
        page.click('退出')
        page.wait('登录')
        page = page.restart()
        page.wait('登录')
        assert '添加动作' not in page.js('document.body.innerText')
        print('PASS APK 主动退出后重开不恢复登录')
        page.cdp.close()
    finally:
        adb('shell', 'am', 'force-stop', PKG)
        for args in [('forward', '--remove', 'tcp:9223'), ('reverse', '--remove', 'tcp:3101')]:
            subprocess.run([ADB, '-s', 'emulator-5554', *args], check=False, capture_output=True)


if __name__ == '__main__':
    main()
