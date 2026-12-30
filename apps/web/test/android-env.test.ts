import { expect, it } from 'vitest';
import { androidSettings } from '../android-env';

it.each(['', 'http://localhost:3000', 'https://user@fitness.example.org', 'https://example.org/api', 'https://example.org#x', 'https://example.org/?q'])('拒绝非 HTTPS 来源 %s', value => {
  expect(() => androidSettings({ VITE_API_BASE_URL: value })).toThrow();
});

it('仅显式开启自托管的同源更新', () => {
  const origin = 'https://fitness.example.org:8443';
  expect(androidSettings({ VITE_API_BASE_URL: origin })).toEqual({ origin, updates: false });
  expect(androidSettings({ VITE_API_BASE_URL: origin, VITE_APK_UPDATES: '1' })).toEqual({ origin, updates: true });
});
