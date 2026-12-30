// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AppUpdate from '../src/components/AppUpdate';
import type { AppUpdaterApi, UpdateCheck } from '../src/lib/app-updater';
const platform = vi.hoisted(() => ({ getPlatform: vi.fn(() => 'android') }));
const probe = vi.hoisted(() => ({ alive: true, late: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: platform, registerPlugin: vi.fn(() => ({})) }));
// 只记录 setter，不替代真实 React 生命周期/调度；布局和事件由 DOM Testing Library 执行。
vi.mock('react', async original => {
  const actual = await original<typeof import('react')>();
  return { ...actual, useState: (initial: unknown) => {
    const [value, setter] = actual.useState(initial);
    return [value, (next: unknown) => { if (!probe.alive) probe.late(next); setter(next); }];
  } };
});
function deferred<T>() { let resolve!: (value: T) => void, reject!: (reason: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
const current = { versionName: '1.2.0', versionCode: 12 };
const latest: UpdateCheck = { available: false, currentVersion: '1.2.0', currentCode: 12, release: null };
const upgrade: UpdateCheck = { available: true, currentVersion: '1.2.0', currentCode: 12, release: { versionName: '1.3.0', versionCode: 13, fileName: 'fitness-13.apk', sha256: 'a'.repeat(64), size: 5 * 1024 * 1024, notes: '保留本地数据 <script>不是可执行代码</script>' } };
let updater: { [K in keyof AppUpdaterApi]: ReturnType<typeof vi.fn<AppUpdaterApi[K]>> };
function mount(enabled?: boolean) { return render(createElement(AppUpdate, { updater, ...(enabled === undefined ? {} : { enabled }) })); }
const button = (name: string) => screen.getByRole('button', { name, exact: true }) as HTMLButtonElement;
const click = (name: string) => fireEvent.click(button(name));
async function showUpgrade() { const view = mount(); await screen.findByText('当前版本 1.2.0'); click('检查更新'); await screen.findByText(/新版本 1.3.0/); return view; }
beforeEach(() => { vi.clearAllMocks(); probe.alive = true; platform.getPlatform.mockReturnValue('android'); updater = { getInfo: vi.fn().mockResolvedValue(current), check: vi.fn().mockResolvedValue(upgrade), install: vi.fn().mockResolvedValue({ status: 'installer-opened' }), openSettings: vi.fn().mockResolvedValue(undefined) }; });
beforeEach(() => { vi.stubEnv('VITE_APK_UPDATES', '1'); });
afterEach(() => { cleanup(); vi.unstubAllEnvs(); probe.alive = true; });
describe('AppUpdate 真实 React 与 DOM 行为', () => {
  it.each(['web', 'ios'])('%s 隐藏且不调用原生更新', async name => { platform.getPlatform.mockReturnValue(name); const view = mount(); expect(view.container.childElementCount).toBe(0); for (const method of Object.values(updater)) expect(method).not.toHaveBeenCalled(); });
  it('显式禁用不读取版本', () => { expect(mount(false).container.childElementCount).toBe(0); expect(updater.getInfo).not.toHaveBeenCalled(); });
  it('挂载只读版本，重新渲染不重复获取', async () => {
    const pending = deferred<typeof current>(); updater.getInfo.mockReturnValue(pending.promise);
    const view = mount(); expect(screen.getByText('当前版本 读取中…')).toBeDefined();
    await act(async () => pending.resolve(current)); expect(screen.getByText('当前版本 1.2.0')).toBeDefined();
    view.rerender(createElement(AppUpdate, { updater })); expect(updater.getInfo).toHaveBeenCalledTimes(1);
    expect(updater.check).not.toHaveBeenCalled(); expect(updater.install).not.toHaveBeenCalled();
  });
  it('读取版本失败可见，手动检查成功后清除错误', async () => {
    updater.getInfo.mockRejectedValue(new Error('bridge unavailable')); updater.check.mockResolvedValue(latest); mount();
    await screen.findByRole('alert'); click('检查更新'); await screen.findByText('当前已是最新版本');
    expect(screen.queryByRole('alert')).toBeNull(); expect(updater.install).not.toHaveBeenCalled();
  });
  it.each([new Error('离线'), '未知拒绝'])('检查失败不误报最新，支持重试 %s', async error => {
    updater.check.mockRejectedValueOnce(error).mockResolvedValueOnce(latest); mount(); await screen.findByText('当前版本 1.2.0');
    click('检查更新'); const alert = await screen.findByRole('alert'); expect(alert.textContent).toBe(error instanceof Error ? error.message : '更新操作失败，请重试');
    expect(screen.queryByText('当前已是最新版本')).toBeNull(); expect(button('检查更新').disabled).toBe(false);
    click('检查更新'); await screen.findByText('当前已是最新版本'); expect(screen.queryByRole('alert')).toBeNull();
  });
  it('新版说明按文本展示，打开系统安装器不冒充完成', async () => {
    const view = await showUpgrade(); expect(screen.getByText('5.0 MB', { exact: false })).toBeDefined();
    expect(screen.getByText(upgrade.release!.notes)).toBeDefined(); expect(view.container.querySelector('script')).toBeNull();
    expect(updater.install).not.toHaveBeenCalled(); click('下载并安装'); await screen.findByText('已打开系统安装确认；若取消，可再次点击安装。');
    expect(screen.queryByText(/安装完成|安装成功|更新成功/)).toBeNull();
  });
  it('未授予安装权限时仅引导，用户选择后再次安装', async () => {
    updater.install.mockResolvedValueOnce({ status: 'permission-required' }).mockResolvedValueOnce({ status: 'installer-opened' });
    await showUpgrade(); click('下载并安装'); await screen.findByRole('button', { name: '去允许安装更新' });
    expect(updater.openSettings).not.toHaveBeenCalled(); click('去允许安装更新'); await waitFor(() => expect(button('下载并安装').disabled).toBe(false));
    expect(updater.openSettings).toHaveBeenCalledTimes(1); expect(updater.install).toHaveBeenCalledTimes(1);
    click('下载并安装'); await screen.findByText('已打开系统安装确认；若取消，可再次点击安装。'); expect(updater.install).toHaveBeenCalledTimes(2);
  });
  it.each(['install', 'openSettings'] as const)('%s 失败解除忙状态', async method => {
    updater.install.mockResolvedValue({ status: 'permission-required' }); await showUpgrade();
    if (method === 'openSettings') { click('下载并安装'); await screen.findByRole('button', { name: '去允许安装更新' }); }
    updater[method].mockRejectedValueOnce(new Error('原生操作失败')); const label = method === 'install' ? '下载并安装' : '去允许安装更新';
    click(label); expect((await screen.findByRole('alert')).textContent).toBe('原生操作失败'); expect(button(label).disabled).toBe(false);
  });
  it.each(['check', 'install', 'openSettings'] as const)('%s 同一帧重复/交叉点击仅启动一次任务，忙时全部按钮禁用', async method => {
    updater.install.mockResolvedValue({ status: 'permission-required' }); await showUpgrade();
    click('下载并安装'); await screen.findByRole('button', { name: '去允许安装更新' });
    const pending = deferred<any>(); updater[method].mockReturnValueOnce(pending.promise);
    const labels = { check: '检查更新', install: '下载并安装', openSettings: '去允许安装更新' };
    const counts = [updater.check, updater.install, updater.openSettings].map(mock => mock.mock.calls.length);
    act(() => { const start = button(labels[method]); start.dispatchEvent(new MouseEvent('click', { bubbles: true })); start.dispatchEvent(new MouseEvent('click', { bubbles: true })); Object.values(labels).forEach(label => button(label).dispatchEvent(new MouseEvent('click', { bubbles: true }))); });
    [updater.check, updater.install, updater.openSettings].forEach((mock, i) => expect(mock).toHaveBeenCalledTimes(counts[i]! + (['check', 'install', 'openSettings'][i] === method ? 1 : 0)));
    expect(screen.getAllByRole('button').every(b => (b as HTMLButtonElement).disabled)).toBe(true);
    await act(async () => pending.resolve(method === 'check' ? upgrade : method === 'install' ? { status: 'permission-required' } : undefined)); expect(button('检查更新').disabled).toBe(false);
  });
  it('再次检查会清除旧成功提示', async () => {
    updater.check.mockResolvedValueOnce(latest); mount(); await screen.findByText('当前版本 1.2.0'); click('检查更新'); await screen.findByText('当前已是最新版本');
    const pending = deferred<UpdateCheck>(); updater.check.mockReturnValueOnce(pending.promise); click('检查更新'); expect(screen.queryByText('当前已是最新版本')).toBeNull();
    await act(async () => pending.reject(new Error('离线'))); expect(screen.getByRole('alert').textContent).toBe('离线');
  });
  describe.each(['getInfo', 'check', 'install', 'openSettings'] as const)('%s 在途卸载', method => {
    it.each(['resolve', 'reject'] as const)('%s 不再调用 setter', async outcome => {
      const pending = deferred<any>(); let view: ReturnType<typeof mount>;
      if (method === 'getInfo') { updater.getInfo.mockReturnValueOnce(pending.promise); view = mount(); }
      else {
        updater.install.mockResolvedValue({ status: 'permission-required' }); view = await showUpgrade();
        if (method === 'openSettings') { click('下载并安装'); await screen.findByRole('button', { name: '去允许安装更新' }); }
        updater[method].mockReturnValueOnce(pending.promise); click({ check: '检查更新', install: '下载并安装', openSettings: '去允许安装更新' }[method]);
      }
      view.unmount(); probe.alive = false;
      await act(async () => { if (outcome === 'reject') pending.reject(new Error('迟到的错误')); else pending.resolve({ getInfo: current, check: upgrade, install: { status: 'permission-required' }, openSettings: undefined }[method]); });
      expect(probe.late).not.toHaveBeenCalled();
    });
  });
});
