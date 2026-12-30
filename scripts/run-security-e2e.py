# -*- coding: utf-8 -*-
"""本地 E2E 编排（维护者环境为Windows）：仅终止本次启动的子进程树。

服务身份（e2e_guard）：浏览器模式（security_e2e）对 api 与 web
都做运行标识校验——RUN_ID 只存在于本次子进程环境，回显不匹配即拒绝，防止误连端口上的
未知服务；--android 模式的 WebView 页面无法携带自定义请求头，api 不启用标识钩子，
以端口预检（ensure_ports_free）+ 进程存活检查兜底，web 侧仍校验。
"""
import argparse
import os
import shutil
import secrets
import socket
import subprocess
import sys
import time
from pathlib import Path

from e2e_guard import child_options, ensure_ports_free, stop_tree, wait_owned

ROOT = Path(__file__).resolve().parents[1]
NODE = os.environ.get('TEST_NODE') or shutil.which('node')
if not NODE or not Path(NODE).is_file():
    raise SystemExit('请设置 TEST_NODE 为已确认的 Node 24 绝对路径')
# 子脚本沿用运行本编排的已确认解释器；TEST_PYTHON可显式指定。
PYTHON = os.environ.get('TEST_PYTHON') or sys.executable
JAVA_HOME = os.environ.get('JAVA_HOME')

API_PORT, WEB_PORT = 3101, 5174


def wait_port(port, process):
    for _ in range(100):
        if process.poll() is not None:
            raise RuntimeError(f'测试服务提前退出：{port}')
        try:
            with socket.create_connection(('127.0.0.1', port), timeout=0.5):
                return
        except OSError:
            time.sleep(0.2)
    raise RuntimeError(f'测试服务启动超时：{port}')


def main():
    parser = argparse.ArgumentParser(description='本地隔离身份回归')
    parser.add_argument('--android', action='store_true')
    android = parser.parse_args().android
    script = 'security_android_e2e.py' if android else 'security_e2e.py'
    run_id = secrets.token_hex(32)
    ensure_ports_free([API_PORT, WEB_PORT])
    env = dict(os.environ, SECURITY_E2E='1', VITE_API_BASE_URL=f'http://localhost:{API_PORT}',
               PYTHONIOENCODING='utf-8')
    if android:
        if not JAVA_HOME:
            raise SystemExit('Android 测试需要将 JAVA_HOME 指向 JDK 21')
        # APK 的 WebView 只认构建期注入的绝对 API 地址：必须先产出指向本地测试服务的
        # web 构建（env 优先于 .env.android，不污染发布链——android:sync 每次发布会重新构建），
        # 再 cap sync 覆盖 assets 并打出 securitytest 后缀包
        print('==> [--android] 构建 E2E 专用 web（API→localhost:%d）并同步 assets' % API_PORT)
        for cmd in ([NODE, 'node_modules/vite/bin/vite.js', 'build'],
                    [NODE, 'node_modules/@capacitor/cli/bin/capacitor', 'sync', 'android']):
            subprocess.run(cmd, cwd=ROOT / 'apps/web', env=env, check=True)
        gradle_env = dict(os.environ, JAVA_HOME=JAVA_HOME)
        gradle = ['cmd', '/c', 'gradlew.bat'] if os.name == 'nt' else ['./gradlew']
        subprocess.run([*gradle, 'assembleDebug', '-PsecurityTest'],
                       cwd=ROOT / 'apps/web' / 'android', env=gradle_env, check=True)
    if not android:
        env['BROWSING_TEST_RUN_ID'] = run_id
    processes = []
    try:
        api = subprocess.Popen([NODE, 'node_modules/tsx/dist/cli.mjs', 'scripts/security-test-server.ts'],
                               cwd=ROOT / 'apps/api', env=env, stdout=subprocess.DEVNULL, **child_options())
        processes.append(api)
        web_env = dict(env, BROWSING_TEST_RUN_ID=run_id, TEST_WEB_PORT=str(WEB_PORT))
        web = subprocess.Popen([NODE, str(ROOT / 'scripts' / 'browsing-web-server.mjs')],
                               cwd=ROOT / 'apps/web', env=web_env, stdout=subprocess.DEVNULL, **child_options())
        processes.append(web)
        if android:
            wait_port(API_PORT, api)
            wait_owned(f'http://127.0.0.1:{WEB_PORT}/', run_id, processes)
        else:
            wait_owned(f'http://127.0.0.1:{API_PORT}/api/health', run_id, processes)
            wait_owned(f'http://127.0.0.1:{WEB_PORT}/', run_id, processes)
        subprocess.run([PYTHON, str(ROOT / 'scripts' / script)], cwd=ROOT, env=env, check=True)
    finally:
        for process in reversed(processes):
            stop_tree(process)


if __name__ == '__main__':
    main()
