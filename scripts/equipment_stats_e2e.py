"""生产构建的器械/概览专项：所有 API 在回环浏览器拦截，不写任何真实数据。"""
from playwright.sync_api import expect
import re
from datetime import datetime, timedelta
from urllib.parse import urlparse, parse_qsl
from design_e2e import BASE, OUT, run


def check(*, page, reads, writes, date, **_):
    # 同一份已聚合数据用于布局检查，不引入逐组查询或生产数据访问。
    today = datetime.fromisoformat(date)
    counts = [16,18,20,15,19,14,17,18,21,16,12,18,20,17,15,18,20,17,15,15]
    active = [today - timedelta(days=29-index) for index in range(30) if index % 3 != 0]
    distribution = [('腿',143),('背',55),('胸',50),('核心',41),('肱二头',26),('肱三头',19),('肩',7)]

    def overview(route):
        reads.append('/api/statistics/overview')
        params = dict(parse_qsl(urlparse(route.request.url).query))
        span = int(params['days'])
        start = today - timedelta(days=span-1)
        all_days = [dict(date=day.strftime('%Y-%m-%d'), workoutCount=1, setCount=count, volume=round(count*114796/341)) for day,count in zip(active,counts)]
        all_days[-1]['volume'] += 114796-sum(row['volume'] for row in all_days)
        days = [row for row in all_days if row['date'] >= start.strftime('%Y-%m-%d')]
        groups = sum(row['setCount'] for row in days)
        capacity = sum(row['volume'] for row in days)
        categories = [dict(category=name,setCount=round(count*groups/341),volume=round(count*capacity/341)) for name,count in distribution]
        categories[0]['setCount'] += groups-sum(row['setCount'] for row in categories)
        categories[0]['volume'] += capacity-sum(row['volume'] for row in categories)
        route.fulfill(json=dict(fromDate=start.strftime('%Y-%m-%d'),toDate=(today+timedelta(days=1)).strftime('%Y-%m-%d'),timeZone=params['timeZone'],
            totals=dict(trainingDays=len(days),workoutCount=len(days),setCount=groups,volume=capacity),days=days,categories=categories))

    page.route('**/api/statistics/overview?*', overview)
    page.goto(BASE + '/stats', wait_until='networkidle')
    for theme in ['light', 'dark', 'paper']:
        page.evaluate('(value)=>localStorage.setItem("js_theme_v1",value)', theme)
        for width,height in [(320,844),(390,844),(768,1024),(834,1194),(1024,768),(1280,800)]:
            page.set_viewport_size({'width': width, 'height': height})
            page.goto(BASE + '/stats', wait_until='networkidle')
            expect(page.get_by_role('button', name='概览', exact=True)).to_have_attribute('aria-pressed', 'true')
            expect(page.get_by_label('训练概览数字')).to_be_visible()
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            assert page.get_by_label('更多概览时间范围').bounding_box()['width']>=72, (theme,width,'range label clipped')
            metrics = page.locator('.stats-metric').all()
            rows = len(set(round(item.bounding_box()['y']) for item in metrics))
            assert rows == (1 if width >= 768 else 2), (theme,width,rows)
            assert page.locator('.stats-metrics').evaluate('e=>e.scrollWidth<=e.clientWidth')
            assert page.locator('.stats-metric-value').evaluate_all('''items=>items.every(e=>{
                const card=e.closest('.stats-metric').getBoundingClientRect();
                return [...e.children].every(n=>{const r=n.getBoundingClientRect();return r.left>=card.left&&r.right<=card.right})
            })'''), (theme,width,'metric overflow')
            calendar = page.get_by_role('region',name='训练日历').bounding_box()
            categories = page.get_by_role('region',name='部位分布').bounding_box()
            if width >= 768:
                assert abs(calendar['y']-categories['y'])<1 and categories['x']>calendar['x']+calendar['width']
                assert page.locator('.stats-page').bounding_box()['width']>600
            else:
                assert categories['y']>=calendar['y']+calendar['height']
            cells = page.locator('.stats-calendar-cell:not(:disabled)')
            expect(cells).to_have_count(30)
            assert cells.evaluate_all('items=>items.every(e=>e.getBoundingClientRect().height>=44)')
            bar = page.get_by_role('img',name='腿占比 42%')
            assert abs(float(bar.evaluate('e=>parseFloat(e.style.width)'))-143/341*100)<.01
            before=len(reads)
            page.get_by_role('button', name='容量', exact=True).click()
            page.get_by_role('button', name='组数', exact=True).click()
            page.get_by_role('button', name='统计说明', exact=True).click()
            dialog = page.get_by_role('dialog', name='统计说明')
            expect(dialog).to_contain_text('按每组完成日统计')
            assert page.locator('#root').evaluate('e=>e.inert')
            page.keyboard.press('Escape')
            expect(dialog).not_to_be_visible()
            expect(page.get_by_role('button', name='统计说明')).to_be_focused()
            assert len(reads)==before
            # 截图恢复到初始阅读位置；不通过点击非交互标题清除键盘焦点。
            page.evaluate('document.activeElement.blur(); scrollTo(0,0)')
            if width >= 1024:
                heading = page.get_by_role('heading',name='统计',exact=True).bounding_box()
                navigation = page.get_by_role('navigation',name='主导航').bounding_box()
                assert heading['y']>=navigation['y']+navigation['height']+16, (theme,width,'header under navigation')
            page.screenshot(path=str(OUT/f'overview-{theme}-{width}.png'), full_page=True)

    # 同一页面变宽/变窄仅重排布局，不重挂读取；周视图与长范围翻页也没有额外通信。
    before=len(reads)
    page.set_viewport_size({'width':390,'height':844})
    expect(page.locator('.stats-metric')).to_have_count(4)
    assert len(reads)==before
    page.get_by_role('button',name='7天',exact=True).click()
    expect(page.locator('.stats-calendar.is-week')).to_be_visible()
    expect(page.locator('.stats-calendar-cell:not(:disabled)')).to_have_count(7)
    expect(page.locator('.stats-calendar-cell[aria-current="date"]')).to_have_count(1)
    page.screenshot(path=str(OUT/'overview-paper-week-390.png'), full_page=True)
    page.get_by_role('button',name='90天',exact=True).click()
    expect(page.locator('.stats-calendar.is-heatmap')).to_be_visible()
    before=len(reads)
    page.get_by_role('button',name='更早的训练日历').click()
    page.get_by_role('button',name='更新的训练日历').click()
    assert len(reads)==before
    assert page.locator('.stats-calendar-cell:not(:disabled)').evaluate_all('items=>items.every(e=>e.getBoundingClientRect().width>=24)')
    page.screenshot(path=str(OUT/'overview-paper-heatmap-390.png'), full_page=True)
    page.get_by_role('button',name='30天',exact=True).click()
    expect(page.locator('.stats-calendar:not(.is-heatmap)')).to_be_visible()
    page.get_by_role('button',name=date+' · 15 组',exact=True).click()
    expect(page).to_have_url(BASE+'/history?date='+date)
    page.goto(BASE+'/stats',wait_until='networkidle')
    page.get_by_role('button', name='动作纪录', exact=True).click()
    expect(page.get_by_text('还没有动作纪录', exact=True)).to_be_visible()
    assert reads.count('/api/statistics/records')==1

    def records(route):
        reads.append('/api/statistics/records')
        stamp = today.astimezone().isoformat()
        route.fulfill(json=dict(records=[dict(exercise=dict(id=exercise_id,name=name,category=category),
            maxRecordedWeight=dict(weight=weight,reps=reps,workoutId=1,startedAt=stamp))
            for exercise_id,name,category,weight,reps in [(7,'深蹲','腿',110,3),(6,'侧平举','肩',5,8)]],nextCursor=None))

    page.route('**/api/statistics/records?*', records)
    page.set_viewport_size({'width':834,'height':1194})
    page.goto(BASE+'/stats',wait_until='networkidle')
    page.get_by_role('button',name='动作纪录',exact=True).click()
    expect(page.get_by_role('button',name='查看深蹲纪录来源',exact=True)).to_be_visible()
    record_items = page.locator('.stats-record-grid > div').all()
    assert len(record_items)==2 and abs(record_items[0].bounding_box()['y']-record_items[1].bounding_box()['y'])<1
    page.screenshot(path=str(OUT/'overview-paper-records-834.png'),full_page=True)
    page.get_by_role('button',name='查看深蹲动作趋势',exact=True).click()
    expect(page.get_by_role('img')).to_be_visible()
    before=len(reads)
    page.set_viewport_size({'width':1024,'height':768})
    expect(page.get_by_role('img')).to_be_visible()
    assert len(reads)==before
    page.evaluate('scrollTo(0,0)')
    page.screenshot(path=str(OUT/'exercise-trend-paper-1024.png'),full_page=True)
    page.goto(BASE + '/exercises', wait_until='networkidle')
    assert page.get_by_role('heading',name='动作库',exact=True).bounding_box()['y']>=80
    before=len(reads)
    page.get_by_role('button', name='器械筛选：全部', exact=True).click()
    page.get_by_role('dialog', name='选择器械').get_by_role('button', name='哑铃', exact=True).click()
    page.get_by_role('button', name=re.compile(r'肩.*1 个动作')).click()
    expect(page.get_by_text('侧平举', exact=False).first).to_be_visible()
    expect(page.get_by_text('器械卷腹', exact=True)).to_have_count(0)
    assert len(reads)==before
    page.goto(BASE + '/today', wait_until='networkidle')
    assert page.get_by_role('heading',name='今天',exact=True).bounding_box()['y']>=80
    page.get_by_role('button', name='添加动作', exact=True).click()
    picker=page.get_by_role('dialog', name='选择动作')
    expect(picker.get_by_role('button', name='有训练记录', exact=True)).to_have_attribute('aria-pressed','true')
    before=len(reads)
    picker.get_by_role('button', name='器械筛选：全部', exact=True).click()
    page.get_by_role('dialog', name='选择器械').get_by_role('button', name='绳索', exact=True).click()
    expect(picker).to_be_visible()
    picker.get_by_label('搜索动作').fill('臂屈伸')
    expect(picker.get_by_role('button', name='过顶绳索臂屈伸', exact=False)).to_be_visible()
    assert len(reads)==before
    page.screenshot(path=str(OUT/'equipment-picker-390.png'), full_page=True)
    assert not writes, writes
    print('PASS: 3 themes x 320/390/768/834/1024/1280, phone/tablet layouts, date coverage/navigation, true category shares, zero-read resize/info/metric/calendar paging, accessible info sheet, lazy records, unchanged equipment picker; fixture APIs only')


if __name__=='__main__':
    run(check, production=True)
