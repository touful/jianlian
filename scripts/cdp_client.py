# -*- coding: utf-8 -*-
"""Android WebView CDP 公共客户端：scripts 下所有 E2E/调试脚本共用。

固化三个跨脚本一致的事实：
- WebView devtools 拒绝带 Origin 头的 websocket 连接（403），必须 suppress_origin=True；
- 应答帧按 id 匹配，其间穿插的事件帧（无 id）必须跳过；
- 目标列表优先取 type=='page'，没有时退回第一个（与旧脚本 info[0] 行为一致）。

前置：adb 已把 WebView 调试口 forward 到本机（主包惯例 9222，securitytest 包 9223）。
"""
import json
import time
import urllib.request

import websocket


def page_ws_url(port=9222, timeout=10):
    """取本机 CDP 端口上页面目标的 webSocketDebuggerUrl。"""
    with urllib.request.urlopen(f'http://127.0.0.1:{port}/json/list', timeout=timeout) as resp:
        pages = json.loads(resp.read().decode())
    for page in pages:
        if page.get('type') == 'page':
            return page['webSocketDebuggerUrl']
    return pages[0]['webSocketDebuggerUrl']


class CdpPage:
    """单连接页面会话：CDP 命令收发 + 页面操作便利方法。

    js() 默认宽松语义（JS 异常返回 None，与既有 E2E 脚本一致，等待重试场景依赖它）；
    strict=True 时 JS 异常抛 RuntimeError，用于不容许静默失败的断言场景。
    fill/click 默认包含匹配（placeholder 常带后缀说明，如"用户名（3-32 位字母/数字）"）；
    exact=True 时精确匹配，用于同屏多个相近文案的表单（如修改密码）。
    """

    def __init__(self, ws_url=None, port=9222, ws_timeout=20):
        self.ws = websocket.create_connection(
            ws_url or page_ws_url(port), timeout=ws_timeout, suppress_origin=True)
        self._id = 0

    def call(self, method, params=None):
        self._id += 1
        msg = {'id': self._id, 'method': method, 'params': params or {}}
        self.ws.send(json.dumps(msg))
        while True:
            ev = json.loads(self.ws.recv())
            if ev.get('id') == msg['id']:
                if 'error' in ev:
                    raise RuntimeError(f'{method}: {ev["error"]}')
                return ev.get('result', {})

    def js(self, expression, strict=False, await_promise=False):
        result = self.call('Runtime.evaluate', {
            'expression': expression, 'returnByValue': True, 'awaitPromise': await_promise})
        if 'exceptionDetails' in result:
            if strict:
                raise RuntimeError(str(result['exceptionDetails']))
            return None
        return result.get('result', {}).get('value')

    def text(self):
        return self.js('document.body?.innerText') or ''

    def wait_for(self, t, timeout=15, interval=0.5):
        deadline = time.time() + timeout
        while time.time() < deadline:
            if t in self.text():
                return True
            time.sleep(interval)
        return False

    def fill(self, placeholder, value, exact=False):
        return self.js('''(() => {
          const els = [...document.querySelectorAll('input')];
          const el = ''' + ('els.find(i => (i.placeholder || \'\') === %s)' if exact
                             else 'els.find(i => (i.placeholder || \'\').includes(%s))') % json.dumps(placeholder) + ''';
          if (!el) return false;
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(el, %s);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        })()''' % json.dumps(value), strict=True)

    def fill_inputmode(self, inputmode, value):
        """按 inputmode 定位数字输入框（重量 decimal / 次数 numeric），避免依赖动态 placeholder。"""
        return self.js('''(() => {
          const el = document.querySelector('input[inputmode=%s]');
          if (!el) return false;
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(el, %s);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        })()''' % (json.dumps(inputmode), json.dumps(value)), strict=True)

    def click(self, t, exact=False, tags=('button',), prefix=False):
        """prefix=True：文本以 t 开头——动作选择器按钮的文本是"动作名+部位"拼接（嵌套
        span 无分隔），动作名匹配必须用前缀语义（includes 会命中"窄距卧推"之类的干扰项）。"""
        match = ('els.find(e => e.textContent.trim().startsWith(%s))' if prefix else
                 'els.find(e => e.textContent.trim() === %s)' if exact else
                 'els.find(e => e.textContent.includes(%s))') % json.dumps(t)
        return self.js('''(() => {
          const els = [...document.querySelectorAll('%s')];
          const el = %s;
          if (!el) return false;
          el.click();
          return true;
        })()''' % (','.join(tags), match), strict=True)

    def close(self):
        self.ws.close()
