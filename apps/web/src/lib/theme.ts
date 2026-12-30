import { create } from 'zustand';
import { isNative } from './platform';

export type ThemePreference = 'system' | 'light' | 'dark' | 'paper';
export type ThemeName = Exclude<ThemePreference, 'system'>;

/** 设备级外观偏好：登录页同样生效，不随账号同步，也不写入训练数据。 */
const STORAGE_KEY = 'js_theme_v1';
export const THEME_OPTIONS: Array<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'paper', label: '纸本' },
];
// 与 public/theme-init.js 保持一致：首帧前由该脚本设置，之后由此模块接管。
const SURFACES: Record<ThemeName, string> = { light: '#f6f7f9', dark: '#0c0d10', paper: '#f4efe6' };

const darkQuery = () => typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

export function readThemePreference(): ThemePreference {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return THEME_OPTIONS.some(option => option.value === value) ? value as ThemePreference : 'system';
  } catch { return 'system'; }
}

export function resolveTheme(preference: ThemePreference): ThemeName {
  if (preference !== 'system') return preference;
  return darkQuery()?.matches ? 'dark' : 'light';
}

export const useTheme = create<{ preference: ThemePreference; theme: ThemeName }>(() => {
  const preference = readThemePreference();
  return { preference, theme: resolveTheme(preference) };
});

function apply(theme: ThemeName): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', SURFACES[theme]);
  if (isNative()) {
    void import('@capacitor/status-bar').then(async ({ StatusBar, Style }) => {
      await StatusBar.setStyle({ style: theme === 'dark' ? Style.Dark : Style.Light });
      await StatusBar.setBackgroundColor({ color: SURFACES[theme] }).catch(() => {});
    }).catch(() => {});
  }
  if (useTheme.getState().theme !== theme) useTheme.setState({ theme });
}

export function setThemePreference(preference: ThemePreference): void {
  try { localStorage.setItem(STORAGE_KEY, preference); } catch { /* 外观偏好非关键数据 */ }
  useTheme.setState({ preference });
  apply(resolveTheme(preference));
}

/** 启动时同步一次并跟随系统深浅色变化。 */
export function initTheme(): void {
  apply(resolveTheme(useTheme.getState().preference));
  darkQuery()?.addEventListener('change', () => {
    if (useTheme.getState().preference === 'system') apply(resolveTheme('system'));
  });
}
