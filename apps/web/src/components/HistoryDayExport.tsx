import { useEffect, useRef, useState } from 'react';
import { Clipboard } from '@capacitor/clipboard';
import { Check, Copy, LoaderCircle } from 'lucide-react';
import { apiErrorMessage } from '../api/client';
import { loadDayTrainingExport } from '../lib/history-export';
import { sessionGeneration } from '../lib/session-boundary';
import { useAuthStore } from '../stores/auth';

export default function HistoryDayExport({ date, localOnly = false }: { date: string; localOnly?: boolean }) {
  const userId = useAuthStore(s => s.user?.id);
  const [busy, setBusy] = useState(false), [copied, setCopied] = useState(false), [error, setError] = useState('');
  const [fallback, setFallback] = useState<string | null>(null);
  const [partial, setPartial] = useState(false);
  const task = useRef<AbortController | null>(null);
  useEffect(() => {
    setFallback(null); setCopied(false); setError(''); setBusy(false); setPartial(false);
    return () => { task.current?.abort(); task.current = null; };
  }, [date, userId]);
  async function exportDay() {
    if (task.current || !userId) return;
    const controller = new AbortController(); task.current = controller;
    const generation = sessionGeneration();
    const current = () => !controller.signal.aborted && generation === sessionGeneration();
    setBusy(true); setError(''); setCopied(false); setFallback(null); setPartial(false);
    try {
      const value = await loadDayTrainingExport(userId, date, controller.signal, () => {
        if (!current()) controller.abort();
        controller.signal.throwIfAborted();
      }, () => { if (current()) setPartial(true); });
      if (!current()) return;
      try {
        await Clipboard.write({ string: value });
        if (current()) setCopied(true);
      } catch {
        if (current()) { setFallback(value); setError('系统未允许自动复制，请全选下方文本复制。'); }
      }
    } catch (err) { if (current()) setError(apiErrorMessage(err)); }
    finally { if (task.current === controller) { task.current = null; setBusy(false); } }
  }
  return <>
    <button type="button" disabled={busy || !userId} onClick={() => void exportDay()} aria-label={`导出 ${date} ${localOnly ? '本机' : '全部'}训练记录`}
      className="touch-button inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-accent-text hover:bg-accent-soft disabled:opacity-50">
      {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
      {busy ? '复制中…' : copied ? partial ? '已复制本机' : '已复制' : localOnly ? '复制本机' : '复制当日'}
    </button>
    {copied && <span role="status" className="sr-only">已复制到剪贴板</span>}
    {(localOnly || copied && partial) && <p role="status" className="w-full text-xs text-secondary">仅本机已有记录，可能不包含尚未读取的云端训练。</p>}
    {error && <p role="alert" className="w-full text-xs text-danger">{error}</p>}
    {fallback !== null && <textarea readOnly value={fallback} aria-label="当日训练导出文本" onFocus={event => event.target.select()} className="h-40 w-full rounded-lg border border-line p-3 text-xs" />}
  </>;
}
