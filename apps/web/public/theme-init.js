// 首帧前应用外观主题，避免闪烁；CSP 只允许同源脚本，故不内联。与 src/lib/theme.ts 保持一致。
(function () {
  var surfaces = { light: '#f6f7f9', dark: '#0c0d10', paper: '#f4efe6' };
  var theme = 'light';
  try {
    var preference = localStorage.getItem('js_theme_v1') || 'system';
    if (preference === 'system') theme = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    else if (surfaces[preference]) theme = preference;
  } catch (e) { /* 存储不可用时使用浅色 */ }
  document.documentElement.setAttribute('data-theme', theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', surfaces[theme]);
})();
