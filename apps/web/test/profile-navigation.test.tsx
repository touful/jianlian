// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
const mocks = vi.hoisted(() => ({ native: true, list: vi.fn(), updateMe: vi.fn(), readMcp: vi.fn(), copy: vi.fn(), logout: vi.fn(), changePassword: vi.fn(),
  updater: { getInfo: vi.fn(), check: vi.fn(), install: vi.fn() }, alarm: { status: vi.fn(), update: vi.fn() } }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => mocks.native, getPlatform: () => mocks.native ? 'android' : 'web' }, registerPlugin: (name: string) => name === 'AppUpdater' ? mocks.updater : mocks.alarm }));
vi.mock('@capacitor/clipboard', () => ({ Clipboard: { write: mocks.copy } }));
vi.mock('@capacitor/status-bar', () => ({ StatusBar: { setStyle: vi.fn(), setBackgroundColor: vi.fn().mockResolvedValue(undefined) }, Style: { Dark: 'dark', Light: 'light' } }));
vi.mock('../src/api', () => ({ apiListExercises: mocks.list, apiTrainedExercises: async () => [], apiUpdateMe: mocks.updateMe }));
vi.mock('../src/lib/mcp-access', async original => ({ ...await original<typeof import('../src/lib/mcp-access')>(), readMcpToken: mocks.readMcp }));
vi.mock('../src/stores/auth', async () => {
  const { create } = await import('zustand');
  return { useAuthStore: create(() => ({ user: null, status: 'authed', recoveryRevision: 0, error: '', logout: mocks.logout, changePassword: mocks.changePassword, bootstrap: vi.fn() })) };
});
vi.mock('../src/components/TrainingRecoveryBoundary', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('../src/pages/TodayPage', () => ({ default: () => <p>训练页面</p> }));
vi.mock('../src/pages/HistoryPage', () => ({ default: () => null }));
vi.mock('../src/pages/ExercisesPage', () => ({ default: () => null }));
vi.mock('../src/pages/TrainingDayTypesPage', () => ({ default: () => <h1>日类型与默认计划</h1> }));
vi.mock('../src/pages/LoginPage', () => ({ default: () => null }));
import App from '../src/App';
import { useAuthStore } from '../src/stores/auth';
import { useTimerStore } from '../src/stores/timer';
import { useReminderStatus } from '../src/lib/rest-notifications';
import { useTheme } from '../src/lib/theme';
import { advanceSession } from '../src/lib/session-boundary';

const user = { id: 1, username: '测试用户', email: null, defaultRestSeconds: 90, createdAt: '2026-10-05T00:00:00Z' };
beforeEach(() => {
  vi.stubEnv('VITE_APK_UPDATES', '1');
  vi.clearAllMocks(); mocks.native = true; advanceSession();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  useAuthStore.setState({ user, status: 'authed', recoveryRevision: 0 });
  useTimerStore.setState({ ownerId: 1, running: true, paused: false, finished: false, nativeRevision: 5,
    token: 'ongoing-rest', endTs: Date.now() + 120000, startedAt: Date.now(), totalSeconds: 120, defaultSeconds: 90 });
  useTheme.setState({ preference: 'system', theme: 'light' });
  useReminderStatus.setState({ loaded: false, error: '' });
  mocks.list.mockResolvedValue([]); mocks.logout.mockResolvedValue(undefined); mocks.changePassword.mockResolvedValue(undefined);
  mocks.updateMe.mockReset().mockImplementation(async value => ({ ...user, ...value })); mocks.copy.mockResolvedValue(undefined);
  mocks.readMcp.mockResolvedValue({ status: { active: true, createdAt: user.createdAt }, token: 'fixture-token' });
  mocks.updater.getInfo.mockResolvedValue({ versionName: '0.2.15', versionCode: 24 });
  mocks.updater.check.mockResolvedValue({ available: false, currentVersion: '0.2.15', currentCode: 24, release: null });
  mocks.alarm.status.mockResolvedValue({ enabled: true, exact: true, audible: true, headsUp: true, notificationsAllowed: true, channelEnabled: true, soundEnabled: true, alarmVolume: 5,
    timer: null, deliveredToken: '', serviceRunning: true, lastReceivedAt: 0, lastDelayMs: 0, lastError: '' });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
function mount(path = '/profile') { return render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>); }

it('自托管构建未启用分发时隐藏更新入口', () => {
  vi.stubEnv('VITE_APK_UPDATES', undefined);
  mount();
  expect(screen.queryByRole('link', { name: /应用更新/ })).toBeNull();
  expect(mocks.updater.getInfo).not.toHaveBeenCalled();
});
it('我的收拢为训练和应用两组，直接展示完整入口，不读取动作或Token、不检查更新', () => {
  mount();
  const training = screen.getByRole('region', { name: '训练' });
  const application = screen.getByRole('region', { name: '应用' });
  expect(within(training).getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['/profile/training-days', '/profile/rest']);
  expect(within(application).getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['/profile/mcp', '/profile/settings/reminders', '/profile/settings/appearance', '/profile/settings/update']);
  for (const name of ['训练计划','组间休息','MCP接入','提醒与声音','外观','应用更新']) expect(screen.getByRole('link', { name: new RegExp(name) })).toBeTruthy();
  expect(screen.getByRole('link', { name: /组间休息/ }).textContent).toContain('默认 90 秒');
  expect(screen.queryByRole('link', { name: '设置', exact: true })).toBeNull();
  expect(screen.queryByRole('button', { name: '纸本' })).toBeNull();
  expect(screen.queryByText('未设置邮箱')).toBeNull(); expect(screen.queryByLabelText('当前密码')).toBeNull();
  expect(mocks.list).not.toHaveBeenCalled(); expect(mocks.readMcp).not.toHaveBeenCalled(); expect(mocks.updater.getInfo).not.toHaveBeenCalled(); expect(mocks.updater.check).not.toHaveBeenCalled();
});
it('账户卡说明用途，保留邮箱和既有账户地址', () => {
  useAuthStore.setState({ user: { ...user, email: 'runner@example.com' } });
  mount();
  const account = screen.getByRole('link', { name: /测试用户.*账户与安全/ });
  expect(account.getAttribute('href')).toBe('/profile/settings/account');
  expect(within(account).getByText('runner@example.com')).toBeTruthy();
  fireEvent.click(account);
  expect(screen.getByRole('heading', { name: '账户与安全' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '我的', exact: true }));
  expect(screen.getByRole('heading', { name: '我的' })).toBeTruthy();
});
it('休息子页保持现有默认保存规则，保存默认不改变进行中的计时；返回后默认摘要更新', async () => {
  mount(); const { token, endTs, nativeRevision } = useTimerStore.getState();
  fireEvent.click(screen.getByRole('link', { name: /组间休息/ })); await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('button', { name: '保存默认' })); expect(mocks.updateMe).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '120 秒' })); await screen.findByText('已生效');
  expect(mocks.updateMe).toHaveBeenCalledExactlyOnceWith({ defaultRestSeconds: 120 });
  expect(useTimerStore.getState()).toMatchObject({ token, endTs, nativeRevision, running: true });
  fireEvent.click(screen.getByRole('button', { name: '我的' })); expect(screen.getByRole('link', { name: /组间休息/ }).textContent).toContain('默认 120 秒');
});
it('休息输入修改后不继续显示旧已生效提示，校验失败也不伪报成功', async () => {
  mount('/profile/rest');
  fireEvent.click(screen.getByRole('button', { name: '保存默认' })); await screen.findByText('已生效');
  fireEvent.change(screen.getByLabelText('默认休息秒数'), { target: { value: '180' } });
  expect(screen.queryByText('已生效')).toBeNull();
  fireEvent.change(screen.getByLabelText('默认休息秒数'), { target: { value: '-1' } });
  fireEvent.click(screen.getByRole('button', { name: '保存默认' }));
  expect(screen.queryByText('已生效')).toBeNull();
  expect(await screen.findByRole('alert')).toBeTruthy();
});
it('动作读取失败可重试；切换账号后旧默认保存响应不覆盖新账号', async () => {
  mocks.list.mockRejectedValueOnce(new Error('动作读取失败')); mount('/profile/rest');
  await screen.findByText('动作读取失败'); fireEvent.click(screen.getByRole('button', { name: /重试加载动作/ }));
  await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
  let resolve!: (value: unknown) => void; mocks.updateMe.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  fireEvent.click(screen.getByRole('button', { name: '120 秒' }));
  await waitFor(() => expect(resolve).toBeTypeOf('function'));
  await act(async () => { advanceSession(); useAuthStore.setState({ user: { ...user, id: 2, username: '新账号' } }); });
  await act(async () => resolve({ ...user, defaultRestSeconds: 120 }));
  expect(useAuthStore.getState().user?.id).toBe(2);
});
it('默认保存未结束时返回再进入，改回原值依然串行保存并保留最新结果', async () => {
  let resolve!: (value: unknown) => void;
  mocks.updateMe.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  mount('/profile/rest'); fireEvent.click(screen.getByRole('button', { name: '120 秒' }));
  await waitFor(() => expect(mocks.updateMe).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('button', { name: '我的' })); fireEvent.click(screen.getByRole('link', { name: /组间休息/ }));
  expect((screen.getByLabelText('默认休息秒数') as HTMLInputElement).value).toBe('120');
  fireEvent.click(screen.getByRole('button', { name: '90 秒' })); expect(mocks.updateMe).toHaveBeenCalledTimes(1);
  await act(async () => resolve({ ...user, defaultRestSeconds: 120 }));
  await waitFor(() => expect(mocks.updateMe).toHaveBeenCalledTimes(2));
  expect(mocks.updateMe.mock.calls.map(call => call[0])).toEqual([{ defaultRestSeconds: 120 }, { defaultRestSeconds: 90 }]);
  expect(useAuthStore.getState().user?.defaultRestSeconds).toBe(90);
});
it('MCP只在进入子页后读取，返回会卸载Token视图，重新进入仍能查看同一值', async () => {
  mount(); fireEvent.click(screen.getByRole('link', { name: /MCP接入/ }));
  await screen.findByLabelText('MCP 配置'); expect(mocks.readMcp).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '复制配置' })); await screen.findByText('配置已复制');
  expect(mocks.copy.mock.calls[0][0].string).toContain('Bearer fixture-token');
  fireEvent.click(screen.getByRole('button', { name: '我的' })); expect(screen.queryByLabelText('私人 Token')).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: /MCP接入/ })); await screen.findByLabelText('MCP 配置');
  expect(mocks.readMcp).toHaveBeenCalledTimes(2);
});
it('旧设置地址和提醒子页返回正确，切换页面保持底部导航和原生休息状态', async () => {
  mount('/profile/settings'); const { token, endTs, nativeRevision } = useTimerStore.getState();
  fireEvent.click(screen.getByRole('link', { name: /提醒与声音/ })); await screen.findByText('权限已开启');
  expect(screen.getByRole('button', { name: '测试提醒' })).toBeTruthy(); expect(screen.getByText('查看提醒详细状态')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '设置' })); expect(screen.getByRole('heading', { name: '设置' })).toBeTruthy();
  expect(screen.getByRole('link', { name: '我的' }).getAttribute('aria-current')).toBe('page');
  expect(useTimerStore.getState()).toMatchObject({ token, endTs, nativeRevision, running: true }); expect(mocks.alarm.update).not.toHaveBeenCalled();
});
it('外观沿用本地保存，应用更新只在相应子页读取版本且由点击发起检查', async () => {
  mount('/profile/settings'); fireEvent.click(screen.getByRole('link', { name: /外观/ }));
  fireEvent.click(screen.getByRole('button', { name: '纸本' })); expect(localStorage.getItem('js_theme_v1')).toBe('paper');
  fireEvent.click(screen.getByRole('button', { name: '设置' })); expect(screen.getByRole('link', { name: /外观/ }).textContent).toContain('纸本');
  expect(mocks.updater.getInfo).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('link', { name: /应用更新/ }));
  await screen.findByText('当前版本 0.2.15'); expect(mocks.updater.getInfo).toHaveBeenCalledTimes(1); expect(mocks.updater.check).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '检查更新' })); await screen.findByText('当前已是最新版本');
});
it('首页账户捷径返回我的，密码校验和提交委托现有动作，退出仍需确认', async () => {
  mount(); fireEvent.click(screen.getByRole('link', { name: /测试用户.*账户与安全/ }));
  expect(screen.getByRole('button', { name: '我的' })).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: '修改密码' }));
  fireEvent.click(screen.getByRole('button', { name: '确认修改' })); expect(await screen.findByText('新密码至少 8 位')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('当前密码'), { target: { value: 'old-password' } });
  for (const label of ['新密码','确认新密码']) fireEvent.change(screen.getByLabelText(label), { target: { value: 'new-password' } });
  fireEvent.click(screen.getByRole('button', { name: '确认修改' })); await screen.findByText('密码已修改');
  expect(mocks.changePassword).toHaveBeenCalledExactlyOnceWith({ oldPassword: 'old-password', newPassword: 'new-password' });
  fireEvent.click(screen.getByRole('button', { name: '退出登录' })); expect(mocks.logout).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '取消' })); expect(mocks.logout).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '退出登录' })); fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '退出' }));
  await screen.findByText('训练页面'); expect(mocks.logout).toHaveBeenCalledTimes(1);
});
it('我的直达外观、提醒和更新，均按来源返回，切换外观保留训练数据和原生计时', async () => {
  const draftKey = 'js_training_state_v2:1', queueKey = 'js_training_offline_v1:1';
  const draft = '{"drafts":{"original":"keep"}}', queue = '{"batch":{"id":"original-batch","operations":[]}}';
  localStorage.setItem(draftKey, draft); localStorage.setItem(queueKey, queue);
  mount(); const { token, endTs, nativeRevision } = useTimerStore.getState();
  expect(screen.getByRole('link', { name: /外观/ }).textContent).toContain('跟随系统');
  fireEvent.click(screen.getByRole('link', { name: /外观/ }));
  expect(screen.getByRole('heading', { name: '外观' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '跟随系统' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: '纸本' }));
  expect(localStorage.getItem('js_theme_v1')).toBe('paper');
  fireEvent.click(screen.getByRole('button', { name: '我的', exact: true }));
  expect(screen.getByRole('link', { name: /外观/ }).textContent).toContain('纸本');
  fireEvent.click(screen.getByRole('link', { name: /提醒与声音/ })); await screen.findByText('权限已开启');
  fireEvent.click(screen.getByRole('button', { name: '我的', exact: true }));
  expect(screen.getByRole('heading', { name: '我的' })).toBeTruthy();
  fireEvent.click(screen.getByRole('link', { name: /应用更新/ }));
  await screen.findByText('当前版本 0.2.15'); expect(mocks.updater.check).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '我的', exact: true }));
  expect(screen.getByRole('heading', { name: '我的' })).toBeTruthy();
  expect(localStorage.getItem(draftKey)).toBe(draft); expect(localStorage.getItem(queueKey)).toBe(queue);
  expect(useTimerStore.getState()).toMatchObject({ token, endTs, nativeRevision, running: true });
  expect(mocks.alarm.update).not.toHaveBeenCalled();
  localStorage.removeItem(draftKey); localStorage.removeItem(queueKey);
});
it('Web我的只显示可用入口，外观返回我的且不调用原生桥', () => {
  mocks.native = false; mount();
  expect(within(screen.getByRole('region', { name: '应用' })).getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['/profile/mcp', '/profile/settings/appearance']);
  expect(screen.queryByRole('link', { name: /提醒与声音|应用更新/ })).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: /外观/ }));
  fireEvent.click(screen.getByRole('button', { name: '深色' }));
  fireEvent.click(screen.getByRole('button', { name: '我的', exact: true }));
  expect(screen.getByRole('link', { name: /外观/ }).textContent).toContain('深色');
  expect(mocks.alarm.status).not.toHaveBeenCalled(); expect(mocks.updater.getInfo).not.toHaveBeenCalled();
});
it.each(['/profile/settings/reminders', '/profile/settings/update'])('Web直接打开原生专属地址 %s 回到设置，保留旧地址边界', path => {
  mocks.native = false; mount(path);
  expect(screen.getByRole('heading', { name: '设置' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: /提醒与声音/ })).toBeNull(); expect(screen.queryByRole('link', { name: /应用更新/ })).toBeNull();
});
it('旧账户与外观直达地址仍返回设置，不依赖浏览器已有历史', () => {
  mount('/profile/settings/account');
  fireEvent.click(screen.getByRole('button', { name: '设置', exact: true }));
  expect(screen.getByRole('heading', { name: '设置' })).toBeTruthy();
  fireEvent.click(screen.getByRole('link', { name: /外观/ }));
  fireEvent.click(screen.getByRole('button', { name: '设置', exact: true }));
  expect(screen.getByRole('heading', { name: '设置' })).toBeTruthy();
});
