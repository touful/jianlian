"""移动端三批体验回归：只启动带身份标识的本地 Vite，所有 API 在浏览器内模拟。
运行：已确认绝对路径的 Python 3.12 + 本文件；不连接数据库或生产。
DESIGN_SYNC_COMMIT_FIRST=1：额外复现服务端已提交但响应挂起时，切页读取与本机待同步组的合并风险。
"""
import os
import secrets
import shutil
import subprocess
import tempfile
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse, parse_qsl

from playwright.sync_api import sync_playwright, expect
from e2e_guard import child_options, ensure_ports_free, stop_tree, wait_owned

ROOT = Path(__file__).resolve().parents[1]
NODE = os.environ.get('TEST_NODE') or shutil.which('node')
if not NODE:
    raise SystemExit('请设置 TEST_NODE 或将 Node 24 放入 PATH')
BASE = 'http://127.0.0.1:5175'
OUT = Path(tempfile.gettempdir()) / 'fitness-mobile-ux-after'
SYNC_STATUS = 'button[aria-label^="同步状态"]'


def expect_synced(page, timeout=6000):
    expect(page.get_by_role('button', name='同步状态：已同步', exact=True)).to_be_visible(timeout=timeout)


def sync_now(page):
    """页头同步状态 → 立即同步 → 关闭面板，同步在后台继续。"""
    page.locator(SYNC_STATUS).click()
    sheet = page.get_by_role('dialog', name='同步状态', exact=True)
    sheet.get_by_role('button', name='立即同步', exact=True).click()
    sheet.get_by_role('button', name='关闭', exact=True).click()


def wait_syncing(page):
    page.wait_for_function("document.querySelector('button[aria-label^=\"同步状态\"]')?.getAttribute('aria-label').includes('正在同步')")


def run(extra_checks=None, production=False):
    OUT.mkdir(exist_ok=True)
    ensure_ports_free([5175])
    run_id = secrets.token_hex(32)
    env = dict(os.environ, BROWSING_TEST_RUN_ID=run_id, TEST_WEB_PORT='5175', VITE_API_BASE_URL=BASE)
    if production:
        env['BROWSING_TEST_DIST']='1'
    with tempfile.TemporaryFile() as log:
        server = subprocess.Popen([NODE, str(ROOT / 'scripts/browsing-web-server.mjs')], cwd=ROOT / 'apps/web', env=env, stdout=log, stderr=log,
                                  **child_options())
        try:
            wait_owned(BASE, run_id, [server])
            check_ui(extra_checks)
        finally:
            stop_tree(server)


