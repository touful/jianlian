import { useEffect, useRef, useState } from 'react';
import { Clipboard } from '@capacitor/clipboard';
import { Copy, Eye, EyeOff } from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import { apiErrorMessage } from '../api/client';
import { sessionGeneration } from '../lib/session-boundary';
import { generateMcpToken, mcpConnectionText, readMcpToken, revokeMcpToken, type McpClient, type McpTokenResponse } from '../lib/mcp-access';

export default function McpAccess() {
  const [data, setData] = useState<McpTokenResponse | null>(null);
  const [readAttempt, setReadAttempt] = useState(0);
  const [shown, setShown] = useState(false), [client, setClient] = useState<McpClient>('entry');
  const [manualCopy, setManualCopy] = useState<'Token' | '配置' | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<'generate' | 'revoke' | null>(null);
  const mounted = useRef(true), working = useRef(false), area = useRef<HTMLTextAreaElement>(null), tokenInput = useRef<HTMLInputElement>(null);
  const copyRevision = useRef(0);
  function hideSecret() { copyRevision.current++; setShown(false); setManualCopy(null); }
  useEffect(() => {
    mounted.current = true;
    const hide = () => { if (document.visibilityState === 'hidden') hideSecret(); };
    document.addEventListener('visibilitychange', hide);
    return () => { mounted.current = false; document.removeEventListener('visibilitychange', hide); };
  }, []);
  useEffect(() => {
    if (!manualCopy || !shown) return;
    const input = manualCopy === 'Token' ? tokenInput.current : area.current;
    input?.focus(); input?.select(); setManualCopy(null);
  }, [manualCopy, shown]);
  useEffect(() => {
    setData(null); setError('');
    let active = true; const generation = sessionGeneration();
    readMcpToken().then(value => {
      if (active && generation === sessionGeneration()) { setData(value); setError(''); }
    }).catch(err => { if (active && generation === sessionGeneration()) setError(apiErrorMessage(err)); });
    return () => { active = false; };
  }, [readAttempt]);
  async function change(kind: 'generate' | 'revoke') {
    if (working.current) return;
    hideSecret();
    working.current = true; setBusy(true); setError(''); setMessage(''); setConfirm(null);
    const generation = sessionGeneration();
    const current = () => mounted.current && generation === sessionGeneration();
    try {
      const value = await (kind === 'generate' ? generateMcpToken() : revokeMcpToken());
      if (current()) { hideSecret(); setData(value); if (kind === 'revoke') setMessage('Token 已撤销'); }
    } catch (err) {
      if (current()) {
        setError(apiErrorMessage(err));
        // 响应丢失也能重新读取原值，无需连续重置凭据。
        try { const value = await readMcpToken(); if (current()) { hideSecret(); setData(value); } }
        catch { if (current()) setData(null); }
      }
    } finally { working.current = false; if (current()) setBusy(false); }
  }
  async function copy(value: string, label: string) {
    const generation = sessionGeneration();
    const revision = ++copyRevision.current;
    if (working.current) return;
    try {
      await Clipboard.write({ string: value });
      if (mounted.current && generation === sessionGeneration() && revision === copyRevision.current) setMessage(`${label}已复制`);
    } catch {
      if (mounted.current && generation === sessionGeneration() && revision === copyRevision.current && document.visibilityState !== 'hidden') {
        setMessage('复制失败，请手动选择文本复制');
        // 只有用户明确复制失败后才展开完整凭据，避免选中/复制脱敏占位文本。
        setShown(true); setManualCopy(label === 'Token' ? 'Token' : '配置');
      }
    }
  }
  const secret = data?.token;
  return <section aria-label="MCP连接配置" className="surface-card p-4">
    <div className="space-y-3 text-sm">
      {!data && !error ? <p role="status" className="text-xs text-secondary">正在读取配置…</p> : data && <p className="text-xs text-secondary">{data.status?.active ? '长期有效 · 训练只读；可改排期、说明与组间休息' : '生成 Token 后复制配置即可接入'}</p>}
      {secret && <>
        <div className="flex items-center gap-1 rounded-lg border border-line">
          <input ref={tokenInput} readOnly type={shown ? 'text' : 'password'} value={secret} aria-label="私人 Token" className="min-w-0 flex-1 rounded-lg px-3 py-3 text-xs" />
          <button type="button" aria-label={shown ? '隐藏 Token' : '查看 Token'} disabled={busy} onClick={() => shown ? hideSecret() : setShown(true)} className="touch-button p-3 text-secondary">{shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
          <button type="button" aria-label="复制 Token" onClick={() => void copy(secret, 'Token')} className="touch-button p-3 text-accent-text"><Copy className="h-4 w-4" /></button>
        </div>
        <select aria-label="MCP 配置格式" value={client} onChange={event => setClient(event.target.value as McpClient)} className="min-h-11 w-full rounded-lg border border-line px-3">
          <option value="entry">JSON · 服务条目</option><option value="claude">Claude Code · .mcp.json</option><option value="cursor">Cursor · mcp.json</option><option value="vscode">VS Code · .vscode/mcp.json</option><option value="codex">Codex · config.toml</option>
        </select>
        <textarea ref={area} readOnly value={mcpConnectionText(shown ? secret : '<Token已隐藏>', client)} aria-label="MCP 配置" className="h-52 w-full resize-none rounded-xl border border-line bg-subtle p-3 font-mono text-xs" />
        <button type="button" onClick={() => void copy(mcpConnectionText(secret, client), '配置')} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 font-semibold text-on-accent"><Copy className="h-4 w-4" aria-hidden />复制配置</button>
      </>}
      {data?.status?.active && !secret && <p className="text-xs text-secondary">旧 Token 无法还原，重置后可随时查看。</p>}
      <div className="flex gap-3">
        <button type="button" disabled={busy || !data} onClick={() => data?.status?.active ? setConfirm('generate') : void change('generate')} className="min-h-11 text-accent-text disabled:opacity-50">{busy ? '处理中…' : data?.status?.active ? '重置 Token' : '生成 Token'}</button>
        {data?.status?.active && <button type="button" disabled={busy} onClick={() => setConfirm('revoke')} className="min-h-11 text-danger disabled:opacity-50">撤销</button>}
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      {error && !data && <button type="button" disabled={busy} onClick={() => setReadAttempt(value => value + 1)} className="touch-button rounded-lg bg-accent-soft px-3 text-xs font-medium text-accent-text">重试读取</button>}
      {message && <p role="status" className="text-xs text-secondary">{message}</p>}
    </div>
    <ConfirmDialog open={confirm !== null} title={confirm === 'revoke' ? '撤销 Token？' : '重置 Token？'} description="现有配置将失效。"
      confirmText={confirm === 'revoke' ? '撤销' : '重置'} danger={confirm === 'revoke'} onCancel={() => setConfirm(null)} onConfirm={() => { if (confirm) void change(confirm); }} />
  </section>;
}
