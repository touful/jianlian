import { useEffect, useRef, useState } from 'react';
import { AppUpdater, supportsApkUpdates, type AppUpdaterApi, type UpdateCheck } from '../lib/app-updater';

/** 原生端自己读取清单和校验安装包；前端不向原生传递下载地址。 */
export default function AppUpdate({ updater = AppUpdater, enabled = supportsApkUpdates() }: { updater?: AppUpdaterApi; enabled?: boolean }) {
  const [version, setVersion] = useState('');
  const [result, setResult] = useState<UpdateCheck | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [permission, setPermission] = useState(false);
  const working = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    if (enabled) updater.getInfo().then(info => { if (mounted.current) setVersion(info.versionName); })
      .catch(() => { if (mounted.current) setError('版本信息读取失败，请点击检查更新重试'); });
    return () => { mounted.current = false; };
  }, [updater, enabled]);
  async function run(label: string, action: () => Promise<void>) {
    if (working.current) return;
    working.current = true; setBusy(label); setError(''); setMessage('');
    try { await action(); }
    catch (err) { if (mounted.current) setError(err instanceof Error ? err.message : '更新操作失败，请重试'); }
    finally { working.current = false; if (mounted.current) setBusy(''); }
  }
  if (!enabled) return null;
  return <section aria-label="应用更新" className="surface-card mb-3 p-4">
    <div className="flex items-center justify-between gap-3">
      <p className="text-sm font-medium">当前版本 {version || '读取中…'}</p>
      <button type="button" disabled={!!busy} onClick={() => void run('检查中…', async () => {
        setResult(null); setPermission(false);
        const next = await updater.check();
        if (mounted.current) { setResult(next); setVersion(next.currentVersion); }
      })} className="touch-button shrink-0 rounded-xl bg-sunken px-3 text-sm text-body disabled:opacity-50">检查更新</button>
    </div>
    {result && !result.available && <p role="status" className="mt-3 text-sm text-success">当前已是最新版本</p>}
    {result?.available && result.release && <div className="mt-3 border-t border-line-soft pt-3">
      <p className="text-sm font-semibold">新版本 {result.release.versionName} <span className="text-xs font-normal text-secondary">· {(result.release.size / 1024 / 1024).toFixed(1)} MB</span></p>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-body">{result.release.notes}</p>
      <p className="mt-2 text-xs text-secondary">请在记录完成后安装更新</p>
      <button type="button" disabled={!!busy} onClick={() => void run('正在下载并校验，请稍候…', async () => {
        const outcome = await updater.install();
        if (!mounted.current) return;
        setPermission(outcome.status === 'permission-required');
        setMessage(outcome.status === 'installer-opened' ? '已打开系统安装确认；若取消，可再次点击安装。' : '请允许此应用安装更新，返回后再次点击下载并安装。');
      })} className="mt-3 w-full rounded-xl bg-accent py-3 text-sm font-semibold text-on-accent disabled:opacity-50">下载并安装</button>
    </div>}
    {permission && <button type="button" disabled={!!busy} onClick={() => void run('打开设置…', () => updater.openSettings())} className="mt-3 rounded-lg bg-accent-soft px-3 py-2 text-sm text-accent-text">去允许安装更新</button>}
    {busy && <p role="status" className="mt-3 text-sm text-body">{busy}</p>}
    {message && <p role="status" className="mt-3 text-sm text-body">{message}</p>}
    {error && <p role="alert" className="mt-3 break-words text-sm text-danger">{error}</p>}
  </section>;
}
