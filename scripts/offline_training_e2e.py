"""弱网训练回归：所有 API 拦截，仅使用隔离 preview/本机 fixture。"""
import re
from copy import deepcopy
from datetime import datetime
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import expect
from design_e2e import BASE, OUT, SYNC_STATUS, expect_synced, run, sync_now, wait_syncing


def checks(page, workouts, exercises, writes, reads, **_):
    context = page.context
    sync_calls, receipts, held, closed = [], {}, [], set()
    fixture = {'offline': True, 'hold': False, 'lose': False, 'block': False, 'serial': 4000}

    def batch(route):
        request = route.request
        assert urlparse(request.url).hostname == '127.0.0.1'
        if request.method != 'POST':
            route.fallback(); return
        key = request.headers['x-operation-id']
        operations = request.post_data_json['operations']
        sync_calls.append((key, deepcopy(operations)))
        if key in closed or fixture['block']:
            route.fulfill(status=409,json={'message':'原训练已结束，请核对待同步记录'}); return
        if fixture['offline']:
            route.abort('internetdisconnected'); return
        if key in receipts:
            route.fulfill(json=receipts[key]); return
        ids, touched = {}, set()
        def ref(value): return ids.get(str(value), value)
        for op in operations:
            kind = op['kind']
            if 'localId' in op:
                fixture['serial'] += 1; ids[str(op['localId'])] = fixture['serial']
            if kind == 'workout':
                w = dict(id=ref(op['localId']),startedAt=op['startedAt'],finishedAt=None,exercises=[])
                workouts.append(w); touched.add(w['id'])
            elif kind == 'exercise':
                w = next(w for w in workouts if w['id']==ref(op['workoutId']))
                ex = next(e for e in exercises if e['id']==op['exerciseId'])
                w['exercises'].append(dict(id=ref(op['localId']),workoutId=w['id'],exerciseId=ex['id'],exercise=ex,order=len(w['exercises'])+1,sets=[])); touched.add(w['id'])
            elif kind == 'set':
                w = next(w for w in workouts if any(e['id']==ref(op['entryId']) for e in w['exercises']))
                e = next(e for e in w['exercises'] if e['id']==ref(op['entryId']))
                e['sets'].append(dict(id=ref(op['localId']),workoutExerciseId=e['id'],weight=op['weight'],reps=op['reps'],completedAt=op['completedAt'],setNumber=len(e['sets'])+1)); touched.add(w['id'])
            else:
                w = next(w for w in workouts if w['id']==ref(op['workoutId'])); w['finishedAt']=op['finishedAt']; touched.add(w['id'])
        result = dict(ids=ids,workouts=deepcopy([w for w in workouts if w['id'] in touched]))
        receipts[key] = result
        if fixture['lose']:
            fixture['lose']=False; route.abort('failed'); return
        if fixture['hold']:
            held.append((route,result)); return
        route.fulfill(json=result)

    def resolve_batch(route):
        request=route.request
        assert urlparse(request.url).hostname=='127.0.0.1'
        key=urlparse(request.url).path.split('/')[-2]
        if key in receipts: route.fulfill(json={'status':'saved','result':receipts[key]}); return
        closed.add(key); route.fulfill(json={'status':'closed'})
    context.route('**/api/workouts/sync', batch)
    context.route('**/api/workouts/sync/*/resolve', resolve_batch)
    previous_ids = []
    def observe_previous(request):
        url = urlparse(request.url)
        if url.path == '/api/workout-exercises/previous-batch':
            previous_ids.extend(int(i) for i in parse_qs(url.query)['ids'][0].split(','))
    page.on('request', observe_previous)
    page.goto(BASE+'/today',wait_until='networkidle')
    expect(page.get_by_role('button',name='折叠动作侧平举',exact=True)).to_be_visible()
    expect(page.get_by_text('最后一组',exact=False)).to_have_count(0)
    expect(page.get_by_text('已结束 ·',exact=False)).to_have_count(0)

    def add_squat():
        page.get_by_role('button',name='添加动作',exact=True).click()
        dialog=page.get_by_role('dialog',name='选择动作',exact=True)
        dialog.get_by_role('button',name='全部动作',exact=True).click()
        dialog.get_by_label('搜索动作',exact=True).fill('深蹲')
        dialog.get_by_role('button',name='深蹲',exact=False).click()
        expect(page.get_by_role('button',name='折叠动作深蹲',exact=True).last).to_be_visible(timeout=2000)
        return page.locator('article').filter(has=page.get_by_role('button',name='折叠动作深蹲',exact=True)).last

    # 真实断网（navigator.onLine=false）：本机新增动作、连续记组并离线改错，不形成同步批次。
    context.set_offline(True)
    card=add_squat()
    for reps in [10,9,8]:
        card.get_by_label('重量',exact=True).fill('80'); card.get_by_label('次数',exact=True).fill(str(reps))
        card.get_by_role('button',name='完成本组：深蹲',exact=True).click()
        expect(card.get_by_role('button',name='完成本组：深蹲',exact=True)).to_be_enabled(timeout=2000)
    try:
        expect(card.locator('li')).to_have_count(3)
    except Exception:
        print('UI:',page.locator('body').inner_text(),flush=True)
        print('Offline state:',page.evaluate("localStorage.getItem('js_training_offline_v1:90001')"),flush=True)
        raise
    expect(page.get_by_role('region',name='休息计时')).to_be_visible()
    expect(page.locator(SYNC_STATUS)).to_have_attribute('aria-label',re.compile('项待同步'),timeout=6000)
    # 离线改错：未同步的组直接改写本机队列，联网后只同步改后的值。
    card.get_by_role('button',name='修改第3组',exact=True).click()
    sheet=page.get_by_role('dialog',name='深蹲 · 第 3 组',exact=True)
    sheet.get_by_label('修改重量',exact=True).fill('82.5')
    sheet.get_by_role('button',name='保存修改',exact=True).click()
    expect(sheet).to_have_count(0)
    expect(card.get_by_role('button',name='修改第3组',exact=True)).to_contain_text('82.5')
    assert not sync_calls, sync_calls
    # 恢复网络但服务器仍不可达：同步失败也不影响本机记录。
    context.set_offline(False)
    assert previous_ids and all(i > 0 for i in previous_ids),previous_ids
    # 网页重开且服务端尚未收到动作，本机记录完整恢复。
    page.reload(wait_until='networkidle')
    card=page.locator('article').filter(has=page.get_by_role('button',name='折叠动作深蹲',exact=True)).last
    expect(card.locator('li')).to_have_count(3)
    page.screenshot(path=str(OUT/'offline-training-390.png'),full_page=True)
    fixture['offline']=False; fixture['hold']=True
    sync_now(page)
    wait_syncing(page)
    for _ in range(60):
        if held: break
        page.wait_for_timeout(100)
    assert len(held)==1,len(held)
    card.get_by_label('次数',exact=True).fill('7'); card.get_by_role('button',name='完成本组：深蹲',exact=True).click()
    expect(card.locator('li')).to_have_count(4)
    fixture['hold']=False
    for route,result in held: route.fulfill(json=result)
    held.clear()
    expect_synced(page)
    assert len([e for w in workouts for e in w['exercises'] if e['exerciseId']==7])==1
    assert [s['reps'] for w in workouts for e in w['exercises'] if e['exerciseId']==7 for s in e['sets']]==[10,9,8,7]
    assert [s['weight'] for w in workouts for e in w['exercises'] if e['exerciseId']==7 for s in e['sets']][2]==82.5
    # 成功响应丢失，服务器实际已写：再次同步必须复用原批次，不能重复一组。
    fixture['lose']=True
    card=page.locator('article').filter(has=page.get_by_role('button',name='折叠动作深蹲',exact=True)).last
    card.get_by_label('次数',exact=True).fill('6'); card.get_by_role('button',name='完成本组：深蹲',exact=True).click()
    sync_now(page)
    expect(page.locator(SYNC_STATUS)).to_have_attribute('aria-label',re.compile('将自动重试'),timeout=6000)
    first=sync_calls[-1]
    sync_now(page)
    expect_synced(page)
    assert sync_calls[-1]==first
    assert [s['reps'] for w in workouts for e in w['exercises'] if e['exerciseId']==7 for s in e['sets']]==[10,9,8,7,6]
    # 永久冲突处理：只重建未保存的一组，已确认的五组不重复复制。
    fixture['block']=True
    next(w for w in workouts if any(e['exerciseId']==7 for e in w['exercises']))['finishedAt']=datetime.now().astimezone().isoformat()
    card.get_by_label('次数',exact=True).fill('5'); card.get_by_role('button',name='完成本组：深蹲',exact=True).click()
    sync_now(page)
    expect(page.locator(SYNC_STATUS)).to_have_attribute('aria-label',re.compile('需要处理'),timeout=6000)
    failed_key,failed_ops=sync_calls[-1]
    page.locator(SYNC_STATUS).click()
    page.get_by_role('dialog',name='同步状态',exact=True).get_by_role('button',name='处理记录',exact=True).click()
    dialog=page.get_by_role('dialog',name='核对待同步记录',exact=True)
    dialog.get_by_role('button',name='读取待同步内容',exact=True).click()
    expect(dialog.get_by_text('1 组待同步记录',exact=True)).to_be_visible()
    fixture['block']=False
    dialog.get_by_role('button',name='另存新训练',exact=True).click()
    expect(dialog).to_have_count(0,timeout=6000)
    expect_synced(page)
    assert [s['reps'] for w in workouts for e in w['exercises'] if e['exerciseId']==7 for s in e['sets']]==[10,9,8,7,6,5]
    # fetch 仍由浏览器 fixture 拦截，绝不通过 APIRequestContext 访问真实服务器。
    result=page.evaluate('''async data => {const r=await fetch('/api/workouts/sync',{method:'POST',headers:{'content-type':'application/json','x-operation-id':data.key,'x-operation-created-at':String(Date.now())},body:JSON.stringify({operations:data.ops})});return r.status}''',{'key':failed_key,'ops':failed_ops})
    assert result==409
    assert all(i > 0 for i in previous_ids),previous_ids
    page.screenshot(path=str(OUT/'optimized-recovery-390.png'),full_page=True)
    print('PASS: real offline add + multiple sets + rest + local edit synced once; conflict recovery + no duplicates + late batch closed; reload recovery; in-flight continued input; immutable lost-response retry; no duplicated fixture rows')


if __name__ == '__main__':
    run(extra_checks=checks,production=True)
