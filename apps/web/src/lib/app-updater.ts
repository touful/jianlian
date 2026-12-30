import { Capacitor, registerPlugin } from '@capacitor/core';

export interface AndroidRelease {
  versionName: string;
  versionCode: number;
  fileName: string;
  sha256: string;
  size: number;
  notes: string;
}
export interface UpdateCheck {
  available: boolean;
  currentVersion: string;
  currentCode: number;
  release: AndroidRelease | null;
}
export interface AppUpdaterApi {
  getInfo(): Promise<{ versionName: string; versionCode: number }>;
  check(): Promise<UpdateCheck>;
  install(): Promise<{ status: 'permission-required' | 'installer-opened' }>;
  openSettings(): Promise<void>;
}
export const AppUpdater = registerPlugin<AppUpdaterApi>('AppUpdater');
export const supportsApkUpdates = () => Capacitor.getPlatform() === 'android' && import.meta.env.VITE_APK_UPDATES === '1';
