"""六项移动端设置回归；复用隔离 fixture，全 API 拦截，不访问真实训练数据。

原生桥由浏览器模拟，仅验证前端交互/调用参数，不代表真机通知已发声。
运行前先构建 Web 模式的 dist，本脚本使用隔离的 preview 服务。
"""
from urllib.parse import urlparse
from playwright.sync_api import expect
from design_e2e import BASE, OUT, run


NATIVE = r"""
window.androidBridge = {};
window.reminderFixture = { enabled: false, exact: false, calls: [], listeners: {}, hang: false };
const fixture = window.reminderFixture;
const methods = {
  RestAlarm: ['status','attach','update','completeForeground'],
  ReminderSettings: ['open','requestNotifications'], TrainingStorage: ['get','set'], AppUpdater: ['getInfo'],
  SecureStorage: ['internalGetItem','internalSetItem','internalRemoveItem','setSynchronizeKeychain','getPrefixedKeys'], Haptics: ['impact','notification'], App: []
};
window.Capacitor = {
  PluginHeaders: Object.entries(methods).map(([name, names]) => ({name, methods: [
    ...names.map(name => ({name, rtype:'promise'})), {name:'addListener',rtype:'callback'}, {name:'removeListener',rtype:'promise'}
  ]})),
  nativeCallback: (plugin, method, options, callback) => {
    fixture.listeners[plugin + ':' + options.eventName] = callback; return 'fixture-listener';
  },
  nativePromise: async (plugin, method, options) => {
    fixture.calls.push({plugin, method, options});
    if (plugin === 'ReminderSettings' && fixture.hang) return new Promise(() => {});
    if (plugin === 'RestAlarm') {
      const status = {enabled:fixture.enabled,notificationsAllowed:fixture.enabled,channelEnabled:fixture.channel!==false,soundEnabled:fixture.sound!==false,alarmVolume:fixture.volume??5,exact:fixture.exact,audible:true,headsUp:fixture.headsUp!==false,deliveredToken:'',timer:null,serviceRunning:false,lastReceivedAt:0,lastDelayMs:0,lastError:''};
      status.timer={ownerId:options.ownerId,revision:1,token:'',startedAt:0,totalSeconds:90,running:false,paused:false,endTs:null,pausedRemaining:null,finished:false};
      if (method === 'status' || method === 'attach') return status;
      if (method === 'update') return {...status,accepted:true,token:options.token,endTs:options.endTs,scheduled:fixture.enabled&&fixture.exact&&options.endTs>Date.now(),expired:false};
    }
    if (plugin === 'TrainingStorage') {
      if (method === 'get') return {value: localStorage.getItem(options.key)};
      if (method === 'set') localStorage.setItem(options.key, options.value);
    }
    if (plugin === 'AppUpdater') return {versionName:'fixture',versionCode:14};
    if (plugin === 'SecureStorage') {
      if (method === 'internalGetItem') return {data:JSON.stringify(options.prefixedKey.endsWith('js_rt')?'fixture-native-refresh':null)};
      if (method === 'internalRemoveItem') return {success:true};
      return {};
    }
    if (plugin === 'ReminderSettings' && method === 'requestNotifications') return {status:'settings-opened'};
    return {};
  }
};
"""


