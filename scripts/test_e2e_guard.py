"""无数据库写入的服务隔离回归：真实回环监听 + 假子进程状态。"""
import os
import subprocess
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from e2e_guard import HEADER, child_options, ensure_ports_free, stop_tree, wait_owned

class Process:
    def __init__(self, code=None): self.code = code
    def poll(self): return self.code

class GuardTests(unittest.TestCase):
    def setUp(self):
        self.requests = []
        requests = self.requests
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                requests.append(self.path)
                self.send_response(200)
                self.send_header(HEADER, 'owned-run')
                self.end_headers()
            def log_message(self, *args): pass
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.port = self.server.server_port
        self.url = f'http://127.0.0.1:{self.port}/health'
    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
    def test_occupied_port_rejected_without_http(self):
        with self.assertRaisesRegex(RuntimeError, '已占用'): ensure_ports_free([self.port])
        self.assertEqual(self.requests, [])
    def test_foreign_identity_rejected(self):
        with self.assertRaisesRegex(RuntimeError, '身份不匹配'): wait_owned(self.url, 'other-run', [Process()])
        self.assertEqual(self.requests, ['/health'])
    def test_exited_child_rejected_before_request(self):
        with self.assertRaisesRegex(RuntimeError, '子进程已退出'): wait_owned(self.url, 'owned-run', [Process(1)])
        self.assertEqual(self.requests, [])
    def test_owned_service_accepted(self):
        wait_owned(self.url, 'owned-run', [Process()])
        self.assertEqual(self.requests, ['/health'])

@unittest.skipIf(os.name == 'nt', 'POSIX进程组路径；Windows走taskkill /T')
class StopTreeTests(unittest.TestCase):
    def test_stops_child_and_grandchild_only_once(self):
        process = subprocess.Popen(['sh', '-c', 'sleep 30 & wait'], **child_options())
        stop_tree(process)
        self.assertIsNotNone(process.poll())
        with self.assertRaises(ProcessLookupError):
            os.killpg(process.pid, 0)
        stop_tree(process)  # 已退出：不报错、不误杀

if __name__ == '__main__': unittest.main()
