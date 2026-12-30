"""当前批次提交恢复：页面关闭、响应丢失、草稿与同值新组；全部回环fixture。"""
import os
from playwright.sync_api import expect
from design_e2e import BASE, run, sync_now

def check(*, page, workouts, writes, state, held_sync, **_):
    page.goto(BASE+'/today',wait_until='networkidle')
    card=page.locator('#exercise-entry-6')
    before=len(workouts[0]['exercises'][5]['sets'])
    card.get_by_label('重量',exact=True).fill('84')
    card.get_by_label('次数',exact=True).fill('8')
    card.get_by_role('button',name='完成本组：侧平举',exact=True).click()
    expect(card.get_by_role('button',name=f'修改第{before+1}组',exact=True)).to_be_visible()
    assert not writes
    card.get_by_label('重量',exact=True).fill('82.5')
    card.get_by_label('次数',exact=True).fill('9')
    page.wait_for_function("JSON.parse(localStorage.getItem('js_training_state_v2:90001')).drafts['1:6']?.weight==='82.5'")
    state['hold_sync']=True
    sync_now(page)
    for _ in range(60):
        if held_sync: break
        page.wait_for_timeout(100)
    assert len(held_sync)==1
    key=held_sync[0][0].request.headers['x-operation-id']
    # fixture已提交，客户端未收到响应；关闭页面使原请求丢失。
    assert len(workouts[0]['exercises'][5]['sets'])==before+1
    held_sync.pop()[0].abort('failed')
    expect(page.get_by_role('button',name='同步状态：1 项待同步，将自动重试',exact=True)).to_be_visible()
    context=page.context
    retry_keys=[]
    context.on('request',lambda request: retry_keys.append(request.headers.get('x-operation-id')) if request.method=='POST' and request.url.endswith('/api/workouts/sync') else None)
    page.close()
    state['hold_sync']=False
    restored=context.new_page()
    restored.goto(BASE+'/today',wait_until='networkidle')
    card=restored.locator('#exercise-entry-6')
    expect(card.get_by_label('重量',exact=True)).to_have_value('82.5')
    expect(card.get_by_label('次数',exact=True)).to_have_value('9')
    # 已尝试批次在重开后主动核对，不等待普通新记录的15分钟窗口。
    expect(restored.get_by_role('button',name='同步状态：已同步',exact=True)).to_be_visible(timeout=10000)
    sync_writes=[row for row in writes if row[1]=='/api/workouts/sync']
    assert len(sync_writes)==2 and len(workouts[0]['exercises'][5]['sets'])==before+1
    assert retry_keys and retry_keys[0]==key
    # 客户端重试保留原批次，而不是重复创建相同组。
    assert sync_writes[0][2]==sync_writes[1][2]
    saved=restored.evaluate("JSON.parse(localStorage.getItem('js_training_offline_v1:90001'))")
    assert saved['batch'] is None and not saved['operations']
    card.get_by_label('重量',exact=True).fill('84')
    card.get_by_label('次数',exact=True).fill('8')
    card.get_by_role('button',name='完成本组：侧平举',exact=True).click()
    sync_now(restored)
    expect(restored.get_by_role('button',name='同步状态：已同步',exact=True)).to_be_visible(timeout=10000)
    assert len(workouts[0]['exercises'][5]['sets'])==before+2
    assert writes[-1][2]!=sync_writes[0][2]
    print('PASS: closed-page draft restored, committed/lost batch retried immutably without duplicates, identical next set is a new operation',key)

if __name__=='__main__':
    os.environ['DESIGN_SYNC_COMMIT_FIRST']='1'
    run(check,production=True)
