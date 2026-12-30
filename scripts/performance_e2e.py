"""使用共用 fixture，在本地生产构建核对通信数量和缓存失效；无生产 API。"""
from collections import Counter
from datetime import date as calendar_date, timedelta
from playwright.sync_api import expect
from design_e2e import BASE, expect_synced, run, sync_now


def check(*, page, state, reads, writes, workouts, exercises, types, date, held, held_stats, held_sync, resume_sync, **_):
    def settle():
        page.wait_for_timeout(250)
        page.wait_for_load_state('networkidle')

    def measured(label, expected):
        actual=dict(Counter(reads))
        print(label, actual, flush=True)
        assert actual==expected, (label,actual,expected)
        reads.clear()

    def navigate(name):
        page.get_by_role('link',name=name,exact=True).click()
        if name=='统计':
            page.get_by_role('button',name='动作趋势',exact=True).click()
            expect(page.get_by_role('img')).to_be_visible()
        settle()

    page.goto(BASE+'/today',wait_until='networkidle')
    expect(page.get_by_role('button',name='折叠动作侧平举',exact=True)).to_be_visible()
    settle()
    measured('FIRST_TODAY', {'/api/workouts':1,'/api/exercises':1,'/api/statistics/trained-exercises':1,'/api/training-days/schedules':1,'/api/workout-exercises/previous-batch':1})
    navigate('历史')
    measured('FIRST_HISTORY',{'/api/workouts/history':1,'/api/training-days/schedules':1})
    navigate('训练')
    measured('RETURN_TODAY',{})
    navigate('统计')
    measured('FIRST_STATS',{'/api/statistics/overview':1,'/api/statistics/exercises/6':1})
    page.get_by_role('button',name='30天',exact=True).click(); settle()
    measured('NEW_STAT_RANGE',{'/api/statistics/exercises/6':1})
    page.get_by_role('button',name='90天',exact=True).click(); settle()
    measured('RETURN_STAT_RANGE',{})
    navigate('历史')
    # 日历每次挂载都核对排期，历史训练摘要继续复用。
    measured('RETURN_HISTORY',{'/api/training-days/schedules':1})
    page.locator('article').first.locator('button').first.click(); settle()
    measured('DETAIL_FROM_KNOWN_TRAINING',{})
    page.get_by_role('button',name='修改第1组',exact=True).first.click()
    page.get_by_role('button',name='保存修改',exact=True).click(); settle()
    measured('UNCHANGED_SET_READS',{}); assert not writes,writes
    page.get_by_role('button',name='修改第1组',exact=True).first.click()
    page.get_by_label('修改重量',exact=True).fill('9.5')
    page.get_by_role('button',name='保存修改',exact=True).click(); settle()
    measured('CHANGED_SET_READS',{})
    assert len(writes)==1 and writes[0][0]=='PUT',writes
    writes.clear()
    navigate('训练')
    measured('RETURN_AFTER_SET_EDIT',{})
    page.get_by_role('region',name='今日概览').locator('button[aria-expanded]').click()
    page.get_by_role('button',name='跳转到上斜推胸机',exact=True).click()
    expect(page.locator('#exercise-entry-1').get_by_role('button',name='修改第1组',exact=True)).to_contain_text('9.5')
    page.get_by_role('button',name='添加动作',exact=True).click()
    dialog=page.get_by_role('dialog',name='选择动作')
    dialog.get_by_role('button',name='全部动作',exact=True).click()
    dialog.get_by_label('搜索动作',exact=True).fill('深蹲')
    dialog.get_by_role('button',name='深蹲',exact=False).click(); settle()
    # 普通添加零通信；手动同步后编号映射不触发额外“上次”读取。
    measured('ADD_LOCAL_ONLY',{}); assert not writes,writes
    sync_now(page)
    expect_synced(page); settle()
    measured('SYNC_NO_PREVIOUS_REFETCH',{})
    assert len(writes)==1 and writes[0][1]=='/api/workouts/sync',writes
    writes.clear()
    navigate('我的'); reads.clear()
    page.get_by_role('link',name='组间休息',exact=False).click(); settle()
    measured('REST_FROM_SHARED_EXERCISES',{})
    page.get_by_role('button',name='保存默认',exact=True).click(); settle()
    assert not writes,writes
    page.get_by_role('link',name='训练',exact=True).click(); settle(); reads.clear()
    page.get_by_role('button',name='今日计划',exact=False).click(); settle()
    measured('TODAY_SNAPSHOT_ONLY',{'/api/training-days/schedules':1})
    today=page.get_by_role('dialog',name='今日计划',exact=True)
    expect(today.get_by_role('button',name='更换日类型')).to_have_count(0)
    original_plan=types[0]['plan']
    expect(today.get_by_text(original_plan,exact=True)).to_be_visible()
    today.get_by_role('button',name='关闭',exact=True).click()
    assert not writes,writes
    navigate('我的')
    page.get_by_role('link',name='训练计划',exact=False).click(); settle()
    measured('LAZY_DAY_TYPES',{'/api/training-days/types':1})
    page.get_by_role('button',name='编辑',exact=True).first.click()
    page.get_by_role('button',name='保存日类型',exact=True).click(); settle()
    assert not writes,writes
    page.get_by_role('button',name='编辑',exact=True).first.click()
    page.get_by_label('计划说明',exact=True).fill('更新后的默认计划')
    page.get_by_role('button',name='保存日类型',exact=True).click(); settle()
    assert len(writes)==1 and writes[0][0]=='PATCH',writes
    measured('DAY_TYPE_RESPONSE_REUSED',{})
    writes.clear()
    navigate('历史')
    tomorrow=(calendar_date.fromisoformat(date)+timedelta(days=1)).isoformat()
    if tomorrow[:7]!=date[:7]: page.get_by_role('button',name='下个月',exact=True).click()
    page.locator(f'button[aria-label^="{tomorrow}"]').click()
    page.locator('summary').filter(has_text='当天计划').click()
    page.get_by_role('button',name='练胸日',exact=True).click(); settle()
    assert len(writes)==1 and writes[0][:2]==('PUT','/api/training-days/schedules/'+tomorrow),writes
    expect(page.get_by_text('更新后的默认计划',exact=True)).to_be_visible()
    navigate('训练')
    page.get_by_role('button',name='今日计划',exact=False).click(); settle()
    expect(today.get_by_text(original_plan,exact=True)).to_be_visible()
    today.get_by_role('button',name='关闭',exact=True).click()
    writes.clear()
    # 独立浏览器会话使读缓存为空；失败后在线恢复立即重试，不等待一小时。
    state['fail_workouts']=True
    page.reload(wait_until='networkidle'); settle()
    expect(page.get_by_role('alert').first).to_contain_text('模拟网络读取失败')
    reads.clear(); state['fail_workouts']=False
    page.evaluate("window.dispatchEvent(new Event('online'))"); settle()
    assert reads.count('/api/workouts')==1,reads
    expect(page.get_by_role('alert')).to_have_count(0)
    assert not writes,writes
    # 离开训练页时同步批次仍在途：批次确认使统计读取失效，统计页自动重读，而非停在旧视图。
    reads.clear(); state['hold_sync']=True; state['hold_stats']=True
    page.get_by_role('region',name='今日概览').locator('button[aria-expanded="false"]').click()
    page.get_by_role('button',name='跳转到侧平举',exact=True).click()
    card=page.locator('#exercise-entry-6')
    card.get_by_label('重量',exact=True).fill('5'); card.get_by_label('次数',exact=True).fill('8')
    card.get_by_role('button',name='完成本组：侧平举',exact=True).click()
    sync_now(page)
    page.get_by_role('link',name='统计',exact=True).click()
    page.get_by_role('button',name='动作趋势',exact=True).click()
    for _ in range(50):
        if held_sync and held_stats: break
        page.wait_for_timeout(100)
    assert len(held_sync)==1 and len(held_stats)==1,(len(held_sync),len(held_stats))
    state['hold_stats']=False; state['hold_sync']=False
    pending_route,_=held_sync.pop(); resume_sync(pending_route)
    expect(page.get_by_role('img')).to_be_visible(); settle()
    assert reads.count('/api/statistics/exercises/6')==2,reads
    assert len(writes)==1 and writes[0][1]=='/api/workouts/sync',writes
    # 被取消的旧响应不再参与页面展示。
    old_route,old_data=held_stats.pop()
    try: old_route.fulfill(json=old_data)
    except Exception: pass
    print('PASS: shared cache, write response merge, unchanged zero-write, per-entry previous batch, day snapshot reapply and read failure recovery; fixture APIs only',flush=True)


if __name__=='__main__':
    run(check,production=True)
