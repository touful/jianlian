import { useEffect, useRef, useState } from 'react';
import { BellRing } from 'lucide-react';
import { isNative } from '../lib/platform';
import { checkReminderStatus, enableReminders, openNotificationSettings, testReminder, useReminderStatus } from '../lib/rest-notifications';
import { apiErrorMessage } from '../api/client';
import DisclosureIcon from './DisclosureIcon';

export default function ReminderSettings() {
  const status = useReminderStatus();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const running = useRef(false);
  useEffect(() => { if (isNative()) void checkReminderStatus().catch(() => setMessage('暂时无法读取系统提醒设置')); }, []);
  if (!isNative()) return null;
  const authorized = status.notificationsAllowed && status.exact;
  const label = !status.loaded ? message ? '读取失败' : '正在检查' : !authorized ? '待授权' : !status.channelEnabled ? '提醒已关闭' : '权限已开启';
  const checks = [
    { name: '系统通知', value: status.notificationsAllowed ? '已允许' : '未允许', issue: !status.notificationsAllowed },
    { name: '精确提醒', value: status.exact ? '已允许' : '未允许', issue: !status.exact },
    { name: '提醒类别', value: status.channelEnabled ? '已开启' : '已关闭', issue: !status.channelEnabled },
    { name: '提醒声音', value: !status.soundEnabled ? '已静音' : status.alarmVolume === 0 ? '闹钟音量为零' : '已开启', issue: !status.soundEnabled || status.alarmVolume === 0 },
    { name: '横幅优先级', value: status.headsUp ? '正常' : '较低', issue: !status.headsUp },
  ];
  const stateRows = (issues: boolean) => <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs leading-5">{checks.filter(check => check.issue === issues).map(({ name, value }) => <div key={name} className="flex justify-between gap-2"><dt className="text-secondary">{name}</dt><dd>{value}</dd></div>)}</dl>;
  const disabled = busy || (!status.loaded && !message);
  async function run(action: 'enable' | 'test' | 'settings' = 'enable') {
    if (running.current) return;
    running.current = true;
    setBusy(true); setMessage('');
    try {
      if (action === 'settings') { await openNotificationSettings(); setMessage('可在系统设置中调整组间休息提醒的声音和横幅，完成后返回 App'); }
      else setMessage(await (action === 'test' ? testReminder() : enableReminders()));
    } catch (error) { setMessage(apiErrorMessage(error)); }
    finally { running.current = false; setBusy(false); }
  }
  return <div className="rounded-xl border border-line-soft bg-subtle p-3">
    <div className="flex items-center gap-2 text-sm font-medium"><BellRing className="h-4 w-4 text-accent" aria-hidden />后台休息提醒<span className={`ml-auto text-xs ${status.loaded && authorized && status.channelEnabled ? 'text-success' : 'text-secondary'}`}>{label}</span></div>
    <p className="mt-2 text-xs leading-5 text-secondary">提醒使用闹钟音量</p>
    {status.loaded && checks.some(check => check.issue) && stateRows(true)}
    <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" disabled={disabled} onClick={() => void run('test')} className="touch-button min-h-11 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent disabled:opacity-40">测试提醒</button>
      <button type="button" disabled={disabled} onClick={() => void run()} className="touch-button min-h-11 rounded-lg bg-card px-3 text-xs font-medium disabled:opacity-50">{busy ? '处理中…' : !status.loaded || (authorized && status.channelEnabled) ? '检查提醒设置' : '开启后台提醒'}</button>
      <button type="button" disabled={disabled} onClick={() => void run('settings')} className="touch-button min-h-11 rounded-lg bg-card px-3 text-xs font-medium disabled:opacity-40">声音与横幅设置</button>
    </div>
    {(message || (status.loaded && status.error)) && <p role="status" className="mt-2 text-xs leading-5 text-accent-text">{message || status.error}</p>}
    <details className="mt-3 border-t border-line-soft pt-2 text-xs text-secondary">
      <summary className="disclosure-summary cursor-pointer"><span>查看提醒详细状态</span><DisclosureIcon /></summary>
      {status.loaded && checks.some(check => !check.issue) && stateRows(false)}
      <p className="mt-2 leading-5">休息通知支持暂停、继续或跳过</p>
      <p className="mt-1 leading-5">{status.lastReceivedAt > 0 ? `最近一次提醒：${status.lastDelayMs < 2000 ? '按时收到' : `延迟 ${(status.lastDelayMs / 1000).toFixed(1)} 秒收到`}` : '尚无提醒接收记录'}</p>
      {status.lastError && <p className="mt-1 leading-5">{status.lastError}</p>}
    </details>
  </div>;
}