def check_ui(extra_checks=None):
    now = datetime.now(timezone(timedelta(hours=8)))
    date = now.strftime('%Y-%m-%d')
    # 截止时间检查不能依赖运行在下午；固定当日本地零点，始终早于当前记录时间。
    stamp = now.replace(hour=0, minute=0, second=0, microsecond=0).isoformat(timespec='milliseconds')
    specs = [('上斜推胸机', '胸', [(5,10),(10,9),(10,9),(10,8),(5,8)]),
             ('过顶绳索臂屈伸', '肱三头', [(20,8),(30,5),(25,7),(20,8)]),
             ('器械卷腹', '核心', [(55,8),(60,8),(60,8),(50,9)]),
             ('上斜卧推', '胸', [(30,8),(30,8),(30,7),(30,7),(30,9)]),
             ('器械弯举', '肱二头', [(30,8),(35,6),(30,6)]),
             ('侧平举', '肩', [(5,8),(5,8),(5,8)])]
    exercises = [dict(id=i, name=name, category=category, equipment=["固定器械","绳索","固定器械","杠铃","固定器械","哑铃"][i-1], isSystem=True, restSeconds=None, createdAt=stamp, updatedAt=stamp)
                 for i,(name,category,_) in enumerate(specs,1)]
    exercises.append(dict(id=7,name='深蹲',category='腿',equipment='杠铃',isSystem=True,restSeconds=None,createdAt=stamp,updatedAt=stamp))
    profile = dict(loadType='external',trainingPurpose='resistance',weightConvention='total')
    for exercise in exercises:
        exercise.update(profile, recordMode='reps')
    entries = [dict(id=i,workoutId=1,exerciseId=i,order=i,exercise=exercises[i-1],
                    sets=[dict(id=i*100+j,workoutExerciseId=i,weight=w,reps=r,setNumber=j,completedAt=stamp,recordType='reps',**profile) for j,(w,r) in enumerate(specs[i-1][2],1)]) for i in range(1,7)]
    workouts = [dict(id=1,startedAt=stamp,finishedAt=None,exercises=entries)]
    types = [dict(id=1,name='练胸日',kind='training',color='#eab308',plan='上斜推胸机：5 组\n侧平举：3 组',notes='保持动作稳定',isActive=True,createdAt=stamp,updatedAt=stamp)]
    schedules = [dict(id=1,date=date,dayTypeId=1,typeName='练胸日',**{k:types[0][k] for k in ['kind','color','plan','notes','createdAt','updatedAt']})]
    errors, unexpected, writes, reads = [], [], [], []
    state = {'fail_set':False, 'fail_edit':False, 'hold_set':False, 'stat_links':'single', 'fail_workouts':False}
    held = []
    receipts = {}
    sync_receipts = {}
    held_sync = []
    held_stats = []
    serial = 1000

    def api(route, *, resumed=False):
        nonlocal serial
        request = route.request
        parsed = urlparse(request.url)
        path = parsed.path
        if parsed.hostname != '127.0.0.1':
            unexpected.append(request.url); route.abort(); return
        if not path.startswith('/api/'):
            route.continue_(); return
        if request.method == 'GET':
            reads.append(path)
        if path == '/api/auth/refresh' and request.method == 'POST':
            route.fulfill(json={'accessToken':'fixture-token','user':dict(id=90001,username='ui_preview',email=None,defaultRestSeconds=90,createdAt=stamp)}); return
        if request.method != 'GET':
            body = request.post_data_json
            if not resumed:
                writes.append((request.method,path,body))
            if path == '/api/auth/me' and request.method == 'PATCH':
                route.fulfill(json={'user':dict(id=90001,username='ui_preview',email=None,defaultRestSeconds=body['defaultRestSeconds'],createdAt=stamp)}); return
            if path.startswith('/api/training-days/types/') and request.method == 'PATCH':
                item=next(t for t in types if t['id']==int(path.split('/')[-1]))
                item.update(body); route.fulfill(json={'type':item}); return
            if path.startswith('/api/training-days/schedules/') and request.method == 'PUT':
                item=next(t for t in types if t['id']==body['dayTypeId'])
                assigned=dict(id=1,date=path.split('/')[-1],dayTypeId=item['id'],typeName=item['name'],**{k:item[k] for k in ['kind','color','plan','notes','createdAt','updatedAt']})
                schedules[:]=[s for s in schedules if s['date']!=assigned['date']]+[assigned]; route.fulfill(json={'schedule':assigned}); return
            if path == '/api/workouts/sync' and request.method == 'POST':
                key = request.headers['x-operation-id']
                if state.get('offline_sync'):
                    route.abort('internetdisconnected'); return
                if key in sync_receipts:
                    route.fulfill(json=sync_receipts[key]); return
                # 默认模拟请求尚未执行；可单独复现已提交但响应未达时的切页合并风险。
                commit_first = os.environ.get('DESIGN_SYNC_COMMIT_FIRST') == '1'
                if state.get('hold_sync') and not commit_first:
                    held_sync.append((route,body)); return
                ids, touched = {}, set()
                def ref(value): return ids.get(str(value), value)
                for op in body['operations']:
                    kind = op['kind']
                    if 'localId' in op:
                        serial += 1; ids[str(op['localId'])] = serial
                    if kind == 'workout':
                        w = dict(id=ref(op['localId']),startedAt=op['startedAt'],finishedAt=None,exercises=[])
                        workouts.append(w); touched.add(w['id'])
                    elif kind == 'exercise':
                        w = next(w for w in workouts if w['id']==ref(op['workoutId']))
                        ex = next(e for e in exercises if e['id']==op['exerciseId'])
                        w['exercises'].append(dict(id=ref(op['localId']),workoutId=w['id'],exerciseId=ex['id'],exercise=ex,order=len(w['exercises'])+1,sets=[])); touched.add(w['id'])
                    elif kind == 'set':
                        w = next(w for w in workouts if any(e['id']==ref(op['entryId']) for e in w['exercises']))
                        entry = next(e for e in w['exercises'] if e['id']==ref(op['entryId']))
                        fields = {k:v for k,v in op.items() if k not in ('kind','localId','entryId','supplement')}
                        entry['sets'].append(dict(id=ref(op['localId']),workoutExerciseId=entry['id'],setNumber=len(entry['sets'])+1,**fields)); touched.add(w['id'])
                    elif kind == 'finish':
                        w = next(w for w in workouts if w['id']==ref(op['workoutId']))
                        w['finishedAt']=op['finishedAt']; touched.add(w['id'])
                    else:
                        raise AssertionError(f'Unexpected sync operation: {kind}')
                result = dict(ids=ids,workouts=deepcopy([w for w in workouts if w['id'] in touched]))
                sync_receipts[key] = result
                if state.get('hold_sync') and commit_first:
                    held_sync.append((route,body)); return
                route.fulfill(json=result); return
            # 保留旧操作恢复 fixture；主流程训练写入只允许批次 sync。
            if path == '/api/workout-sets' and request.method == 'POST':
                assert request.headers.get('x-operation-id')
                if state['fail_set']:
                    route.fulfill(status=400,json={'message':'演示校验失败'}); return
                entry = next(e for w in workouts for e in w['exercises'] if e['id']==body['workoutExerciseId'])
                serial += 1
                row = dict(id=serial,**body,setNumber=len(entry['sets'])+1,completedAt=datetime.now().astimezone().isoformat())
                entry['sets'].append(row)
                receipts[request.headers.get('x-operation-id')] = dict(key=request.headers.get('x-operation-id'),setId=row['id'],entryId=entry['id'])
                if state['hold_set']:
                    held.append((route,row)); return
                route.fulfill(json={'set':row}); return
            if path.startswith('/api/workout-sets/') and request.method == 'PUT':
                if state['fail_edit']:
                    route.fulfill(status=400,json={'message':'演示修改失败'}); return
                row = next(s for w in workouts for e in w['exercises'] for s in e['sets'] if s['id']==int(path.split('/')[-1]))
                row.update(body); route.fulfill(json={'set':row}); return
            if path.endswith('/finish'):
                next(w for w in workouts if w['id']==int(path.split('/')[-2]))['finishedAt']=stamp
                route.fulfill(json={}); return
            if path == '/api/workouts':
                workout=dict(id=len(workouts)+1,startedAt=stamp,finishedAt=None,exercises=[])
                workouts.append(workout); route.fulfill(json={'workout':workout}); return
            if path == '/api/workout-exercises':
                w=next(w for w in workouts if w['id']==body['workoutId'])
                serial+=1
                entry=dict(id=serial,workoutId=w['id'],exerciseId=body['exerciseId'],order=len(w['exercises'])+1,exercise=exercises[body['exerciseId']-1],sets=[])
                w['exercises'].append(entry); route.fulfill(json={'workoutExercise':entry}); return
            if path.startswith('/api/exercises/') and request.method=='PUT':
                ex=next(e for e in exercises if e['id']==int(path.split('/')[-1]))
                ex.update(body); route.fulfill(json={'exercise':ex}); return
            unexpected.append(request.method+' '+path); route.fulfill(status=403,json={'message':'演示禁止此写入'}); return
        if path=='/api/auth/me': data={'user':dict(id=90001,username='ui_preview',email=None,defaultRestSeconds=90,createdAt=stamp)}
        elif path=='/api/exercises': data={'exercises':exercises}
        elif path=='/api/workout-sets/receipts': data={'receipts':[receipts[key] for key in dict(parse_qsl(urlparse(request.url).query)).get('ids','').split(',') if key in receipts]}
        elif path=='/api/workouts':
            if state['fail_workouts']:
                route.fulfill(status=503,json={'message':'模拟网络读取失败'}); return
            data={'workouts':workouts}
        elif path=='/api/workouts/history':
            summaries=[]
            for w in workouts:
                exs=w['exercises']
                summaries.append(dict(id=w['id'],startedAt=w['startedAt'],finishedAt=w['finishedAt'],exerciseNames=[e['exercise']['name'] for e in exs],categories=list(dict.fromkeys(e['exercise']['category'] for e in exs)),exerciseCount=len(exs),setCount=sum(len(e['sets']) for e in exs),
                    exerciseSummaries=[dict(id=e['id'],exerciseId=e['exerciseId'],name=e['exercise']['name'],setCount=len(e['sets']),maxWeight=max((s['weight'] for s in e['sets']),default=None),previousMaxAverage=70 if e['exerciseId']==3 else None) for e in exs]))
            data={'workouts':summaries,'latestStartedAt':stamp}
        elif path.startswith('/api/workouts/'):
            data={'workout':next(w for w in workouts if w['id']==int(path.split('/')[-1]))}
        elif path=='/api/training-days/types': data={'types':types}
        elif path=='/api/training-days/planning-context': data={'today':date,'editableFrom':(now+timedelta(days=1)).strftime('%Y-%m-%d'),'timeZone':'Asia/Shanghai'}
        elif path=='/api/training-days/schedules':
            params=dict(parse_qsl(parsed.query))
            data={'schedules':[s for s in schedules if params['from']<=s['date']<params['to']]}
        elif path=='/api/workout-exercises/previous-batch':
            data={'previousById':{str(i):dict(startedAt=stamp,sets=[dict(weight=40,reps=10)]*3) for i in [1,3,5]}}
        elif path=='/api/statistics/overview':
            params=dict(parse_qsl(parsed.query)); span=int(params.get('days','30'))
            count=sum(len(e['sets']) for w in workouts for e in w['exercises'])
            capacity=sum(s['weight']*s['reps'] for w in workouts for e in w['exercises'] for s in e['sets'])
            cats={}
            for w in workouts:
                for e in w['exercises']:
                    row=cats.setdefault(e['exercise']['category'],dict(category=e['exercise']['category'],setCount=0,volume=0))
                    row['setCount']+=len(e['sets']); row['volume']+=sum(s['weight']*s['reps'] for s in e['sets'])
            data=dict(fromDate=(now-timedelta(days=span-1)).strftime('%Y-%m-%d'),toDate=(now+timedelta(days=1)).strftime('%Y-%m-%d'),timeZone=params['timeZone'],
                      totals=dict(trainingDays=1 if count else 0,workoutCount=len([w for w in workouts if any(e['sets'] for e in w['exercises'])]),setCount=count,volume=capacity),
                      days=[dict(date=date,workoutCount=len(workouts),setCount=count,volume=capacity)] if count else [],categories=list(cats.values()))
        elif path=='/api/statistics/records': data=dict(records=[],nextCursor=None)
        elif path=='/api/statistics/trained-exercises': data={'exercises':[dict(exerciseId=i,lastCompletedAt=stamp,workoutCount=i) for i in [6,5,4,3,2,1]]}
        elif path.startswith('/api/statistics/exercises/'):
            data={'exercise':exercises[int(path.split('/')[-1])-1],'metric':{k:[dict(date=(now-timedelta(days=(5-i)*2)).strftime('%Y-%m-%d'),value=v) for i,v in enumerate(values)] for k,values in [('maxWeight',[30,35,40,37.5,42.5,45]),('maxReps',[8,10,10,8,12,10]),('volume',[900,1050,1200,1200,1350,1350])]}}
        else: unexpected.append(path); data={}
        if path.startswith('/api/statistics/exercises/'):
            linked=workouts if state['stat_links']=='multiple' else workouts[:1]
            for points in data['metric'].values():
                for point in points:
                    point['workouts']=[dict(id=w['id'],startedAt=w['startedAt']) for w in linked]
        if path.startswith('/api/statistics/exercises/') and state.get('hold_stats'):
            held_stats.append((route,data)); return
        route.fulfill(json=data)

    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        context=browser.new_context(viewport={'width':390,'height':844},service_workers='block',timezone_id='Asia/Hong_Kong')
        context.route('**/*',lambda route: api(route))
        page=context.new_page()
        page.on('pageerror',lambda e:errors.append(str(e)))

        def visit(path):
            page.goto(BASE+path,wait_until='networkidle')
            if path=='/stats': page.get_by_role('button',name='动作趋势',exact=True).click()
        def shot(name):
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),name
            page.screenshot(path=str(OUT/(name+'.png')),full_page=True)

        def record_card():
            return page.locator('#exercise-entry-6')
        def submit():
            return record_card().get_by_role('button',name='完成本组：侧平举',exact=True)
        def add_button():
            return page.get_by_role('button',name='添加动作',exact=True)
        def assert_uncovered(button):
            button.scroll_into_view_if_needed()
            assert button.evaluate('''e=>{const r=e.getBoundingClientRect();const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return hit===e||e.contains(hit)}''')

        if extra_checks is not None:
            try:
                extra_checks(page=page, state=state, reads=reads, writes=writes, workouts=workouts, exercises=exercises, types=types, date=date, held=held, held_stats=held_stats, held_sync=held_sync, resume_sync=lambda route: api(route, resumed=True))
                assert not errors,errors
                assert not unexpected,unexpected
            finally:
                browser.close()
            return

        for width in [320,360,390,768,1440]:
            page.set_viewport_size({'width':width,'height':844 if width<1000 else 900})
            visit('/today')
            expect(page.get_by_role('table')).to_have_count(0)
            expect(page.get_by_role('button',name='折叠动作侧平举',exact=True)).to_be_visible()
            weight=record_card().get_by_label('重量',exact=True)
            weight.fill('123.5')
            # 手机标签在上方，最窄屏单列；高频加减保持44×44命中区，数字完整可读。
            reps=record_card().get_by_label('次数',exact=True)
            reps.fill('999')
            for field in (weight,reps):
                sizes=field.evaluate('''e=>{
                  const r=e.getBoundingClientRect(), f=e.closest('.set-number-field'), fr=f.getBoundingClientRect(), s=getComputedStyle(e);
                  const c=document.createElement('canvas').getContext('2d'); c.font=`${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
                  const buttons=[...f.querySelectorAll('button')].map(b=>b.getBoundingClientRect());
                  return {width:r.width, text:c.measureText(e.value).width, buttons:buttons.length===2 && buttons.every(br=>br.left>=fr.left&&br.right<=fr.right&&br.height>=44&&br.width>=44)};
                }''')
                assert sizes['width']>=sizes['text'] and sizes['buttons'],(width,field,sizes)
            assert (abs(weight.bounding_box()['y']-reps.bounding_box()['y'])<1)==(width>=360),width
            reps.fill('8')
            overview=page.get_by_role('region',name='今日概览')
            expect(overview.get_by_role('table')).to_have_count(0)
            overview.locator('button[aria-expanded]').click()
            table=overview.get_by_role('table')
            expect(table).to_be_visible()
            expect(table.locator('tfoot')).to_have_count(0)
            expect(table.get_by_role('button',name='跳转到',exact=False)).to_have_count(6)
            assert table.evaluate('e=>e.scrollWidth<=e.clientWidth')
            expect(page.get_by_label('重量步长',exact=True)).to_have_count(0)
            contrast=submit().evaluate('''e=>{const s=getComputedStyle(e);const lum=c=>{const a=c.match(/[\\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return a[0]*.2126+a[1]*.7152+a[2]*.0722};const a=lum(s.color),b=lum(s.backgroundColor);return {ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05),font:s.fontSize}}''')
            assert contrast['ratio']>=4.5 and contrast['font']=='16px',contrast
            print(f'Primary button {width}px: {contrast}')
            overview.locator('button[aria-expanded]').click()
            expect(overview.get_by_role('table')).to_have_count(0)
            shot(f'today-{width}')
            if width==390:
                record_card().screenshot(path=str(OUT/'training-input-mobile.png'))
            weight.fill('5')
            visit('/history')
            card=page.locator('article').first
            expect(card).to_contain_text('最高 60 kg')
            expect(card.locator('button').first).not_to_contain_text('70')
            shot(f'history-{width}')
            visit('/stats')
            expect(page.get_by_label('图表指标')).to_be_visible()
            assert page.get_by_label('图表指标').bounding_box()['y'] < page.get_by_role('img').bounding_box()['y']
            shot(f'stats-{width}')

        page.set_viewport_size({'width':390,'height':844})
        visit('/today')
        # 允许用户折叠所有卡片，再从动作快捷导航定位。
        page.get_by_role('button',name='折叠动作侧平举',exact=True).click()
        expect(page.get_by_role('button',name='展开动作侧平举',exact=True)).to_be_visible()
        page.get_by_role('region',name='今日概览').locator('button[aria-expanded]').click()
        page.get_by_role('button',name='跳转到侧平举',exact=True).click()
        expect(record_card().get_by_label('重量',exact=True)).to_be_visible()
        weight=record_card().get_by_label('重量',exact=True)
        reps=record_card().get_by_label('次数',exact=True)
        weight.fill('17.5'); reps.fill('7')
        page.get_by_role('link',name='历史',exact=True).click()
        page.get_by_role('link',name='训练',exact=True).click()
        expect(record_card().get_by_label('重量',exact=True)).to_have_value('17.5')
        expect(record_card().get_by_label('次数',exact=True)).to_have_value('7')
        reads_before=len(reads)
        record_card().get_by_role('button',name='增加重量',exact=True).click()
        expect(record_card().get_by_label('重量',exact=True)).to_have_value('20')
        record_card().get_by_role('button',name='增加次数',exact=True).click()
        expect(record_card().get_by_label('次数',exact=True)).to_have_value('8')
        page.get_by_role('region',name='今日概览').locator('button[aria-expanded]').click()
        # 换动作自动收起，草稿不丢；每个动作独立步长，展开和加减不增加 API 请求。
        page.get_by_role('button',name='展开动作器械弯举',exact=True).click()
        expect(record_card().get_by_label('重量',exact=True)).to_have_count(0)
        curl=page.locator('#exercise-entry-5')
        curl.get_by_label('重量',exact=True).fill('30')
        curl.get_by_role('button',name='增加重量',exact=True).click()
        expect(curl.get_by_label('重量',exact=True)).to_have_value('35')
        page.get_by_role('button',name='跳转到侧平举',exact=True).click()
        expect(curl.get_by_label('重量',exact=True)).to_have_count(0)
        expect(record_card().get_by_label('重量',exact=True)).to_have_value('20')
        assert len(reads)==reads_before
        # 每次训练固定档位，即使输入暂时跨到另一个重量区间。
        weight=record_card().get_by_label('重量',exact=True)
        weight.fill('80')
        record_card().get_by_role('button',name='增加重量',exact=True).click()
        expect(weight).to_have_value('82.5')
        weight.fill('20')
        # 手机展开提供动作跳转和详情；收起真正只保留摘要。
        overview=page.get_by_role('region',name='今日概览')
        expect(overview.get_by_role('table')).to_be_visible()
        expect(overview.get_by_role('button',name='跳转到',exact=False)).to_have_count(6)
        overview.locator('button[aria-expanded]').click()
        expect(overview.get_by_role('table')).to_have_count(0)
        expect(overview.get_by_role('button',name='跳转到',exact=False)).to_have_count(0)
        page.get_by_role('button',name='更多操作：侧平举',exact=True).click()
        page.get_by_label('侧平举休息时长',exact=True).select_option('60')
        expect(page.get_by_label('侧平举休息时长',exact=True)).to_have_value('60')
        page.keyboard.press('Escape')
        expect(page.get_by_label('侧平举休息时长',exact=True)).to_have_count(0)
        # 网络失败不阻断本机保存，也不锁住下一组。
        state['offline_sync']=True
        submit().click()
        expect(record_card().get_by_role('button',name='修改第4组',exact=True)).to_be_visible()
        expect(record_card().get_by_label('重量',exact=True)).to_have_value('20')
        expect(submit()).to_be_enabled()
        expect(record_card().locator('li')).to_have_count(4)
        sync_now(page)  # 主动同步才进入网络失败路径，普通记组只保存在本机。
        expect(page.locator(SYNC_STATUS)).to_have_attribute('aria-label','同步状态：1 项待同步，将自动重试',timeout=6000)
        state['offline_sync']=False
        sync_now(page)
        expect_synced(page)
        expect(page.get_by_role('region',name='休息计时')).to_be_visible()
        assert_uncovered(add_button())
        page.get_by_role('button',name='展开休息设置',exact=True).click()
        assert_uncovered(add_button())
        page.screenshot(path=str(OUT/'timer-expanded-mobile.png'))
        page.get_by_role('button',name='暂停休息计时',exact=True).click()
        expect(page.get_by_text('休息已暂停',exact=True)).to_be_visible()
        page.get_by_role('button',name='继续休息计时',exact=True).click()
        page.get_by_role('button',name='跳过',exact=True).click()

        # 批次在途切页再返回仍可连续录入；下一组进入后续批次，不重复。
        state['hold_sync']=True
        before=len(entries[5]['sets'])
        submit().click()
        expect(record_card().locator('li')).to_have_count(before+1)
        sync_now(page)
        wait_syncing(page)
        for _ in range(100):
            if held_sync: break
            page.wait_for_timeout(50)
        assert len(held_sync)==1
        page.get_by_role('button',name='展开动作器械弯举',exact=True).click()
        page.get_by_role('button',name='展开动作侧平举',exact=True).click()
        expect(record_card().get_by_label('重量',exact=True)).to_be_enabled()
        page.get_by_role('link',name='历史',exact=True).click()
        page.get_by_role('link',name='训练',exact=True).click()
        expect(record_card().get_by_label('重量',exact=True)).to_be_enabled()
        record_card().get_by_label('次数',exact=True).fill('7')
        submit().click()
        expect(record_card().locator('li')).to_have_count(before+2)
        expect(submit()).to_be_enabled()
        assert len(held_sync)==1
        pending_route,_=held_sync.pop()
        state['hold_sync']=False
        # 请求在 fixture 执行前挂起；恢复时重新派发，不重复统计网络请求。
        api(pending_route, resumed=True)
        expect_synced(page)
        assert len(entries[5]['sets'])==before+2
        assert [s['reps'] for s in entries[5]['sets'][-2:]]==[8,7]
        assert not any(method=='POST' and path in ['/api/workout-sets','/api/workouts','/api/workout-exercises'] for method,path,_ in writes)
        page.get_by_role('button',name='跳过',exact=True).click()

        # 结束与补记明确区分，补记不启动计时，也不会新建训练。
        page.get_by_role('button',name='结束训练',exact=True).click()
        page.get_by_role('dialog').get_by_role('button',name='结束训练',exact=True).click()
        expect(page.get_by_role('button',name='添加动作开始新训练',exact=True)).to_be_visible()
        expect(record_card().get_by_label('重量',exact=True)).not_to_be_visible()
        if page.get_by_role('button',name='展开动作侧平举',exact=True).count():
            page.get_by_role('button',name='展开动作侧平举',exact=True).click()
        page.get_by_role('button',name='补记侧平举一组',exact=True).click()
        record_card().get_by_label('重量',exact=True).fill('6')
        record_card().get_by_label('次数',exact=True).fill('10')
        before=len(entries[5]['sets'])
        record_card().get_by_role('button',name='完成本组：侧平举',exact=True).click()
        expect(record_card().locator('li')).to_have_count(before+1)
        expect(page.get_by_role('region',name='休息计时')).to_have_count(0)
        expect_synced(page)
        assert len(workouts)==1 and len(entries[5]['sets'])==before+1
        supplement_ops=[op for method,path,body in writes if path=='/api/workouts/sync' for op in body['operations'] if op['kind']=='set' and op.get('supplement')]
        assert len(supplement_ops)==1 and supplement_ops[0]['weight']==6 and supplement_ops[0]['reps']==10, (supplement_ops, writes[-5:])

        # 新训练通过动作选择开始；搜索、最近动作与弹层背景隔离。
        page.get_by_role('button',name='添加动作开始新训练',exact=True).click()
        dialog=page.get_by_role('dialog',name='选择动作')
        expect(dialog.get_by_role('button',name='有训练记录',exact=True)).to_have_attribute('aria-pressed','true')
        assert page.locator('#root').evaluate('(e)=>e.inert')
        dialog.get_by_role('button',name='胸',exact=False).click()
        expect(dialog.get_by_role('button',name='卧推',exact=False).first).to_be_visible()
        expect(dialog.locator('.surface-card button').first).to_contain_text('上斜卧推')
        dialog.get_by_role('button',name='所有部位').click()
        dialog.get_by_role('button',name='全部动作',exact=True).click()
        dialog.get_by_label('搜索动作',exact=True).fill('深蹲')
        dialog.get_by_role('button',name='深蹲',exact=False).click()
        expect(page.get_by_role('button',name='折叠动作深蹲',exact=True)).to_be_visible()
        expect(page.locator('input:focus, textarea:focus')).to_have_count(0)
        sync_now(page)
        expect_synced(page)
        assert len(workouts)==2 and workouts[-1]['exercises'][0]['exerciseId']==7
        expect(record_card().get_by_label('重量',exact=True)).to_have_count(0)
        squat=page.locator(f"#exercise-entry-{workouts[-1]['exercises'][0]['id']}")
        expect(squat.get_by_label('重量',exact=True)).not_to_be_focused()
        squat.get_by_label('重量',exact=True).click()
        expect(squat.get_by_label('重量',exact=True)).to_be_focused()
        squat.get_by_label('重量',exact=True).fill('80')
        reads_before=len(reads)
        squat.get_by_role('button',name='增加重量',exact=True).click()
        expect(squat.get_by_label('重量',exact=True)).to_have_value('90')
        assert len(reads)==reads_before
        squat.screenshot(path=str(OUT/'single-row-squat-mobile.png'))

        # 历史编辑触控区、失败保留和图例；旧服务不能把此前均值展示成本次值。
        visit('/history/1')
        edit=page.get_by_role('button',name='修改第1组',exact=True).first
        box=edit.bounding_box(); assert box['height']>=44 and box['width']>=44
        edit.click()
        page.get_by_label('修改重量',exact=True).fill('9.5')
        state['fail_edit']=True
        page.get_by_role('button',name='保存修改',exact=True).click()
        expect(page.get_by_role('alert')).to_contain_text('演示修改失败')
        expect(page.get_by_label('修改重量',exact=True)).to_have_value('9.5')
        state['fail_edit']=False
        page.get_by_role('button',name='取消',exact=True).click()
        visit('/history')
        expect(page.get_by_label('日历图例').get_by_text('练胸日',exact=True)).to_be_visible()
        plan=page.locator('details').filter(has=page.get_by_text('当天计划 · 练胸日',exact=True))
        assert plan.locator('summary').evaluate('e=>getComputedStyle(e).listStyleType==="none"')
        plan.locator('summary').focus()
        page.keyboard.press('Enter')
        expect(plan).to_have_attribute('open','')
        page.get_by_role('button',name='列表',exact=True).click()
        visit('/stats')
        expect(page.get_by_role('button',name='查看 '+date+' 的训练记录',exact=True)).to_be_visible()
        expect(page.locator('button[aria-label^="查看 "]')).to_have_count(5)
        page.get_by_role('button',name='查看全部记录',exact=False).click()
        expect(page.locator('button[aria-label^="查看 "]')).to_have_count(6)
        page.get_by_role('button',name='单组次数',exact=True).click()
        expect(page.locator('button[aria-label^="查看 "]')).to_have_count(5)
        page.get_by_role('button',name='查看 '+date+' 的训练记录',exact=True).click()
        expect(page).to_have_url(BASE+'/history/1')
        page.get_by_role('button',name='统计',exact=True).click()
        expect(page).to_have_url(BASE+'/stats?view=exercise&exerciseId=6')
        state['stat_links']='multiple'
        visit('/stats')
        page.get_by_role('button',name='查看 '+date+' 的训练记录',exact=True).click()
        dialog=page.get_by_role('dialog',name='选择关联训练')
        expect(dialog).to_be_visible()
        expect(dialog.get_by_role('button',name='开始',exact=False)).to_have_count(2)
        dialog.get_by_role('button',name='开始',exact=False).first.click()
        expect(page).to_have_url(BASE+'/history/1')
        visit('/today')
        page.get_by_role('button',name='今日计划',exact=False).click()
        plan_dialog=page.get_by_role('dialog',name='今日计划',exact=True)
        expect(plan_dialog.get_by_text('上斜推胸机：5 组',exact=False)).to_be_visible()
        expect(plan_dialog.get_by_role('link',name='编辑日类型说明',exact=False)).to_have_count(0)
        expect(plan_dialog.get_by_role('link',name='设置循环计划',exact=False)).to_have_count(0)
        plan_dialog.get_by_role('button',name='关闭',exact=True).click()
        assert not any(method=='POST' and path in ['/api/workout-sets','/api/workouts','/api/workout-exercises'] or path.endswith('/finish') for method,path,_ in writes)
        print('PASS: 320/360/390/768/1440 responsive fields, frequency, manual focus, 44px +/- inside fields, single overview index, accordion draft preservation, per-exercise 2.5/5/10 steps with no extra API reads, offline local save, in-flight continuous entry, batch sync without duplicates, timer, supplement without timer, new session, history and stats; fixture APIs only')
        assert not errors,errors
        assert not unexpected,unexpected
        browser.close()
        print('Screenshots:',OUT)


if __name__=='__main__':
    run()
