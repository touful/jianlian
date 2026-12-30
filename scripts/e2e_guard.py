"""仅信任本次启动的服务；所有探测不写数据且不跟随重定向。"""
import os
import signal
import socket
import subprocess
import time
from pathlib import Path
import urllib.error
import urllib.request

HEADER = 'X-Browsing-Test-Run'

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

def child_options():
    """子进程独立成组，便于只结束本次启动的进程树。"""
    return {'creationflags': subprocess.CREATE_NO_WINDOW} if os.name == 'nt' else {'start_new_session': True}

def stop_tree(process, timeout=5):
    """结束本次启动的子进程及其后代；已退出则不做任何事。"""
    if process.poll() is not None:
        return
    if os.name == 'nt':
        subprocess.run([str(Path(os.environ['SystemRoot']) / 'System32/taskkill.exe'), '/PID', str(process.pid), '/T', '/F'],
                       capture_output=True, check=False)
        return
    try:
        os.killpg(process.pid, signal.SIGTERM)
        process.wait(timeout)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        process.wait(timeout)
    except ProcessLookupError:
        pass

def ensure_ports_free(ports):
    for port in ports:
        for family, host in [(socket.AF_INET, '127.0.0.1'), (socket.AF_INET6, '::1')]:
            with socket.socket(family, socket.SOCK_STREAM) as sock:
                sock.settimeout(.2)
                if sock.connect_ex((host, port)) == 0:
                    raise RuntimeError(f'端口 {port} 已占用，拒绝连接或写入既有服务')

def ensure_alive(processes):
    if any(process.poll() is not None for process in processes):
        raise RuntimeError('本次测试子进程已退出，拒绝连接其他服务')

def wait_owned(url, run_id, processes):
    for _ in range(80):
        ensure_alive(processes)
        try:
            request = urllib.request.Request(url, headers={HEADER: run_id})
            with OPENER.open(request, timeout=1) as response:
                if response.headers.get(HEADER) != run_id:
                    raise RuntimeError('服务身份不匹配，拒绝继续测试')
            ensure_alive(processes)
            return
        except urllib.error.HTTPError as error:
            raise RuntimeError('服务拒绝身份验证，拒绝继续测试') from error
        except (urllib.error.URLError, TimeoutError):
            time.sleep(.25)
    raise RuntimeError('本次测试服务未就绪: ' + url)
