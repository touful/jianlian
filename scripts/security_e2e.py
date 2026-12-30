# -*- coding: utf-8 -*-
"""仅使用本地隔离测试服务，验证真实浏览器持久登录与改密。"""
import asyncio
import os
import secrets
from e2e_guard import HEADER
from playwright.async_api import async_playwright

BASE = 'http://localhost:5174'

# api 已启用运行标识校验：缺标识直接拒绝启动，避免无身份裸跑打到未知服务
RUN_ID = os.environ.get('BROWSING_TEST_RUN_ID')
if not RUN_ID:
    raise SystemExit('缺少 BROWSING_TEST_RUN_ID：请经 run-security-e2e.py 启动')

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(extra_http_headers={HEADER: RUN_ID})
        page = await context.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        username = 'security_' + secrets.token_hex(5)
        password = secrets.token_urlsafe(20)
        await page.goto(BASE + '/today')
        await page.wait_for_load_state('networkidle')
        await page.get_by_role('button', name='注册', exact=True).click()
        await page.get_by_label('用户名', exact=True).fill(username)
        await page.get_by_placeholder('设置密码', exact=False).fill(password)
        await page.get_by_label('确认密码', exact=True).fill(password)
        await page.get_by_role('button', name='注册并登录').click()
        await page.get_by_role('heading', name='今天', exact=True).wait_for()
        cookies = await context.cookies()
        rt = next(c for c in cookies if c['name'] == 'js_rt')
        assert rt['httpOnly'] and rt['expires'] > 0
        print('PASS 注册后持久 HttpOnly Cookie')

        await page.reload()
        await page.get_by_role('heading', name='今天', exact=True).wait_for()
        print('PASS 浏览器刷新免登录')

        second = await context.new_page()
        await asyncio.gather(page.reload(), second.goto(BASE + '/today'))
        await asyncio.gather(page.get_by_role('heading', name='今天', exact=True).wait_for(),
                             second.get_by_role('heading', name='今天', exact=True).wait_for())
        print('PASS 多标签页同时恢复不触发误重放')

        # 模拟 API 暂时不可达，静态页面仍可加载：用本机资料直接进入训练页，不得删除 Cookie；恢复后后台续期正常。
        await context.route('http://localhost:3101/api/**', lambda route: route.abort())
        await page.reload()
        await page.get_by_role('heading', name='今天', exact=True).wait_for()
        await page.get_by_role('button', name='添加动作开始新训练', exact=True).wait_for()
        assert any(c['name'] == 'js_rt' for c in await context.cookies())
        await context.unroute('http://localhost:3101/api/**')
        await page.reload()
        await page.get_by_role('heading', name='今天', exact=True).wait_for()
        await page.get_by_role('button', name='同步状态：已同步', exact=True).wait_for()
        print('PASS 断网用本机资料直接进入训练且保留登录，联网静默恢复')

        await page.goto(BASE + '/profile/settings/account')
        await page.get_by_role('button', name='修改密码', exact=False).click()
        await page.get_by_placeholder('当前密码').fill(password)
        new_password = secrets.token_urlsafe(20)
        await page.get_by_placeholder('新密码（至少 8 位）').fill(new_password)
        await page.get_by_placeholder('确认新密码').fill(new_password)
        await page.get_by_role('button', name='确认修改').click()
        # 改密写入新凭据时会重挂页面（既有行为，成功提示随之丢失），以表单关闭和重开仍登录为准。
        await page.get_by_placeholder('当前密码').wait_for(state='detached')
        await page.reload()
        await page.get_by_role('button', name='退出登录', exact=True).wait_for()
        print('PASS 页面改密与改密后重开保持登录')

        # 用内存中的浏览器状态重建上下文，模拟进程重启，不把凭据写入项目。
        state = await context.storage_state()
        await context.close()
        await browser.close()
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(storage_state=state, extra_http_headers={HEADER: RUN_ID})
        page = await context.new_page()
        await page.goto(BASE + '/today')
        await page.get_by_role('heading', name='今天', exact=True).wait_for()
        print('PASS 浏览器进程重启后持久 Cookie 恢复')

        await page.goto(BASE + '/profile/settings/account')
        await page.get_by_role('button', name='退出登录', exact=True).click()
        await page.get_by_role('button', name='退出', exact=True).click()
        await page.get_by_role('button', name='登录', exact=True).first.wait_for()
        await page.reload()
        await page.get_by_role('button', name='登录', exact=True).first.wait_for()
        print('PASS 主动退出后不再自动登录')
        assert not errors, errors
        await context.close()
        await browser.close()

asyncio.run(main())
