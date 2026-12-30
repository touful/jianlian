import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Pause, Play } from 'lucide-react';
import DisclosureIcon from './DisclosureIcon';
import { REST_PRESETS, REST_STEP } from '@jiansheng/shared';
import { remainingMs, useTimerStore } from '../stores/timer';
import { haptic, playBeep } from '../lib/feedback';
import { completeForegroundRest, useReminderStatus } from '../lib/rest-notifications';
import { isNative } from '../lib/platform';
import { Link } from 'react-router';
import { useShallow } from 'zustand/react/shallow';

function fmt(ms: number): string {
  const total = Math.ceil(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** 默认收为计时条，展开时为内容预留实际高度，避免覆盖底部操作。 */
export default function RestTimer() {
  // 只订阅渲染与操作用到的字段（含remainingMs读取的pausedRemaining）；ownerId、默认时长、原生版本变化不重绘。
  const timer = useTimerStore(useShallow(s => ({ token: s.token, running: s.running, paused: s.paused, endTs: s.endTs, pausedRemaining: s.pausedRemaining,
    finished: s.finished, totalSeconds: s.totalSeconds, pause: s.pause, resume: s.resume, skip: s.skip, adjust: s.adjust, restart: s.restart })));
  const reminderError = useReminderStatus(s => s.error);
  const [, forceTick] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const beeped = useRef(false);
  const visible = timer.running || timer.finished;

  useEffect(() => {
    if (!timer.running || timer.paused) return;
    let id: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      if (document.visibilityState === 'hidden') return;
      forceTick(n => n + 1);
      const remaining = remainingMs(useTimerStore.getState());
      if (remaining > 0) id = setTimeout(tick, Math.max(1, remaining % 1000 || 1000));
    };
    const visible = () => { clearTimeout(id); tick(); };
    tick(); document.addEventListener('visibilitychange', visible);
    return () => { clearTimeout(id); document.removeEventListener('visibilitychange', visible); };
  }, [timer.running, timer.paused, timer.endTs, timer.token]);

  useEffect(() => { if (!visible) setExpanded(false); }, [visible]);
  useLayoutEffect(() => {
    if (!visible || !panel.current) return;
    const element = panel.current;
    const update = () => document.documentElement.style.setProperty('--rest-timer-space', `${element.getBoundingClientRect().height + 12}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty('--rest-timer-space');
    };
  }, [visible]);

  const ms = remainingMs(useTimerStore.getState());
  useEffect(() => {
    if (timer.running && !timer.paused && ms <= 0 && !beeped.current) {
      beeped.current = true;
      if (isNative()) void completeForegroundRest(timer.token, timer.endTs ?? 0);
      else {
        if (document.visibilityState === 'visible' && Date.now() - (timer.endTs ?? 0) <= 5000) playBeep(3);
        haptic('success');
        useTimerStore.setState({ finished: true, running: false, endTs: null });
      }
    }
    if (timer.running && ms > 0) beeped.current = false;
  }, [ms, timer.running, timer.paused, timer.token, timer.endTs]);

  useEffect(() => {
    if (!timer.finished) return;
    const id = setTimeout(() => {
      const current = useTimerStore.getState();
      if (current.finished && !current.running) current.clearFinished();
    }, 3000);
    return () => clearTimeout(id);
  }, [timer.finished]);

  if (!visible) return null;
  const progress = Math.min(1, Math.max(0, ms / (timer.totalSeconds * 1000)));
  return <div ref={panel} className="rest-timer" role="region" aria-label="休息计时">
    <div className={`mx-auto max-w-xl overflow-hidden rounded-2xl shadow-lg ${timer.finished ? 'bg-success-solid' : 'bg-inverse'} text-on-inverse`}>
      <div className="flex items-center gap-1 px-3 py-2">
        {!timer.finished && <span aria-hidden className="rest-ring mr-1.5 shrink-0" style={{ '--p': progress } as CSSProperties} />}
        <div className="min-w-0 flex-1 pl-1">
          <p className="text-[11px] text-on-inverse-muted">{timer.finished ? '休息结束' : timer.paused ? '休息已暂停' : '组间休息'}</p>
          {timer.finished ? <p role="status" className="py-1 text-sm font-semibold">可以开始下一组</p> : <p className="font-display text-3xl font-bold leading-none">{fmt(ms)}</p>}
        </div>
        {!timer.finished && <>
          <button type="button" onClick={() => timer.paused ? timer.resume() : timer.pause()} aria-label={timer.paused ? '继续休息计时' : '暂停休息计时'} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10">
            {timer.paused ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
          </button>
          <button type="button" onClick={() => timer.adjust(REST_STEP)} aria-label={`增加 ${REST_STEP} 秒休息`} className="h-11 min-w-11 shrink-0 rounded-xl px-1 text-xs font-semibold">+{REST_STEP}s</button>
        </>}
        <button type="button" onClick={() => timer.skip()} className="h-11 min-w-11 shrink-0 rounded-xl bg-white/15 px-2 text-xs font-medium">{timer.finished ? '关闭' : '跳过'}</button>
        {!timer.finished && <button type="button" aria-label={expanded ? '收起休息设置' : '展开休息设置'} aria-expanded={expanded} onClick={() => setExpanded(v => !v)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl">
          <DisclosureIcon expanded={expanded} upward dark />
        </button>}
      </div>
      {!timer.finished && expanded && <div className="border-t border-white/10 px-4 pb-3 pt-2">
        <div className="mb-1 flex items-center justify-between gap-3 text-xs">
          <span className="text-on-inverse-muted">调整本次休息</span>
          <button type="button" onClick={() => timer.adjust(-REST_STEP)} className="min-h-11 rounded-lg bg-white/10 px-3">−{REST_STEP}s</button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {REST_PRESETS.map(s => <button key={s} type="button" onClick={() => timer.restart(s)} className="tabular min-h-11 min-w-11 flex-1 rounded-lg bg-white/10 px-2 text-xs">{s}s</button>)}
        </div>
      </div>}
      {isNative() && reminderError && <Link to="/profile/settings/reminders" className="block px-4 py-2 text-xs text-inverse-accent">{reminderError} · 查看设置</Link>}
    </div>
  </div>;
}