def checks(page, workouts, exercises, writes, reads, date, **_):
    def visit(path):
        page.goto(BASE + path, wait_until='networkidle')

    def patch_rest(route):
        request = route.request
        if request.method != 'PATCH':
            route.fallback(); return
        assert urlparse(request.url).hostname == '127.0.0.1'
        ex = next(e for e in exercises if e['id'] == int(urlparse(request.url).path.split('/')[-1]))
        ex.update(request.post_data_json)
        writes.append(('PATCH', '/api/exercises/' + str(ex['id']), request.post_data_json))
        route.fulfill(json={'exercise':ex})
    page.context.route('**/api/exercises/*', patch_rest)
    workouts[0]['finishedAt'] = date + 'T07:00:00.000Z'
    visit('/today')
    expect(page.get_by_text('上方已结束训练仅可查看或补记；添加动作会开始一次新的训练。', exact=True)).to_have_count(0)
    expect(page.locator('section[aria-label="已结束训练动作"]')).to_be_visible()
    expect(page.get_by_text('已结束训练 ·', exact=False)).to_have_count(0)
    page.get_by_role('button', name='更多操作：侧平举', exact=True).click()
    expect(page.get_by_role('button', name='按自重记录', exact=True)).to_have_count(0)
    expect(page.get_by_role('button', name='已选择自重', exact=True)).to_have_count(0)

    page.evaluate("localStorage.setItem('js_view_90001_history', JSON.stringify({month:'2020-01',day:'2020-01-10',mode:'calendar'}))")
    visit('/history')
    expect(page.get_by_label('选择年月', exact=True)).to_have_value(date[:7])
    expect(page.locator('button[aria-current="date"]')).to_have_attribute('aria-pressed', 'true')
    page.get_by_role('button', name='上个月', exact=True).click()
    assert page.get_by_label('选择年月', exact=True).input_value() != date[:7]
    page.get_by_role('link', name='我的', exact=True).click()
    page.get_by_role('link', name='历史', exact=True).click()
    expect(page.locator('button[aria-current="date"]')).to_have_attribute('aria-pressed', 'true')
    visit('/history?date=2026-09-12')
    expect(page.get_by_label('选择年月', exact=True)).to_have_value('2026-09')
    expect(page.get_by_role('button', name='2026-09-12', exact=False)).to_have_attribute('aria-pressed', 'true')

    visit('/profile')
    page.get_by_role('link', name='组间休息', exact=False).click()
    before_reads = reads.count('/api/exercises')
    page.get_by_role('button', name='选择动作设置间歇', exact=False).click()
    dialog = page.get_by_role('dialog', name='选择动作', exact=True)
    dialog.get_by_role('button', name='腿', exact=False).click()
    dialog.get_by_role('button', name='深蹲', exact=False).click()
    value = page.get_by_label('深蹲 休息秒数', exact=True)
    value.fill('180'); value.blur()
    expect(value).to_have_value('180')
    value.clear(); value.blur()
    expect(value).to_have_value('')
    page.get_by_role('button', name='选择动作设置间歇', exact=False).click()
    dialog.get_by_label('搜索动作', exact=True).fill('侧平举')
    dialog.get_by_role('button', name='侧平举', exact=False).click()
    expect(page.get_by_label('侧平举 休息秒数', exact=True)).to_be_visible()
    assert reads.count('/api/exercises') == before_reads
    page.screenshot(path=str(OUT / 'rest-category-390.png'), full_page=True)

    # 当前菜单和计划页面使用同一份手机/平板文案；保留真实内容和操作入口。
    for width,height in [(320,844),(390,844),(834,1194)]:
        page.set_viewport_size({'width':width,'height':height})
        for path in ['/profile','/profile/settings','/profile/settings/appearance','/profile/training-days','/history']:
            visit(path)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), (path,width)
            expect(page.get_by_text('自定义日类型与默认动作',exact=True)).to_have_count(0)
            expect(page.get_by_text('计划只在这里编辑',exact=True)).to_have_count(0)
            if path=='/profile':
                expect(page.get_by_role('link',name='设置',exact=True)).to_have_count(0)
                expect(page.get_by_role('link',name='外观',exact=False)).to_be_visible()
                expect(page.get_by_role('link',name='组间休息 默认 90 秒',exact=True)).to_be_visible()
            page.screenshot(path=str(OUT / f'copy-{path.strip("/").replace("/","-")}-{width}.png'),full_page=True)
    page.set_viewport_size({'width':390,'height':844})

    page.context.add_init_script(NATIVE)
    visit('/profile/settings/reminders')
    enable = page.get_by_role('button', name='开启后台提醒', exact=True)
    test = page.get_by_role('button', name='测试提醒', exact=True)
    expect(enable).to_be_enabled(); expect(test).to_be_enabled()
    before_writes = len(writes)
    enable.click()
    try:
        expect(page.get_by_text('请在系统设置中允许简练通知，然后返回 App', exact=True)).to_be_visible(timeout=12000)
    except Exception:
        print('Native calls:', page.evaluate('JSON.stringify(reminderFixture.calls)'), flush=True)
        print('UI:', page.locator('div.rounded-xl.border.border-line-soft.bg-subtle').inner_text(), flush=True)
        raise
    expect(enable).to_be_enabled(); expect(test).to_be_enabled()
    assert page.evaluate("reminderFixture.calls.some(c => c.plugin==='ReminderSettings' && c.method==='requestNotifications')")
    # 模拟原生恢复前台回调（不借助 visibilitychange）。
    page.evaluate("reminderFixture.enabled=true; reminderFixture.listeners['App:appStateChange']({isActive:true})")
    expect(page.get_by_text('精确提醒',exact=True).locator('..')).to_contain_text('未允许')
    enable.click()
    expect(page.get_by_text('请在系统设置中允许闹钟和提醒，然后返回 App', exact=True)).to_be_visible()
    page.evaluate("reminderFixture.exact=true; reminderFixture.listeners['App:appStateChange']({isActive:true})")
    expect(page.get_by_text('权限已开启', exact=True)).to_be_visible()
    expect(page.get_by_text('系统通知',exact=True)).not_to_be_visible()
    details=page.locator('details').filter(has=page.get_by_text('查看提醒详细状态',exact=True))
    details.locator('summary').click()
    expect(page.get_by_text('系统通知',exact=True)).to_be_visible()
    details.locator('summary').click()
    for overrides,value in [('reminderFixture.volume=0','闹钟音量为零'),('reminderFixture.volume=5; reminderFixture.sound=false','已静音'),('reminderFixture.sound=true; reminderFixture.headsUp=false','较低')]:
        page.evaluate(overrides+"; reminderFixture.listeners['App:appStateChange']({isActive:true})")
        expect(page.get_by_text(value,exact=True)).to_be_visible()
    page.evaluate("reminderFixture.headsUp=true; reminderFixture.listeners['App:appStateChange']({isActive:true})")
    test.click()
    expect(page.get_by_text('5 秒后提醒，请切到其他 App 检查声音和横幅', exact=True)).to_be_visible()
    assert page.evaluate("reminderFixture.calls.some(c => c.plugin==='RestAlarm' && c.method==='update' && c.options.id===9102)")
    page.get_by_role('button', name='声音与横幅设置', exact=True).click()
    expect(page.get_by_text('可在系统设置中调整组间休息提醒的声音和横幅，完成后返回 App', exact=True)).to_be_visible()
    page.evaluate('reminderFixture.hang=true; reminderFixture.channel=false')
    page.get_by_role('button', name='检查提醒设置', exact=True).click()
    expect(page.get_by_text('系统提醒设置响应超时', exact=False)).to_be_visible(timeout=12000)
    expect(test).to_be_enabled()
    assert len(writes) == before_writes, '提醒设置不应发送业务写请求'
    page.screenshot(path=str(OUT / 'reminder-settings-390.png'), full_page=True)
    print('PASS: removed training hints/menu; today and explicit calendar dates; category/search rest overrides; native permission guidance, resume, test, settings and timeout; fixture APIs only')


if __name__ == '__main__':
    run(extra_checks=checks, production=True)
