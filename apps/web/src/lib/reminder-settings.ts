import { registerPlugin } from '@capacitor/core';

const Settings = registerPlugin<{
  open(options: { target: 'notifications' | 'exact' | 'channel' }): Promise<void>;
  requestNotifications(): Promise<{ status: 'granted' | 'denied' | 'settings-opened' }>;
}>('ReminderSettings');

/** 系统授权弹窗等待用户选择，不套用桥调用的八秒超时。 */
export function requestReminderNotifications() {
  return Settings.requestNotifications();
}

/** 不等待用户在系统页面的操作完成；返回前台时另行检查授权。 */
export function openReminderSettings(target: 'notifications' | 'exact' | 'channel'): Promise<void> {
  return Settings.open({ target });
}

/** 原生桥异常也不能让设置按钮永久处于等待状态。 */
export async function reminderCall<T>(operation: Promise<T>): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error('系统提醒设置响应超时，请返回后重试，或在手机设置中开启简练通知')), 8000);
    })]);
  } finally { clearTimeout(timeout); }
}
