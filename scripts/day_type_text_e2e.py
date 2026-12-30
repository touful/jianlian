"""说明长文本、跨客户端刷新与旧表单冲突；复用本机隔离UI fixture，不连接正式API。"""
import tempfile
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import expect
from design_e2e import run, BASE

OUT = Path(tempfile.gettempdir()) / 'jianlian-release-0.2.22' / 'plan-ui'

def check(page, types, date, **_):
    OUT.mkdir(parents=True, exist_ok=True)
    types[0].update(plan='计划A', notes='提醒A', updatedAt='2026-10-11T10:00:00.000Z')
    requests = []
    page.on('request', lambda request: requests.append(urlparse(request.url).path) if '/api/' in request.url else None)

    def schedule(route):
        query = parse_qs(urlparse(route.request.url).query)
        t = types[0]
        row = dict(id=1, date=date, dayTypeId=t['id'], typeName=t['name'], **{key:t[key] for key in ['kind','color','plan','notes','createdAt','updatedAt']})
        route.fulfill(json={'schedules':[row] if query['from'][0] <= date < query['to'][0] else []})

    def save(route):
        body = route.request.post_data_json
        if body.get('expectedUpdatedAt') != types[0]['updatedAt']:
            route.fulfill(status=409,json={'message':'日类型已变化，请重新读取后修改'}); return
        types[0].update({key:value for key,value in body.items() if key != 'expectedUpdatedAt'})
        route.fulfill(json={'type':types[0]})

    page.route('**/api/training-days/schedules?**', schedule)
    page.route('**/api/training-days/types/*', save)
    page.goto(BASE+'/profile/training-days',wait_until='networkidle')
    page.get_by_role('button',name='编辑',exact=True).click()
    page.get_by_label('计划说明',exact=True).fill('手机旧表单')
    types[0].update(plan='AI已更新B',updatedAt='2026-10-11T10:01:00.000Z')
    page.get_by_role('button',name='保存日类型',exact=True).click()
    expect(page.get_by_role('alert')).to_contain_text('重新读取')
    expect(page.get_by_label('计划说明',exact=True)).to_have_value('手机旧表单')
    page.get_by_role('button',name='取消',exact=True).click()
    expect(page.get_by_text('AI已更新B',exact=True)).to_be_visible()

    long_plan=('1. 热身与动作顺序\n详细计划B：按约定动作执行，记录组数、次数和休息。\n\n2. 执行说明\n' + 'https://example.test/'+ 'x'*250 + '\n')*12
    long_plan=long_plan[:4000]
    long_notes=('简短提醒；此处使用长备注验证完整阅读与换行。\n'*100)[:2000]
    types[0].update(plan=long_plan,notes=long_notes,updatedAt='2026-10-11T10:02:00.000Z')
    for width,height,label in [(390,844,'phone'),(834,1112,'tablet'),(1280,800,'wide')]:
        page.set_viewport_size({'width':width,'height':height})
        page.goto(BASE+'/profile/training-days',wait_until='networkidle')
        page.get_by_role('button',name='展开计划',exact=True).wait_for()
        count=len(requests)
        page.get_by_role('button',name='展开计划',exact=True).click()
        page.get_by_role('button',name='展开备注',exact=True).click()
        assert len(requests)==count,'展开不应发包'
        assert page.get_by_role('heading',name='训练计划',exact=True).locator('xpath=following-sibling::p').text_content()==long_plan
        assert page.get_by_role('heading',name='备注',exact=True).locator('xpath=following-sibling::p').text_content()==long_notes
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),label
        page.get_by_role('heading',name='训练计划',exact=True).scroll_into_view_if_needed()
        page.screenshot(path=str(OUT/f'{label}-plan.png'))
        page.get_by_role('heading',name='备注',exact=True).scroll_into_view_if_needed()
        page.screenshot(path=str(OUT/f'{label}-notes.png'))

    page.set_viewport_size({'width':390,'height':844})
    page.goto(BASE+'/today',wait_until='networkidle')
    page.get_by_role('button',name='今日计划：'+types[0]['name'],exact=True).click()
    dialog=page.get_by_role('dialog',name='今日计划',exact=True)
    expect(dialog.get_by_role('heading',name='训练计划',exact=True)).to_be_visible()
    assert dialog.get_by_role('heading',name='训练计划',exact=True).locator('xpath=following-sibling::p').text_content()==long_plan
    types[0].update(plan='AI随后更新C\n最新说明',notes='精简备注C',updatedAt='2026-10-11T10:03:00.000Z')
    page.evaluate('window.__originalNow=Date.now; Date.now=()=>window.__originalNow()+20000')
    count=len([path for path in requests if path=='/api/training-days/schedules'])
    page.evaluate('document.dispatchEvent(new Event("visibilitychange"))')
    expect(dialog.get_by_text('AI随后更新C\n最新说明',exact=True)).to_be_visible()
    assert len([path for path in requests if path=='/api/training-days/schedules'])==count+1
    page.evaluate('Date.now=window.__originalNow')
    page.screenshot(path=str(OUT/'phone-latest-plan.png'))
    page.goto(BASE+'/history',wait_until='networkidle')
    page.locator('summary').filter(has_text='当天计划').click()
    expect(page.get_by_text('AI随后更新C\n最新说明',exact=True)).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.screenshot(path=str(OUT/'phone-history-plan.png'))
    print('DAY_TYPE_TEXT_UI_PASS: 390/834/1280, full plan/notes, no overflow, local disclosure, conflict recovery, visible refresh, history')

if __name__=='__main__':
    run(extra_checks=check)
