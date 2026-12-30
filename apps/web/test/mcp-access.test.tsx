// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import McpAccess from '../src/components/McpAccess';
const mock = vi.hoisted(() => ({ read: vi.fn(), generate: vi.fn(), revoke: vi.fn(), copy: vi.fn(), generation: 0 }));
vi.mock('../src/lib/mcp-access', async importOriginal => ({ ...await importOriginal<typeof import('../src/lib/mcp-access')>(), readMcpToken: mock.read, generateMcpToken: mock.generate, revokeMcpToken: mock.revoke }));
vi.mock('../src/lib/session-boundary', () => ({ sessionGeneration: () => mock.generation }));
vi.mock('@capacitor/clipboard', () => ({ Clipboard: { write: mock.copy } }));
const status = { active: true, createdAt: '2026-10-04T00:00:00Z' };
beforeEach(() => {
  vi.clearAllMocks(); mock.generation = 0;
  mock.read.mockResolvedValue({ status: null, token: null });
  mock.generate.mockResolvedValue({ status, token: 'test-private-token' });
  mock.revoke.mockResolvedValue({ status: { ...status, active: false }, token: null }); mock.copy.mockResolvedValue(undefined);
});
afterEach(cleanup);
async function ready() { await waitFor(() => expect(screen.getByRole('button', { name: '生成 Token' })).toHaveProperty('disabled', false)); }
describe('永久 Token 与直接复制 MCP 配置', () => {
  it('配置与Token统一显隐，复制仍含真实值，切后台重新隐藏', async () => {
    mock.read.mockResolvedValue({ status, token: 'test-private-token' }); render(<McpAccess />);
    const area = await screen.findByRole('textbox', { name: 'MCP 配置' }) as HTMLTextAreaElement;
    expect(area.value).not.toContain('test-private-token');
    expect(screen.getByText('长期有效 · 训练只读；可改排期、说明与组间休息')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '查看 Token' }));
    expect(area.value).toContain('test-private-token');
    fireEvent.click(screen.getByRole('button', { name: '隐藏 Token' }));
    expect(area.value).not.toContain('test-private-token');
    fireEvent.click(screen.getByRole('button', { name: '复制配置' }));
    await screen.findByText('配置已复制');
    expect(mock.copy.mock.calls[0][0].string).toContain('Bearer test-private-token');
    fireEvent.click(screen.getByRole('button', { name: '查看 Token' }));
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    fireEvent(document, new Event('visibilitychange'));
    expect(area.value).not.toContain('test-private-token');
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });
  it('复制失败晚于切后台不能重新暴露凭据', async () => {
    let reject!: (reason: Error) => void;
    mock.read.mockResolvedValue({ status, token: 'test-private-token' });
    mock.copy.mockReturnValueOnce(new Promise((_done, fail) => { reject = fail; }));
    render(<McpAccess />);
    const area = await screen.findByRole('textbox', { name: 'MCP 配置' }) as HTMLTextAreaElement;
    fireEvent.click(screen.getByRole('button', { name: '复制配置' }));
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    fireEvent(document, new Event('visibilitychange'));
    reject(new Error('permission')); await waitFor(() => expect(mock.copy).toHaveBeenCalledTimes(1));
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    expect(area.value).not.toContain('test-private-token');
    expect(screen.getByLabelText('私人 Token').getAttribute('type')).toBe('password');
  });
  it('旧Token复制失败不能在重置后展开新的凭据', async () => {
    let reject!: (reason: Error) => void;
    mock.read.mockResolvedValue({ status, token: 'old-private-token' });
    mock.copy.mockReturnValueOnce(new Promise((_done, fail) => { reject = fail; }));
    render(<McpAccess />);
    const area = await screen.findByRole('textbox', { name: 'MCP 配置' }) as HTMLTextAreaElement;
    fireEvent.click(screen.getByRole('button', { name: '复制配置' }));
    fireEvent.click(screen.getByRole('button', { name: '重置 Token' }));
    fireEvent.click(screen.getByRole('dialog').querySelectorAll('button')[1]!);
    await waitFor(() => expect(mock.generate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByLabelText('私人 Token')).toHaveProperty('value', 'test-private-token'));
    reject(new Error('permission'));
    await waitFor(() => expect(area.value).not.toContain('test-private-token'));
    expect(screen.getByLabelText('私人 Token').getAttribute('type')).toBe('password');
  });
  it('重置响应丢失后的回读同样隐藏新凭据，处理中不能展开', async () => {
    let reject!: (reason: Error) => void;
    mock.read.mockResolvedValueOnce({ status, token: 'old-private-token' }).mockResolvedValueOnce({ status, token: 'new-private-token' });
    mock.generate.mockReturnValueOnce(new Promise((_done, fail) => { reject = fail; }));
    render(<McpAccess />);
    const area = await screen.findByRole('textbox', { name: 'MCP 配置' }) as HTMLTextAreaElement;
    fireEvent.click(screen.getByRole('button', { name: '查看 Token' }));
    fireEvent.click(screen.getByRole('button', { name: '重置 Token' }));
    fireEvent.click(screen.getByRole('dialog').querySelectorAll('button')[1]!);
    expect(screen.getByRole('button', { name: '查看 Token' })).toHaveProperty('disabled', true);
    reject(new Error('写响应丢失'));
    await waitFor(() => expect(screen.getByLabelText('私人 Token')).toHaveProperty('value', 'new-private-token'));
    expect(screen.getByLabelText('私人 Token').getAttribute('type')).toBe('password');
    expect(area.value).not.toContain('new-private-token');
  });
  it('子页读取失败可直接重试，不误生成或重置已有Token', async () => {
    mock.read.mockRejectedValueOnce(new Error('读取失败')).mockResolvedValueOnce({ status, token: 'existing-token' });
    render(<McpAccess />); await screen.findByText('读取失败');
    fireEvent.click(screen.getByRole('button', { name: '重试读取' })); await screen.findByLabelText('MCP 配置');
    expect(mock.read).toHaveBeenCalledTimes(2); expect(mock.generate).not.toHaveBeenCalled();
    expect((screen.getByLabelText('MCP 配置') as HTMLTextAreaElement).value).not.toContain('existing-token');
  });
  it('Token复制被拒绝时选中裸Token，配置复制被拒绝时选中配置', async () => {
    mock.read.mockResolvedValue({ status, token: 'test-private-token' }); mock.copy.mockRejectedValue(new Error('permission'));
    render(<McpAccess />);
    await screen.findByRole('textbox', { name: 'MCP 配置' });
    fireEvent.click(screen.getByRole('button', { name: '复制 Token' })); await screen.findByText('复制失败，请手动选择文本复制');
    const input = screen.getByRole('textbox', { name: '私人 Token' }) as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(input)); expect(input.selectionEnd).toBe(input.value.length);
    fireEvent.click(screen.getByRole('button', { name: '复制配置' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'MCP 配置' })));
  });
  it('进入子页读取一次，生成后直接显示配置，重新进入可查看同一 Token', async () => {
    const first = render(<McpAccess />); await ready(); expect(mock.read).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole('button', { name: '生成 Token' })).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('button', { name: '生成 Token' }));
    await screen.findByRole('textbox', { name: 'MCP 配置' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '复制配置' })); await screen.findByText('配置已复制');
    const config = JSON.parse(mock.copy.mock.calls[0][0].string);
    expect(config.jianlian.headers.Authorization).toBe('Bearer test-private-token');
    expect(config.jianlian.type).toBe('http');
    mock.read.mockResolvedValue({ status, token: 'test-private-token' });

    first.unmount(); render(<McpAccess />);
    await screen.findByRole('button', { name: '查看 Token' }); fireEvent.click(screen.getByRole('button', { name: '查看 Token' }));
    expect(screen.getByRole('textbox', { name: '私人 Token' })).toHaveProperty('value', 'test-private-token');
    expect(mock.read).toHaveBeenCalledTimes(2);
  });
  it('不同客户端输出原生外层与实际凭据，无占位符', async () => {
    mock.read.mockResolvedValue({ status, token: 'test-private-token' }); render(<McpAccess />);
    await screen.findByRole('textbox', { name: 'MCP 配置' });
    const select = screen.getByRole('combobox', { name: 'MCP 配置格式' });
    for (const client of ['claude', 'cursor', 'vscode', 'codex']) {
      fireEvent.change(select, { target: { value: client } }); fireEvent.click(screen.getByRole('button', { name: '复制配置' }));
      await waitFor(() => expect(mock.copy).toHaveBeenCalled());
      const value = mock.copy.mock.calls.at(-1)![0].string;
      expect(value).toContain('Bearer test-private-token');
      if (client === 'codex') expect(value).toContain('[mcp_servers.jianlian]');
      else {
        const entry = JSON.parse(value)[client === 'vscode' ? 'servers' : 'mcpServers'].jianlian;
        expect(entry.url).toContain('/mcp'); expect(entry.type).toBe(client === 'cursor' ? undefined : 'http');
      }
    }
  });
  it('撤销确认后清空 Token，失败不复制或伪报成功，响应丢失可重读', async () => {
    mock.read.mockResolvedValue({ status, token: 'test-private-token' }); render(<McpAccess />);
    await screen.findByRole('button', { name: '撤销' });
    fireEvent.click(screen.getByRole('button', { name: '撤销' })); expect(mock.revoke).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog'); fireEvent.click([...dialog.querySelectorAll('button')].find(b => b.textContent === '撤销')!);
    await screen.findByRole('button', { name: '生成 Token' }); expect(screen.queryByRole('textbox', { name: 'MCP 配置' })).toBeNull();
    mock.generate.mockRejectedValue(new Error('响应丢失')); mock.read.mockResolvedValue({ status, token: 'recovered-token' });
    fireEvent.click(screen.getByRole('button', { name: '生成 Token' }));
    await screen.findByRole('alert'); await screen.findByRole('textbox', { name: 'MCP 配置' });
    expect((screen.getByRole('textbox', { name: 'MCP 配置' }) as HTMLTextAreaElement).value).not.toContain('recovered-token');
    expect(mock.copy).not.toHaveBeenCalled();
  });
  it('重复点击只生成一次，账号切换后不展示旧响应', async () => {
    let done!: (value: unknown) => void; mock.generate.mockReturnValue(new Promise(resolve => { done = resolve; }));
    render(<McpAccess />); await ready(); await waitFor(() => expect(screen.getByRole('button', { name: '生成 Token' })).toHaveProperty('disabled', false));
    const button = screen.getByRole('button', { name: '生成 Token' }); fireEvent.click(button); fireEvent.click(button);
    expect(mock.generate).toHaveBeenCalledTimes(1); mock.generation++; done({ status, token: 'old-user-token' });
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'MCP 配置' })).toBeNull());
  });
});
