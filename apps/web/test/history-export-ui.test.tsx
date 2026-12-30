// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import HistoryDayExport from '../src/components/HistoryDayExport';
const mocks = vi.hoisted(() => ({ load: vi.fn(), write: vi.fn(), generation: 0 }));
vi.mock('../src/lib/history-export', () => ({ loadDayTrainingExport: mocks.load }));
vi.mock('@capacitor/clipboard', () => ({ Clipboard: { write: mocks.write } }));
vi.mock('../src/lib/session-boundary', () => ({ sessionGeneration: () => mocks.generation }));
vi.mock('../src/stores/auth', () => ({ useAuthStore: (select: (s: unknown) => unknown) => select({ user: { id: 7 } }) }));
beforeEach(() => { vi.clearAllMocks(); mocks.generation = 0; mocks.load.mockResolvedValue('简练 · 当日全部记录'); mocks.write.mockResolvedValue(undefined); });
afterEach(cleanup);
describe('历史导出操作', () => {
  it('页面零请求，同帧重复点击只读取一次并直接复制完整文本，无对话框', async () => {
    render(<HistoryDayExport date="2026-10-03" />);
    expect(mocks.load).not.toHaveBeenCalled();
    const button = screen.getByRole('button', { name: '导出 2026-10-03 全部训练记录' });
    fireEvent.click(button); fireEvent.click(button);
    await screen.findByRole('status'); expect(mocks.load).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.write).toHaveBeenCalledWith({ string: '简练 · 当日全部记录' });
  });
  it('剪贴板拒绝保留文本和手动复制提示', async () => {
    mocks.write.mockRejectedValue(new Error('permission'));
    render(<HistoryDayExport date="2026-10-03" />); fireEvent.click(screen.getByRole('button'));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('系统未允许自动复制'));
    expect(screen.getByRole('textbox', { name: '当日训练导出文本' })).toHaveProperty('value', '简练 · 当日全部记录');
  });
  it('无法核对云端范围时明确复制本机，不显示当日全部已复制', async () => {
    mocks.load.mockImplementation(async (_user, _date, _signal, _check, localOnly) => { localOnly(); return '仅本机已保存记录，可能不包含尚未读取的云端训练'; });
    render(<HistoryDayExport date="2026-10-03" localOnly />);
    const button = screen.getByRole('button', { name: '导出 2026-10-03 本机训练记录' });
    expect(button.textContent).toContain('复制本机'); fireEvent.click(button);
    await waitFor(() => expect(button.textContent).toContain('已复制本机'));
    expect(screen.getByText('仅本机已有记录，可能不包含尚未读取的云端训练。')).toBeTruthy();
    expect(mocks.write).toHaveBeenCalledWith({ string: '仅本机已保存记录，可能不包含尚未读取的云端训练' });
  });
  it('日期变化取消旧读取，旧响应不会打开其他日期的导出', async () => {
    let resolve!: (text: string) => void;
    mocks.load.mockReturnValue(new Promise<string>(done => { resolve = done; }));
    const view = render(<HistoryDayExport date="2026-10-03" />); fireEvent.click(screen.getByRole('button'));
    const signal = mocks.load.mock.calls[0]![2] as AbortSignal;
    view.rerender(<HistoryDayExport date="2026-10-04" />); expect(signal.aborted).toBe(true);
    resolve('旧日期'); await waitFor(() => expect(screen.getByRole('button')).toHaveProperty('disabled', false));
    expect(screen.queryByRole('dialog')).toBeNull(); expect(mocks.write).not.toHaveBeenCalled();
  });
  it('读取失败显示错误，不写剪贴板或显示成功', async () => {
    mocks.load.mockRejectedValue(new Error('本机还有待同步训练记录'));
    render(<HistoryDayExport date="2026-10-03" />); fireEvent.click(screen.getByRole('button'));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('待同步'));
    expect(mocks.write).not.toHaveBeenCalled(); expect(screen.queryByRole('dialog')).toBeNull();
  });
});
