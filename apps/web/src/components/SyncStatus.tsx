import { useEffect, useState } from 'react';
import { CloudCheck, CloudOff, CloudUpload, RefreshCw, TriangleAlert } from 'lucide-react';
import { resetSyncBackoff, syncOfflineTraining, useOfflineStatus } from '../lib/offline-training';
import ModalLayer from './ModalLayer';

type View = 'synced' | 'syncing' | 'pending' | 'offline' | 'retry' | 'blocked';
/** 正常联网时一组会在一秒内同步完成，短暂待同步不改变图标，避免每组都闪一下。 */
const QUIET_MS = 1500;

/** 页头固定尺寸的同步状态：只换图标不占布局，点开查看说明和处理入口。 */
export default function SyncStatus({ userId, onResolve }: { userId: number; onResolve: () => void }) {
  const { pending, syncing, error, blocked, online } = useOfflineStatus();
  const [open, setOpen] = useState(false);
  const raw: View = pending && blocked ? 'blocked' : !online ? 'offline' : !pending ? 'synced' : syncing ? 'syncing' : error ? 'retry' : 'pending';
  const transient = raw === 'syncing';
  const [settled, setSettled] = useState(!transient);
  useEffect(() => {
    if (!transient) { setSettled(true); return; }
    setSettled(false);
    const id = window.setTimeout(() => setSettled(true), QUIET_MS);
    return () => window.clearTimeout(id);
  }, [transient]);
  const view: View = transient && !settled ? 'synced' : raw;
  const reason = error.replace(/^已保存在本机：/, '');
  // 只有图标做静默期防闪烁；朗读和测试读取的标签始终是真实状态。
  const label = {
    synced: '已同步',
    syncing: `${pending} 项正在同步`,
    pending: `${pending} 项已保存在本机`,
    offline: pending ? `离线，${pending} 项待同步` : '离线',
    retry: `${pending} 项待同步，将自动重试`,
    blocked: `${pending} 项需要处理`,
  }[raw];
  const Icon = { synced: CloudCheck, syncing: RefreshCw, pending: CloudUpload, offline: CloudOff, retry: CloudUpload, blocked: TriangleAlert }[view];
  const tone = view === 'blocked' ? 'text-danger' : view === 'synced' ? 'text-muted' : 'text-accent-text';
  function syncNow() {
    resetSyncBackoff();
    void syncOfflineTraining(userId, true);
  }
  return <>
    <button type="button" onClick={() => setOpen(true)} aria-label={`同步状态：${label}`} className={`touch-button relative h-11 w-11 shrink-0 rounded-xl ${tone} active:scale-95`}>
      <Icon aria-hidden className={`h-5 w-5 ${view === 'syncing' ? 'animate-spin' : ''}`} strokeWidth={2} />
      {view !== 'synced' && view !== 'syncing' && pending > 0 && <span aria-hidden className={`font-display absolute right-0.5 top-0.5 min-w-4 rounded-full px-1 text-[10px] font-bold leading-4 ${view === 'blocked' ? 'bg-danger-soft text-danger' : 'bg-accent text-on-accent'}`}>{pending > 99 ? '99+' : pending}</span>}
    </button>
    {open && <ModalLayer onClose={() => setOpen(false)} className="items-end lg:items-center lg:p-6">
      <section role="dialog" aria-modal="true" aria-label="同步状态" className="modal-sheet bg-surface px-5 pt-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-bold"><Icon aria-hidden className={`h-5 w-5 ${tone}`} />{raw === 'synced' ? '已同步' : raw === 'blocked' ? '需要处理' : raw === 'offline' ? '离线记录中' : '待同步'}</h2>
          <button type="button" onClick={() => setOpen(false)} className="touch-button -mr-2 text-sm text-secondary">关闭</button>
        </div>
        <p role="status" className="text-sm leading-6 text-body">{{
          synced: '全部训练记录已同步到服务器。',
          syncing: `本机已保存 ${pending} 项，正在同步。`,
          pending: `本机已保存 ${pending} 项。结束训练后上传，训练中每 15 分钟保底同步；也可立即同步。`,
          offline: pending ? `当前离线。本机已保存 ${pending} 项，可以继续记录。联网后按结束训练或 15 分钟保底规则上传。` : '当前离线。新的训练记录会先保存在本机。',
          retry: `本机已保存 ${pending} 项。上次同步未完成${reason ? `（${reason}）` : ''}，会自动重试。`,
          blocked: `有 ${pending} 项无法自动同步${reason ? `（${reason}）` : ''}。本机记录不会丢失，请核对后处理。`,
        }[raw]}</p>
        {raw === 'blocked' ? <button type="button" onClick={() => { setOpen(false); onResolve(); }} className="touch-button mt-4 min-h-12 w-full rounded-xl bg-accent font-semibold text-on-accent">处理记录</button>
          : raw !== 'synced' && raw !== 'offline' && <button type="button" disabled={syncing} onClick={syncNow} className="touch-button mt-4 min-h-12 w-full rounded-xl bg-accent font-semibold text-on-accent disabled:opacity-50">{syncing ? '正在同步…' : '立即同步'}</button>}
      </section>
    </ModalLayer>}
  </>;
}
