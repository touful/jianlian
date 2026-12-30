import { create } from 'zustand';
import { DEFAULT_REST_SECONDS, isRestSeconds } from '@jiansheng/shared';

/**
 * 组间休息倒计时：以 targetTimestamp 为准而非每秒减一，
 * 切后台 / 锁屏 / 页面暂停后恢复仍准确。
 */
export interface TimerState {
  ownerId: number | null;
  /** APK 原生状态版本，只用于交接仲裁，不随每秒刷新变化。 */
  nativeRevision: number;
  token: string;
  startedAt: number;
  running: boolean;
  paused: boolean;
  /** 计划结束时间戳（ms）；暂停期间不代表真实结束 */
  endTs: number | null;
  /** 暂停时刻的剩余毫秒 */
  pausedRemaining: number | null;
  /** 倒计时归零后进入完成态，由浮层三秒后关闭，也可手动关闭 */
  finished: boolean;
  totalSeconds: number;
  defaultSeconds: number;
  start: (seconds?: number, endTs?: number, token?: string, startedAt?: number) => void;
  pause: () => void;
  resume: () => void;
  skip: () => void;
  adjust: (deltaSeconds: number) => void;
  restart: (seconds: number) => void;
  setDefault: (seconds: number) => void;
  clearFinished: () => void;
}

const PREF_KEY = 'js_rest_default_sec';

function loadDefault(): number {
  try {
    const raw = Number(localStorage.getItem(PREF_KEY));
    return isRestSeconds(raw) ? raw : DEFAULT_REST_SECONDS;
  } catch { return DEFAULT_REST_SECONDS; } // 非关键偏好不可阻断冷启动或退出。
}

export const useTimerStore = create<TimerState>((set, get) => ({
  ownerId: null,
  nativeRevision: 0,
  token: '',
  startedAt: 0,
  running: false,
  paused: false,
  endTs: null,
  pausedRemaining: null,
  finished: false,
  totalSeconds: DEFAULT_REST_SECONDS,
  defaultSeconds: loadDefault(),

  start(seconds, endTs, token, startedAt) {
    const s = seconds ?? get().defaultSeconds;
    set({
      running: true,
      paused: false,
      endTs: endTs ?? Date.now() + s * 1000,
      token: token ?? crypto.randomUUID(),
      startedAt: startedAt ?? Date.now(),
      pausedRemaining: null,
      finished: false,
      totalSeconds: s,
    });
  },

  pause() {
    const { running, paused, endTs } = get();
    if (!running || paused || endTs == null) return;
    const remaining = Math.max(0, endTs - Date.now());
    set({ paused: true, pausedRemaining: remaining });
  },

  resume() {
    const { running, paused, pausedRemaining } = get();
    if (!running || !paused || pausedRemaining == null) return;
    set({
      paused: false,
      endTs: Date.now() + pausedRemaining,
      pausedRemaining: null,
    });
  },

  skip() {
    set({ running: false, paused: false, endTs: null, pausedRemaining: null, finished: false, token: '' });
  },

  adjust(delta) {
    const { paused, endTs, pausedRemaining } = get();
    const deltaMs = delta * 1000;
    if (paused && pausedRemaining != null) {
      set({ pausedRemaining: Math.max(0, pausedRemaining + deltaMs) });
    } else if (endTs != null) {
      set({ endTs: Math.max(Date.now(), endTs + deltaMs) });
    }
  },

  restart(seconds) {
    get().start(seconds);
  },

  setDefault(seconds) {
    set({ defaultSeconds: seconds });
    try { localStorage.setItem(PREF_KEY, String(seconds)); } catch { /* 服务器设置才是权威来源，偏好失败不影响身份清理。 */ }
  },

  clearFinished() {
    set({ finished: false, running: false, endTs: null });
  },
}));

/** 计算当前剩余毫秒（组件每 tick 调用） */
export function remainingMs(state: TimerState): number {
  if (!state.running) return 0;
  if (state.paused) return state.pausedRemaining ?? 0;
  return Math.max(0, (state.endTs ?? 0) - Date.now());
}
