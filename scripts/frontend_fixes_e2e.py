"""前端修复专项：复用隔离 API fixture，检查三主题窄屏输入、折叠卡与短屏编辑失败重试。"""
from playwright.sync_api import expect
from urllib.parse import parse_qs, urlparse
from design_e2e import BASE, run


def check(*, page, state, reads, **_):
    stats_requests = []
    page.on('request', lambda request: stats_requests.append(request.url) if '/api/statistics/exercises/' in request.url else None)
    page.goto(BASE + '/today', wait_until='networkidle')
    for theme in ['light', 'dark', 'paper']:
        page.evaluate('(t)=>localStorage.setItem("js_theme_v1",t)', theme)
        for width in [320, 360, 390]:
            page.set_viewport_size({'width': width, 'height': 844})
            page.goto(BASE + '/today', wait_until='networkidle')
            page.evaluate('document.fonts.ready')
            card = page.locator('#exercise-entry-6')
            weight = card.get_by_label('重量', exact=True)
            for value in ['102.25', '999.9']:
                weight.fill(value)
                geometry = weight.evaluate('''e=>{
                    const r=e.getBoundingClientRect(),f=e.closest('.set-number-field'),l=f.querySelector('label').getBoundingClientRect();
                    const s=getComputedStyle(e),c=document.createElement('canvas').getContext('2d');c.font=`${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
                    return {centered:Math.abs(l.y+l.height/2-r.y-r.height/2)<3,labelLeft:l.right<r.left,inputWidth:r.width,textWidth:c.measureText(e.value).width,noUnit:!f.querySelector('label').textContent.includes('kg'),font:s.font};
                }''')
                assert geometry['centered'] and geometry['labelLeft'] and geometry['noUnit'] and geometry['inputWidth'] >= geometry['textWidth'] + 2, (theme, width, value, geometry)
            reps = card.get_by_label('次数', exact=True)
            reps.fill('999')
            assert reps.evaluate('''e=>{const s=getComputedStyle(e),c=document.createElement('canvas').getContext('2d');c.font=`${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;return e.getBoundingClientRect().width>=c.measureText(e.value).width+2;}'''), (theme, width, '999 reps')
            assert abs(weight.bounding_box()['y'] - reps.bounding_box()['y']) < 1
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            expect(page.locator('#exercise-entry-1').get_by_text('最近', exact=False)).to_have_count(0)
    # 复用真实组件和拦截 API；只在 fixture 中修改一组，不访问业务数据。
    page.set_viewport_size({'width': 640, 'height': 320})
    page.goto(BASE + '/today', wait_until='networkidle')
    card = page.locator('#exercise-entry-6')
    card.get_by_role('button', name='修改第1组', exact=True).click()
    dialog = page.get_by_role('dialog', name='侧平举 · 第 1 组', exact=True)
    state['fail_edit'] = True
    dialog.get_by_label('修改重量', exact=True).fill('7.5')
    save = dialog.get_by_role('button', name='保存修改', exact=True)
    save.click()
    expect(dialog.get_by_role('alert')).to_contain_text('演示修改失败')
    save.scroll_into_view_if_needed()
    assert dialog.evaluate('e=>getComputedStyle(e).overflowY==="auto"')
    assert save.evaluate('''e=>{const r=e.getBoundingClientRect();const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.top>=0&&r.bottom<=innerHeight&&(hit===e||e.contains(hit));}''')
    expect(dialog.get_by_label('修改重量', exact=True)).to_have_value('7.5')
    state['fail_edit'] = False
    save.click()
    expect(dialog).not_to_be_visible()
    page.set_viewport_size({'width': 390, 'height': 844})
    page.goto(BASE + '/stats', wait_until='networkidle')
    page.get_by_role('button',name='动作趋势',exact=True).click()
    expect(page.get_by_role('button', name='最高重量', exact=True)).to_be_visible()
    expect(page.get_by_role('img')).to_be_visible()
    # 统计请求被 fixture 接管；其余 API/页面异常由共用 harness 检查。
    assert any(path.startswith('/api/statistics/exercises/') for path in reads)
    assert stats_requests
    for url in stats_requests:
        params = parse_qs(urlparse(url).query)
        assert params['timeZone'] == ['Asia/Hong_Kong'] and 'tzOffset' not in params
    print('PASS: 3 themes × 3 mobile widths; six-character weights; left labels without kg; single-row fields; folded cards; 640×320 edit error, reachable retry and retained input')


if __name__ == '__main__':
    run(extra_checks=check)
