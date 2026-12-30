import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { isNative } from './platform';

/** 触觉反馈：native 走 Haptics 插件，web 走 Vibration API（WebView 内通常无效，静默降级）。 */
export function haptic(kind: 'light' | 'success' = 'light'): void {
  try {
    if (isNative()) {
      if (kind === 'success') void Haptics.notification({ type: NotificationType.Success });
      else void Haptics.impact({ style: ImpactStyle.Light });
    } else if (kind === 'success') vibrate([80, 60, 80]);
    else vibrate(20);
  } catch {
    // 触觉不可用则忽略
  }
}

let audio: AudioContext | undefined;
/** 在完成本组的用户点击中解锁，计时到点复用同一个上下文。 */
export function prepareBeep(): void {
  if (isNative()) return;
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!audio || audio.state === 'closed') audio = new Ctx();
    if (audio.state === 'suspended') void audio.resume().catch(() => {});
  } catch { /* 浏览器不支持音频时保留视觉提示。 */ }
}
/** 提示反馈：复用已解锁的 Web Audio，不在截止时新建受自动播放限制的上下文。 */
export function playBeep(times = 3): void {
  try {
    prepareBeep();
    const ctx = audio;
    if (!ctx || ctx.state !== 'running') return;
    for (let i = 0; i < times; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = 880;
      osc.type = 'sine';
      const t0 = ctx.currentTime + i * 0.35;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.3, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.25);
      osc.start(t0);
      osc.stop(t0 + 0.3);
    }
  } catch {
    // 音频不可用时静默降级
  }
  vibrate(times);
}

export function vibrate(pattern: number | number[] = [200, 100, 200]): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(pattern);
    }
  } catch {
    // 不支持震动则忽略
  }
}
